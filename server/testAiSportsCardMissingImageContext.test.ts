import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), db: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'missing-card-context-offline', appId: 'offline' } }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { createNotDispatchedVisualExecution } from '../shared/testAiVisualExecution';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiEvidenceReview, summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { buildVisualTargetMetadata, withMetadataFieldComparisons } from './testAiVisualSourceFilter';

type Row = Record<string, any>;
const TITLE = '1980 Topps Rickey Henderson ROOKIE #482 PSA 7 NRMT';
const TARGET = { id: 1, title: TITLE, category: 'sports_cards', itemType: 'single_card', grade: '7', certificationCompany: 'PSA',
  primaryPhotoUrl: 'https://example.test/missing-card/target.jpg' };
const EMPTY = { count: 0, low: null, high: null, average: null };
const comparisons = [
  { fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'Yes', status: 'match' },
  { fieldKey: 'grade', targetValue: '7', candidateValue: '7', status: 'match' },
  { fieldKey: 'certificationCompany', targetValue: 'PSA', candidateValue: 'PSA', status: 'match' },
];
function missing(patch: Row = {}): Row {
  return { sourceId: 'cardsight_ai', sourceEndpoint: 'marketplace', title: TITLE, category: 'sports_cards', itemType: 'single_card',
    saleStatus: 'active', priceBasis: 'asking', price: 300, currency: 'USD', metadataMatchScore: 93, metadataMatchRank: 33,
    evidenceDisposition: 'context_only', visualRequirement: 'not_required_pre_visual', visualReviewStatus: 'not_reviewed',
    visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable'),
    metadataFieldComparisons: structuredClone(comparisons), ...patch };
}
function confirmed(patch: Row = {}): Row {
  return missing({ imageUrl: 'https://example.test/missing-card/recovered.jpg', visualRequirement: 'required',
    visualReviewStatus: 'match', visualReviewFinalDecision: 'match', visualExecution: {
      version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
      identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
    }, ...patch });
}
function assertHeld(row: Row) {
  const original = structuredClone(row);
  expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  expect(summarizeCurrentMarketPrices([row])).toEqual(EMPTY);
  expect(summarizeUsedValuationPrices([row])).toEqual(EMPTY);
  expect(candidateFinalDecision(row).code).not.toMatch(/^ACTIVE_(?:MARKET_CONTEXT|HIGH_SCORE)/);
  expect(row).toEqual(original);
}
beforeEach(() => {
  vi.clearAllMocks();
  for (const boundary of [offline.model, offline.fetch, offline.db]) boundary.mockImplementation(() => { throw new Error('External access forbidden'); });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('Sports Cards missing candidate images never authorize asking-price context', () => {
  it.each([0, 50, 79, 80, 93, 100])('holds metadata score %s rather than either legacy admission exception', metadataMatchScore => {
    const row = missing({ metadataMatchScore });
    assertHeld(row);
    expect(candidateFinalDecision(row)).toMatchObject({ label: 'NOT USED — VISUAL CONFIRMATION REQUIRED', code: 'ACTIVE_VISUAL_CONFIRMATION_REQUIRED' });
    expect(candidateFinalDecision(row).reason).not.toContain('or a genuinely unavailable candidate image');
    expect(row.visualExecution.identity).toEqual({ result: 'not_established', origin: 'none' });
    expect(row.visualExecution.hardExclusion).toBe(false);
  });
  it.each(['not_required_pre_visual', 'not_required', undefined])('does not infer permission from visualRequirement=%s', visualRequirement => {
    assertHeld(missing({ visualRequirement, visualExecution: undefined }));
  });
  it.each(['candidate_image_unavailable', 'workflow_context_only', 'selection_excluded', 'target_image_unavailable', 'provider_error'] as const)('keeps non-dispatched %s held without inventing a No Match', reason => {
    const row = missing({ visualExecution: createNotDispatchedVisualExecution(reason) });
    assertHeld(row); expect(row.visualReviewFinalDecision).toBeUndefined();
    expect(row.visualExecution.attempts).toEqual([]);
  });
  it.each(['ebay_active', 'mercari', 'goldin', 'hakes', 'card_api', 'cardsight_ai'])('uses the same sports-card rule for %s asking context', sourceId => {
    assertHeld(missing({ sourceId }));
  });
  it.each([
    ['candidate category', { category: 'Sports Cards' }],
    ['target comparison context', { category: undefined, comparisonTargetCategory: 'sports_cards' }],
    ['verified-target-shaped context', { category: undefined, identityApproval: { targetFields: { category: 'sports_cards' } } }],
    ['target Category comparison', { category: undefined, metadataFieldComparisons: [...comparisons, { fieldKey: 'category', targetValue: 'sports_cards', candidateValue: 'Unknown' }] }],
    ['Cardsight legacy source without category', { category: undefined }],
  ] as Array<[string, Row]>)('retains mandatory review from %s without a provider photo/required marker', (_name, patch) => {
    assertHeld(missing({ sourceId: 'cardsight_ai', ...patch }));
    if (patch.category !== undefined || patch.comparisonTargetCategory || patch.identityApproval || patch.metadataFieldComparisons) {
      assertHeld(missing({ sourceId: 'ebay_active', ...patch }));
    }
  });
  it.each([
    { visualRequirement: 'not_required_original_art' },
    { itemType: 'original_art' },
    { visualRequirement: 'not_required_autograph_market_context', metadataRanking: { scorerRole: 'signed_item_relevance' } },
  ])('does not turn a sports-card projection into an unrelated nonvisual workflow: %j', patch => assertHeld(missing(patch)));
  it('does not accept public Match flags or an unexecuted final Match as completion', () => {
    assertHeld(missing({ visualReviewStatus: 'match', visualMatchConfirmed: true }));
    assertHeld(missing({ visualReviewStatus: 'match', visualReviewFinalDecision: 'match' }));
  });
  it('does not borrow an earlier Match when the deciding retry failed', () => {
    const row = confirmed();
    row.visualExecution.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'error' });
    row.visualAudit = { finalPass: 'high_resolution_retry', retryStatus: 'failed', initialVerdict: 'match' };
    assertHeld(row);
  });
  it('keeps a completed usable Match eligible only for active asking context', () => {
    const row = confirmed();
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 300, high: 300, average: 300 });
    expect(summarizeUsedValuationPrices([row])).toEqual(EMPTY);
  });
  it.each([
    { visualExecution: { ...confirmed().visualExecution, hardExclusion: true } },
    { evidenceDisposition: 'rejected_objective_conflict' },
    { metadataFieldComparisons: [...comparisons.slice(0, 1), { fieldKey: 'grade', targetValue: '7', candidateValue: '8', status: 'different' }] },
    { valuationUse: { identityAdmission: { accepted: false, blockerCodes: ['REQUIRED_APPROVAL_MISSING'] } } },
  ])('does not let real Match clear an independent hold: %j', patch => assertHeld(confirmed(patch)));
});

describe('real comparison projection and rendered missing-image decisions', () => {
  it.each(['single_card', 'card_set', 'unopened_product'])('retains actual target category for %s without changing provider facts', itemType => {
    const provider = { title: TITLE, price: 300, currency: 'USD', grade: '7', gradingCompany: 'PSA' };
    const original = structuredClone(provider);
    const row = withMetadataFieldComparisons(buildVisualTargetMetadata({ ...TARGET, itemType }), provider);
    expect(row.comparisonTargetCategory).toBe('sports_cards');
    expect(row.category).toBeUndefined(); expect(provider).toEqual(original);
    assertHeld({ ...row, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 93 });
  });
  it.each(['left', 'right'] as const)('shows screenshot score/rank/price on %s while omitting it from context counts and prices', side => {
    const row = missing();
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: side === 'left' ? 'item_a' : 'item_b',
      children: createElement(TestAiEvidenceReview, { item: TARGET, side, summary: normalizeTestAiEvidence(TARGET, []),
        sources: [{ id: 'cardsight_ai', label: 'Cardsight.ai', packet: { activeListings: [row] } }] }) }));
    expect(html).toContain(TITLE); expect(html).toContain('Rank #33'); expect(html).toContain('Score 93/100');
    expect(html).toContain('Candidate image unavailable'); expect(html).toContain('NOT USED — VISUAL CONFIRMATION REQUIRED');
    expect(html).toContain('Based on 0 active listing');
    expect(html).not.toContain('CURRENT MARKET CONTEXT — HIGH METADATA SCORE');
    expect(html).not.toContain('CURRENT MARKET CONTEXT — CANDIDATE IMAGE UNAVAILABLE');
    expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  });
  it('does not let the retained USD300 row contaminate a confirmed USD125 asking-price cohort', () => {
    expect(summarizeCurrentMarketPrices([missing(), confirmed({ price: 125 })])).toEqual({ count: 1, low: 125, high: 125, average: 125 });
  });
  it.each([
    { category: 'comics', itemType: 'original_art', visualRequirement: 'not_required_original_art' },
    { category: 'autographs', itemType: 'signed_item', visualRequirement: 'not_required_autograph_market_context', metadataRanking: { scorerRole: 'signed_item_relevance' } },
  ])('preserves an actual intentional nonvisual category: %j', patch => {
    expect(currentMarketContextAdmission(missing({ sourceId: 'ebay_active', ...patch })).eligible).toBe(true);
  });
});
