export const HIGH_SCORE_VISUAL_ADMISSION_THRESHOLD = 80;

export type HighScoreVisualAdmissionInput = {
  metadataMatchScore: unknown;
  visualReviewStatus?: unknown;
  strongVisualContradiction?: boolean;
  existingHardSafeguard?: boolean;
  /** Exact image-bearing workflows cannot substitute metadata for review. */
  requiredVisualReview?: boolean;
  completedVisualMatch?: boolean;
};

export type HighScoreVisualAdmission = {
  eligible: boolean;
  score: number | null;
  reason: string;
  visualUncertainty: boolean;
  hardBlockers: string[];
};

export type VisualDifferenceOutcome = 'match' | 'no_match' | 'inconclusive';

function differenceRecord(entry: unknown): Record<string, unknown> | undefined {
  return entry && typeof entry === 'object' ? entry as Record<string, unknown> : undefined;
}

function differenceText(difference: Record<string, unknown>): string {
  return `${String(difference.field ?? '')} ${String(difference.targetObservation ?? '')} ${String(difference.candidateObservation ?? '')} ${String(difference.impact ?? '')}`;
}

/** Explicit observations outrank a matching claim elsewhere in the review. */
function hasAffirmativeGradingConflict(target: string, candidate: string): boolean {
  const raw = (value: string) => /\b(?:raw|ungraded|not\s+graded)\b/i.test(value);
  const graded = (value: string) => /\b(?:graded|slab|PSA|BGS|CGC|CBCS|SGC|AFA|PGS)\b/i.test(value);
  if ((raw(target) && graded(candidate) && !raw(candidate))
    || (raw(candidate) && graded(target) && !raw(target))) return true;
  const graders = (value: string) => new Set(value.toUpperCase().match(/\b(?:PSA|BGS|CGC|CBCS|SGC|AFA|PGS)\b/g) ?? []);
  const targetGraders = graders(target);
  const candidateGraders = graders(candidate);
  if (targetGraders.size === 1 && candidateGraders.size === 1
    && !candidateGraders.has([...targetGraders][0])) return true;
  const numericGrade = (value: string) => {
    const match = value.match(/\b(?:PSA|BGS|CGC|CBCS|SGC|AFA|PGS|grade|GEM\s*(?:MT|MINT))\s*(?:grade\s*)?[:=-]?\s*(\d{1,2}(?:\.\d+)?)\b/i);
    return match ? Number(match[1]) : undefined;
  };
  const targetGrade = numericGrade(target);
  const candidateGrade = numericGrade(candidate);
  return targetGrade !== undefined && candidateGrade !== undefined && targetGrade !== candidateGrade;
}

/**
 * Adjudicate all visual-difference rows together. A label row may establish
 * collectible identity and grade agreement while a separate holder row only
 * establishes that both photographs show encapsulated cards. The latter must
 * not be treated as a standalone identity contradiction.
 */
export function adjudicateVisualDifferences(differences: unknown): VisualDifferenceOutcome {
  if (!Array.isArray(differences) || differences.length === 0) return 'inconclusive';
  if (isNonMaterialComicHolderLabelPresentationDifference(differences)) return 'match';
  if (hasStrongVisualContradiction(differences)) return 'no_match';
  return 'inconclusive';
}

/**
 * A signed comic can show the same autograph in a different location or with
 * different ink/appearance because the photos are of different copies. That
 * is specimen-level presentation evidence, not proof of a different signed
 * collectible. Missing, unsigned, or otherwise absent signatures do not
 * qualify for this exception.
 */
export function isNonMaterialComicSignaturePresentationDifference(differences: unknown): boolean {
  if (!Array.isArray(differences)) return false;
  return differences.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const difference = entry as Record<string, unknown>;
    const field = String(difference.field ?? '').toLowerCase();
    if (!/(?:signature|autograph)/.test(field)) return false;
    const target = String(difference.targetObservation ?? '').trim();
    const candidate = String(difference.candidateObservation ?? '').trim();
    if (!target || !candidate) return false;
    const reviewText = `${field} ${target} ${candidate} ${String(difference.impact ?? '')}`;
    const absentSignature = /(?:no\s+(?:corresponding\s+)?signature|unsigned|without\s+(?:a\s+)?signature|signature(?:s)?\s+(?:absent|missing|not\s+visible)|does\s+not\s+show\s+(?:a\s+)?signature)/i;
    if (absentSignature.test(reviewText)) return false;
    return /(?:specimen[- ]level|appearance|placement|ink|autograph[- ]like|presentation|does\s+not\s+change\s+(?:the\s+)?(?:comic\s+)?identity|same\s+collectible)/i.test(reviewText)
      && /(?:signature|autograph)/i.test(target)
      && /(?:signature|autograph)/i.test(candidate);
  });
}

/**
 * A comic can use a different CGC holder/label layout or photographic
 * presentation while retaining the same grader and numeric grade. This is a
 * narrow provider-reconciliation exception; it never covers a designation,
 * signature, printing, or other comic-identity conflict.
 */
export function isNonMaterialComicHolderLabelPresentationDifference(differences: unknown): boolean {
  if (!Array.isArray(differences) || differences.length === 0) return false;
  const records = differences.map(differenceRecord);
  const allReviewText = records.filter(Boolean).map((difference) => differenceText(difference!)).join(' ');
  const aggregateIdentityEvidence = /(?:card|collectible|comic)\s+identity(?:\s+and\s+(?:grade|grader))?\s+(?:correspond|match|agree|is\s+unchanged|is\s+unaffected)/i.test(allReviewText)
    || /(?:same|matching|identical)\s+(?:year|player|card\s+number|details|information|label\s+(?:details|text)).{0,100}\bgrade\b/i.test(allReviewText)
    || /(?:player|card\s+number|grade).{0,80}(?:consistent|match|agree|correspond)/i.test(allReviewText)
    || /(?:both|each|same).{0,60}(?:show|have|are|is).{0,40}(?:PSA|BGS|CGC|CBCS|SGC|graded|grade|grader)/i.test(allReviewText);
  let holderDifferenceFound = false;
  return records.every((difference) => {
    if (!difference) return false;
    const field = String(difference.field ?? '').trim().toLowerCase();
    const target = String(difference.targetObservation ?? '').trim();
    const candidate = String(difference.candidateObservation ?? '').trim();
    const impact = String(difference.impact ?? '').trim();
    if (!target || !candidate || !impact) return false;
    if (hasAffirmativeGradingConflict(target, candidate)) return false;
    const reviewText = differenceText(difference);
    const presentationOnly = /(?:non[- ]material|soft|presentation|layout|appearance|framing|readab|design variation|minor label[- ](?:description|text|wording)|label\s+text\s+(?:differs?|difference)(?:\s+in\s+detail)?|(?:extra|additional)\s+descriptive\s+text|non[- ]conflicting\s+(?:descriptive\s+)?label\s+detail|additional\s+set\s+wording)/i.test(reviewText);
    const negatedIdentity = /(?:does\s+not\s+(?:affect|change|conflict\s+with)|(?:not|no)\s+(?:a\s+)?(?:collectible|comic|card)\s+identity\s+(?:difference|conflict)|no\s+(?:collectible|comic)\s+identity|no\s+(?:conflicting\s+)?(?:card|collectible|comic)\s+identity(?:\s+or\s+grade)?|no\s+conflict\s+with\s+(?:the\s+)?(?:visible\s+)?(?:card|collectible|comic)\s+identity|identity\s+(?:is\s+)?(?:unchanged|unaffected))/i.test(reviewText);
    const identityCorresponds = /(?:card|collectible|comic)\s+identity(?:\s+and\s+(?:grade|grader))?\s+(?:correspond|match|agree|is\s+unchanged)/i.test(reviewText)
      || /(?:visible\s+)?(?:card|collectible|comic)(?:\s+and\s+its)?\s+identity\s+(?:correspond|match|agree|is\s+unchanged)/i.test(reviewText);
    const sportsCardCoreLabelMatch = /(?:grading\s+label|label\s+text|label\s+details?)/i.test(field)
      && sameSportsCardCoreLabelIdentity(target, candidate);
    const materialIdentityLanguage = !sportsCardCoreLabelMatch && (/(?:designation|signature|autograph|signed|printing|edition|issue|different collectible|grade\s+(?:differs?|mismatch)|grader\s+(?:differs?|mismatch))/i.test(reviewText)
      || (/material\s+identity/i.test(reviewText) && !negatedIdentity));
    const holderField = /(?:holder|label|slab|hologram|presentation|readability)/i.test(field);
    if (!holderField) return presentationOnly && !materialIdentityLanguage;
    holderDifferenceFound = true;
    const sameGradeAndGrader = aggregateIdentityEvidence
      || /(?:grade|grader|grading company).{0,80}(?:match|same|consistent|identical|agree|correspond)/i.test(reviewText)
      || /(?:both|each|same).{0,40}(?:show|have|are|is).{0,30}(?:visible|shown)?\s*(?:[A-Z]{2,8}\s+)?slabs?/i.test(reviewText)
      || /(?:both|each|same).{0,40}(?:show|have|are|is).{0,30}(?:graded|grade|grader)/i.test(reviewText);
    const colors = (value: string) => {
      const found = value.toLowerCase().match(/\b(?:blue|yellow|purple|red|green|orange|pink|black|white)\b/g) ?? [];
      const chromatic = found.filter(color => color !== 'black' && color !== 'white');
      return new Set(chromatic.length ? chromatic : found);
    };
    const targetColors = colors(target);
    const candidateColors = colors(candidate);
    const sameLabelColorFamily = targetColors.size > 0 && candidateColors.size > 0
      && targetColors.size === candidateColors.size
      && [...targetColors].every((color) => candidateColors.has(color));
    const clearHolder = (value: string) => /\b(?:clear|transparent|colorless|uncolored)\b/i.test(value);
    // Clear plastic may change holder appearance, never a label designation.
    const clearVersusColorPresentation = !/\blabel\b/i.test(reviewText)
      && ((clearHolder(target) && candidateColors.size > 0) || (clearHolder(candidate) && targetColors.size > 0));
    const differentLabelColor = targetColors.size > 0 && candidateColors.size > 0 && !sameLabelColorFamily;
    const materialLabelColorDifference = differentLabelColor && !clearVersusColorPresentation;
    const sameColorPresentation = (sameLabelColorFamily || clearVersusColorPresentation) && /(?:holder|label|slab|presentation|layout|appearance)/i.test(reviewText);
    return (presentationOnly || sportsCardCoreLabelMatch || sameColorPresentation) && (sameGradeAndGrader || identityCorresponds || negatedIdentity || sportsCardCoreLabelMatch || sameColorPresentation)
      && !materialLabelColorDifference && !materialIdentityLanguage;
  }) && holderDifferenceFound;
}

/**
 * Some Sports Card vision passes call an added holder-label descriptor a
 * "material grading label conflict" even when the collectible anchors match.
 * Require the same year, card number, and at least two meaningful identity
 * words before treating that wording as non-material label presentation.
 */
function sameSportsCardCoreLabelIdentity(target: string, candidate: string): boolean {
  const year = target.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const candidateYear = candidate.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const candidateClaimsSameIdentity = /same\s+(?:(?:card|collectible)\s+)?identity(?:\s+and\s+(?:the\s+)?)?grade/i.test(candidate)
    || /same\s+information\b.{0,100}(?:also|additionally|plus)\s+(?:includes?|contains?)/i.test(candidate)
    || /same\s+(?:(?:card|label)\s+)?details(?:\s+and\s+(?:the\s+)?)?grade/i.test(candidate)
    || /same\s+(?:(?:card|label)\s+)?details.{0,100}(?:also|additionally|plus)\s+(?:includes?|contains?)/i.test(candidate)
    || /same\s+(?:(?:card|label)\s+)?details\s+and\s+adds?\b/i.test(candidate)
    || /same\s+year\s*,?\s*player\s*,?\s*card\s+number\s*,?\s*and\s+grade/i.test(candidate)
    || /(?:same|matching|identical)\s+(?:details|information|label\s+(?:details|text))\b.{0,80}\bgrade\b/i.test(candidate);
  const candidateAddsDescriptorLine = /(?:also|additionally|plus)\s+(?:includes?|contains?)\b/i.test(candidate)
    || /same\s+(?:(?:card|label)\s+)?details\s+and\s+adds?\b/i.test(candidate)
    || /(?:additional|extra|added|different|larger|smaller|new)\b.{0,100}(?:line|descriptor|text|wording|detail|label)/i.test(candidate)
    || /(?:line|descriptor|text|wording|detail|label).{0,100}(?:additional|extra|added|different|larger|smaller|new)\b/i.test(candidate)
    || /(?:also|additionally|plus|with)\b.{0,100}\b(?:line|descriptor|text|wording|detail|label)\b/i.test(candidate);
  if (!year || (candidateYear && year !== candidateYear && !(candidateClaimsSameIdentity && candidateAddsDescriptorLine))) return false;
  const cardNumber = target.match(/(?:#|card\s*(?:no\.?|number)?\s*)\d{1,5}\b/i)?.[0].match(/\d{1,5}/)?.[0];
  const candidateCardNumber = candidate.match(/(?:#|card\s*(?:no\.?|number)?\s*)\d{1,5}\b/i)?.[0].match(/\d{1,5}/)?.[0];
  if (!cardNumber || (candidateCardNumber && cardNumber !== candidateCardNumber)) return false;
  const stopWords = new Set(['card', 'label', 'same', 'details', 'detail', 'grade', 'graded', 'grading', 'gem', 'mint', 'shows', 'includes', 'include', 'line', 'text', 'target', 'candidate', 'plus', 'additional', 'number']);
  const words = (value: string) => new Set((value.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(word => !stopWords.has(word)));
  const targetWords = words(target);
  const candidateWords = words(candidate);
  const overlap = [...targetWords].filter(word => candidateWords.has(word));
  const candidateClaimsSameDetails = candidateClaimsSameIdentity
    || /same\s+(?:(?:card|label)\s+)?details(?:\s+and\s+(?:the\s+)?)?grade|same\s+(?:year|set|player|number|grade)/i.test(candidate);
  const targetHasCoreWords = targetWords.size >= 2;
  return (overlap.length >= 2 || (candidateClaimsSameDetails && targetHasCoreWords))
    && !/(?:different\s+(?:card|collectible|identity)|identity\s+(?:differs?|mismatch)|does\s+not\s+match)/i.test(`${target} ${candidate}`);
}

/**
 * Graded-card holder and label presentation can vary between photographs while
 * the grader, numeric grade, and collectible identity remain the same. Keep
 * this category-neutral alias because the same evidence shape is used for
 * sports cards as well as comics.
 */
export function isNonMaterialGradedHolderPresentationDifference(differences: unknown): boolean {
  return isNonMaterialComicHolderLabelPresentationDifference(differences);
}

/**
 * A raw comic may be photographed inside a clear protective bag or sleeve in
 * one listing and outside that sleeve in another. That is packaging
 * presentation, not a graded holder or a different comic identity.
 */
export function isNonMaterialComicProtectiveSleeveDifference(differences: unknown): boolean {
  if (!Array.isArray(differences) || differences.length === 0) return false;
  return differences.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const difference = entry as Record<string, unknown>;
    const field = String(difference.field ?? '').trim().toLowerCase();
    const target = String(difference.targetObservation ?? '').trim();
    const candidate = String(difference.candidateObservation ?? '').trim();
    const impact = String(difference.impact ?? '').trim();
    const reviewText = `${field} ${target} ${candidate} ${impact}`;
    if (!/(?:packaging|sleeve|bag|protector|protective plastic)/i.test(reviewText)) return false;
    if (!/(?:comic|comic book)/i.test(reviewText)) return false;
    if (/(?:slab|rigid case|hard case|grading label|graded holder|encapsulated|graded|numeric grade|grader)/i.test(reviewText)) return false;
    return /(?:presentation|protective|sleeve|bag|plastic|identity is unchanged|does not affect .*identity|raw|ungraded|no sleeve)/i.test(reviewText);
  });
}

/**
 * A clear or rigid enclosure is not automatically a grading slab for a comic.
 * The identifying graded signal is the visible grader label at the top. When
 * the visual review explicitly records that the holder has no visible grader
 * label/grade, treat the enclosure as raw protective presentation instead of
 * a graded-versus-raw identity conflict.
 */
export function isNonMaterialComicUnlabeledClearHolderDifference(differences: unknown): boolean {
  if (!Array.isArray(differences) || differences.length === 0) return false;
  return differences.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const difference = entry as Record<string, unknown>;
    const field = String(difference.field ?? '').trim().toLowerCase();
    const target = String(difference.targetObservation ?? '').trim();
    const candidate = String(difference.candidateObservation ?? '').trim();
    const impact = String(difference.impact ?? '').trim();
    const reviewText = `${field} ${target} ${candidate} ${impact}`;
    if (!/(?:comic|comic book)/i.test(reviewText)) return false;
    if (!/(?:clear|transparent|rigid|hard)\s+(?:plastic\s+)?(?:holder|case|enclosure)|(?:holder|case|enclosure)[\s\S]{0,32}(?:clear|transparent|rigid|hard)/i.test(reviewText)) return false;
    if (!/(?:no|without|absent|missing|not visible|not present|cannot see)\s+(?:a\s+)?(?:visible\s+)?(?:grader|grading)\s+label|(?:grader|grading)\s+label[\s\S]{0,24}(?:absent|missing|not visible|not present)/i.test(reviewText)) return false;
    if (/(?:readable|visible)\s+(?:grader|grading)\s+label|(?:PSA|CGC|CBCS|PGS|CBCP|BGS|AFA|SGC)\s+\d{1,3}(?:\.\d+)?/i.test(reviewText)) return false;
    return /(?:protective|raw|ungraded|not graded|no grade|presentation|enclosure|holder)/i.test(reviewText);
  });
}

/**
 * Strong visual differences must not be bypassed by the metadata-score
 * exception. Certification/serial/barcode/QR values identify individual
 * specimens and are expected to differ between genuine copies; label
 * designations and signature state identify a different collectible.
 */
export function hasStrongVisualContradiction(differences: unknown): boolean {
  if (!Array.isArray(differences)) return false;
  if (isNonMaterialComicHolderLabelPresentationDifference(differences)) return false;
  return differences.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const difference = entry as Record<string, unknown>;
    const field = String(difference.field ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const target = String(difference.targetObservation ?? '').trim();
    const candidate = String(difference.candidateObservation ?? '').trim();
    const impact = String(difference.impact ?? '');
    if (!target || !candidate || target.toLowerCase() === candidate.toLowerCase()) return false;
    if (hasAffirmativeGradingConflict(target, candidate)) return true;
    if (isNonMaterialComicSignaturePresentationDifference([difference])) return false;
    if (isNonMaterialComicHolderLabelPresentationDifference([difference])) return false;
    if (isNonMaterialComicProtectiveSleeveDifference([difference])) return false;
    if (isNonMaterialComicUnlabeledClearHolderDifference([difference])) return false;
    if (/(?:graded holder|rigid graded holder|candidate is graded).*(?:raw|ungraded)/i.test(`${target} ${candidate} ${impact}`)
      || /(?:raw|ungraded).*(?:graded holder|rigid graded holder|candidate is graded)/i.test(`${target} ${candidate} ${impact}`)) return true;
    const materialField = /(?:label|designation|signature|signatures|signed|autograph|grader|grading|edition|printing|pressing)/.test(field);
    const reviewText = `${field} ${target} ${candidate} ${impact}`;
    // A reviewer may notice a different label layout or holder presentation
    // while explicitly confirming that the grader and numeric grade match.
    // That is the same collectible identity, not a label-designation conflict.
    // Require both signals so a real yellow-vs-blue designation or signed-vs-
    // unsigned conflict remains blocking.
    const readabilityOnly = /(?:readab|legib|fine print|small|large|clear(?:ly)? readable|difficult to read)/i.test(field + ' ' + reviewText)
      && /(?:no conflicting? (?:grade|grader)|no (?:conflicting|material) (?:grade|grader)|grade(?:r)? conflict(?:ing)? not observed|no conflict(?:ing)? (?:grade|grader))/i.test(reviewText);
    const explicitMaterialConflict = /(?:signature series|universal grade|designation differs|designation conflict|grading company differs|grade differs|material identity|signed[- ]copy|no signature|unsigned|high:|hard conflict|mismatch|rigid.{0,40}graded holder|graded holder.{0,40}raw|candidate is graded.{0,40}target is raw)/i.test(reviewText)
      && !(readabilityOnly && /signature series/i.test(reviewText) && !/(?:designation differs|designation conflict|universal grade)/i.test(reviewText));
    const negatedIdentity = /no\s+(?:conflicting\s+)?(?:card|collectible|comic)\s+identity(?:\s+or\s+grade)?/i.test(reviewText);
    const sameIdentityPresentation = !explicitMaterialConflict
      && (readabilityOnly || /(?:soft|presentation|layout|holder[ -]?label|label style|appearance|minor label[- ]text difference|(?:extra|additional) descriptive text)/i.test(reviewText))
      && (readabilityOnly || negatedIdentity
        || /(?:grader|grading company|numeric grade|grade).{0,60}(?:match|same|consistent|identical|agree)/i.test(reviewText)
        || /(?:visible|collectible|card|comic)\s+(?:card\s+)?(?:and\s+its\s+)?identity\s+(?:correspond|match|agree|is\s+unchanged)/i.test(reviewText)
        || /no\s+(?:apparent\s+)?identity\s+difference/i.test(reviewText));
    if (sameIdentityPresentation) return false;
    // The visual reviewer emits structured impacts such as
    // "material identity difference", rendered-review wording such as
    // "High: candidate does not match ...", and concise field explanations
    // such as "The grading designation differs" or "signed-copy attribute is
    // absent". Explicit disagreement on a grading or signature field is
    // blocking even if a provider omits the short impact explanation; these
    // are material identity facts, not presentation-only differences.
    if (/(?:serial|barcode|qr|tracking|certification|certificate|cert)_?(?:id|number)?/.test(field)
      && !/(?:label|designation|signature|autograph)/.test(field)) return false;
    if (materialField) return true;
    if (!/(?:high|major|material|hard|mandatory|conflict|mismatch|differs|absent)/i.test(impact)) return false;
    return /(?:grade|holder|slab|raw|identity|artwork|cover|edition|variant|form|packaging)/.test(field);
  });
}

/**
 * This is an admission/escalation rule, never a visual-match assertion. It
 * permits legacy/nonvisual compatibility only when the score is finite and at
 * least 80, and no independent hard safeguard or strong affirmative visual
 * contradiction is present. Required visual review must already be confirmed;
 * neither an image reference nor a public match flag is completion evidence.
 */
export function highScoreVisualAdmission(input: HighScoreVisualAdmissionInput): HighScoreVisualAdmission {
  const score = typeof input.metadataMatchScore === 'number' && Number.isFinite(input.metadataMatchScore)
    && input.metadataMatchScore >= 0 && input.metadataMatchScore <= 100
    ? input.metadataMatchScore : null;
  const hardBlockers: string[] = [];
  if (input.existingHardSafeguard) hardBlockers.push('existing hard safeguard');
  if (input.strongVisualContradiction || input.visualReviewStatus === 'mismatch') hardBlockers.push('strong visual/material contradiction');
  if (input.requiredVisualReview && !input.completedVisualMatch) hardBlockers.push('required visual review has no completed usable match');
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
