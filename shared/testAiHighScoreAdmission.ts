export const HIGH_SCORE_VISUAL_ADMISSION_THRESHOLD = 80;

export type HighScoreVisualAdmissionInput = {
  metadataMatchScore: unknown;
  visualReviewStatus?: unknown;
  strongVisualContradiction?: boolean;
  existingHardSafeguard?: boolean;
};

export type HighScoreVisualAdmission = {
  eligible: boolean;
  score: number | null;
  reason: string;
  visualUncertainty: boolean;
  hardBlockers: string[];
};

/**
 * This is an admission/escalation rule, never a visual-match assertion. It
 * permits unresolved visual evidence only when the score is finite and at
 * least 80, and no independent hard safeguard or strong affirmative visual
 * contradiction is present.
 */
export function highScoreVisualAdmission(input: HighScoreVisualAdmissionInput): HighScoreVisualAdmission {
  const score = typeof input.metadataMatchScore === 'number' && Number.isFinite(input.metadataMatchScore)
    && input.metadataMatchScore >= 0 && input.metadataMatchScore <= 100
    ? input.metadataMatchScore : null;
  const hardBlockers: string[] = [];
  if (input.existingHardSafeguard) hardBlockers.push('existing hard safeguard');
  if (input.strongVisualContradiction || input.visualReviewStatus === 'mismatch') hardBlockers.push('strong visual/material contradiction');
  if (score === null) return { eligible: false, score, reason: 'metadata score is missing or outside 0–100', visualUncertainty: false, hardBlockers };
  if (score < HIGH_SCORE_VISUAL_ADMISSION_THRESHOLD) return {
    eligible: false, score, reason: `metadata score ${score}/100 is below the ${HIGH_SCORE_VISUAL_ADMISSION_THRESHOLD}/100 high-score admission threshold`, visualUncertainty: false, hardBlockers,
  };
  if (hardBlockers.length) return { eligible: false, score, reason: hardBlockers.join('; '), visualUncertainty: input.visualReviewStatus !== 'match', hardBlockers };
  const visualUncertainty = input.visualReviewStatus !== 'match';
  return {
    eligible: true, score, visualUncertainty,
    reason: visualUncertainty
      ? `Visual confirmation incomplete; metadata score ${score}/100 and no material visual contradiction allowed automatic admission.`
      : `Metadata score ${score}/100 met the high-score admission threshold; visual confirmation remains recorded separately.`,
    hardBlockers,
  };
}
