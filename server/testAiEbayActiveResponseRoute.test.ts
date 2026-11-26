import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Offline route forbids DB'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'response-route-synthetic-signing-key', appId: 'offline-response-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { testAIRouter } from './testAIRouter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
const TARGET_IMAGE = 'https://example.test/response-route/target.jpg';
const GALLERY = Array.from({length: 8}, (_, i) => `https://example.test/response-route/photo-${i}.jpg`);
const TEXT = '<p>Original provider description and condition evidence.</p>'.repeat(2000);
const TARGET = { title: '1950 MINT SILVER SET of U.S. COINS LUSTROUS BRILLIANT UNCIRCULATED', category: 'coins', itemType: 'coin_set', condition: 'raw',
  itemDetails: JSON.stringify({ setName: 'Silver Set', year: '1950', country: 'United States', numberOfCoins: 5, isGraded: 'No' }) };
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: {headers: {}} as any, res: {} as any });
let rows: Row[];
function provider(patch: Row = {}): Row {
  return { itemId: 'v1|176195005001|0', title: '1950 United States Mint Proof Silver 5-Coin Set-Hard Plastic Case',
    itemWebUrl: 'https://www.ebay.com/itm/176195005001', price: { value: '600', currency: 'USD' },
    buyingOptions: ['FIXED_PRICE'], image: {imageUrl: GALLERY[0]}, imageUrls: GALLERY,
    additionalImages: GALLERY.slice(1).map(imageUrl => ({imageUrl})), condition: 'Uncirculated',
    description: TEXT, lotQuantity: 5, saleForm: 'bundle',
    taxes: [{taxJurisdiction: {regionType: 'COUNTRY', regionName: 'Unused tax machinery '.repeat(10000)}}],
    shipToLocations: {regionIncluded: [{regionName: 'Unused shipping region '.repeat(10000)}]},
    shippingOptions: [{shippingCost: {value: '100', currency: 'USD'}}],
    tax: 'unknown', shipping: 'excluded', buyerPremium: 'included', customDeclaredIdentity: false, ...patch };
}
async function run(input = rows) {
  rows = input;
  return await caller().getEbayData({...TARGET, imageUrl: TARGET_IMAGE, includeVisualReview: true, statedTradeValue: 600}) as Row;
}
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; rows = [provider()];
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'response-route-synthetic-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'response-route-synthetic-secret');
  for (const method of ['log','info','warn','error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST')
      return {ok: true, status: 200, json: async () => ({access_token: 'response-route-synthetic-token'})};
    if (url.origin === 'https://api.ebay.com' && new Headers(init?.headers).get('Authorization') === 'Bearer response-route-synthetic-token') {
      if (url.pathname === '/buy/browse/v1/item_summary/search') return {ok: true, status: 200, json: async () => ({itemSummaries: url.searchParams.get('offset') === '0' ? structuredClone(rows) : []})};
      const detail = rows.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
      if (detail) return {ok: true, status: 200, json: async () => structuredClone(detail)};
    }
    offline.denied.push('unconfigured HTTP'); throw new Error('Only exact synthetic HTTP allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || !text.includes('strict visual identity reviewer')) {
      offline.denied.push('unconfigured model'); throw new Error('Only synthetic set visual allowed');
    }
    return {choices: [{message: {content: JSON.stringify({reviews: [{candidateIndex: Number(index), verdict: 'match', confidence: 'high',
      rationale: 'Synthetic comparison confirms the same raw five-coin set.', visualDifferences: [], visualEvidence: {
        identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false,
        dateMatches: true, varietyMatches: true, mintMarkMatches: true, denominationMatches: true,
      }}]})}}]};
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
describe('actual eBay Active compact final boundary', () => {
  it('enriches and visually confirms original rows, keeps full safety/gallery/whole-set evidence, emits no provider bulk', async () => {
    const original = structuredClone(rows);
    const result = await run();
    expect(result.error).toBeNull(); expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.listings[0]).toMatchObject({metadataMatchScore: 75, visualReviewStatus: 'match', price: 600});
    const row = result.visualFilter.listings[0];
    expect(row).toMatchObject({lotQuantity: 5, saleForm: 'bundle', description: TEXT, tax: 'unknown', shipping: 'excluded', customDeclaredIdentity: false});
    expect(row.imageUrls).toEqual(GALLERY);
    expect(row.metadataFieldComparisons).toEqual(result.listings[0].metadataFieldComparisons);
    expect(row.metadataRanking).toEqual(result.listings[0].metadataRanking);
    expect(row.taxes).toBeUndefined(); expect(row.shipToLocations).toBeUndefined();
    expect(row.marketplaceCandidate.rawMetadata.description).toBe(TEXT);
    expect(row.marketplaceCandidate.rawMetadata.taxes).toBeUndefined();
    expect(row.marketplaceCandidate.rawMetadata.marketplaceCandidate).toBeUndefined();
    expect(rows).toEqual(original);
    const intake = buildItemAuditSubmission([{id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result}]);
    expect(intake.submitted).toEqual([]);
    expect(candidateFinalDecision(intake.sources[0].rows[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(intake.sources[0].rows)).toEqual({count: 1, low: 600, high: 600, average: 600});
    const audit = await caller().auditItemValuation({item: TARGET, sales: intake.submitted});
    expect(audit.snapshot.profile.primaryValue).toBeNull();
  });
  it('keeps every outer-held candidate and does not dispatch images for a known contrary year', async () => {
    const result = await run([provider({title: '1951 United States Mint Proof Silver 5-Coin Set-Hard Plastic Case'})]);
    expect(result.error).toBeNull(); expect(offline.model).not.toHaveBeenCalled();
    expect(result.visualFilter.contextListings).toHaveLength(1);
    const held = result.visualFilter.contextListings[0];
    expect(held.metadataFieldComparisons.length).toBeGreaterThan(0);
    expect(held.visualExecution.hardExclusion).toBe(true);
    expect(held.description).toBe(TEXT); expect(held.imageUrls).toEqual(GALLERY);
    expect(held.taxes).toBeUndefined();
    expect(summarizeCurrentMarketPrices([held]).count).toBe(0);
  });
});
