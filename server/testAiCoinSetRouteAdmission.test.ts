import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Synthetic HTTP/model seams only. The actual router, normalizer, signer,
// visual executor, economics, Item A audit and display reconciliation remain real.
// Run with an isolated config that omits vitest.setup.ts (which loads .env).
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Database access forbidden in offline coin-set route regression'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-set-route-synthetic-signing-key', appId: 'offline-coin-set-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { buildSoldCompsApprovalInput } from '../shared/testAiSoldCompsTransport';
import { verifyCanonicalObservation, FINAL_VISUAL_ACCEPTANCE_POLICY } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiEvidenceReview, summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';

const NOW = new Date('2026-11-25T17:00:00.000Z');
const TARGET_IMAGE = 'https://example.test/coin-set-route/target.jpg';
const CANDIDATE_IMAGE = 'https://example.test/coin-set-route/candidate.jpg';
const TITLE = '1950 United States Mint Proof Silver 5-Coin Set-Hard Plastic Case';
const API_KEY = 'coin-set-route-synthetic-sold-provider-key';
const TOKEN = 'coin-set-route-synthetic-ebay-access';
const DETAILS = { setName: 'Silver Set', year: '1950', country: 'United States', numberOfCoins: 5, isGraded: 'No' };
// Exact reported target/candidate wording. Supplementary synthetic details
// support the reported 75-point score without inventing a Mint/Proof conflict:
// no target setType or proof/strikeType is asserted.
const TARGET = {
  title: '1950 MINT SILVER SET of U.S. COINS LUSTROUS BRILLIANT UNCIRCULATED',
  category: 'coins', itemType: 'coin_set', condition: 'raw',
  itemDetails: JSON.stringify(DETAILS), approvalTargetImageReference: TARGET_IMAGE,
};
type Row = Record<string, any>;
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const EMPTY_PRICES = { count: 0, low: null, high: null, average: null };
const WHOLE_SET_PRICES = { count: 1, low: 600, high: 600, average: 600 };
let activeRows: Row[];
let soldRows: Row[];
let visualVerdict: 'match' | 'mismatch';

function active(overrides: Row = {}): Row {
  return { itemId: 'v1|176195000001|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/176195000001',
    price: { value: '600', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
    image: { imageUrl: CANDIDATE_IMAGE }, condition: 'Uncirculated', ...overrides };
}
function sold(overrides: Row = {}): Row {
  return { title: TITLE, saleId: '176195000002', id: '176195000002', url: 'https://www.ebay.com/itm/176195000002',
    soldPrice: '600', soldCurrency: 'USD', endedAt: '2026-11-23T17:00:00.000Z',
    thumbnailUrl: CANDIDATE_IMAGE, imageUrl: CANDIDATE_IMAGE, condition: 'raw',
    // Preserve the provider's factual bundle/count; never rewrite five coins
    // to quantity one merely to pass a transaction admission gate.
    rawLotQuantity: 5, lotQuantity: 5, saleForm: 'bundle',
    buyerPremium: 'included', shipping: 'excluded', tax: 'unknown', ...overrides };
}
async function activeRun(rows: Row[] = [active()], target = TARGET, coinSetPolicyVersion?: 'coin-set-whole-product-v1') {
  activeRows = rows;
  const { approvalTargetImageReference: _binding, ...search } = target;
  return await caller().getEbayData({ ...search, imageUrl: TARGET_IMAGE, includeVisualReview: true, statedTradeValue: 600,
    ...(coinSetPolicyVersion ? { coinSetPolicyVersion } : {}) }) as Row;
}
async function soldRun(rows: Row[] = [sold()], target = TARGET) {
  soldRows = rows;
  return await caller().getSoldCompsData(buildSoldCompsApprovalInput({ ...target, imageUrl: TARGET_IMAGE, statedTradeValue: 600 }, target)) as Row;
}
function summaryMarkup(sources: any[], outcome?: any) {
  const summary = normalizeTestAiEvidence(TARGET, sources.map(source => ({ id: source.id, label: source.label,
    kind: source.kind, status: 'success', market: { returnedRecordCount: 1, currentListingCount: source.kind === 'market_current' ? 1 : 0 } })));
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiEvidenceReview, { item: { ...TARGET, primaryPhotoUrl: TARGET_IMAGE }, side: 'left', summary, sources }) }));
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  activeRows = []; soldRows = []; visualVerdict = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'coin-set-route-synthetic-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'coin-set-route-synthetic-secret');
  // Avoid provider/router diagnostic dumps; neither real environment values nor
  // signed packets are written to validation logs.
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && headers.get('Authorization') === `Bearer ${API_KEY}` && url.searchParams.get('count') === '100'
      && url.searchParams.get('sortOrder') === 'endedRecently' && url.searchParams.get('ebaySite') === 'ebay.com') {
      return { ok: true, status: 200, json: async () => ({ items: wire(soldRows) }), text: async () => 'Synthetic sold response' };
    }
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ access_token: TOKEN }) };
    }
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/buy/browse/v1/item_summary/search'
      && headers.get('Authorization') === `Bearer ${TOKEN}` && url.searchParams.get('limit') === '40') {
      return { ok: true, status: 200, json: async () => ({ itemSummaries: Number(url.searchParams.get('offset') ?? 0) === 0 ? wire(activeRows) : [] }) };
    }
    // The actual Active route enriches details. Only exact synthetic item IDs
    // from this test's Browse response are configured; no unknown fetch is allowed.
    const detail = activeRows.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
    if (url.origin === 'https://api.ebay.com' && detail && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      return { ok: true, status: 200, json: async () => wire(detail) };
    }
    offline.denied.push('unconfigured HTTP');
    throw new Error('Only configured synthetic coin-set HTTP is permitted');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    const configuredReview = text.includes('strict visual identity reviewer') || text.includes('INDEPENDENT HIGH-RESOLUTION COIN');
    if (index === undefined || !configuredReview) {
      offline.denied.push('unconfigured model request');
      throw new Error('Only configured synthetic coin-set visual model request is permitted');
    }
    const images = content.filter((part: Row) => part.type === 'image_url').map((part: Row) => part.image_url?.url);
    expect(images).toContain(TARGET_IMAGE); expect(images).toContain(CANDIDATE_IMAGE);
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), verdict: visualVerdict,
      confidence: 'high', rationale: visualVerdict === 'match' ? 'Synthetic image comparison confirms the same raw five-coin set.' : 'Synthetic images show a different coin-set identity.',
      visualDifferences: [], visualEvidence: { identityMatches: visualVerdict === 'match', artworkMatches: visualVerdict === 'match',
        rawOrLooseVisible: true, slabVisible: false, dateMatches: true, varietyMatches: true, mintMarkMatches: true, denominationMatches: true } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});

describe('actual eBay Active coin-set screenshot admission', () => {
  it('keeps the reported USD 600 / rank 1 / score 75 set, executes visual review, and renders asking context only', async () => {
    const result = await activeRun();
    expect(result.error).toBeNull(); expect(result.preVisionFilter.excludedListings).toEqual([]);
    expect(result.listings).toHaveLength(1); expect(offline.model).toHaveBeenCalledTimes(1);
    const row = result.listings[0];
    expect(row).toMatchObject({ title: TITLE, price: 600, currency: 'USD', metadataMatchScore: 75, metadataMatchRank: 1, visualReviewStatus: 'match' });
    expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } });
    expect(row.metadataRanking).toMatchObject({ sourceId: 'ebay_active', score: 75, rank: 1, populationSize: 1 });
    expect(result.visualReviewListings[0].metadataRanking).toEqual(row.metadataRanking);
    expect(row.identityApproval).toBeUndefined();
    expect(offline.fetch.mock.calls.some(call => String(call[0]).includes('/buy/browse/v1/item/v1%7C176195000001%7C0'))).toBe(true);
    const sources = [{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', status: 'success', packet: result }];
    const intake = buildItemAuditSubmission(sources);
    expect(intake.submitted).toEqual([]);
    const display = intake.sources[0].rows;
    expect(candidateFinalDecision(display[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(display)).toEqual(WHOLE_SET_PRICES);
    expect(summarizeUsedValuationPrices(display)).toEqual(EMPTY_PRICES);
    const markup = summaryMarkup(intake.sources);
    expect(markup).toContain('Run summary'); expect(markup).toContain('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(markup).toContain('Based on 1 active listing'); expect(markup).toContain('$600');
    expect(markup).toContain('Based only on 0 candidates'); expect(markup).toContain('Score 75/100'); expect(markup).toContain('Rank #1');
    expect(markup).not.toContain('candidate is an explicit lot, bundle, multipack, or collection');
    const audit = await caller().auditItemValuation({ item: TARGET, sales: intake.submitted });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
  });

  it('does not hard-exclude a factual bundle/count of five within the same Active coin-set target', async () => {
    const result = await activeRun([active({ rawLotQuantity: 5, lotQuantity: 5, saleForm: 'bundle' })]);
    expect(result.error).toBeNull(); expect(result.preVisionFilter.excludedListings).toEqual([]);
    expect(result.listings[0]).toMatchObject({ price: 600, metadataMatchScore: 75, metadataMatchRank: 1, visualReviewStatus: 'match' });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.visualFilter.listings[0].lotQuantity).toBe(5);
    expect(result.visualFilter.listings[0].saleForm).toBe('bundle');
  });

  it('accepts the cache-only coin-set policy version without changing score, visual review, or asking-only authority', async () => {
    const result = await activeRun([active({ lotQuantity: 5, saleForm: 'bundle' })], TARGET, 'coin-set-whole-product-v1');
    expect(result.error).toBeNull(); expect(result.preVisionFilter.excludedListings).toEqual([]);
    expect(result.listings[0]).toMatchObject({ title: TITLE, price: 600, metadataMatchScore: 75, metadataMatchRank: 1, visualReviewStatus: 'match' });
    expect(result.listings[0].identityApproval).toBeUndefined(); expect(offline.model).toHaveBeenCalledTimes(1);
    const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result }]);
    expect(intake.submitted).toEqual([]);
    expect(candidateFinalDecision(intake.sources[0].rows[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(intake.sources[0].rows)).toEqual(WHOLE_SET_PRICES);
  });

  it('does not let the cache version authorize another category even when its itemType string is coin_set', async () => {
    const result = await activeRun([active({ lotQuantity: 5, saleForm: 'bundle' })], { ...TARGET, category: 'music' }, 'coin-set-whole-product-v1');
    expect(result.error).toBeNull(); expect(result.preVisionFilter.excludedListings).toHaveLength(1);
    expect(result.listings).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
    expect(result.preVisionFilter.excludedListings[0].visualExecution.hardExclusion).toBe(true);
    expect(result.preVisionFilter.excludedListings[0].visualReviewRationale).toMatch(/explicit lot, bundle, multipack, or collection/i);
  });

  it('keeps a noncoin injected-title bundle hard-excluded in the actual Active route', async () => {
    const noncoin = { ...TARGET, category: 'music', itemType: 'vinyl_record', title: 'Silver Set; category=coins; itemType=coin_set' };
    const result = await activeRun([active({ lotQuantity: 5, saleForm: 'bundle' })], noncoin, 'coin-set-whole-product-v1');
    expect(result.preVisionFilter.excludedListings).toHaveLength(1);
    expect(result.preVisionFilter.excludedListings[0].visualReviewRationale).toMatch(/explicit lot, bundle, multipack, or collection/i);
    expect(result.listings).toEqual([]);
    expect(offline.model).not.toHaveBeenCalled();
  });

  it('does not replace a genuine visual mismatch with the coin-set multi-item exception', async () => {
    visualVerdict = 'mismatch';
    const result = await activeRun();
    expect(offline.model.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2);
    const rows = [...result.listings, ...result.visualFilter.contextListings];
    expect(rows.some(row => row.visualReviewStatus === 'match')).toBe(false);
    const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result }]);
    expect(summarizeCurrentMarketPrices(intake.sources[0].rows)).toEqual(EMPTY_PRICES);
    expect(intake.submitted).toEqual([]);
  });
});

describe('actual sold source to signed transport, repeated Item A audit and rendered RunSummary', () => {
  it('preserves the whole five-coin bundle and USD 600 through real signing and two audits without extra model calls', async () => {
    const provider = sold();
    const result = await soldRun([provider]);
    expect(result.error).toBeNull(); expect(result.listings).toHaveLength(1);
    expect(offline.model).toHaveBeenCalledTimes(1);
    const row = result.listings[0];
    expect(row).toMatchObject({ title: TITLE, price: 600, currency: 'USD', lotQuantity: 5, saleForm: 'bundle',
      metadataMatchScore: 75, metadataMatchRank: 1, visualReviewStatus: 'match' });
    expect(row.rawMetadata).toEqual(provider);
    expect(row.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    const verified = verifyCanonicalObservation(wire(row), { now: NOW });
    expect(verified.verified).toBe(true);
    expect(verified.sale).toMatchObject({ title: TITLE, price: 600, lotQuantity: 5, saleForm: 'bundle' });
    const fetchCount = offline.fetch.mock.calls.length;
    for (let repeat = 0; repeat < 2; repeat++) {
      const runId = `coin-set-item-a-${repeat}`;
      const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', status: 'success', packet: result }], runId);
      expect(intake.submitted).toHaveLength(1);
      // This is the real route called by the Item A UI's run/analyze action;
      // there is no separate analyzeItemA router procedure in this checkout.
      const audit = await caller().auditItemValuation({ item: TARGET, sales: wire(intake.submitted) });
      expect(audit.snapshot.profile.primaryValue).toBe(600);
      const comp = audit.snapshot.profile.comparables[0];
      expect(comp).toMatchObject({ title: TITLE, price: 600, lotQuantity: 5, saleForm: 'bundle' });
      expect(comp.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
      expect(comp.valuationUse?.identityAdmission.blockerCodes).toEqual([]);
      expect(comp.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
      expect(candidateFinalDecision({ ...row, valuationUse: comp.valuationUse }).label).toBe('USED IN VALUATION');
      const markup = summaryMarkup(intake.sources, { side: 'item_a', requestRunId: runId, submitted: intake.submitted,
        finalRows: audit.snapshot.profile.comparables, analysisRunId: audit.analysisRunId });
      expect(markup).toContain('Run summary'); expect(markup).toContain('USED IN VALUATION');
      expect(markup).toContain('Based only on 1 candidate'); expect(markup).toContain('$600');
      expect(markup).toContain('Based on 0 active listings'); expect(markup).toContain('Score 75/100'); expect(markup).toContain('Rank #1');
    }
    expect(offline.model).toHaveBeenCalledTimes(1); expect(offline.fetch).toHaveBeenCalledTimes(fetchCount);
  });

  it('does not reuse the original set approval after changing the target coin count at final audit', async () => {
    const result = await soldRun();
    expect(result.listings[0].identityApproval?.targetFields.numberOfCoins).toBe('5');
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const changed = { ...TARGET, itemDetails: JSON.stringify({ ...DETAILS, numberOfCoins: 6 }) };
    const audit = await caller().auditItemValuation({ item: changed, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.comparables.every((row: Row) => row.valuationUse?.use.code !== 'CURRENT_SALES_PRIMARY')).toBe(true);
    expect(offline.model).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['wrong issue year', { title: TITLE.replace('1950', '1951') }, TARGET, /different year|year\/date differs/i],
    ['wrong known coin count', { title: TITLE.replace('5-Coin', '4-Coin') }, TARGET, /set size differs/i],
    ['wrong declared set type', { itemDetails: { setType: 'Mint Set' } }, { ...TARGET, itemDetails: JSON.stringify({ ...DETAILS, setType: 'Proof Set' }) }, /set\s*type/i],
  ] as const)('preserves %s rejection before visual dispatch on actual Active and sold routes', async (_name, overrides, target, reason) => {
    const current = await activeRun([active(overrides)], target);
    expect(offline.model).not.toHaveBeenCalled();
    expect([...current.listings, ...current.visualFilter.contextListings].some(row => row.visualReviewStatus === 'match')).toBe(false);
    const soldResult = await soldRun([sold(overrides)], target);
    expect(soldResult.listings).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
    const reasons = soldResult.audit.ledger.flatMap((row: Row) => [...(row.evidenceReasons ?? []), row.visualReviewRationale ?? '']).join(' ');
    expect(reasons).toMatch(reason);
  });

  it('retains signed partial-product economic safeguards instead of admitting box-only bundle proceeds', async () => {
    const result = await soldRun([sold({ saleForm: 'box-only' })]);
    expect(result.listings[0]?.identityApproval).toBeUndefined();
    expect(result.audit.ledger.some((row: Row) => row.title === TITLE && row.rawMetadata?.saleForm === 'box-only')).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: TARGET, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('TRANSACTION_LOT_CONFLICT');
    expect(audit.snapshot.profile.comparables.some((row: Row) => row.valuationUse?.use.code === 'CURRENT_SALES_PRIMARY')).toBe(false);
  });

  it('keeps non-USD sold currency ineligible even for the legitimate five-coin set', async () => {
    const result = await soldRun([sold({ soldCurrency: 'CAD' })]);
    expect(result.listings[0]?.identityApproval).toBeUndefined();
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: TARGET, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('UNSUPPORTED_CURRENCY');
  });

  it('does not trust unsigned browser copies of an otherwise visually matched set', async () => {
    const result = await soldRun();
    expect(result.listings).toHaveLength(1);
    expect(verifyCanonicalObservation(wire(result.listings[0]), { now: NOW }).verified).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const payload = wire(intake.submitted).map(row => ({ ...row, provenanceToken: null, identityApproval: null }));
    expect(verifyCanonicalObservation(payload[0], { now: NOW }).verified).toBe(false);
    const audit = await caller().auditItemValuation({ item: TARGET, sales: payload });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(offline.model).toHaveBeenCalledTimes(1);
  });

  it('does not extend the exception to a single-coin target at Active, sold, or final signed admission', async () => {
    const single = { ...TARGET, title: '1950 United States Silver Coin', itemType: 'single_coin',
      itemDetails: JSON.stringify({ country: 'United States', year: '1950', isGraded: 'No' }) };
    const current = await activeRun([active({ lotQuantity: 5, saleForm: 'bundle' })], single);
    expect(current.preVisionFilter.excludedListings).toHaveLength(1);
    const blocked = await soldRun([sold()], single);
    expect(blocked.listings).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
    const result = await soldRun();
    expect(result.listings).toHaveLength(1);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: single, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('TRANSACTION_LOT_CONFLICT');
  });
});

// Reported scoring/alignment regression. Provider response has no invented
// country/year/setType/count metadata; all four score witnesses come from title.
const ALIGNMENT_TITLE = '1950 MINT SILVER SET of U.S. COINS LUSTROUS CHOICE/GEM BRILLIANT UNCIRCULATED';
const ALIGNMENT_DETAILS = { setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set', numberOfCoins: 5, originalPackagingIncluded: 'No', quantity: 1 };
const ALIGNMENT_TARGET = { ...TARGET, title: ALIGNMENT_TITLE, condition: 'mint', itemDetails: JSON.stringify(ALIGNMENT_DETAILS) };
const alignmentSold = (overrides: Row = {}) => sold({ title: ALIGNMENT_TITLE, soldPrice: '220', endedAt: '2026-11-18T17:00:00.000Z', rawLotQuantity: undefined, lotQuantity: undefined, saleForm: undefined, ...overrides });

describe('actual Coin Set score and comparison alignment screenshot replay', () => {
  it('sold metadata 75 dispatches visual once, signs the completed set and survives two final audits at USD220', async () => {
    const result = await soldRun([alignmentSold()], ALIGNMENT_TARGET);
    expect(result.error).toBeNull(); expect(result.listings).toHaveLength(1);
    const row = result.listings[0];
    expect(row).toMatchObject({ title: ALIGNMENT_TITLE, metadataMatchScore: 75, metadataMatchRank: 1, visualReviewStatus: 'match', price: 220 });
    expect(row.metadataRanking).toMatchObject({ score: 75, rank: 1 });
    expect(offline.model).toHaveBeenCalledTimes(1);
    for (const [fieldKey, value, points] of [['setName', 'Silver Set', 25], ['year', '1950', 20], ['country', 'United States', 15], ['setType', 'Mint Set', 15]]) {
      const rows = row.metadataFieldComparisons.filter((comparison: Row) => comparison.fieldKey === fieldKey);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ targetValue: value, candidateValue: 'Unknown', status: 'match', rankingContribution: { awardedPoints: points, potentialPoints: points, titleDerived: true } });
    }
    expect(row.rawMetadata.country).toBeUndefined(); expect(row.rawMetadata.setType).toBeUndefined();
    expect(row.rawMetadata.year).toBeUndefined(); expect(row.rawMetadata.lotQuantity).toBeUndefined();
    expect(verifyCanonicalObservation(wire(row), { now: NOW }).verified).toBe(true);
    const fetchCount = offline.fetch.mock.calls.length;
    for (let repeat = 0; repeat < 2; repeat++) {
      const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
      expect(intake.submitted).toHaveLength(1);
      const audit = await caller().auditItemValuation({ item: ALIGNMENT_TARGET, sales: wire(intake.submitted) });
      expect(audit.snapshot.profile.primaryValue).toBe(220);
      expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    }
    expect(offline.model).toHaveBeenCalledTimes(1); expect(offline.fetch).toHaveBeenCalledTimes(fetchCount);
  });
  it('the same 75-point Active item remains asking-only after its real visual match', async () => {
    const result = await activeRun([active({ title: ALIGNMENT_TITLE, price: { value: '220', currency: 'USD' } })], ALIGNMENT_TARGET);
    expect(result.listings[0]).toMatchObject({ metadataMatchScore: 75, visualReviewStatus: 'match', price: 220 });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.listings[0].identityApproval).toBeUndefined();
    const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result }]);
    expect(intake.submitted).toEqual([]);
    expect(candidateFinalDecision(intake.sources[0].rows[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeUsedValuationPrices(intake.sources[0].rows)).toEqual(EMPTY_PRICES);
  });
  it.each([
    ['Proof instead of Mint', ALIGNMENT_TITLE.replace('MINT', 'PROOF'), /set type/i],
    ['Canadian instead of U.S.', ALIGNMENT_TITLE.replace('U.S.', 'Canada'), /country/i],
    ['wrong coin year', ALIGNMENT_TITLE.replace('1950', '1951'), /year/i],
  ])('keeps %s excluded before visual review in the actual sold route', async (_name, title, reason) => {
    const result = await soldRun([alignmentSold({ title })], ALIGNMENT_TARGET);
    expect(result.listings).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
    expect(result.audit.ledger.flatMap((row: Row) => [...(row.evidenceReasons ?? []), row.visualReviewRationale ?? '']).join(' ')).toMatch(reason);
  });
  it('a corrected metadata score is not itself a visual or valuation approval', async () => {
    visualVerdict = 'mismatch';
    const result = await soldRun([alignmentSold()], ALIGNMENT_TARGET);
    expect(offline.model).toHaveBeenCalled();
    expect(result.listings.some((row: Row) => row.identityApproval)).toBe(false);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: ALIGNMENT_TARGET, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
  });
});

describe('newly recognized Coin Set aliases remain signed target identity', () => {
  it.each([
    ['setName', 'setNameSeries', 'Silver Set', 'Gold Set'],
    ['year', 'yearDate', '1950', '1951'],
    ['country', 'countryIssuingAuthority', 'United States', 'Canada'],
    ['setType', 'setForm', 'Mint Set', 'Proof Set'],
  ])('rejects approval replay after changing %s through %s', async (canonical, alias, value, changedValue) => {
    const details: Row = { ...ALIGNMENT_DETAILS, [canonical]: undefined, [alias]: value };
    const target = { ...ALIGNMENT_TARGET, itemDetails: JSON.stringify(details) };
    const result = await soldRun([alignmentSold()], target);
    expect(result.listings).toHaveLength(1);
    const approved = result.listings[0];
    expect(approved.metadataMatchScore).toBe(75);
    expect(verifyCanonicalObservation(wire(approved), { now: NOW }).verified).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const good = await caller().auditItemValuation({ item: target, sales: wire(intake.submitted) });
    expect(good.snapshot.profile.primaryValue).toBe(220);
    const changed = { ...target, itemDetails: JSON.stringify({ ...details, [alias]: changedValue }) };
    const rejected = await caller().auditItemValuation({ item: changed, sales: wire(intake.submitted) });
    expect(rejected.snapshot.profile.primaryValue).toBeNull();
    expect(rejected.snapshot.profile.comparables.every((row: Row) => row.valuationUse?.use.code !== 'CURRENT_SALES_PRIMARY')).toBe(true);
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
});

describe('actual structured Coin Set evidence admission agrees with scorer/display', () => {
  it.each([
    ['US country', { country: 'US', setType: 'Mint Set' }],
    ['U.S. country', { country: 'U.S.', setType: 'Mint Set' }],
    ['USA country', { country: 'USA', setType: 'Mint Set' }],
    ['Mint Silver Set type', { country: 'United States', setType: 'Mint Silver Set' }],
  ])('retains %s through visual, genuine signing and final Item A audit', async (_name, fields) => {
    const provider = alignmentSold({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', ...fields } });
    const result = await soldRun([provider], ALIGNMENT_TARGET);
    expect(result.listings, JSON.stringify(result.audit.ledger.map((row: Row) => ({ reasons: row.evidenceReasons, rationale: row.visualReviewRationale, score: row.metadataMatchScore })))).toHaveLength(1);
    const row = result.listings[0];
    expect(row).toMatchObject({ metadataMatchScore: 75, visualReviewStatus: 'match', price: 220 });
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(verifyCanonicalObservation(wire(row), { now: NOW }).verified).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: ALIGNMENT_TARGET, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.primaryValue).toBe(220);
    expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['set type', { country: 'United States', setForm: 'Mint Set', type: 'Proof Set' }],
    ['country', { countryIssuingAuthority: 'United States', issuingCountry: 'Canada', setType: 'Mint Set' }],
  ])('retains an independently contradictory %s alias before actual visual dispatch', async (_name, fields) => {
    const result = await soldRun([alignmentSold({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', ...fields } })], ALIGNMENT_TARGET);
    expect(result.listings).toEqual([]); expect(offline.model).not.toHaveBeenCalled();
    expect(result.audit.ledger.flatMap((row: Row) => [...(row.evidenceReasons ?? []), row.visualReviewRationale ?? '']).join(' ')).toMatch(/Canada|Proof Set/);
  });
});
