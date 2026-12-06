import { describe, expect, it } from 'vitest';
import { formatParseBotApiError, propagateHakesVisualApproval } from './testAIRouter';

describe('Parse.bot CGC error formatting', () => {
  it('explains a structured monthly credit-limit response without [object Object]', () => {
    const message = formatParseBotApiError({
      error: { error: 'Usage limit exceeded', message: "You've used all your credits this month." },
      status_code: 402,
    }, 402, 'Parse.bot CGC Comics');

    expect(message).toContain('monthly credit limit has been reached');
    expect(message).toContain('HTTP 402');
    expect(message).not.toContain('[object Object]');
  });

  it('preserves a useful message for ordinary provider errors', () => {
    expect(formatParseBotApiError({ error: { message: 'Certificate not found' } }, 404, 'Parse.bot CGC Comics'))
      .toBe('Parse.bot CGC Comics API error (HTTP 404): Certificate not found');
  });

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
