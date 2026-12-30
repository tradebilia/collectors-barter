export interface ComicIssueTitleEvidence {
  value: string;
  start: number;
  end: number;
}

// Fail closed on the whole title, rather than truncating away another issue.
const MAX_TITLE_LENGTH = 4096;
const MAX_NUMBER_TOKENS = 64;
const MAX_MARKERS = 32;

function scalarText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

interface IssueCandidate extends ComicIssueTitleEvidence {
  marked: boolean;
  ambiguous: boolean;
  reference: boolean;
}

function evidence(value: string, start: number): ComicIssueTitleEvidence {
  return { value: value.toLowerCase(), start, end: start + value.length };
}

/** A number's immediate subject wins over nearby series/grader words. */
function hasOtherNumericRole(title: string, span: ComicIssueTitleEvidence): boolean {
  const before = title.slice(Math.max(0, span.start - 100), span.start);
  const after = title.slice(span.end, span.end + 100);
  if (/[a-z0-9]$/i.test(before) || /[.,/]\d/.test(after.slice(0, 2))) return true;
  if (/\d[.,/]\s*$/.test(before)) return true;
  if (/(?:[$€£¥]\s*|\b(?:usd|eur|gbp|cad|aud|price|cost)\s*[:=]?\s*)$/i.test(before)) return true;
  if (/^\s*(?:dollars?|usd|eur|gbp|cad|aud|cents?|pages?|pp|copies|pcs|pieces)\b/i.test(after)) return true;
  if (/\b(?:ends?|sold\s+on)\s*[:=]?\s*$/i.test(before)) return true;
  return /\b(?:cgc|cbcs|pgx|grade|graded|grading|nm|vf|fn|vg|gd|mint|near\s+mint|cert(?:ificate|ification)?|serial|inventory|sku|item|listing|order|lot|volume|vol|quantity|qty|count|pages?|page\s+count|number\s+of|lot\s+of|set\s+of|pack\s+of|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)(?:\s*(?:id|no\.?|number))?[\s.:#=–—-]*$/i.test(before);
}

function markerHasOtherSubject(title: string, markerStart: number): boolean {
  const before = title.slice(Math.max(0, markerStart - 100), markerStart);
  // In particular, Lot #123 and certificate #123 are identifiers, not issues.
  return /\d$/.test(before)
    || /\b(?:cgc|cbcs|pgx|cert(?:ificate|ification)?|serial|inventory|sku|item|listing|order|lot|volume|vol|reference)(?:\s*(?:id|identifier|no\.?|number))?[\s.:#=–—-]*$/i.test(before);
}

function hasIssueContinuation(title: string, span: ComicIssueTitleEvidence, markerStart = span.start): boolean {
  const after = title.slice(span.end, span.end + 160);
  const before = title.slice(Math.max(0, markerStart - 80), markerStart);
  // Consume complete numbers: neither a decimal grade nor a year suffix can
  // masquerade as a short second issue. Marked ranges remain ambiguous too.
  const nextIssue = /^(\s*(?:[-–—/,;&+]|\band\b|\bor\b|\bto\b|\bthrough\b)\s*)(?:(#|issues?(?:\s*(?:no\.?|number))?)[\s.:#-]*)?(\d{1,6}[a-z]?)(?![a-z0-9]|\.\d)/i.exec(after);
  if (nextIssue) {
    const year = /^(?:16|17|18|19|20)\d{2}$/.test(nextIssue[3]);
    const range = /[-–—/]|\b(?:to|through)\b/i.test(nextIssue[1]);
    if (nextIssue[2] || range || !year) return true;
  }
  if (/^\s+\d{1,3}[a-z]?(?=\s*(?:$|comics?\b|comic\s+book\b|[,;&+]))/i.test(after)) return true;
  // Repeated singular issue descriptors inherit the same series, unlike a
  // plural counted offer such as "Comic Book, lot of 2 comics".
  if (/^\s+comic(?:[\s-]+book)?\s*(?:[,;&+]|\band\b)?\s*\d{1,3}[a-z]?(?=\s+comic(?:[\s-]+book)?\b)/i.test(after)) return true;
  if (/\d{1,6}[a-z]?\s*(?:[-–—/,;&+]|\band\b|\bto\b|\bthrough\b)\s*$/i.test(before)) return true;
  // Separate named issues in an additive offer, not just numeric lists.
  const namedIssue = /^\s*(?:[,;&+]|\band\b)\s*[a-z][a-z\s'():-]{0,70}\s+#?(\d{1,3}[a-z]?)(?![a-z0-9]|\.\d)/i.exec(after);
  if (!namedIssue) return false;
  const nextSpan = evidence(namedIssue[1], span.end + namedIssue[0].length - namedIssue[1].length);
  return !hasOtherNumericRole(title, nextSpan);
}

function hasSeriesBefore(title: string, start: number): boolean {
  const before = title.slice(Math.max(0, start - 160), start);
  const tail = before.replace(/[\s([{,:;–—-]+$/, '');
  // A lexical series tail is required. Bare "266 Comic Book", grader/grade
  // labels, lot counts and titles ending in another number cannot supply it.
  // "Comics" can be part of a series name; it cannot be the entire series.
  const seriesTail = tail.replace(/\b(?:comic|comics|book|books)(?:\s+(?:comic|comics|book|books))*$/i, '').trim();
  const word = seriesTail.match(/[a-z][a-z'-]*$/i)?.[0];
  if (!word) return false;
  return !/^(?:comic|comics|book|books|issue|issues|no|number|of|and|or|to|lot|lots|bundle|set|collection|pack|quantity|qty|count|page|pages|price|grade|graded|grading|cgc|cbcs|pgx|certificate|certification|cert|serial|inventory|sku|volume|vol|nm|vf|fn|vg|gd|mint|unknown)$/i.test(word);
}

function hasBareIssueSuffix(title: string, end: number): boolean {
  const after = title.slice(end);
  if (/^[\s)\].:!?–—-]*$/.test(after)) return true;
  const suffix = after.replace(/^[\s)\],:;–—-]+/, '');
  // Plural counted products must remain visible to the quantity owner.
  if (/^(?:comics\b|comic[\s-]*books\b)/i.test(suffix)) return false;
  if (/^comic(?:[\s-]*book)?\b/i.test(suffix)) return true;
  if (/^(?:\(\s*(?:16|17|18|19|20)\d{2}\s*\)|[([]?\s*(?:cgc|cbcs|pgx)\b)/i.test(suffix)) return true;
  return /^(?:first|1st|origin|appearance|key|signed|signature|autograph(?:ed)?|newsstand|direct|variant|cover|reprint|printing|edition|raw|ungraded|graded|slabbed|mint|near[\s-]+mint|nm|vf|fn|vg|gd|white\s+pages|off[\s-]+white|universal|blue\s+label)\b/i.test(suffix);
}

function hasReferencePrefix(title: string, markerStart: number): boolean {
  const before = title.slice(Math.max(0, markerStart - 100), markerStart);
  return /\b(?:homage\s+(?:to\s+)?|tribute\s+to\s+|inspired\s+by\s+|reference\s+to\s+)[a-z][a-z\s.'-]{0,60}$/i.test(before);
}

/** Candidate-owned title evidence only; no target, category or provider input. */
function primaryComicIssueCandidates(title: unknown): IssueCandidate[] | null {
  if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE_LENGTH) return null;
  const candidates: IssueCandidate[] = [];
  const markedSpans: ComicIssueTitleEvidence[] = [];
  let markers = 0;
  // Preserve the existing explicit one-to-six-digit grammar, including compact
  // IssueNo/IssueNumber spellings. A Comic(s) descriptor may touch the number.
  const marked = /(?:#\s*[:.]?\s*|\bissue(?:[\s.:–—-]*(?:number|no\.?))?[\s.:#–—-]*)(\d{1,6}[a-z]?)(?=$|[^a-z0-9]|comics?\b|comicbook\b)/gi;
  for (const match of title.matchAll(marked)) {
    if (++markers > MAX_MARKERS) return null;
    const token = match[1];
    const span = evidence(token, match.index! + match[0].length - token.length);
    markedSpans.push(span);
    if (markerHasOtherSubject(title, match.index!)) continue;
    // Numeric-role checks exclude the marker itself from the preceding context.
    const roleView = title.slice(0, match.index!) + ' '.repeat(span.start - match.index!) + title.slice(span.start);
    if (hasOtherNumericRole(roleView, span)) continue;
    candidates.push({ ...span, marked: true,
      ambiguous: hasIssueContinuation(title, span, match.index!),
      reference: hasReferencePrefix(title, match.index!),
    });
  }

  let numbers = 0;
  for (const match of title.matchAll(/\d+[a-z]?/gi)) {
    if (++numbers > MAX_NUMBER_TOKENS) return null;
    const token = match[0];
    const span = evidence(token, match.index!);
    if (markedSpans.some(markedSpan => span.start < markedSpan.end && span.end > markedSpan.start)) continue;
    if (!/^\d{1,3}[a-z]?$/i.test(token)) continue;
    if (/[a-z0-9]/i.test(title[span.end] ?? '') || hasOtherNumericRole(title, span)) continue;
    if (/\(\s*$/.test(title.slice(0, span.start)) && /^\s*\)/.test(title.slice(span.end))) continue;
    if (!hasSeriesBefore(title, span.start)) continue;
    const ambiguous = hasIssueContinuation(title, span);
    if (!ambiguous && !hasBareIssueSuffix(title, span.end)) continue;
    candidates.push({ ...span, marked: false, ambiguous, reference: false });
  }

  candidates.sort((left, right) => left.start - right.start);
  // Keep a real primary anchor in the common "... TOS #39 Homage" form.
  // This is descriptor syntax, not an allowlist of series or issue numbers.
  const primary = candidates.filter(candidate => {
    if (candidate.reference) return false;
    const secondaryHomage = candidate.marked
      && candidates.some(other => !other.reference && other.start < candidate.start)
      && /^[\s)\],:–—-]*homage\b/i.test(title.slice(candidate.end, candidate.end + 40));
    return !secondaryHomage;
  });
  return primary;
}

export function extractComicIssueFromTitle(title: unknown): ComicIssueTitleEvidence | null {
  const primary = primaryComicIssueCandidates(title);
  if (!primary || primary.length !== 1 || primary[0].ambiguous) return null;
  const { value, start, end } = primary[0];
  return { value, start, end };
}

/** Numeric-role-aware lists/ranges, never a certificate or unrelated digit pair. */
export function titleHasMultipleComicIssues(title: unknown): boolean {
  const primary = primaryComicIssueCandidates(title);
  return Boolean(primary && (primary.length > 1 || primary.some(candidate => candidate.ambiguous)));
}

/** Structured short scalars retain their older, context-free compatibility. */
export function parseComicIssueNumber(value: unknown): string | null {
  const text = scalarText(value).trim();
  if (/^\d{1,3}[a-z]?$/i.test(text)) return text.toLowerCase();
  return extractComicIssueFromTitle(text)?.value ?? null;
}

/** Mask only the issue token in a temporary quantity-parsing string. */
export function withoutComicIssueNumberForLotParsing(title: unknown): string {
  const text = scalarText(title);
  const span = extractComicIssueFromTitle(text);
  if (!span) return text;
  return text.slice(0, span.start) + ' '.repeat(span.end - span.start) + text.slice(span.end);
}
