import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only external seams are mocked. Signer, verifier, real reviewer/parser,
// normalization, comparable engine and final price summaries remain real.
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), db: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'required-visual-offline-key', appId: 'offline' } }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { highScoreVisualAdmission } from '../shared/testAiHighScoreAdmission';
import { createNotDispatchedVisualExecution } from '../shared/testAiVisualExecution';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices, summarizeHistoricMarketContext } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { buildVisualTargetMetadata, filterVisualSourceCandidates } from './testAiVisualSourceFilter';
import { createServerFinalIdentityApproval, getVerifiedIdentityApproval, sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile, scoreComparable, type MarketSale } from './testAiComparableEngine';

type Row = Record<string, any>;
const NOW = new Date('2026-12-17T12:00:00Z');
const KEY = 'required-visual-offline-key';
const IMAGE = 'https://example.test/required-review/candidate.jpg';
const TARGET_IMAGE = 'https://example.test/required-review/target.jpg';
const TARGET = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA', imageUrl: TARGET_IMAGE,
  itemDetails: JSON.stringify({ year: '1996', manufacturer: 'Topps', player: 'Kobe Bryant', cardNumber: '138' }) };
const METADATA = buildVisualTargetMetadata(TARGET);
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function active(patch: Row = {}): Row {
  return { title: TARGET.title, sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active',
    priceBasis: 'asking', price: 20, currency: 'USD', metadataMatchScore: 93, metadataMatchRank: 14,
    imageUrl: IMAGE, visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded'), ...patch };
}
function completed(patch: Row = {}): MarketSale {
  return { title: TARGET.title, sourceId: 'sold_comps', sourceAdapter: 'sold_comps', saleId: 'required-review-sale',
    url: 'https://www.ebay.com/itm/123456789012', price: 125, currency: 'USD', date: '2026-12-01T00:00:00Z',
    saleStatus: 'completed', priceBasis: 'sold', evidenceDisposition: 'valuation_eligible', visualRequirement: 'required',
    metadataMatchScore: 100, visualReviewStatus: 'not_reviewed', ...patch };
}
function signed(sale: MarketSale, approval?: ReturnType<typeof createServerFinalIdentityApproval>) {
  return wire({ ...sale, ...sealCanonicalObservation('sold_comps', sale, { acquiredAt: NOW, signingKey: KEY, identityApproval: approval }) });
}
function inspect(sale: MarketSale, target = TARGET) {
  const normalized = normalizeAnalysisMarketSale(wire(sale), NOW, { signingKey: KEY, target, category: target.category });
  const profile = buildMarketProfile(target, [normalized.sale], null, NOW);
  return { normalized, profile, final: profile.comparables[0] };
}
const failedExecution = {
  version: 1, state: 'dispatched_inconclusive', reasonCode: 'provider_error', selectedForReview: true, hardExclusion: false,
  identity: { origin: 'unknown', result: 'manual_unknown' },
  attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'error', failureCode: 'provider_request_failed' }],
};
const unresolved: Array<[string, Row]> = [
  ['not_dispatched', { visualExecution: createNotDispatchedVisualExecution('selection_excluded') }],
  ['provider failure', { visualExecution: failedExecution }],
  ['missing receipt with public match', { visualReviewStatus: 'match', visualMatchConfirmed: true }],
  ['inconclusive', { visualReviewStatus: 'unreadable', visualReviewFinalDecision: 'inconclusive' }],
  ['failed deciding retry despite initial match', { visualReviewStatus: 'match', visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'failed', initialVerdict: 'match' },
    visualExecution: { ...failedExecution, state: 'completed', identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'usable_review' },
        { ordinal: 2, stage: 'high_resolution_retry', format: 'json_object', outcome: 'error' }] } }],
  ['No Match', { visualReviewStatus: 'mismatch', visualReviewFinalDecision: 'no_match' }],
];

beforeEach(() => {
  vi.clearAllMocks();
  offline.model.mockImplementation(() => { throw new Error('Unconfigured model invocation forbidden'); });
  offline.fetch.mockImplementation(() => { throw new Error('Network forbidden'); });
  offline.db.mockImplementation(() => { throw new Error('Database forbidden'); });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('required image review cannot be replaced by high metadata scores', () => {
  it.each(unresolved)('holds image-bearing %s from active context, counts and prices', (_name, patch) => {
    const row = active(patch);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(row).code).not.toMatch(/^ACTIVE_(?:MARKET_CONTEXT|HIGH_SCORE)/);
    expect(summarizeCurrentMarketPrices([row]).count).toBe(0);
    expect(row.metadataMatchRank).toBe(14); expect(row.metadataMatchScore).toBe(93);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it.each(unresolved)('keeps declared required %s held after its image field is omitted in transport', (_name, patch) => {
    const row = active({ ...patch, imageUrl: undefined, visualRequirement: 'required', metadataMatchScore: 100 });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(summarizeCurrentMarketPrices([row]).count).toBe(0);
  });
  it('does not revive a failed actual attempt when both image and required marker are absent', () => {
    const row = active({ imageUrl: undefined, visualRequirement: undefined, metadataMatchScore: 100,
      visualReviewStatus: 'unreadable', visualExecution: failedExecution });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(summarizeCurrentMarketPrices([row]).count).toBe(0);
  });
  it.each(['https://example.test/broken-404.jpg', 'http://example.test/rejected.jpg', 'not-a-valid-url'])('does not mistake failed retrieval for an absent image: %s', imageUrl => {
    const row = active({ imageUrl, visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable') });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  });
  it('holds the reported shirt-shaped row without inventing a model rejection', () => {
    const row = active({ title: 'Ken Griffey Jr. Star Rookie T-Shirt - 1989 Upper Deck Baseball Card #1 PSA 10' });
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(row.visualReviewFinalDecision).toBeUndefined();
    expect(row.visualReviewStatus).toBe('not_reviewed');
  });
  it.each(unresolved)('holds signed recent and historic required %s even with score 100', (_name, patch) => {
    for (const date of ['2026-12-01T00:00:00Z', '2024-01-01T00:00:00Z']) {
      const sale = signed(completed({ date, ...patch }));
      expect(verifyCanonicalObservation(sale, { now: NOW, signingKey: KEY }).verified).toBe(true);
      const checked = inspect(sale);
      expect(checked.normalized.valuationEligible).toBe(false);
      expect(checked.normalized.sale.analysisIntake?.sourceAdmission.historicMarketContextEligible).toBe(false);
      expect(checked.normalized.sale.analysisIntake?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
      expect(checked.final.identityAdmission?.accepted).toBe(false);
      expect(checked.final.valuationUse?.use.code).not.toMatch(/CURRENT_SALES_PRIMARY|HISTORIC_MARKET_CONTEXT/);
      expect(checked.profile.primaryValue).toBeNull(); expect(checked.profile.authoritativeSaleCount).toBe(0);
      expect(summarizeHistoricMarketContext([checked.final] as any).count).toBe(0);
    }
  });
  it('carries a present-image requirement across normalization even if the signed source omitted it', () => {
    const sale = { ...signed(completed({ visualRequirement: 'not_required' })), imageUrl: IMAGE };
    expect(scoreComparable(TARGET, sale).accepted).toBe(false);
    const checked = inspect(sale);
    expect(checked.normalized.sale.visualRequirement).toBe('required');
    expect(checked.final.identityAdmission?.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
    expect(checked.profile.primaryValue).toBeNull();
  });
  it('leaves genuine missing-image compatibility unchanged and does not elevate a match flag', () => {
    const row = active({ imageUrl: undefined, visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable') });
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
    expect(highScoreVisualAdmission({ metadataMatchScore: 100, visualReviewStatus: 'match', requiredVisualReview: true }).eligible).toBe(false);
  });
  it('retains image-bearing Original Art and explicitly nonvisual signed-item context exemptions', () => {
    const art = active({ category: 'comics', itemType: 'original_art', visualRequirement: 'not_required_original_art',
      visualExecution: createNotDispatchedVisualExecution('workflow_context_only') });
    expect(currentMarketContextAdmission(art)).toEqual({ eligible: true, basis: 'original_art_context' });
    const autograph = active({ category: 'autographs', itemType: 'signed_item', visualRequirement: 'not_required_autograph_market_context',
      metadataRanking: { scorerRole: 'signed_item_relevance' }, visualExecution: createNotDispatchedVisualExecution('workflow_context_only') });
    expect(currentMarketContextAdmission(autograph).eligible).toBe(true);
  });
  it.each([
    { evidenceDisposition: 'rejected_objective_conflict' },
    { visualExecution: { ...createNotDispatchedVisualExecution('declared_identity_conflict'), hardExclusion: true } },
    { metadataFieldComparisons: [{ fieldKey: 'grade', targetValue: 'PSA 10', candidateValue: 'PSA 9', status: 'different' }] },
  ])('does not let the Original Art exemption clear independent hard or grading holds: %j', patch => {
    expect(currentMarketContextAdmission(active({ category: 'comics', itemType: 'original_art',
      visualRequirement: 'not_required_original_art', ...patch })).eligible).toBe(false);
  });
});

describe('actual usable Match still reaches only its proper financial destination', () => {
  it('admits real deciding Match to active context, recent valuation and historic context after private signing', async () => {
    offline.model.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      finalDecision: 'match', verdict: 'match', confidence: 'high', rationale: 'Synthetic pixels confirm the same card and PSA 10 label.',
      visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true, slabVisible: true,
        gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false } }] }) } }] });
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Offline exact comparable',
      targetImageUrl: TARGET_IMAGE, targetMetadata: METADATA, listings: [active({ visualExecution: undefined })] });
    const row = [...result.listings, ...(result.contextListings ?? [])][0];
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(summarizeCurrentMarketPrices([row]).count).toBe(1);
    for (const historic of [false, true]) {
      const sale = completed({ date: historic ? '2024-01-01T00:00:00Z' : '2026-12-01T00:00:00Z',
        visualReviewStatus: row.visualReviewStatus, visualReviewFinalDecision: row.visualReviewFinalDecision,
        visualExecution: row.visualExecution, visualAudit: row.visualAudit, visualEvidence: row.visualEvidence });
      const approval = createServerFinalIdentityApproval({ sale, target: TARGET, reviewedTarget: TARGET,
        targetImageReference: TARGET_IMAGE, expectedImageReference: TARGET_IMAGE, targetMetadata: METADATA,
        review: result.reviews[0], acquiredAt: NOW });
      expect(approval).not.toBeNull();
      const checked = inspect(signed(sale, approval));
      expect(getVerifiedIdentityApproval(checked.normalized.sale, TARGET, TARGET_IMAGE)).not.toBeNull();
      expect(checked.normalized.valuationEligible).toBe(!historic);
      expect(checked.final.valuationUse?.use.code).toBe(historic ? 'HISTORIC_MARKET_CONTEXT' : 'CURRENT_SALES_PRIMARY');
      expect(checked.profile.authoritativeSaleCount).toBe(historic ? 0 : 1);
    }
  });
});
