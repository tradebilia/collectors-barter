import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComparableTarget } from './testAiComparableEngine';

// Lookup boundary only: the router, metadata scorer, named economics mapping,
// signer, verifier, normalizer and final comparable engine are NOT mocked.
const boundaries = vi.hoisted(() => ({
  specialist: vi.fn(), card: vi.fn(), cardsight: vi.fn(), lelands: vi.fn(),
  pristine: vi.fn(), comic: vi.fn(), llm: vi.fn(), fetch: vi.fn(),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'toy-carded-route-synthetic-signing-key-not-a-service-credential',
  appId: 'toy-carded-route-test',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: boundaries.llm }));
vi.mock('./theCardApi', () => ({ lookupTheCardApi: boundaries.card }));
vi.mock('./cardsightAi', () => ({ lookupCardsightAi: boundaries.cardsight, splitCardsightMarketplacePartitions: (listings: any[]) => ({ primary: listings, secondary: [] }) }));
vi.mock('./parseAuctionMarketData', () => ({
  lookupLelandsAuctions: boundaries.lelands, lookupPristineAuctions: boundaries.pristine,
  lookupCollectAuctions: () => { throw new Error('Collect acquisition forbidden in toy route test'); },
}));
vi.mock('./comicConnectMarketData', () => ({ lookupComicConnectSold: boundaries.comic }));
vi.mock('./specialistMarketplaceMarketData', () => ({ lookupSpecialistMarketplace: boundaries.specialist }));
import { testAIRouter } from './testAIRouter';
import { mapNamedSourceEconomics } from './testAiSourceEconomics';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile, scoreComparable } from './testAiComparableEngine';

const NOW = new Date('2026-11-27T12:00:00.000Z');
const SIGNING_KEY = 'toy-carded-route-synthetic-signing-key-not-a-service-credential';
const TITLE = '1985 Hasbro Transformers Bumblebee (Yellow) Series 2 Minicar Carded Action Figure - AFA NM 80';
const IMAGE = 'https://example.test/toy-carded/target.jpg';
const TARGET = {
  title: 'Bumblebee', category: 'vintage_toys', itemType: 'action_figure',
  grade: '80', certificationCompany: 'AFA', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ toyName: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers',
    year: '1985', packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes',
    isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' }),
} satisfies ComparableTarget & { imageUrl: string };
type Row = Record<string, any>;
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });

// Actual SpecialistMarketplaceRecord shape, not a common row() superset.
// Optional provider details/raw are explicit fixtures for contrary-fact tests.
function goldinRow(id: string, patch: Row = {}): Row {
  return {
    sourceId: 'goldin', provider: 'Goldin', title: TITLE, description: null,
    lotId: id, auctionName: null, url: `https://synthetic.invalid/goldin/item/${id}`,
    imageUrl: `https://example.test/toy-carded/${id}.jpg`,
    saleStatus: 'completed', completed: true, price: 120, currency: 'USD',
    date: '2026-11-20T00:00:00.000Z', grade: '80', certificationCompany: 'AFA',
    priceBasis: 'closed', buyerPremiumIncluded: true, winningBid: 100,
    buyerPremiumPercentage: 20, identityMatched: true, matchedTokens: ['bumblebee'],
    exclusionReason: null, valuationEligible: true,
    raw: { sentinel: `actual-provider-fact-${id}` }, ...patch,
  };
}
async function route(original: Row, target = TARGET) {
  const incoming = { source: 'goldin', label: 'Goldin', searchContract: 'automatic_title_search',
    query: 'unchanged synthetic Bumblebee query', sales: [original], context: [],
    messages: ['Synthetic completed detail observation, not an HTTP/parser test.'],
    requestUrl: 'https://synthetic.invalid/goldin/completed-search', recordCap: 50, status: 'success' };
  const before = wire(incoming);
  boundaries.specialist.mockResolvedValue(incoming);
  const source = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'goldin' }) as Row;
  expect(boundaries.specialist).toHaveBeenCalledTimes(1);
  expect(boundaries.specialist).toHaveBeenCalledWith({ ...target, sourceId: 'goldin' });
  expect(incoming).toEqual(before); // No rewriting actual provider facts.
  expect(source).toMatchObject({ status: 'success', messages: incoming.messages, query: incoming.query });
  const rows: Row[] = [...source.sales, ...source.context];
  expect(rows).toHaveLength(1);
  const sale = wire(rows[0]);
  expect(sale.raw).toEqual(original.raw);
  expect(sale.title).toBe(original.title);
  expect(sale.price).toBe(original.price);
  expect(sale.currency).toBe(original.currency);
  for (const key of ['complete', 'isComplete', 'completeness', 'itemDetails', 'fullItemDetails',
    'normalizedStructuredMetadata', 'details', 'packagingType']) {
    if (Object.prototype.hasOwnProperty.call(original, key)) expect(sale[key], key).toEqual(original[key]);
  }
  expect(sale).toMatchObject({ visualRequirement: 'not_required_goldin_metadata',
    visualReviewStatus: 'not_reviewed', visualExecution: { state: 'not_dispatched' } });
  expect(sale.identityApproval).toBeUndefined();
  const verified = verifyCanonicalObservation(sale, { now: NOW, signingKey: SIGNING_KEY });
  expect(verified.verified).toBe(true);
  expect(getVerifiedIdentityApproval(verified.sale, target)).toBeNull();
  expect(verified.sale).toMatchObject({ sourceAdapter: 'goldin', title: original.title,
    currency: original.currency });
  // Canonical economics intentionally replaces invalid/non-positive amounts
  // with null; the route's actual provider amount remains unchanged above.
  expect(verified.sale.price).toBe(original.price > 0 ? original.price : null);
  return { source, sale, verified };
}
function normalize(sale: Row) {
  return normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: SIGNING_KEY, target: TARGET,
    category: TARGET.category, analysisRunId: 'toy-carded-route-synthetic-run' });
}
function noMoney(sale: Row, requireSourceHold = true) {
  const decision = normalize(sale);
  if (requireSourceHold) expect(decision.valuationEligible).toBe(false);
  const profile = buildMarketProfile(TARGET, [decision.sale], null, NOW);
  expect(profile.authoritativeSaleCount).toBe(0);
  expect(profile.valuationEligibleSaleCount).toBe(0);
  expect(profile.primaryValue).toBeNull();
  expect(profile.marketRange.supported).toBe(false);
  expect(profile.comparables).toHaveLength(1);
  expect(profile.comparables[0].valuationUse?.use.primaryMarketSales).toBe(false);
  expect(profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(profile.finalUseReport?.priceGroups.filter(group => group.priceRole === 'primary_market_sales')).toEqual([]);
  return { decision, profile };
}
function comparison(sale: Row, key: string) {
  const result = sale.metadataFieldComparisons.find((entry: Row) => entry.fieldKey === key);
  expect(result, `actual metadata comparison row ${key}`).toBeDefined();
  return result as Row;
}
async function held(original: Row, denyCompleteAward = false) {
  const receipt = await route(original);
  expect(receipt.source.sales).toHaveLength(0);
  expect(receipt.source.context).toHaveLength(1);
  expect(receipt.sale).toMatchObject({ evidenceDisposition: 'context_only', valuationEligible: false });
  expect(receipt.verified.sale.evidenceDisposition).toBe('context_only');
  if (denyCompleteAward) {
    expect(comparison(receipt.sale, 'complete').rankingContribution.awardedPoints).toBe(0);
    expect(receipt.sale.metadataScoreAwards.some((award: Row) => award.field === 'complete')).toBe(false);
  }
  noMoney(receipt.sale);
  return receipt;
}
async function heldWithExistingStructuredComplete(original: Row) {
  // Preferred structured Yes already earned10 before the Carded rule.
  // Preserve that existing award, but never infer a title award across a raw
  // contradiction; the new signed restriction must still prevent final money.
  const receipt = await held(original);
  const complete = comparison(receipt.sale, 'complete');
  expect(complete.rankingContribution).toMatchObject({ awardedPoints: 10, titleDerived: false });
  if (complete.candidateValue.startsWith('Conflicted')) expect(complete).toMatchObject({ status: 'different', rankingContribution: { structured: false } });
  expect(comparison(receipt.sale, 'complete').titleDerivedValue).toBe('Unknown');
  expect(receipt.sale.metadataScoreAwards.filter((award: Row) => award.field === 'complete')).toEqual([
    expect.objectContaining({ awardedPoints: 10, source: 'structured' }),
  ]);
  return receipt;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  for (const lookup of [boundaries.specialist, boundaries.card, boundaries.cardsight,
    boundaries.lelands, boundaries.pristine, boundaries.comic]) {
    lookup.mockImplementation(() => { throw new Error('Unconfigured provider acquisition forbidden'); });
  }
  boundaries.llm.mockImplementation(() => { throw new Error('All model operations forbidden'); });
  boundaries.fetch.mockImplementation(() => { throw new Error('All HTTP operations forbidden'); });
  vi.stubGlobal('fetch', boundaries.fetch);
});
afterEach(() => {
  try {
    expect(boundaries.llm).not.toHaveBeenCalled(); expect(boundaries.fetch).not.toHaveBeenCalled();
    for (const lookup of [boundaries.card, boundaries.cardsight, boundaries.lelands, boundaries.pristine, boundaries.comic]) {
      expect(lookup).not.toHaveBeenCalled();
    }
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});

describe('Actual Goldin vintage-toy carded completeness route → wire → verification → analysis', () => {
  it('Hake’s hidden-price context preserves the authoritative Vintage Toys metadata score and title-derived awards', async () => {
    const hakesTarget = {
      title: 'Teenage Mutant Ninja Turtles Shredder Series 1/10', category: 'vintage_toys', itemType: 'action_figure',
      grade: '85', certificationCompany: 'AFA', imageUrl: IMAGE,
      itemDetails: JSON.stringify({ toyName: 'Shredder', franchise: 'Teenage Mutant Ninja Turtles', year: '1988',
        isGraded: 'Yes', grade: '85', certificationCompany: 'AFA' }),
    };
    boundaries.specialist.mockResolvedValue({
      status: 'success', source: 'hakes', label: 'Hake’s Auctions', query: 'synthetic TMNT query',
      sales: [], context: [{
        sourceId: 'hakes', provider: 'Hake’s Auctions', title: 'TEENAGE MUTANT NINJA TURTLES (1988) - SHREDDER SERIES 1/10 BACK AFA 85 NM+',
        lotId: 'hakes-tmnt-shredder-1988', url: 'https://synthetic.invalid/hakes/tmnt-shredder-1988', imageUrl: null,
        price: null, currency: 'USD', date: null, saleStatus: 'completed', completed: true,
        identityMatched: true, valuationEligible: false,
        exclusionReason: 'Price hidden until Hake’s login; retained as context only',
      }],
      messages: ['Synthetic Hake’s hidden-price context record'], recordCap: 50,
    });

    const source = await caller().getSpecialistMarketplaceData({ ...hakesTarget, sourceId: 'hakes' }) as Row;
    expect(source.sales).toHaveLength(0);
    expect(source.context).toHaveLength(1);
    const candidate = source.context[0] as Row;
    expect(candidate).toMatchObject({ metadataMatchScore: 55, valuationEligible: false, price: null });
    expect(candidate.metadataScoreAwards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'franchise', awardedPoints: 15, source: 'title' }),
      expect.objectContaining({ field: 'year', awardedPoints: 5, source: 'title' }),
    ]));
    expect(candidate.metadataFieldComparisons.find((row: Row) => row.fieldKey === 'franchise')?.rankingContribution).toMatchObject({ potentialPoints: 15, awardedPoints: 15 });
    expect(candidate.metadataFieldComparisons.find((row: Row) => row.fieldKey === 'year')?.rankingContribution).toMatchObject({ potentialPoints: 5, awardedPoints: 5 });
    expect(candidate.exclusionReason).toMatch(/hidden|login|context/i);
  });

  it('Hake’s verified completed sale is admitted after a completed visual match below the normal score threshold', async () => {
    boundaries.llm.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, verdict: 'match', confidence: 'high',
      rationale: 'The Shredder figure, card backing, AFA holder, and numeric grade match the target image.',
      visualEvidence: {
        slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
        characterMatches: true, backingCardMatches: true, identityMatches: true,
      },
    }] }) } }] });
    const hakesTarget = {
      title: 'Teenage Mutant Ninja Turtles Shredder Series 1/10', category: 'vintage_toys', itemType: 'action_figure',
      grade: '85', certificationCompany: 'AFA', imageUrl: IMAGE, visualProvider: 'manus_forge' as const,
      itemDetails: JSON.stringify({ toyName: 'Shredder', franchise: 'Teenage Mutant Ninja Turtles', year: '1988',
        isGraded: 'Yes', grade: '85', certificationCompany: 'AFA' }),
    };
    const original = {
      sourceId: 'hakes', provider: 'Hake’s Auctions', title: 'TEENAGE MUTANT NINJA TURTLES (1988) - SHREDDER SERIES 1/10 BACK AFA 85 NM+',
      lotId: 'hakes-tmnt-shredder-1988', url: 'https://synthetic.invalid/hakes/tmnt-shredder-1988', imageUrl: 'https://example.test/toy-carded/hakes-shredder.jpg',
      price: 750, winningBid: 625, buyerPremiumIncluded: true, buyerPremiumPercentage: 20,
      currency: 'USD', date: '2026-11-20T00:00:00.000Z', saleStatus: 'completed', completed: true,
      priceBasis: 'closed',
      identityMatched: true, valuationEligible: false,
    };
    boundaries.specialist.mockResolvedValue({
      status: 'success', source: 'hakes', label: 'Hake’s Auctions', query: 'synthetic TMNT query',
      sales: [original], context: [], messages: ['Synthetic Hake’s structured-price record'], recordCap: 50,
    });

    const source = await caller().getSpecialistMarketplaceData({ ...hakesTarget, sourceId: 'hakes' }) as Row;
    expect(boundaries.llm).toHaveBeenCalled();
    expect(source.sales).toHaveLength(1);
    expect(source.context).toHaveLength(0);
    const candidate = source.sales[0] as Row;
    expect(candidate).toMatchObject({
      price: 750, winningBid: 625, buyerPremiumPercentage: 20, buyerPremiumIncluded: true,
      valuationEligible: true, evidenceDisposition: 'valuation_eligible', visualReviewStatus: 'match',
      visualExecution: { state: 'completed', identity: { result: 'match' } },
    });
    expect(candidate.visualExecution.attempts.some((attempt: Row) => attempt.outcome === 'usable_review')).toBe(true);
    expect(candidate.visualDifferences ?? []).toEqual([]);
    expect(source.visualFilter.reviews[0]).toMatchObject({ verdict: 'match', confidence: 'high' });
    boundaries.llm.mockClear();
  });

  it.each([true, false])('exact screenshot title earns real complete 10/title and rank 90, then CURRENT_SALES_PRIMARY (image=%s)', async (imagePresent) => {
    const original = goldinRow('exact-screenshot', { imageUrl: imagePresent ? IMAGE : null });
    const { source, sale, verified } = await route(original);
    expect(source.sales).toHaveLength(1); expect(source.context).toHaveLength(0);
    expect(sale.metadataMatchScore).toBe(90); expect(sale.metadataMatchRank).toBe(1);
    expect(sale.metadataScoreAwards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'complete', awardedPoints: 10, source: 'title' }),
    ]));
    expect(comparison(sale, 'complete')).toMatchObject({
      targetValue: 'Yes', rankingContribution: { potentialPoints: 10, awardedPoints: 10, structured: false, titleDerived: true },
    });
    expect(comparison(sale, 'complete').titleDerivedValue).toMatch(/Yes.*title/i);
    const accessories = comparison(sale, 'accessoriesIncluded');
    expect(accessories).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown',
      rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
    expect(sale.metadataScoreAwards.some((award: Row) => award.field === 'accessoriesIncluded')).toBe(false);
    expect(sale.metadataFieldComparisons.reduce((sum: number, entry: Row) => sum + Number(entry.rankingContribution?.awardedPoints ?? 0), 0)).toBe(90);
    expect(sale.metadataUnknownFields).not.toContain('complete');
    const mapped = mapNamedSourceEconomics('goldin', sale, { partition: 'sales' });
    expect(mapped.price).toBe(120); expect(mapped.buyerPremium).toBe('included');
    expect(mapped.sourceEconomics.finalContextOnly).toBe(false);
    expect(verified.sale).toMatchObject({ buyerPremium: 'included', evidenceDisposition: 'valuation_eligible', price: 120 });
    const decision = normalize(sale);
    expect(decision.valuationEligible).toBe(true);
    const match = scoreComparable(TARGET, decision.sale);
    expect(match.accepted).toBe(true);
    expect(match.identityAdmission?.serverFinalApprovalVerified).toBe(false);
    expect(match.identityAdmission?.categoryIdentity.confirmedFields).toContain('Completeness');
    expect(match.identityAdmission?.categoryIdentity.unconfirmedFields).not.toContain('Completeness');
    expect(match.identityAdmission?.blockerCodes).not.toContain('CATEGORY_REVIEW_REQUIRED');
    const profile = buildMarketProfile(TARGET, [decision.sale], null, NOW);
    expect(profile).toMatchObject({ authoritativeSaleCount: 1, valuationEligibleSaleCount: 1,
      primaryValue: 120, valuationBasis: 'market_sales' });
    expect(profile.comparables[0].valuationUse?.use).toMatchObject({ code: 'CURRENT_SALES_PRIMARY', primaryMarketSales: true });
    expect(profile.finalUseReport?.priceGroups.filter(group => group.priceRole === 'primary_market_sales')).toEqual([
      expect.objectContaining({ count: 1, prices: [120], currency: 'USD', buyerPremium: 'included',
        semantics: 'as_reported_no_fx_or_fee_recomputation' }),
    ]);
  });

  it.each(['opened', 'resealed', 'incomplete', 'missing parts'])('Carded title explicitly %s cannot receive default completeness or money', async (negative) => {
    await held(goldinRow(`title-${negative.replace(/ /g, '-')}`, { title: `${TITLE} - ${negative}` }), true);
  });
  it.each(['No Longer Carded', 'Carded - Not Sealed', 'Carded - Open Blister', 'Carded - Empty Backing Card'])('independently reproduced title contradiction %s is held before signing', async phrase => {
    await held(goldinRow('independent-title-negative', { title: TITLE.replace('Carded', phrase) }), true);
  });
  it.each([{ sealedStatus: 'No' }, { sealStatus: false }])('independently reproduced explicit seal negative %j is held before signing', async contrary => {
    await held(goldinRow('independent-seal-negative', { itemDetails: contrary }), true);
  });

  it.each([
    ['complete No', { complete: 'No' }], ['complete false', { complete: false }],
    ['isComplete No', { isComplete: 'No' }], ['completeness Incomplete', { completeness: 'Incomplete' }],
  ] as const)('actual structured %s vetoes a Carded title before canonical sealing', async (_label, details) => {
    await held(goldinRow('structured-negative', { itemDetails: details }), true);
  });

  it.each([
    ['complete Yes / isComplete No', { complete: 'Yes', isComplete: 'No' }],
    ['complete Yes / completeness Incomplete', { complete: 'Yes', completeness: 'Incomplete' }],
  ] as const)('contradictory aliases retain lower-priority negative %s', async (_label, details) => {
    await heldWithExistingStructuredComplete(goldinRow('alias-negative', { itemDetails: details }));
  });

  it.each([
    ['normalizedStructuredMetadata / itemDetails', { normalizedStructuredMetadata: { complete: 'Yes' }, itemDetails: { complete: 'No' } }],
    ['fullItemDetails / itemDetails JSON', { fullItemDetails: { complete: 'Yes' }, itemDetails: JSON.stringify({ complete: false }) }],
    ['itemDetails / nested itemSpecifics', { itemDetails: { complete: 'Yes', itemSpecifics: [{ name: 'isComplete', value: 'No' }] } }],
    ['itemDetails / raw structuredMetadata', { itemDetails: { complete: 'Yes' }, raw: { sentinel: 'actual-raw-complete-No', structuredMetadata: { complete: 'No' } } }],
  ] as const)('known provider wrappers preserve contrary raw facts despite preferred Yes: %s', async (_label, patch) => {
    await heldWithExistingStructuredComplete(goldinRow('wrapper-negative', patch));
  });

  it('explicit structured Loose packaging vetoes the title Carded default without rewriting packaging', async () => {
    await held(goldinRow('loose-packaging', { itemDetails: { packagingType: 'Loose' } }), true);
  });

  it('explicit accessories No is restrictive; Carded never invents accessory inclusion', async () => {
    const { sale } = await held(goldinRow('no-accessories', { itemDetails: { accessoriesIncluded: 'No' } }));
    expect(comparison(sale, 'accessoriesIncluded').rankingContribution.awardedPoints).toBe(0);
    expect(sale.itemDetails.accessoriesIncluded).toBe('No');
  });

  // Raw/graded and numeric-grade conflicts are deterministic hard exclusions,
  // including when Goldin is otherwise metadata-only and bypasses visual review.
  it.each([
    ['explicit ungraded', { title: TITLE.replace('AFA NM 80', 'Raw Ungraded'), grade: null,
      certificationCompany: null, itemDetails: { isGraded: 'No' }, identityMatched: false,
      valuationEligible: false, exclusionReason: 'Actual adapter raw/graded state conflict.' }],
    ['grade mismatch', { title: TITLE.replace('AFA NM 80', 'AFA NM 85'), grade: '85',
      identityMatched: false, valuationEligible: false, exclusionReason: 'Actual adapter numeric grade conflict: 85 vs 80.' }],
  ] as const)('Carded completeness does not erase %s restrictions', async (_label, patch) => {
    if (_label === 'grade mismatch') {
      const { sale } = await held(goldinRow('grading-control', patch));
      expect(scoreComparable(TARGET, normalize(sale).sale).accepted).toBe(false);
      return;
    }
    const { sale } = await route(goldinRow('grading-control', patch));
    expect(sale).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', valuationEligible: false,
      visualExecution: { state: 'not_dispatched', hardExclusion: true, reasonCode: 'universal_pre_visual_hold' } });
    expect(sale.visualReviewRationale).toMatch(/Grading state differs/i);
    expect(scoreComparable(TARGET, normalize(sale).sale).accepted).toBe(false);
  });

  it('Goldin CAS 80+ title is a hard exclusion against an explicitly raw target', async () => {
    const rawTarget = {
      ...TARGET,
      title: 'Darth Vader',
      grade: null,
      certificationCompany: null,
      itemDetails: JSON.stringify({ toyName: 'Darth Vader', brand: 'Kenner', franchise: 'Star Wars',
        year: '1977', packagingType: 'Carded', complete: 'Yes', isGraded: 'No' }),
    } satisfies ComparableTarget & { imageUrl: string };
    const { source, sale } = await route(goldinRow('cas-80-plus', {
      title: '1977 Kenner Star Wars Darth Vader 12 Back-C Carded Action Figure CAS 80+',
      grade: null,
      certificationCompany: null,
      itemDetails: { isGraded: 'Unknown' },
    }), rawTarget);
    expect(source.sales).toHaveLength(0);
    expect(source.context).toHaveLength(1);
    expect(sale).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', valuationEligible: false,
      visualExecution: { state: 'not_dispatched', selectedForReview: false, hardExclusion: true,
        reasonCode: 'universal_pre_visual_hold' } });
    expect(sale.visualReviewRationale).toBe('Grading state differs: target is explicitly raw, but the candidate explicitly declares graded.');
    expect(sale.evidenceReasons).toEqual(expect.arrayContaining([
      'Hard exclusion: Grading state differs: target is explicitly raw, but the candidate explicitly declares graded.',
    ]));
  });

  it('Carded does not repair the actual adapter wrong-year exclusion', async () => {
    await held(goldinRow('year-control', { title: TITLE.replace('1985', '1984'), itemDetails: { year: '1984' },
      identityMatched: false, valuationEligible: false, exclusionReason: 'Year conflicts with selected item (1984 vs 1985).' }));
  });

  it('Carded does not repair wrong-brand title identity despite a broad provider retrieval match', async () => {
    const { sale } = await route(goldinRow('brand-control', { title: TITLE.replace('Hasbro', 'Kenner'), itemDetails: { brand: 'Kenner' } }));
    const { decision } = noMoney(sale, false);
    const match = scoreComparable(TARGET, decision.sale);
    expect(match.accepted).toBe(false);
    expect(match.identityAdmission?.categoryIdentity.conflicts.join(' ')).toMatch(/Brand differs/i);
  });

  it.each([
    ['not completed', { completed: false, saleStatus: 'active' }],
    ['premium excluded', { buyerPremiumIncluded: false }],
    ['hammer contradiction', { priceBasis: 'hammer', buyerPremiumIncluded: true }],
    ['non-USD', { currency: 'CAD' }], ['missing currency', { currency: null }],
    ['non-positive amount', { price: 0 }],
  ] as const)('retains source-economics safety: %s never creates final money', async (_label, patch) => {
    await held(goldinRow('economics-control', patch));
  });

  it('serialized context_only → eligible tampering cannot change the signed disposition or forge a token', async () => {
    const { sale } = await route(goldinRow('tamper-control', { itemDetails: { complete: 'No' } }));
    expect(sale.evidenceDisposition).toBe('context_only');
    const promoted = wire({ ...sale, evidenceDisposition: 'valuation_eligible' as const, valuationEligible: true,
      itemDetails: { complete: 'Yes' }, normalizedStructuredMetadata: { complete: 'Yes' } });
    const envelopeVerification = verifyCanonicalObservation(promoted, { now: NOW, signingKey: SIGNING_KEY });
    // Unsigned envelope promotion is ignored; the original signed veto survives.
    expect(envelopeVerification.verified).toBe(true);
    expect(envelopeVerification.sale.evidenceDisposition).toBe('context_only');
    noMoney(promoted);
    const [encoded, signature] = sale.provenanceToken.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    expect(payload.facts.evidenceDisposition).toBe('context_only');
    payload.facts.evidenceDisposition = 'valuation_eligible';
    const forged = wire({ ...promoted, provenanceToken: `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}` });
    const rejected = verifyCanonicalObservation(forged, { now: NOW, signingKey: SIGNING_KEY });
    expect(rejected.verified).toBe(false);
    expect(rejected.reasons.join(' ')).toMatch(/signature.*invalid/i);
    noMoney(forged);
  });

  it('normalization does not restore browser-carried unsigned toy facts to obtain completeness', async () => {
    const { sale } = await route(goldinRow('unsigned-metadata-control'));
    const inbound = wire({ ...sale, itemDetails: { complete: 'No', accessoriesIncluded: 'Yes' },
      normalizedStructuredMetadata: { complete: 'No', accessoriesIncluded: 'Yes' } });
    const decision = normalize(inbound);
    expect((decision.sale as Row).itemDetails).toBeUndefined();
    expect(decision.sale.normalizedStructuredMetadata).toBeUndefined();
    // The canonical TITLE, not injected facts or copied award claims, establishes completeness.
    expect(scoreComparable(TARGET, decision.sale).identityAdmission?.categoryIdentity.confirmedFields).toContain('Completeness');
    expect(scoreComparable(TARGET, decision.sale).accepted).toBe(true);
  });
});
