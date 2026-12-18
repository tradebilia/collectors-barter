import { collectOriginalMetadataObservations, meaningfulMetadataText, readMetadataValue, STRUCTURED_GRADE_ALIASES } from './testAiMetadataValues';
import { stampCertificateMetadataFieldText, stampCertificateMetadataText } from './testAiStampCertificateDate';

export type ComparableGradeOptions = { allowBareNumeric?: boolean; category?: string; grader?: string };
export type ComparableGrade = {
  numeric: string;
  designation: string | null;
  plus: boolean;
  qualifiers: string[];
  /** An explicitly missing/unreadable qualifier cannot establish agreement. */
  qualifierUncertain: boolean;
};
export type GradeComparison = 'match' | 'different' | 'unknown';
export type SourceTitleGrade = { grade: string; grader: string | null; comparable: ComparableGrade };

type SportsCardTitleContext = {
  /** Structured-grade fallback must not acquire title-only identifier certainty. */
  allowTerminalNumericIdentifier?: boolean;
  /** Authentication wording may separate title subjects, never structured grade syntax. */
  allowAutographAuthentication?: boolean;
};
type SourceTitleGradeOptions = Pick<ComparableGradeOptions, 'category' | 'grader'> & SportsCardTitleContext;

const GRADERS = 'PSA|AFA|CGC|CBCS|BGS|BVG|BCCG|SGC|PCGS|NGC|WATA|VGA|HGA|CSG|ISA|GMA|PSE|ASG|PMG|ICG|ANACS|AMG';
const DESIGNATIONS = 'EX[- ]?MT|NM[- ]?MT|GEM[- ]?MT|MS|PR|PF|SP|AU|AG|PO|FR|VG|VF|XF|EF|EX|NM|MT|FN|FA|G|F';
const QUALIFIERS = 'DCAM|DMPL|DPL|CAM|PL|RD|RB|BN|OC|MC|ST|PD|MK|OF|NQ|EPQ|PPQ|FH|FBL|FB|FS|FT|SMS|STAR|CAC';
const SOFT_SUFFIX = 'A\\+{0,3}';
const UNCERTAIN = 'UNKNOWN|UNREADABLE|UNSPECIFIED|N\\s*\\/\\s*A|\\?';
const GRADE_TOKEN = `(?:(?:${DESIGNATIONS})\\s*)?\\d{1,3}(?:\\.\\d+)?\\+?`;
const SUFFIX_TOKEN = `(?:${QUALIFIERS}|${SOFT_SUFFIX}|${UNCERTAIN})`;
const SUFFIX_SEPARATOR = '(?:\\s*[-/,]\\s*|\\s+|\\s*\\(\\s*|(?=[A-Z?]))';
const GRADE_OBSERVATION = `${GRADE_TOKEN}(?:${SUFFIX_SEPARATOR}${SUFFIX_TOKEN}(?![A-Z+])\\s*\\)?)*`;
/** Shared bounded syntax for title readers; not a bare-number/query parser. */
export const TITLE_GRADE_OBSERVATION_PATTERN = GRADE_OBSERVATION;

// Vintage-toy titles sometimes place a condition range before the actual
// numeric grade, for example `AFA NM+/MT 90`. The slash distinguishes this
// form from the established designation-plus-grade form such as `AFA NM 80`.
const SLASH_CONDITION_PREFIX = '(?:EX|EF|XF|NM|MT|FN|VG|G)(?:\\+{0,3})';
const SLASH_CONDITION_GRADE = `(?:${SLASH_CONDITION_PREFIX}\\s*/\\s*)+${SLASH_CONDITION_PREFIX}\\s*((?:[QC]\\s*)?\\d{1,3}(?:\\.\\d+)?\\+?)`;

export function hasExcludedSourceTitleGradeClaim(title: string): boolean {
  return /\b(?:raw|ungraded|not\s+(?:professionally\s+)?graded|not\s+certified|no\s+grade|grade\s+(?:unknown|unreadable)|(?:PSA|CGC|BGS|PCGS|NGC|WATA|VGA)\s+(?:style|like|candidate|ready))\b/i.test(title)
    || new RegExp(`\\b(?:not|no|non|without)\\s+(?:an?\\s+)?(?:${GRADERS})(?=\\b|\\d)`, 'i').test(title);
}

function isVideoGames(category = ''): boolean {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'videogames';
}
function isVintageToys(category = ''): boolean {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'vintagetoys';
}
function isSportsCards(category = ''): boolean {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'sportscards';
}

/** Canonical decimal strings avoid rounding or IEEE-754 equality collapse. */
function canonicalDecimal(value: string): string | null {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [integer, fraction = ''] = value.split('.');
  const whole = integer.replace(/^0+(?=\d)/, '');
  const decimal = fraction.replace(/0+$/, '');
  if (!/[1-9]/.test(whole + decimal)) return null;
  return decimal ? `${whole}.${decimal}` : whole;
}

function stripPresentationNote(value: string): string {
  // Only our existing presentation suffixes, not meaningful grade parentheses.
  return value.replace(/\s*\((?:inferred from title|detected in title|from title)\)\s*$/i, '').trim();
}

function parseObservedGrade(value: string, options: ComparableGradeOptions): ComparableGrade | null {
  let observed = stripPresentationNote(value).toUpperCase().trim();
  observed = observed.replace(/^\(\s*([^()]*)\s*\)$/, '$1').trim();
  const match = observed.match(new RegExp(`^(?:(${DESIGNATIONS})\\s*)?(\\d+(?:\\.\\d+)?)(\\+?)(.*)$`, 'i'));
  if (!match) return null;
  const numeric = canonicalDecimal(match[2]);
  if (!numeric) return null;
  // All supported grading systems use a 0–100 scale in this application.
  // Values such as 198 are provider/transport noise, never valid grades.
  const numericValue = Number(numeric);
  if (!Number.isFinite(numericValue) || numericValue <= 0 || numericValue > 100) return null;
  const designation = match[1]?.toUpperCase().replace(/[\s-]+/g, '') ?? null;
  let tail = match[4].trim();
  // Vintage-toy AFA listings may append `Y-EX+` after the numeric grade.
  // This bounded label is a condition descriptor, not a second grade or a
  // recognized certification qualifier. Preserve the numeric fact while
  // leaving all other unknown suffixes rejected below.
  if (isVintageToys(options.category) && /^Y[-\s]*(?:EX|EF|XF|NM|MT)\+?$/i.test(tail)) tail = '';
  if (/^\+/.test(tail)) return null; // Numeric '++' is not a known grade fact.
  const qualifiers: string[] = [];
  let qualifierUncertain = false;
  const tokens = tail.replace(/N\s*\/\s*A/g, 'NA').replace(/[(),/;-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (new RegExp(`^(?:${QUALIFIERS})$`, 'i').test(token)) qualifiers.push(token);
    else if (/^A\+{0,3}$/.test(token)) {
      if (!isVideoGames(options.category)) qualifiers.push(token);
    } else if (/^(?:UNKNOWN|UNREADABLE|UNSPECIFIED|N\/A|NA|\?)$/.test(token)) qualifierUncertain = true;
    else return null; // Do not silently discard an unreadable or unknown suffix.
  }
  return { numeric, designation, plus: match[3] === '+', qualifiers: [...new Set(qualifiers)].sort(), qualifierUncertain };
}

/**
 * Title channel only. Recognized grader/labeled/designation/parenthesized
 * grade syntax is required; arbitrary years, issue numbers and negated grade
 * claims are not evidence. Retain independent claims even without a winner.
 */
export function readSourceGradeClaimsFromTitle(value: unknown, options: SourceTitleGradeOptions = {}): SourceTitleGrade[] {
  if (isSportsCards(options.category)) {
    if (typeof value === 'string' && hasExcludedSourceTitleGradeClaim(value)) return [];
    return readSportsCardGradeObservationsFromTitle(value, options.grader, options)
      .filter(observation => observation.subject === 'card' && observation.comparable !== null)
      .map(observation => ({ grade: observation.grade, grader: observation.grader, comparable: observation.comparable! }));
  }
  const title = stampCertificateMetadataText(stripPresentationNote(meaningfulMetadataText(value)), options.category ?? '');
  if (!title || hasExcludedSourceTitleGradeClaim(title)) return [];
  const claims: SourceTitleGrade[] = [];
  if (isVintageToys(options.category)) {
    const conditionPattern = new RegExp(`\\b(${GRADERS})(?=\\b|\\d)\\s*[:=-]?\\s*(?:graded\\s*)?(?:grade\\s*[:=-]?\\s*)?${SLASH_CONDITION_GRADE}(?![\\d.+])`, 'gi');
    for (const match of title.matchAll(conditionPattern)) {
      const before = title.slice(Math.max(0, (match.index ?? 0) - 32), match.index).trim();
      if (/\b(?:not|non|no|without|fake|faux|replica|reproduction|raw|ungraded)(?:[-\s]+(?:a|an|by|for|grade|graded))?[-\s]*$/i.test(before)) continue;
      const grade = match[2].trim();
      const comparable = parseObservedGrade(grade, options);
      if (!comparable) continue;
      const after = title[(match.index ?? 0) + match[0].length] ?? '';
      if (/[A-Za-z0-9_+]/.test(after) && !/\s$/.test(match[0])) continue;
      claims.push({ grade, grader: match[1].toUpperCase(), comparable });
    }
  }
  const patterns = [
    new RegExp(`\\b(${GRADERS})(?=\\b|\\d)\\s*[:=-]?\\s*(?:graded\\s*)?(?:grade\\s*[:=-]?\\s*)?\\(?\\s*((?:[QC]\\s*)?${GRADE_OBSERVATION})(?![\\d.+])`, 'gi'),
    new RegExp(`\\b(?:grade|graded|score|rating)\\b\\s*(?:(?:is|of)\\s*)?[:=-]?\\s*\\(?\\s*(${GRADE_OBSERVATION})(?![\\d.+])`, 'gi'),
    new RegExp(`\\b((?:${DESIGNATIONS})\\s*\\d{1,3}(?:\\.\\d+)?\\+?(?:${SUFFIX_SEPARATOR}${SUFFIX_TOKEN}(?![A-Z+])\\s*\\)?)*)(?![\\d.+])`, 'gi'),
  ];
  for (const [index, pattern] of patterns.entries()) {
    for (const match of title.matchAll(pattern)) {
      const before = title.slice(Math.max(0, (match.index ?? 0) - 32), match.index).trim();
      if (/\b(?:not|non|no|without|fake|faux|replica|reproduction|raw|ungraded)(?:[-\s]+(?:a|an|by|for|grade|graded))?[-\s]*$/i.test(before)) continue;
      if (index === 2 && new RegExp(`\\b(?:${GRADERS})\\s+(?:${SLASH_CONDITION_PREFIX})\\s*/\\s*$`, 'i').test(before)) continue;
      // `CGC Graded 9.6 A+` can match twice: once as the grader-owned
      // `CGC 9.6` claim and again as an unlabeled `Graded 9.6 A+` claim.
      // The second match is presentation noise from the same grader, not a
      // contradictory second grade. Keep the authoritative grader-bound claim.
      if (index === 1 && new RegExp(`(?:${GRADERS})\\s*$`, 'i').test(before)) continue;
      let grade = (index === 0 ? match[2] : match[1]).trim();
      // Vintage Toy generation codes (G1, G2, …) are not independent grade
      // observations. A grader/labeled G grade remains evidence via patterns
      // 0/1; only the unlabelled designation scan is context-sensitive.
      if (index === 2 && /^G\d+$/i.test(grade)
        && (options.category ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '') === 'vintagetoys') continue;
      // Existing AFA Vintage Toys Q/C labels are numeric grade prefixes, not
      // Coin strike designations. Preserve every qualifier/plus and deny this
      // alias outside the original grader/category contract.
      if (/^[QC]\s*\d/i.test(grade)) {
        if (index !== 0 || match[1].toUpperCase() !== 'AFA'
          || (options.category ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '') !== 'vintagetoys') continue;
        grade = grade.replace(/^[QC]\s*/i, '');
      }
      // CGC numeric grades do not use the A/A+/A++ soft suffix used by some
      // game-title conventions. Treat that stray title letter as listing
      // noise so `CGC 8 A` becomes the comparable numeric grade `8`.
      if (index === 0 && match[1].toUpperCase() === 'CGC') {
        grade = grade.replace(/\s+A\+{0,3}(?=\s|$)/gi, '').trim();
      }

      // A grader-level opening parenthesis is outside the captured grade.
      // Remove only unmatched outer closing parentheses, not (OC)/(PL).
      while (grade.endsWith(')') && (grade.match(/\)/g)?.length ?? 0) > (grade.match(/\(/g)?.length ?? 0)) grade = grade.slice(0, -1).trim();
      const comparable = parseObservedGrade(grade, options);
      if (!comparable) continue;
      // Prefix recognition alone must not consume model-code fragments.
      const after = title[(match.index ?? 0) + match[0].length] ?? '';
      if (/[A-Za-z0-9_+]/.test(after) && !/\s$/.test(match[0])) continue;
      const following = title.slice((match.index ?? 0) + match[0].length);
      if (/^\s*(?:grade\s+)?qualifiers?\s*[:=-]?\s*(?:unknown|unreadable|unspecified|\?)/i.test(following)) comparable.qualifierUncertain = true;
      // A directly attached parenthesis not consumed by the known suffix
      // grammar is uncertainty, not permission to confirm the numeric prefix.
      // Grader-level closing parentheses and ordinary title words are exempt.
      if (/^\s*[-]\s*[A-Z?]/i.test(following) || /^\s*\(/.test(following)) comparable.qualifierUncertain = true;
      if ((grade.match(/\(/g)?.length ?? 0) > (grade.match(/\)/g)?.length ?? 0)) comparable.qualifierUncertain = true;
      claims.push({ grade, grader: index === 0 ? match[1].toUpperCase() : null, comparable });
    }
  }
  return claims;
}

/** Multiple incompatible or incomplete claims cannot select an aggregate grade. */
export function parseSourceGradeFromTitle(value: unknown, options: SourceTitleGradeOptions = {}): SourceTitleGrade | null {
  if (isSportsCards(options.category)) {
    const observations = readSportsCardGradeObservationsFromTitle(value, options.grader, options);
    if (observations.some(observation => observation.subject === 'unknown'
      || observation.subject === 'card' && observation.comparable === null)) return null;
  }
  const claims = readSourceGradeClaimsFromTitle(value, options);
  if (!claims.length) return null;
  const first = claims[0];
  // No first-claim winner when another claim is incompatible or incomplete.
  if (claims.slice(1).some(claim => compareParsedGrades(first.comparable, claim.comparable) !== 'match')) return null;
  return first;
}

/** Bare numbers are allowed only by an explicit structured-field caller. */
export function parseComparableGrade(value: unknown, options: ComparableGradeOptions = {}): ComparableGrade | null {
  const text = stampCertificateMetadataFieldText(stripPresentationNote(meaningfulMetadataText(value)), options.category ?? '', 'grade');
  if (!text || /\b(?:raw|ungraded|not\s+graded)\b/i.test(text)) return null;
  if (isSportsCards(options.category)) {
    if (options.allowBareNumeric) {
      const observed = sportsCardComparable(text, options.grader ?? null).comparable;
      if (observed) return observed;
    }
    return parseSourceGradeFromTitle(text, { category: options.category, grader: options.grader,
      allowTerminalNumericIdentifier: false, allowAutographAuthentication: false })?.comparable ?? null;
  }
  const parsed = parseObservedGrade(text, options);
  if (parsed && (options.allowBareNumeric || parsed.designation || /^\s*\(/.test(text))) return parsed;
  if (new RegExp(`^\\s*\\(?\\s*(?:(?:${DESIGNATIONS})\\s*)?\\d`, 'i').test(text)) return null;
  return parseSourceGradeFromTitle(text, { category: options.category, grader: options.grader })?.comparable ?? null;
}

function comparableObject(value: unknown): value is ComparableGrade {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const grade = value as Partial<ComparableGrade>;
  return typeof grade.numeric === 'string' && canonicalDecimal(grade.numeric) !== null
    && (grade.designation === null || typeof grade.designation === 'string')
    && typeof grade.plus === 'boolean' && Array.isArray(grade.qualifiers)
    && typeof grade.qualifierUncertain === 'boolean'
    && grade.qualifiers.every(qualifier => typeof qualifier === 'string');
}

function compareParsedGrades(left: ComparableGrade, right: ComparableGrade): GradeComparison {
  if (canonicalDecimal(left.numeric) !== canonicalDecimal(right.numeric) || left.plus !== right.plus) return 'different';
  if (left.designation && right.designation && left.designation !== right.designation) return 'different';
  const a = [...new Set(left.qualifiers)].sort();
  const b = [...new Set(right.qualifiers)].sort();
  if (a.length && b.length && a.join('|') !== b.join('|')) {
    const onlyLeft = a.filter(qualifier => !b.includes(qualifier));
    const onlyRight = b.filter(qualifier => !a.includes(qualifier));
    return onlyLeft.length && onlyRight.length ? 'different' : 'unknown';
  }
  if (left.qualifierUncertain || right.qualifierUncertain || Boolean(left.designation) !== Boolean(right.designation)
    || Boolean(a.length) !== Boolean(b.length)) return 'unknown';
  return 'match';
}

/** No grade rounding, grader-family inference, query rewriting or authority. */
export function compareComparableGrades(left: unknown, right: unknown, options: ComparableGradeOptions = {}): GradeComparison {
  const a = comparableObject(left) ? left : parseComparableGrade(left, options);
  const b = comparableObject(right) ? right : parseComparableGrade(right, options);
  return a && b ? compareParsedGrades(a, b) : 'unknown';
}

/**
 * Pure flat-record reader for the existing structured grade conflict branch.
 * Inspect every known alias; ordered primary display values are not authority
 * to erase another alias. Null means no known difference, never confirmation.
 * Project known provider wrappers first when the supplied record is not flat.
 */
export function findStructuredGradeConflict(
  targetGrade: unknown,
  structuredMetadata: unknown,
  options: Pick<ComparableGradeOptions, 'category'> = {},
): string | null {
  if (isSportsCards(options.category)) {
    const assessment = assessSportsCardGrade(structuredMetadata);
    return assessment.observations.find(observation => observation.subject === 'card' && observation.comparable
      && compareComparableGrades(targetGrade, observation.comparable, { allowBareNumeric: true, category: options.category }) === 'different')?.grade ?? null;
  }
  for (const alias of STRUCTURED_GRADE_ALIASES) {
    const observed = readMetadataValue(structuredMetadata, [alias]);
    if (observed && compareComparableGrades(targetGrade, observed, { allowBareNumeric: true, category: options.category }) === 'different') return observed;
  }
  return null;
}

export type SportsCardGradeObservation = {
  grade: string;
  grader: string | null;
  subject: 'card' | 'autograph' | 'unknown';
  comparable: ComparableGrade | null;
  descriptiveLabel: string | null;
  sourceChannel: 'title' | 'structured';
  physicalPath: string;
  raw: string;
  start?: number;
  end?: number;
};
export type SportsCardGradeAssessment = {
  state: 'known' | 'unknown' | 'conflicted';
  grade: string | null;
  comparable: ComparableGrade | null;
  observations: SportsCardGradeObservation[];
  witness?: SportsCardGradeObservation;
  truncated: boolean;
};

// A grading-system definition, never a list of audited titles or target grades.
const PSA_DESCRIPTIONS: Record<string, string> = {
  GEMMT: '10', MT: '9', NMMT: '8', NM: '7', EXMT: '6', EX: '5', VGEX: '4', VG: '3', G: '2', FR: '1.5', F: '1.5', PR: '1',
};
const CARD_LABELS = 'GEM[- ]?(?:MT|MINT)|NM[- ]?MT|EX[- ]?MT|VG[- ]?EX|NEAR[- ]?MINT|EXCELLENT|VERY[- ]?GOOD|MINT';
function sportsCardComparable(value: string, grader: string | null): { comparable: ComparableGrade | null; label: string | null } {
  let text = stripPresentationNote(value).toUpperCase().trim();
  const psa = /^PSA$/i.test(grader ?? '');
  if (psa) {
    text = text.replace(/GEM[- ]?MINT/g, 'GEM MT').replace(/NEAR[- ]?MINT/g, 'NM')
      .replace(/EXCELLENT/g, 'EX').replace(/VERY[- ]?GOOD/g, 'VG').replace(/\bMINT\b/g, 'MT');
    const after = text.match(new RegExp(`^(\\d+(?:\\.\\d+)?\\+?)\\s+(${DESIGNATIONS})(?=\\s|$)(.*)$`, 'i'));
    if (after) text = `${after[2]} ${after[1]}${after[3]}`;
  }
  // VG-EX is a PSA description but not a general-category designation.
  const vgex = psa && /^VG[- ]?EX\s*\d/.test(text);
  const comparable = parseObservedGrade(vgex ? text.replace(/^VG[- ]?EX/, 'VG') : text, { allowBareNumeric: true, category: 'sports_cards' });
  if (!comparable) return { comparable: null, label: null };
  const label = vgex ? 'VGEX' : comparable.designation;
  if (psa && label && PSA_DESCRIPTIONS[label]) {
    if (PSA_DESCRIPTIONS[label] === comparable.numeric) comparable.designation = null;
    else comparable.qualifierUncertain = true;
  }
  return { comparable, label };
}

/** Subject classification precedes extraction; PSA/DNA never falls through as card grade. */
export function readSportsCardGradeObservationsFromTitle(value: unknown, grader?: string, options: SportsCardTitleContext = {}): SportsCardGradeObservation[] {
  if (typeof value !== 'string' || value.length > 20000) return [];
  const title = value;
  const observations: SportsCardGradeObservation[] = [];
  const grade = `(?:(?:${CARD_LABELS}|${DESIGNATIONS})\\s*)?\\d{1,3}(?:\\.\\d+)?\\+?(?:${SUFFIX_SEPARATOR}${SUFFIX_TOKEN}(?![A-Z+])\\s*\\)?)*`;
  const autographPrefix = '(?:auto(?:graph)?|signature)(?=\\b|\\d)\\s*(?:grade[ds]?\\s*)?[:=-]?\\s*';
  const separateAutographGrade = new RegExp(`^\\s*(?:[-/,;:]\\s*|\\(\\s*)?${autographPrefix}\\(?\\s*(?:${grade}|unknown|unreadable|unspecified|\\?)(?![A-Z0-9_+]|\\.(?=\\S))`, 'i');
  // A terminal sentence period is punctuation; an attached decimal/model
  // continuation remains unresolved rather than selecting a numeric prefix.
  const pattern = new RegExp(`\\b(?:(${GRADERS})(?=\\b|\\d)(\\s*\\/\\s*DNA\\b)?\\s*[:=-]?\\s*(?:(?:card|physical|auto(?:graph)?|signature)\\s*)?(?:grade[ds]?\\s*[:=-]?\\s*)?|((?:(?:card|physical|auto(?:graph)?|signature)\\s+)?(?:grade|graded|score|rating)\\b\\s*(?:(?:is|of)\\s*)?[:=-]?\\s*|${autographPrefix}))\\(?\\s*(${grade})(?![\\d+]|\\.(?=\\S))`, 'gi');
  for (const match of title.matchAll(pattern)) {
    const start = match.index!;
    let end = start + match[0].length;
    const before = title.slice(Math.max(0, start - 48), start);
    if (/\b(?:not|non|no|without|fake|faux|replica|raw|ungraded)(?:[-\s]+(?:a|an|by|for|grade|graded))?[-\s]*$/i.test(before)) continue;
    let observed = match[4].trim();
    while (observed.endsWith(')') && (observed.match(/\)/g)?.length ?? 0) > (observed.match(/\(/g)?.length ?? 0)) observed = observed.slice(0, -1).trim();
    let following = title.slice(end);
    if (/^[A-Za-z0-9_+]/.test(following) && !/\s$/.test(match[0])) continue;
    const trailing = following.match(new RegExp(`^\\s+(${CARD_LABELS}|${DESIGNATIONS})(?=\\s|$)`, 'i'));
    if (trailing && !new RegExp(`^(?:${DESIGNATIONS}|${CARD_LABELS})`, 'i').test(observed)) {
      observed += trailing[0];
      end += trailing[0].length;
      following = title.slice(end);
    }
    const ownGrader = match[1]?.toUpperCase() ?? grader ?? null;
    const context = `${before} ${match[0]}`;
    const balancedGradeWrapper = (match[0].match(/\(/g)?.length ?? 0) === (match[0].match(/\)/g)?.length ?? 0);
    // A subject-bound qualitative authentication clause is not a numeric
    // autograph grade. Require whole words and balanced optional parentheses;
    // retain the original physical witness, never fabricate authentication facts.
    const authentication = following.match(/^\s*(?:[-/,;:]\s*|(\()\s*)?(?:auto(?:graph)?|signature)\s+authentic(?:ated|ation)?\b(?:\s*(\)))?(?=\s|[.,;:/-]|$)/i);
    const separateAutographAuthentication = options.allowAutographAuthentication !== false && Boolean(match[1])
      && balancedGradeWrapper && Boolean(authentication) && Boolean(authentication?.[1]) === Boolean(authentication?.[2]);
    // Clause punctuation cannot hide an immediately following qualifier or
    // malformed wrapper. Reuse the full grade vocabulary, including N/A.
    const authenticationRemainder = separateAutographAuthentication
      ? following.slice(authentication![0].length).replace(/^[\s.,;:/-]*/, '') : '';
    const authenticationTailUncertain = /^(?:[()]|(?:grade\s+)?qualifiers?\b)/i.test(authenticationRemainder)
      || new RegExp(`^${SUFFIX_TOKEN}(?![A-Z0-9_+])`, 'i').test(authenticationRemainder);
    // Inspect the consumed owner prefix rather than assuming the number
    // directly follows AUTO; `PSA Auto Grade: (7)` is still autograph-owned.
    const gradePrefix = match[0].slice(0, match[0].length - match[4].length);
    const explicitAutographPrefix = /\b(?:auto(?:graph)?|signature)\s*(?:grade[ds]?\s*)?[:=-]?\s*\(?\s*$/i.test(gradePrefix);
    // `PSA 10 Auto` remains autograph-only. A separate AUTO 10 or Auto
    // Authentic clause must not relabel the preceding physical-card grade.
    const subject: SportsCardGradeObservation['subject'] = match[2] || /\b(?:auto(?:graph)?|signature)\s*(?:grade[ds]?\s*[:=-]?\s*)?$/i.test(before)
      || /\b(?:auto(?:graph)?|signature)\b/i.test(match[3] ?? '') || explicitAutographPrefix
      || /^\s*(?:auto(?:graph)?|signature)(?:\s+grade)?\b/i.test(following) && !separateAutographGrade.test(following) && !separateAutographAuthentication ? 'autograph'
      : /\b(?:auto(?:graph)?|signature)\s+and\s+card\b/i.test(context) ? 'unknown' : 'card';
    const parsed = sportsCardComparable(observed, ownGrader);
    // A complete terminal long integer is an opaque listing/certificate ID,
    // not a grade qualifier or proof of authentication. Keep all other tails.
    const terminalNumericIdentifier = options.allowTerminalNumericIdentifier !== false && subject === 'card' && Boolean(match[1])
      && balancedGradeWrapper
      && /^\s*\(\s*\d{6,12}\s*\)\s*$/.test(following);
    if (parsed.comparable) {
      if (/^\s*(?:-\s*[A-Z?]|\()/i.test(following) && !separateAutographGrade.test(following) && !terminalNumericIdentifier && !separateAutographAuthentication
        || /^\s*(?:grade\s+)?qualifiers?\s*[:=-]?\s*(?:unknown|unreadable|unspecified|\?)/i.test(following)
        || authenticationTailUncertain
        || (observed.match(/\(/g)?.length ?? 0) > (observed.match(/\)/g)?.length ?? 0)) parsed.comparable.qualifierUncertain = true;
    }
    observations.push({ grade: observed, grader: ownGrader, subject, comparable: parsed.comparable,
      descriptiveLabel: parsed.label, sourceChannel: 'title', physicalPath: 'title', raw: title.slice(start, end), start, end });
  }
  // Preserve independent unresolved claims instead of selecting a neighboring
  // readable grade. These spans never become numerical physical-grade facts.
  const unresolved = new RegExp(`\\b(?:(${GRADERS})(?=\\b|\\d)(\\s*\\/\\s*DNA)?\\s*[:=-]?\\s*|((?:(?:auto(?:graph)?|signature|card|physical)\\s+)?grade\\s*[:=-]?\\s*|${autographPrefix}))(?:\\d[\\w.+]*|unknown|unreadable|unspecified|\\?)`, 'gi');
  for (const match of title.matchAll(unresolved)) {
    const start = match.index!;
    const end = start + match[0].length;
    if (observations.some(observation => start < observation.end! && end > observation.start!)) continue;
    const before = title.slice(Math.max(0, start - 40), start);
    if (/\b(?:not|no|non|without|raw|ungraded)[-\s]*$/i.test(before)) continue;
    const subject = match[2] || /\b(?:auto(?:graph)?|signature)\b/i.test(match[3] ?? '') ? 'autograph' : 'card';
    observations.push({ grade: match[0], grader: match[1]?.toUpperCase() ?? grader ?? null, subject,
      comparable: null, descriptiveLabel: null, sourceChannel: 'title', physicalPath: 'title', raw: match[0], start, end });
  }
  return observations;
}

/** Original structured card-grade aliases are independent of title autograph grades. */
export function assessSportsCardGrade(input: unknown, grader?: string): SportsCardGradeAssessment {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : { title: input };
  const observations = readSportsCardGradeObservationsFromTitle(record.title, grader);
  let truncated = typeof record.title === 'string' && record.title.length > 20000;
  for (const channel of [{ value: record, prefix: '' }, { value: record.raw, prefix: 'raw.' }]) {
    // Supported specialist aliases (lot_grade/autograph_grade) may be root
    // fields not in the generic primary-display registry. The existing bounded
    // details wrapper reads them without admitting arbitrary nested objects.
    const ledger = collectOriginalMetadataObservations({ details: channel.value });
    truncated ||= ledger.truncated;
    const companies = ledger.observations.filter(observation => /^(?:gradingcompany|certificationcompany|grader)$/.test(observation.normalizedLookupLabel))
      .map(observation => meaningfulMetadataText(observation.rawScalar)).filter(Boolean);
    const ownGrader = companies.length ? new Set(companies.map(company => company.toUpperCase())).size === 1 ? companies[0] : null : grader ?? null;
    for (const original of ledger.observations) {
      const field = original.normalizedLookupLabel;
      const physical = /^(?:grade|numericgrade|finalgrade|professionalgrade|lotgrade|custom(?:grade|numericgrade|finalgrade|professionalgrade))$/.test(field);
      const autograph = /^(?:autographgrade|autograde|signaturegrade)$/.test(field);
      if (!physical && !autograph) continue;
      const raw = meaningfulMetadataText(original.rawScalar);
      if (!raw) continue;
      const parsed = sportsCardComparable(raw, ownGrader);
      observations.push({ grade: raw, grader: ownGrader, subject: autograph ? 'autograph' : 'card', comparable: parsed.comparable,
        descriptiveLabel: parsed.label, sourceChannel: 'structured', physicalPath: channel.prefix + original.physicalPath.replace(/^details\.?/, ''), raw });
    }
  }
  const physical = observations.filter(observation => observation.subject === 'card');
  const known = physical.filter(observation => observation.comparable !== null);
  const first = known[0];
  const conflicted = first && known.slice(1).some(observation => compareParsedGrades(first.comparable!, observation.comparable!) === 'different');
  const uncertain = truncated || typeof record.title === 'string' && hasExcludedSourceTitleGradeClaim(record.title)
    || physical.some(observation => !observation.comparable || observation.comparable.qualifierUncertain)
    || observations.some(observation => observation.subject === 'unknown')
    || first && known.slice(1).some(observation => compareParsedGrades(first.comparable!, observation.comparable!) !== 'match');
  const state = conflicted ? 'conflicted' : first && !uncertain ? 'known' : 'unknown';
  return { state, grade: state === 'known' ? first.grade : null, comparable: state === 'known' ? first.comparable : null,
    observations, ...(state === 'known' ? { witness: first } : {}), truncated };
}

/** Exact strings preserve plus, decimals and qualifiers for legacy number|string consumers. */
export function parseSportsCardGradeFromTitle(title: string, grader?: string): number | string | null {
  const assessment = assessSportsCardGrade({ title }, grader);
  const comparable = assessment.comparable;
  if (!comparable) return null;
  if (!comparable.designation && !comparable.plus && !comparable.qualifiers.length) return comparable.numeric;
  return `${comparable.designation ?? ''}${comparable.numeric}${comparable.plus ? '+' : ''}${comparable.qualifiers.length ? ` ${comparable.qualifiers.join(' ')}` : ''}`;
}
