import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Dated Pokémon tracker fixtures forbid DB access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'ppt-valuation-test-signing-key', appId: 'ppt-valuation-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { testAIRouter, sealSoldCompsFinalVisualListings } from './testAIRouter';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { deduplicateMarketSales } from './testAiComparableEngine';
import { buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { verifyCanonicalObservation, getVerifiedIdentityApproval } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
const NOW = new Date('2026-12-23T03:00:00Z'), DAY = 86_400_000;
const KEY = 'ppt-valuation-test-signing-key';
const TARGET_IMAGE = 'https://example.test/ppt/target.jpg', IMAGE = 'https://example.test/ppt/sale.jpg';
const TITLE = '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7 English';
const TARGET = { title: TITLE, category: 'pokemon', itemType: 'single_card', grade: '7.00', certificationCompany: 'BGS',
  itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', cardType: 'Regular', setName: 'Call of Legends',
    editionEra: 'Other', customEditionEra: 'Call of Legends', finish: 'Holo', isGraded: 'yes', language: 'English', year: '2011' }) };
// Explicit provider facts for this coherent positive catalog fixture, not target-derived enrichment.
const CARD = { tcgPlayerId: '88629', name: 'Rayquaza (Shiny)', cardNumber: 'SL10', setName: 'Call of Legends',
  totalSetNumber: null, cardType: 'Regular', language: 'English', year: '2011' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
let members: Row[], decision: 'match' | 'no_match' | 'inconclusive' | 'missing', detailPatch: Row, recoverImage: boolean;
const parts = (request: Row): Row[] => request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', 'ppt-offline-api-key'); vi.stubEnv('DATABASE_URL', '');
  decision = 'match'; detailPatch = {}; recoverImage = false;
  members = [{ listingId: '176000000154', title: TITLE, price: 1500, soldDate: '2026-11-16T04:41:07Z',
    url: 'https://www.ebay.com/itm/176000000154', listingType: 'auction', bestOfferAccepted: false,
    shippingCost: 12, source: 'ebay', imageUrl: IMAGE }];
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://www.pokemonpricetracker.com' && (!init?.method || init.method === 'GET')
      && new Headers(init?.headers).get('Authorization') === 'Bearer ppt-offline-api-key') {
      if (url.pathname === '/api/v2/cards') return Response.json({ data: [CARD] });
      if (url.pathname === '/api/v2/cards/88629') {
        expect(url.searchParams.get('days')).toBe('365');
        // This response independently supplies language in metadata, not raw card data.
        const { language: _catalogLanguage, ...detailCard } = CARD;
        return Response.json({ data: { ...detailCard, prices: { primaryPrinting: 'Holofoil' }, ebay: {
          salesByGrade: { bgs7: { count: 4, averagePrice: 1744.3, minPrice: 1211, maxPrice: 2461.2 } },
          soldListings: { bgs7: wire(members), psa10: [{ ...members[0], price: 99999 }] } }, ...detailPatch },
          metadata: { language: 'english' } });
      }
      if (url.pathname === '/api/v2/population') return Response.json({ message: 'Business required' }, { status: 403 });
    }
    // Missing-photo scenarios exercise the real bounded listing recovery, but no live HTTP.
    if (url.origin === 'https://www.ebay.com' && recoverImage) return new Response(`<meta property="og:image" content="${IMAGE}">`,
      { status: 200, headers: { 'content-type': 'text/html' } });
    if (url.origin === 'https://www.ebay.com' || url.origin === 'https://r.jina.ai') return new Response('not available', { status: 404 });
    offline.denied.push(`Unexpected HTTP ${url.origin}${url.pathname}`); throw new Error('Unconfigured external request');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), images = content.filter(part => part.type === 'image_url');
    const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || images.length !== 2 || images[0].image_url.url !== TARGET_IMAGE || images[1].image_url.url !== IMAGE) {
      offline.denied.push('Unexpected model image binding'); throw new Error('Unconfigured external model request');
    }
    const match = decision === 'match';
    return { choices: [{ message: { content: JSON.stringify({ reviews: decision === 'missing' ? [] : [{
      candidateIndex: Number(index), finalDecision: decision, verdict: match ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable',
      confidence: 'high', rationale: 'Controlled test response, not live photo proof: ' + (match ? 'same card and required grading' : 'identity not matched'),
      visualDifferences: [], visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: match, identityMatches: match, artworkMatches: match, rawOrLooseVisible: false } }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
async function route(options: { targetImage?: boolean; target?: Omit<typeof TARGET, 'grade'> & { grade?: string } } = {}) {
  const target = options.target ?? TARGET, hasImage = options.targetImage !== false;
  const original = wire(members);
  const packet: Row = wire(await caller().getPokemonPriceTrackerData({ ...target, ...(hasImage ? { imageUrl: TARGET_IMAGE } : {}) } as any));
  const intake = buildItemAuditSubmission([{ id: 'pokemon_price_tracker', label: 'Pokémon Price Tracker', kind: 'market_completed', packet }], 'ppt-contract-run');
  const auditTarget = { ...target, ...(hasImage ? { approvalTargetImageReference: TARGET_IMAGE } : {}) };
  const calls = [offline.fetch.mock.calls.length, offline.model.mock.calls.length];
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  expect([offline.fetch.mock.calls.length, offline.model.mock.calls.length]).toEqual(calls);
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: 'ppt-contract-run', submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: profile.comparables }, children: createElement(TestAiCandidateMasterList, { listings: intake.sources[0].rows,
      sourceLabel: 'Pokémon Price Tracker', targetImageUrl: hasImage ? TARGET_IMAGE : undefined }) }));
  expect(members).toEqual(original);
  return { packet, intake, profile, normalized, html, auditTarget };
}
function unused(result: Awaited<ReturnType<typeof route>>) {
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.auditTarget as any)).toBeNull();
}
describe('Pokémon Price Tracker actual route, JSON, signed normalization, final audit and React', () => {
  it('uses a recent real matching sale, not any lifetime aggregate, in final valuation', async () => {
    const result = await route();
    expect(offline.model).toHaveBeenCalled(); expect(result.packet.sales).toHaveLength(1);
    expect(candidateVisualFinalDecision(result.packet.sales[0])).toBe('match');
    expect(result.packet.sales[0].identityApproval).toMatchObject({ status: 'approved' });
    expect(verifyCanonicalObservation(result.packet.sales[0], { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.primaryValue).toBe(1500); expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).toContain('USED IN VALUATION');
  });
  it.each([365, 366])('routes a sale exactly %i days old to the proper final destination', async age => {
    members[0].soldDate = new Date(NOW.getTime() - age * DAY).toISOString(); const result = await route();
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe(age === 365 ? 'CURRENT_SALES_PRIMARY' : 'HISTORIC_MARKET_CONTEXT');
    expect(result.profile.primaryValue).toBe(age === 365 ? 1500 : null);
    expect(result.html).toContain(age === 365 ? 'USED IN VALUATION' : 'HISTORIC MARKET CONTEXT');
  });
  it('keeps even one millisecond beyond the 365-day boundary historic in final normalization', async () => {
    members[0].soldDate = new Date(NOW.getTime() - 365 * DAY - 1).toISOString(); const result = await route();
    expect(result.profile.primaryValue).toBeNull(); expect(result.normalized[0].recency).toBe('historical');
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
  });
  it('uses a Fanatics paid amount without adding its included premium again', async () => {
    Object.assign(members[0], { source: 'fanatics', listingId: 'fanatics:paid-1', url: 'https://sales-history.fanaticscollect.com/paid-1', price: 1800 });
    const result = await route(); expect(result.profile.primaryValue).toBe(1800);
    expect(result.packet.sales[0]).toMatchObject({ price: 1800, buyerPremium: 'included', priceBasis: 'realized' });
  });
  it.each(['no_match', 'inconclusive', 'missing'] as const)('does not override the actual deciding %s', async value => {
    decision = value; const result = await route(); unused(result);
  });
  it.each([null, 'invalid', '2026-02-30', '2026-12-24T00:00:00Z'])('holds missing, invalid and future member dates %j despite aggregate last-sale context', async soldDate => {
    members[0].soldDate = soldDate; const result = await route(); unused(result);
    expect(result.packet.sales).toEqual([]); expect(result.packet.context).toHaveLength(1);
  });
  it.each([{ currency: 'EUR' }, { price: null }, { bestOfferAccepted: true }, { source: 'unknown' }])('keeps independent unresolved financial/source facts held: %j', async patch => {
    Object.assign(members[0], patch); const result = await route(); unused(result);
  });
  it.each([{ confirmed: false }, { saleStatus: 'completed', status: 'cancelled' },
    { url: 'https://sales-history.fanaticscollect.com/paid-1' }, { url: 'https://www.ebay.com/itm/176000000999' },
    { source: 'fanatics', listingId: 'fanatics:paid-1', url: 'https://sales-history.fanaticscollect.com/paid-1',
      priceBasis: 'hammer', buyerPremium: 'excluded', buyerPremiumIncluded: false }])(
    'keeps reviewed source contradictions held through the final audit: %j', async patch => {
      Object.assign(members[0], patch); const original = wire(members[0]), result = await route(); unused(result);
      expect(result.packet.context[0].raw).toEqual(original);
    });
  it('holds a malformed status member without losing its valid route siblings', async () => {
    members.push({ ...wire(members[0]), listingId: '176000000155', url: null, saleStatus: { toString: 'cancelled' } });
    members.push({ ...wire(members[0]), listingId: '176000000156', url: null });
    const result = await route(); expect(result.packet.valuationWindow.malformed).toBe(1);
    expect(result.profile.authoritativeSaleCount).toBe(2); expect(result.profile.primaryValue).toBe(1500);
  });
  it('admits a real source listing ID with its own photo when no listing URL was supplied', async () => {
    delete members[0].url; const result = await route(); expect(result.profile.primaryValue).toBe(1500);
    expect(result.packet.sales[0].url).toBeNull();
  });
  it.each(['BGS 6', 'PSA 7', 'BGS 7 OC', 'BGS 7+', 'BGS 7 German', 'BGS 7 Lot of 2 Cards'])('preserves independent grade/grader/qualifier/language/quantity safeguards: %s', async suffix => {
    members[0].title = TITLE.replace('BGS 7 English', suffix); unused(await route());
  });
  it.each([{ grade: '6' }, { metadata: { grade: '7', numericGrade: '6' } }, { lotQuantity: 2 }, { itemCount: 2 },
    { cardNumber: 'SL11' }, { language: 'German' }, { edition: '1st Edition' }, { finish: 'Non-Holo' }])(
    'retains independent opposing original metadata through native filtering: %j', async patch => {
      Object.assign(members[0], patch); unused(await route());
    });
  it('handles the actual inventory shape with grade supplied only in the independently owned target title', async () => {
    const { grade: _grade, ...target } = TARGET;
    const result = await route({ target });
    expect(result.packet.gradeReference.key).toBe('bgs7'); expect(result.profile.primaryValue).toBe(1500);
  });
  it('requires actual listing imagery and never substitutes the catalog photo', async () => {
    delete members[0].imageUrl; detailPatch.imageUrl = IMAGE;
    const result = await route(); unused(result); expect(offline.model).not.toHaveBeenCalled();
  });
  it('uses source-bound listing-page photo recovery through actual review, signing and final valuation', async () => {
    delete members[0].imageUrl; recoverImage = true;
    const result = await route();
    expect(result.packet.sales[0].imageRetrieval).toMatchObject({ method: 'listing_page_fallback',
      listingUrl: 'https://www.ebay.com/itm/176000000154', imageUrl: IMAGE });
    expect(offline.model).toHaveBeenCalled(); expect(result.profile.primaryValue).toBe(1500);
  });
  it('requires a real target-photo binding', async () => { unused(await route({ targetImage: false })); expect(offline.model).not.toHaveBeenCalled(); });
  it('keeps Free aggregates completely outside sale intake and valuation', async () => {
    detailPatch.ebay = { salesByGrade: { bgs7: { count: 4, averagePrice: 1744.3, minPrice: 1211, maxPrice: 2461.2 } } };
    const result = await route(); unused(result); expect(result.intake.submitted).toEqual([]);
    expect(result.packet.valuationWindow.status).toBe('individual_listings_not_returned'); expect(offline.model).not.toHaveBeenCalled();
  });
  it('does not give a malformed soldListings array synthetic member rows', async () => {
    detailPatch.ebay = { soldListings: { bgs7: { count: 4 } } };
    const result = await route(); unused(result); expect(result.packet.valuationWindow.status).toBe('malformed_listings');
  });
  it('deduplicates the same actual provider transaction before final valuation', async () => {
    members.push(wire(members[0])); const result = await route();
    expect(result.profile.authoritativeSaleCount).toBe(1); expect(result.profile.primaryValue).toBe(1500);
  });
  it('rejects a browser-edited amount or unsigned Match after an actual source response', async () => {
    const result = await route(); const changed = wire(result.intake.submitted[0]); changed.price = 1;
    expect(verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY }).verified).toBe(true);
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(audit.snapshot.profile.primaryValue).toBe(1500); // signed source amount wins
    delete changed.provenanceToken;
    const unsigned = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [changed] }) as any);
    expect(unsigned.snapshot.profile.primaryValue).toBeNull();
  });
  it('preserves the actual approved rows through both sides of the real trade analyzer route', async () => {
    const result = await route();
    offline.model.mockRejectedValue(new Error('Controlled narrative unavailable; deterministic values remain authoritative'));
    const trade = await caller().analyzeTrade(wire({ leftItem: result.auditTarget, rightItem: result.auditTarget,
      leftHistoricalTrendSales: result.packet.sales, rightHistoricalTrendSales: result.packet.sales,
      useImageAnalyzer: false, useVisualFieldCompletion: false }) as any);
    expect(trade).toMatchObject({ leftMarketProfile: { primaryValue: 1500, authoritativeSaleCount: 1 },
      rightMarketProfile: { primaryValue: 1500, authoritativeSaleCount: 1 } });
  });
  it('suppresses the same actual eBay sale across Price Tracker and Sold-Comps even without a URL', async () => {
    const result = await route(); const ppt = result.packet.sales[0];
    const sourceSale = { ...ppt, sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      sourceEndpoint: undefined, provenanceToken: undefined, provenance: undefined, identityApproval: undefined,
      observationId: undefined, canonicalTransactionId: undefined, saleId: 'v1|176000000154|0', url: null };
    const other = sealSoldCompsFinalVisualListings([sourceSale], { target: result.auditTarget, reviewedTarget: result.auditTarget,
      targetMetadata: buildVisualTargetMetadata(TARGET), targetImageReference: TARGET_IMAGE, expectedImageReference: TARGET_IMAGE,
      query: TITLE, acquiredAt: NOW, signingKey: KEY })[0];
    expect(other.identityApproval).toBeDefined();
    const audit = await caller().auditItemValuation(wire({ item: result.auditTarget, sales: [ppt, other] }) as any);
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
    expect(audit.snapshot.profile.comparables.some(row => row.valuationUse?.use.code === 'EXACT_DUPLICATE')).toBe(true);
    const relisted = { ...sourceSale, date: '2026-11-17T00:00:00Z' };
    expect(deduplicateMarketSales([ppt, relisted]).unique).toHaveLength(2);
    expect(deduplicateMarketSales([ppt, { ...sourceSale, saleId: '176000000155' }]).unique).toHaveLength(2);
  });
});
