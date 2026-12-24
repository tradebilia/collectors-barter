import { describe, expect, it, vi } from 'vitest';

vi.mock('./_core/env', () => ({ ENV: { jwtSecret: '' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Context approval tests forbid model calls'); }) }));
vi.mock('./db', () => ({ getDb: vi.fn(() => { throw new Error('Context approval tests forbid database access'); }),
  requireDb: vi.fn(() => { throw new Error('Context approval tests forbid database access'); }) }));

import {
  createServerFinalIdentityApproval, getVerifiedCurrentMarketContextApproval, getVerifiedIdentityApproval,
  sealCanonicalObservation, transferVerifiedCurrentMarketContextApproval, transferVerifiedIdentityApproval,
  verifyCanonicalObservation, type ServerFinalIdentityApprovalOptions,
} from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualSourceReview } from './testAiVisualSourceFilter';
import type { MarketSale } from './testAiComparableEngine';
import type { VisualExecution } from '../shared/testAiVisualExecution';

const signingKey = 'offline-context-approval-test-key';
const acquiredAt = new Date('2026-12-24T12:00:00.000Z');
const imageReference = 'https://example.test/context-target.jpg';
const target = { title: '2019 Pokemon Team Up Magikarp & Wailord-GX #161 PSA 10', category: 'pokemon',
  itemType: 'single_card', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ year: '2019', set: 'Team Up', cardNumber: '161/181',
    character: 'Magikarp & Wailord', cardType: 'GX', language: 'English', finish: 'Full Art' }) };
const evidence = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true };
function receipt(): VisualExecution {
  return { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
    identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] };
}
function review(): VisualSourceReview {
  return { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
    rationale: 'Actual deciding image confirms the same card and PSA 10 grade.', visualEvidence: { ...evidence },
    visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high',
      initialRationale: 'Actual deciding image confirms the same card and PSA 10 grade.',
      initialEvidence: { ...evidence }, finalEvidence: { ...evidence }, retryStatus: 'not_needed', finalPass: 'initial' } };
}
function activeSale(patch: Record<string, unknown> = {}): MarketSale {
  return { title: target.title, price: 3320, currency: 'USD', date: '2026-12-23T00:00:00.000Z',
    sourceId: 'cardsight_ai', sourceAdapter: 'cardsight_ai', marketplace: 'ebay', originMarketplace: 'ebay',
    saleId: '176000000154', url: 'https://www.ebay.com/itm/176000000154', sourceEndpoint: 'pricing', listingType: 'fixed',
    saleStatus: 'active', completedStatusBasis: null, priceBasis: 'unknown', buyerPremium: 'unknown',
    visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
    visualReviewRationale: review().rationale, visualExecution: receipt(), evidenceDisposition: 'context_only',
    evidenceReasons: ['Cardsight.ai fixed / Buy-It-Now pricing is seller asking-price context only.'],
    cardsightGradePartition: 'exact', marketUseHoldReasons: [], lotQuantity: 1, saleForm: 'single card', ...patch } as MarketSale;
}
function mint(sale = activeSale(), options: Partial<ServerFinalIdentityApprovalOptions> = {}) {
  return createServerFinalIdentityApproval({ sale, purpose: 'current_market_context', target, reviewedTarget: target,
    targetImageReference: imageReference, expectedImageReference: imageReference,
    targetMetadata: buildVisualTargetMetadata(target), review: review(), acquiredAt, visualAcceptanceIsFinal: true, ...options });
}
function verifiedSale(sale = activeSale(), options: Partial<ServerFinalIdentityApprovalOptions> = {}) {
  const handle = mint(sale, options);
  expect(handle).not.toBeNull();
  const sealed = sealCanonicalObservation('cardsight_ai', sale, { signingKey, acquiredAt, identityApproval: handle });
  expect(sealed.identityApproval).toMatchObject({ purpose: 'current_market_context' });
  const verified = verifyCanonicalObservation(JSON.parse(JSON.stringify({ ...sale, ...sealed })), { signingKey, now: acquiredAt });
  expect(verified.verified).toBe(true);
  if (!verified.verified) throw new Error('Offline context approval did not verify');
  return verified.sale;
}

describe('Cardsight purpose-isolated current-market context approval', () => {
  it.each([
    { sourceEndpoint: 'pricing', listingType: 'fixed', price: 3320 },
    { sourceEndpoint: 'pricing', listingType: 'fixed', price: 5750 },
    { sourceEndpoint: 'marketplace', listingType: 'fixed', price: 4000 },
    { sourceEndpoint: 'marketplace', listingType: 'auction', price: 3900 },
  ])('round-trips actual active $sourceEndpoint $listingType asking facts at $price USD', patch => {
    const sale = verifiedSale(activeSale(patch));
    expect(getVerifiedCurrentMarketContextApproval(sale, target, imageReference)).toMatchObject({
      purpose: 'current_market_context', verdict: 'match', decidingEvidence: evidence,
    });
    expect(sale).toMatchObject({ ...patch, saleStatus: 'active', priceBasis: 'unknown', evidenceDisposition: 'context_only',
      date: '2026-12-23T00:00:00.000Z', sourceId: 'cardsight_ai' });
    expect(getVerifiedIdentityApproval(sale, target, imageReference)).toBeNull();
    expect(transferVerifiedIdentityApproval(sale, { ...sale })).toBe(false);
  });

  it('permits an undated live listing without inventing a completed sale date', () => {
    const sale = verifiedSale(activeSale({ sourceEndpoint: 'marketplace', date: null }));
    expect(sale.date).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(sale, target, imageReference)).not.toBeNull();
  });

  it('requires private authority plus the same canonical target and actual image', () => {
    const sale = verifiedSale();
    expect(getVerifiedCurrentMarketContextApproval({ ...sale }, target, imageReference)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(JSON.parse(JSON.stringify(sale)), target, imageReference)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(sale, target)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(sale, target, `${imageReference}?changed`)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(sale, { ...target, grade: '9' }, imageReference)).toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(sale, { ...target, approvalTargetImageReference: imageReference })).not.toBeNull();
    expect(mint(activeSale(), { expectedImageReference: `${imageReference}?changed` })).toBeNull();
    expect(mint(activeSale(), { targetMetadata: buildVisualTargetMetadata({ ...target, grade: '9' }) })).toBeNull();
  });

  it('transfers only explicit bound context successors and tolerates appended sale-only diagnostics', () => {
    const sale = verifiedSale();
    const successor = { ...sale, evidenceReasons: [...(sale.evidenceReasons ?? []),
      'Completed-sale approval absent; current asking price is not completed-sale valuation evidence.'] };
    expect(transferVerifiedCurrentMarketContextApproval(sale, successor)).toBe(true);
    expect(getVerifiedCurrentMarketContextApproval(successor, target, imageReference)).not.toBeNull();
    expect(getVerifiedIdentityApproval(successor, target, imageReference)).toBeNull();
    const publicCopy = JSON.parse(JSON.stringify(sale));
    expect(transferVerifiedCurrentMarketContextApproval(publicCopy, { ...publicCopy })).toBe(false);
  });

  it.each([
    { price: 5750 }, { currency: 'CAD' }, { date: '2026-12-22T00:00:00.000Z' },
    { saleStatus: 'completed' }, { saleStatus: 'unknown' }, { sourceId: 'sold_comps' }, { sourceAdapter: 'the_card_api' },
    { saleId: 'different-record' }, { sourceEndpoint: 'marketplace' }, { listingType: 'auction' },
    { evidenceDisposition: 'valuation_eligible' }, { lotQuantity: 2 }, { duplicateStatus: 'exact_duplicate' },
    { marketUseHoldReasons: ['Independent material hold'] }, { contextOnlyReason: 'Other grade partition' },
    { cardsightGradePartition: 'other_grade' },
  ])('does not transfer context authority to a changed signed fact or independent hold: %j', patch => {
    const sale = verifiedSale();
    expect(transferVerifiedCurrentMarketContextApproval(sale, { ...sale, ...patch } as MarketSale)).toBe(false);
    Object.assign(sale, patch);
    expect(getVerifiedCurrentMarketContextApproval(sale, target, imageReference)).toBeNull();
  });

  it.each([
    { sourceId: 'sold_comps', sourceAdapter: 'sold_comps' },
    { sourceId: 'the_card_api', sourceAdapter: 'the_card_api' },
    { sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker' },
    { saleStatus: 'completed' }, { saleStatus: 'unknown' }, { sourceEndpoint: 'pricing', listingType: 'auction' },
    { sourceEndpoint: 'marketplace', listingType: 'unknown' }, { sourceEndpoint: 'soldListings' },
    { originMarketplace: 'unknown_marketplace' }, { price: 0 }, { price: -1 }, { currency: 'EUR' },
    { saleId: null, url: null }, { saleId: 'server-row:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', url: null },
    { evidenceDisposition: 'valuation_eligible' }, { evidenceDisposition: 'omitted_by_cap' },
    { evidenceDisposition: 'warning_review' }, { evidenceDisposition: 'rejected_objective_conflict' },
    { cardsightGradePartition: 'other_grade' }, { marketUseHoldReasons: ['Independent grade hold'] },
    { preVisionExclusionReasons: ['Independent identity hold'] }, { contextOnlyReason: 'Other grade partition' },
    { lotQuantity: 2 }, { saleForm: 'bundle' }, { duplicateStatus: 'probable_duplicate' },
    { visualExecution: undefined }, { visualReviewFinalDecision: 'inconclusive', visualExecution: undefined },
    { date: 'not-a-date' }, { date: '2026-12-25T00:00:00.000Z' },
  ])('rejects issuance for unsupported economics or genuine independent safeguards: %j', patch => {
    expect(mint(activeSale(patch))).toBeNull();
  });

  it('does not trust public eligibility or a retained positive ahead of a failed deciding receipt', () => {
    const failed = receipt();
    failed.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'error' });
    expect(mint(activeSale({ visualExecution: failed, currentMarketContextEligible: true, valuationEligible: true }))).toBeNull();
    for (const patch of [
      { state: 'timed_out' }, { hardExclusion: true }, { selectedForReview: false },
      { identity: { ...receipt().identity, origin: 'deterministic' } },
      { identity: { ...receipt().identity, decidingAttemptOrdinal: 2 } },
    ]) expect(mint(activeSale({ visualExecution: { ...receipt(), ...patch } }))).toBeNull();
    expect(mint(activeSale(), { review: { ...review(), confidence: 'low' } })).toBeNull();
    expect(mint(activeSale(), { review: { ...review(), visualAudit: undefined } })).toBeNull();
  });

  it('requires the deciding pass own complete matching grade and identity evidence', () => {
    for (const key of ['slabVisible', 'gradingLabelVisible', 'graderVisible', 'numericGradeVisible', 'gradeMatches', 'identityMatches']) {
      const incomplete = { ...evidence } as Record<string, boolean>;
      delete incomplete[key];
      const decidingReview = review();
      decidingReview.visualEvidence = incomplete;
      decidingReview.visualAudit!.finalEvidence = incomplete;
      expect(mint(activeSale(), { review: decidingReview })).toBeNull();
    }
    const retry = review();
    retry.visualAudit = { ...retry.visualAudit!, finalPass: 'high_resolution_retry', retryStatus: 'performed',
      retryVerdict: 'match', retryConfidence: 'high', adjudicationStatus: 'confirmed', finalEvidence: { identityMatches: true } };
    const execution = receipt();
    execution.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' });
    execution.identity.decidingAttemptOrdinal = 2;
    expect(mint(activeSale({ visualExecution: execution }), { review: retry })).toBeNull();
  });

  it('leaves legacy completed approvals purpose-free and unavailable to the context getter or transfer', () => {
    const sale = activeSale({ sourceEndpoint: 'pricing', listingType: 'auction', saleStatus: 'completed',
      priceBasis: 'realized', buyerPremium: 'included', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] });
    const handle = mint(sale, { purpose: undefined });
    expect(handle).not.toBeNull();
    const sealed = sealCanonicalObservation('cardsight_ai', sale, { signingKey, acquiredAt, identityApproval: handle });
    expect(sealed.identityApproval).not.toHaveProperty('purpose');
    const verified = verifyCanonicalObservation({ ...sale, ...sealed }, { signingKey, now: acquiredAt });
    expect(verified.verified).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, target, imageReference)).not.toBeNull();
    expect(getVerifiedCurrentMarketContextApproval(verified.sale, target, imageReference)).toBeNull();
    expect(transferVerifiedCurrentMarketContextApproval(verified.sale, { ...verified.sale })).toBe(false);
    expect(mint(sale)).toBeNull();
  });
});
