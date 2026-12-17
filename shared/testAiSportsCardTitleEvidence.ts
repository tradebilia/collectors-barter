import { collectOriginalMetadataObservations, meaningfulMetadataText } from './testAiMetadataValues';

/** Half-open UTF-16 offsets into the original title, not issue-year replacements. */
export type SportsCardSeasonSpan = { start: number; end: number; years: number[] };
export type SportsCardNumberObservation = {
  value: string | null;
  raw: string;
  physicalPath: string;
  sourceChannel: 'title' | 'structured';
  start?: number;
  end?: number;
  role: 'card' | 'ambiguous_prefix' | 'ambiguous_year' | 'unknown';
};
export type SportsCardNumberAssessment = {
  state: 'resolved' | 'unknown' | 'conflicted';
  number: string | null;
  observations: SportsCardNumberObservation[];
  witness?: SportsCardNumberObservation;
  ambiguousSpans: SportsCardNumberObservation[];
  truncated: boolean;
};

const TITLE_LIMIT = 20000;
function titleText(value: unknown): string {
  return typeof value === 'string' && value.length <= TITLE_LIMIT ? value : '';
}
const NUMBER_FIELDS = new Set(['cardnumber', 'cardno', 'number', 'customcardnumber', 'customcardno', 'customnumber']);
function normalizeCardNumber(value: unknown): string | null {
  const text = meaningfulMetadataText(value).replace(/^\s*(?:card\s*(?:number|no\.?)|number|no\.?)\s*[:#]?\s*/i, '').replace(/^#\s*/, '').trim();
  if (!/^(?:[a-z]{1,6}-?)?\d{1,6}[a-z]{0,4}(?:-\d{1,4})?$/i.test(text)) return null;
  return text.toUpperCase().replace(/^0+(?=\d)/, '');
}

/** Syntax only: the caller retains Sports Cards and qualifying-sport policy. */
export function sportsCardSeasonSpans(value: string): SportsCardSeasonSpan[] {
  const title = titleText(value);
  const spans: SportsCardSeasonSpan[] = [];
  for (const match of title.matchAll(/\b((?:18|19|20)\d{2})\s*(?:[-/–—]|to)\s*((?:18|19|20)?\d{2})\b/gi)) {
    const start = match.index!;
    const end = start + match[0].length;
    const first = Number(match[1]);
    // Resolve abbreviated century rollover, e.g. 1999/00, without rounding.
    const second = match[2].length === 2 ? first + ((Number(match[2]) - first % 100 + 100) % 100) : Number(match[2]);
    if (second !== first + 1) continue;
    const before = title.slice(Math.max(0, start - 64), start);
    const after = title.slice(end, end + 40);
    // An explicit print-run clause is never removed as a season parsing view.
    if (/(?:#\s*|\b(?:serial(?:\s*number(?:ed)?)?|numbered|print\s*run|limited\s*(?:edition|to))\s*[:#=-]?\s*)$/i.test(before)
      || /^\s*copies\b/i.test(after)
      || /^\s*(?:serial(?:ly)?\s*numbered|print\s*run)\b(?!\s*[:#=-]?\s*\/?\s*\d)/i.test(after)) continue;
    spans.push({ start, end, years: [first, second] });
  }
  return spans;
}

function numberTitleObservations(title: string): SportsCardNumberObservation[] {
  const observations: SportsCardNumberObservation[] = [];
  const atom = '(?:[A-Z]{1,6}-?)?\\d{1,6}[A-Z]{0,4}(?:-\\d{1,4})?';
  const pattern = new RegExp(`(?:#\\s*|\\b(?:card\\s*(?:no\\.?|number)|card|no\\.?|number)\\s*[:#]?\\s*)(${atom})(?![A-Z0-9_.-])`, 'gi');
  for (const match of title.matchAll(pattern)) {
    const start = match.index!;
    const before = title.slice(Math.max(0, start - 40), start);
    const value = normalizeCardNumber(match[1]);
    const bareYear = /^card\s+(?:18|19|20)\d{2}$/i.test(match[0]);
    const role = bareYear ? 'ambiguous_year' : /\b(?:lot|item|listing|inventory|certificate|cert)\s*$/i.test(before) ? 'unknown' : 'card';
    observations.push({ value, raw: match[0], physicalPath: 'title', sourceChannel: 'title', start, end: start + match[0].length, role });
  }
  const prefix = observations[0];
  if (prefix?.start !== undefined && /^\s*#\s*\d+[A-Z]?\s*$/i.test(title.slice(0, prefix.end))) {
    const anchored = observations.slice(1).some(observation => {
      const between = title.slice(prefix.end, observation.start);
      // The candidate's own release clause, not a target number or release-name allowlist.
      return observation.role === 'card' && /^\s*[,;:–—-]?\s*(?:18|19|20)\d{2}(?:\s*(?:[-/–—]|to)\s*\d{2,4})?\s+[\p{L}][\p{L}\p{N}'’ .-]{0,70}$/u.test(between)
        && !/\b(?:and|with|plus|versus|vs)\b|[+&]/i.test(between);
    });
    if (anchored) prefix.role = 'ambiguous_prefix';
  }
  return observations;
}

/** No expected target argument: every original alias is retained before resolution. */
export function assessSportsCardNumber(input: unknown): SportsCardNumberAssessment {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : { title: input };
  const title = titleText(record.title);
  const observations = numberTitleObservations(title);
  let truncated = typeof record.title === 'string' && record.title.length > TITLE_LIMIT;
  const channels = [{ value: record, prefix: '' }, { value: record.raw, prefix: 'raw.' }];
  for (const channel of channels) {
    const ledger = collectOriginalMetadataObservations(channel.value);
    truncated ||= ledger.truncated;
    for (const original of ledger.observations) {
      if (!NUMBER_FIELDS.has(original.normalizedLookupLabel)) continue;
      const raw = meaningfulMetadataText(original.rawScalar);
      if (!raw) continue;
      const value = normalizeCardNumber(raw);
      observations.push({ value, raw, physicalPath: channel.prefix + original.physicalPath, sourceChannel: 'structured', role: value ? 'card' : 'unknown' });
    }
  }
  const accepted = observations.filter(observation => observation.role === 'card' && observation.value !== null);
  const values = new Set(accepted.map(observation => observation.value));
  const hasStructured = accepted.some(observation => observation.sourceChannel === 'structured');
  const ambiguousSpans = observations.filter(observation => observation.role !== 'card');
  const state = values.size > 1 ? (hasStructured ? 'conflicted' : 'unknown')
    : values.size === 1 && !truncated && !ambiguousSpans.some(observation => observation.role === 'unknown') ? 'resolved' : 'unknown';
  const witness = state === 'resolved' ? accepted[0] : undefined;
  return { state, number: witness?.value ?? null, observations, ...(witness ? { witness } : {}), ambiguousSpans, truncated };
}

export function parseSportsCardNumberFromTitle(title: string): string | null {
  return assessSportsCardNumber({ title }).number;
}

export type SportsCardSerialTitleAssessment = {
  state: 'yes' | 'no' | 'unknown' | 'conflicted';
  seasons: SportsCardSeasonSpan[];
  witnesses: Array<{ state: 'yes' | 'no'; raw: string; start: number; end: number }>;
};
/** Title channel only. Inventory IDs and structured Boolean aliases belong to consumers. */
export function assessSportsCardSerialFromTitle(value: string): SportsCardSerialTitleAssessment {
  const title = titleText(value);
  const seasons = sportsCardSeasonSpans(title);
  const witnesses: SportsCardSerialTitleAssessment['witnesses'] = [];
  const add = (match: RegExpMatchArray, state: 'yes' | 'no') => {
    const start = match.index!;
    witnesses.push({ state, raw: match[0], start, end: start + match[0].length });
  };
  for (const match of title.matchAll(/\b(?:not\s+(?:serial(?:ly)?\s+)?numbered|non[-\s]?numbered|unnumbered|no\s+(?:serial\s+number|print\s+run))\b/gi)) add(match, 'no');
  for (const match of title.matchAll(/\b\d{1,4}\s*\/\s*\d{1,5}\b|\b(?:serial(?:ly)?\s*numbered|numbered|print\s*run)\s*[:#=-]?\s*\/?\s*\d{1,5}(?:\s*\/\s*\d{1,5})?\b/gi)) {
    const start = match.index!;
    const end = start + match[0].length;
    if (seasons.some(span => start >= span.start && end <= span.end)) continue;
    if (witnesses.some(witness => witness.state === 'no' && start < witness.end && end > witness.start)) continue;
    const before = title.slice(Math.max(0, start - 32), start);
    if (/\b(?:centering|not|non|no)\s*[:=-]?\s*$/i.test(before)) continue;
    if (/^50\s*\/\s*50$/.test(match[0]) && /\+\s*$/.test(before) && /^\s*\+/.test(title.slice(end))) continue;
    // Unlabelled four-digit year fractions with an unresolved role do not prove numbering.
    if (/^(?:18|19|20)\d{2}\s*\/\s*\d{2,4}$/.test(match[0])
      && !/^\s*(?:serial(?:ly)?\s*numbered|print\s*run)\b/i.test(title.slice(end))) continue;
    add(match, 'yes');
  }
  const states = new Set(witnesses.map(witness => witness.state));
  return { state: states.size > 1 ? 'conflicted' : witnesses[0]?.state ?? 'unknown', seasons, witnesses };
}
