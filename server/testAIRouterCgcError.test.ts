import { describe, expect, it } from 'vitest';
import { propagateHakesVisualApproval } from './testAIRouter';

describe('Hake’s visual approval safeguards', () => {
  it('propagates a completed Hake’s visual identity match into final approval fields', () => {
    const result = propagateHakesVisualApproval({
      identityMatched: false,
      visualExecution: { state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } },
    });
    expect(result).toMatchObject({ identityMatched: true, visualReviewStatus: 'match', visualExecution: { identity: { result: 'match' } } });
  });

  it.each([
    { visualReviewStatus: 'mismatch', visualExecution: { state: 'completed', identity: { result: 'mismatch', reviewVerdict: 'mismatch' } } },
    { visualReviewStatus: 'unreadable', visualExecution: { state: 'completed', identity: { result: 'manual_unknown', reviewVerdict: 'unreadable' } } },
    { visualReviewStatus: 'not_reviewed', visualExecution: { state: 'unknown', identity: { result: 'manual_unknown' } } },
    { visualExecution: { state: 'completed', hardExclusion: true, identity: { result: 'match', reviewVerdict: 'match' } } },
  ])('does not promote Hake’s unresolved, mismatched, or hard-excluded visual state', (row) => {
    const result = propagateHakesVisualApproval({ identityMatched: false, ...row });
    expect(result.identityMatched).toBe(false);
    expect(result.visualReviewStatus).toBe(row.visualReviewStatus);
  });
});
