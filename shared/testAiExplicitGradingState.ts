import { meaningfulMetadataText, metadataBooleanState, readMetadataValue, STRUCTURED_GRADE_ALIASES } from './testAiMetadataValues';
import { parseComparableGrade, readSourceGradeClaimsFromTitle } from './testAiGradeComparison';
import { isSportsCardBoxProduct } from './testAiSportsCardBoxPolicy';
import { canonicalSportsCardGradingCompany } from './testAiSportsCardMetadata';
import { assessSportsCardOfferedProduct } from './testAiSportsCardOfferedProduct';

export type ExplicitGradingWitness = { field: string; source: 'structured' | 'title'; value: string };
export type ExplicitGradingObservation = ExplicitGradingWitness & {
  state: 'raw' | 'graded' | 'unknown'; kind: 'explicit' | 'grade' | 'grader';
};
export type ExplicitGradingState = {
  state: 'raw' | 'graded' | 'unknown' | 'conflicted'; witness?: ExplicitGradingWitness;
  observations: ExplicitGradingObservation[]; truncated?: true;
};
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
const STATES = ['isgraded', 'graded', 'gradingstatus', 'gradingstate'];
const GRADES = new Set(STRUCTURED_GRADE_ALIASES.map(key));
const GRADERS = new Set(['certificationcompany', 'gradingcompany', 'grader']);
const WRAPPERS = ['normalizedStructuredMetadata', 'structuredMetadata', 'soldCompsMetadata', 'fullItemDetails',
  'itemDetails', 'item_details', 'details', 'itemSpecifics', 'item_specifics', 'specifics', 'aspects', 'metadata', 'rawMetadata'].map(key);
const RECOGNIZED_GRADER = /^(?:PSA|AFA|CGC|CBCS|PGX|BGS|BVG|BCCG|SGC|PCGS|NGC|WATA|VGA|HGA|CSG|ISA|GMA|PSE|ASG|PMG|ICG|ANACS|BBCE|Beckett(?:\s+Grading\s+Services)?|Certified\s+Guaranty\s+Company|Professional\s+Sports\s+Authenticator|Numismatic\s+Guaranty\s+(?:Company|Corporation))$/i;
const RAW_TITLE = /\b(?:raw|ungraded|not[\s-]*(?:professionally[\s-]+)?graded)\b/gi;
const POSITIVE_TITLE = /\b(?:graded|slabbed|encapsulated)\b/gi;
const NEGATED = /\b(?:not|no|non|never|without|fake|faux|replica|reproduction|un)(?:[-\s]+(?:a|an|is|yet|professionally|being|been|by|for))*[-\s]*$/i;
const UNCERTAIN_TITLE_SUFFIX = /^\s*(?:style|like|candidate|ready|possible|maybe|\?)/i;

/**
 * A standalone BBCE token identifies the authenticator for Sports Card
 * unopened products; no Certified/Sealed/FASC phrase is required. Other
 * contexts retain the established contextual forms. Negative and uncertain
 * mentions never supply an affirmative company claim.
 */
export function titleCertificationCompany(title: unknown, options: {
  category?: unknown; itemType?: unknown; productFormat?: unknown;
} = {}): string {
  const text = typeof title === 'string' ? title : '';
  const category = String(options.category ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  const itemType = String(options.itemType ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  const unopenedContext = category === 'sports_cards' && /unopened|box_set|sealed_box|bundle|product/.test(itemType);
  if (unopenedContext) {
    const mentions = [...text.matchAll(/\bBBCE\b/gi)];
    const uncertainSuffix = (value: string) => UNCERTAIN_TITLE_SUFFIX.test(value.replace(/^[\s/,:;(\u2010-\u2015-]+/, ' '));
    // An opposing explicit claim cannot be hidden by repeating BBCE later.
    const denied = /\b(?:not|no|without|never)[\s-]+(?:BBCE|authentic(?:ated|ation)?|certif(?:ied|ication))\b|\b(?:unauthenticated|uncertified)\b/i.test(text);
    for (const mention of mentions) {
      const start = mention.index ?? 0;
      const before = text.slice(0, start).replace(/\(\s*$/, '');
      const after = text.slice(start + mention[0].length).replace(/^\s*\)/, '');
      // Optional adjoining words are inspected only to reject uncertainty,
      // never as a prerequisite for recognizing the company token.
      const afterQualifier = after.replace(/^[\s/:-]+(?:certified?|authentic(?:ated|ation)?|sealed|wrapped|tape(?:\s+intact)?|type\s+intact|FASC)\b/i, '').replace(/^\s*\)/, '');
      if (!denied && !NEGATED.test(before)
        && !/\b(?:maybe|possibly|possible|potentially|suspected)(?:[\s-]+(?:a|an|is|by|from))*[\s-]*$/i.test(before)
        && !uncertainSuffix(after) && !uncertainSuffix(afterQualifier)) return 'BBCE';
    }
    if (mentions.length) return '';
  }
  const boxContext = isSportsCardBoxProduct(options.category, options.itemType, options.productFormat, text);
  const pattern = boxContext
    ? /\(\s*BBCE\s*\)|\bBBCE(?:\s+(?:type\s+intact|certified?|tape\s+intact|authentic(?:ated|ation)?)|[\s/:-]+FASC)\b|\bBaseball\s+Card\s+Exchange\b/gi
    : /\bBBCE(?:\s+(?:type\s+intact|certified?|tape\s+intact|authentic(?:ated|ation)?)|[\s/:-]+FASC)\b|\bBaseball\s+Card\s+Exchange\b/gi;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (match[0].startsWith('(') && (
      /^\s*(?:[-,:]\s*)?(?:tape|wrap|wrapping|packaging)\b/i.test(text.slice(start + match[0].length))
      || /\b(?:not|no|without|never)[\s-]+(?:BBCE|authentic(?:ated|ation)?|certif(?:ied|ication))\b|\b(?:unauthenticated|uncertified)\b/i.test(text)
    )) continue;
    if (!NEGATED.test(text.slice(0, start))
      && !/\b(?:maybe|possibly|possible|potentially|suspected)(?:[\s-]+(?:a|an|is|by|from))*[\s-]*$/i.test(text.slice(0, start))
      && !UNCERTAIN_TITLE_SUFFIX.test(text.slice(start + match[0].length))) return 'BBCE';
  }
  return '';
}

/** Facts only, not scoring or stale-field cleanup. Callers own category policy (including Disney Pins). */
export function determineExplicitGradingState(
  input: unknown, options: { category?: string; title?: unknown; identityValues?: readonly unknown[]; itemType?: unknown; productFormat?: unknown } = {},
): ExplicitGradingState {
  const observations: ExplicitGradingObservation[] = [];
  const seen = new WeakSet<object>();
  let remaining = 2048, truncated = false;
  const root = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null;
  const videoGames = key(options.category ?? '') === 'videogames';
  const vintageToys = key(options.category ?? '') === 'vintagetoys';
  const sportsCards = key(options.category ?? '') === 'sportscards';
  const bbceBoxAuthentication = isSportsCardBoxProduct(options.category,
    options.itemType ?? root?.itemType, options.productFormat ?? root?.productFormat, options.title ?? root?.title);
  function add(name: string, value: unknown, field: string): void {
    const normalized = key(name);
    const kind = STATES.includes(normalized) ? 'explicit'
      : GRADES.has(normalized) || (videoGames && normalized === 'gamegrade') ? 'grade'
      : GRADERS.has(normalized) ? 'grader' : null;
    if (!kind) return;
    const values = Array.isArray(value) ? value.slice(0, 256) : [value];
    if (Array.isArray(value) && value.length > 256) truncated = true;
    for (const entry of values) {
      if (remaining-- <= 0) { truncated = true; return; }
      if (entry !== null && typeof entry === 'object') continue;
      if (typeof entry === 'string' && entry.length > 200000) { truncated = true; continue; }
      const text = meaningfulMetadataText(entry);
      let state: ExplicitGradingObservation['state'] = 'unknown';
      if (kind === 'explicit') {
        const boolean = metadataBooleanState(entry);
        if (boolean === 'no' || /^(?:raw|ungraded|not[\s-]*graded)$/i.test(text)) state = 'raw';
        if (boolean === 'yes' || /^(?:graded|slabbed)$/i.test(text)) state = 'graded';
      } else if (kind === 'grade' && parseComparableGrade(entry, { allowBareNumeric: true, category: options.category })) state = 'graded';
      else if (kind === 'grader' && ((sportsCards ? Boolean(canonicalSportsCardGradingCompany(text) && /^(?:PSA|AFA|CGC|CBCS|PGX|BGS|BVG|BCCG|SGC|PCGS|NGC|WATA|VGA|HGA|CSG|ISA|GMA|PSE|ASG|PMG|ICG|ANACS|BBCE)$/i.test(canonicalSportsCardGradingCompany(text)!)) : RECOGNIZED_GRADER.test(text))
        || vintageToys && /^(?:CAS|UKG)(?:\s+Grading)?$/i.test(text))) state = 'graded';
      if (kind === 'grader' && bbceBoxAuthentication && /^BBCE$/i.test(text)) state = 'unknown';
      observations.push({ field, source: 'structured', value: text || String(entry ?? ''), state, kind });
    }
  }
  function visit(value: unknown, depth: number, path: string): void {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (!/^\s*[\[{]/.test(value)) return;
      if (value.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(value), depth + 1, path); } catch { /* Invalid wrapper is not evidence. */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length > 256) truncated = true;
      value.slice(0, 256).forEach((child, index) => visit(child, depth + 1, `${path}[${index}]`));
      return;
    }
    const record = value as Record<string, unknown>;
    const entries = Object.entries(record);
    if (entries.length > 512) truncated = true;
    const bounded = entries.slice(0, 512);
    const namedField = readMetadataValue(record, ['name', 'key', 'label', 'propertyName']);
    const namedValues = bounded.filter(([name]) => ['value', 'values', 'propertyvalue'].includes(key(name)));
    if (namedField && namedValues.length) {
      for (const [name, child] of namedValues) add(namedField, child, `${path}.${namedField}.${name}`);
      return;
    }
    // Originals remain separate: no first-value projection or Other/custom substitution.
    bounded.sort(([a], [b]) => (STATES.indexOf(key(a)) + 1 || 99) - (STATES.indexOf(key(b)) + 1 || 99));
    for (const [name, child] of bounded) add(name, child, path ? `${path}.${name}` : name);
    const wrappers = bounded.filter(([name]) => WRAPPERS.includes(key(name))
      || (vintageToys || sportsCards) && ['localizedaspects', 'raw', 'providermetadata'].includes(key(name)))
      .sort(([a], [b]) => WRAPPERS.indexOf(key(a)) - WRAPPERS.indexOf(key(b)));
    for (const [name, child] of wrappers) visit(child, depth + 1, path ? `${path}.${name}` : name);
  }
  if (root) visit(root, 0, '');
  const suppliedTitle = options.title !== undefined ? options.title : root?.title;
  const title = typeof suppliedTitle === 'string' ? suppliedTitle.normalize('NFKC').trim() : '';
  if (title.length > 200000) truncated = true;
  else if (title) {
    const rawSpans: Array<{ start: number; end: number }> = [];
    const identityRawSpans: Array<{ start: number; end: number }> = [];
    const identitySpans: Array<{ start: number; end: number }> = [];
    const identities = options.identityValues ?? [];
    if (identities.length > 128) truncated = true;
    for (const identity of identities.slice(0, 128)) {
      const value = meaningfulMetadataText(identity).normalize('NFKC');
      if (value.length > 4096) { truncated = true; continue; }
      if (!value || !/\braw\b/i.test(value)) continue;
      const lower = title.toLowerCase(), phrase = value.toLowerCase();
      let start = lower.indexOf(phrase);
      while (start !== -1) {
        if (remaining-- <= 0) { truncated = true; break; }
        identitySpans.push({ start, end: start + phrase.length });
        start = lower.indexOf(phrase, start + phrase.length);
      }
    }
    for (const match of title.matchAll(RAW_TITLE)) {
      const start = match.index ?? 0;
      if (/^raw$/i.test(match[0]) && identitySpans.some(span => start >= span.start && start < span.end)) {
        identityRawSpans.push({ start, end: start + match[0].length }); continue;
      }
      if (NEGATED.test(title.slice(Math.max(0, start - 64), start))) continue;
      if (remaining-- <= 0) { truncated = true; break; }
      // Mask uncertain raw wording too: it is not a raw assertion, but must
      // not hide an independently valid grade elsewhere in the title.
      rawSpans.push({ start, end: start + match[0].length });
      if (UNCERTAIN_TITLE_SUFFIX.test(title.slice(start + match[0].length))) continue;
      observations.push({ field: 'title', source: 'title', value: match[0], state: 'raw', kind: 'explicit' });
    }
    for (const match of title.matchAll(POSITIVE_TITLE)) {
      const start = match.index ?? 0;
      if (rawSpans.some(span => start >= span.start && start < span.end)
        || NEGATED.test(title.slice(Math.max(0, start - 64), start))
        || UNCERTAIN_TITLE_SUFFIX.test(title.slice(start + match[0].length))) continue;
      if (remaining-- <= 0) { truncated = true; break; }
      observations.push({ field: 'title', source: 'title', value: match[0], state: 'graded', kind: 'explicit' });
    }
    // The shared title parser rejects all raw wording. Mask independent raw tokens
    // only, retaining 'not' for negative clauses so they cannot invent a positive.
    let gradeTitle = title;
    for (const span of [...rawSpans, ...identityRawSpans].sort((a, b) => b.start - a.start)) {
      const token = title.slice(span.start, span.end);
      gradeTitle = gradeTitle.slice(0, span.start) + (/^not/i.test(token) ? 'not ' : ' ') + gradeTitle.slice(span.end);
    }
    gradeTitle = gradeTitle.replace(/\b(?:not|never|no|without)\s+(?:(?:yet|professionally|been|being)\s+)*(?:graded|slabbed|encapsulated)\b/gi, 'not');
    const offeredSet = sportsCards && assessSportsCardOfferedProduct({ title, raw: root ?? {}, category: options.category }).form === 'card_set';
    const memberGradeTitle = offeredSet && /\b(?:with|including|includes?|featuring|w\s*\/)\b[\s\S]*\b(?:PSA|BGS|SGC|CGC)\b/i.test(gradeTitle);
    for (const claim of memberGradeTitle ? [] : readSourceGradeClaimsFromTitle(gradeTitle, { category: options.category })) {
      if (remaining-- <= 0) { truncated = true; break; }
      observations.push({ field: 'title', source: 'title',
        value: claim.grader ? `${claim.grader} ${claim.grade}` : claim.grade, state: 'graded', kind: 'grade' });
    }
    const titleCompany = titleCertificationCompany(title, {
      category: options.category, itemType: options.itemType ?? root?.itemType,
      productFormat: options.productFormat ?? root?.productFormat,
    });
    if (titleCompany) observations.push({ field: 'title', source: 'title', value: titleCompany,
      state: bbceBoxAuthentication && titleCompany === 'BBCE' ? 'unknown' : 'graded', kind: 'grader' });
    // CAS and UKG already exist in the toy form. Their affirmative title
    // claims must veto a raw bonus without extending any other category.
    if (vintageToys) for (const match of gradeTitle.matchAll(/\b(?:CAS|UKG)\b/gi)) {
      const start = match.index ?? 0;
      const before = gradeTitle.slice(Math.max(0, start - 64), start);
      const after = gradeTitle.slice(start + match[0].length);
      if (NEGATED.test(before) || UNCERTAIN_TITLE_SUFFIX.test(after)
        || !(/(?:graded|grading|certified|slabbed)\s*$/i.test(before)
          || /^\s*(?:graded|grading|certified|\d{1,3}(?:\.\d+)?\b)/i.test(after))) continue;
      if (remaining-- <= 0) { truncated = true; break; }
      observations.push({ field: 'title', source: 'title', value: match[0].toUpperCase(), state: 'graded', kind: 'grader' });
    }
  }
  const raw = observations.some(observation => observation.state === 'raw');
  const graded = observations.some(observation => observation.state === 'graded');
  const state = raw && graded ? 'conflicted' : truncated ? 'unknown' : raw ? 'raw' : graded ? 'graded' : 'unknown';
  const winner = state === 'raw' || state === 'graded' ?
    observations.find(observation => observation.state === state && observation.source === 'structured' && observation.kind === 'explicit')
      ?? observations.find(observation => observation.state === state && observation.source === 'structured')
      ?? observations.find(observation => observation.state === state && observation.source === 'title') : undefined;
  return { state, observations, ...(winner ? { witness: { field: winner.field, source: winner.source, value: winner.value } } : {}),
    ...(truncated ? { truncated: true as const } : {}) };
}
