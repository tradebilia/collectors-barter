import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Only provider HTTP, model responses, signing configuration and forbidden DB
// are replaced. Adapter, reviewer, canonical signing/verification, intake,
// normalization, final audit and React rendering are their actual implementations.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Ordinary finish route fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'cardsight-ordinary-offline-key', appId: 'cardsight-ordinary-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { pokemonVisualCap } from './testAiVisualSourceFilter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { buildApprovalTargetInput } from '../shared/testAiSoldCompsTransport';
import { reconcileCandidateFinalUse } from '../shared/testAiCandidateLedger';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
const KEY = 'cardsight-ordinary-offline-key';
const NOW = new Date('2026-12-24T03:00:00Z');
const CARD_ID = '40fdc0ae-9ad6-4562-9a97-100000000001';
const PARALLEL_ID = '40fdc0ae-9ad6-4562-9a97-200000000001';
const TARGET_IMAGE = 'https://example.test/cardsight-ordinary/target.jpg';
const SALE_IMAGE = 'https://example.test/cardsight-ordinary/sale.jpg';
const SALE_URL = 'https://www.ebay.com/itm/176000000131';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, catalog: Row[], detail: Row, pricing: Row, marketplace: Row, requests: URL[];
let decision: 'match' | 'no_match' | 'inconclusive';

function fixture(finish = 'Normal', candidateFinish = 'Regular', otherRelease = false) {
  const cardName = otherRelease ? 'Chikorita' : 'Nidoran Male';
  const setName = otherRelease ? 'Neo Genesis' : 'Base Set';
  const cardNumber = otherRelease ? '54' : '55';
  const year = otherRelease ? '2000' : '1999';
  const facts = { cardName, setName, cardNumber, year, language: 'English', cardType: 'Regular',
    finish, edition: '1st Edition', isGraded: 'No', rarity: 'Common' };
  target = { title: `${year} Pokemon ${cardName} ${finish} ${setName} #${cardNumber} 1st Edition English Raw`,
    category: 'pokemon', itemType: 'single_card', grade: null, certificationCompany: null,
    condition: 'mint', itemDetails: JSON.stringify(facts) };
  // All UUIDs, specimen images and USD31 transactions are synthetic. The provider
  // has an exact edition partition but deliberately NO Normal/Regular parallel.
  catalog = [{ id: CARD_ID, name: cardName, number: cardNumber, releaseName: setName,
    setName, releaseYear: year, language: 'English' }];
  detail = { ...wire(catalog[0]), parallels: [{ id: PARALLEL_ID, name: '1st Edition' }] };
  pricing = { graded: [], raw: { records: [{ id: 'synthetic-ordinary-sale', saleId: '176000000131',
    title: `${year} Pokemon ${cardName} ${candidateFinish} ${setName} #${cardNumber} 1st Edition English Raw`,
    cardName, cardNumber, setName, year, language: 'English', cardType: 'Regular', finish: candidateFinish,
    edition: '1st Edition', isGraded: 'No', rarity: 'Common', price: 31, currency: 'USD',
    date: '2026-12-09', source: 'ebay', listing_type: 'auction', parallel_id: PARALLEL_ID,
    parallel_name: '1st Edition', url: SALE_URL, image_url: SALE_IMAGE }] } };
  marketplace = { graded: [], raw: { records: [] } };
}
const member = (): Row => pricing.raw.records[0];
function targetDetails(patch: Row) {
  target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch });
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; requests = []; decision = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('CARDSIGHT_API_KEY', 'cardsight-ordinary-provider-key'); vi.stubEnv('DATABASE_URL', '');
  fixture();
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.cardsight.ai' && (!init?.method || init.method === 'GET')
      && new Headers(init?.headers).get('X-API-Key') === 'cardsight-ordinary-provider-key') {
      requests.push(url);
      if (url.pathname === '/v1/catalog/cards') return Response.json({ cards: wire(catalog), total_count: catalog.length, skip: 0, take: 5 });
      if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json(wire(detail));
      if (url.pathname === `/v1/marketplace/${CARD_ID}`) return Response.json(wire(marketplace));
      if (url.pathname === `/v1/pricing/${CARD_ID}`) return Response.json(wire(pricing));
      if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ series: [] });
      if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json({ total_population: 4 });
    }
    // Exercise the real failed direct/reader image recovery, never live network.
    if ((!init?.method || init.method === 'GET') && (url.href === SALE_URL
      || url.origin === 'https://r.jina.ai' && url.pathname.includes('176000000131'))) {
      return new Response('Synthetic listing has no specimen image', { status: 404 });
    }
    offline.denied.push(`Unexpected HTTP ${url.origin}${url.pathname}`);
    throw new Error('Unconfigured external HTTP is forbidden');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url');
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const indexes = [...new Set([...text.matchAll(/CANDIDATE (\d+)/g)].map(match => Number(match[1])))];
    if (!indexes.length || images.length !== indexes.length + 1 || images[0].image_url.url !== TARGET_IMAGE
      || images.slice(1).some((part: Row) => part.image_url.url !== SALE_IMAGE)) {
      offline.denied.push('Unexpected model image binding'); throw new Error('Unconfigured model request');
    }
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: indexes.map(candidateIndex => ({ candidateIndex,
      finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: 'Controlled synthetic response, not live specimen proof: ' + (match ? 'same identity and edition' : 'identity not confirmed'),
      visualDifferences: [], visualEvidence: { identityMatches: match, artworkMatches: match, dateMatches: match,
        varietyMatches: match, slabVisible: false, gradingLabelVisible: false, graderVisible: false,
        numericGradeVisible: false, gradeMatches: match, rawOrLooseVisible: true } })) }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(options: { targetImage?: boolean; protocol?: string } = {}) {
  const originals = wire({ target, catalog, detail, pricing, marketplace });
  const hasImage = options.targetImage !== false;
  const packet: Row = wire(await caller().getCardsightAiData({ ...target,
    ...(hasImage ? { imageUrl: TARGET_IMAGE } : {}),
    ...(options.protocol ? { displayProtocolVersion: options.protocol } : {}) } as any));
  const auditTarget = { ...buildApprovalTargetInput(target as any),
    ...(hasImage ? { approvalTargetImageReference: TARGET_IMAGE } : {}) };
  const intake = buildItemAuditSubmission([{ id: 'cardsight_ai', label: 'Cardsight.ai', kind: 'market_completed', packet }], 'ordinary-finish-run');
  const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  const profile = audit.snapshot.profile;
  const outcome = { side: 'item_a', requestRunId: 'ordinary-finish-run', submitted: wire(intake.submitted),
    analysisRunId: audit.analysisRunId, finalRows: profile.comparables } as const;
  const reconciled = reconcileCandidateFinalUse(intake.sources[0].rows, outcome, { side: 'item_a', sourceId: 'cardsight_ai' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: intake.sources[0].rows,
      sourceLabel: 'Cardsight.ai', targetImageUrl: hasImage ? TARGET_IMAGE : undefined }) }));
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
  expect({ target, catalog, detail, pricing, marketplace }).toEqual(originals);
  if (packet.raw.detail !== null) expect(packet.raw.detail).toEqual(originals.detail);
  if (packet.raw.pricing !== null) expect(packet.raw.pricing).toEqual(originals.pricing);
  expect(html).not.toMatch(/<script\b|provenanceToken|identityApproval|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i);
  return { packet, auditTarget, intake, normalized, profile, reconciled, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function acquisitionHeld(result: Result) {
  expect(result.packet.status).toBe('review_required'); expect(result.packet.sales).toEqual([]);
  expect(result.packet.raw.pricing).toBeNull(); expect(result.packet.raw.marketplace).toBeNull();
  expect(requests.some(url => /\/(?:pricing|marketplace|population)\//.test(url.pathname))).toBe(false);
  expect(offline.model).not.toHaveBeenCalled(); expect(result.intake.submitted).toEqual([]);
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
}
function noValue(result: Result) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const row of result.normalized) expect(getVerifiedIdentityApproval(row, result.auditTarget as any)).toBeNull();
}
function valued(result: Result) {
  expect(result.packet.status).toBe('success');
  expect(result.packet.parallel).toMatchObject({ id: PARALLEL_ID, name: '1st Edition', status: 'exact' });
  const marketRequests = requests.filter(url => /\/(?:pricing|marketplace)\//.test(url.pathname));
  expect(marketRequests.length).toBeGreaterThan(0);
  expect(marketRequests.every(url => url.searchParams.get('parallel_id') === PARALLEL_ID && !url.searchParams.has('grade_id'))).toBe(true);
  expect(result.intake.submitted).toHaveLength(1); expect(offline.model).toHaveBeenCalledTimes(1);
  const row = result.intake.submitted[0];
  expect(row).toMatchObject({ price: 31, currency: 'USD', date: '2026-12-09', cardsightGradePartition: 'raw',
    grade: null, certificationCompany: null });
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.identityApproval).toMatchObject({ status: 'approved' });
  expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(result.normalized).toHaveLength(1);
  expect(result.normalized[0].analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', normalizationEligible: true });
  expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
  expect(getVerifiedIdentityApproval(wire(result.normalized[0]), result.auditTarget as any)).toBeNull();
  expect(result.profile.primaryValue).toBe(31); expect(result.profile.authoritativeSaleCount).toBe(1);
  expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(result.reconciled[0].candidatePricingLink).toBe('resolved'); expect(result.html).toContain('USED IN VALUATION');
}

describe('Cardsight ordinary Pokémon finish: actual route → signed JSON → intake → normalization → final audit → React', () => {
  it.each([['Normal', 'Regular'], ['Regular', 'Normal']] as const)(
    'values Nidoran target %s against independent %s without demanding an ordinary named parallel', async (finish, candidateFinish) => {
      fixture(finish, candidateFinish); const result = await route(); valued(result);
      expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '1999', name: 'Nidoran Male', number: '55' });
      const finishRow = result.intake.submitted[0].metadataFieldComparisons.find((row: Row) => row.fieldKey === 'finish');
      expect(finishRow, JSON.stringify(finishRow)).toMatchObject({ targetValue: finish, candidateValue: candidateFinish, status: 'match' });
      expect(finishRow.rankingContribution).toMatchObject({ matched: true, potentialPoints: 10, awardedPoints: 10 });
      expect(result.intake.submitted[0].metadataMatchScore).toBeGreaterThanOrEqual(60);
      expect(result.html).toContain(finish); expect(result.html).toContain(candidateFinish);
    });
  it('preserves native sixty-point threshold and bounded 8/6/4/4 review caps', () => {
    expect([59, 60, 70, 80, 90].map(score => pokemonVisualCap(score))).toEqual([0, 4, 4, 6, 8]);
    expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
  });
  it('values an independent Chikorita Neo Genesis exact first edition release', async () => {
    fixture('Regular', 'Normal', true); const result = await route(); valued(result);
    expect(Object.fromEntries(requests[0].searchParams)).toEqual({ take: '5', year: '2000', name: 'Chikorita', number: '54' });
  });
  it('accepts new server ordinary-finish-v8 protocol', async () => {
    valued(await route({ protocol: 'cardsight-pokemon-ordinary-finish-v8' }));
  });
  it('retains legacy server printing-graders-v7 protocol', async () => {
    valued(await route({ protocol: 'cardsight-pokemon-printing-graders-v7' }));
  });
  it('supports the existing exact edition route without finish declarations as a fixture control', async () => {
    targetDetails({ finish: undefined }); target.title = target.title.replace(' Normal ', ' ');
    delete member().finish; member().title = member().title.replace(' Regular ', ' ');
    valued(await route());
  });
  it.each(['no_match', 'inconclusive'] as const)('preserves actual deciding %s through final audit and UI', async value => {
    decision = value; const result = await route();
    expect(result.packet.status).toBe('success'); expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(result.intake.submitted).toHaveLength(1); expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe(value);
    noValue(result); expect(result.profile.comparables[0].valuationUse?.use.code).toBe(value === 'no_match' ? 'FINAL_HARD_EXCLUDED' : 'REVIEW_REQUIRED');
  });
  it.each(['Holo', 'Reverse Holo'] as const)('retains genuine candidate %s opposition independently of edition selection', async finish => {
    member().finish = finish; member().title = member().title.replace(' Regular ', ` ${finish} `);
    const result = await route(); expect(result.packet.status).toBe('success'); expect(result.intake.submitted).toHaveLength(1);
    expect(offline.model).not.toHaveBeenCalled(); noValue(result);
    expect(result.intake.submitted[0].visualExecution.hardExclusion).toBe(true);
  });
  it('retains an opposing original finish alias instead of hiding it behind Regular', async () => {
    member().metadata = { finishVariant: 'Holo' };
    const result = await route(); expect(result.packet.status).toBe('success'); expect(result.intake.submitted).toHaveLength(1); noValue(result);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('rejects provider base Holo evidence against ordinary non-holo target before pricing', async () => {
    detail.finish = 'Holo'; acquisitionHeld(await route());
  });
  it('does not clear candidate Unlimited opposition with the exact target edition partition', async () => {
    member().edition = 'Unlimited'; member().title = member().title.replace('1st Edition', 'Unlimited');
    const result = await route(); expect(result.packet.status).toBe('success'); expect(result.intake.submitted).toHaveLength(1); noValue(result);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each(['missing', 'ambiguous'] as const)('holds %s first-edition provider partition without arbitrary selection', async kind => {
    detail.parallels = kind === 'missing' ? [] : [...detail.parallels, { id: 'synthetic-second-edition-id', name: '1st Edition' }];
    acquisitionHeld(await route());
  });
  it.each(['target', 'candidate'] as const)('holds missing %s specimen image without using a catalog substitute', async missing => {
    if (missing === 'candidate') { delete member().image_url; detail.imageUrl = SALE_IMAGE; }
    const result = await route({ targetImage: missing !== 'target' });
    expect(result.packet.status).toBe('success'); expect(result.intake.submitted).toHaveLength(1);
    expect(offline.model).not.toHaveBeenCalled(); noValue(result);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('REVIEW_REQUIRED');
  });
  it.each([['missing', null], ['zero', 0], ['negative', -31], ['malformed', 'not-a-price']] as const)(
    'holds %s sold price rather than inventing usable USD authority', async (_case, price) => {
      member().price = price; const result = await route(); expect(result.packet.status).toBe('success'); noValue(result);
    });
  it.each([['missing', null], ['malformed', 'not-a-date'], ['future', '2027-01-01']] as const)(
    'holds %s sold date', async (_case, date) => {
      member().date = date; const result = await route(); expect(result.packet.status).toBe('success'); noValue(result);
    });
  it('keeps an older completed Match historic, not current value', async () => {
    member().date = '2025-11-16'; const result = await route();
    expect(result.packet.status).toBe('success'); expect(candidateVisualFinalDecision(result.intake.submitted[0])).toBe('match');
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
  });
  it('keeps successful empty executed pricing distinct from acquisition hold without inventing a sale', async () => {
    pricing.raw.records = []; const result = await route();
    expect(result.packet.status).toBe('success'); expect(result.packet.raw.pricing).toEqual(pricing);
    expect(requests.some(url => url.pathname === `/v1/pricing/${CARD_ID}`)).toBe(true);
    expect(result.intake.submitted).toEqual([]); expect(offline.model).not.toHaveBeenCalled(); noValue(result);
  });
  it('never values unpriced provider search-link record', async () => {
    member().price = null; member().date = null; member().url = 'https://www.ebay.com/sch/i.html?_nkw=synthetic-nidoran';
    const result = await route(); expect(result.packet.status).toBe('success'); noValue(result);
  });
  it('reconstructs signed USD31 despite browser price overlay and rejects unsigned actual Match', async () => {
    const result = await route(); valued(result);
    const changed = { ...wire(result.intake.submitted[0]), price: 1 };
    const boundaries = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
    const signed = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(signed.snapshot.profile.primaryValue).toBe(31);
    delete changed.provenanceToken;
    const unsigned = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(unsigned.snapshot.profile.primaryValue).toBeNull(); expect(unsigned.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(boundaries);
  });
});
