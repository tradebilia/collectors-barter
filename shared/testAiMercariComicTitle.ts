import { extractComicIssueFromTitle } from './testAiComicIssueNumber';

export interface MercariComicSeriesTitleEvidence {
  value: string;
  issue: string | null;
}

export type MercariComicSeriesComparison = 'match' | 'different' | 'unknown';

const MAX_TITLE_LENGTH = 4096;
const MAX_SERIES_LENGTH = 256;
const MAX_SERIES_WORDS = 40;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const APOSTROPHES = /[\u2018\u2019\u201b\u02bc\uff07]/g;
const GRADE = '(?:10(?:\\.0)?|[0-9](?:\\.[0-9])?)';
const YEAR = '(?:16|17|18|19|20)\\d{2}';
const PUBLISHER = '(?:marvel(?:\\s+comics)?|dc(?:\\s+comics)?|image(?:\\s+comics)?|dark\\s+horse(?:\\s+comics)?|idw(?:\\s+publishing)?|boom!?(?:\\s+studios)?|dynamite(?:\\s+entertainment)?|valiant(?:\\s+comics)?|archie(?:\\s+comics)?|dell(?:\\s+comics)?|gold\\s+key(?:\\s+comics)?|charlton(?:\\s+comics)?|vertigo|eclipse|timely|atlas)';
const publisherPrefix = new RegExp(`^${PUBLISHER}(?=\\s|[:,-]|$)[\\s:,-]*`, 'i');
const graderPrefix = new RegExp(`^(?:cgc|cbcs|pgx)\\s+${GRADE}(?=$|[\\s)\\],:;-])[\\s)\\],:;-]*`, 'i');
const yearPrefix = new RegExp(`^(?:\\(\\s*${YEAR}\\s*\\)|${YEAR})(?=$|[\\s,:;-])[\\s,:;-]*`, 'i');
const labelledYearPrefix = new RegExp(`^(?:publication\\s+year|published|year)\\s*[:=-]?\\s*${YEAR}(?=$|[\\s,:;-])[\\s,:;-]*`, 'i');
const bracketedYearPrefix = new RegExp(`^\\(\\s*${YEAR}\\s*\\)[\\s,:;-]*`, 'i');
const roleAhead = new RegExp(`^(?:${PUBLISHER}(?=\\s|[:,-]|$)|(?:cgc|cbcs|pgx)\\s+${GRADE}(?=$|[\\s)\\],:;-]))`, 'i');

function titleText(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_TITLE_LENGTH || !value.trim()) return null;
  // Do not hide controls/zero-width characters in a supposedly exact identity.
  if (/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\t\r\n]/g, ''))) return null;
  const text = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return text.length <= MAX_TITLE_LENGTH ? text : null;
}

function formattingText(value: string): string {
  return value.replace(DASHES, '-').replace(APOSTROPHES, "'");
}

/** Listing roles are consumed only at the beginning, never inside a name. */
function withoutLeadingRoles(value: string): string {
  let text = value;
  let listingRole = false;
  for (let count = 0; count < 12; count++) {
    const grader = graderPrefix.exec(text);
    const publisherMatch = publisherPrefix.exec(text);
    // Bare publisher words may be series words ("Marvel Zombies"). Only
    // explicit punctuation or an immediately declared grade establishes role.
    const publisher = publisherMatch && (/:/.test(publisherMatch[0])
      || graderPrefix.test(text.slice(publisherMatch[0].length).replace(yearPrefix, ''))) ? publisherMatch : null;
    const year = labelledYearPrefix.exec(text) ?? bracketedYearPrefix.exec(text)
      ?? ((listingRole || roleAhead.test(text.replace(yearPrefix, ''))) ? yearPrefix.exec(text) : null);
    let role = grader ?? publisher ?? year;
    // A publisher-like word in a crossover is part of the identity, not noise.
    if (role === publisher && publisher && /^(?:[/&+]|vs\.?\b|versus\b|and\b)/i.test(text.slice(publisher[0].length))) role = null;
    if (!role) break;
    text = text.slice(role[0].length).trim();
    listingRole = true;
  }
  return text;
}

const unsupportedPrefix = /^(?:unknown|n\/?a|none|null|undefined|not\s+(?:available|specified)|homage\b|tribute\b|inspired\b|reference\b|reprint\s+of\b|facsimile\s+of\b|rare\b|hot\b|vintage\b|for\s+sale\b|first\s+appearance\b|1st\s+appearance\b|key\s+issue\b|lot\b|bundle\b|collection\b|set\s+of\b|signed\b|autographed\b)/i;
const listingWords = /\b(?:cgc|cbcs|pgx|grade|graded|grading|certificate|certification|cert|serial|inventory|sku|listing|issue|issues|lot|bundle|collection|homage|tribute|reference|appearance|newsstand|variant|reprint|facsimile|raw|ungraded|slabbed|rare|condition|shipping|price)\b/i;

function plainSeries(value: string): boolean {
  if (!value || value.length > MAX_SERIES_LENGTH || value.split(/\s+/).length > MAX_SERIES_WORDS) return false;
  if (!/\p{L}/u.test(value) || !/^[\p{L}\p{M}\p{N}\s'\-\/&.:!?()]+$/u.test(value)) return false;
  if (unsupportedPrefix.test(value) || listingWords.test(value)) return false;
  if (/^(?:the\s+)?(?:comic|comics|comic\s+book|book|books|the)$/i.test(value)) return false;
  if (/\bcomic[\s-]+book(?:s)?\s*$/i.test(value) || /\d\.\d/.test(value)) return false;
  if (/^[\s\d.,()\-]+\p{L}/u.test(value)) return false;
  if (/^(?:[/&]|[-.:!?])|(?:[/&]|[-.:])$/.test(value)) return false;
  return true;
}

/** A recognized suffix establishes a listing descriptor, not more series words. */
function supportedIssueSuffix(value: string): boolean {
  let text = value.replace(/^[\s)\],:;.!?\-]+/, '');
  if (!text) return true;
  // Remove only complete grading/publisher/year roles. Arbitrary trailing words
  // after these roles do not silently disappear.
  text = withoutLeadingRoles(text);
  if (!text) return true;
  return /^(?:comic(?:[\s-]*book)?\b|first\b|1st\b|origin\b|appearance\b|key\b|signed\b|signature\b|autograph(?:ed)?\b|newsstand\b|direct\b|variant\b|cover\b|reprint\b|printing\b|edition\b|raw\b|ungraded\b|graded\b|slabbed\b|mint\b|near[\s-]+mint\b|nm\b|vf\b|fn\b|vg\b|gd\b|white\s+pages\b|off[\s-]+white\b|universal\b|blue\s+label\b)/i.test(text);
}

/**
 * Independently extract the whole candidate series preceding its own issue.
 * No target identity, fuzzy spelling, or all-number deletion is involved.
 */
export function extractMercariComicSeriesFromTitle(title: unknown): MercariComicSeriesTitleEvidence | null {
  const original = titleText(title);
  if (!original) return null;
  // Formatting-only parser view: separate compact grading roles and marked
  // issues touching an internal series number (e.g. a numeric-series #1).
  // No issue grammar is added; the existing independent parser owns the token.
  const view = original
    .replace(new RegExp(`\\b(cgc|cbcs|pgx)(?=${GRADE}(?=$|[\\s)\\],:;-]))`, 'gi'), '$1 ')
    .replace(/([\p{L}\p{N}])(?=#)/gu, '$1 ');
  const issue = extractComicIssueFromTitle(view);
  if (issue) {
    if (!supportedIssueSuffix(formattingText(view.slice(issue.end)))) return null;
    let series = view.slice(0, issue.start)
      .replace(/(?:#\s*[:.]?\s*|\bissue(?:[\s.:\-–—]*(?:number|no\.?))?[\s.:#\-–—]*)$/i, '')
      .replace(/[\s([,:;\-–—]+$/, '')
      .trim();
    // Prefix removal needs canonical punctuation, but the returned words and
    // spelling/case are the candidate's, not a normalized or target-built name.
    const formatted = formattingText(series);
    const remainder = withoutLeadingRoles(formatted);
    series = series.slice(formatted.length - remainder.length).trim();
    if (!plainSeries(formattingText(series))) return null;
    return { value: series, issue: issue.value };
  }

  // A failed issue parse must not be reinterpreted as a plain series title.
  // Detached terminal numbers/years and listing descriptors remain ambiguous;
  // internal numbers such as "New 52 Batman" or "Spider-Man2099" are retained.
  if (/#|\bissues?(?:\b|no|number)|\b\d{1,6}[a-z]?\s*$/i.test(view)) return null;
  const formatted = formattingText(view);
  const remainder = withoutLeadingRoles(formatted);
  const series = view.slice(formatted.length - remainder.length).trim();
  if (new RegExp(`^${PUBLISHER}$`, 'i').test(series)) return null;
  if (/\b(?:edition|limited|first|1st|origin|signed|autograph(?:ed)?|mint|nm|vf|fn|vg|gd|cover|printing)\b/i.test(series)) return null;
  if (!plainSeries(formattingText(series))) return null;
  return { value: series, issue: null };
}

interface SeriesKey {
  key: string;
  text: string;
  article: boolean;
}

function seriesKey(value: unknown): SeriesKey | null {
  const input = titleText(value);
  if (!input) return null;
  const text = formattingText(input).toLowerCase();
  if (!plainSeries(text)) return null;
  let key = text
    .replace(/-/g, ' ')
    .replace(/[.:!?()]/g, ' ')
    .replace(/\s*([/&])\s*/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the\s+/, '');
  // Existing aliases are exact whole-series identities, not token rewrites.
  const aliases: Record<string, string> = {
    asm: 'amazing spider man',
    jla: 'justice league of america',
    tmnt: 'teenage mutant ninja turtles',
  };
  key = aliases[key] ?? key;
  return key ? { key, text, article: /^the[\s-]+/.test(text) } : null;
}

function compactKey(key: string): string {
  // Slash, ampersand, apostrophes and every digit stay meaningful.
  return key.replace(/\s/g, '');
}

function safeCompactSegmentation(series: SeriesKey): boolean {
  const words = series.key.split(' ').filter(word => word !== '/' && word !== '&');
  return words.every(word => {
    const letters = word.match(/\p{L}/gu)?.length ?? 0;
    if (letters > 2 || /^\d+$/.test(word)) return true;
    // Do not turn separated initials into acronyms. A single-letter component
    // explicitly joined by a hyphen to a lexical word is supported generally
    // (not a title allowlist); this includes the contextual X-Men/Xmen case.
    return letters === 1 && new RegExp(`(?:^|\\s)${word}-[\\p{L}\\p{M}]{3,}(?=$|\\s)`, 'u').test(series.text);
  });
}

/** A one-character spelling uncertainty is neutral, never positive evidence. */
function oneCharacterApart(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let l = 0;
  let r = 0;
  let changes = 0;
  while (l < left.length && r < right.length) {
    if (left[l] === right[r]) { l++; r++; continue; }
    if (++changes > 1) return false;
    if (left.length >= right.length) l++;
    if (right.length >= left.length) r++;
  }
  return changes + Number(l < left.length || r < right.length) === 1;
}

/**
 * Series-only comparison: full ordered identity equality, never containment.
 * The caller alone may enable compact equality after independent issue
 * corroboration. This helper neither extracts nor compares issue numbers.
 */
export function compareMercariComicSeries(
  target: unknown,
  candidate: unknown,
  allowCompact = false,
): MercariComicSeriesComparison {
  const left = seriesKey(target);
  const right = seriesKey(candidate);
  if (!left || !right) return 'unknown';
  if (left.key === right.key) return 'match';
  let leftCompact = compactKey(left.key);
  let rightCompact = compactKey(right.key);
  // An explicitly supplied leading article may itself be compacted on the
  // other side. Do not strip "the" from arbitrary words such as "Therapy".
  if (left.article && rightCompact === 'the' + leftCompact) rightCompact = rightCompact.slice(3);
  if (right.article && leftCompact === 'the' + rightCompact) leftCompact = leftCompact.slice(3);
  if (/^(?:\p{L}\s+)+\p{L}$/u.test(left.key)
    || /^(?:\p{L}\s+)+\p{L}$/u.test(right.key)) return 'unknown';
  if (leftCompact === rightCompact) {
    const letters = leftCompact.match(/\p{L}/gu)?.length ?? 0;
    return allowCompact === true && letters >= 4
      && safeCompactSegmentation(left) && safeCompactSegmentation(right) ? 'match' : 'unknown';
  }
  if (oneCharacterApart(leftCompact, rightCompact)) return 'unknown';
  return 'different';
}
