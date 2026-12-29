import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Synthetic offline route: only external HTTP/model and forbidden database are
// replaced. Protected route, native review, JSON, Item A audit and SSR are real.
const offline = vi.hoisted(() => {
  vi.stubEnv('JWT_SECRET', 'unopened-route-synthetic-signing-key'); vi.stubEnv('DATABASE_URL', '');
  return { fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('Unopened route tests forbid database access'); }) };
});
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { testAIRouter } from './testAIRouter';
import { buildVisualTargetMetadata, pokemonVisualScore } from './testAiVisualSourceFilter';
import { currentMarketContextAdmission, currentMarketContextGradingHold } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, EBAY_VISUAL_REVIEW_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

const CLIENT = 'unopened-synthetic-client', SECRET = 'unopened-synthetic-secret', TOKEN = 'unopened-synthetic-token';
const TARGET_IMAGE = 'https://example.test/unopened/target.jpg', IMAGE = 'https://example.test/unopened/candidate.jpg';
const TARGET_DETAILS = { productName: 'Pokemon TCG', setName: 'Scarlet & Violet', productType: 'Build & Battle Box',
  language: 'English', year: '2023', factorySealed: 'Yes', isGraded: 'No', quantity: '1' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
type Row = Record<string, any>;
let target: Row, provider: Row, decision: 'match' | 'no_match' | 'inconclusive', missing: boolean;
const caller = () => testAIRouter.createCaller({ user: { role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const text = (request: Row) => request.messages.map((message: Row) => typeof message.content === 'string' ? message.content
  : message.content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n')).join('\n');
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; decision = 'match'; missing = false;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T17:00:00Z'));
  vi.stubEnv('DATABASE_URL', ''); vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: 'Pokemon TCG Scarlet & Violet Base Set Build & Battle Box New Factory Sealed', category: 'pokemon',
    itemType: 'unopened_product', condition: 'mint', itemDetails: JSON.stringify(TARGET_DETAILS) };
  provider = { itemId: 'synthetic-scarlet-build-battle', title: 'Pokemon TCG SV01 Scarlet & Violet Base Build and Battle Box Sealed/New',
    itemWebUrl: 'https://example.test/unopened/listing', price: { value: '40.00', currency: 'USD' },
    buyingOptions: ['FIXED_PRICE'], condition: 'New', image: { imageUrl: IMAGE },
    itemDetails: { productName: 'Pokemon TCG', setName: 'Scarlet & Violet', language: 'English', year: '2023', factorySealed: 'Yes' } };
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`) return Response.json({ access_token: TOKEN });
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search' && url.searchParams.get('q') && url.searchParams.get('limit') === '40'
        && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '') && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}')
        return Response.json({ total: 1, itemSummaries: Number(url.searchParams.get('offset')) === 0 ? [wire(provider)] : [] });
      if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`) return Response.json(wire(provider));
    }
    if (get && [provider.itemWebUrl, `https://r.jina.ai/${provider.itemWebUrl}`].includes(url.href)) return new Response('No synthetic image', { status: 404 });
    offline.denied.push(`${url.origin}${url.pathname}`); throw new Error('Only controlled eBay external HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url'), prompt = text(request);
    const index = prompt.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || images.length !== 2 || images[0].image_url?.url !== TARGET_IMAGE
      || images[1].image_url?.url !== IMAGE || !prompt.includes(target.title)) {
      offline.denied.push('unexpected model request'); throw new Error('Unconfigured model boundary');
    }
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: missing ? [] : [{ candidateIndex: Number(index),
      finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: match ? 'Controlled synthetic same offered factory-sealed product identity; not live photo verification.'
        : 'Controlled synthetic different or unresolved product identity.', visualDifferences: [],
      // No invented raw/loose, grading label or numeric-grade pixel evidence.
      visualEvidence: { identityMatches: match, artworkMatches: match, dateMatches: true, varietyMatches: true } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
async function run(image: string | null = TARGET_IMAGE) {
  const original = wire({ target, provider });
  const packet: Row = wire(await caller().getEbayData({ ...target, ...(image ? { imageUrl: image } : {}),
    includeVisualReview: true, visualReviewVersion: EBAY_VISUAL_REVIEW_VERSION } as any));
  expect(packet.error ?? null).toBeNull();
  const intake = wire(buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }], 'synthetic-unopened-audit'));
  const rows: Row[] = intake.sources[0].rows;
  expect(rows).toHaveLength(1); expect(intake.submitted).toEqual([]);
  const row = rows[0]; const rich = [...packet.visualFilter.listings, ...(packet.visualFilter.contextListings ?? [])][0];
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit: Row = wire(await caller().auditItemValuation({ item: { ...target, ...(image ? { approvalTargetImageReference: image } : {}) }, sales: intake.submitted } as any));
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', children:
    createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'eBay Active', targetImageUrl: image ?? undefined }) }));
  expect(html).not.toContain('USED IN VALUATION'); expect(wire({ target, provider })).toEqual(original);
  return { packet, row, rich, audit, html };
}
describe('Pokemon unopened product through real protected eBay and Item A audit', () => {
  it.each(['Build & Battle Box', 'Build and Battle Box'])('awards candidate-owned %s twenty points once, score eighty, context after real deciding Match', async form => {
    provider.title = provider.title.replace('Build and Battle Box', form);
    const result = await run(), score = pokemonVisualScore(result.rich, buildVisualTargetMetadata(target as any));
    expect(score.awards.filter(award => award.field === 'productType')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'productType')?.awardedPoints).toBe(20); expect(score.score).toBe(80);
    expect(result.row.metadataMatchScore).toBe(80); expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(currentMarketContextGradingHold(result.row)).toBeNull(); expect(currentMarketContextAdmission(result.row).eligible).toBe(true);
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 40, high: 40, average: 40 });
    expect(result.html).toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"'); expect(result.html).toContain('MATCH CONFIRMED');
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
  it('uses another release and unopened product without item-specific title exceptions', async () => {
    const details = { ...TARGET_DETAILS, setName: 'Stellar Crown', productType: 'Booster Box', year: '2024' };
    target.title = 'Pokemon TCG Stellar Crown Booster Box Factory Sealed'; target.itemDetails = JSON.stringify(details);
    provider.title = 'Pokemon TCG Stellar Crown Booster Box Factory Sealed'; provider.itemDetails.setName = 'Stellar Crown'; provider.itemDetails.year = '2024';
    const result = await run(); expect(result.row.metadataMatchScore).toBe(80); expect(currentMarketContextAdmission(result.row).eligible).toBe(true);
  });
  it('does not award a second type component when matching structured type is also present', async () => {
    provider.itemDetails.productType = 'Build & Battle Box'; const result = await run();
    const score = pokemonVisualScore(result.rich, buildVisualTargetMetadata(target as any));
    expect(score.score).toBe(80); expect(score.awards.filter(award => award.field === 'productType')).toHaveLength(1);
  });
  it('does not mistake generic provider configuration or internal pack/card counts for the offered box type', async () => {
    provider.localizedAspects = [{ name: 'Configuration', value: 'Pack' }, { name: 'Number of Packs', value: '4' }, { name: 'Number of Cards', value: '40' }];
    const result = await run(), score = pokemonVisualScore(result.rich, buildVisualTargetMetadata(target as any));
    expect(score.awards.find(award => award.field === 'productType')).toMatchObject({ awardedPoints: 20, source: 'title' });
    expect(result.row.metadataMatchScore).toBe(80);
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });
  it.each(['no_match', 'inconclusive'] as const)('preserves deciding %s and excludes its ask despite matching metadata', async value => {
    decision = value; const result = await run();
    expect(candidateVisualFinalDecision(result.row)).toBe(value); expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
    expect(summarizeCurrentMarketPrices([result.row]).count).toBe(0);
  });
  it('does not admit a missing usable model response', async () => {
    missing = true; const result = await run(); expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  });
  it('does not admit missing target image or invent an image Match', async () => {
    const result = await run(null); expect(offline.model).not.toHaveBeenCalled(); expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  });
  it('retains explicit opposing original product type despite the matching box title', async () => {
    provider.itemDetails.productType = 'Booster Pack'; const result = await run();
    expect(pokemonVisualScore(result.rich, buildVisualTargetMetadata(target as any)).awards.some(award => award.field === 'productType')).toBe(false);
    expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
  });
  it('retains genuine opened-state opposition and original quantity-two offers', async () => {
    provider.title = 'Pokemon TCG Scarlet & Violet Build and Battle Box Opened Lot of 2'; provider.itemDetails.factorySealed = 'No';
    provider.itemDetails.quantity = '2'; const result = await run(); expect(currentMarketContextAdmission(result.row).eligible).toBe(false);
    expect(offline.model).not.toHaveBeenCalled();
  });
});
