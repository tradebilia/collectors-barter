import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestAiVisualComparison } from '../client/src/components/TestAiMetadataComparisonTable';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
const observations = [{ field: 'grading holder', targetObservation: 'Target PSA 10 slab',
  candidateObservation: 'Candidate raw with no grading slab or grading label; outside any graded holder',
  impact: 'High: material identity conflict, hard mismatch; grading company differs.' }];
const receipt = (decision: Decision = 'match'): Row => ({
  version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
  identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: decision },
  attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
});
const row = (decision: Decision = 'match', patch: Row = {}): Row => ({
  title: 'Offline structured candidate', category: 'vintage_toys', sourceId: 'ebay_active',
  saleStatus: 'active', sourceRole: 'asking_price_context', priceBasis: 'asking',
  price: 200, currency: 'USD', metadataMatchScore: 100, imageUrl: 'https://example.test/candidate.jpg',
  visualExecution: receipt(decision), visualReviewFinalDecision: decision,
  visualReviewStatus: 'mismatch', visualIdentityResult: 'mismatch',
  visualDifferences: observations,
  visualReviewRationale: 'Candidate raw with no grading slab or grading label. Grading company differs: old prose must not classify the new decision.',
  ...patch,
});
const render = (listing: Row) => renderToStaticMarkup(<TestAiVisualComparison listing={listing} />);
const card = (listing: Row) => renderToStaticMarkup(<TestAiCandidateMasterList listings={[listing]} sourceLabel="Offline" reconciled />);
function expectHeld(candidate: Row) {
  expect(currentMarketContextAdmission(candidate)).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(candidate).code).not.toMatch(/^(?:ACTIVE_MARKET_CONTEXT|ACTIVE_HIGH_SCORE|CURRENT_SALES_PRIMARY|HISTORIC_MARKET_CONTEXT|MATCH_BEFORE_ANALYSIS)/);
  expect(card(candidate)).not.toContain('USED IN VALUATION');
}

// Pure UI/shared imports only. Fail if a future dependency introduces external I/O.
const noNetwork = vi.fn(() => { throw new Error('Network forbidden in structured visual UI tests'); });
beforeEach(() => { noNetwork.mockClear(); vi.stubGlobal('fetch', noNetwork); });
afterEach(() => { expect(noNetwork).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('structured visual decision UI (real React SSR)', () => {
  it.each(['match', 'no_match', 'inconclusive'] as const)('shows %s outside the closed observed-differences dropdown', decision => {
    const html = render(row(decision));
    const label = decision === 'no_match' ? 'NO MATCH' : decision.toUpperCase();
    expect(html).toContain(`Visual decision: ${label}`);
    expect(html.indexOf(`Visual decision: ${label}`)).toBeLessThan(html.indexOf('<details'));
    expect(html).not.toMatch(/<details[^>]*\sopen(?:=|\s|>)/);
    expect(html).toContain('Candidate raw with no grading slab');
    expect(html).toContain(`data-visual-decision="${decision}"`);
    expect(card(row(decision))).toContain(`Visual decision: ${label}`);
  });

  it.each([
    'Material artwork mismatch unrelated to any known presentation phrase.',
    'Grading company differs: candidate is raw; no grading slab or grading label.',
    'Unknown wording: ultraviolet silhouette identity differs irreconcilably.',
  ])('MATCH overrides arbitrary visual prose, not by phrase exception: %s', prose => {
    const candidate = row('match', { visualReviewRationale: prose, visualDifferences: [{ ...observations[0], impact: prose }] });
    expect(currentMarketContextAdmission(candidate)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(card(candidate)).toContain('Visual decision: MATCH');
    expect(card(candidate)).not.toContain('NOT USED — HARD EXCLUSION');
  });

  it('prefers the receipt enum to a stale top-level enum and legacy verdict', () => {
    const candidate = row('match', { visualReviewFinalDecision: 'no_match' });
    expect(render(candidate)).toContain('Visual decision: MATCH');
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(currentMarketContextAdmission(candidate).eligible).toBe(true);
  });

  it('accepts a top-level enum with a completed legacy-shaped receipt', () => {
    const candidate = row();
    delete candidate.visualExecution.identity.finalDecision;
    expect(render(candidate)).toContain('Visual decision: MATCH');
    expect(candidateFinalDecision(candidate).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });

  it('NO MATCH hard-excludes using the final rationale without deriving a field conflict from observations', () => {
    const candidate = row('no_match', { visualReviewRationale: 'A different collectible is pictured.',
      visualDifferences: [{ field: 'lighting', targetObservation: 'bright', candidateObservation: 'dark', impact: 'Presentation only' }] });
    expect(candidateFinalDecision(candidate)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT',
      reason: 'Hard exclusion: A different collectible is pictured.' });
    expectHeld(candidate);
    expect(render(candidate)).toContain('Visual decision: NO MATCH');
  });

  it('NO MATCH still excludes with no recorded differences or rationale', () => {
    const candidate = row('no_match', { visualDifferences: [], visualReviewRationale: '' });
    expect(candidateFinalDecision(candidate).reason).toContain('completed visual review returned NO MATCH');
    expectHeld(candidate);
  });

  it.each([undefined, 'CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT', 'SOURCE_ELIGIBLE_NOT_SELECTED'])('INCONCLUSIVE stays held at score 100 with prior final code %s', code => {
    const candidate = row('inconclusive', { visualReviewStatus: 'match', visualDifferences: [],
      valuationUse: code ? { use: { code, reasonCodes: [] } } : undefined });
    expect(candidateFinalDecision(candidate)).toMatchObject({ label: 'NOT USED — REVIEW REQUIRED', code: 'VISUAL_INCONCLUSIVE' });
    expectHeld(candidate);
    expect(render(candidate)).toContain('Visual decision: INCONCLUSIVE');
  });

  it.each([null, 'invalid', undefined])('an invalid explicit receipt value %s fails closed instead of parsing prose', value => {
    const candidate = row('match');
    candidate.visualExecution.identity.finalDecision = value;
    expect(candidateFinalDecision(candidate).code).toBe('VISUAL_INCONCLUSIVE');
    expect(render(candidate)).toContain('Visual decision: INCONCLUSIVE');
    expectHeld(candidate);
  });

  it.each(['no_execution', 'failed', 'pending', 'noncompleted', 'failed_retry', 'pending_retry', 'no_initial', 'nonvisual'])('%s never displays an unexecuted/stale enum as an available result', kind => {
    const candidate = row('match', { valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } });
    if (kind === 'no_execution') delete candidate.visualExecution;
    else if (kind === 'failed') { candidate.visualExecution.state = 'dispatched_inconclusive'; candidate.visualExecution.attempts[0].outcome = 'error'; }
    else if (kind === 'pending') { candidate.visualExecution.state = 'selected_pending'; candidate.visualExecution.attempts[0].outcome = 'started'; }
    else if (kind === 'noncompleted') candidate.visualExecution.state = 'dispatched_inconclusive';
    else if (kind === 'no_initial') candidate.visualExecution.attempts[0].stage = 'high_resolution_retry';
    else if (kind === 'nonvisual') candidate.visualExecution.identity.origin = 'none';
    else candidate.visualExecution.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: kind === 'failed_retry' ? 'error' : 'started' });
    expect(render(candidate)).toContain('Visual decision: NOT AVAILABLE');
    expect(render(candidate)).not.toContain('Target PSA 10 slab');
    expect(candidateFinalDecision(candidate).code).toBe('VISUAL_DECISION_UNAVAILABLE');
    expectHeld(candidate);
  });

  it('does not manufacture a decision from prose without any execution', () => {
    const html = render({ visualReviewRationale: 'match', visualDifferences: observations });
    expect(html).toContain('Visual decision: NOT AVAILABLE');
    expect(html).not.toContain('Target PSA 10 slab');
  });

  it('keeps legacy completed receipt display available without inventing an explicit enum', () => {
    const candidate = row();
    delete candidate.visualExecution.identity.finalDecision;
    delete candidate.visualReviewFinalDecision;
    candidate.visualReviewStatus = 'match';
    candidate.visualIdentityResult = 'match';
    candidate.visualDifferences = [];
    candidate.visualReviewRationale = 'The same collectible is pictured.';
    expect(render(candidate)).toContain('Visual decision: MATCH');
    expect(currentMarketContextAdmission(candidate)).toEqual({ eligible: true, basis: 'visual_match' });
  });
});

describe('MATCH does not waive independent metadata, economic, source or signed admission blockers', () => {
  it('preserves verified historic context when age is the sole normalization blocker', () => {
    const candidate = row('match', { sourceId: 'goldin', saleStatus: 'completed', priceBasis: 'closed',
      valuationUse: { sourceAdmission: { verification: 'verified', normalizationEligible: false,
        historicMarketContextEligible: true, blockerCodes: ['HISTORICAL_DATE'] },
      identityAdmission: { accepted: true, blockerCodes: [] },
      use: { code: 'HISTORIC_MARKET_CONTEXT', reasonCodes: ['HISTORICAL_DATE', 'VERIFIED_MATCHED_HISTORIC_SALE_CONTEXT_ONLY'],
        historicPrice: 200, historicCurrency: 'USD', historicSaleDate: '2024-01-15' } } });
    expect(candidateFinalDecision(candidate).code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(card(candidate)).toContain('Visual decision: MATCH');
    expect(card(candidate)).toContain('historic market context');
    candidate.valuationUse.sourceAdmission.blockerCodes.push('INVALID_PRICE');
    expect(candidateFinalDecision(candidate).code).toBe('FINAL_ADMISSION_HELD');
    candidate.valuationUse.sourceAdmission.blockerCodes = ['HISTORICAL_DATE'];
    candidate.valuationUse.identityAdmission.accepted = false;
    expect(candidateFinalDecision(candidate).code).toBe('FINAL_ADMISSION_HELD');
  });

  it('preserves an explicit material graded/raw metadata conflict', () => {
    const candidate = row('match', { metadataFieldComparisons: [{ fieldKey: 'isGraded', targetField: 'Grading status',
      targetValue: 'Yes', candidateValue: 'No', status: 'different' }] });
    expect(candidateFinalDecision(candidate)).toMatchObject({ code: 'ACTIVE_GRADING_CONFLICT', label: 'NOT USED — HARD EXCLUSION' });
    expectHeld(candidate);
    expect(card(candidate)).toContain('Visual decision: MATCH');
    expect(card(candidate)).toContain('Grading status differs');
  });

  it('preserves objective metadata rejection and its recorded reason', () => {
    const candidate = row('match', { evidenceDisposition: 'rejected_objective_conflict',
      preVisionExclusionReasons: ['Edition differs: target First Edition; candidate Reprint.'] });
    expect(candidateFinalDecision(candidate)).toMatchObject({ code: 'HARD_EXCLUDED', reason: expect.stringContaining('Edition differs') });
    expectHeld(candidate);
  });

  it.each(['INVALID_PRICE', 'PROVENANCE_UNVERIFIED', 'REQUIRED_APPROVAL_MISSING', 'UNIVERSAL_IDENTITY_CONFLICT', 'VISUAL_MISMATCH'])('preserves recorded final hard exclusion %s even when its backend projection may be stale', blocker => {
    const candidate = row('match', { valuationUse: { sourceAdmission: { verification: 'verified', blockerCodes: [blocker], reasonDetails: [`Recorded blocker: ${blocker}`] },
      use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: [blocker] } } });
    expect(candidateFinalDecision(candidate)).toMatchObject({ code: 'FINAL_HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expectHeld(candidate);
    expect(card(candidate)).toContain('Visual decision: MATCH');
  });

  it('preserves a signed final approval rejection rather than admitting the visual match', () => {
    const candidate = row('match', { valuationUse: {
      sourceAdmission: { verification: 'verified', blockerCodes: ['REQUIRED_APPROVAL_MISSING'], approvalFailure: {
        code: 'APPROVAL_TARGET_BINDING_INVALID', plainEnglish: 'the target binding changed', detail: 'Synthetic binding mismatch',
      } }, identityAdmission: { accepted: false }, use: { code: 'REVIEW_REQUIRED', reasonCodes: ['REQUIRED_APPROVAL_MISSING'] },
    } });
    expect(candidateFinalDecision(candidate)).toMatchObject({ code: 'FINAL_ADMISSION_HELD', reason: expect.stringContaining('target binding changed') });
    expectHeld(candidate);
  });

  it('does not retain a primary-use display when final source admission records an economic blocker', () => {
    const candidate = row('match', { valuationUse: { sourceAdmission: { blockerCodes: ['INVALID_PRICE'] },
      use: { code: 'CURRENT_SALES_PRIMARY', reasonCodes: ['INVALID_PRICE'] } } });
    expect(candidateFinalDecision(candidate).code).toBe('FINAL_ADMISSION_HELD');
    expectHeld(candidate);
  });
});
