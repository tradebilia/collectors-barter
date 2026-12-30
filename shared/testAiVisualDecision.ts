/** One identity decision. Explanatory observations never override this enum. */
export type VisualFinalDecision = 'match' | 'no_match' | 'inconclusive';
// Refresh Comics issue/lot interpretation, preserving unopened certification,
// without changing original facts, deciding visuals, source suffixes or review caps.
export const VISUAL_DECISION_CONTRACT_VERSION = 'visual-final-v32-comics';
export const EBAY_VISUAL_REVIEW_VERSION = `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`;
export const SOLD_COMPS_VISUAL_REVIEW_VERSION = `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8-pokemon-find-v1`;
// Mercari-only Comics title formatting; keep the completed q2 acquisition policy.
export const MERCARI_VISUAL_REVIEW_VERSION = `mercari-v6-single-coin-mint-${VISUAL_DECISION_CONTRACT_VERSION}-pokemon-find-v1-comics-q2-t1`;

export function normalizeVisualFinalDecision(value: unknown): VisualFinalDecision {
  return value === 'match' || value === 'no_match' ? value : 'inconclusive';
}

/** Absence means legacy. Invalid explicit fields fail closed, never fall back to prose.
 * Signed canonical facts may carry only the row field. New receipts bind the
 * decision to their latest actual attempt, never an earlier successful pass.
 */
export function candidateVisualFinalDecision(row: {
  visualReviewFinalDecision?: unknown;
  visualExecution?: unknown;
}): VisualFinalDecision | undefined {
  const execution = row.visualExecution && typeof row.visualExecution === 'object'
    ? row.visualExecution as { state?: unknown; identity?: { finalDecision?: unknown; decidingAttemptOrdinal?: unknown };
      attempts?: Array<{ ordinal?: unknown; outcome?: unknown }> } : undefined;
  const identity = execution?.identity;
  if (identity && Object.prototype.hasOwnProperty.call(identity, 'finalDecision')) {
    const last = Array.isArray(execution?.attempts) ? execution.attempts.at(-1) : undefined;
    if (identity.decidingAttemptOrdinal !== undefined
      && (last?.ordinal !== identity.decidingAttemptOrdinal || last?.outcome !== 'usable_review'
        || execution?.state !== 'completed')) return 'inconclusive';
    return normalizeVisualFinalDecision(identity.finalDecision);
  }
  return Object.prototype.hasOwnProperty.call(row, 'visualReviewFinalDecision')
    ? normalizeVisualFinalDecision(row.visualReviewFinalDecision) : undefined;
}

export function visualDecisionLegacyStatus(decision: VisualFinalDecision): 'match' | 'mismatch' | 'unreadable' {
  return decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable';
}
