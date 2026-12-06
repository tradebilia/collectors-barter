import { meaningfulMetadataText, metadataBooleanState, readMetadataValue } from './testAiMetadataValues';
import { compareComparableGrades, parseComparableGrade, readSourceGradeClaimsFromTitle, TITLE_GRADE_OBSERVATION_PATTERN, type ComparableGrade } from './testAiGradeComparison';

/** Toy metadata evidence only. No weights, ranking, image or approval authority. */
export type VintageToyEvidenceField = 'brand' | 'publisherBrand' | 'franchise' | 'vehicleName' | 'modelNumber' | 'year' | 'releaseYear' | 'vehicleType' | 'packagingType' | 'workingFeatures' | 'certificationCompany' | 'grade' | 'tagsAttached';
export type VintageToyFieldStatus = 'match' | 'different' | 'unknown';
export type VintageToyFieldObservation = { field: string; value: string; source: 'structured' | 'title'; path: string; gradeComparable?: ComparableGrade; comparableValue?: string };
export type VintageToyFieldEvidenceInput = { field: VintageToyEvidenceField; target: unknown; candidate: unknown; targetTitle?: string; candidateTitle?: string; itemType?: string };
export type VintageToyFieldAssessment = {
  targetValue: string; candidateValue: string; titleDerivedValue: string;
  status: VintageToyFieldStatus; structuredStatus: VintageToyFieldStatus; titleStatus: VintageToyFieldStatus;
  targetConflicted: boolean; candidateConflicted: boolean; fallbackUsed: boolean;
  targetObservations: VintageToyFieldObservation[]; candidateObservations: VintageToyFieldObservation[];
  titleObservations: VintageToyFieldObservation[]; witness?: VintageToyFieldObservation;
  explanation?: string; truncated?: true;
};
export const VINTAGE_TOY_FIELD_ALIASES: Readonly<Record<VintageToyEvidenceField, readonly string[]>> = {
  brand: ['brand', 'manufacturer'], publisherBrand: ['publisherBrand', 'publisher', 'brand'],
  franchise: ['franchise', 'series', 'line', 'toyLine', 'Series/Franchise'],
  vehicleName: ['vehicleName'], modelNumber: ['modelNumber', 'itemNumber', 'itemNo', 'model', 'setNumber', 'setNo', 'catalogNumber', 'catalogNo', 'productCode'], year: ['year', 'releaseYear'], releaseYear: ['releaseYear', 'year'],
  vehicleType: ['vehicleType', 'type'], packagingType: ['packagingType', 'packageType', 'packaging'],
  workingFeatures: ['workingFeatures', 'features'], certificationCompany: ['certificationCompany', 'gradingCompany', 'grader'],
  grade: ['grade', 'numericGrade', 'professionalGrade', 'finalGrade'], tagsAttached: ['tagsAttached', 'tags'],
};
export function isVintageToyEvidenceField(field: string): field is VintageToyEvidenceField { return Object.prototype.hasOwnProperty.call(VINTAGE_TOY_FIELD_ALIASES, field); }
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
function bare(value: unknown): string { return meaningfulMetadataText(value).replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+title\)\s*$/i, '').trim(); }
function text(value: unknown): string {
  return bare(value).normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/\bhotwheels\b/g, 'hot wheels')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const WRAPPERS = new Set(['normalizedStructuredMetadata', 'structuredMetadata', 'soldCompsMetadata', 'fullItemDetails', 'itemDetails', 'item_details', 'details', 'itemSpecifics', 'item_specifics', 'localizedAspects', 'specifics', 'aspects', 'metadata', 'rawMetadata', 'raw', 'providerMetadata'].map(key));
/** Read bounded originals, not the lossy flattened winner or transported awards. */
export function readVintageToyFieldObservations(input: unknown, field: VintageToyEvidenceField): { observations: VintageToyFieldObservation[]; truncated: boolean } {
  const aliases = VINTAGE_TOY_FIELD_ALIASES[field], accepted = new Set(aliases.map(key));
  const observations: VintageToyFieldObservation[] = [], seen = new WeakSet<object>();
  let budget = 2048, truncated = false;
  function add(name: string, value: unknown, path: string, record?: Record<string, unknown>) {
    if (!accepted.has(key(name))) return;
    if (Array.isArray(value) && value.length > 256) truncated = true;
    for (const [index, entry] of (Array.isArray(value) ? value.slice(0, 256) : [value]).entries()) {
      if (--budget < 0) { truncated = true; return; }
      if (entry !== null && typeof entry === 'object') continue;
      if (typeof entry === 'string' && entry.length > 4096) { truncated = true; continue; }
      const resolved = /^other$/i.test(String(entry ?? '').trim()) && record ? readMetadataValue(record, [name, ...aliases]) : meaningfulMetadataText(entry);
      if (resolved) observations.push({ field: name, value: resolved, source: 'structured', path: path + (Array.isArray(value) ? `[${index}]` : '') });
    }
  }
  function visit(value: unknown, depth: number, path: string) {
    if (depth > 6 || --budget < 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (!/^\s*[\[{]/.test(value)) return;
      if (value.length > 200000) { truncated = true; return; }
      try { visit(JSON.parse(value), depth + 1, path); } catch { /* Not evidence. */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length > 256) truncated = true;
      value.slice(0, 256).forEach((child, index) => visit(child, depth + 1, `${path}[${index}]`));
      return;
    }
    const record = value as Record<string, unknown>, entries = Object.entries(record);
    if (entries.length > 512) truncated = true;
    const bounded = entries.slice(0, 512);
    const name = readMetadataValue(record, ['name', 'key', 'label', 'propertyName']);
    const values = bounded.filter(([name]) => ['value', 'values', 'propertyvalue'].includes(key(name)));
    if (name && values.length) {
      values.forEach(([valueKey, child]) => add(name, child, `${path}.${name}.${valueKey}`, record));
      return;
    }
    for (const [name, child] of bounded) add(name, child, path ? `${path}.${name}` : name, record);
    // Custom-only legacy targets still resolve, but do not overwrite any original.
    if (!bounded.some(([name]) => accepted.has(key(name)))) {
      const custom = readMetadataValue(record, aliases);
      const customName = bounded.find(([name]) => aliases.some(alias => key(name) === `custom${key(alias)}`))?.[0];
      if (custom && customName) observations.push({ field: aliases[0], value: custom, source: 'structured', path: path ? `${path}.${customName}` : customName });
    }
    for (const [name, child] of bounded) if (WRAPPERS.has(key(name))) visit(child, depth + 1, path ? `${path}.${name}` : name);
  }
  visit(input, 0, '');
  // Alias order is display preference only; never remove another observation.
  observations.sort((a, b) => aliases.findIndex(alias => key(alias) === key(a.field)) - aliases.findIndex(alias => key(alias) === key(b.field)));
  return { observations, truncated };
}

const VEHICLE_FAMILIES: ReadonlyArray<readonly [string, string]> = [
  ['spaceship', 'spaceship|space ship|rocket'], ['aircraft', 'aircraft|airplane|plane|jet'],
  ['boat', 'boat|ship|yacht'], ['motorcycle', 'motorcycle|motorbike'], ['train', 'train|locomotive'],
  ['truck', 'truck|pickup|semi'], ['car', 'car|coupe|sedan|roadster|automobile'],
];
export function vintageToyVehicleTypeComparable(value: unknown): string {
  const normalized = text(value);
  for (const [family, aliases] of VEHICLE_FAMILIES) if (new RegExp(`^(?:${aliases})$`, 'i').test(normalized)) return family;
  return normalized; // Custom values remain exact; material is not body type.
}
export function vintageToyCompanyComparable(value: unknown): string {
  return text(value).replace(/\s+(?:grading(?:\s+services)?|cards|comics)$/, '');
}
function vintageToyBrandFamily(value: string): string | null {
  return /^playmates(?: toys)?$/.test(value) ? 'playmates' : null;
}
function year(value: unknown): string | null {
  return bare(value).match(/^(?:(?:release\s*year|year)\s*[:=\-]?\s*)?((?:17|18|19|20)\d{2})$/i)?.[1] ?? null;
}
type Packaging = { form?: string; seal?: string; notForm?: string; notSeal?: string };
function packaging(value: unknown): Packaging {
  const normalized = text(value), result: Packaging = {};
  if (/^(?:not|no longer) (?:carded|moc|mint on card)$/.test(normalized)) result.notForm = 'carded';
  else if (/^(?:not|no longer) loose$/.test(normalized)) result.notForm = 'loose';
  else if (/^(?:not|no longer) boxed$/.test(normalized)) result.notForm = 'boxed';
  else if (/^(?:not|no longer) sealed$/.test(normalized)) result.notSeal = 'sealed';
  else if (/^(?:sealed carded|carded sealed|factory sealed carded)$/.test(normalized)) { result.form = 'carded'; result.seal = 'sealed'; }
  else if (/^(?:carded|moc|mint on card|on card|blister(?: card| pack)?)$/.test(normalized)) result.form = 'carded';
  else if (/^(?:loose|unboxed|no box|boxless|no original box)$/.test(normalized)) result.form = 'loose';
  else if (/^(?:boxed|box|original box)$/.test(normalized)) result.form = 'boxed';
  else if (/^(?:sealed|factory sealed|unopened)(?: box)?$/.test(normalized)) { result.seal = 'sealed'; if (/ box$/.test(normalized)) result.form = 'boxed'; }
  else if (/^(?:opened|open|unsealed)$/.test(normalized)) result.seal = 'opened';
  return result;
}
function packagingStatus(left: unknown, right: unknown): VintageToyFieldStatus {
  const a = packaging(left), b = packaging(right);
  if (a.form && a.form === b.notForm || b.form && b.form === a.notForm || a.seal && a.seal === b.notSeal || b.seal && b.seal === a.notSeal) return 'different';
  if (a.form && b.form && a.form !== b.form || a.seal && b.seal && a.seal !== b.seal) return 'different';
  if (a.form && b.form && a.form === b.form || a.seal && b.seal && a.seal === b.seal) return 'match';
  if (a.form || a.seal || b.form || b.seal || a.notForm || b.notForm || a.notSeal || b.notSeal) return 'unknown';
  return text(left) && text(right) ? text(left) === text(right) ? 'match' : 'different' : 'unknown';
}
/** Known family-to-child direction only. Two specific lines remain distinct. */
export function vintageToyFranchiseComparable(value: unknown): string { return text(value); }
function mastersUniverseFamily(value: string): string | null {
  const normalized = value.replace(/\bthe\b/g, '').replace(/\s+/g, ' ').trim();
  return normalized === 'masters of universe' || normalized === 'motu' || normalized === 'he man' ? 'masters of universe' : null;
}
function teenageMutantNinjaTurtlesFamily(value: string): string | null {
  return /^(?:teenage mutant ninja turtles|tmnt)$/.test(value) ? 'teenage mutant ninja turtles' : null;
}
function giJoeFamily(value: string): string | null {
  // Provider feeds vary between "GI Joe", "G.I. Joe", and the official
  // subtitle "G.I. Joe: A Real American Hero". These are one franchise;
  // unrelated franchise names remain strict contradictions.
  return /^g\s*i\s*joe(?:\s+a\s+real\s+american\s+hero)?$/.test(value.replace(/\s*:\s*/g, ' ').trim()) ? 'gi joe' : null;
}
export function compareVintageToyFieldValues(field: VintageToyEvidenceField, left: unknown, right: unknown): VintageToyFieldStatus {
  if (field === 'grade') return compareComparableGrades(left, right, { allowBareNumeric: true, category: 'vintage_toys' });
  if (!bare(left) || !bare(right)) return 'unknown';
  if (field === 'year' || field === 'releaseYear') {
    if (/\b(?:17|18|19|20)\d{2}['’]?s\b/i.test(bare(left)) || /\b(?:17|18|19|20)\d{2}['’]?s\b/i.test(bare(right))) return 'unknown';
    const a = year(left), b = year(right); return a && b ? a === b ? 'match' : 'different' : 'unknown';
  }
  if (field === 'workingFeatures' || field === 'tagsAttached') { const a = metadataBooleanState(bare(left)), b = metadataBooleanState(bare(right)); return a && b ? a === b ? 'match' : 'different' : 'unknown'; }
  if (field === 'packagingType') return packagingStatus(left, right);
  const a = field === 'vehicleType' ? vintageToyVehicleTypeComparable(left) : field === 'certificationCompany' ? vintageToyCompanyComparable(left) : text(left);
  const b = field === 'vehicleType' ? vintageToyVehicleTypeComparable(right) : field === 'certificationCompany' ? vintageToyCompanyComparable(right) : text(right);
  if (!a || !b) return 'unknown';
  if (a === b) return 'match';
  if ((field === 'brand' || field === 'publisherBrand') && vintageToyBrandFamily(a) && vintageToyBrandFamily(a) === vintageToyBrandFamily(b)) return 'match';
  if (field === 'franchise' && a === 'hot wheels' && /^(?:hot wheels (?:treasure hunt|super treasure hunt))$/.test(b)) return 'match';
  // Marketplace feeds sometimes put the character name in the Franchise /
  // Series aspect. MOTU, Masters of the Universe, and He-Man are the same
  // bounded franchise family for this comparison; unrelated franchises stay
  // strict contradictions.
  if (field === 'franchise' && mastersUniverseFamily(a) && mastersUniverseFamily(a) === mastersUniverseFamily(b)) return 'match';
  if (field === 'franchise' && teenageMutantNinjaTurtlesFamily(a) && teenageMutantNinjaTurtlesFamily(a) === teenageMutantNinjaTurtlesFamily(b)) return 'match';
  if (field === 'franchise' && giJoeFamily(a) && giJoeFamily(a) === giJoeFamily(b)) return 'match';
  // eBay sometimes exposes the franchise as `Batman` and the related
  // localized Series aspect as `The Animated Series`. That qualifier is a
  // presentation of the Batman franchise, not a second competing franchise.
  // Keep this equivalence deliberately bounded; unrelated families such as
  // Batman versus Marvel must remain contradictory.
  if (field === 'franchise' && ((a === 'batman' && b === 'the animated series') || (b === 'batman' && a === 'the animated series'))) return 'match';
  return 'different';
}
function negated(title: string, start: number, end: number): boolean {
  return /\b(?:not|no|non|without|never|fake|faux|replica|reproduction|no longer)(?:[\s-]+(?:a|an|is|by|for|yet|factory))*[\s-]*$/i.test(title.slice(Math.max(0, start - 64), start))
    || /^\s*(?:style|like|candidate|ready|possible|maybe|\?)(?:\b|$)/i.test(title.slice(end));
}
function tokenPhrase(title: string, value: string): string | null {
  const normalized = text(title), phrase = text(value);
  return phrase && ` ${normalized} `.includes(` ${phrase} `) ? phrase : null;
}
function actualTitleSpans(title: string, value: string): RegExpMatchArray[] {
  const phrase = text(value);
  if (!phrase) return [];
  const tokens = phrase.split(' ').map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = phrase === 'hot wheels' ? 'hot[\\s_-]*wheels' : tokens.join('[\\s\\W_]+');
  return [...title.matchAll(new RegExp(`\\b${pattern}\\b`, 'gi'))];
}
function actualTitlePhrase(title: string, value: string): string | null {
  return actualTitleSpans(title, value)[0]?.[0] ?? null;
}
const COMPANIES = 'PSA|AFA|CAS|UKG|CGC|CBCS|BGS|BVG|BCCG|SGC|PCGS|NGC|WATA|VGA|HGA|CSG|ISA|GMA|PSE|ASG|PMG|ICG|ANACS|AMG';
const KNOWN_BRANDS = ['Hot Wheels', 'Matchbox', 'Nintendo', 'Hasbro', 'Mattel', 'Playmates', 'Playmates Toys', 'Corgi', 'Tyco', 'Ty', 'Kenner', 'Steiff', 'Monogram', 'Texas Instruments', 'Parker Brothers'];
const KNOWN_FRANCHISES = ['Hot Wheels', 'Matchbox', 'Nintendo', 'Batman', 'Batmania', 'Transformers', 'Star Wars', 'Disney', 'GI Joe', 'G.I. Joe', 'Masters of the Universe', 'MOTU', 'He-Man', 'Teenage Mutant Ninja Turtles', 'TMNT'];
function titleObservations(field: VintageToyEvidenceField, title: string, expected: string): VintageToyFieldObservation[] {
  const result: VintageToyFieldObservation[] = [];
  function push(value: string) { if (value && !result.some(o => o.value === value)) result.push({ field, value, source: 'title', path: 'title' }); }
  function pushGrade(value: string, gradeComparable: ComparableGrade) {
    if (!result.some(o => o.value === value && JSON.stringify(o.gradeComparable) === JSON.stringify(gradeComparable)))
      result.push({ field, value, source: 'title', path: 'title', gradeComparable });
  }
  function scan(pattern: RegExp, capture = 0) {
    for (const match of title.matchAll(pattern)) if (!negated(title, match.index ?? 0, (match.index ?? 0) + match[0].length)) push(match[capture].trim());
  }
  if (field === 'grade') {
    // The shared claim's scalar omits trailing uncertainty. Preserve its full
    // comparable fact, and the original source clause when that suffix matters.
    for (const claim of readSourceGradeClaimsFromTitle(title, { category: 'vintage_toys' }))
      pushGrade(claim.comparable.qualifierUncertain ? title : claim.grade, claim.comparable);
    scan(new RegExp(`\\b(?:${COMPANIES})\\s+(?:grade\\s*)?(?:unknown|unreadable|unspecified|\\?)(?=\\s|$)`, 'gi'));
    // CAS/UKG reuse the shared exact grade grammar; no global grader expansion.
    for (const match of title.matchAll(new RegExp(`\\b(CAS|UKG)(?=\\b|\\d)\\s*[:=-]?\\s*(?:graded\\s*)?(?:grade\\s*[:=-]?\\s*)?\\(?\\s*(${TITLE_GRADE_OBSERVATION_PATTERN})(?![\\d.+])`, 'gi'))) {
      const end = (match.index ?? 0) + match[0].length;
      if (negated(title, match.index ?? 0, end) || /[A-Za-z0-9_+]/.test(title[end] ?? '') && !/\s$/.test(match[0])) continue;
      let grade = match[2].trim();
      while (grade.endsWith(')') && (grade.match(/\)/g)?.length ?? 0) > (grade.match(/\(/g)?.length ?? 0)) grade = grade.slice(0, -1).trim();
      const comparable = parseComparableGrade(grade, { allowBareNumeric: true, category: 'vintage_toys' });
      if (!comparable) continue;
      const following = title.slice(end);
      // Same trailing uncertainty and token boundaries as the shared reader.
      if (/^\s*(?:grade\s+)?qualifiers?\s*[:=-]?\s*(?:unknown|unreadable|unspecified|\?)/i.test(following)
        || /^\s*[-]\s*[A-Z?]/i.test(following) || /^\s*\(/.test(following)
        || (grade.match(/\(/g)?.length ?? 0) > (grade.match(/\)/g)?.length ?? 0)) comparable.qualifierUncertain = true;
      pushGrade(comparable.qualifierUncertain ? title : grade, comparable);
    }
  } else if (field === 'certificationCompany') {
    scan(new RegExp(`\\b(?:${COMPANIES})(?=\\b|\\d)`, 'gi'));
    // Only affirmative certification wording or a grader-bound grade supports a title company.
    return result.filter(o => {
      const expression = new RegExp(`\\b${o.value}(?=\\b|\\d)`, 'gi');
      return [...title.matchAll(expression)].some(m => {
        const start = m.index ?? 0, end = start + m[0].length;
        if (negated(title, start, end)) return false;
        const before = title.slice(Math.max(0, start - 40), start), after = title.slice(end);
        return /\b(?:graded|certified|slabbed|encapsulated)(?:\s+by)?\s*$/i.test(before)
          || /^\s*(?:graded|certified|slabbed|encapsulated)\b/i.test(after)
          || new RegExp(`^\\s*[:=-]?\\s*(?:grade\\s*[:=-]?\\s*)?(?:[QC]\\s*)?${TITLE_GRADE_OBSERVATION_PATTERN}(?![\\d.+])`, 'i').test(after);
      });
    });
  } else if (field === 'workingFeatures') {
    scan(/\b(?:working\s+features?|operational\s+features?)\s*[:=\-]\s*(yes|no|true|false|1|0)\b/gi, 1);
    // In vintage-toy listings, NIB means New in Box. For this operational
    // field it is affirmative evidence that the toy is working/usable. The
    // same bounded rule applies to an unqualified "Unused" listing: it is
    // affirmative evidence that the feature has not been used, unless the
    // title explicitly says the item is non-working or for parts.
    const explicitNonWorking = /\b(?:not\s+working|does\s+not\s+work|non[-\s]?working|dead|for\s+parts|parts\s+only)\b/i.test(title);
    if (!explicitNonWorking) {
      for (const match of title.matchAll(/\b(?:NIB|new\s+in\s+box|unused)\b/gi)) {
        const start = match.index ?? 0;
        if (!negated(title, start, start + match[0].length)) push('Yes');
      }
    }
  } else if (field === 'tagsAttached') {
    scan(/\b(?:with\s+tags?|tags?\s+attached)\b/gi); scan(/\b(?:no\s+tags?|without\s+tags?|tags?\s+missing)\b/gi);
    return result.map(o => ({ ...o, value: /\b(?:no|without|missing)\b/i.test(o.value) ? 'No' : 'Yes' }));
  } else if (field === 'vehicleType') {
    const masked = title.replace(/\bspace[\s-]+ship\b/gi, 'spaceship');
    for (const [, aliases] of VEHICLE_FAMILIES) {
      for (const match of masked.matchAll(new RegExp(`\\b(?:${aliases})\\b`, 'gi'))) if (!negated(masked, match.index ?? 0, (match.index ?? 0) + match[0].length)) push(match[0]);
    }
  } else if (field === 'modelNumber') {
    // Prefer explicit labels. They distinguish an item/model number from a
    // year, grade, piece count, or other ordinary number in a marketplace title.
    scan(/\b(?:model|item|set|catalog|product)\s*(?:no\.?|number|#|code)?\s*[:=-]?\s*([A-Z]{0,8}\s*[-/]?\s*\d{2,12}[A-Z0-9-]*|\d{2,12}[A-Z]?)\b/gi, 1);
    scan(/\b(?:model|item|set|catalog|product)\s*(?:no\.?|number|#|code)?\s*[:=-]?\s*([A-Z][A-Z0-9-]{1,15})\b/gi, 1);
    // Numeric model numbers are common in toy titles. Exclude four-digit
    // years so a release/manufacture year is never treated as the model.
    for (const match of title.matchAll(/\b([A-Z]{1,8}[-/]?\d{2,12}[A-Z0-9-]*|\d{3,12})\b/gi)) {
      const value = match[1].trim();
      if (/^(?:17|18|19|20)\d{2}$/.test(value)) continue;
      if (!negated(title, match.index ?? 0, (match.index ?? 0) + match[0].length)) push(value);
    }
  } else if (field === 'packagingType') {
    scan(/\b(?:mint\s+on\s+card|on\s+card|blister\s+(?:card|pack)|carded|moc|loose|unboxed|no\s+(?:original\s+)?box|boxless|boxed|factory\s+sealed(?:\s+box)?|sealed(?:\s+box)?|unopened\s+box|opened|unsealed)\b/gi);
    for (const match of title.matchAll(/\bwith\s+box\b/gi)) {
      if (!negated(title, match.index ?? 0, (match.index ?? 0) + match[0].length)) push('Boxed');
    }
    // NFRB is the common one-letter transposition of NRFB; keep the alias
    // narrow so unrelated abbreviations do not become boxed evidence.
    for (const match of title.matchAll(/\b(?:NRFB|NFRB|NIB|new\s+in\s+box)\b/gi)) {
      if (!negated(title, match.index ?? 0, (match.index ?? 0) + match[0].length)) push('Boxed');
    }
    // A contrary negative is a real observation, not evidence for its opposite.
    for (const match of title.matchAll(/\b(?:not|no longer)\s+(?:carded|moc|mint\s+on\s+card|loose|boxed|sealed)\b/gi)) push(match[0]);
  } else if (field === 'year' || field === 'releaseYear') {
    const dates: string[] = [];
    for (const match of title.matchAll(/\b(?:17|18|19|20)\d{2}\b/g)) {
      const start = match.index ?? 0, before = title.slice(Math.max(0, start - 48), start), after = title.slice(start + 4);
      const labeled = /\b(?:release\s*year|released(?:\s+in)?|year\s+of\s+manufacture|manufactur(?:ed|e)(?:\s+year|\s+in)?|year)\s*[:=-]?\s*$/i.test(before)
        && !/\b(?:vehicle|model)\s+year\s*[:=-]?\s*$/i.test(before);
      const completedPieceCount = /\b\d+\s+(?:pieces?|pcs|parts?)\s*$/i.test(before);
      if (!labeled && (/[$£€#]\s*$/.test(before) || /\b(?:auction(?:\s+(?:ends?|ended|closing))?|transaction|sold|sale|purchase|purchased)\b/i.test(before) || (!completedPieceCount && /\b(?:date|cert(?:ificate|ification)?|price|cost|grade|rating|score|pieces?|count|quantity|set|model|item|stock|catalog|lot)(?:\s*(?:number|no|id))?\s*[:#=-]?\s*$/i.test(before))
        || new RegExp(`\\b(?:${COMPANIES})\\s*[:=-]?\\s*$`, 'i').test(before)
        || /^\s*(?:pieces?|pcs|parts?|dollars?|usd|gbp|eur)\b/i.test(after))) continue;
      // A year immediately identifying a real-world vehicle model is not its toy release.
      if (!labeled && /^\s+(?:plymouth|ford|chevrolet|chevy|dodge|pontiac|ferrari|mustang|cuda|corvette)\b/i.test(after)) continue;
      if (!negated(title, start, start + 4)) dates.push(match[0]);
    }
    const distinctYears = [...new Set(dates)];
    // A slash-separated or otherwise multi-year title does not identify one
    // exact release year. Preserve every observed year for transparency, but
    // expose the group as one unknown observation so it earns no points and
    // cannot be treated as a definite mismatch.
    if (distinctYears.length > 1) {
      push(distinctYears.join('/'));
      return result;
    }
    for (const value of distinctYears) {
      const index = title.indexOf(value);
      const surrounding = index >= 0 ? title.slice(index, index + value.length + 2) : value;
      push(/^(?:17|18|19|20)\d{2}['’]?s$/i.test(surrounding.trim()) ? `${value}s (approximate decade)` : value);
    }
  } else if (field === 'vehicleName') {
    for (const match of actualTitleSpans(title, expected)) {
      const start = match.index ?? 0, end = start + match[0].length;
      if (negated(title, start, end)) continue;
      const before = text(title.slice(0, start)), after = title.slice(end);
      // A model generation/number/designation adjacent to the requested identity is substantive.
      const suffix = after.match(/^[\s\W_]*?(i{1,3}|iv|v|vi{0,3}|ix|x|\d+|jr|junior|mk|mark|version)\b/i);
      if (suffix && !/^(?:17|18|19|20)\d{2}$/.test(suffix[1])) {
        if (!negated(title, start, end + suffix[0].length)) push(title.slice(start, end + suffix[0].length));
      } else if (/\b(?:19\d{2}|20\d{2}|\d{2})$/.test(before) && /^\d{2}\b/.test(text(expected))) {
        const prefix = title.slice(0, start).match(/\b(?:19\d{2}|20\d{2}|\d{2})\W*$/);
        push(title.slice(prefix?.index ?? start, end));
      } else push(match[0]);
    }
    scan(/\bvehicle\s+name\s*[:=]\s*([^;|]+)/gi, 1);
  } else if (field === 'franchise') {
    // Specific Hot Wheels children must pass the family association below,
    // even when their wording is also the requested target phrase.
    for (const value of [...KNOWN_FRANCHISES, expected].filter(value => Boolean(value) && !/^hot wheels (?:super )?treasure hunt$/.test(text(value)))) for (const match of actualTitleSpans(title, value)) {
      const start = match.index ?? 0, end = start + match[0].length;
      if (negated(title, start, end)) continue;
      if (text(value) !== 'hot wheels') {
        push(mastersUniverseFamily(text(value)) ? 'Masters of the Universe' : match[0]);
        continue;
      }
      // A child owns its own affirmative span in the same bounded family
      // clause. Never specialize from an unrelated/negated whole-title hit.
      const children = [...title.matchAll(/\b(?:super[\s_-]+)?treasure[\s_-]+hunt\b/gi)].filter(child => {
        const childStart = child.index ?? 0, childEnd = childStart + child[0].length, gap = title.slice(end, childStart);
        return childStart >= end && childStart - end <= 64 && !/[;|.!?]/.test(gap)
          && !/\b(?:matchbox|corgi|tyco)\b/i.test(gap) && !negated(title, childStart, childEnd);
      });
      if (!children.length) push(match[0]);
      for (const child of children) {
        const value = title.slice(start, (child.index ?? 0) + child[0].length);
        if (!result.some(o => o.value === value)) result.push({ field, value, source: 'title', path: 'title', comparableValue: `hot wheels ${text(child[0])}` });
      }
    }
    scan(/\b(?:franchise|series\/franchise|toy\s+line)\s*[:=]\s*([^;|]+)/gi, 1);
  } else {
    for (const value of [...KNOWN_BRANDS, expected].filter(Boolean)) {
      const phrase = tokenPhrase(title, value);
      if (!phrase) continue;
      const normalized = text(title), start = normalized.indexOf(phrase);
      if (negated(normalized, start, start + phrase.length)) continue;
      push(actualTitlePhrase(title, value) ?? phrase);
    }
    scan(/\b(?:brand|manufacturer|publisher)\s*[:=]\s*([^;|]+)/gi, 1);
  }
  return result;
}
function known(field: VintageToyEvidenceField, value: string | ComparableGrade): boolean {
  if (field === 'grade') return typeof value !== 'string' || Boolean(parseComparableGrade(value, { allowBareNumeric: true, category: 'vintage_toys' }));
  if (typeof value !== 'string') return false;
  if (field === 'year' || field === 'releaseYear') return Boolean(year(value));
  if (field === 'workingFeatures' || field === 'tagsAttached') return Boolean(metadataBooleanState(value));
  return Boolean(text(value));
}
function isUnknownPlaceholder(value: unknown): boolean {
  const normalized = bare(value);
  return !normalized || /^(?:unknown|n\/?a|not\s+provided|not\s+specified|none)$/i.test(normalized);
}
function observationFact(field: VintageToyEvidenceField, observation: VintageToyFieldObservation, normalize: (observation: VintageToyFieldObservation) => string): string | ComparableGrade {
  return field === 'grade' && observation.gradeComparable ? observation.gradeComparable : observation.comparableValue ?? normalize(observation);
}
function conflict(field: VintageToyEvidenceField, observations: VintageToyFieldObservation[], normalize: (observation: VintageToyFieldObservation) => string = o => o.value): VintageToyFieldStatus {
  let unresolved = false;
  for (const [index, a] of observations.entries()) for (const b of observations.slice(index + 1)) {
    const aFact = observationFact(field, a, normalize), bFact = observationFact(field, b, normalize);
    const ab = compareVintageToyFieldValues(field, aFact, bFact), ba = compareVintageToyFieldValues(field, bFact, aFact);
    // Directional franchise specialization is compatible internally; two children aren't.
    if (ab === 'different' && ba === 'different') return 'different';
    if (ab === 'unknown' && ba === 'unknown') {
      // Packaging carries two independent dimensions: form (Carded/Loose/
      // Boxed) and seal state (Sealed/Opened). A title may provide both, such
      // as "MOC ... Sealed". Those observations are complementary, not an
      // unresolved contradiction; only contrary forms or seals are conflicts.
      if (field === 'packagingType') {
        const leftPackaging = packaging(aFact), rightPackaging = packaging(bFact);
        if ((leftPackaging.form && rightPackaging.seal) || (leftPackaging.seal && rightPackaging.form)) continue;
      }
      // The numeric field can be explicitly known even when a title's NM
      // condition descriptor is absent from that scalar. Keep its independent
      // title comparison unresolved, but do not discard a genuine structured
      // match. Numeric plus, uncertainty, and actual qualifiers stay strict.
      const left = field === 'grade' ? a.gradeComparable ?? parseComparableGrade(normalize(a), { allowBareNumeric: true, category: 'vintage_toys' }) : null;
      const right = field === 'grade' ? b.gradeComparable ?? parseComparableGrade(normalize(b), { allowBareNumeric: true, category: 'vintage_toys' }) : null;
      const compatibleNumericDescriptor = left && right && a.source !== b.source
        && left.numeric === right.numeric && left.plus === right.plus
        && !left.qualifierUncertain && !right.qualifierUncertain
        && !left.qualifiers.length && !right.qualifiers.length
        && ((!left.designation && right.designation === 'NM') || (!right.designation && left.designation === 'NM'));
      if (!compatibleNumericDescriptor) unresolved = true;
    }
  }
  return unresolved ? 'unknown' : 'match';
}
function display(observations: VintageToyFieldObservation[], conflicted: boolean): string {
  if (conflicted) return `Conflicted (${[...new Set(observations.map(o => `${o.path || o.field}=${o.value}`))].slice(0, 16).join('; ')})`;
  return observations[0]?.value || 'Unknown';
}
/** Same candidate-owned assessment supplies scorer, canonical row, title hint and selected witness. */
export function assessVintageToyFieldEvidence(options: VintageToyFieldEvidenceInput): VintageToyFieldAssessment {
  const { field } = options, targetRead = readVintageToyFieldObservations(options.target, field), candidateRead = readVintageToyFieldObservations(options.candidate, field);
  const targetTitle = options.targetTitle ?? '', candidateTitle = options.candidateTitle ?? '';
  const truncated = targetRead.truncated || candidateRead.truncated || targetTitle.length > 4096 || candidateTitle.length > 4096;
  const echoGuard = field === 'brand' || field === 'publisherBrand' || field === 'franchise';
  const targetOriginal = targetRead.observations;
  const candidateOriginal = candidateRead.observations.filter(o => {
    // A structured grade above 100 is invalid provider metadata, not a real
    // conflict. Remove it before combining structured and title evidence so a
    // valid title grade becomes the final determination.
    if (field === 'grade' && o.source === 'structured'
      && !parseComparableGrade(o.value, { allowBareNumeric: true, category: 'vintage_toys' })) return false;
    // A literal Unknown/NA from a transport or provider projection is not a
    // candidate declaration. Keeping it would make the structured branch say
    // "different" even when the title contains the matching identity.
    if (isUnknownPlaceholder(o.value)) return false;
    if (echoGuard && text(o.value) === text(candidateTitle)) return false;
    // A prior projection may transport its display-only conflict summary back
    // onto the candidate (for example, franchise: "Conflicted (...)"). It is
    // not a new marketplace observation and must not override equivalent raw
    // localized aspects that are still present. Genuine contrary observations
    // remain in the stream and continue to produce a hard difference.
    if (field === 'franchise' && /^\s*conflicted\s*\(/i.test(String(o.value))) return false;
    return true;
  });
  const operational = field === 'workingFeatures' || field === 'tagsAttached';
  const target = operational ? targetOriginal.filter(o => known(field, o.value)) : targetOriginal;
  const candidate = operational ? candidateOriginal.filter(o => known(field, o.value)) : candidateOriginal;
  const fallbackUsed = field === 'vehicleName' && !target.length && Boolean(bare(targetTitle));
  if (fallbackUsed) target.push({ field, value: targetTitle, source: 'title', path: 'target.title' });
  const targetTitleClaims = field === 'grade' || field === 'certificationCompany' || field === 'year' || field === 'releaseYear' || field === 'modelNumber'
    ? titleObservations(field, targetTitle.slice(0, 4096), target[0]?.value ?? '') : [];
  const title = titleObservations(field, candidateTitle.slice(0, 4096), target[0]?.value ?? '');
  const allTarget = [...target, ...targetTitleClaims], allCandidate = [...candidate, ...title];
  function vehicleContext(input: unknown, title: string): string[] {
    if (field !== 'vehicleName') return [];
    const brands = [...readVintageToyFieldObservations(input, 'brand').observations,
      ...titleObservations('brand', title.slice(0, 4096), '')];
    const years = [...readVintageToyFieldObservations(input, 'year').observations,
      ...titleObservations('year', title.slice(0, 4096), '')];
    return [...(conflict('brand', brands) === 'match' ? brands.map(o => text(o.value)) : []),
      ...(conflict('year', years) === 'match' ? years.map(o => year(o.value)).filter((v): v is string => Boolean(v)) : [])];
  }
  const targetContext = vehicleContext(options.target, targetTitle), candidateContext = vehicleContext(options.candidate, candidateTitle);
  function normalizedObservation(observation: VintageToyFieldObservation, context: string[]): string {
    if (field !== 'vehicleName') return observation.value;
    let normalized = ` ${text(observation.value)} `;
    for (const value of context) normalized = normalized.split(` ${value} `).join(' ');
    return normalized.trim();
  }
  const normalizedTarget = (o: VintageToyFieldObservation) => normalizedObservation(o, targetContext);
  const normalizedCandidate = (o: VintageToyFieldObservation) => normalizedObservation(o, candidateContext);
  const targetConflict = conflict(field, allTarget, normalizedTarget), candidateConflict = conflict(field, allCandidate, normalizedCandidate);
  const targetConflicted = targetConflict === 'different', candidateConflicted = candidateConflict === 'different';
  const expected = allTarget[0] ? observationFact(field, allTarget[0], normalizedTarget) : undefined;
  function compareCandidate(observation: VintageToyFieldObservation): VintageToyFieldStatus {
    const actual = observationFact(field, observation, normalizedCandidate);
    // A generic title does not declare a known child. Structured child aliases
    // and explicit TH/STH differences still use the strict comparator.
    if (field === 'franchise' && observation.source === 'title' && text(actual) === 'hot wheels'
      && /^hot wheels (?:super )?treasure hunt$/.test(text(expected))) return 'unknown';
    return compareVintageToyFieldValues(field, expected, actual);
  }
  function status(observations: VintageToyFieldObservation[]): VintageToyFieldStatus {
    if (!expected || !known(field, expected) || !observations.length) return 'unknown';
    const comparisons = observations.map(compareCandidate);
    // A matching witness controls the field when the remaining observations
    // are unresolved. This is important for titles such as "MOC ... Sealed":
    // MOC is the explicit carded-form evidence, while Sealed only supplies a
    // compatible seal detail and cannot erase the carded match. A genuine
    // contrary observation still wins and remains a conflict.
    return comparisons.includes('different') ? 'different' : comparisons.includes('match') ? 'match' : 'unknown';
  }
  const structuredStatus = status(candidate), titleStatus = status(title);
  // Vintage Toys marketplace records can carry a mistyped release year in
  // structured metadata while the seller's title clearly names the actual
  // item year. Keep the raw structured/title disagreement visible through
  // candidateConflicted and candidateValue, but let an explicit title year
  // that matches the target control the effective field result. A title year
  // that differs from the target does not receive this exception.
  const titleResolvesCandidateYearConflict = (field === 'year' || field === 'releaseYear')
    && candidateConflicted && titleStatus === 'match';
  let result: VintageToyFieldStatus = titleResolvesCandidateYearConflict ? 'match'
    : targetConflicted || candidateConflicted ? 'different'
    : truncated || targetConflict === 'unknown' || candidateConflict === 'unknown' ? 'unknown'
    : structuredStatus === 'different' || titleStatus === 'different' ? 'different'
    : candidate.length ? structuredStatus : titleStatus;
  if (!expected && !targetConflicted && !candidateConflicted) result = 'unknown';
  const witness = result === 'match' ? candidate.find(o => compareCandidate(o) === 'match')
    ?? title.find(o => compareCandidate(o) === 'match') : undefined;
  const descriptions = operational ? candidateOriginal.filter(o => !known(field, o.value)) : [];
  const candidateValue = display(candidateConflicted ? allCandidate : candidate, candidateConflicted);
  return {
    targetValue: display(targetConflicted ? allTarget : allTarget, targetConflicted),
    candidateValue: candidateValue === 'Unknown' && descriptions.length ? `${descriptions.map(o => o.value).join('; ')} (nonoperational description; operational status Unknown)` : candidateValue,
    titleDerivedValue: title.length ? `${display(title, conflict(field, title) === 'different')}${field === 'year' || field === 'releaseYear' ? '' : ' (detected in title)'}` : 'Unknown',
    status: result, structuredStatus, titleStatus: targetConflicted || conflict(field, title) === 'different' ? 'different' : titleStatus,
    targetConflicted, candidateConflicted, fallbackUsed,
    targetObservations: targetOriginal, candidateObservations: candidateOriginal, titleObservations: title,
    ...(witness ? { witness } : {}), ...(truncated ? { truncated: true as const } : {}),
    ...(descriptions.length ? { explanation: `Nonoperational descriptions: ${descriptions.map(o => `${o.path || o.field}=${o.value}`).join('; ')}. Only explicit Boolean operational status can score.` } : {}),
  };
}
