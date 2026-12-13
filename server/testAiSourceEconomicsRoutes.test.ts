import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComparableTarget } from './testAiComparableEngine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TestAiCandidateStatus, TestAiSourceRelevanceSummary } from '../client/src/components/TestAiCandidateStatus';

// ONLY for the reviewed isolated Stage 6 importer. All unrelated provider/DB/
// model modules remain throwing virtual dependencies. These named lookup mocks
// supply actual adapter-shaped rows; they do NOT test the adapters' HTTP/parser.
// Router, mapping, visual policy, signer, verifier, normalizer and scorer are real.
const boundaries = vi.hoisted(() => ({
  card: vi.fn(), cardsight: vi.fn(), lelands: vi.fn(), pristine: vi.fn(), comic: vi.fn(), specialist: vi.fn(),
  fetch: vi.fn(), llm: vi.fn(), db: vi.fn(() => { throw new Error('Goldin route regression forbids DB access'); }), denied: [] as string[],
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'stage6-named-route-synthetic-signing-key-not-a-service-credential', appId: 'stage6-source-route-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: boundaries.llm }));
vi.mock('./db', () => ({ getDb: boundaries.db, requireDb: boundaries.db }));
vi.mock('./theCardApi', () => ({ lookupTheCardApi: boundaries.card }));
vi.mock('./cardsightAi', () => ({ lookupCardsightAi: boundaries.cardsight, splitCardsightMarketplacePartitions: (listings: any[]) => ({ primary: listings, secondary: [] }) }));
vi.mock('./parseAuctionMarketData', () => ({ lookupLelandsAuctions: boundaries.lelands, lookupPristineAuctions: boundaries.pristine,
  lookupCollectAuctions: () => { throw new Error('Unconfigured Collect acquisition forbidden'); } }));
vi.mock('./comicConnectMarketData', () => ({ lookupComicConnectSold: boundaries.comic }));
vi.mock('./specialistMarketplaceMarketData', () => ({ lookupSpecialistMarketplace: boundaries.specialist }));
import { analysisMarketSaleTransportSchema, testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { buildSoldCompsAnalysisSales } from '../shared/testAiSoldCompsTransport';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

const NOW = new Date('2026-11-09T12:00:00.000Z');
const SIGNING_KEY = 'stage6-named-route-synthetic-signing-key-not-a-service-credential';
const PROVIDER_KEY = 'stage6-source-synthetic-http-key-not-a-service-credential';
const IMAGE = 'https://example.test/stage6/source-target.jpg';
const CARD = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ year: '1996', manufacturer: 'Topps', player: 'Kobe Bryant', cardNumber: '138' }) };
const SIGNED = { title: 'Muhammad Ali signed boxing glove', category: 'autographs', itemType: 'signed_item',
  certificationCompany: 'Beckett Authentication Services',
  itemDetails: JSON.stringify({ signer: 'Muhammad Ali', signedItemType: 'Boxing Glove', authenticationCompany: 'Beckett Authentication Services' }) };
const ART = { title: 'John Byrne original comic art', category: 'comics', itemType: 'original_art',
  itemDetails: JSON.stringify({ artist: 'John Byrne', comicTitle: 'X-Men', artType: 'Published Page' }) };
const COMIC = { title: 'Amazing Spider-Man #300 CGC 9.8', category: 'comics', itemType: 'single_comic',
  grade: '9.8', certificationCompany: 'CGC', itemDetails: JSON.stringify({ comicTitle: 'Amazing Spider-Man', issueNumber: '300', year: '1988' }) };
type Row = Record<string, any>;
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any, req: { headers: {} } as any, res: {} as any });
let providerRows: Row[] = [];
let laterEbayFailure = false;
let ebayCalls = 0;
let cardVisualDecision: 'match' | 'no_match' = 'match';
function row(id: string, patch: Row = {}): Row {
  return { title: CARD.title, saleId: id, lotId: id, id, price: 120, currency: 'USD', date: '2026-11-01T00:00:00.000Z',
    url: `https://synthetic.invalid/lot/${id}`, imageUrl: `https://example.test/stage6/${id}.jpg`,
    completed: true, confirmed: true, saleStatus: 'completed', priceBasis: 'sold', identityMatched: true,
    valuationEligible: true, raw: { sentinel: `actual-raw-${id}` }, ...patch };
}
function result(sales: Row[], context: Row[] = [], patch: Row = {}) {
  return { status: 'success', query: 'unchanged synthetic acquisition query', sales, context,
    messages: ['synthetic provider message'], raw: { sentinel: 'provider-envelope' }, ...patch };
}
// Exact normalized keys from the actual adapter return expressions, without the
// common row() superset's saleId/id/confirmed/valuationEligible/evidence aliases.
// This remains a lookup-fixture boundary, NOT upstream HTTP/parser validation.
function lelandsRow(id: string, patch: Row = {}): Row {
  const sale = { sourceId: 'lelands', provider: 'Lelands via Parse.bot', title: CARD.title,
    url: `https://synthetic.invalid/lelands/lot/${id}`, lotId: id, auctionName: null, category: null,
    description: null, imageUrl: IMAGE, imageUrls: [], status: 'sold', sold: true, price: 120, currency: 'USD',
    priceBasis: 'sold_for_price_including_buyers_premium', buyersPremiumIncluded: true,
    date: '2026-11-01T00:00:00.000Z', datePrecision: 'auction_end', grader: 'PSA', grade: '10',
    bidCount: null, finalAmount: 120, identityMatched: true, identityScore: 1, matchedTokens: ['kobe', 'bryant'],
    saleStatus: 'completed', completed: true,
    priceSemantics: 'Lelands SOLD FOR amount including buyer premium; candidate only after identity and evidence gates.', ...patch };
  return { ...sale, raw: { item_id: id, source_url: sale.url, sale: { title: sale.title, status: sale.status,
    final_amount: sale.finalAmount, currency: sale.currency, price_basis: sale.priceBasis,
    buyer_premium_included: sale.buyersPremiumIncluded, sale_datetime: sale.date, grader: sale.grader, grade: sale.grade } } };
}
function pristineRow(id: string, patch: Row = {}): Row {
  const sale = { sourceId: 'pristine_auction', provider: 'Pristine Auction via Parse.bot', title: CARD.title,
    url: `https://synthetic.invalid/pristine/lot/${id}`, lotId: id, subtitle: null, imageUrl: IMAGE,
    status: 'completed', sold: true, completed: true, price: 120, winningBid: 100, buyerPremium: 20, totalPrice: 120,
    currency: 'USD', priceBasis: 'hammer_plus_premium', date: '2026-11-01T00:00:00.000Z', datePrecision: 'completed_at',
    bidCount: null, grader: 'PSA', grade: '10', identityMatched: true, identityScore: 1, matchedTokens: ['kobe', 'bryant'],
    saleStatus: 'completed', priceSemantics: 'Pristine winning bid and all-in total; candidate only after identity and evidence gates.', ...patch };
  return { ...sale, raw: { title: sale.title, url: sale.url, lot_id: id, status: sale.status, sold: sale.sold,
    winning_bid: sale.winningBid, buyer_premium: sale.buyerPremium, total_price: sale.totalPrice,
    currency: sale.currency, price_basis: sale.priceBasis, completed_at: sale.date, grader: sale.grader, grade: sale.grade } };
}
function auctionResult(source: 'lelands' | 'pristine_auction', sales: Row[], context: Row[] = [], patch: Row = {}): Row {
  return { source, status: 'success', query: 'unchanged synthetic auction query', sales, context,
    messages: ['Synthetic archived detail observations; existing identity and evidence gates remain.'],
    raw: { search: { synthetic: source }, details: [...sales, ...context].map((sale) => sale.raw) }, visualFilter: null, ...patch };
}
function weissRow(id: string, patch: Row = {}): Row {
  return { sourceId: 'weiss', provider: 'Weiss Auctions', title: 'Muhammad Ali Signed EVERLAST Boxing Glove PSA/DNA',
    description: null, lotId: id, auctionName: null, url: `https://synthetic.invalid/weiss/lot/${id}`, imageUrl: IMAGE,
    saleStatus: 'completed', completed: true, price: 120, currency: 'USD', date: '2026-11-01T00:00:00.000Z',
    grade: null, certificationCompany: 'PSA/DNA', priceBasis: 'closed', buyerPremiumIncluded: false,
    winningBid: 120, buyerPremiumPercentage: null, identityMatched: true, matchedTokens: ['muhammad', 'ali'],
    exclusionReason: null, valuationEligible: true, ...patch };
}
function verify(sale: Row) {
  const verified = verifyCanonicalObservation(wire(sale), { now: NOW, signingKey: SIGNING_KEY });
  expect(verified.verified).toBe(true);
  expect(sale.provenance).toMatchObject({ version: '2.9.0', policyVersion: '2.9.0' });
  if (!['goldin', 'the_card_api', 'cardsight_ai'].includes(sale.sourceId)) {
    expect(sale.identityApproval).toBeUndefined();
    expect(getVerifiedIdentityApproval(verified.sale, CARD)).toBeNull();
  }
  return verified.sale;
}
function expectHeld(sales: Row[], target: ComparableTarget = CARD) {
  const normalized = sales.map((sale) => {
    const decision = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target, category: target.category });
    expect(decision.valuationEligible).toBe(false);
    expect(decision.sale.evidenceDisposition).not.toBe('valuation_eligible');
    return decision.sale;
  });
  const profile = buildMarketProfile(target, normalized, null, NOW);
  expect(profile.authoritativeSaleCount).toBe(0); expect(profile.primaryValue).toBeNull();
  return normalized;
}
function sourceRows(source: Row) { return [...(source.sales ?? []), ...(source.context ?? [])]; }

beforeEach(() => {
  vi.clearAllMocks(); boundaries.denied.length = 0; providerRows = []; laterEbayFailure = false; ebayCalls = 0; cardVisualDecision = 'match';
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', PROVIDER_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  vi.stubEnv('EBAY_PROD_CLIENT_ID', ''); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', '');
  for (const lookup of [boundaries.card, boundaries.cardsight, boundaries.lelands, boundaries.pristine, boundaries.comic, boundaries.specialist])
    lookup.mockImplementation(() => { throw new Error('Unconfigured named provider fixture'); });
  boundaries.fetch.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.sold-comps.com' || url.pathname !== '/v1/scrape'
      || !url.searchParams.get('keyword') || url.searchParams.get('count') !== '100'
      || url.searchParams.get('sortOrder') !== 'endedRecently' || url.searchParams.get('ebaySite') !== 'ebay.com'
      || new Headers(init?.headers).get('Authorization') !== `Bearer ${PROVIDER_KEY}`) {
      boundaries.denied.push('unconfigured HTTP'); throw new Error('HTTP forbidden outside configured synthetic special eBay source');
    }
    ebayCalls += 1;
    if (laterEbayFailure && ebayCalls > 1) return { ok: false, status: 503, text: async () => 'Synthetic later-query failure' };
    return { ok: true, status: 200, json: async () => ({ items: wire(providerRows) }), text: async () => 'Synthetic eBay response' };
  });
  vi.stubGlobal('fetch', boundaries.fetch);
  boundaries.llm.mockImplementation(async (request: Row) => {
    const system = request.messages?.[0]?.content;
    const text = Array.isArray(system) ? system.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if ((!text.includes('strict visual identity reviewer') && !text.includes('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION:')) || index === undefined) {
      boundaries.denied.push('unconfigured model request'); throw new Error('Only configured synthetic final image result permitted');
    }
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), finalDecision: cardVisualDecision, verdict: cardVisualDecision === 'match' ? 'match' : 'mismatch', confidence: 'high',
      rationale: 'Synthetic deciding pixels confirm card identity and grading label.', visualDifferences: [],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(boundaries.denied).toEqual([]); expect(boundaries.db).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});

describe('Stage 6 ACTUAL named source routes and restrictive source-fact sealing', () => {
  it('maps The Card API actual confirmed eBay versus Goldin origin after unchanged real visual filter', async () => {
    boundaries.card.mockResolvedValue(result([row('card-ebay', { platform: 'eBay', listing_type: 'best_offer', original_price: 180 }),
      row('card-goldin', { platform: 'Goldin', buyerPremiumPercentage: 25 })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    expect(boundaries.card).toHaveBeenCalledWith(CARD);
    expect(sourceRows(source)).toHaveLength(2);
    const ebay = sourceRows(source).find((sale) => sale.saleId === 'card-ebay')!;
    const goldin = sourceRows(source).find((sale) => sale.saleId === 'card-goldin')!;
    expect(verify(ebay)).toMatchObject({ originMarketplace: 'ebay', price: 120, priceBasis: 'sold', buyerPremium: 'included' });
    expect(ebay).toMatchObject({ original_price: 180, listing_type: 'best_offer' });
    expect(verify(goldin)).toMatchObject({ originMarketplace: 'goldin', price: 120, priceBasis: 'realized', buyerPremium: 'included' });
    const ebayDecision = normalizeAnalysisMarketSale(wire(ebay) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(ebayDecision).toMatchObject({ valuationEligible: true, sale: { evidenceDisposition: 'valuation_eligible', originMarketplace: 'ebay', priceBasis: 'sold' } });
    expect(getVerifiedIdentityApproval(verify(ebay), CARD, IMAGE)).not.toBeNull();
    const goldinDecision = normalizeAnalysisMarketSale(wire(goldin) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(goldinDecision).toMatchObject({ valuationEligible: true, sale: { evidenceDisposition: 'valuation_eligible', originMarketplace: 'goldin', priceBasis: 'realized' } });
    expect(getVerifiedIdentityApproval(verify(goldin), CARD, IMAGE)).not.toBeNull();
    const html = renderToStaticMarkup(createElement(TestAiCandidateStatus, { listing: ebay }));
    expect(html).toContain('confirmed completed-sale evidence');
    expect(html).not.toContain('reported source context');
    expect(html).not.toContain('reported retail sale');
    expect(boundaries.llm).toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
    expect(sourceRows(source).some((sale) => sale.visualRequirement === 'required')).toBe(true);
  });
  it('routes a confirmed recent Card API Goldin final sale to current valuation after signed visual approval', async () => {
    boundaries.card.mockResolvedValue(result([row('card-goldin-current', { platform: 'Goldin' })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    expect(source.sales).toHaveLength(1);
    const sale = source.sales[0];
    expect(sale).toMatchObject({ originMarketplace: 'goldin', priceBasis: 'realized', buyerPremium: 'included', valuationEligible: true, evidenceDisposition: 'valuation_eligible' });
    const verified = verify(sale);
    expect(getVerifiedIdentityApproval(verified, CARD, IMAGE)).not.toBeNull();
    const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    const profile = buildMarketProfile(CARD, [normalized.sale], null, NOW);
    expect(profile.comparables[0]?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  });
  it('routes a confirmed recent Card API eBay sale older than 365 days to Historic Market Context after signing and normalization', async () => {
    boundaries.card.mockResolvedValue(result([row('card-historic', { platform: 'eBay', date: '2024-01-15T00:00:00.000Z' })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    expect(source.sales).toHaveLength(1); expect(source.context).toHaveLength(0);
    const sale = source.sales[0];
    const verified = verify(sale);
    expect(getVerifiedIdentityApproval(verified, CARD, IMAGE)).not.toBeNull();
    const normalized = normalizeAnalysisMarketSale(wire(sale) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.evidenceDisposition).toBe('context_only');
    const profile = buildMarketProfile(CARD, [normalized.sale], null, NOW);
    expect(profile.comparables[0]?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(candidateFinalDecision(profile.comparables[0] as any).code).toBe('HISTORIC_MARKET_CONTEXT');
  });
  it.each([
    { name: 'unconfirmed', patch: { confirmed: false, price_confirmed: false } },
    { name: 'invalid price', patch: { price: 0 } },
    { name: 'unsupported currency', patch: { currency: 'CAD' } },
    { name: 'invalid date', patch: { date: 'not-a-date' } },
  ])('keeps Card API $name rows out of valuation after the route and signed transport', async ({ patch }) => {
    boundaries.card.mockResolvedValue(result([row(`card-${patch && Object.keys(patch)[0]}`, { platform: 'eBay', ...patch })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    const sale = sourceRows(source)[0];
    expect(verify(sale)).toBeTruthy();
    const normalized = normalizeAnalysisMarketSale(wire(sale) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.evidenceDisposition).not.toBe('valuation_eligible');
  });
  it.each([
    { name: 'invalid price', patch: { price: 0 } },
    { name: 'unsupported currency', patch: { currency: 'CAD' } },
    { name: 'invalid date', patch: { date: 'not-a-date' } },
  ])('keeps Card API Goldin $name rows out of valuation', async ({ patch }) => {
    boundaries.card.mockResolvedValue(result([row(`card-goldin-${patch && Object.keys(patch)[0]}`, { platform: 'Goldin', ...patch })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    const sale = sourceRows(source)[0];
    expect(verify(sale)).toBeTruthy();
    const normalized = normalizeAnalysisMarketSale(wire(sale) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.evidenceDisposition).not.toBe('valuation_eligible');
  });
  it('keeps a Card API material visual no-match held even when the sale is confirmed and recent', async () => {
    cardVisualDecision = 'no_match';
    boundaries.card.mockResolvedValue(result([row('card-no-match', { platform: 'eBay' })]));
    const source = await caller().getTheCardApiData(CARD) as Row;
    expect(source.sales).toHaveLength(0); expect(source.context).toHaveLength(1);
    const sale = source.context[0];
    expect(sale.visualReviewFinalDecision).toBe('no_match');
    expect(sale.identityApproval).toBeUndefined();
    expectHeld([sale]);
  });
  it('retains The Card API partial source status/raw/messages and both actual no-image partitions', async () => {
    boundaries.card.mockResolvedValue(result([row('partial-good', { platform: 'eBay' }), row('partial-conflict', { platform: 'Goldin', title: '1996 Topps Kobe Bryant #139 PSA 10' })], [],
      { status: 'partial', messages: ['synthetic catalog failed; sales retained'], audit: { issue: 'synthetic partial receipt' } }));
    const source = await caller().getTheCardApiData({ ...CARD, imageUrl: undefined }) as Row;
    expect(source).toMatchObject({ status: 'partial', raw: { sentinel: 'provider-envelope' }, audit: { issue: 'synthetic partial receipt' },
      messages: ['synthetic catalog failed; sales retained'] });
    expect(source.sales).toHaveLength(0); expect(source.context).toHaveLength(2);
    for (const sale of source.context) { verify(sale); expect(sale.raw.sentinel).toContain('actual-raw-'); }
    expectHeld(source.context); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it.each(['getTheCardApiData', 'getCardsightAiData', 'getLelandsAuctionData', 'getPristineAuctionData'] as const)
  ('preserves actual empty error partition for %s without manufacturing a sale or request', async (route) => {
    const lookup = route === 'getTheCardApiData' ? boundaries.card : route === 'getCardsightAiData' ? boundaries.cardsight
      : route === 'getLelandsAuctionData' ? boundaries.lelands : boundaries.pristine;
    lookup.mockResolvedValue(result([], [], { status: 'error', messages: ['synthetic acquisition error'] }));
    const source = await caller()[route](CARD) as Row;
    expect(source).toMatchObject({ status: 'error', sales: [], context: [], messages: ['synthetic acquisition error'] });
    expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it('admits a Cardsight sold-endpoint auction while keeping fixed and live endpoint rows as context', async () => {
    const bidFixture = row('bid', { sourceId: 'cardsight_ai', marketplace: 'ebay', sourceEndpoint: 'pricing', listingType: 'auction', completed: true, saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included', saleId: 'bid' });
    boundaries.cardsight.mockResolvedValue(result([bidFixture,
      row('bin', { sourceEndpoint: 'pricing', listingType: 'fixed', completed: false, saleStatus: 'active' })], [], { activeListings: [
      { ...bidFixture, visualReviewStatus: 'not_reviewed', visualExecution: undefined },
      row('active-context', { sourceEndpoint: 'marketplace', listingType: 'auction', completed: false, saleStatus: 'active' }),
    ] }));
    const source = await caller().getCardsightAiData(CARD) as Row;
    const bid = sourceRows(source).find((sale) => sale.id === 'bid')!;
    const bin = sourceRows(source).find((sale) => sale.id === 'bin')!;
    expect(verify(bid)).toMatchObject({ saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included' });
    expect(verify(bin)).toMatchObject({ saleStatus: 'active', priceBasis: 'unknown', buyerPremium: 'unknown' });
    expect(source.activeListings).toHaveLength(2);
    expect(source.sales.filter((sale: Row) => sale.saleId === 'bid')).toHaveLength(1);
    expect(source.context.some((sale: Row) => sale.sourceEndpoint === 'marketplace')).toBe(true);
    expect(source.context.some((sale: Row) => sale.saleId === 'bid')).toBe(false);
    const normalized = normalizeAnalysisMarketSale(wire(source.sales[0]) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    const profile = buildMarketProfile(CARD, [normalized.sale], null, NOW);
    expect(profile.comparables[0]?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expectHeld(source.context);
  });
  it('recovers a Cardsight URL-only candidate image and admits the completed auction through final approval', async () => {
    boundaries.fetch.mockImplementation(async (input: string | URL) => {
      const url = String(input);
      if (url === 'https://showme.cards/cardsight-url-only') {
        return { ok: true, status: 200, url, headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><head><meta property="og:image" content="https://images.example.test/cardsight-url-only.jpg"></head></html>' };
      }
      boundaries.denied.push(`unexpected HTTP ${url}`);
      throw new Error('Unexpected HTTP in Cardsight URL-only regression');
    });
    boundaries.cardsight.mockResolvedValue(result([{
      title: CARD.title, sourceId: 'cardsight_ai', sourceEndpoint: 'pricing', listingType: 'auction',
      completed: true, saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included',
      price: 360, currency: 'USD', date: '2026-11-01T00:00:00.000Z', marketplace: 'fanatics',
      url: 'https://showme.cards/cardsight-url-only', imageUrl: null, imageUrls: [],
      visualRequirement: 'required', evidenceDisposition: 'valuation_eligible', evidenceReasons: [],
      identityMatched: true,
    }], [], { activeListings: [] }));

    const source = await caller().getCardsightAiData(CARD) as Row;
    const sale = source.sales[0];
    expect(sale).toMatchObject({
      imageUrl: 'https://images.example.test/cardsight-url-only.jpg',
      imageUrls: ['https://images.example.test/cardsight-url-only.jpg'],
      imageRetrieval: { method: 'listing_page_fallback', listingUrl: 'https://showme.cards/cardsight-url-only' },
      visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible',
    });
    const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(true);
    expect(normalized.sale.evidenceDisposition).toBe('valuation_eligible');
    const profile = buildMarketProfile(CARD, [normalized.sale], null, NOW);
    expect(profile.primaryValue).toBeTruthy();
  });
  it('routes an older Cardsight completed auction MATCH to Historic Market Context', async () => {
    boundaries.cardsight.mockResolvedValue(result([row('historic-cardsight', {
      sourceId: 'cardsight_ai', sourceEndpoint: 'pricing', listingType: 'auction', completed: true,
      saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included',
      date: '2024-01-15T00:00:00.000Z', marketplace: 'fanatics',
    })], [], { activeListings: [] }));
    const source = await caller().getCardsightAiData(CARD) as Row;
    const sale = source.sales.find((candidate: Row) => candidate.saleId === 'historic-cardsight')!;
    const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.evidenceDisposition).toBe('context_only');
    const profile = buildMarketProfile(CARD, [normalized.sale], null, NOW);
    expect(profile.comparables[0]?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(candidateFinalDecision(profile.comparables[0] as any).code).toBe('HISTORIC_MARKET_CONTEXT');
  });
  it('does not apply the owner-reference high-value gate to a completed Cardsight auction', async () => {
    boundaries.cardsight.mockResolvedValue(result([row('high-value-cardsight', {
      sourceId: 'cardsight_ai', sourceEndpoint: 'pricing', listingType: 'auction', completed: true,
      saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included', price: 360_000,
      date: '2026-11-01T00:00:00.000Z', marketplace: 'fanatics',
    })], [], { activeListings: [] }));
    const source = await caller().getCardsightAiData(CARD) as Row;
    const sale = source.sales.find((candidate: Row) => candidate.saleId === 'high-value-cardsight')!;
    const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, {
      signingKey: SIGNING_KEY, target: { ...CARD, statedTradeValue: 100_000 }, category: CARD.category,
    });
    expect(normalized.valuationEligible).toBe(true);
    expect(normalized.sale.evidenceReasons ?? []).not.toContain(expect.stringMatching(/high-value price safety gate/i));
    expect(normalized.sale.analysisIntake?.sourceAdmission.blockerCodes ?? []).not.toContain('HIGH_VALUE_PRICE_TOO_HIGH');
    expect(buildMarketProfile({ ...CARD, statedTradeValue: 100_000 }, [normalized.sale], null, NOW).primaryValue).toBe(360_000);
  });
  it('keeps a Cardsight completed auction with unknown currency out of valuation', async () => {
    boundaries.cardsight.mockResolvedValue(result([row('unknown-currency', { sourceEndpoint: 'pricing', listingType: 'auction', completed: true,
      saleStatus: 'completed', priceBasis: 'realized', buyerPremium: 'included', currency: null })], [], { activeListings: [] }));
    const source = await caller().getCardsightAiData(CARD) as Row;
    expect(source.sales).toHaveLength(1);
    const normalized = normalizeAnalysisMarketSale(wire(source.sales[0]) as any, NOW, { signingKey: SIGNING_KEY, target: CARD, category: CARD.category });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.evidenceDisposition).not.toBe('valuation_eligible');
  });
  it('uses actual Lelands flags and retains existing provider-context plus review-context in partial response', async () => {
    boundaries.lelands.mockResolvedValue(result([row('lelands-true', { buyersPremiumIncluded: true }),
      row('lelands-false', { buyersPremiumIncluded: false }), row('lelands-null', { buyersPremiumIncluded: null })],
      [row('lelands-provider-held', { completed: false, saleStatus: 'unknown', exclusionReason: 'actual provider no completed amount' })],
      { status: 'partial', messages: ['synthetic later-detail error; earlier rows retained'] }));
    const source = await caller().getLelandsAuctionData({ ...CARD, imageUrl: undefined }) as Row;
    expect(source.status).toBe('partial'); expect(sourceRows(source)).toHaveLength(4);
    const byId = new Map(sourceRows(source).map((sale) => [sale.saleId, verify(sale)]));
    expect(byId.get('lelands-true')?.buyerPremium).toBe('included');
    expect(byId.get('lelands-false')?.buyerPremium).toBe('excluded');
    expect(byId.get('lelands-null')?.buyerPremium).toBe('unknown');
    expect(byId.get('lelands-provider-held')?.evidenceDisposition).toBe('context_only');
    expectHeld(sourceRows(source)); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('requires selected positive Pristine total without double premium or losing malformed context metadata', async () => {
    boundaries.pristine.mockResolvedValue(result([pristineRow('valid-total'),
      row('missing-total', { totalPrice: null, winningBid: 120 }), row('zero-total', { totalPrice: 0 }),
      row('different-total', { totalPrice: 150 })], [row('provider-context', { totalPrice: { invalid: true }, exclusionReason: 'actual detail error' })],
      { status: 'partial', messages: ['synthetic detail issue'] }));
    const source = await caller().getPristineAuctionData({ ...CARD, imageUrl: undefined }) as Row;
    expect(sourceRows(source)).toHaveLength(5); expect(source.status).toBe('partial');
    for (const sale of sourceRows(source)) {
      const actual = verify(sale); expect(actual.price).toBe(120);
      expect(actual.buyerPremium).toBe(sale.saleId === 'valid-total' ? 'included' : 'unknown');
    }
    expect(source.context.find((sale: Row) => sale.saleId === 'provider-context').totalPrice).toEqual({ invalid: true });
    expectHeld(sourceRows(source));
  });
  it.each(['lelands', 'pristine_auction'] as const)
  ('preserves exact compatible %s full-total economics and unchanged required visual policy', async (adapter) => {
    const raw = adapter === 'lelands' ? lelandsRow('actual-compatible') : pristineRow('actual-compatible', { totalPrice: '120.00' });
    for (const key of ['saleId', 'id', 'confirmed', 'valuationEligible', 'evidenceDisposition', 'visualRequirement']) expect(raw).not.toHaveProperty(key);
    const lookup = adapter === 'lelands' ? boundaries.lelands : boundaries.pristine;
    const route = adapter === 'lelands' ? 'getLelandsAuctionData' : 'getPristineAuctionData';
    lookup.mockResolvedValue(auctionResult(adapter, [raw]));
    const source = await caller()[route](CARD) as Row;
    expect(lookup).toHaveBeenCalledTimes(1); expect(lookup).toHaveBeenCalledWith(CARD);
    expect(sourceRows(source)).toHaveLength(1);
    const sale = sourceRows(source)[0];
    expect(verify(sale)).toMatchObject({ saleId: raw.lotId, price: 120, priceBasis: 'realized', buyerPremium: 'included', visualRequirement: 'required' });
    expect(sale.raw).toEqual(raw.raw);
    if (adapter === 'pristine_auction') expect(sale).toMatchObject({ totalPrice: '120.00', winningBid: 100 });
    else expect(sale.finalAmount).toBe(120);
    expectHeld([sale]); expect(boundaries.llm).toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ['lelands', { priceBasis: 'hammer' }], ['lelands', { priceBasis: 'buyer_premium_excluded' }],
    ['pristine_auction', { priceBasis: 'hammer' }], ['pristine_auction', { priceBasis: 'buyer_premium_excluded' }],
    ['pristine_auction', { winningBid: 120 }], ['pristine_auction', { winningBid: '120.00', buyerPremium: '20.00' }],
    ['pristine_auction', { priceBasis: 'hammer', winningBid: 120, buyerPremium: 20 }],
  ] as const)('seals actual %s explicit contradiction %# restrictively without fee math, new selection, or dispatch', async (adapter, patch) => {
    const raw = adapter === 'lelands' ? lelandsRow('actual-contradiction', patch) : pristineRow('actual-contradiction', patch);
    const lookup = adapter === 'lelands' ? boundaries.lelands : boundaries.pristine;
    const route = adapter === 'lelands' ? 'getLelandsAuctionData' : 'getPristineAuctionData';
    lookup.mockResolvedValue(auctionResult(adapter, [raw]));
    const source = await caller()[route]({ ...CARD, imageUrl: undefined }) as Row;
    expect(lookup).toHaveBeenCalledTimes(1); expect(sourceRows(source)).toHaveLength(1);
    const sale = sourceRows(source)[0];
    expect(verify(sale)).toMatchObject({ saleId: raw.lotId, price: 120, buyerPremium: 'excluded', evidenceDisposition: 'context_only' });
    expect(sale.raw).toEqual(raw.raw); expect(sale.sourceEconomics.convention).toBe('hammer_excluded');
    if (adapter === 'pristine_auction') expect(sale).toMatchObject({ totalPrice: 120, winningBid: raw.winningBid });
    else expect(sale.finalAmount).toBe(120);
    const forged = wire({ ...sale, buyerPremium: 'included', evidenceDisposition: 'valuation_eligible', valuationEligible: true });
    expect(normalizeAnalysisMarketSale(forged, NOW, { signingKey: SIGNING_KEY, target: CARD }).valuationEligible).toBe(false);
    const html = renderToStaticMarkup(createElement(TestAiCandidateStatus, { listing: sale }));
    for (const label of ['Execution:', 'Identity result:', 'Pricing use:', 'Source amount convention:', 'hammer excluded', 'Source context / review']) expect(html).toContain(label);
    expect(html).toContain(adapter === 'lelands' ? 'cannot be overwritten' : 'contradicts included-total use');
    expectHeld([sale]); expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it.each(['lelands', 'pristine_auction'] as const)
  ('maps and seals successful actual %s context-only output without manufacturing sales or image dispatch', async (adapter) => {
    const fixture = adapter === 'lelands' ? lelandsRow : pristineRow;
    // lookupSource marks a completed wrong-identity detail completed:false but
    // retains the observed sold status, amount, date, URL, premium and raw detail.
    const wrongIdentity = fixture('actual-wrong-identity', { title: '1996 Topps Kobe Bryant #139 PSA 10',
      identityMatched: false, identityScore: 0, matchedTokens: [], completed: false, valuationEligible: false });
    const incomplete = fixture('actual-incomplete', { status: 'active', saleStatus: 'active', sold: false,
      completed: false, price: null, identityMatched: false, valuationEligible: false });
    const incoming = auctionResult(adapter, [], [wrongIdentity, incomplete]);
    const lookup = adapter === 'lelands' ? boundaries.lelands : boundaries.pristine;
    const route = adapter === 'lelands' ? 'getLelandsAuctionData' : 'getPristineAuctionData';
    lookup.mockResolvedValue(incoming);
    const source = await caller()[route](CARD) as Row;
    expect(lookup).toHaveBeenCalledTimes(1); expect(lookup).toHaveBeenCalledWith(CARD);
    expect(source).toMatchObject({ status: 'success', sales: [], messages: incoming.messages, raw: incoming.raw, visualFilter: null });
    expect(source.context).toHaveLength(2);
    source.context.forEach((sale: Row, index: number) => {
      const original = incoming.context[index];
      expect(verify(sale)).toMatchObject({ saleId: original.lotId, price: original.price, date: original.date,
        url: original.url.replace(/^https?:\/\//, ''), evidenceDisposition: 'context_only' });
      expect(sale.url).toBe(original.url);
      expect(sale.raw).toEqual(original.raw); expect(sale.sourceEconomics.finalContextOnly).toBe(true);
      expect(sale.sourceRelevance.valuationEligible).toBe(false);
      expect(sale.visualRequirement).toBeUndefined();
    });
    expectHeld(source.context); expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it.each(['lelands', 'pristine_auction'] as const)
  ('preserves genuine %s errors and unsigned context diagnostics rather than treating them as success', async (adapter) => {
    const raw = adapter === 'lelands' ? lelandsRow('error-diagnostic') : pristineRow('error-diagnostic');
    const incoming = auctionResult(adapter, [], [raw], { status: 'error', messages: ['synthetic failed acquisition'] });
    const lookup = adapter === 'lelands' ? boundaries.lelands : boundaries.pristine;
    const route = adapter === 'lelands' ? 'getLelandsAuctionData' : 'getPristineAuctionData';
    lookup.mockResolvedValue(incoming);
    const source = await caller()[route](CARD) as Row;
    expect(source).toEqual(incoming); expect(source.context[0].provenanceToken).toBeUndefined();
    expect(lookup).toHaveBeenCalledTimes(1); expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it('admits eligible eBay Autographs relevance sales while retaining exclusions as context without image dispatch', async () => {
    providerRows = [100, 105, 110, 115, 10000].map((price, index) => row(`signed-${index}`, {
      title: 'Muhammad Ali Signed EVERLAST Boxing Glove PSA/DNA', price, soldPrice: String(price), soldCurrency: 'USD',
      endedAt: '2026-11-01T00:00:00.000Z', date: undefined, url: `https://www.ebay.com/itm/123456789${index}`, rawSentinel: `signed-raw-${index}` }));
    providerRows.push(row('signed-replica', { title: 'Muhammad Ali facsimile signed boxing glove replica', soldPrice: '120', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }));
    const source = await caller().getSoldCompsData(SIGNED) as Row;
    expect(source.marketContextOnly).toBe(false); expect(source.audit.valuationEligible).toBeGreaterThan(0);
    expect(source.audit.sourceRelevanceEligible).toBeGreaterThan(0);
    expect(source.contextListings).toHaveLength(1);
    const requestsBeforeRender = boundaries.fetch.mock.calls.length;
    const summary = renderToStaticMarkup(createElement(TestAiSourceRelevanceSummary, { audit: source.audit }));
    expect(summary).toContain(`${source.audit.sourceRelevanceEligible} source-relevance-qualified records retained as context.`);
    expect(summary).toContain('not an exact item identity confirmation or final valuation-use count');
    expect(summary).not.toContain('0 source-relevance-qualified');
    const all = [...source.listings, ...source.contextListings]; expect(all).toHaveLength(6);
    expect(source.audit.ledger).toEqual(all);
    for (const sale of all) {
      const verified = verify(sale);
      expect(verified).toMatchObject({ originMarketplace: 'ebay', date: sale.endedAt, saleStatus: 'completed', priceBasis: 'sold' });
      expect(sale.sourceRelevance.role).toBe('signed_item_relevance');
      expect(sale.metadataRanking).toBeDefined(); expect(sale.metadataScoreAwards).toBeDefined();
      const html = renderToStaticMarkup(createElement(TestAiCandidateStatus, { listing: sale }));
      if (verified.evidenceDisposition === 'valuation_eligible') {
        expect(html).toContain('signed item relevance');
        expect(html).not.toContain('Source context / review');
      } else {
        expect(html).toContain('Source context / review');
      }
      if (verified.evidenceDisposition === 'valuation_eligible') expect(html).toContain('SOURCE_ELIGIBLE_BEFORE_ANALYSIS');
      else expect(html).not.toContain('SOURCE_ELIGIBLE_BEFORE_ANALYSIS');
    }
    expect(source.listings.some((sale: Row) => sale.priceTailExcludedFromMetrics)).toBe(true);
    expect(source.contextListings[0].sourceRelevance.valuationEligible).toBe(false);
    // The existing tail gate changes disposition, not every raw Boolean alias.
    expect(source.listings.find((sale: Row) => sale.priceTailExcludedFromMetrics).sourceRelevance.disposition).toBe('context_only');
    const a = wire(buildSoldCompsAnalysisSales(source, true)), b = wire(buildSoldCompsAnalysisSales(source, true));
    expect(a).toEqual(b);
    expect(a.some((sale: Row) => sale.evidenceDisposition === 'valuation_eligible')).toBe(true);
    expectHeld(a.filter((sale: Row) => sale.priceTailExcludedFromMetrics) as Row[], SIGNED as typeof CARD);
    expect(boundaries.fetch).toHaveBeenCalledTimes(requestsBeforeRender);
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it.each([null, 'CAD'])('does not default special eBay currency %s into USD range or money', async (currency) => {
    providerRows = [row('signed-currency', { title: 'Muhammad Ali Signed EVERLAST Boxing Glove PSA/DNA', soldPrice: '120', soldCurrency: currency,
      currency, endedAt: '2026-11-01T00:00:00.000Z' })];
    const source = await caller().getSoldCompsData(SIGNED) as Row;
    expect(source.listings).toHaveLength(1); expect(source.listings[0].currency).toBe(currency);
    expect(verify(source.listings[0]).currency).toBe(currency); expect(source.metrics).toBeNull();
    expectHeld(source.listings, SIGNED as typeof CARD); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('admits positively evidenced Original Art Sold-Comps rows as direct valuation without visual dispatch', async () => {
    providerRows = [row('art-row', { title: 'John Byrne X-Men original comic art page', soldPrice: '120', soldCurrency: 'USD',
      date: undefined, endedAt: '2026-11-01T00:00:00.000Z', rawSentinel: 'retained-art-raw' })];
    const source = await caller().getSoldCompsData(ART) as Row;
    expect(source.listings).toHaveLength(1); expect(source.audit.valuationEligible).toBe(1);
    const sale = source.listings[0]; verify(sale);
    expect(sale).toMatchObject({ evidenceDisposition: 'valuation_eligible', valuationEligible: true, rawSentinel: 'retained-art-raw',
      sourceRelevance: { role: 'original_art_relevance' }, saleStatus: 'completed', completedStatusBasis: 'Sold-Comps completed-sale endpoint', priceBasis: 'sold',
      visualRequirement: 'not_required_original_art', visualExecution: { state: 'not_dispatched' } });
    expect(source.visualReviewListings).toEqual([]); expect(source.metrics).toMatchObject({ count: 1, avg: 120, median: 120, min: 120, max: 120 }); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('admits the live-shaped $6,999 Original Art row despite a high target estimate', async () => {
    const liveArt = { title: 'Jim Lee X-Men #1 Original Art Sketch', category: 'comics', itemType: 'original_art', estimatedValue: 1_980_009,
      itemDetails: JSON.stringify({ artistName: 'Jim Lee', comicSeries: 'X-Men', issueNumber: '1', artType: 'Comic Book Cover Sketch / Remark', signed: 'Yes' }) };
    providerRows = [row('live-art-6999', { title: 'X-Men #1 Jim Lee Original Art Sketch Autograph Custom Label CGC 9.8', soldPrice: '6999', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' })];
    const source = await caller().getSoldCompsData(liveArt) as Row;
    expect(source.listings).toHaveLength(1);
    const sale = source.listings[0]; verify(sale);
    expect(source.audit.valuationEligible).toBe(1);
    expect(sale).toMatchObject({ price: 6999, evidenceDisposition: 'valuation_eligible', valuationEligible: true,
      sourceRelevance: { disposition: 'valuation_eligible', role: 'original_art_relevance' }, saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'not_required_original_art', visualExecution: { state: 'not_dispatched' } });
    expect(source.listings.filter((item: Row) => item.evidenceDisposition === 'valuation_eligible')).toHaveLength(1);
    expect(source.visualReviewListings).toEqual([]); expect(source.metrics).toMatchObject({ count: 1, avg: 6999, median: 6999, min: 6999, max: 6999 });
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('does not let context-only Original Art posters and prints tail-gate a qualifying sold row', async () => {
    const liveArt = { title: 'Jim Lee X-Men #1 Original Art Sketch', category: 'comics', itemType: 'original_art', estimatedValue: 1_980_009,
      itemDetails: JSON.stringify({ artistName: 'Jim Lee', comicSeries: 'X-Men', issueNumber: '1', artType: 'Comic Book Cover Sketch / Remark', signed: 'Yes' }) };
    providerRows = [
      row('art-context-1', { title: 'X-Men #1 Jim Lee printed poster', soldPrice: '10', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }),
      row('art-context-2', { title: 'X-Men #1 Jim Lee reproduction print', soldPrice: '20', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }),
      row('art-context-3', { title: 'X-Men #1 Jim Lee lithograph', soldPrice: '30', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }),
      row('art-context-4', { title: 'X-Men #1 Jim Lee art print', soldPrice: '40', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }),
      row('art-qualifying-6999', { title: 'X-Men #1 Jim Lee Original Art Sketch Autograph Custom Label CGC 9.8', soldPrice: '6999', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' }),
    ];
    const source = await caller().getSoldCompsData(liveArt) as Row;
    const sale = source.listings.find((item: Row) => item.saleId === 'art-qualifying-6999')!;
    expect(sale).toMatchObject({ price: 6999, evidenceDisposition: 'valuation_eligible', valuationEligible: true,
      sourceRelevance: { disposition: 'valuation_eligible', role: 'original_art_relevance' }, saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'not_required_original_art', visualExecution: { state: 'not_dispatched' } });
    expect(sale.priceTailExcludedFromMetrics).not.toBe(true);
    expect(source.audit.valuationEligible).toBe(1); expect(source.metrics).toMatchObject({ count: 1, avg: 6999, median: 6999, min: 6999, max: 6999 });
    expect(source.visualReviewListings).toEqual([]); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it.each(['signed_item', 'original_art'] as const)('retains earlier special eBay %s rows with later-query partial diagnostics', async (kind) => {
    const target = kind === 'signed_item' ? SIGNED : ART;
    providerRows = [row('special-partial', { title: kind === 'signed_item'
      ? 'Muhammad Ali Signed EVERLAST Boxing Glove PSA/DNA' : 'John Byrne X-Men original comic art page',
      soldPrice: '120', soldCurrency: 'USD', endedAt: '2026-11-01T00:00:00.000Z' })];
    laterEbayFailure = true;
    const source = await caller().getSoldCompsData(target) as Row;
    expect(ebayCalls).toBeGreaterThan(1);
    expect(source.listings).toHaveLength(1); verify(source.listings[0]);
    expect(source.partial).toBe(true);
    expect(source.attemptIssues.length).toBeGreaterThan(0);
    expect(source.retrievalCoverage).toEqual(source.audit.retrievalCoverage);
    expect(source.retrievalCoverage[0].status).toBe('success');
    expect(source.retrievalCoverage.slice(1).every((attempt: Row) => attempt.status === 'error')).toBe(true);
    expect(source.listings[0].evidenceDisposition).toBe('valuation_eligible');
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('signs ComicConnect context partition restrictively and preserves nonvisual sales policy', async () => {
    boundaries.comic.mockResolvedValue(result([row('comic-sale', { title: COMIC.title, buyerPremiumIncluded: null })],
      [row('comic-context', { title: COMIC.title, valuationEligible: true, identityMatched: true })]));
    const source = await caller().getComicConnectData(COMIC) as Row;
    expect(source.sales).toHaveLength(1); expect(source.context).toHaveLength(1);
    expect(verify(source.sales[0])).toMatchObject({ priceBasis: 'sold', buyerPremium: 'unknown' });
    expect(normalizeAnalysisMarketSale(wire(source.sales[0]), NOW, { signingKey: SIGNING_KEY, target: COMIC }).valuationEligible).toBe(true);
    expect(verify(source.context[0]).evidenceDisposition).toBe('context_only');
    const promoted = { ...source.context[0], evidenceDisposition: 'valuation_eligible', valuationEligible: true, identityMatched: true };
    expect(normalizeAnalysisMarketSale(wire(promoted), NOW, { signingKey: SIGNING_KEY, target: COMIC }).valuationEligible).toBe(false);
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it.each([365, 366, 730, 731])('does not broaden ComicConnect recency at day %s by signing', async (ageDays) => {
    boundaries.comic.mockResolvedValue(result([row('comic-date', { title: COMIC.title,
      date: new Date(NOW.getTime() - ageDays * 86400000).toISOString(), timeWindow: 'extended_12_to_36_months' })]));
    const source = await caller().getComicConnectData(COMIC) as Row;
    const normal = normalizeAnalysisMarketSale(source.sales[0], NOW, { signingKey: SIGNING_KEY, target: COMIC, category: 'comics' });
    expect(normal.valuationEligible).toBe(ageDays <= 365);
    const extended = normalizeAnalysisMarketSale(source.sales[0], NOW, { signingKey: SIGNING_KEY, target: COMIC, category: 'comics', allowIlliquidExtension: true });
    expect(extended.valuationEligible).toBe(ageDays <= 730);
  });
  it('seals only registered Weiss context facts and leaves other specialist registry sources untouched', async () => {
    boundaries.specialist.mockResolvedValueOnce(result([row('weiss-sale', { sourceId: 'weiss', priceBasis: 'closed', buyerPremiumIncluded: false, winningBid: 120 })],
      [row('weiss-context', { sourceId: 'weiss', completed: false, saleStatus: 'unknown', priceBasis: 'unknown', buyerPremiumIncluded: null, exclusionReason: 'actual incomplete flags' })]));
    const source = await caller().getSpecialistMarketplaceData({ ...CARD, sourceId: 'weiss' }) as Row;
    expect(sourceRows(source)).toHaveLength(2);
    expect(verify(source.sales[0])).toMatchObject({ sourceAdapter: 'weiss', price: 120, priceBasis: 'closed', buyerPremium: 'excluded', evidenceDisposition: 'context_only' });
    verify(source.context[0]); expectHeld(sourceRows(source)); expect(boundaries.llm).not.toHaveBeenCalled();
    boundaries.specialist.mockResolvedValueOnce(result([row('ngc-untouched', { sourceId: 'ngc' })]));
    const other = await caller().getSpecialistMarketplaceData({ ...CARD, sourceId: 'ngc' }) as Row;
    expect(other.sales[0].provenanceToken).toBeUndefined();
  });
  it('labels exact Weiss Signed Item source relevance separately from zero final money and rejected relevance without image dispatch', async () => {
    const relevant = weissRow('weiss-signed');
    const rejected = weissRow('weiss-replica', { title: 'Muhammad Ali facsimile signed boxing glove replica',
      identityMatched: false, matchedTokens: [], valuationEligible: false, exclusionReason: 'Replica/facsimile is not an authentic signed item.' });
    for (const raw of [relevant, rejected]) {
      for (const key of ['saleId', 'id', 'confirmed', 'metadataRanking', 'visualRequirement', 'raw']) expect(raw).not.toHaveProperty(key);
    }
    boundaries.specialist.mockResolvedValue({ source: 'weiss', label: 'Weiss Auctions', searchContract: 'automatic_title_search',
      query: 'unchanged synthetic Weiss query', sales: [relevant], context: [rejected],
      requestUrl: 'https://synthetic.invalid/weiss/completed-search', recordCap: 12, status: 'success', messages: ['Synthetic final hammer observation.'] });
    const input = { ...SIGNED, imageUrl: IMAGE, sourceId: 'weiss' as const };
    const source = await caller().getSpecialistMarketplaceData(input) as Row;
    expect(boundaries.specialist).toHaveBeenCalledTimes(1); expect(boundaries.specialist).toHaveBeenCalledWith(input);
    expect(source.sales).toHaveLength(1); expect(source.context).toHaveLength(1);
    expect(source.sales[0].sourceRelevance).toMatchObject({ role: 'signed_item_relevance', valuationEligible: true, identityMatched: true });
    expect(source.context[0].sourceRelevance).toMatchObject({ role: 'signed_item_relevance', valuationEligible: false, identityMatched: false, exclusionReason: rejected.exclusionReason });
    for (const sale of sourceRows(source)) {
      expect(verify(sale)).toMatchObject({ sourceAdapter: 'weiss', price: 120, priceBasis: 'closed', buyerPremium: 'excluded', evidenceDisposition: 'context_only' });
      expect(sale.valuationEligible).toBe(false); expect(sale.visualRequirement).toBeUndefined();
      expect(sale.metadataFieldComparisons).toBeDefined();
      const html = renderToStaticMarkup(createElement(TestAiCandidateStatus, { listing: sale }));
      for (const label of ['Execution:', 'Identity result:', 'Pricing use:', 'signed item relevance', 'Source context / review', 'hammer excluded']) expect(html).toContain(label);
      expect(html).toContain('not exact image identity or final pricing use');
    }
    expectHeld(sourceRows(source), SIGNED); expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it('retains existing Weiss rank/raw diagnostics while adding only Signed Item relevance and restrictive source proof', async () => {
    // Optional existing diagnostics are a preservation control, not claims that
    // the public Weiss parser currently emits rank/raw/visual execution fields.
    const raw = weissRow('weiss-existing-diagnostics', { metadataRanking: { occurrenceKey: 'weiss-existing-rank', scorerRole: 'exact_comparable' },
      metadataMatchRank: 7, raw: { sentinel: 'existing-Weiss-provider-diagnostic' }, visualRequirement: 'required',
      visualExecution: { state: 'not_dispatched', reasonCode: 'workflow_context_only', attempts: [] } });
    boundaries.specialist.mockResolvedValue(result([raw]));
    const source = await caller().getSpecialistMarketplaceData({ ...SIGNED, sourceId: 'weiss' }) as Row;
    const sale = source.sales[0];
    expect(sale.sourceRelevance.role).toBe('signed_item_relevance');
    for (const field of ['metadataRanking', 'metadataMatchRank', 'raw', 'visualRequirement', 'visualExecution']) expect(sale[field]).toEqual(raw[field]);
    expect(verify(sale).visualRequirement).toBe('required');
    expectHeld([sale], SIGNED); expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
  it('Goldin non-autograph records with images enter visual review', async () => {
    boundaries.specialist.mockResolvedValue(result([row('goldin-sale', { sourceId: 'goldin', priceBasis: 'closed', buyerPremiumIncluded: true,
      winningBid: 100, buyerPremiumPercentage: 20 })]));
    const source = await caller().getSpecialistMarketplaceData({ ...CARD, sourceId: 'goldin', visualProvider: 'manus_forge' }) as Row;
    expect(sourceRows(source)).toHaveLength(1);
    const sale = sourceRows(source)[0];
    expect(sale.valuationEligible).toBe(true);
    expect(verify(sale)).toMatchObject({ sourceAdapter: 'goldin', price: 120, buyerPremium: 'included', evidenceDisposition: 'valuation_eligible' });
    expect(sale.visualRequirement).toBe('required');
    expect(sale.visualReviewStatus).toBe('match');
    expect(sale.visualExecution?.state).toBe('completed');
    expect(source.sales).toHaveLength(1);
    expect(boundaries.llm).toHaveBeenCalled();
  });
  it('admits a completed Goldin comic when visual evidence reconciles only a non-material holder-label presentation difference', async () => {
    boundaries.specialist.mockResolvedValue(result([row('goldin-comic-holder-label', {
      sourceId: 'goldin', title: COMIC.title, identityMatched: false, priceBasis: 'closed',
      buyerPremiumIncluded: true, winningBid: 2500, buyerPremiumPercentage: 20,
    })]));
    boundaries.llm.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
      rationale: 'The same CGC grader and numeric grade are visible; only the holder-label presentation differs.',
      visualDifferences: [{ field: 'grading holder-label presentation',
        targetObservation: 'CGC grader and numeric grade 9.8 match; label layout differs.',
        candidateObservation: 'CGC grader and numeric grade 9.8 match; alternate label layout.',
        impact: 'Non-material holder-label presentation variation; grader and numeric grade match.' }],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true },
    }] }) } }] });
    const source = await caller().getSpecialistMarketplaceData({ ...COMIC, imageUrl: IMAGE, sourceId: 'goldin', visualProvider: 'manus_forge' }) as Row;
    expect(source.sales).toHaveLength(1);
    expect(source.context).toHaveLength(0);
    expect(source.sales[0]).toMatchObject({ evidenceDisposition: 'valuation_eligible', valuationEligible: true,
      visualReviewStatus: 'match', visualExecution: { state: 'completed' } });
    expect(source.sales[0].evidenceReasons.join(' ')).toContain('completed structured visual identity match');
  });
  it('retains an older approved Goldin comic in Historic Market Context, not current valuation', async () => {
    boundaries.specialist.mockResolvedValue(result([row('goldin-comic-historic', {
      sourceId: 'goldin', title: COMIC.title, identityMatched: false, priceBasis: 'closed',
      buyerPremiumIncluded: true, winningBid: 2500, buyerPremiumPercentage: 20,
      date: '2024-01-15T00:00:00.000Z',
    })]));
    boundaries.llm.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
      rationale: 'The same CGC grader and numeric grade are visible; only the holder-label presentation differs.',
      visualDifferences: [{ field: 'grading holder-label presentation', targetObservation: 'CGC grader and numeric grade 9.8 match; label layout differs.', candidateObservation: 'CGC grader and numeric grade 9.8 match; alternate label layout.', impact: 'Non-material holder-label presentation variation; grader and numeric grade match.' }],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true },
    }] }) } }] });
    const source = await caller().getSpecialistMarketplaceData({ ...COMIC, imageUrl: IMAGE, sourceId: 'goldin', visualProvider: 'manus_forge' }) as Row;
    expect(source.sales).toHaveLength(1);
    const sale = source.sales[0];
    verify(sale);
    expect(sale.identityApproval).toBeDefined();
    const analysisComic = { ...COMIC, approvalTargetImageReference: IMAGE };
    const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target: analysisComic, category: 'comics' });
    const profile = buildMarketProfile(analysisComic, [normalized.sale], null, NOW);
    const comparable = profile.comparables[0];
    expect(comparable.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.primaryValue).toBeNull();
    expect(candidateFinalDecision(comparable as any)).toMatchObject({ label: 'HISTORIC MARKET CONTEXT', code: 'HISTORIC_MARKET_CONTEXT' });
  });
  it('does not use the holder-label exception for a material label designation conflict', async () => {
    boundaries.specialist.mockResolvedValue(result([row('goldin-comic-label-conflict', {
      sourceId: 'goldin', title: COMIC.title, identityMatched: false, priceBasis: 'closed',
      buyerPremiumIncluded: true, winningBid: 2500, buyerPremiumPercentage: 20,
    })]));
    boundaries.llm.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, finalDecision: 'no_match', verdict: 'mismatch', confidence: 'high', rationale: 'Synthetic material designation conflict.',
      visualDifferences: [{ field: 'grading label designation', targetObservation: 'CGC yellow Signature Series designation.',
        candidateObservation: 'CGC blue Universal designation.', impact: 'Material designation conflict.' }],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true },
    }] }) } }] });
    const source = await caller().getSpecialistMarketplaceData({ ...COMIC, imageUrl: IMAGE, sourceId: 'goldin', visualProvider: 'manus_forge' }) as Row;
    expect(source.sales).toHaveLength(0);
    expect(source.context).toHaveLength(1);
    expect(source.context[0].valuationEligible).toBe(false);
    const normalized = normalizeAnalysisMarketSale(wire(source.context[0]), NOW, { signingKey: SIGNING_KEY, target: COMIC, category: 'comics' });
    const profile = buildMarketProfile(COMIC, [normalized.sale], null, NOW);
    expect(profile.comparables[0]?.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
  });
  it('Goldin image-less non-autograph rows use metadata and completed-sale checks without visual approval', async () => {
    boundaries.llm.mockReset();
    boundaries.specialist.mockResolvedValue(result([row('goldin-no-image', {
      sourceId: 'goldin', imageUrl: null, priceBasis: 'closed', buyerPremiumIncluded: true,
      winningBid: 100, buyerPremiumPercentage: 20,
    })]));
    const source = await caller().getSpecialistMarketplaceData({ ...CARD, sourceId: 'goldin' }) as Row;
    expect(source.sales).toHaveLength(1);
    expect(source.context).toHaveLength(0);
    expect(source.sales[0]).toMatchObject({
      visualRequirement: 'not_required_goldin_metadata',
      visualReviewStatus: 'not_reviewed',
      evidenceDisposition: 'valuation_eligible',
      valuationEligible: true,
    });
    expect(source.sales[0].visualExecution).toMatchObject({ state: 'not_dispatched', reasonCode: 'workflow_context_only' });
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('Goldin signed-item actual relevance context is sealed after shared special partitions with no visual dispatch', async () => {
    boundaries.specialist.mockResolvedValue(result([row('goldin-signed', { title: 'Muhammad Ali Signed EVERLAST Boxing Glove PSA/DNA',
      sourceId: 'goldin', priceBasis: 'closed', buyerPremiumIncluded: true, winningBid: 100, buyerPremiumPercentage: 20 })]));
    const source = await caller().getSpecialistMarketplaceData({ ...SIGNED, sourceId: 'goldin' }) as Row;
    expect(sourceRows(source)).toHaveLength(1);
    const sale = sourceRows(source)[0]; verify(sale);
    expect(sale.sourceRelevance.role).toBe('signed_item_relevance');
    expect(sale.evidenceDisposition).toBe('context_only'); expectHeld(sourceRows(source), SIGNED as typeof CARD);
    expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('preserves specialist error with returned diagnostics rather than signing or dispatching it', async () => {
    const diagnostic = row('error-diagnostic', { sourceId: 'goldin', completed: false, saleStatus: 'unknown' });
    boundaries.specialist.mockResolvedValue(result([], [diagnostic], { status: 'error', messages: ['synthetic unavailable source'] }));
    const source = await caller().getSpecialistMarketplaceData({ ...CARD, sourceId: 'goldin' }) as Row;
    expect(source).toMatchObject({ status: 'error', sales: [], context: [diagnostic], messages: ['synthetic unavailable source'] });
    expect(source.context[0].provenanceToken).toBeUndefined(); expect(boundaries.llm).not.toHaveBeenCalled();
  });
  it('requires administrator access before any named source boundary', async () => {
    await expect(caller('user').getTheCardApiData(CARD)).rejects.toThrow();
    await expect(caller('user').getSpecialistMarketplaceData({ ...CARD, sourceId: 'weiss' })).rejects.toThrow();
    expect(boundaries.card).not.toHaveBeenCalled(); expect(boundaries.specialist).not.toHaveBeenCalled();
    expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });
});


const MCGWIRE = {
  title: '1985 Topps Mark McGwire Rookie #401 PSA 10', category: 'sports_cards', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ player: 'Mark McGwire', year: '1985', manufacturer: 'Topps', setName: 'Topps',
    cardNumber: '401', sport: 'Baseball', isGraded: 'Yes', quantity: '1', autograph: 'No',
    serialNumbered: 'No', relicMemorabilia: 'No', rookieCard: 'Yes' }),
};
const MCGWIRE_EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true };
// Deliberately not an allowlisted prose sentence. Identity comes from the enum,
// not recognition of a particular label/holder description.
const MCGWIRE_PRESENTATION = [{ field: 'grading label typography',
  targetObservation: 'PSA 10 header above the 1985 Topps Mark McGwire #401 card.',
  candidateObservation: 'PSA 10 header with a second USA TEAM descriptor above the 1985 Topps Mark McGwire #401 card.',
  impact: 'High: header typography and descriptor line differ.' },
{ field: 'holder framing', targetObservation: 'Narrow surrounding border.',
  candidateObservation: 'Wide surrounding border.', impact: 'Different photographic scale.' }];
function mcgwireGoldin(patch: Row = {}) {
  return row('goldin-mcgwire-401', { sourceId: 'goldin', title: MCGWIRE.title,
    url: 'https://goldin.co/item/synthetic-mcgwire-401', priceBasis: 'closed', buyerPremiumIncluded: true,
    winningBid: 100, buyerPremiumPercentage: 20, certificationCompany: 'PSA', grade: '10',
    ...patch });
}
function mcgwireModel(decision: unknown, patch: Row = {}) {
  boundaries.llm.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined) { boundaries.denied.push('unbound McGwire model request'); throw new Error('Synthetic candidate binding required'); }
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index),
      ...(decision === undefined ? {} : { finalDecision: decision }),
      verdict: 'match', confidence: 'high', rationale: 'Review note R7: header treatment changes; the shown object remains the PSA ten McGwire card.',
      visualDifferences: wire(MCGWIRE_PRESENTATION), visualEvidence: { ...MCGWIRE_EVIDENCE }, ...patch }] }) } }] };
  });
}
async function runMcgwire(patch: Row = {}) {
  boundaries.specialist.mockResolvedValue(result([], [mcgwireGoldin(patch)]));
  return wire(await caller().getSpecialistMarketplaceData({ ...MCGWIRE, sourceId: 'goldin',
    visualProvider: 'manus_forge', visualReviewVersion: 'visual-final-decision-v2' })) as Row;
}
function mcgwireProfile(sale: Row, targetPatch: Row = {}) {
  const target = { ...MCGWIRE, approvalTargetImageReference: IMAGE, ...targetPatch };
  const transported = analysisMarketSaleTransportSchema.parse(wire(sale));
  const verified = verifyCanonicalObservation(transported as any, { now: NOW, signingKey: SIGNING_KEY });
  expect(verified.verified).toBe(true);
  const normalized = normalizeAnalysisMarketSale(transported as any, NOW, { signingKey: SIGNING_KEY, target, category: 'sports_cards' });
  const profile = buildMarketProfile(target, [normalized.sale], null, NOW);
  return { transported, verified, normalized, profile, comparable: profile.comparables[0] };
}

describe('Goldin McGwire #401 PSA 10 structured final-decision route contract (offline)', () => {
  it('admits a high-value Goldin historic match without the owner-estimate price gate', async () => {
    mcgwireModel('match');
    const source = await runMcgwire({ date: '2024-01-15T00:00:00.000Z' });
    expect(source.sales).toHaveLength(1);
    const sale = source.sales[0];
    const { normalized, profile, comparable } = mcgwireProfile(sale, { statedTradeValue: 1_000_000 });
    expect(normalized.sale.evidenceReasons ?? []).not.toContain(expect.stringMatching(/high-value price safety gate/i));
    expect(normalized.sale.analysisIntake?.sourceAdmission.blockerCodes ?? []).not.toContain('HIGH_VALUE_PRICE_TOO_LOW');
    expect(normalized.sale.analysisIntake?.sourceAdmission.blockerCodes ?? []).not.toContain('HIGH_VALUE_PRICE_TOO_HIGH');
    expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.primaryValue).toBeNull();
    expect(comparable.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(candidateFinalDecision(comparable as any)).toMatchObject({ label: 'HISTORIC MARKET CONTEXT', code: 'HISTORIC_MARKET_CONTEXT' });
  });

  it.each([
    { name: 'recent', date: '2026-11-01T00:00:00.000Z', expected: 'CURRENT_SALES_PRIMARY' },
    { name: 'historic', date: '2024-01-15T00:00:00.000Z', expected: 'HISTORIC_MARKET_CONTEXT' },
  ])('preserves a $name match through source, signed JSON, normalization and final decision despite arbitrary prose', async ({ date, expected }) => {
    mcgwireModel('match', { verdict: 'mismatch' });
    const source = await runMcgwire({ date, identityMatched: false, valuationEligible: false,
      exclusionReason: 'Broad provider title threshold did not establish identity.',
      evidenceDisposition: 'rejected_objective_conflict', hardException: true,
      evidenceReasons: ['An earlier visual label description was treated as a hard conflict.'],
      visualAdmissionReason: 'An earlier visual label description was treated as a hard conflict.' });
    expect(source.sales).toHaveLength(1); expect(source.context).toHaveLength(0);
    const sale = source.sales[0];
    expect(sale).toMatchObject({ visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
      valuationEligible: true, evidenceDisposition: 'valuation_eligible', visualExecution: { hardExclusion: false } });
    expect(sale.visualDifferences).toEqual(MCGWIRE_PRESENTATION);
    const { transported, verified, normalized, profile, comparable } = mcgwireProfile(sale);
    expect(transported.visualReviewFinalDecision).toBe('match');
    expect((verified.sale as Row).visualReviewFinalDecision).toBe('match');
    expect((normalized.sale as Row).visualReviewFinalDecision).toBe('match');
    expect((comparable as Row).visualReviewFinalDecision).toBe('match');
    expect(comparable.valuationUse?.use.code).toBe(expected);
    expect(candidateFinalDecision(comparable as any).code).toBe(expected);
    expect(profile.authoritativeSaleCount).toBe(expected === 'CURRENT_SALES_PRIMARY' ? 1 : 0);
    expect(boundaries.llm).toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'no_match', value: 'no_match', expected: 'no_match' },
    { name: 'inconclusive', value: 'inconclusive', expected: 'inconclusive' },
    { name: 'malformed live decision', value: 'maybe', expected: 'inconclusive' },
    { name: 'absent live decision', value: undefined, expected: 'inconclusive' },
  ])('preserves $name rather than recovering a match from presentation prose or 100-point metadata', async ({ value, expected }) => {
    mcgwireModel(value);
    const source = await runMcgwire();
    expect(source.sales).toHaveLength(0); expect(source.context).toHaveLength(1);
    const sale = source.context[0];
    expect(sale.visualReviewFinalDecision).toBe(expected);
    expect(sale.valuationEligible).toBe(false); expect(sale.identityApproval).toBeUndefined();
    const { verified, normalized, profile, comparable } = mcgwireProfile(sale);
    expect((verified.sale as Row).visualReviewFinalDecision).toBe(expected);
    expect((normalized.sale as Row).visualReviewFinalDecision).toBe(expected);
    expect((comparable as Row).visualReviewFinalDecision).toBe(expected);
    expect(profile.authoritativeSaleCount).toBe(0); expect(profile.primaryValue).toBeNull();
    expect(candidateFinalDecision(comparable as any).code).not.toBe('CURRENT_SALES_PRIMARY');
    expect(candidateFinalDecision(comparable as any).code).not.toBe('HISTORIC_MARKET_CONTEXT');
  });

  it.each([
    ['dateMatches', '2026-11-01T00:00:00.000Z'],
    ['varietyMatches', '2026-11-01T00:00:00.000Z'],
    ['dateMatches', '2024-01-15T00:00:00.000Z'],
    ['varietyMatches', '2024-01-15T00:00:00.000Z'],
  ] as const)('blocks contradictory high-confidence %s match dated %s through the actual route', async (field, date) => {
    mcgwireModel('match', { visualEvidence: { ...MCGWIRE_EVIDENCE, [field]: false } });
    const source = await runMcgwire({ date });
    expect(boundaries.llm).toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
    expect(source.sales).toHaveLength(0); expect(source.context).toHaveLength(1);
    const sale = source.context[0];
    expect(sale).toMatchObject({ visualReviewFinalDecision: 'inconclusive', visualReviewStatus: 'unreadable', valuationEligible: false });
    expect(sale.identityApproval).toBeUndefined();
    const { verified, normalized, profile, comparable } = mcgwireProfile(sale);
    expect((verified.sale as Row).visualReviewFinalDecision).toBe('inconclusive');
    expect(getVerifiedIdentityApproval(verified.sale, { ...MCGWIRE, approvalTargetImageReference: IMAGE }, IMAGE)).toBeNull();
    expect((normalized.sale as Row).visualReviewFinalDecision).toBe('inconclusive');
    expect(normalized.valuationEligible).toBe(false);
    expect((comparable as Row).visualReviewFinalDecision).toBe('inconclusive');
    expect(profile.authoritativeSaleCount).toBe(0); expect(profile.primaryValue).toBeNull();
    for (const blocked of ['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']) {
      expect(comparable.valuationUse?.use.code).not.toBe(blocked);
      expect(candidateFinalDecision(comparable as any).code).not.toBe(blocked);
    }
  });

  it('does not let an unsigned browser match replace a signed no_match or create approval', async () => {
    mcgwireModel('no_match');
    const source = await runMcgwire(); const original = source.context[0];
    const forged = wire({ ...original, visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
      evidenceDisposition: 'valuation_eligible', valuationEligible: true,
      visualExecution: { ...original.visualExecution, hardExclusion: false,
        identity: { result: 'match', origin: 'visual', reviewVerdict: 'match', finalDecision: 'match' } } });
    const { verified, normalized, profile } = mcgwireProfile(forged);
    expect((verified.sale as Row).visualReviewFinalDecision).toBe('no_match');
    expect((normalized.sale as Row).visualReviewFinalDecision).toBe('no_match');
    expect(getVerifiedIdentityApproval(verified.sale, { ...MCGWIRE, approvalTargetImageReference: IMAGE }, IMAGE)).toBeNull();
    expect(profile.authoritativeSaleCount).toBe(0); expect(profile.primaryValue).toBeNull();
  });

  it.each([
    { name: 'wrong grade', patch: { title: '1985 Topps Mark McGwire Rookie #401 PSA 9', grade: '9' } },
    { name: 'wrong grader', patch: { title: '1985 Topps Mark McGwire Rookie #401 SGC 10', certificationCompany: 'SGC' } },
    { name: 'real multi-card lot', patch: { title: '1985 Topps Mark McGwire #401 PSA 10 Lot of 2 Cards', lotQuantity: 2 } },
  ])('preserves deterministic $name guards despite a structured visual match', async ({ patch }) => {
    mcgwireModel('match'); const source = await runMcgwire(patch);
    expect(source.sales).toHaveLength(0); expect(source.context).toHaveLength(1);
    expect(source.context[0].valuationEligible).toBe(false);
    const { profile } = mcgwireProfile(source.context[0]);
    expect(profile.authoritativeSaleCount).toBe(0); expect(profile.primaryValue).toBeNull();
  });
});
