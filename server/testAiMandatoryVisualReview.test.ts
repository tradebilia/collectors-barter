import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({ model: vi.fn(), db: vi.fn(() => { throw new Error('Mandatory visual tests forbid database access'); }) }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-mandatory-visual', appId: 'offline-mandatory-visual' } }));
import { buildVisualTargetMetadata, filterVisualSourceCandidates } from './testAiVisualSourceFilter';
import { testAIRouter } from './testAIRouter';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { EBAY_VISUAL_REVIEW_VERSION, candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
const CARD = '1989 Upper Deck Ken Griffey Jr. #1 PSA 10';
const SHIRT = 'Ken Griffey Jr. Star Rookie T-Shirt - 1989 Upper Deck Baseball Card #1 PSA 10';
const TARGET_IMAGE = 'https://example.test/mandatory-review/target-card.jpg';
const DETAILS = { player: 'Ken Griffey Jr.', year: '1989', manufacturer: 'Upper Deck', setName: 'Upper Deck', cardNumber: '1', sport: 'Baseball', isGraded: 'Yes', gradingCompany: 'PSA', grade: '10' };
const target = buildVisualTargetMetadata({ title: CARD, category: 'sports_cards', itemType: 'single_card', grade: '10', certificationCompany: 'PSA', fullItemDetails: DETAILS });
const candidate = (index: number): Row => ({ title: CARD, saleId: `mandatory-${index}`, imageUrl: `https://example.test/mandatory-review/card-${index}.jpg`, price: 200, sourceId: 'ebay_active', category: 'sports_cards', itemType: 'single_card', ...DETAILS });
const matchEvidence = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, mintMarkMatches: true };
let decision: 'match' | 'no_match' | 'inconclusive';
let indices: number[];
function modelReply(request: Row) {
  const parts = request.messages[0].content as Row[];
  const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
  const index = Number(text.match(/CANDIDATE (\d+)(?::|\s)/)?.[1]);
  expect(Number.isFinite(index)).toBe(true); indices.push(index);
  expect(parts.filter(part => part.type === 'image_url')).toHaveLength(2);
  const shirt = text.includes(SHIRT);
  const result = shirt ? 'no_match' : decision;
  const evidence = result === 'match' ? matchEvidence : { ...matchEvidence, identityMatches: false, artworkMatches: false, slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: true };
  return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: index, finalDecision: result, verdict: result === 'match' ? 'match' : result === 'no_match' ? 'mismatch' : 'unreadable', confidence: result === 'inconclusive' ? 'low' : 'high', rationale: shirt ? 'The candidate is a T-shirt bearing a printed card image, not a physical graded sports card. This is a different product identity.' : result === 'match' ? 'The same physical graded card and mandatory identity facts agree.' : 'Required product identity cannot be confirmed.', visualDifferences: shirt ? [{ field: 'item form', targetObservation: 'Physical sports card in a PSA slab', candidateObservation: 'Blue T-shirt with a printed card image', impact: 'Material product identity difference' }] : [], visualEvidence: evidence }] }) } }] };
}
const rows = (result: Row): Row[] => [...result.listings, ...(result.contextListings ?? [])];
const run = (listings: Row[], patch: Row = {}) => filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay active listings', targetImageUrl: TARGET_IMAGE, targetMetadata: target, visualProvider: 'openai', listings, ...patch });
beforeEach(() => {
  vi.clearAllMocks(); decision = 'match'; indices = [];
  offline.model.mockImplementation(async request => modelReply(request));
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('External network denied'); }));
  vi.stubEnv('DATABASE_URL', '');
});
afterEach(() => { expect(offline.db).not.toHaveBeenCalled(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('mandatory visual comparison of image-bearing market candidates', () => {
  it('reviews only the native ten-card shortlist and leaves the rank-14 USD20 shirt unreviewed and unused', async () => {
    const listings = Array.from({ length: 54 }, (_, index) => candidate(index));
    listings[13] = { ...listings[13], title: SHIRT, price: 20 };
    const original = structuredClone(listings);
    const result = await run(listings);
    expect(new Set(indices).size).toBe(10);
    expect(result.visualExecutionCounts).toMatchObject({ inputOccurrenceCount: 54, emittedOccurrenceCount: 54, dispatchedCandidateCount: 10, responseReviewedCandidateCount: 10 });
    expect(result.reviews).toHaveLength(10);
    expect(rows(result)).toHaveLength(54);
    for (const row of rows(result).filter(row => !row.visualExecution.attempts.length)) {
      expect(row.visualReviewStatus).toBe('not_reviewed');
      expect(row.visualExecution.reasonCode).toBe('selection_excluded');
      expect(currentMarketContextAdmission(row).eligible).toBe(false);
    }
    const shirt = rows(result).find(row => row.saleId === 'mandatory-13')!;
    expect(shirt.metadataMatchScore).toBeGreaterThanOrEqual(90);
    expect(shirt.visualExecution.attempts).toEqual([]);
    expect(candidateVisualFinalDecision(shirt)).not.toBe('match');
    expect(currentMarketContextAdmission(shirt)).toEqual({ eligible: false, basis: 'held' });
    expect(listings).toEqual(original);
  });
  it('retains a below-threshold image as unreviewed without spending model requests', async () => {
    decision = 'no_match';
    const result = await run([{ title: 'Unidentified item', imageUrl: 'https://example.test/mandatory-review/unidentified.jpg', saleId: 'unknown-product', sourceId: 'ebay_active', price: 20 }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(rows(result)[0].visualExecution).toMatchObject({ reasonCode: 'selection_excluded', attempts: [] });
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
  });
  it.each(['Goldin', 'eBay Sold-Comps', 'Mercari', 'The Card API', 'Cardsight.ai', 'Hakes'])('uses the native sold-source budget for %s without source-label bypass', async sourceLabel => {
    const result = await run(Array.from({ length: 35 }, (_, index) => candidate(index)), { sourceRole: 'marketplace', sourceLabel, reviewBudgetRole: 'sold_source' });
    expect(new Set(indices).size).toBe(10);
    expect(result.reviewBudget).toMatchObject({ existingScoreBandCap: 10, requestedSelectionBudget: 10, eligibleImageBearingCount: 35, selectedCount: 10, queuedCount: 10 });
    expect(result.visualExecutionCounts?.dispatchedCandidateCount).toBe(10);
    expect(rows(result)).toHaveLength(35);
  });
  it('does not dispatch a deterministic grade conflict and keeps the independent hold', async () => {
    const result = await run([{ ...candidate(0), title: '1989 Upper Deck Ken Griffey Jr. #1 PSA 9', grade: '9' }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(rows(result)[0].visualExecution).toMatchObject({ hardExclusion: true, attempts: [], selectedForReview: false });
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
  });
  it('compares the actual offered product when the shirt is inside the bounded shortlist', async () => {
    const result = await run([{ ...candidate(0), title: SHIRT, price: 20 }]);
    expect(indices).toContain(0);
    const prompt = JSON.stringify(offline.model.mock.calls[0][0].messages);
    expect(prompt).toContain('Compare the actual physical product offered');
    expect(prompt).toContain('A sports card printed on apparel');
    expect(candidateVisualFinalDecision(rows(result)[0])).toBe('no_match');
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
  });
  it('does not invent a visual review when the target image is missing', async () => {
    const result = await run([candidate(0)], { targetImageUrl: null });
    expect(offline.model).not.toHaveBeenCalled();
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
  });
  it('keeps a caller-imposed expired deadline explicitly held rather than implicitly admitting the image', async () => {
    const result = await run([candidate(0)], { reviewDeadlineAt: Date.now() - 1 });
    expect(offline.model).not.toHaveBeenCalled();
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
    expect(rows(result)[0].visualExecution.reasonCode).toBe('overall_deadline');
  });
  it('keeps provider failures held even with high metadata scores and image references', async () => {
    offline.model.mockRejectedValue(new Error('Offline model image fetch failed'));
    const result = await run([candidate(0)]);
    expect(offline.model).toHaveBeenCalled();
    expect(currentMarketContextAdmission(rows(result)[0]).eligible).toBe(false);
  });
});

describe('actual eBay retrieval to final candidate rendering', () => {
  it('preserves the cap-skipped rank-14 shirt through JSON and ledger without admitting its USD20 ask', async () => {
    vi.stubEnv('EBAY_PROD_CLIENT_ID', 'offline-mandatory-client');
    vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'offline-mandatory-secret');
    const providers = Array.from({ length: 16 }, (_, index) => ({ itemId: `v1|mandatory-${index}|0`, title: index === 13 ? SHIRT : CARD, itemWebUrl: `https://www.ebay.com/itm/mandatory-${index}`, price: { value: index === 13 ? '20' : '200', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: candidate(index).imageUrl }, itemDetails: DETAILS }));
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
      const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
      if (url.origin === 'https://api.ebay.com') {
        if (url.pathname === '/identity/v1/oauth2/token') return new Response(JSON.stringify({ access_token: 'offline-mandatory-token' }));
        if (url.pathname === '/buy/browse/v1/item_summary/search') return new Response(JSON.stringify({ total: providers.length, itemSummaries: Number(url.searchParams.get('offset') ?? 0) === 0 ? providers : [] }));
        const provider = providers.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
        if (provider) return new Response(JSON.stringify(provider));
      }
      throw new Error(`Forbidden external request ${url.origin}${url.pathname}`);
    }));
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
    const packet = JSON.parse(JSON.stringify(await caller.getEbayData({ title: CARD, category: 'sports_cards', itemType: 'single_card', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify(DETAILS), imageUrl: TARGET_IMAGE, includeVisualReview: true, visualProvider: 'openai', visualReviewVersion: EBAY_VISUAL_REVIEW_VERSION })));
    expect(packet.error).toBeNull();
    const merged = mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(packet)]) as Row[];
    expect(merged).toHaveLength(16);
    const shirt = merged.find(row => row.title === SHIRT)!;
    expect(shirt).toBeDefined();
    expect(shirt.visualExecution.attempts).toEqual([]);
    expect(shirt.visualExecution.reasonCode).toBe('selection_excluded');
    expect(candidateVisualFinalDecision(shirt)).not.toBe('match');
    expect(currentMarketContextAdmission(shirt)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(shirt).label).not.toContain('CURRENT MARKET CONTEXT');
    const card = merged.find(row => row.title === CARD)!;
    expect(currentMarketContextAdmission(card)).toEqual({ eligible: true, basis: 'visual_match' });
    const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }]);
    expect(intake.submitted).toEqual([]);
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', children: createElement(TestAiCandidateMasterList, { listings: [shirt], sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE }) }));
    expect(html).toContain(SHIRT);
    expect(html).not.toContain('CURRENT MARKET CONTEXT');
    expect(html).not.toContain('HIGH METADATA SCORE');
    expect(html).not.toContain('Visual decision: MATCH');
  });
});
