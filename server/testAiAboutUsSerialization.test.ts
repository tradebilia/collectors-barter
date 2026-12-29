import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Synthetic records only. Real protected routes, parsing, metadata projection,
// serialization and response mapping; external HTTP/model and DB stay offline.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Description serialization tests forbid DB access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-description-serialization-key', appId: 'synthetic-description-serialization' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { extractIdentityState, extractSignatureNames } from './testAiIdentityState';
import { buildFieldCompletionPrompt, getFieldTableForItem } from './testAiFieldCompletion';
import { testAIRouter } from './testAIRouter';

type Row = Record<string, any>;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const PREFIX = '<p>The photographed collectible is offered.</p>';
const SELLER = '<p>About Us:</p><p>SELLER_ONLY_SENTINEL: We sell PSA 10 graded gold parallel signed cards, custom reprints, damaged replicas and a lot of 4 records.</p>';
const DESCRIPTION = PREFIX + SELLER;
const ART = { title: 'John Byrne original comic art', category: 'comics', itemType: 'original_art',
  itemDetails: JSON.stringify({ artist: 'John Byrne', comicTitle: 'X-Men', artType: 'Published Page' }) };
const NOW = new Date('2026-12-28T12:00:00Z');
const HTTP_KEY = 'synthetic-description-http-key';
let providerRows: Row[] = [];
const caller = () => testAIRouter.createCaller({ user: { role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const promptText = (request: Row): string => request.messages.map((message: Row) =>
  typeof message.content === 'string' ? message.content : message.content
    .filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n')).join('\n');

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; providerRows = [];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('SOLD_COMPS_API_KEY', HTTP_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', ''); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', '');
  for (const method of ['log', 'warn', 'info', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/scrape'
      || !url.searchParams.get('keyword') || url.searchParams.get('count') !== '100'
      || new Headers(init?.headers).get('Authorization') !== `Bearer ${HTTP_KEY}`) {
      offline.denied.push('Unconfigured external HTTP'); throw new Error('Offline HTTP contract violation');
    }
    return Response.json({ items: wire(providerRows) });
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const text = promptText(request);
    if (text.startsWith('Review the collectible listing images for identity consistency only.')) {
      return { choices: [{ message: { content: JSON.stringify({ items: ['ITEM A', 'ITEM B'].map(label => ({
        label, visibleIdentifiers: ['Synthetic visible identifier'], metadataMatches: ['Synthetic visible identifier'],
        potentialConflicts: [], conditionObservations: [], confidence: 'high',
      })) }) } }] };
    }
    if (text.includes('Extract only fields supported by the category/item-type field table below.')) {
      return { choices: [{ message: { content: JSON.stringify({ fields: [], missingImageRequests: [] }) } }] };
    }
    if (text.includes('You are an evidence-bound collectibles trade analysis narrator.')) {
      // Exercise the real deterministic fallback; never fabricate a valuation.
      return { choices: [{ message: { content: '{}' } }] };
    }
    offline.denied.push('Unconfigured model request'); throw new Error('Offline model contract violation');
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe('identity-state item-details evidence concatenation', () => {
  it.each(['description', 'shortDescription', 'itemDescription', 'listingDescription', 'fullDescription', 'descriptionText', 'itemDetailsDescription', 'descriptionHtml'])
    ('excludes seller-only identity and lot claims from %s without rewriting input', field => {
      const input = Object.freeze({ title: 'Synthetic collectible', category: 'music',
        itemDetails: JSON.stringify({ [field]: DESCRIPTION }) });
      const original = wire(input);
      expect(extractIdentityState(input)).toMatchObject({ state: 'unknown', grade: null, grader: null,
        parallel: null, autograph: 'unknown', lot: false, negativeSignals: [] });
      expect(input).toEqual(original); expect(input.itemDetails).toContain('SELLER_ONLY_SENTINEL');
      expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
    });

  it.each([
    ['PSA 10 graded', { state: 'graded', grader: 'psa', grade: '10' }],
    ['raw ungraded', { state: 'raw' }],
    ['gold parallel', { parallel: 'gold parallel' }],
    ['signed autograph', { autograph: 'auto' }],
    ['lot of 4 records', { lot: true, negativeSignals: ['lot/bundle'] }],
    ['custom reprint replica', { negativeSignals: ['custom/reprint/proxy'] }],
    ['damaged creased', { negativeSignals: ['condition alteration'] }],
  ])('retains genuine item-prefix %s', (prefix, expected) => {
    const input = { title: 'Synthetic collectible', category: 'music',
      itemDetails: JSON.stringify({ description: `<p>${prefix}</p>${SELLER}` }) };
    const original = wire(input);
    expect(extractIdentityState(input)).toMatchObject(expected); expect(input).toEqual(original);
  });

  it('does not clip titles or independently structured identity/signature facts', () => {
    const input = { title: 'About Us: Synthetic PSA 10 signed gold parallel lot of 4 records', category: 'music',
      itemDetails: JSON.stringify({ description: DESCRIPTION, signed: 'Yes', signatures: ['Jane Example'],
        gradingCompany: 'PSA', grade: '10', releaseTitle: 'About Us: A real catalog title' }) };
    const original = wire(input);
    expect(extractIdentityState(input)).toMatchObject({ state: 'graded', grader: 'psa', grade: '10',
      autograph: 'auto', parallel: 'gold parallel', lot: true, signatureNames: expect.arrayContaining(['jane example']) });
    expect(extractSignatureNames(input)).toContain('jane example'); expect(input).toEqual(original);
  });
});

const DETAIL_CARRIERS = [
  { label: 'direct description', details: { description: DESCRIPTION } },
  { label: 'nested rawMetadata', details: { rawMetadata: { description: DESCRIPTION } } },
  { label: 'nested providerMetadata', details: { providerMetadata: { shortDescription: DESCRIPTION } } },
  { label: 'JSON fullItemDetails', details: { fullItemDetails: JSON.stringify({ itemDescription: DESCRIPTION }) } },
  { label: 'named aspect sibling', details: { localizedAspects: [{ name: 'Year', value: '1988', description: DESCRIPTION }] } },
];

describe('field-completion production prompt contract', () => {
  it.each(DETAIL_CARRIERS)('projects only descriptions in $label', ({ details }) => {
    const metadata = { ...details, year: '1988', quantity: 2, signed: 'Yes', signatures: ['Jane Example'],
      releaseTitle: 'About Us: A real catalog title', notes: 'About Us: Independent structured label' };
    const item = Object.freeze({ title: 'About Us: A real listing title', category: 'Music', itemType: 'vinyl_record',
      grade: '9', condition: 'Good', itemDetails: JSON.stringify(metadata) });
    const before = wire(item);
    const text = buildFieldCompletionPrompt(item, getFieldTableForItem(item.category, item.itemType));
    const supplied = JSON.parse(text.split('SUPPLIED DETAILS: ')[1].split('\n\nFIELD TABLE:')[0]);
    expect(JSON.stringify(supplied)).toContain(PREFIX); expect(text).not.toContain('SELLER_ONLY_SENTINEL');
    expect(supplied).toMatchObject({ year: '1988', quantity: 2, signed: 'Yes', signatures: ['Jane Example'],
      releaseTitle: 'About Us: A real catalog title', notes: 'About Us: Independent structured label' });
    expect(text).toContain(`ITEM: ${item.title}`); expect(text).toContain('SUPPLIED GRADE: 9');
    expect(text).toContain('SUPPLIED CONDITION: Good'); expect(text).toContain('market value');
    expect(item).toEqual(before); expect(item.itemDetails).toContain('SELLER_ONLY_SENTINEL');
    expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
  });

  it('retains ordinary details, missing-details fallback and malformed non-JSON text unchanged', () => {
    for (const details of [undefined, '{malformed About Us: unchanged', JSON.stringify({ description: 'Learn more about us in the catalog.' })]) {
      const item = { title: 'Synthetic collectible', category: 'Music', itemDetails: details };
      const text = buildFieldCompletionPrompt(item, getFieldTableForItem('Music'));
      expect(text).toContain(`SUPPLIED DETAILS: ${details ?? '{}'}`);
    }
  });

  it('uses the same projected prompt through the actual image-extraction endpoint', async () => {
    const item = { title: 'Synthetic collectible', category: 'Music', itemType: 'vinyl_record',
      itemDetails: JSON.stringify({ description: DESCRIPTION, artist: 'Jane Example' }),
      imageUrl: 'https://example.test/synthetic-description-field.jpg' };
    const original = wire(item);
    const result = await caller().extractFieldsFromImage(wire({ item }));
    expect(result.fields).toEqual([]); expect(offline.model).toHaveBeenCalledTimes(1);
    const request = offline.model.mock.calls[0][0];
    expect(promptText(request)).toContain('Jane Example'); expect(promptText(request)).toContain(PREFIX);
    expect(promptText(request)).not.toContain('SELLER_ONLY_SENTINEL');
    expect(request.messages[1].content[1].image_url.url).toBe(item.imageUrl);
    expect(item).toEqual(original); expect(offline.fetch).not.toHaveBeenCalled();
  });
});

function artRow(patch: Row): Row {
  return { saleId: 'synthetic-description-art-row', title: 'John Byrne X-Men original comic art page',
    soldPrice: '120', soldCurrency: 'USD', endedAt: '2026-12-01T00:00:00Z',
    url: 'https://example.test/synthetic-description-art', rawSentinel: 'retained-full-provider-row', ...patch };
}
async function originalArt(patch: Row) {
  providerRows = [artRow(patch)];
  const original = wire(providerRows);
  const packet = wire(await caller().getSoldCompsData(wire(ART))) as Row;
  expect(packet.error ?? null).toBeNull(); expect(packet.listings).toHaveLength(1);
  const sale = packet.listings[0];
  expect(providerRows).toEqual(original); expect(sale.rawMetadata).toEqual(original[0]);
  expect(sale.providerMetadata).toEqual(original[0]); expect(sale.rawSentinel).toBe('retained-full-provider-row');
  expect(sale.visualRequirement).toBe('not_required_original_art'); expect(packet.visualReviewListings).toEqual([]);
  expect(offline.model).not.toHaveBeenCalled();
  return { sale, packet };
}
const ART_PREFIX = '<p>Original comic art page drawn by John Byrne.</p>';
const ART_SUFFIX = '<h2>About Us</h2><p>SELLER_ONLY_SENTINEL: We sell print poster reproduction replica artwork.</p>';

describe('actual Original Art Sold-Comps evidence serializer', () => {
  it.each([
    { label: 'direct description', patch: { description: ART_PREFIX + ART_SUFFIX } },
    { label: 'direct itemDescription', patch: { itemDescription: ART_PREFIX + ART_SUFFIX } },
    { label: 'JSON itemDetails', patch: { itemDetails: JSON.stringify({ description: ART_PREFIX + ART_SUFFIX }) } },
    { label: 'object fullItemDetails', patch: { fullItemDetails: { shortDescription: ART_PREFIX + ART_SUFFIX } } },
    { label: 'nested details', patch: { details: { rawMetadata: { descriptionText: ART_PREFIX + ART_SUFFIX } } } },
    { label: 'original provider metadata', patch: { originalProviderMetadata: { description: ART_PREFIX + ART_SUFFIX } } },
  ])('ignores seller-only non-original claims in $label but returns full originals', async ({ patch }) => {
    const { sale, packet } = await originalArt(patch);
    expect(sale.valuationEligible).toBe(true); expect(sale.evidenceDisposition).toBe('valuation_eligible');
    expect(packet.audit.valuationEligible).toBe(1); expect(packet.metrics).toMatchObject({ count: 1, avg: 120 });
    expect(JSON.stringify(sale.rawMetadata)).toContain('SELLER_ONLY_SENTINEL');
    if (patch.description) expect(sale.description).toBe(patch.description);
    if (patch.itemDescription) expect(sale.itemDescription).toBe(patch.itemDescription);
    if (patch.itemDetails) expect(sale.itemDetails).toBe(patch.itemDetails);
  });

  it('retains genuine non-original prefix evidence even when the title says original art', async () => {
    const { sale, packet } = await originalArt({ description: '<p>This is a reproduction print.</p>' + ART_SUFFIX });
    expect(sale.valuationEligible).toBe(false); expect(sale.evidenceDisposition).toBe('context_only');
    expect(packet.metrics).toBeNull(); expect(sale.description).toContain('reproduction print');
  });

  it('cannot invent positive original-art evidence from the seller suffix', async () => {
    const { sale } = await originalArt({ title: 'John Byrne X-Men collectible', description: PREFIX +
      '<p>About Us:</p><p>We sell original comic art page drawings.</p>' });
    expect(sale.valuationEligible).toBe(false); expect(sale.evidenceDisposition).toBe('context_only');
  });

  it('retains independent structured non-original facts', async () => {
    const { sale } = await originalArt({ description: ART_PREFIX + ART_SUFFIX,
      itemDetails: JSON.stringify({ artType: 'Licensed reproduction print', artist: 'John Byrne' }) });
    expect(sale.valuationEligible).toBe(false); expect(sale.evidenceDisposition).toBe('context_only');
    expect(JSON.parse(sale.itemDetails).artType).toBe('Licensed reproduction print');
  });
});

describe('actual Item A/B visual identity prompt and response preservation', () => {
  it.each([
    { carrier: 'direct', useVisualFieldCompletion: false },
    { carrier: 'nested JSON', useVisualFieldCompletion: false },
    { carrier: 'direct', useVisualFieldCompletion: true },
    { carrier: 'nested JSON', useVisualFieldCompletion: true },
  ])('projects $carrier descriptions independently for both items; field completion=$useVisualFieldCompletion', async ({ carrier, useVisualFieldCompletion }) => {
    const details = (label: string) => ({
      ...(carrier === 'direct' ? { description: `<p>${label} item prefix.</p>${SELLER}` }
        : { providerMetadata: JSON.stringify({ shortDescription: `<p>${label} item prefix.</p>${SELLER}` }) }),
      artist: `${label} Artist`, releaseTitle: `About Us: ${label} real catalog title`, quantity: 2,
    });
    const item = (label: string) => ({ title: `About Us: ${label} real listing title`, category: 'music', itemType: 'vinyl_record',
      itemDetails: JSON.stringify(details(label)), imageUrl: `https://example.test/synthetic-description-${label}.jpg` });
    const input = { leftItem: item('A'), rightItem: item('B'), useImageAnalyzer: true, useVisualFieldCompletion,
      leftHistoricalTrendSales: [], rightHistoricalTrendSales: [], marketNews: { itemA: [], itemB: [], categorySummaries: [] } };
    const before = wire(input);
    const result = wire(await caller().analyzeTrade(wire(input))) as Row;
    expect(offline.model).toHaveBeenCalledTimes(useVisualFieldCompletion ? 4 : 2); expect(offline.fetch).not.toHaveBeenCalled();
    if (useVisualFieldCompletion) {
      const fieldRequests = offline.model.mock.calls.slice(1, 3).map(([request]) => promptText(request));
      expect(fieldRequests[0]).toContain('A item prefix.'); expect(fieldRequests[1]).toContain('B item prefix.');
      for (const fieldPrompt of fieldRequests) expect(fieldPrompt).not.toContain('SELLER_ONLY_SENTINEL');
    }
    const request = offline.model.mock.calls[0][0], text = promptText(request);
    expect(text).not.toContain('SELLER_ONLY_SENTINEL');
    for (const label of ['A', 'B']) {
      expect(text).toContain(`ITEM ${label}: title=About Us: ${label} real listing title`);
      expect(text).toContain(`${label} item prefix.`); expect(text).toContain(`${label} Artist`);
      expect(text).toContain(`About Us: ${label} real catalog title`);
    }
    const imageParts = request.messages[0].content.filter((part: Row) => part.type === 'image_url');
    expect(imageParts.map((part: Row) => part.image_url.url)).toEqual([input.leftItem.imageUrl, input.rightItem.imageUrl]);
    expect(result.visionDiagnostics).toMatchObject({ imagesSubmitted: 2, structuredResponse: true, recognizedItems: 2 });
    expect(result.leftVisualReview.label).toBe('ITEM A'); expect(result.rightVisualReview.label).toBe('ITEM B');
    expect(result.leftVisualFieldAugmentation.item.itemDetails).toBe(input.leftItem.itemDetails);
    expect(result.rightVisualFieldAugmentation.item.itemDetails).toBe(input.rightItem.itemDetails);
    expect(result.leftMarketProfile.primaryValue).toBeNull(); expect(result.rightMarketProfile.primaryValue).toBeNull();
    expect(input).toEqual(before);
  });
});
