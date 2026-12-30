const DISTRIBUTIONS = ['direct', 'newsstand', 'unknown', 'not_applicable'] as const;
const INDICATORS = [
  'uncrossed_upc', 'direct_marked_upc', 'struck_upc', 'art_box', 'blank_box',
  'no_distinct_editions', 'unreadable', 'other',
] as const;

export type ComicDistributionVisualSide = {
  distribution: typeof DISTRIBUTIONS[number];
  indicator: typeof INDICATORS[number];
  observation: string;
};

export type ComicDistributionVisualAssessment = {
  target: ComicDistributionVisualSide;
  candidate: ComicDistributionVisualSide;
};

const SIDE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['distribution', 'indicator', 'observation'],
  properties: {
    distribution: { type: 'string', enum: DISTRIBUTIONS },
    indicator: { type: 'string', enum: INDICATORS },
    observation: { type: 'string', minLength: 1, maxLength: 400, pattern: '\\S' },
  },
} as const;

export const COMIC_DISTRIBUTION_VISUAL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['target', 'candidate'],
  properties: { target: SIDE_SCHEMA, candidate: SIDE_SCHEMA },
} as const;

function isExactRecord(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Object.keys(value);
  return keys.length === fields.length
    && fields.every(field => Object.prototype.hasOwnProperty.call(value, field));
}

function normalizeSide(value: unknown): ComicDistributionVisualSide | undefined {
  if (!isExactRecord(value, ['distribution', 'indicator', 'observation'])) return undefined;
  const { distribution, indicator, observation } = value;
  if (typeof distribution !== 'string' || !DISTRIBUTIONS.some(entry => entry === distribution)
    || typeof indicator !== 'string' || !INDICATORS.some(entry => entry === indicator)
    || typeof observation !== 'string' || observation.length > 400) return undefined;
  const trimmed = observation.trim();
  if (!trimmed) return undefined;
  return {
    distribution: distribution as ComicDistributionVisualSide['distribution'],
    indicator: indicator as ComicDistributionVisualSide['indicator'],
    observation: trimmed,
  };
}

/** Validate the complete pair without parsing prose, coercing values, or filling missing sides. */
export function normalizeComicDistributionVisualAssessment(
  value: unknown,
): ComicDistributionVisualAssessment | undefined {
  if (!isExactRecord(value, ['target', 'candidate'])) return undefined;
  const target = normalizeSide(value.target);
  const candidate = normalizeSide(value.candidate);
  return target && candidate ? { target, candidate } : undefined;
}

/** The model supplies independent concrete observations; only compatible explicit states are usable. */
function isSupportedSide(side: ComicDistributionVisualSide): boolean {
  switch (side.distribution) {
    case 'direct':
      return side.indicator === 'direct_marked_upc' || side.indicator === 'struck_upc'
        || side.indicator === 'art_box' || side.indicator === 'blank_box';
    case 'newsstand':
      return side.indicator === 'uncrossed_upc';
    case 'not_applicable':
      return side.indicator === 'no_distinct_editions';
    default:
      return false;
  }
}

export function comicDistributionVisualStatus(value: unknown): 'match' | 'different' | 'unknown' {
  const assessment = normalizeComicDistributionVisualAssessment(value);
  if (!assessment || !isSupportedSide(assessment.target) || !isSupportedSide(assessment.candidate)) {
    return 'unknown';
  }
  const target = assessment.target.distribution;
  const candidate = assessment.candidate.distribution;
  if (target === candidate) return 'match';
  if (target === 'not_applicable' || candidate === 'not_applicable') return 'unknown';
  return 'different';
}

export const COMIC_DISTRIBUTION_VISUAL_INSTRUCTION = `Independently inspect the actual target cover and actual candidate cover at high detail, especially each cover's distribution box (often lower left). Assess each image separately; never borrow the target's classification, indicator, or observation for the candidate. Record an explicit distribution, a compatible indicator, and a concise concrete visual observation for each side. Do not infer from titles, metadata, seller claims, or text matching.

Cover distribution boxes are not grading-holder, certification, inventory, or tracking barcodes; ignore those unrelated barcodes. On era-appropriate Marvel issues, a normal uncrossed UPC versus a Spider-Man/art logo may identify newsstand versus direct distribution. This is publisher- and era-dependent, not a universal rule: account for publisher, era, and issue exceptions. Later Direct editions can have a UPC explicitly marked "Direct Edition"; classify those as direct_marked_upc, not newsstand. A struck UPC, an art/logo replacement box (including non-Marvel publishers), or a visibly blank direct-edition box can support direct when appropriate. UPC presence alone never universally proves newsstand.

If stock images, ambiguity, low resolution, glare, cropping, or missing/unreadable indicators prevent independent identification, report unknown; a missing box is not a confirmed blank direct box. Use not_applicable/no_distinct_editions only when genuinely known that this issue has no distinct distribution editions, not merely because a box is absent.

Confirmed direct-versus-newsstand opposition is a material distribution-edition difference requiring finalDecision="no_match", never a presentation-only difference. Record distribution differences in visualDifferences with field="comic_distribution_edition". A confirmed compatible pair only supports this visual distribution gate; all other matching gates still apply. Unknown requires finalDecision="inconclusive", never agreement or an invented edition difference. Include the complete pair in visualEvidence.comicDistributionAssessment within the required review, preserving candidateIndex, finalDecision, verdict, confidence, rationale and visualDifferences. Each target/candidate side has distribution, indicator and observation (a nonempty concrete string of at most 400 characters). Exact distribution values: direct, newsstand, unknown, not_applicable. Exact indicator values: uncrossed_upc, direct_marked_upc, struck_upc, art_box, blank_box, no_distinct_editions, unreadable, other.`;
