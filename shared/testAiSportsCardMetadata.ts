import { collectOriginalMetadataObservations, type OriginalMetadataObservation } from './testAiMetadataValues';
import { sportsCardSeasonSpans } from './testAiSportsCardTitleEvidence';

/** Comparison views only. These helpers never enrich originals, score or approve a source. */
export type SportsCardMetadataField = 'gradingCompany' | 'sport' | 'manufacturer' | 'setName' | 'player';
export type SportsCardMetadataStatus = 'match' | 'different' | 'unknown';
export type SportsCardMetadataRole = 'entity' | 'taxonomy' | 'generic' | 'mixed' | 'autograph_authenticator' | 'unknown' | 'missing';
export type SportsCardMetadataWitness = {
  inputSide: 'target' | 'candidate'; originalField: string; raw: unknown; physicalPath: string;
  sourceChannel: 'structured' | 'title'; canonical: string | null; entities: string[];
  role: SportsCardMetadataRole; recognized: boolean; unresolved: boolean; seasons?: number[][];
};
export type SportsCardMetadataAssessment = {
  field: SportsCardMetadataField; status: SportsCardMetadataStatus;
  targetValue: string | null; candidateValue: string | null;
  targetConflicted: boolean; candidateConflicted: boolean; truncated: boolean;
  targetObservations: SportsCardMetadataWitness[]; candidateObservations: SportsCardMetadataWitness[];
  witness?: SportsCardMetadataWitness; reason: string;
};
export type SportsCardMetadataAssessmentInput = {
  field: SportsCardMetadataField; target: unknown; candidate: unknown;
  targetTitle?: string; candidateTitle?: string; category?: unknown;
};

const SCALAR_LIMIT = 4096;
const TITLE_LIMIT = 20000;
const MISSING = /^(?:unknown|other|n\s*\/?\s*a|not\s+applicable|not\s+(?:available|provided|specified|known)|null|undefined|none|unspecified|unavailable|missing|unreadable|see\s+(?:details|description)|refer\s+to\s+(?:details|description)|[-–—?]+)$/i;
function scalar(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > SCALAR_LIMIT) return null;
  const text = value.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return text && !MISSING.test(text) ? text : null;
}
function label(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function words(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function questionable(value: string): boolean {
  return /\?|\b(?:not|no|without|fake|style|possibly|maybe|uncertain|replica|imitation)\b/i.test(value);
}

// Complete entity names, not substring or first-token recognition.
const GRADERS: Readonly<Record<string, string>> = {
  psa: 'PSA', 'professional sports authenticator': 'PSA', 'professional sports authenticator (psa)': 'PSA',
  bgs: 'BGS', bvg: 'BVG', bccg: 'BCCG', sgc: 'SGC', cgc: 'CGC', csg: 'CSG', hga: 'HGA',
  'cgc cards': 'CGC', 'tag grading': 'TAG',
  isa: 'ISA', gma: 'GMA', ksa: 'KSA', tag: 'TAG', wata: 'WATA',
};
const AUTOGRAPH_COMPANIES = /^(?:psa\s*\/\s*dna|professional sports authenticator\s*\/\s*dna(?:\s*\(psa\s*\/\s*dna\))?)$/i;
/** Unknown meaningful company names stay distinct. PSA/DNA is not physical-card PSA. */
export function canonicalSportsCardGradingCompany(value: unknown): string | null {
  const text = scalar(value);
  if (!text || questionable(text)) return null;
  if (AUTOGRAPH_COMPANIES.test(text)) return 'PSA/DNA';
  const normalized = text.toLowerCase().replace(/\(\s*psa\s*\)/, '(psa)').replace(/\s*\(/, ' (');
  if (/[(),;/&]/.test(text) && !GRADERS[normalized]) return null;
  return GRADERS[normalized] ?? text.toUpperCase();
}

const SPORTS: Readonly<Record<string, string>> = {
  baseball: 'Baseball', mlb: 'Baseball', 'major league baseball': 'Baseball', 'major league baseball mlb': 'Baseball',
  basketball: 'Basketball', nba: 'Basketball', 'national basketball association': 'Basketball', 'national basketball association nba': 'Basketball',
  hockey: 'Hockey', 'ice hockey': 'Hockey', nhl: 'Hockey', 'national hockey league': 'Hockey', 'national hockey league nhl': 'Hockey',
  football: 'Football', 'american football': 'Football', nfl: 'Football', 'national football league': 'Football', 'national football league nfl': 'Football',
  'field hockey': 'Field Hockey', soccer: 'Soccer', 'association football': 'Soccer', golf: 'Golf', tennis: 'Tennis',
  boxing: 'Boxing', wrestling: 'Wrestling', cricket: 'Cricket', rugby: 'Rugby', softball: 'Softball',
  racing: 'Racing', 'auto racing': 'Racing', motorsport: 'Racing', nascar: 'Racing', volleyball: 'Volleyball', lacrosse: 'Lacrosse',
};
type SportParts = { entities: string[]; unresolved: boolean; meaningful: boolean };
function sportParts(value: unknown, depth = 0, budget = { remaining: 2048 }): SportParts {
  if (depth > 6 || budget.remaining-- <= 0) return { entities: [], unresolved: true, meaningful: false };
  if (Array.isArray(value)) {
    const members = value.slice(0, 256).map(member => sportParts(member, depth + 1, budget));
    return { entities: [...new Set(members.flatMap(m => m.entities))], unresolved: value.length > 256 || members.some(m => m.unresolved), meaningful: members.some(m => m.meaningful) };
  }
  const text = scalar(value);
  if (!text) return { entities: [], unresolved: value !== null && value !== undefined && typeof value !== 'string' || typeof value === 'string' && value.length > SCALAR_LIMIT, meaningful: false };
  const whole = SPORTS[words(text)];
  if (whole) return { entities: [whole], unresolved: false, meaningful: true };
  const members = text.split(/[,;\/&]|\s+and\s+|\s*[-–—]\s*/i).map(part => scalar(part)).filter((part): part is string => Boolean(part)).map(words);
  const entities = members.map(part => SPORTS[part]).filter((part): part is string => Boolean(part));
  return { entities: [...new Set(entities)], unresolved: members.some(part => !SPORTS[part]), meaningful: true };
}
export function canonicalSportsCardSport(value: unknown): string | null {
  const parsed = sportParts(value);
  return !parsed.unresolved && parsed.entities.length === 1 ? parsed.entities[0] : null;
}
/** Every meaningful member must agree; a known opposite wins over an unknown member. */
export function sportsCardSportsAgree(target: unknown, candidate: unknown): boolean | null {
  const a = sportParts(target), b = sportParts(candidate);
  if (a.entities.length > 1 || b.entities.length > 1) return false;
  if (a.entities.some(x => b.entities.some(y => x !== y))) return false;
  return !a.unresolved && !b.unresolved && a.entities.length === 1 && b.entities.length === 1 ? true : null;
}

const MANUFACTURERS: Readonly<Record<string, string>> = {
  opc: 'O-Pee-Chee', 'o pee chee': 'O-Pee-Chee', ud: 'Upper Deck', 'upper deck': 'Upper Deck', upperdeck: 'Upper Deck',
  topps: 'Topps', 'the topps company': 'Topps', panini: 'Panini', 'panini america': 'Panini',
  fleer: 'Fleer', 'fleer corporation': 'Fleer', 'fleer corp': 'Fleer', donruss: 'Donruss', 'don russ': 'Donruss',
  score: 'Score', bowman: 'Bowman', 'bowman gum company': 'Bowman', 'pro set': 'Pro Set', proset: 'Pro Set',
  skybox: 'SkyBox', 'sky box': 'SkyBox', itg: 'In The Game', 'in the game': 'In The Game',
  'press pass': 'Press Pass', 'action packed': 'Action Packed', leaf: 'Leaf', pacific: 'Pacific',
};
function producerParts(value: unknown): { canonical: string | null; recognized: boolean; role: SportsCardMetadataRole } {
  const text = scalar(value);
  if (!text) return { canonical: null, recognized: false, role: 'missing' };
  const normalized = words(text);
  if (questionable(text)) return { canonical: null, recognized: false, role: 'unknown' };
  if (SPORTS[normalized]) return { canonical: null, recognized: true, role: 'taxonomy' };
  if (MANUFACTURERS[normalized]) return { canonical: MANUFACTURERS[normalized], recognized: true, role: 'entity' };
  // A whole known producer with a whole known taxonomy qualification only.
  for (const [alias, entity] of Object.entries(MANUFACTURERS)) {
    if (!normalized.startsWith(alias + ' ')) continue;
    const qualifier = normalized.slice(alias.length + 1);
    if (SPORTS[qualifier]) return { canonical: entity, recognized: true, role: 'entity' };
  }
  if (/[,;/&]/.test(text)) return { canonical: null, recognized: false, role: 'unknown' };
  return { canonical: normalized, recognized: false, role: 'entity' };
}
export function canonicalSportsCardManufacturer(value: unknown): string | null { return producerParts(value).canonical; }

const GENERIC_SET = /^(?:(?:(?:factory|hand collated|sealed|unopened|complete|full|base|trading card|card)\s+)*(?:set|collection|box|pack|case)(?:\s+(?:complete|sealed|unopened))?|complete|sealed|factory sealed|unopened|single(?: card)?|lot|bundle)$/i;
function releaseParts(value: unknown, sport?: string | null): { canonical: string | null; role: SportsCardMetadataRole; unresolved: boolean; seasons: number[][] } {
  const text = scalar(value);
  if (!text) return { canonical: null, role: 'missing', unresolved: typeof value === 'string' && value.length > SCALAR_LIMIT, seasons: [] };
  const spans = sportsCardSeasonSpans(text);
  const seasons = spans.map(span => span.years);
  let view = text;
  if (spans.length) {
    if (!['Hockey', 'Basketball'].includes(sport ?? '') || spans.length > 1) return { canonical: null, role: 'mixed', unresolved: true, seasons };
    for (const span of [...spans].reverse()) view = view.slice(0, span.start) + ' ' + view.slice(span.end);
  }
  // Nonadjacent/unknown ranges cannot become equality after compaction.
  if (/\b(?:18|19|20)\d{2}\s*(?:[-/–—]|to)\s*\d{2,4}\b/i.test(view)) return { canonical: null, role: 'mixed', unresolved: true, seasons };
  view = view.replace(/^\s*(?:18|19|20)\d{2}\b\s*/, '').replace(/\s+\b(?:18|19|20)\d{2}\s*$/, '').trim();
  const normalized = words(view);
  if (!normalized || GENERIC_SET.test(normalized)) return { canonical: null, role: 'generic', unresolved: false, seasons };
  if (questionable(view)) return { canonical: null, role: 'unknown', unresolved: true, seasons };
  const maker = MANUFACTURERS[normalized];
  return { canonical: maker ?? normalized, role: 'entity', unresolved: false, seasons };
}
/** No sport context is invented: a season-bearing release needs the richer assessment. */
export function canonicalSportsCardSetName(value: unknown): string | null { return releaseParts(value).canonical; }

const PLAYER_DESCRIPTOR = /\b(?:star\s+rookie|rookie(?:\s+card)?|rc|hof|hall\s+of\s+fame|all[-\s]star|mvp|base\s+card|pitcher|catcher|outfielder|quarterback|forward|defenceman|defenseman|goalie)\b/i;
function playerParts(value: unknown): { canonical: string | null; entities: string[]; role: SportsCardMetadataRole; unresolved: boolean } {
  const text = scalar(value);
  if (!text) return { canonical: null, entities: [], role: 'missing', unresolved: typeof value === 'string' && value.length > SCALAR_LIMIT };
  const normalized = words(text);
  const members = text.split(/\s+(?:and|with|versus|vs\.?)\s+|[;&/]|,(?!\s*(?:jr\.?|sr\.?)\b)/i);
  if (members.length > 1) {
    const parsed = members.map(member => playerParts(member));
    return { canonical: null, entities: parsed.flatMap(p => p.entities), role: 'mixed', unresolved: parsed.some(p => p.unresolved) };
  }
  const generationSuffix = normalized.match(/^(.+?\s+(?:jr|sr|ii|iii|iv))\s+(.+)$/i);
  if (generationSuffix) return { canonical: null, entities: [generationSuffix[1]], role: 'mixed', unresolved: true };
  const descriptor = text.search(PLAYER_DESCRIPTOR);
  if (descriptor >= 0) {
    const prefix = words(text.slice(0, descriptor));
    const person = /^(?:[\p{L}]+\s+){1,3}[\p{L}]+$/u.test(prefix) ? prefix : null;
    return { canonical: null, entities: person ? [person] : [], role: 'mixed', unresolved: true };
  }
  if (questionable(text) || !/^(?:[\p{L}\p{N}]+\s+){1,3}[\p{L}\p{N}]+$/u.test(normalized)) return { canonical: null, entities: [], role: 'unknown', unresolved: true };
  return { canonical: normalized, entities: [normalized], role: 'entity', unresolved: false };
}
export function canonicalSportsCardPlayer(value: unknown): string | null { return playerParts(value).canonical; }

const FIELD_ALIASES: Readonly<Record<SportsCardMetadataField, readonly string[]>> = {
  gradingCompany: ['gradingCompany', 'certificationCompany', 'grader', 'Professional Grader'],
  sport: ['sport', 'typedSport', 'Sport Type', 'league'],
  manufacturer: ['manufacturer', 'maker', 'brand', 'Card Manufacturer', 'Brand Name'],
  setName: ['setName', 'set', 'cardSet', 'series'],
  player: ['player', 'athlete', 'playerName', 'athleteName', 'Player/Athlete', 'subject'],
};
const KNOWN_WRAPPERS = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);

/** Detect unsupported deciding values the shared scalar ledger intentionally does not promote. */
function unsupportedField(input: unknown, aliases: Set<string>): boolean {
  let remaining = 2048;
  const ancestors = new WeakSet<object>();
  function invalid(value: unknown): boolean {
    return Array.isArray(value) ? value.length > 256 || value.slice(0, 256).some(invalid)
      : value !== null && value !== undefined && typeof value !== 'string';
  }
  function visit(value: unknown, depth: number): boolean {
    if (depth > 6 || remaining-- <= 0) return true;
    if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
      if (value.length > 200000) return true;
      try { return visit(JSON.parse(value), depth + 1); } catch { return true; }
    }
    if (!value || typeof value !== 'object' || ancestors.has(value)) return false;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.length > 256 || value.slice(0, 256).some(child => visit(child, depth + 1));
      const entries = Object.entries(value);
      if (entries.length > 512) return true;
      const named = entries.find(([key]) => ['name', 'key', 'label', 'propertyname'].includes(label(key)))?.[1];
      if (typeof named === 'string' && aliases.has(label(named))) return entries.some(([key, child]) => ['value', 'values', 'propertyvalue'].includes(label(key)) && invalid(child));
      return entries.some(([key, child]) => aliases.has(label(key)) && invalid(child))
        || entries.some(([key, child]) => KNOWN_WRAPPERS.has(label(key)) && visit(child, depth + 1));
    } finally { ancestors.delete(value); }
  }
  return visit(input, 0);
}
function originalInputs(input: unknown): Array<{ value: unknown; prefix: string }> {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null;
  // Explicit raw channel, not arbitrary traversal or transported approval facts.
  return [{ value: input, prefix: '' }, ...(record?.raw !== undefined ? [{ value: record.raw, prefix: 'raw.' }] : [])];
}
function readField(input: unknown, field: SportsCardMetadataField, side: 'target' | 'candidate'): { originals: OriginalMetadataObservation[]; truncated: boolean; unsupported: boolean } {
  const aliases = new Set(FIELD_ALIASES[field].flatMap(alias => [label(alias), 'custom' + label(alias)]));
  const originals: OriginalMetadataObservation[] = [];
  let truncated = false, unsupported = false;
  for (const channel of originalInputs(input)) {
    const ledger = collectOriginalMetadataObservations(channel.value, side);
    truncated ||= ledger.truncated;
    unsupported ||= unsupportedField(channel.value, aliases);
    for (const observed of ledger.observations) if (aliases.has(observed.normalizedLookupLabel)) originals.push({ ...observed, physicalPath: channel.prefix + observed.physicalPath });
    // Sports-only root labels (Sport Type, Player/Athlete, Professional Grader)
    // are not all in the shared category-neutral root registry. Admit exact
    // supported aliases here, retaining physical paths and scalar-array members.
    if (channel.value && typeof channel.value === 'object' && !Array.isArray(channel.value)) {
      const entries = Object.entries(channel.value);
      if (entries.length > 512) truncated = true;
      for (const [name, value] of entries.slice(0, 512)) {
        if (!aliases.has(label(name)) || ledger.observations.some(o => o.originalField === name && (o.physicalPath === name || o.arrayPath === name))) continue;
        const members = Array.isArray(value) ? value.slice(0, 256) : [value];
        if (Array.isArray(value) && value.length > 256) truncated = true;
        members.forEach((raw, index) => {
          if (raw !== null && raw !== undefined && typeof raw !== 'string') return;
          originals.push({ inputSide: side, originalField: name, normalizedLookupLabel: label(name), rawScalar: raw,
            physicalPath: channel.prefix + name + (Array.isArray(value) ? `[${index}]` : ''), sourceChannel: 'structured', wrapperPriority: 0,
            ...(Array.isArray(value) ? { arrayIndex: index, arrayPath: channel.prefix + name } : {}) });
        });
      }
    }
  }
  if (field === 'gradingCompany') {
    // eBay descriptors use values[].content, not the shared named-aspect shape.
    // Only the named company descriptor is admitted, never its grade/cert siblings.
    let remaining = 2048;
    const ancestors = new WeakSet<object>();
    function descriptors(value: unknown, path: string, depth: number): void {
      if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
      if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
        if (value.length > 200000) { truncated = true; return; }
        try { descriptors(JSON.parse(value), path, depth + 1); } catch { /* unsupportedField retains uncertainty */ }
        return;
      }
      if (!value || typeof value !== 'object' || ancestors.has(value)) return;
      ancestors.add(value);
      try {
        if (Array.isArray(value)) {
          if (value.length > 256) truncated = true;
          value.slice(0, 256).forEach((child, index) => descriptors(child, `${path}[${index}]`, depth + 1));
          return;
        }
        for (const [key, child] of Object.entries(value).slice(0, 512)) {
          const childPath = path ? `${path}.${key}` : key;
          if (label(key) === 'conditiondescriptors' && Array.isArray(child)) {
            if (child.length > 256) truncated = true;
            child.slice(0, 256).forEach((descriptor, index) => {
              if (remaining-- <= 0) { truncated = true; return; }
              if (!descriptor || typeof descriptor !== 'object' || !aliases.has(label(String(descriptor.name ?? '')))) return;
              const values = Array.isArray(descriptor.values) ? descriptor.values : [];
              if (!Array.isArray(descriptor.values)) unsupported = true;
              if (values.length > 256) truncated = true;
              values.slice(0, 256).forEach((entry: unknown, entryIndex: number) => {
                if (remaining-- <= 0) { truncated = true; return; }
                if (entry !== null && entry !== undefined && typeof entry !== 'object') { unsupported = true; return; }
                const content = entry && typeof entry === 'object' ? (entry as Record<string, unknown>).content : undefined;
                if (content !== undefined && content !== null && typeof content !== 'string') { unsupported = true; return; }
                originals.push({ inputSide: side, originalField: descriptor.name, normalizedLookupLabel: label(descriptor.name),
                  rawScalar: content as string | null | undefined, physicalPath: `${childPath}[${index}].values[${entryIndex}].content`,
                  arrayIndex: entryIndex, arrayPath: `${childPath}[${index}].values`, sourceChannel: 'structured', wrapperPriority: 0 });
              });
            });
          } else if (KNOWN_WRAPPERS.has(label(key))) descriptors(child, childPath, depth + 1);
        }
      } finally { ancestors.delete(value); }
    }
    for (const channel of originalInputs(input)) descriptors(channel.value, channel.prefix.replace(/\.$/, ''), 0);
  }
  return { originals, truncated, unsupported };
}
function ownSport(input: unknown): string | null {
  const read = readField(input, 'sport', 'candidate');
  const parts = read.originals.map(o => sportParts(o.rawScalar));
  const entities = [...new Set(parts.flatMap(p => p.entities))];
  return !read.truncated && !read.unsupported && !parts.some(p => p.unresolved) && entities.length === 1 ? entities[0] : null;
}
function interpret(field: SportsCardMetadataField, raw: unknown, input: unknown, originalField: string): Pick<SportsCardMetadataWitness, 'canonical' | 'entities' | 'role' | 'recognized' | 'unresolved' | 'seasons'> {
  const text = scalar(raw);
  const absent = { canonical: null, entities: [], role: 'missing' as const, recognized: false, unresolved: typeof raw === 'string' && raw.length > SCALAR_LIMIT };
  if (!text) return absent;
  if (field === 'sport') {
    const p = sportParts(raw);
    return { canonical: p.entities.length === 1 && !p.unresolved ? p.entities[0] : null, entities: p.entities, role: p.entities.length > 1 ? 'mixed' : p.entities.length ? 'entity' : 'unknown', recognized: p.entities.length > 0, unresolved: p.unresolved };
  }
  if (['manufacturer', 'gradingCompany'].includes(field) && /[,;&]|\s+and\s+/i.test(text)) {
    const members = text.split(/[,;&]|\s+and\s+/i).map(member => interpret(field, member, input, originalField));
    const entities = [...new Set(members.flatMap(member => member.entities))];
    return { canonical: entities.length === 1 && !members.some(member => member.unresolved) ? entities[0] : null,
      entities, role: 'mixed', recognized: entities.length > 0, unresolved: members.some(member => member.unresolved) };
  }
  if (field === 'manufacturer') {
    const p = producerParts(raw);
    return { ...p, entities: p.canonical && p.recognized ? [p.canonical] : [], unresolved: !p.recognized && p.role !== 'missing' };
  }
  if (field === 'gradingCompany') {
    const canonical = canonicalSportsCardGradingCompany(raw);
    const autograph = canonical === 'PSA/DNA';
    const normalized = text.toLowerCase().replace(/\(\s*psa\s*\)/, '(psa)').replace(/\s*\(/, ' (');
    const recognized = Boolean(GRADERS[normalized]);
    return { canonical, entities: canonical && recognized && !autograph ? [canonical] : [], role: autograph ? 'autograph_authenticator' : canonical ? 'entity' : 'unknown', recognized, unresolved: !recognized };
  }
  if (field === 'player') {
    const p = playerParts(raw);
    return { ...p, recognized: p.entities.length > 0 };
  }
  const p = releaseParts(raw, ownSport(input));
  if (/[,;]/.test(text)) {
    const members = text.split(/[,;]/).map(member => releaseParts(member, ownSport(input)));
    // Only unmistakable independent producer-named releases form a list.
    // Commas inside subissue/edition descriptions are not a second release.
    if (members.every(member => member.canonical && Object.values(MANUFACTURERS).includes(member.canonical))) {
      const entities = [...new Set(members.map(member => member.canonical!))];
      return { canonical: entities.length === 1 ? entities[0] : null, entities, role: 'mixed',
        recognized: true, unresolved: false, seasons: members.flatMap(member => member.seasons) };
    }
  }
  // Series="<own producer> <own sport>" describes taxonomy; not a named subissue.
  if (label(originalField) === 'series' && p.canonical) {
    const producer = producerParts(text);
    const makers = readField(input, 'manufacturer', 'candidate').originals.map(o => producerParts(o.rawScalar));
    const sport = ownSport(input);
    if (sport && producer.recognized && makers.some(m => m.canonical === producer.canonical)
      && Object.keys(SPORTS).some(alias => words(text).endsWith(' ' + alias) && SPORTS[alias] === sport)) {
      return { canonical: null, entities: [], role: 'taxonomy', recognized: true, unresolved: false, seasons: p.seasons };
    }
  }
  return { ...p, entities: p.canonical ? [p.canonical] : [], recognized: p.role === 'entity' };
}

const TITLE_PRODUCER = /\b(?:Upper Deck|O[- ]?Pee[- ]?Chee|The Topps Company|Panini America|In The Game|Press Pass|Action Packed|Pro Set|Sky ?Box|Don ?Russ|Bowman|Topps|Panini|Fleer|Score|Leaf|Pacific|OPC|UD)\b/gi;
const TITLE_GRADER = /\b(?:Professional Sports Authenticator(?:\s*\/\s*DNA)?(?:\s*\([A-Z/ ]+\))?|PSA(?:\s*\/\s*DNA)?|BGS|BVG|BCCG|SGC|CGC|CSG|HGA|ISA|GMA|KSA|TAG|WATA)\b(?:\s*\([A-Z/ ]+\))?/gi;
// Longest whole aliases first: Field Hockey is not a bare Hockey observation.
const TITLE_SPORT = new RegExp(`\\b(?:${Object.keys(SPORTS).sort((a, b) => b.length - a.length).map(alias => alias.replace(/ /g, '\\s+')).join('|')})\\b`, 'gi');
function titleObservations(field: SportsCardMetadataField, value: unknown, side: 'target' | 'candidate', input: unknown): SportsCardMetadataWitness[] {
  if (typeof value !== 'string' || value.length > TITLE_LIMIT || !['manufacturer', 'gradingCompany', 'sport'].includes(field)) return [];
  const pattern = field === 'manufacturer' ? TITLE_PRODUCER : field === 'sport' ? TITLE_SPORT : TITLE_GRADER;
  const result: SportsCardMetadataWitness[] = [];
  for (const match of value.matchAll(pattern)) {
    const before = value.slice(Math.max(0, match.index! - 32), match.index!);
    const after = value.slice(match.index! + match[0].length, match.index! + match[0].length + 24);
    const unsafe = /\b(?:not|no|without|fake|style|replica|possibly|maybe)\b[^.!?;]{0,30}$/i.test(before) || /^\s*(?:[- ]style\b|\?)/i.test(after);
    const manufacturerReference = field === 'manufacturer' && (/\b(?:like|reference(?:\s+to)?|similar\s+to|compared\s+(?:to|with)|inspired\s+by)\s*$/i.test(before)
      || /^\s*(?:maybe|possibly|uncertain|unknown)\s*(?:[.!?;]|$)/i.test(after));
    const parsed = interpret(field, match[0], input, field);
    result.push({ inputSide: side, originalField: 'title', raw: match[0], physicalPath: 'title', sourceChannel: 'title', ...parsed,
      ...(unsafe || manufacturerReference ? { canonical: null, entities: [], role: 'unknown' as const, recognized: false, unresolved: true } : {}) });
  }
  return result;
}
function titleOf(input: unknown, explicit?: string): unknown {
  return explicit ?? (input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>).title : undefined);
}
function sideAssessment(field: SportsCardMetadataField, input: unknown, side: 'target' | 'candidate', title?: string) {
  const read = readField(input, field, side);
  const observations: SportsCardMetadataWitness[] = read.originals.map(o => ({ inputSide: side, originalField: o.originalField,
    raw: o.rawScalar, physicalPath: o.physicalPath, sourceChannel: 'structured', ...interpret(field, o.rawScalar, input, o.originalField) }));
  const titleValue = titleOf(input, title);
  observations.push(...titleObservations(field, titleValue, side, input));
  const entities = [...new Set(observations.flatMap(o => o.entities))];
  const seasons = observations.flatMap(o => o.seasons ?? []);
  const conflicted = entities.length > 1 || seasons.some(years => seasons.some(other => years.some(year => !other.includes(year))));
  const unresolved = read.unsupported || observations.some(o => o.unresolved);
  const truncated = read.truncated || typeof titleValue === 'string' && titleValue.length > TITLE_LIMIT;
  const value = !conflicted && !unresolved && !truncated && entities.length === 1 ? entities[0] : null;
  return { observations, entities, seasons, conflicted, unresolved, truncated, value };
}

/** Candidate-only title display; no target equality, scoring award or provider enrichment. */
export function sportsCardManufacturerTitleValue(title: unknown): string | null {
  return sideAssessment('manufacturer', { title }, 'candidate').value;
}

/**
 * Sports Cards-only original comparison. Known independent opposites remain
 * restrictive even beside unknowns. A generic set or mixed athlete grants no points.
 */
export function assessSportsCardMetadataField(input: SportsCardMetadataAssessmentInput): SportsCardMetadataAssessment {
  const a = sideAssessment(input.field, input.target, 'target', input.targetTitle);
  const b = sideAssessment(input.field, input.candidate, 'candidate', input.candidateTitle);
  const category = input.category ?? (input.target && typeof input.target === 'object' ? (input.target as Record<string, unknown>).category : undefined);
  const scoped = category === undefined || typeof category === 'string' && label(category) === 'sportscards';
  // A full person plus unparsed trailing card text is not evidence of a second
  // person. This comparison does not trim/enrich either side or earn agreement.
  const mixedPlayerExtension = input.field === 'player' && a.entities.length === 1 && b.entities.length === 1
    && (a.entities[0].startsWith(b.entities[0] + ' ') || b.entities[0].startsWith(a.entities[0] + ' '));
  const opposingEntities = !mixedPlayerExtension && a.entities.some(x => b.entities.some(y => x !== y));
  const opposedSeasons = a.seasons.some(years => b.seasons.some(other => years.some(year => !other.includes(year))));
  const different = a.conflicted || b.conflicted || opposingEntities || opposedSeasons;
  const status: SportsCardMetadataStatus = !scoped ? 'unknown' : different ? 'different'
    : !mixedPlayerExtension && a.value && b.value && a.value === b.value ? 'match' : 'unknown';
  const witness = status === 'match' ? b.observations.find(o => o.canonical === b.value && !o.unresolved) : undefined;
  return { field: input.field, status, targetValue: a.value, candidateValue: b.value,
    targetConflicted: a.conflicted, candidateConflicted: b.conflicted, truncated: a.truncated || b.truncated,
    targetObservations: a.observations, candidateObservations: b.observations, ...(witness ? { witness } : {}),
    reason: !scoped ? 'Outside Sports Cards scope' : different ? 'Independent original named entities or seasons oppose'
      : status === 'match' ? 'All meaningful named observations agree' : 'Missing, generic, unsupported or unresolved named evidence' };
}
