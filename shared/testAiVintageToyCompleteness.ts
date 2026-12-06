import { meaningfulMetadataText, metadataBooleanState, readMetadataValue } from './testAiMetadataValues';
import { normalizeMarketplaceTitle, titleCompletenessState, type TitlePackagingState } from './testAiTitleEvidence';

const CARDED = /\b(?:carded|moc|mint\s+on\s+card|on\s+card|blister\s+(?:card|pack))\b/;
const INCOMPLETE = /\b(?:incomplete|not\s+complete|partial|missing|parts?\s+missing|parts?\s+only|for\s+parts)\b/;
const OPENED = /\b(?:opened|resealed|re\s+sealed|unsealed|recarded|re\s+carded|loose|open\s+(?:blister|card|packaging)|(?:not|no|without)\s+(?:longer\s+)?(?:sealed|carded|moc|mint\s+on\s+card|on\s+card|blister(?:\s+(?:card|pack))?)|(?:empty|only|replacement)\s+(?:(?:backing|backer)\s+)?(?:card|blister|packaging)|(?:card|blister|packaging)\s+only)\b/;
const WRAPPERS = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata', 'raw']);
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const COMPLETE_FIELDS = new Set(['complete', 'iscomplete', 'completeness', 'completeinbox']);
const PACKAGING_FIELDS = new Set(['packagingtype', 'packagetype', 'packaging', 'sealedstatus', 'sealstatus', 'sealed', 'factorysealed']);
const ACCESSORY_FIELDS = new Set(['accessoriesincluded', 'accessories']);
// NFRB is a common one-letter transposition of NRFB (Never Removed From Box).
// Keep this bounded to the observed abbreviation; do not apply broad fuzzy
// matching to arbitrary title text.
const NRFB_OR_NIB = /\b(?:nrfb|nfrb|nib|new\s+in\s+box)\b/;

/** Explicit toy completeness only. Incomplete never matches the word complete. */
export function vintageToyExplicitCompleteness(value: unknown): TitlePackagingState {
  const boolean = metadataBooleanState(value);
  if (boolean) return boolean;
  const text = normalizeMarketplaceTitle(meaningfulMetadataText(value));
  if (INCOMPLETE.test(text)) return 'no';
  if (/\b(?:complete|cib|complete\s+in\s+box|100\s+percent\s+complete)\b/.test(text) || NRFB_OR_NIB.test(text)) return 'yes';
  return 'unknown';
}

/** Vintage Toys convention: NRFB/NIB means the box is present and the contents include accessories. */
export function vintageToyAccessoriesIncludedState(title: unknown, allowStandaloneNew = false): TitlePackagingState {
  const text = normalizeMarketplaceTitle(title);
  if (!text) return 'unknown';
  if (/(?:missing|no|without)\s+(?:any\s+)?accessories?\b/.test(text)) return 'no';
  return NRFB_OR_NIB.test(text) || allowStandaloneNew && /\bnew\b/.test(text) ? 'yes' : 'unknown';
}

/** Contradiction-only raw observations: a preferred display alias cannot erase No.
 * Only known provider wrappers/named aspects are traversed; no transported scores,
 * comparison rows, visual assertions, or arbitrary nested objects are evidence.
 */
function contraryCardedMetadata(candidate: unknown): string | null {
  let reason: string | null = null, remaining = 2048;
  const seen = new WeakSet<object>();
  const observe = (field: string, value: unknown) => {
    for (const child of Array.isArray(value) ? value.slice(0, 256) : [value]) {
      const text = meaningfulMetadataText(child), normalized = normalizeMarketplaceTitle(text);
      if (!text) continue;
      const fieldKey = key(field);
      if (COMPLETE_FIELDS.has(fieldKey) && vintageToyExplicitCompleteness(child) === 'no') reason ??= `Candidate ${field} explicitly says ${text}; Carded cannot establish completeness.`;
      if (PACKAGING_FIELDS.has(fieldKey) && (OPENED.test(normalized) || /\b(?:unboxed|not\s+sealed|no\s+packaging)\b/.test(normalized)
        || /^(?:sealedstatus|sealstatus|sealed|factorysealed)$/.test(fieldKey) && metadataBooleanState(child) === 'no')) reason ??= `Candidate ${field} explicitly says ${text}; unopened Carded completeness is unconfirmed.`;
      if (ACCESSORY_FIELDS.has(fieldKey) && (metadataBooleanState(child) === 'no' || INCOMPLETE.test(normalized))) reason ??= `Candidate ${field} explicitly says ${text}; missing accessories contradict complete Carded contents.`;
    }
  };
  const visit = (value: unknown, depth: number): void => {
    if (depth > 6 || remaining-- <= 0 || reason) return;
    if (typeof value === 'string') {
      if (value.length > 200000 || !/^\s*[\[{]/.test(value)) return;
      try { visit(JSON.parse(value), depth + 1); } catch { /* malformed wrappers provide no facts */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { for (const entry of value.slice(0, 256)) visit(entry, depth + 1); return; }
    const record = value as Record<string, unknown>, entries = Object.entries(record).slice(0, 512);
    const label = readMetadataValue(record, ['name', 'key', 'label', 'propertyName']);
    for (const [field, child] of entries) {
      if (label && /^(?:value|values|propertyvalue)$/.test(key(field))) observe(label, child);
      if (COMPLETE_FIELDS.has(key(field)) || PACKAGING_FIELDS.has(key(field)) || ACCESSORY_FIELDS.has(key(field))) observe(field, /^other$/i.test(String(child ?? '').trim()) ? readMetadataValue(record, [field]) : child);
      if (WRAPPERS.has(key(field))) visit(child, depth + 1);
    }
  };
  visit(candidate, 0);
  return reason;
}

export type VintageToyCardedCompleteness = { state: TitlePackagingState; witness: string; reason: string | null };

/** Rich's Vintage Toy business rule: clean Carded/MOC implies complete contents.
 * This does not certify a seal, infer accessories, or grant pricing authority.
 * Other categories must continue using their existing title completeness parser.
 */
export function vintageToyCardedCompleteness(title: unknown, candidate?: unknown): VintageToyCardedCompleteness | null {
  const text = normalizeMarketplaceTitle(title), match = text.match(CARDED);
  if (!match) return null;
  const witness = match[0];
  // Negative clauses such as never opened are not observations of opening.
  // Mask only bounded complete clauses; a separate contrary clause still wins.
  const claims = text.replace(/\b(?:never|not)\s+(?:opened|resealed|re\s+sealed|recarded|re\s+carded)\b/g, ' ')
    .replace(/\b(?:no\s+missing|not\s+missing(?:\s+any)?)\s+(?:parts?|pieces?|accessories?)\b/g, ' ');
  if (INCOMPLETE.test(claims) || /\b(?:no|without)\s+(?:parts?|pieces?|accessories?)\b/.test(claims)) return { state: 'no', witness, reason: 'Candidate title explicitly declares incomplete or missing contents; Carded cannot establish completeness.' };
  if (OPENED.test(claims)) return { state: 'unknown', witness, reason: 'Candidate title declares opened, resealed, loose, negated Carded, or packaging-only contents; Carded completeness is unconfirmed.' };
  const reason = contraryCardedMetadata(candidate);
  if (reason) return { state: 'unknown', witness, reason };
  return { state: 'yes', witness, reason: null };
}

export function vintageToyTitleCompletenessState(title: unknown, candidate?: unknown): TitlePackagingState {
  const carded = vintageToyCardedCompleteness(title, candidate);
  if (carded) return carded.state;
  const explicit = vintageToyExplicitCompleteness(title);
  return explicit === 'unknown' ? titleCompletenessState(title) : explicit;
}
