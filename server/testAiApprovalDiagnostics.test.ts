import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const forbidden = vi.hoisted(() => ({
  db: vi.fn(() => { throw new Error('Database access is forbidden in approval diagnostic regressions'); }),
  provider: vi.fn(() => { throw new Error('Provider calls are forbidden in approval diagnostic regressions'); }),
  network: vi.fn(() => { throw new Error('Network access is forbidden in approval diagnostic regressions'); }),
}));
vi.mock('./db', () => ({ requireDb: forbidden.db, getDb: forbidden.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: forbidden.provider }));

import { sealSoldCompsFinalVisualListings } from './testAIRouter';
import { createServerFinalIdentityApproval, FINAL_VISUAL_ACCEPTANCE_POLICY, getVerifiedIdentityApproval,
  transferVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualEvidence, type VisualSourceReview } from './testAiVisualSourceFilter';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketProfile, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { structuredApprovalRejection } from '../shared/testAiValuationUse';
import { canonicalizeIdentityApprovalTarget } from '../shared/testAiIdentityApprovalTarget';
import type { VisualExecution } from '../shared/testAiVisualExecution';

const now = new Date('2026-11-20T17:00:00.000Z');
const signingKey = 'approval-diagnostics-synthetic-signing-key';
const image = 'https://example.test/stamps/scott-595-pse-90.jpg';
const target: ComparableTarget = {
  title: 'United States Scott 595 2c Washington stamp PSE 90',
  category: 'stamps', itemType: 'single_stamp', condition: 'excellent',
  grade: '90', certificationCompany: 'PSE', approvalTargetImageReference: image,
  itemDetails: JSON.stringify({ country: 'United States', scottNumber: '595', denomination: '2c',
    format: 'single_stamp', isGraded: 'Yes', grade: '90', gradingCompany: 'PSE' }),
};
const metadata = buildVisualTargetMetadata(target);
const unreadableRationale = 'The Scott 595 Washington stamp design matches, but the PSE grading label and numeric grade 90 are not readable in the candidate image, so the required grade cannot be confirmed.';
const incompleteGradingEvidence: VisualEvidence = {
  identityMatches: true, artworkMatches: true, denominationMatches: true,
  slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: false,
};

function sale(overrides: Partial<MarketSale> = {}): MarketSale {
  return {
    title: 'United States Scott 595 2c Washington stamp PSE 90',
    price: 125, currency: 'USD', date: '2026-11-18T17:00:00.000Z',
    saleId: '176595000001', url: 'https://www.ebay.com/itm/176595000001',
    sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay',
    saleStatus: 'completed', priceBasis: 'sold', completedStatusBasis: 'Sold-Comps completed-sale endpoint',
    visualRequirement: 'required', visualReviewStatus: 'unreadable', visualReviewRationale: unreadableRationale,
    evidenceDisposition: 'warning_review', evidenceReasons: [], saleForm: null, lotQuantity: null,
    visualEvidence: { ...incompleteGradingEvidence },
    visualAudit: {
      imageCount: 1, initialVerdict: 'unreadable', initialConfidence: 'high',
      initialRationale: 'Initial image review returned a usable unreadable decision.',
      decidingRationale: unreadableRationale,
      initialEvidence: { ...incompleteGradingEvidence }, finalEvidence: { ...incompleteGradingEvidence },
      retryStatus: 'not_needed', finalPass: 'initial',
    },
    visualExecution: {
      version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
      identity: { result: 'manual_unknown', origin: 'visual', reviewVerdict: 'unreadable' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
    },
    metadataMatchScore: 95, metadataMatchRank: 1,
    ...overrides,
  };
}

function matchedSale(overrides: Partial<MarketSale> = {}): MarketSale {
  const matched = sale({ visualReviewStatus: 'match', visualReviewRationale: 'The images match.',
    evidenceDisposition: 'valuation_eligible', ...overrides });
  return { ...matched, visualAudit: {
    imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialRationale: 'The images match.',
    initialEvidence: { ...incompleteGradingEvidence }, finalEvidence: { ...incompleteGradingEvidence },
    retryStatus: 'not_needed', finalPass: 'initial',
  } };
}

function reviewFor(row: MarketSale, overrides: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return { candidateIndex: 0, verdict: row.visualReviewStatus as VisualSourceReview['verdict'],
    confidence: 'high', rationale: row.visualReviewRationale ?? '', visualEvidence: row.visualEvidence ?? undefined,
    visualAudit: row.visualAudit as VisualSourceReview['visualAudit'], ...overrides };
}

function mint(row: MarketSale, review: VisualSourceReview, visualAcceptanceIsFinal = true) {
  const rejected: string[] = [];
  const approval = createServerFinalIdentityApproval({ sale: row, target, reviewedTarget: target,
    targetImageReference: image, expectedImageReference: image, targetMetadata: metadata, acquiredAt: now,
    review, visualAcceptanceIsFinal, onRejected: reason => rejected.push(reason) });
  return { approval, rejected };
}

function sealAndAnalyze(row: MarketSale) {
  const [sealed] = sealSoldCompsFinalVisualListings([row], {
    target, reviewedTarget: target, targetMetadata: metadata, targetImageReference: image,
    expectedImageReference: image, query: target.title, acquiredAt: now, signingKey,
  });
  const [normalized] = normalizeAnalysisMarketSales(JSON.parse(JSON.stringify([sealed])), now, {
    category: target.category, target, signingKey, side: 'item_a', analysisRunId: 'pse90-approval-diagnostics',
  });
  const profile = buildMarketProfile(target, [normalized], null, now);
  const comparable = profile.comparables[0];
  const decision = candidateFinalDecision({ ...sealed, valuationUse: comparable.valuationUse });
  return { sealed, normalized, profile, comparable, decision };
}

beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', forbidden.network); });
afterEach(() => {
  expect(forbidden.db).not.toHaveBeenCalled();
  expect(forbidden.provider).not.toHaveBeenCalled();
  expect(forbidden.network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('server final approval diagnostics preserve the actual deciding visual reason', () => {
  it.each([1, 2, 3])('reports rank %s PSE 90 unreadable review through the actual sealer, normalization, and card', rank => {
    expect(canonicalizeIdentityApprovalTarget(target)).toMatchObject({ conflicts: [], fields: { grade: '90', certificationCompany: 'PSE', gradedState: 'graded' } });
    const input = sale({ metadataMatchRank: rank, saleId: `17659500000${rank}`, url: `https://www.ebay.com/itm/17659500000${rank}` });
    expect((input.visualExecution as VisualExecution).attempts[0].outcome).toBe('usable_review');
    expect(input.visualEvidence).toMatchObject({ identityMatches: true, gradeMatches: false, numericGradeVisible: false });
    const { sealed, normalized, profile, comparable, decision } = sealAndAnalyze(input);

    expect(sealed.validationErrors).toEqual([]);
    expect(sealed.provenanceToken).toBeTruthy();
    expect(sealed.approvalFailure).toMatchObject({
      boundary: 'server_final_approval', code: 'APPROVAL_VISUAL_REVIEW_NOT_MATCH',
      plainEnglish: 'the visual review did not confirm a match to the target',
      detail: `Visual review returned unreadable. ${unreadableRationale}`,
    });
    expect(sealed.identityApproval).toBeUndefined();
    expect(normalized.identityApproval).toBeUndefined();
    expect(comparable.valuationUse?.sourceAdmission.verification).toBe('verified');
    expect(comparable.valuationUse?.sourceAdmission.approvalFailure).toEqual(sealed.approvalFailure);
    expect(comparable.valuationUse?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
    expect(comparable.valuationUse?.sourceAdmission.blockerCodes).not.toContain('INVALID_PRICE');
    expect(comparable.valuationUse?.sourceAdmission.normalizationEligible).toBe(false);
    expect(comparable.valuationUse?.use.primaryMarketSales).toBe(false);
    expect(profile.primaryValue).toBeNull();
    expect(decision.label).not.toBe('USED IN VALUATION');
    expect(decision.reason).toContain('the visual review did not confirm a match to the target');
    expect(decision.reason).toContain(unreadableRationale);
    expect(decision.reason).not.toContain('APPROVAL_FACTS_OR_REVIEW_INVALID');
    expect(decision.reason).not.toContain('did not return a usable review');
    expect(decision.reason).not.toContain('sale record did not meet');
  });

  it.each(['rough_match', 'mismatch'] as const)('does not mint approval for a %s review', verdict => {
    const row = matchedSale();
    const result = mint(row, reviewFor(row, { verdict, rationale: 'The pictured stamp is not a confirmed match.' }));
    expect(result.approval).toBeNull();
    expect(structuredApprovalRejection(result.rejected[0]).code).toBe('APPROVAL_VISUAL_REVIEW_NOT_MATCH');
  });

  it('prefers the deciding retry rationale and bounds the public diagnostic detail', () => {
    const row = sale();
    const review = reviewFor(row, { visualAudit: { ...row.visualAudit as NonNullable<VisualSourceReview['visualAudit']>, finalPass: 'high_resolution_retry',
      decidingRationale: undefined, retryStatus: 'performed', retryVerdict: 'unreadable', retryConfidence: 'high',
      retryRationale: `PSE grade 90 remains unreadable.\n${'Visible image detail. '.repeat(100)}` } });
    const result = mint(row, review);
    const reason = structuredApprovalRejection(result.rejected[0]);
    expect(result.approval).toBeNull();
    expect(reason.code).toBe('APPROVAL_VISUAL_REVIEW_NOT_MATCH');
    expect(reason.detail).toContain('PSE grade 90 remains unreadable.');
    expect(reason.detail).not.toContain('\n');
    expect(reason.detail!.length).toBeLessThanOrEqual(600);
    expect(reason.detail).not.toContain('Initial image review');
  });

  it('specifically rejects a matched review without an audit and keeps the real sealer fail-closed', () => {
    const row = { ...matchedSale(), visualAudit: undefined };
    const result = mint(row, reviewFor(row, { visualAudit: undefined }));
    expect(result.approval).toBeNull();
    expect(structuredApprovalRejection(result.rejected[0])).toMatchObject({
      code: 'APPROVAL_VISUAL_AUDIT_MISSING',
      plainEnglish: 'the matched visual review was missing the audit required for final approval',
    });
    const actual = sealAndAnalyze(row);
    expect(actual.sealed.identityApproval).toBeUndefined();
    expect(actual.normalized.identityApproval).toBeUndefined();
    expect(actual.comparable.valuationUse?.sourceAdmission.normalizationEligible).toBe(false);
    expect(actual.profile.primaryValue).toBeNull();
    expect(actual.decision.label).not.toBe('USED IN VALUATION');
  });

  it.each([
    ['non-positive price', { price: 0 }],
    ['unsupported currency', { currency: 'CAD' }],
    ['active listing', { saleStatus: 'active' }],
    ['unknown price basis', { priceBasis: 'unknown' }],
    ['future sale date', { date: '2026-11-21T17:00:00.000Z' }],
    ['multi-item transaction', { lotQuantity: 2, saleForm: 'lot' }],
  ] as const)('keeps %s blocked despite a matched review', (_label, overrides) => {
    const { sealed, normalized, profile, comparable, decision } = sealAndAnalyze(matchedSale(overrides));
    expect(sealed.approvalFailure?.code).toBe('APPROVAL_FACTS_OR_REVIEW_INVALID');
    expect(sealed.identityApproval).toBeUndefined();
    expect(normalized.identityApproval).toBeUndefined();
    expect(comparable.valuationUse?.sourceAdmission.normalizationEligible).toBe(false);
    expect(comparable.valuationUse?.use.primaryMarketSales).toBe(false);
    expect(profile.primaryValue).toBeNull();
    expect(decision.label).not.toBe('USED IN VALUATION');
  });

  it('retains the existing final-visual match policy without adding a second grade-evidence gate', () => {
    const { sealed, normalized, profile, comparable, decision } = sealAndAnalyze(matchedSale());
    expect(sealed.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    expect(sealed.approvalFailure).toBeUndefined();
    expect(normalized.identityApproval).toMatchObject({ policyVersion: FINAL_VISUAL_ACCEPTANCE_POLICY });
    expect(comparable.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
    expect(comparable.valuationUse?.identityAdmission.serverFinalApprovalVerified).toBe(true);
    expect(comparable.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(profile.primaryValue).toBe(125);
    expect(decision.label).toBe('USED IN VALUATION');
  });

  it('does not block a matched eBay sale solely because the provider omitted its ID and URL', () => {
    const { sealed, normalized, profile, comparable, decision } = sealAndAnalyze(matchedSale({ saleId: null, url: null }));
    expect(sealed.saleId).toBeNull();
    expect(sealed.identityApproval).toBeDefined();
    expect(sealed.provenance?.canonicalTransactionId).toMatch(/^record:sold_comps:server_row_[a-f0-9]{32}$/);
    expect(normalized.saleId).toMatch(/^server-row:[a-f0-9]{32}$/);
    expect(comparable.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
    expect(comparable.valuationUse?.sourceAdmission.normalizationEligible).toBe(true);
    expect(profile.primaryValue).toBe(125);
    expect(decision.label).toBe('USED IN VALUATION');
  });

  it.each<Partial<MarketSale>>([
    {}, { listingType: 'sold' }, { sourceEndpoint: 'pricing' }, { listingType: 'sold', sourceEndpoint: 'pricing' },
  ])('preserves every signed optional source fact through private approval transfer: %j', fields => {
    const { sealed, normalized, profile, comparable } = sealAndAnalyze(matchedSale(fields));
    expect(sealed.identityApproval).toBeDefined();
    expect(normalized.listingType).toBe(fields.listingType);
    expect(normalized.sourceEndpoint).toBe(fields.sourceEndpoint);
    expect(getVerifiedIdentityApproval(normalized, target, image)).not.toBeNull();
    expect(comparable.valuationUse?.identityAdmission.serverFinalApprovalVerified).toBe(true);
    expect(comparable.valuationUse?.identityAdmission.blockerCodes).toEqual([]);
    expect(profile.primaryValue).toBe(125);

    const verified = verifyCanonicalObservation(sealed, { now, signingKey });
    expect(verified.verified).toBe(true);
    if (!verified.verified) throw new Error('Signed fixture must verify');
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, listingType: 'active' })).toBe(false);
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, sourceEndpoint: 'marketplace' })).toBe(false);
    // Transport overlays cannot supply new authority or replace signed facts.
    const [overlaid] = normalizeAnalysisMarketSales([{ ...sealed, listingType: 'active', sourceEndpoint: 'marketplace' }], now,
      { target, signingKey });
    expect(overlaid.listingType).toBe(fields.listingType);
    expect(overlaid.sourceEndpoint).toBe(fields.sourceEndpoint);
    expect(getVerifiedIdentityApproval(overlaid, target, image)).not.toBeNull();
  });

  it('retains the legacy approval policy grading safeguard', () => {
    const row = matchedSale();
    const result = mint(row, reviewFor(row), false);
    expect(result.approval).toBeNull();
    expect(structuredApprovalRejection(result.rejected[0]).code).toBe('APPROVAL_GRADED_EVIDENCE_INCOMPLETE');
  });
});
