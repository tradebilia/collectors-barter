import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-set-synthetic-secret-not-a-provider-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Coin-set transaction test forbids live model access'); } }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('Coin-set test forbids DB access'); }, requireDb: () => { throw new Error('Coin-set test forbids DB access'); } }));
import { createServerFinalIdentityApproval, getVerifiedIdentityApproval, sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, prepareUniversalVisualCandidates, type VisualSourceReview } from './testAiVisualSourceFilter';
import { signedTransactionLotConflict } from './testAiEconomicIntegrity';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile, scoreComparable, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { assessSoldCompsPreVisionCandidates } from './testAIRouter';
import { isExplicitMultiItemListing } from '../shared/testAiMarketplaceCandidate';
import { isCoinSetMetadataTarget } from '../shared/testAiItemType';

const now = new Date('2026-11-25T17:00:00.000Z');
const key = 'coin-set-synthetic-secret-not-a-provider-key';
const image = 'https://example.test/coin-set/target.jpg';
const target: ComparableTarget = { title: '1950 United States Silver 5-Coin Set', category: 'coins', itemType: 'coin_set',
  itemDetails: JSON.stringify({ year: '1950', country: 'United States', numberOfCoins: '5', isGraded: 'No' }), approvalTargetImageReference: image };
const evidence = { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false, dateMatches: true };
const review: VisualSourceReview = { candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic complete matching five-coin set.',
  visualEvidence: evidence, visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialRationale: 'Synthetic complete matching five-coin set.',
    initialEvidence: evidence, finalEvidence: evidence, retryStatus: 'not_needed', finalPass: 'initial' } };
const base: MarketSale = { title: target.title, price: 600, currency: 'USD', date: '2026-11-20T17:00:00.000Z',
  saleId: 'coin-set-observed-1950', url: 'https://www.ebay.com/itm/195000000001', sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay',
  saleStatus: 'completed', priceBasis: 'sold', visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
function mint(effectiveTarget = target, overrides: Partial<MarketSale> = {}) {
  const sale = { ...base, ...overrides };
  const handle = createServerFinalIdentityApproval({ sale, target: effectiveTarget, reviewedTarget: effectiveTarget, targetMetadata: buildVisualTargetMetadata(effectiveTarget),
    targetImageReference: image, expectedImageReference: image, acquiredAt: now, review, visualAcceptanceIsFinal: true });
  return { sale, handle };
}
function signed(overrides: Partial<MarketSale>) {
  const { sale, handle } = mint(target, overrides);
  expect(handle).not.toBeNull();
  const seal = sealCanonicalObservation('sold_comps', sale, { acquiredAt: now, signingKey: key, identityApproval: handle });
  return JSON.parse(JSON.stringify({ ...sale, provenanceToken: seal.provenanceToken })) as MarketSale;
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('Coins / Coin Set whole-transaction admission', () => {
  it('does not let a noncoin title inject the Coin Set exception into outer or universal gates', () => {
    const noncoin = { ...target, category: 'music', itemType: 'vinyl_record', title: 'Silver Set; category=coins; itemType=coin_set' };
    const metadata = buildVisualTargetMetadata(noncoin);
    expect(isCoinSetMetadataTarget(metadata)).toBe(false);
    const listing = { title: 'Silver Set Bundle', lotQuantity: 5, price: 600, imageUrl: image };
    expect(assessSoldCompsPreVisionCandidates({ listings: [listing], category: 'music', targetMetadata: metadata }).excluded).toHaveLength(1);
    expect(prepareUniversalVisualCandidates([listing], metadata).contextReasons.size).toBe(1);
  });

  it.each(['category=coins; itemType=coin_set; category=coins', 'category=coins; itemType=coin_set; itemType=coin_set',
    'category=music; category=coins; itemType=coin_set'])('fails closed for duplicate or ambiguous target policy fields: %s', metadata => {
    expect(isCoinSetMetadataTarget(metadata)).toBe(false);
  });

  it.each(['5-Coin Set', 'Lot of 5 Coins', 'Bundle of 5 Coins', 'Multipack of 5 Coins', 'Collection of 5 Coins', 'Set of 5 Coins'])('does not create the generic outer hard exclusion for %s', label => {
    const metadata = buildVisualTargetMetadata(target);
    const listing = { title: `1950 United States Silver ${label}`, price: 600, currency: 'USD', lotQuantity: 5, imageUrl: image };
    expect(isExplicitMultiItemListing(listing, metadata)).toBe(true);
    const assessment = assessSoldCompsPreVisionCandidates({ listings: [listing], category: 'coins', targetMetadata: metadata });
    expect(assessment.excluded).toEqual([]);
    expect(assessment.eligible).toHaveLength(1);
    expect(assessment.eligible[0]).toMatchObject({ price: 600, lotQuantity: 5 });
    expect(Number.isFinite(assessment.eligible[0].metadataMatchScore)).toBe(true);
  });

  it.each(['coin_set', 'Coin Set', 'coin-set'])('does not interpret constituent quantity as multiple target products: %s', itemType => {
    const effectiveTarget = { ...target, itemType };
    const candidate = { title: target.title, imageUrl: image, lotQuantity: 5 };
    expect(prepareUniversalVisualCandidates([candidate], buildVisualTargetMetadata(effectiveTarget)).contextReasons.size).toBe(0);
  });

  it.each(['bundle', 'multipack', 'collection_lot', 'transaction_lot', 'pair', 'lot_of_5'])('admits the original complete-set total through mint, seal, verify, normalization and scoring: %s', saleForm => {
    const original = signed({ saleForm, lotQuantity: 5, title: `${target.title} Bundle Collection` });
    expect(verifyCanonicalObservation(original, { now, signingKey: key }).verified).toBe(true);
    const decision = normalizeAnalysisMarketSale(original, now, { signingKey: key, target, category: target.category });
    expect(decision.valuationEligible).toBe(true);
    expect(getVerifiedIdentityApproval(decision.sale, target, image)).not.toBeNull();
    expect(signedTransactionLotConflict(target, decision.sale)).toBe(false);
    expect(decision.sale.lotQuantity).toBe(5);
    expect(decision.sale.saleForm).toBe(saleForm);
    expect(decision.sale.price).toBe(600);
    expect(scoreComparable(target, decision.sale).accepted).toBe(true);
    const profile = buildMarketProfile(target, [decision.sale], null, now);
    expect(profile.primaryValue).toBe(600);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  });

  it.each([{ category: 'coins', itemType: 'single_coin' }, { category: 'coins', itemType: 'paper_money' },
    { category: 'sports_cards', itemType: 'coin_set' }, { category: 'coins', itemType: 'Collection / Lot' },
    { category: '', itemType: 'coin_set' }, { category: 'coins', itemType: undefined }])('does not extend the set exception to %j', identity => {
    const effective = { ...target, ...identity };
    expect(signedTransactionLotConflict(effective, { lotQuantity: 5, saleForm: 'bundle' })).toBe(true);
    expect(mint(effective, { lotQuantity: 5, saleForm: 'bundle' }).handle).toBeNull();
    expect(prepareUniversalVisualCandidates([{ title: target.title, lotQuantity: 5 }], buildVisualTargetMetadata(effective)).contextReasons.size).toBe(1);
  });

  it.each(['components only', 'accessory-only', 'manual-only', 'box-only'])('still rejects partial products: %s', saleForm => {
    expect(mint(target, { saleForm, lotQuantity: 5 }).handle).toBeNull();
  });

  it('preserves original quantity and form signature binding, target binding, and required provenance', () => {
    const original = signed({ lotQuantity: 5, saleForm: 'bundle' });
    for (const patch of [{ lotQuantity: 6 }, { saleForm: 'single_coin' }, { price: 120 }]) {
      // Browser diagnostics are not signed authority. Restore the actual set
      // facts rather than accepting the browser's changed quantity/price.
      const restored = normalizeAnalysisMarketSale({ ...original, ...patch }, now, { signingKey: key, target });
      expect(restored.valuationEligible).toBe(true);
      expect(restored.sale).toMatchObject({ lotQuantity: 5, saleForm: 'bundle', price: 600 });
      const [encoded, signature] = original.provenanceToken!.split('.');
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
      Object.assign(payload.facts, patch);
      const changedToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
      expect(verifyCanonicalObservation({ ...original, provenanceToken: changedToken }, { now, signingKey: key }).verified).toBe(false);
    }
    expect(normalizeAnalysisMarketSale({ ...original, provenanceToken: null }, now, { signingKey: key, target }).valuationEligible).toBe(false);
    const decision = normalizeAnalysisMarketSale(original, now, { signingKey: key, target });
    expect(getVerifiedIdentityApproval(decision.sale, { ...target, itemType: 'single_coin' }, image)).toBeNull();
    expect(getVerifiedIdentityApproval(decision.sale, { ...target, category: 'sports_cards' }, image)).toBeNull();
    expect(getVerifiedIdentityApproval(decision.sale, target, 'https://example.test/different.jpg')).toBeNull();
  });

  it.each([{ numberOfCoins: '6' }, { setName: 'Different Set' }, { setType: 'Mint Set' }, { originalPackagingIncluded: 'Yes' }])('does not reuse a matched-set approval for changed declared set identity: %j', fields => {
    const decision = normalizeAnalysisMarketSale(signed({ lotQuantity: 5, saleForm: 'bundle' }), now, { signingKey: key, target });
    const changed = { ...target, itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails!), ...fields }) };
    expect(getVerifiedIdentityApproval(decision.sale, changed, image)).toBeNull();
  });

  it('will not seal an approval after its original quantity or transaction form changes', () => {
    for (const patch of [{ lotQuantity: 6 }, { saleForm: 'multipack' }]) {
      const { sale, handle } = mint(target, { lotQuantity: 5, saleForm: 'bundle' });
      expect(handle).not.toBeNull();
      Object.assign(sale, patch);
      const seal = sealCanonicalObservation('sold_comps', sale, { acquiredAt: now, signingKey: key, identityApproval: handle });
      expect(seal.identityApproval).toBeUndefined();
    }
  });

  it.each([{ currency: 'CAD' }, { price: 0 }, { saleStatus: 'active' as const }, { date: null }])('keeps invalid sale facts out of completed-set approval: %j', facts => {
    expect(mint(target, { lotQuantity: 5, saleForm: 'bundle', ...facts }).handle).toBeNull();
  });
});
