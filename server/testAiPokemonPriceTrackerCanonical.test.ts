import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const forbidden = vi.hoisted(() => ({
  db: vi.fn(() => { throw new Error('Database access is forbidden in canonical Pokémon tests'); }),
  model: vi.fn(() => { throw new Error('Model calls are forbidden in canonical Pokémon tests'); }),
  network: vi.fn(() => { throw new Error('Network access is forbidden in canonical Pokémon tests'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pokemon-canonical-synthetic-test-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: forbidden.model }));
vi.mock('./db', () => ({ requireDb: forbidden.db, getDb: forbidden.db }));

import { createServerFinalIdentityApproval, getVerifiedIdentityApproval, sealCanonicalObservation,
  transferVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualSourceReview } from './testAiVisualSourceFilter';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { mapNamedSourceEconomics } from './testAiSourceEconomics';
import { evaluateAdapterEconomicPolicy, transactionIdentity } from './testAiEconomicIntegrity';
import { buildMarketProfile, deduplicateMarketSales, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { hasVerifiedHistoricSaleEconomics } from './testAiHistoricMarketContext';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const KEY = 'pokemon-canonical-explicit-synthetic-test-key';
const IMAGE = 'https://synthetic.invalid/pokemon/charizard-v-154-psa10.jpg';
const TARGET: ComparableTarget = {
  title: '2022 Pokemon Brilliant Stars Charizard V #154/172 PSA 10', category: 'pokemon', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ cardName: 'Charizard V', cardNumber: '154/172', setName: 'Brilliant Stars',
    year: '2022', language: 'English', isGraded: 'Yes', grade: '10', gradingCompany: 'PSA' }),
};
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const RATIONALE = 'The deciding images confirm the same Charizard V card, printing, PSA holder and physical grade.';
function review(patch: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return { candidateIndex: 0, verdict: 'match', finalDecision: 'match', confidence: 'high', rationale: RATIONALE,
    visualEvidence: { ...EVIDENCE }, visualDifferences: [],
    visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialRationale: RATIONALE,
      initialEvidence: { ...EVIDENCE }, finalEvidence: { ...EVIDENCE }, retryStatus: 'not_needed', finalPass: 'initial' }, ...patch };
}
function sale(patch: Record<string, unknown> = {}): MarketSale & Record<string, any> {
  return {
    title: TARGET.title, price: 125, currency: 'USD', date: '2026-12-20T12:00:00.000Z',
    sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker', sourceEndpoint: 'soldListings',
    originMarketplace: 'ebay', marketplace: 'ebay', saleId: '176154000001', url: 'https://www.ebay.com/itm/176154000001',
    confirmed: true, completed: true, saleStatus: 'completed', priceBasis: 'sold', buyerPremium: 'included',
    bestOfferAccepted: false, shipping: 'unknown', tax: 'unknown', providerGradeKey: 'psa10',
    visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
    visualReviewRationale: RATIONALE, evidenceDisposition: 'valuation_eligible', evidenceReasons: [],
    visualEvidence: { ...EVIDENCE }, visualAudit: review().visualAudit,
    visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
      hardExclusion: false, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] }, ...patch,
  };
}
function mint(row: MarketSale, target = TARGET, deciding = review()) {
  return createServerFinalIdentityApproval({ sale: row, target, reviewedTarget: target, review: deciding,
    targetImageReference: IMAGE, expectedImageReference: IMAGE, targetMetadata: buildVisualTargetMetadata(target),
    acquiredAt: NOW, visualAcceptanceIsFinal: true });
}
function chain(row = sale(), target = TARGET, withApproval = true) {
  const handle = withApproval ? mint(row, target) : null;
  const sealed = { ...row, ...sealCanonicalObservation('pokemon_price_tracker', row, { acquiredAt: NOW, signingKey: KEY, identityApproval: handle }) };
  const wire = JSON.parse(JSON.stringify(sealed));
  const verified = verifyCanonicalObservation(wire, { now: NOW, signingKey: KEY });
  const normalized = normalizeAnalysisMarketSale(wire, NOW, { target, category: target.category, signingKey: KEY });
  return { handle, sealed, wire, verified, normalized };
}

beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', forbidden.network); });
afterEach(() => {
  expect(forbidden.db).not.toHaveBeenCalled(); expect(forbidden.model).not.toHaveBeenCalled(); expect(forbidden.network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('Pokémon Price Tracker source-specific canonical final visual admission', () => {
  it.each(['ebay', 'fanatics'])('retains the actual %s venue and reported amount through real approval, sealing, verification and normalization', origin => {
    const raw = sale(origin === 'fanatics' ? { originMarketplace: origin, marketplace: origin, saleId: 'fanatics:abcdef-123',
      url: 'https://www.fanaticscollect.com/auction/abcdef-123', priceBasis: 'realized', shipping: 'excluded', shippingCost: 7.5 } : {});
    const mapped = mapNamedSourceEconomics('pokemon_price_tracker', raw);
    expect(mapped.price).toBe(125); expect(mapped.shipping).toBe(raw.shipping); expect(mapped.shippingCost).toBe(raw.shippingCost);
    const result = chain(mapped);
    expect(result.handle).not.toBeNull(); expect(result.verified.verified).toBe(true);
    expect(result.sealed.identityApproval).toMatchObject({ adapterId: 'pokemon_price_tracker', originMarketplace: origin });
    expect(result.verified.sale).toMatchObject({ sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker',
      sourceEndpoint: 'soldListings', originMarketplace: origin, price: 125, buyerPremium: 'included', shipping: raw.shipping });
    expect(result.normalized.valuationEligible).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized.sale, TARGET, IMAGE)).not.toBeNull();
    const profile = buildMarketProfile(TARGET, [result.normalized.sale], null, NOW);
    expect(profile.primaryValue).toBe(125); expect(profile.authoritativeSaleCount).toBe(1);
  });

  it('retains optional endpoint and listing type and reconstructs signed facts rather than browser overlays', () => {
    const result = chain(sale({ listingType: 'auction' }));
    const changed = { ...result.wire, price: 9999, sourceId: 'the_card_api', sourceAdapter: 'the_card_api',
      sourceEndpoint: 'marketplace', listingType: 'fixed', originMarketplace: 'goldin' };
    const normalized = normalizeAnalysisMarketSale(changed, NOW, { target: TARGET, signingKey: KEY });
    expect(normalized.valuationEligible).toBe(true);
    expect(normalized.sale).toMatchObject({ price: 125, sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker',
      sourceEndpoint: 'soldListings', listingType: 'auction', originMarketplace: 'ebay' });
    expect(getVerifiedIdentityApproval(normalized.sale, TARGET, IMAGE)).not.toBeNull();
    expect(transferVerifiedIdentityApproval(result.verified.sale, { ...result.verified.sale, sourceEndpoint: 'marketplace' })).toBe(false);
    expect(getVerifiedIdentityApproval(normalized.sale, { ...TARGET, grade: '9' }, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(normalized.sale, TARGET, `${IMAGE}?changed`)).toBeNull();
  });

  it.each([{}, { visualRequirement: 'not_required' }, { visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined }])
  ('never admits a generic source signature or public approval flags without private final approval %#', patch => {
    const result = chain(sale(patch), TARGET, false);
    expect(result.verified.verified).toBe(true); expect(result.normalized.valuationEligible).toBe(false);
    expect(result.normalized.sale.visualRequirement).toBe('required');
    expect(result.normalized.sale.analysisIntake?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
  });

  it.each([
    { sourceEndpoint: undefined }, { sourceEndpoint: 'pricing' }, { sourceEndpoint: 'marketplace' }, { sourceEndpoint: 'salesByGrade' },
    { sourceAdapter: 'the_card_api' }, { sourceAdapter: undefined }, { originMarketplace: 'unknown_marketplace' }, { originMarketplace: 'goldin' },
    { saleId: null }, { saleId: 'server-row:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { saleId: 'display:one' },
    { saleId: true }, { saleId: ['176154000001'] }, { saleId: { id: '176154000001' } },
    { price: '125' }, { price: true }, { price: [] }, { price: [125] }, { price: { value: 125 } }, { price: NaN }, { price: Infinity }, { price: 0 }, { price: -1 },
    { date: null }, { date: 'bad-date' }, { date: '2026-02-30T00:00:00.000Z' }, { date: '12/20/2026' },
    { date: '2026-12-23T00:00:00.000Z' }, { currency: null }, { currency: 'EUR' },
    { confirmed: false }, { confirmed: undefined }, { completed: false }, { completed: undefined },
    { saleStatus: 'active' }, { priceBasis: 'unknown' }, { buyerPremium: 'excluded' }, { buyerPremium: 'unknown' },
    { evidenceDisposition: 'context_only' }, { evidenceDisposition: 'warning_review' }, { evidenceDisposition: 'rejected_objective_conflict' },
    { evidenceDisposition: 'omitted_by_cap' }, { evidenceDisposition: 'not_visually_reviewed_window' }, { evidenceReasons: ['independent source restriction'] },
    { valuationEligible: false }, { exclusionReason: 'existing independent hold' }, { bestOfferAccepted: true },
    { visualReviewFinalDecision: 'no_match' }, { visualReviewFinalDecision: 'inconclusive' }, { visualExecution: undefined },
    { visualExecution: { state: 'completed', hardExclusion: true } }, { lotQuantity: 2 }, { saleForm: 'bundle' },
    { originMarketplace: 'fanatics', marketplace: 'fanatics', saleId: 'abcdef-123', priceBasis: 'realized' },
  ])('fails closed on invalid source facts or upstream holds %#', patch => {
    const result = chain(sale(patch));
    expect(result.handle).toBeNull(); expect(result.normalized.valuationEligible).toBe(false);
    expect(hasVerifiedHistoricSaleEconomics(result.normalized.sale)).toBe(false);
  });

  it.each([
    { category: 'sports_cards' }, { category: 'coins' }, { itemType: 'unopened_product' }, { itemType: 'set' },
    { itemType: 'individual_card' }, { itemType: undefined }, { category: 'autographs', itemType: 'signed_item' },
  ])('does not issue this provider approval outside Pokémon single_card %#', patch => {
    expect(mint(sale(), { ...TARGET, ...patch })).toBeNull();
  });

  it.each(['no_match', 'inconclusive'] as const)('does not issue approval for an actual %s deciding response', finalDecision => {
    expect(mint(sale(), TARGET, review({ finalDecision, verdict: finalDecision === 'no_match' ? 'mismatch' : 'unreadable' }))).toBeNull();
  });

  it.each([-1, 0, 1, 86_399_999])('uses exact 365-day elapsed milliseconds at offset %s', offset => {
    const date = new Date(NOW.getTime() - 365 * 86_400_000 - offset).toISOString();
    const result = chain(sale({ date }));
    expect(result.handle).not.toBeNull(); expect(result.normalized.valuationEligible).toBe(offset <= 0);
    expect(result.normalized.sale.recency).toBe(offset <= 0 ? 'recent' : 'historical');
    if (offset > 0) {
      expect(hasVerifiedHistoricSaleEconomics(result.normalized.sale)).toBe(true);
      expect(getVerifiedIdentityApproval(result.normalized.sale, TARGET, IMAGE)).not.toBeNull();
      const profile = buildMarketProfile(TARGET, [result.normalized.sale], null, NOW);
      expect(profile.primaryValue).toBeNull();
      expect(profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    }
  });

  it('keeps eBay accepted offers contextual without changing the reported price or adding shipping', () => {
    const row = sale({ bestOfferAccepted: true, shipping: 'excluded', shippingCost: 8,
      evidenceDisposition: 'context_only', evidenceReasons: ['Best Offer actual final amount is unknown.'] });
    const mapped = mapNamedSourceEconomics('pokemon_price_tracker', row);
    expect(mapped).toMatchObject({ price: 125, shippingCost: 8, priceBasis: 'unknown', evidenceDisposition: 'context_only' });
    expect(mapped.evidenceReasons?.join(' ')).toContain('Best Offer');
    expect(chain(mapped).normalized.valuationEligible).toBe(false);
  });

  it('does not let pricing summaries, missing venue, or unresolved economics through the allowlist', () => {
    for (const patch of [{ sourceEndpoint: 'salesByGrade' }, { sourceEndpoint: undefined }, { originMarketplace: 'goldin' },
      { priceBasis: 'unknown' }, { buyerPremium: 'unknown' }, { saleStatus: 'active' }]) {
      expect(evaluateAdapterEconomicPolicy(sale(patch)).eligible).toBe(false);
    }
  });

  it('preserves unrelated Card API economic policy rather than aliasing this provider', () => {
    expect(evaluateAdapterEconomicPolicy(sale({ sourceId: 'the_card_api', sourceAdapter: 'the_card_api', originMarketplace: 'goldin',
      priceBasis: 'realized', buyerPremium: 'included', sourceEndpoint: undefined })).eligible).toBe(true);
    expect(evaluateAdapterEconomicPolicy(sale({ sourceId: 'the_card_api', sourceAdapter: 'the_card_api', originMarketplace: 'fanatics',
      priceBasis: 'realized', buyerPremium: 'included' })).eligible).toBe(false);
  });

  it('deduplicates matching real eBay listing URLs across adapters without changing provider IDs', () => {
    const one = sale(), two = sale({ sourceId: 'sold_comps', sourceAdapter: 'sold_comps', url: 'https://ebay.com/itm/176154000001?utm_source=duplicate' });
    expect(transactionIdentity(one).urlKey).toBe(transactionIdentity(two).urlKey);
    const result = deduplicateMarketSales([one, two]);
    expect(result.unique).toHaveLength(1); expect(result.duplicates).toHaveLength(1);
  });
});
