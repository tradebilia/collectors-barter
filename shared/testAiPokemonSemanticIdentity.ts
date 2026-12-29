import { collectOriginalMetadataObservations, meaningfulMetadataText, readMetadataValue } from './testAiMetadataValues';
import { comparePokemonCardNumbers, parsePokemonCardNumber, readPokemonCardNumbersFromTitle } from './testAiPokemonCardNumber';
import { readTestAiCardGradingCompany } from './testAiCardGradingCompany';
import { withoutPokemonTitleReleaseNames } from './testAiPokemonReleaseNames';
import { readPokemonCompactTitle } from './testAiPokemonCompactTitle';
import { collectPokemonOriginalEvidence } from './testAiPokemonOriginalEvidence';
import { itemDescriptionForParsing, isItemDescriptionField } from './testAiItemDescription';

export type PokemonMetadataComparison = 'match' | 'conflict' | 'independent' | 'unknown';
export type PokemonSemanticContext = {
  target?: Record<string, unknown>;
  candidate?: Record<string, unknown>;
  candidateTitle?: string;
};
type RecordValue = Record<string, unknown>;
type Dimension = 'name' | 'gender' | 'mechanic' | 'artwork' | 'foil' | 'series' | 'expansion' | 'variety' | 'edition' | 'cardClass' | 'cardNumber';
type Fact = { dimension: Dimension; value: string; raw: string; path: string };
export type PokemonSemanticConflict = { field: string; targetValue: string; candidateValue: string; reason: string };
export type PokemonSemanticObservation = { field: string; value: string; path: string };

/** A comparison view, never a replacement for original text or a card-number parser. */
export function canonicalPokemonText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  return String(value).normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[’']/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

// Name-local comparison view: symbols must not disappear in generic punctuation
// normalization. Explicit suffix gender is an independent typed observation;
// an unspecified gender does not invent one or suppress opposing originals.
function pokemonNameText(value: unknown): string {
  return canonicalPokemonText(typeof value === 'string' ? value.replace(/♂/gu, ' male ').replace(/♀/gu, ' female ') : value);
}

/** Complete physical-card identity only; custom punctuation and services remain distinct. */
export function canonicalPokemonGradingCompany(value: unknown): string {
  return readTestAiCardGradingCompany(value).identity?.toLowerCase() ?? '';
}

function canonicalPokemonLanguage(value: unknown): string {
  const raw = String(value ?? '').trim().toLowerCase();
  if (/^english\s*\([^)]*\)$/.test(raw) || canonicalPokemonText(value) === 'english') return 'english';
  return canonicalPokemonText(value);
}

function canonicalPokemonExpansion(value: unknown): string {
  // Provider family labels are presentation, not the named expansion. Keep
  // the complete suffix and accept only one colon with a recognized family;
  // arbitrary prefixes, empty/mixed labels and original facts are not erased.
  const parts = typeof value === 'string' && value.length <= 4096
    ? value.normalize('NFKC').trim().split(':') : [];
  // Validate the actual prefix grammar: generic punctuation compaction would
  // incorrectly turn malformed SV/1 or SV / into a recognized family.
  const family = (parts[0] ?? '').normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/^pokemon(?:\s+tcg)?\s+/i, '').replace(/&/g, ' and ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
  const namedExpansion = parts.length === 2 && parts[1].trim()
    && !/[\r\n]/.test(String(value))
    && /^(?:(?:sv|swsh|sm|xy) ?\d{0,2}|scarlet and violet|sword and shield|sun and moon)$/.test(family)
    ? parts[1] : value;
  const text = canonicalPokemonText(namedExpansion).replace(/\s+/g, ' ').trim();
  if (/^scarlet and violet(?: base set)?$/.test(text)) return 'scarlet and violet base set';
  if (/^(?:scarlet and violet )?stellar crown$/.test(text)) return 'scarlet and violet stellar crown';
  if (/^(?:sword and shield )?shining fates(?: shiny vault)?$/.test(text)) return 'shining fates shiny vault';
  if (/^base(?: set)?$/.test(text)) return 'base set';
  return text;
}

const label = (value: string): string => canonicalPokemonText(value).replace(/ /g, '').replace(/^custom/, '');
const FIELDS: Record<string, string[]> = {
  cardName: ['cardName', 'pokemonName', 'name', 'character', 'characterName'],
  setName: ['setName', 'set', 'cardSet'], series: ['series'],
  finish: ['finish', 'finishVariant', 'holoType', 'variant', 'parallel', 'parallelVariation'],
  mechanic: ['mechanic'], cardType: ['cardType'],
  edition: ['edition', 'editionEra'], printing: ['printing', 'variety', 'varietyName'],
  features: ['features'], language: ['language'], rarity: ['rarity'],
  condition: ['condition'],
  year: ['year', 'releaseYear', 'issueYear', 'manufactureYear', 'Year Manufactured'],
  gradingCompany: ['gradingCompany', 'certificationCompany', 'grader', 'Professional Grader'],
};
function semanticField(field: string): string | undefined {
  return Object.keys(FIELDS).find(key => FIELDS[key].some(alias => label(alias) === label(field)));
}
export function pokemonSemanticFieldSupported(field: string): boolean { return Boolean(semanticField(field)); }

/** A whole scalar mechanic, not incidental prose or a mixed foil/artwork value. */
export function pokemonStandaloneMechanic(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = canonicalPokemonText(meaningfulMetadataText(value));
  return /^(?:v|vmax|vstar|gx|ex)$/.test(text) ? text : null;
}

/** Whole Finish declarations only; ordinary prose and mixed values are not foil evidence. */
export function pokemonOrdinaryFinish(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 4096
    && /^(?:normal|regular)$/i.test(value.normalize('NFKC').trim());
}

/** Owner-confirmed whole Edition/Era declaration; not historical era equivalence. */
export function pokemonEditionMechanic(value: unknown): 'ex' | null {
  return typeof value === 'string' && value.length <= 4096
    && /^ex +series$/i.test(value.normalize('NFKC').trim()) ? 'ex' : null;
}

/** Comparison-only view; neither provider/inventory data nor its provenance is rewritten. */
export function pokemonTypedMetadataView(input: unknown, projected: RecordValue): RecordValue {
  const result = { ...projected };
  for (const [key, value] of Object.entries(result)) {
    if (semanticField(key) !== 'finish') continue;
    if (pokemonStandaloneMechanic(value)) delete result[key];
    else if (Array.isArray(value) && value.length <= 256) {
      const finishes = value.filter(member => !pokemonStandaloneMechanic(member));
      if (finishes.length) result[key] = finishes;
      else delete result[key];
    }
  }
  const ledger = readPokemonSemanticObservations(input);
  const mechanics = ledger.observations.filter(o => ['cardType', 'mechanic'].includes(o.field) && pokemonStandaloneMechanic(o.value));
  if (!ledger.truncated && !readMetadataValue(result, ['cardType', 'mechanic']) && mechanics.length
    && new Set(mechanics.map(o => pokemonStandaloneMechanic(o.value))).size === 1) result.cardType = mechanics[0].value;
  return result;
}

/**
 * Bounded originals, including all named value/values/propertyValue siblings.
 * This local supplement does not change the generic metadata projection. Paths
 * remain physical; neither normalized comparison rows nor provider flags enter.
 */
export function readPokemonSemanticObservations(input: unknown, side: 'target' | 'candidate' = 'candidate'):
  { observations: PokemonSemanticObservation[]; truncated: boolean } {
  const ledger = collectOriginalMetadataObservations(input, side);
  const observations: PokemonSemanticObservation[] = [];
  const add = (field: string, raw: unknown, path: string): void => {
    const resolved = semanticField(field);
    if (!resolved) return;
    if (Array.isArray(raw)) { raw.slice(0, 256).forEach((value, i) => add(field, value, `${path}[${i}]`)); return; }
    const value = meaningfulMetadataText(raw);
    if (!value || typeof raw === 'object') return;
    const typedField = resolved === 'finish' && pokemonStandaloneMechanic(value) ? 'cardType' : resolved;
    if (!observations.some(o => o.path === path && o.field === typedField && o.value === value)) observations.push({ field: typedField, value, path });
  };
  // The generic ledger supplies its bounded-read state only. Its scalar `name`
  // can be an aspect descriptor ("Character"), not a card subject. The typed
  // walk below reads the actual named values and never relabels carrier names.
  const wrappers = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails',
    'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
  const ancestors = new WeakSet<object>();
  let remaining = 2048, truncated = ledger.truncated;
  const visit = (value: unknown, depth: number, path: string): void => {
    if (depth > 6 || remaining-- <= 0) { truncated = true; return; }
    if (typeof value === 'string') {
      if (/^\s*[\[{]/.test(value)) {
        if (value.length > 200000) { truncated = true; return; }
        try { visit(JSON.parse(value), depth + 1, path); } catch { /* not evidence */ }
      }
      return;
    }
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 256) truncated = true;
        value.slice(0, 256).forEach((child, i) => visit(child, depth + 1, `${path}[${i}]`)); return;
      }
      const record = value as RecordValue;
      const entries = Object.entries(record);
      if (entries.length > 512) truncated = true;
      const name = readMetadataValue(record, ['name', 'key', 'label', 'propertyName']);
      const pathFor = (key: string) => path ? `${path}.${key}` : key;
      const namedCarrier = Boolean(name && entries.some(([key]) => /^(?:value|values|propertyvalue)$/.test(label(key))));
      if (namedCarrier) {
        for (const [key, child] of entries.slice(0, 512)) {
          if (/^(?:value|values|propertyvalue)$/.test(label(key))) {
            if (Array.isArray(child) && child.length > 256) truncated = true;
            add(name, child, pathFor(key));
          }
        }
      }
      for (const [key, child] of entries.slice(0, 512)) {
        if (namedCarrier && /^(?:name|key|label|propertyname|value|values|propertyvalue)$/.test(label(key))) continue;
        if (wrappers.has(label(key))) visit(child, depth + 1, pathFor(key));
        // Root name is a listing title, not a structured card-name observation.
        else if ((depth > 0 || label(key) !== 'name') && semanticField(key)) {
          if (Array.isArray(child) && child.length > 256) truncated = true;
          add(key, child, pathFor(key));
        }
      }
    } finally { ancestors.delete(value); }
  };
  visit(input, 0, '');
  return { observations, truncated };
}

function knownDimensions(text: string): Array<[Dimension, string]> {
  const facts: Array<[Dimension, string]> = [];
  for (const match of text.matchAll(/\b(vmax|vstar|gx|ex|v)\b/g)) facts.push(['mechanic', match[1]]);
  const art = /\b(?:alternate|alternative|alt) (?:full )?art\b/.test(text) ? 'alternate full art'
    : /\bfull art\b/.test(text) || /^fa(?: |$)/.test(text) ? 'full art' : /\brainbow(?: rare)?\b/.test(text) ? 'rainbow' : '';
  if (art) facts.push(['artwork', art]);
  if (/\breverse (?:holo(?:graphic|foil)?|foil)\b/.test(text)) facts.push(['foil', 'reverse holo']);
  else if (/\b(?:non holo(?:graphic|foil)?|nonfoil|non foil|no holo)\b/.test(text)) facts.push(['foil', 'non holo']);
  else if (/\b(?:holo(?:graphic|foil)?|foil)\b/.test(text)) facts.push(['foil', 'holo']);
  if (/\bshadowless\b/.test(text)) facts.push(['variety', 'shadowless']);
  if (/\bshadowed\b/.test(text)) facts.push(['variety', 'shadowed']);
  if (/\bunlimited\b/.test(text)) facts.push(['variety', 'unlimited'], ['edition', 'unlimited']);
  if (/\b(?:1st|first) edition\b/.test(text)) facts.push(['edition', 'first edition']);
  return facts;
}
function releaseDimensions(text: string): Array<[Dimension, string]> {
  const clean = text.replace(/^(?:pokemon(?: tcg)? )?20\d{2} /, '').replace(/^pokemon(?: tcg)? /, '');
  if (/^(?:sword and shield|swsh)$/.test(clean)) return [['series', 'sword and shield']];
  if (/^(?:sun and moon|sm)$/.test(clean)) return [['series', 'sun and moon']];
  if (/^(?:(?:swsh\d*|sword and shield) )?brilliant stars$/.test(clean)) return [['expansion', 'brilliant stars'], ['series', 'sword and shield']];
  if (/^(?:(?:sm\d*|sun and moon) )?team up$/.test(clean)) return [['expansion', 'team up'], ['series', 'sun and moon']];
  if (/^(?:base set|1999 pokemon game|pokemon game 1999)$/.test(clean)) return [['expansion', 'base set']];
  return [];
}

/** Native set-component coverage only, never exact expansion/catalog equality. */
export function pokemonSetSeriesCoverage(left: unknown, right: unknown): boolean {
  const a = releaseDimensions(canonicalPokemonText(left)), b = releaseDimensions(canonicalPokemonText(right));
  const series = (facts: Array<[Dimension, string]>) => facts.find(([dimension]) => dimension === 'series')?.[1];
  const expansion = (facts: Array<[Dimension, string]>) => facts.some(([dimension]) => dimension === 'expansion');
  return Boolean(series(a) && series(a) === series(b) && expansion(a) !== expansion(b));
}

function dimensions(field: string, value: unknown, path = ''): Fact[] {
  let text = canonicalPokemonText(value);
  const resolved = semanticField(field);
  if (!text || !resolved) return [];
  let presentationDimensions: Array<[Dimension, string]> = [];
  if (resolved === 'cardName') {
    const compact = readPokemonCompactTitle(value);
    if (compact) {
      // Shorten only the name comparison view. Material declarations belong to
      // the complete original scalar and retain its raw text and physical path.
      presentationDimensions.push(...knownDimensions(canonicalPokemonText(titleWithoutConditionLabels(String(value)))),
        ...dimensions('finish', compact.finish.value, path).map(f => [f.dimension, f.value] as [Dimension, string]),
        ...dimensions('setName', compact.release.value, path).map(f => [f.dimension, f.value] as [Dimension, string]),
        ['cardNumber', compact.cardNumber.value]);
    }
    text = pokemonNameText(compact?.subject.value ?? value);
  }
  if (resolved === 'cardName' && /\b(?:pokemon|brilliant stars|team up|base set)\b/.test(text)
    && (/\b(?:19|20)\d{2}\b/.test(text) || readPokemonCardNumbersFromTitle(String(value)).observations.length > 0)) {
    presentationDimensions.push(...knownDimensions(canonicalPokemonText(titleWithoutConditionLabels(String(value)))));
    const subject = titleCardName(String(value));
    if (!subject) return presentationDimensions.map(([dimension, parsed]) => ({ dimension, value: parsed, raw: String(value), path }));
    text = canonicalPokemonText(subject);
  }
  const known = [...presentationDimensions, ...knownDimensions(text)].filter(([dimension, parsed], i, values) =>
    values.findIndex(([otherDimension, otherParsed]) => dimension === otherDimension && parsed === otherParsed) === i);
  let pairs: Array<[Dimension, string]> = [];
  if (resolved === 'cardName') {
    if (/^(?:holy grail|the holy grail)$/.test(text)) return [];
    let subject = text.replace(/\b(?:alternate|alternative|alt) (?:full )?art\b/g, ' ')
      .replace(/^fa(?: |$)/, ' ').replace(/\b(?:full art|rainbow rare|reverse holo(?:graphic|foil)?|non holo(?:graphic|foil)?|holo(?:graphic|foil)?|foil|tag team)\b/g, ' ')
      .replace(/\b(?:vmax|vstar|gx|ex|v)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const gender = /\s+(male|female)$/u.exec(subject);
    if (gender) subject = subject.slice(0, gender.index).trim();
    pairs = [...known, ...(subject ? [['name', subject] as [Dimension, string]] : []),
      ...(gender ? [['gender', gender[1]] as [Dimension, string]] : [])];
  } else if (resolved === 'setName' || resolved === 'series') {
    const releaseText = resolved === 'setName' ? canonicalPokemonExpansion(value) : text;
    pairs = releaseDimensions(releaseText);
    if (!pairs.length) pairs = known.length && releaseText === text ? known
      : [[resolved === 'series' ? 'series' : 'expansion', releaseText], ...known];
    else if (releaseText !== text) pairs.push(...known);
  } else if (resolved === 'edition') pairs = pokemonEditionMechanic(value) ? [['mechanic', 'ex']]
    : releaseDimensions(text).length ? releaseDimensions(text) : known;
  else if (resolved === 'cardType' && /^(?:pokemon|pokemon tcg|pokemon card)$/.test(text)) pairs = [['cardClass', 'pokemon']];
  else if (['finish', 'mechanic', 'cardType', 'printing', 'features'].includes(resolved)) pairs = known;
  // Retain the original spelling/path while exposing its explicitly declared
  // foil dimension to independent title, description and original-alias checks.
  if (resolved === 'finish' && pokemonOrdinaryFinish(value)) pairs.push(['foil', 'non holo']);
  return pairs.map(([dimension, parsed]) => ({ dimension, value: parsed, raw: String(value), path }));
}
function dimensionComparison(a: Fact, b: Fact): PokemonMetadataComparison {
  if (a.dimension !== b.dimension) return 'independent';
  if (a.dimension === 'cardNumber') {
    const comparison = comparePokemonCardNumbers(a.value, b.value);
    return comparison === 'different' ? 'conflict' : comparison === 'match' ? 'match' : 'unknown';
  }
  if (a.value === b.value) return 'match';
  // Full Art alone does not identify which Full Art treatment was offered.
  if (a.dimension === 'artwork' && [a.value, b.value].includes('full art')
    && [a.value, b.value].includes('alternate full art')) return 'unknown';
  return 'conflict';
}

function exactTagTeamCandidate(context: PokemonSemanticContext): boolean {
  const candidate = context.candidate;
  if (!candidate) return false;
  const title = context.candidateTitle ?? String(candidate.title ?? candidate.itemTitle ?? candidate.listingTitle ?? '');
  const text = canonicalPokemonText(title);
  if (!/\bmagikarp and wailord gx\b/.test(text)) return false;
  if (/\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica|choose|pick|lot|bundle|collection)\b/.test(text)) return false;
  const originals = readPokemonSemanticObservations(candidate);
  if (originals.truncated) return false;
  const setFacts = originals.observations.filter(o => ['setName', 'series'].includes(o.field)).flatMap(o => dimensions(o.field, o.value));
  if (!setFacts.some(f => f.dimension === 'expansion' && f.value === 'team up') && !/\bteam up\b/.test(text)) return false;
  if (setFacts.some(f => (f.dimension === 'expansion' && f.value !== 'team up') || (f.dimension === 'series' && f.value !== 'sun and moon'))) return false;
  const projected = readPokemonCardNumbersFromTitle(title);
  const ledger = collectOriginalMetadataObservations(candidate);
  if (ledger.truncated || projected.ambiguous) return false;
  const numbers = [...projected.observations.map(o => o.raw), ...ledger.observations
    .filter(o => /^(?:cardnumber|cardno|number)$/.test(o.normalizedLookupLabel)).map(o => o.rawScalar)];
  return numbers.some(n => Boolean(parsePokemonCardNumber(n))) && numbers.every(n => {
    const parsed = parsePokemonCardNumber(n);
    return !parsed || ['match', 'partial'].includes(comparePokemonCardNumbers('161/181', n))
      && parsed.numerator.prefix === null && parsed.numerator.suffix === null;
  });
}

function titleWithoutConditionLabels(title: string): string {
  return title.replace(/\b(?:NM|MT|EX|VG|LP|MP|HP)\s*\/\s*(?:NM|MT|EX|VG|LP|MP|HP)\b/gi, ' ')
    .replace(/\bEX\s+condition\b|\bcondition\s*[:=]?\s*EX\b/gi, ' ')
    .replace(/\b(?:PSA|BGS|CGC|SGC)\s+(?:EX(?:[- ]MT)?|NM(?:[- ]MT)?)\s*\d+(?:\.\d+)?\b/gi, ' ');
}

/** Independent title evidence; no target tokens or ranking awards are inputs. */
export function pokemonMechanicTitleValue(title: string): string | null {
  if (title.length > 4096 || /\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/i.test(title)) return null;
  const mechanics = [...new Set(knownDimensions(canonicalPokemonText(titleWithoutConditionLabels(title)))
    .filter(([dimension]) => dimension === 'mechanic').map(([, value]) => value))];
  return mechanics.length === 1 ? mechanics[0] === 'ex' ? 'ex' : mechanics[0].toUpperCase() : null;
}

/** Unresolved mechanic wording is not affirmative evidence of a base card. */
export function pokemonMechanicTitleIsUnresolved(title: string): boolean {
  if (title.length > 4096) return true;
  return pokemonMechanicTitleValue(title) === null
    && knownDimensions(canonicalPokemonText(titleWithoutConditionLabels(title))).some(([dimension]) => dimension === 'mechanic');
}

/** Candidate-own name witness; descriptors are comparison-only, never provider facts. */
export function titleCardName(title: string): string | null {
  if (title.length > 4096 || /\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica|lot|bundle|choose|pick)\b/i.test(title)) return null;
  const compact = readPokemonCompactTitle(title);
  if (compact) return pokemonNameText(compact.subject.value);
  const numbers = readPokemonCardNumbersFromTitle(title);
  if (numbers.ambiguous) return null;
  // A separately quoted terminal annotation is not an independently validated
  // card-name subject. Retain it as unresolved; never strip it into a title
  // Match or let it fabricate opposition to supported original metadata.
  if (numbers.observations.some(observation => /(?:^|[|;])\s*["“][^"“”]{1,256}["”]\s*$/u
    .test(title.slice(observation.index + observation.raw.length)))) return null;
  // An HP claim is a bounded integer descriptor, not an arbitrary numeric tail.
  // Multiple claims, signs, decimals and longer/embedded spellings stay unresolved.
  const hp = [...title.matchAll(/(?<![\p{L}\p{N}.+\-/])(?:[1-9]\d{0,2}\s?HP|HP\s?[1-9]\d{0,2})(?![\p{L}\p{N}.])/giu)];
  if (hp.length > 1) return null;
  const parts: string[] = [];
  let start = 0;
  for (const observation of [...numbers.observations].sort((a, b) => a.index - b.index)) {
    parts.push(title.slice(start, observation.index));
    start = observation.index + observation.raw.length;
  }
  parts.push(title.slice(start));
  // Number boundaries distinguish ambiguous one-word releases from actual name
  // words. Never discard arbitrary post-number prose or consult target identity.
  const segments = parts.map((segment, index) => {
    const withoutHP = segment.replace(/(?<![\p{L}\p{N}.+\-/])(?:[1-9]\d{0,2}\s?HP|HP\s?[1-9]\d{0,2})(?![\p{L}\p{N}.])/giu, ' ');
    return withoutPokemonTitleReleaseNames(pokemonNameText(titleWithoutConditionLabels(withoutHP)), index > 0);
  });
  if (segments.some(segment => segment.unresolved)) return null;
  if (segments[0]?.possibleName) {
    const remaining = segments.map(segment => segment.text).join(' ')
      .replace(/\b(?:18|19|20)\d{2}\b/g, ' ')
      .replace(/\b(?:psa|bgs|cgc|sgc)(?:\s+(?:gem mint|mint|nm mt|ex mt|nm|ex|vg))?\s*\d+(?:\s+\d+)?\b/g, ' ')
      .replace(/\b(?:pokemon(?: tcg)?|english|japanese|gem mint|mint|graded|regular|wizards|card|psa|bgs|cgc|sgc|wotc|shadowless|clean|near)\b/g, ' ');
    if (!dimensions('cardName', remaining).some(fact => fact.dimension === 'name')) segments[0].text = segments[0].possibleName;
  }
  let subject = segments.map(segment => segment.text).join(' ');
  // Collection remains a multi-offer guard except inside a complete known label.
  if (/\bcollection\b/i.test(subject)) return null;
  subject = subject
    .replace(/\b(?:18|19|20)\d{2}\b/g, ' ')
    .replace(/\b(?:psa|bgs|cgc|sgc)(?:\s+(?:gem mint|mint|nm mt|ex mt|nm|ex|vg))?\s*\d+(?:\s+\d+)?\b/g, ' ')
    // Whole suffix descriptors only: Ultra Necrozma and Rare Candy are names.
    // The lookahead does not swallow unknown offer prose after a rarity word.
    .replace(/(?<=\S\s)\b(?:special illustration rare|shiny ultra rare|illustration rare|rainbow rare|secret rare|double rare|hyper rare|shiny rare|ultra rare|holo rare|rare holo|uncommon|common|rare)\b(?=\s*(?:(?:holo(?:graphic|foil)?|foil|regular|wizards|english|japanese|\d{4}|psa|bgs|cgc|sgc)\b|$))/g, ' ')
    .replace(/\b(?:pokemon(?: tcg)?|english|japanese|gem mint|mint|graded|regular|wizards|card|psa|bgs|cgc|sgc|wotc|shadowless|clean|near)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  // Unknown offer prose is not a validated opposing species. Do not strip it
  // into a title Match; independently supported metadata may still supply one.
  if (/\b(?:deal|shipping|bargain|discount)\b/.test(subject)) return null;
  // Unvalidated prefix treatment wording is likewise not a species declaration.
  // Do not remove it into a guessed name; supported originals remain separate.
  if (/^shiny\s+\p{L}/u.test(subject)) return null;
  if (!meaningfulMetadataText(subject) || /(?:^|\s)\d/.test(subject)) return null;
  if (/\b(?:or|and)\b/.test(subject) && !/^[\p{L} ]+ and [\p{L} ]+(?: (?:gx|ex|v|vmax|vstar|holo|foil))*$/u.test(subject)) return null;
  const names = dimensions('cardName', subject).filter(f => f.dimension === 'name');
  // Unknown residual offer prose cannot be asserted to be a different species.
  return names.length === 1 && names[0].value.split(' ').length <= 4 ? subject : null;
}

/** Conflict-only evidence: a terminal annotation must not erase a clean prefix.
 * Never use this value to supply agreement, a title award or an invented Match. */
export function pokemonCardNameTitleOppositionValue(title: string): string | null {
  if (title.length > 4096) return null;
  const numbers = readPokemonCardNumbersFromTitle(title);
  if (numbers.ambiguous) return null;
  for (const observation of numbers.observations) {
    const end = observation.index + observation.raw.length;
    const annotation = /(?:^|[|;])\s*["“][^"“”]{1,256}["”]\s*$/u.exec(title.slice(end));
    if (annotation) return titleCardName(title.slice(0, end + annotation.index).trim());
  }
  return null;
}

function promotionalCharizardEstablished(other: unknown, context: PokemonSemanticContext): boolean {
  const candidate = context.candidate;
  if (!candidate) return false;
  const wanted = dimensions('cardName', other).find(f => f.dimension === 'name')?.value;
  if (wanted !== 'charizard') return false;
  const title = context.candidateTitle ?? String(candidate.title ?? candidate.itemTitle ?? candidate.listingTitle ?? '');
  const text = canonicalPokemonText(title);
  if (!/\bcharizard\b/.test(text) || !/\bshadowless\b/.test(text)
    || /\b(?:not|no|without|maybe|possibly|proxy|replica|reference|style|lot|choose|pick)\b/.test(text)) return false;
  const original = readPokemonSemanticObservations(candidate);
  if (original.truncated) return false;
  const names = original.observations.filter(o => o.field === 'cardName').flatMap(o => dimensions(o.field, o.value)).filter(f => f.dimension === 'name');
  if (!names.length || names.some(f => f.value !== 'charizard')) return false;
  const releases = original.observations.filter(o => ['setName', 'series'].includes(o.field)).flatMap(o => dimensions(o.field, o.value));
  if (!releases.some(f => f.dimension === 'expansion' && f.value === 'base set')
    && !/\b(?:base set|1999 pokemon game)\b/.test(text)) return false;
  if (releases.some(f => f.dimension === 'expansion' && f.value !== 'base set')) return false;
  const ledger = collectOriginalMetadataObservations(candidate);
  const titleNumbers = readPokemonCardNumbersFromTitle(title);
  if (ledger.truncated || titleNumbers.ambiguous) return false;
  const numbers = [...titleNumbers.observations.map(o => o.raw), ...ledger.observations
    .filter(o => /^(?:cardnumber|cardno|number)$/.test(o.normalizedLookupLabel)).map(o => o.rawScalar)];
  return numbers.some(n => Boolean(parsePokemonCardNumber(n))) && numbers.every(n => {
    const parsed = parsePokemonCardNumber(n);
    return !parsed || parsed.numerator.prefix === null && parsed.numerator.suffix === null
      && ['match', 'partial'].includes(comparePokemonCardNumbers('4/102', n));
  });
}

/**
 * `independent` means different subjects/dimensions, NOT identity agreement,
 * score credit, a visual decision, or permission to ignore other observations.
 * Callers must also run pokemonSemanticMetadataConflicts over both originals.
 * Card numbers and grades deliberately remain their existing parsers' property.
 */
export function comparePokemonMetadataField(field: string, left: unknown, right: unknown,
  context: PokemonSemanticContext = {}): PokemonMetadataComparison {
  if (Array.isArray(left) || Array.isArray(right)) {
    const a = Array.isArray(left) ? left : [left], b = Array.isArray(right) ? right : [right];
    if ([...a.slice(0, 256), ...b.slice(0, 256)].some(Array.isArray)) return 'unknown';
    const results: PokemonMetadataComparison[] = [];
    for (const values of [a, b]) for (let i = 0; i < Math.min(values.length, 256); i++) {
      for (let j = i + 1; j < Math.min(values.length, 256); j++) results.push(comparePokemonMetadataField(field, values[i], values[j], context));
    }
    for (const x of a.slice(0, 256)) for (const y of b.slice(0, 256)) results.push(comparePokemonMetadataField(field, x, y, context));
    if (results.includes('conflict')) return 'conflict';
    if (!results.length || a.length > 256 || b.length > 256 || results.includes('unknown')) return 'unknown';
    return results.every(result => result === 'match') ? 'match' : 'independent';
  }
  if (/^(?:cardnumber|cardno|number|grade|numericgrade|professionalgrade|finalgrade|gradequalifier|qualifier|gradedesignation|labeldesignation)$/.test(label(field))) return 'unknown';
  const a = canonicalPokemonText(meaningfulMetadataText(left)), b = canonicalPokemonText(meaningfulMetadataText(right));
  if (!a || !b) return 'unknown';
  const resolved = semanticField(field);
  // Unsupported fields remain entirely with their existing owner, even when
  // these spellings happen to be equal after generic Unicode normalization.
  if (!resolved) return 'unknown';
  if (resolved === 'condition') {
    if (a === b) return 'match';
    const physical = /^(?:mint|near mint|nm|gem mint)$/;
    const marketplace = /^(?:brand new|new(?: other)?|used|pre owned|preowned|graded|new factory sealed|factory sealed)$/;
    return physical.test(a) && marketplace.test(b) || marketplace.test(a) && physical.test(b) ? 'independent' : 'conflict';
  }
  if (resolved === 'language') return canonicalPokemonLanguage(left) === canonicalPokemonLanguage(right) ? 'match' : 'conflict';
  if (resolved === 'cardName' && context.candidateTitle && b === canonicalPokemonText(context.candidateTitle)) {
    const subject = titleCardName(context.candidateTitle);
    return subject ? comparePokemonMetadataField(field, left, subject, { ...context, candidateTitle: undefined }) : 'unknown';
  }
  if (resolved === 'cardName' && /\b(?:pokemon|brilliant stars|team up|base set)\b/.test(b)
    && (/\b(?:19|20)\d{2}\b/.test(b) || readPokemonCardNumbersFromTitle(String(right)).observations.length > 0)) {
    const subject = titleCardName(String(right));
    return subject ? comparePokemonMetadataField(field, left, subject, { ...context, candidateTitle: undefined }) : 'unknown';
  }
  if (resolved === 'gradingCompany') return canonicalPokemonGradingCompany(left) === canonicalPokemonGradingCompany(right) ? 'match' : 'conflict';
  if (resolved === 'setName' || resolved === 'series') {
    const leftExpansion = canonicalPokemonExpansion(left), rightExpansion = canonicalPokemonExpansion(right);
    if (leftExpansion && leftExpansion === rightExpansion) return 'match';
  }
  if (resolved === 'cardName' && [a, b].some(value => /^(?:the )?holy grail$/.test(value))) {
    const other = /^(?:the )?holy grail$/.test(a) ? right : left;
    return promotionalCharizardEstablished(other, context) ? 'independent' : 'unknown';
  }
  const ordinaryLeft = resolved === 'finish' && pokemonOrdinaryFinish(left);
  const ordinaryRight = resolved === 'finish' && pokemonOrdinaryFinish(right);
  if (ordinaryLeft && ordinaryRight) return 'match';
  if (a === b && ordinaryLeft === ordinaryRight
    && (resolved !== 'cardName' || pokemonNameText(left) === pokemonNameText(right))) return 'match';
  if (resolved === 'cardType' && [a, b].some(value => /^(?:pokemon|pokemon tcg|pokemon card)$/.test(value))) return 'independent';
  if (resolved === 'finish' && Boolean(pokemonStandaloneMechanic(left)) !== Boolean(pokemonStandaloneMechanic(right))) {
    // A pure mechanic cannot oppose a finish scalar. Mixed values still pass
    // through the dimension comparison below and retain actual opposition.
    const other = pokemonStandaloneMechanic(left) ? right : left;
    if (!dimensions('finish', other).some(f => f.dimension === 'mechanic')) return 'independent';
  }
  // This equivalence is limited to the two whole ordinary spellings. Preserve
  // prior scalar conflicts with Full Art-only, unknown spellings and mixed values.
  if (ordinaryLeft || ordinaryRight) return 'conflict';
  const leftFacts = dimensions(field, left), rightFacts = dimensions(field, right);
  const comparisons: PokemonMetadataComparison[] = [];
  for (const x of leftFacts) for (const y of rightFacts) if (x.dimension === y.dimension) {
    if (x.dimension === 'name' && new Set([x.value, y.value]).has('magikarp and wailord')
      && [x.value, y.value].some(value => value === 'magikarp' || value === 'wailord') && exactTagTeamCandidate(context)) comparisons.push('match');
    else comparisons.push(dimensionComparison(x, y));
  }
  if (comparisons.includes('conflict')) return 'conflict';
  if (comparisons.includes('unknown')) return 'unknown';
  if (leftFacts.some(f => f.dimension === 'expansion') !== rightFacts.some(f => f.dimension === 'expansion')
    && leftFacts.some(f => f.dimension === 'series') && rightFacts.some(f => f.dimension === 'series')) return 'independent';
  if (comparisons.length) return 'match';
  if (leftFacts.length && rightFacts.length) return 'independent';
  // An unrecognized meaningful spelling is not a globally ignored field.
  return 'conflict';
}

function sideFacts(input: RecordValue, observations: PokemonSemanticObservation[], title: string): Fact[] {
  const facts = observations.flatMap(o => dimensions(o.field, o.value, o.path));
  // Titles provide dimensions, not a generic species guess. Reference-only or
  // negated mechanic mentions cannot establish an affirmative product claim.
  const text = canonicalPokemonText(titleWithoutConditionLabels(title));
  if (!/\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/.test(text)) {
    facts.push(...knownDimensions(text).map(([dimension, value]) => ({ dimension, value, raw: title, path: 'title' })));
  }
  const compact = readPokemonCompactTitle(title);
  if (compact) {
    facts.push(...dimensions('cardName', compact.subject.value, 'title').map(f => ({ ...f, raw: title })),
      ...dimensions('finish', compact.finish.value, 'title').map(f => ({ ...f, raw: title })),
      ...dimensions('setName', compact.release.value, 'title').map(f => ({ ...f, raw: title })));
  } else {
    const subject = titleCardName(title);
    if (subject) facts.push(...dimensions('cardName', subject, 'title').filter(f => f.dimension === 'gender').map(f => ({ ...f, raw: title })));
  }
  // Only explicit named description clauses are admitted, never incidental prose.
  const seen = new WeakSet<object>();
  let remaining = 2048;
  const visit = (value: unknown, depth: number, path: string): void => {
    if (depth > 6 || remaining-- <= 0) return;
    if (typeof value === 'string' && value.length <= 200000 && /^\s*[\[{]/.test(value)) {
      try { visit(JSON.parse(value), depth + 1, path); } catch { /* not evidence */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { value.slice(0, 256).forEach((child, i) => visit(child, depth + 1, `${path}[${i}]`)); return; }
    for (const [key, child] of Object.entries(value).slice(0, 512)) {
      const childPath = path ? `${path}.${key}` : key;
      if (isItemDescriptionField(key) && typeof child === 'string') {
        const description = itemDescriptionForParsing(child);
        if (description.length > 200000) continue;
        for (const match of description.matchAll(/(?:^|[;\n])\s*(Card Name|Mechanic|Finish|Set Name|Series|Edition|Printing)\s*[:=]\s*([^;\n]+)/gi)) {
          facts.push(...dimensions(match[1], match[2], `${childPath}:${match.index}`));
        }
      } else if (/^(?:normalizedstructuredmetadata|structuredmetadata|soldcompsmetadata|fullitemdetails|itemdetails|details|itemspecifics|localizedaspects|specifics|aspects|metadata|rawmetadata)$/.test(label(key))) visit(child, depth + 1, childPath);
    }
  };
  visit(input, 0, '');
  return facts;
}
const DIMENSION_FIELDS: Record<Dimension, string> = { name: 'cardName', gender: 'cardName', mechanic: 'mechanic', artwork: 'finishVariant', foil: 'finish',
  series: 'series', expansion: 'setName', variety: 'printing', edition: 'edition', cardClass: 'cardType', cardNumber: 'cardNumber' };

/** Whole-original companion to the scalar comparator. Does not mutate either side. */
export function pokemonSemanticMetadataConflicts(target: RecordValue, candidate: RecordValue,
  candidateTitle = String(candidate.title ?? candidate.itemTitle ?? candidate.listingTitle ?? '')): PokemonSemanticConflict[] {
  const a = readPokemonSemanticObservations(target, 'target'), b = readPokemonSemanticObservations(candidate);
  for (const [evidence, title] of [[a, String(target.title ?? '')], [b, candidateTitle]] as const) {
    for (const language of title.matchAll(/\b(English|Japanese|French|German|Italian|Spanish|Korean|Chinese)\b/gi)) {
      if (!/\b(?:not|no|without|maybe|possibly)\b[^.!?;]{0,32}$/i.test(title.slice(Math.max(0, language.index! - 32), language.index))) {
        evidence.observations.push({ field: 'language', value: language[1], path: `title[${language.index}]` });
      }
    }
  }
  // PSA/DNA is a different service, not a spelling of physical-card PSA. Keep
  // this original title claim alongside structured aliases, never over them.
  const dna = candidateTitle.match(/\bpsa[\s/]+dna\b/i);
  if (dna && !/\b(?:not|no|without|non)\b[^.!?;]{0,48}$/i.test(candidateTitle.slice(Math.max(0, dna.index! - 48), dna.index))) {
    b.observations.push({ field: 'gradingCompany', value: dna[0], path: 'title' });
  }
  const context = { target, candidate, candidateTitle };
  const conflicts: PokemonSemanticConflict[] = [];
  const add = (field: string, x: { raw: string; path: string }, y: { raw: string; path: string }, reason: string) => {
    const targetValue = x.raw, candidateValue = `${y.path}=${y.raw}`;
    if (!conflicts.some(c => c.field === field && c.targetValue === targetValue && c.candidateValue === candidateValue)) conflicts.push({ field, targetValue, candidateValue, reason });
  };
  const check = (x: PokemonSemanticObservation, y: PokemonSemanticObservation, sameSide: boolean) => {
    if (x.field !== y.field) return;
    // Rarity stays descriptive/scored, including opposing original aliases.
    // The owner explicitly excludes rarity-only differences from hard holds.
    if (x.field === 'rarity') return;
    if (comparePokemonMetadataField(x.field, x.value, y.value, context) === 'conflict') add(x.field,
      { raw: x.value, path: x.path }, { raw: y.value, path: y.path }, sameSide
        ? `${x.field} has contradictory independent original Pokémon observations (${x.path}; ${y.path})`
        : `${x.field} differs in original Pokémon metadata (${x.path}; ${y.path})`);
  };
  for (const values of [a.observations, b.observations]) values.forEach((x, i) => values.slice(i + 1).forEach(y => check(x, y, true)));
  a.observations.forEach(x => b.observations.forEach(y => check(x, y, false)));
  for (const promotion of b.observations.filter(o => o.field === 'cardName' && /^(?:the )?holy grail$/.test(canonicalPokemonText(o.value)))) {
    const targetName = a.observations.find(o => o.field === 'cardName' && dimensions(o.field, o.value).some(f => f.dimension === 'name'));
    const candidateName = b.observations.find(o => o.field === 'cardName' && dimensions(o.field, o.value).some(f => f.dimension === 'name'));
    const subject = targetName?.value ?? candidateName?.value;
    if (!subject || !promotionalCharizardEstablished(subject, context)) conflicts.push({ field: 'cardName',
      targetValue: targetName?.value ?? 'Unknown', candidateValue: `${promotion.path}=${promotion.value}`,
      reason: 'Promotional Card Name is unresolved: candidate-own subject, exact card number and release require manual identity review; Holy Grail supplies no identity match' });
  }
  // Keep the prior title-only year gate. Multiple title years stay unresolved,
  // never a fabricated candidate year or a Sports Cards season exception.
  const titleYears = [...new Set(candidateTitle.match(/\b(?:18|19|20)\d{2}\b/g) ?? [])];
  for (const expected of a.observations.filter(o => o.field === 'year' && /^\d{4}$/.test(o.value))) {
    if (titleYears.length && !titleYears.includes(expected.value)) add('year', { raw: expected.value, path: expected.path },
      { raw: titleYears.join(', '), path: 'title' }, 'candidate title declares a different Pokémon year');
  }
  const targetFacts = sideFacts(target, a.observations, String(target.title ?? ''));
  const candidateFacts = sideFacts(candidate, b.observations, candidateTitle);
  let numberOriginalsTruncated = false;
  // Only a complete compact original introduces this supplemental number fact.
  // Other originals/titles keep their exact bounded number owner's grammar;
  // partial namespaces or an omitted denominator cannot become a contradiction.
  if ([...targetFacts, ...candidateFacts].some(f => f.dimension === 'cardNumber')) {
    for (const [input, facts, title] of [[target, targetFacts, String(target.title ?? '')], [candidate, candidateFacts, candidateTitle]] as const) {
      const ledger = collectPokemonOriginalEvidence(input);
      numberOriginalsTruncated ||= ledger.truncated;
      facts.push(...ledger.observations.filter(o => o.field === 'cardNumber' && parsePokemonCardNumber(o.rawScalar))
        .map(o => ({ dimension: 'cardNumber' as const, value: String(o.rawScalar), raw: String(o.rawScalar), path: o.physicalPath })),
        ...readPokemonCardNumbersFromTitle(title).observations.map(o => ({
          dimension: 'cardNumber' as const, value: o.raw, raw: title, path: 'title',
        })));
    }
  }
  const checkDimensions = (x: Fact, y: Fact, sameSide: boolean) => {
    if (x.dimension !== y.dimension) return;
    const comparison = x.dimension === 'name' ? comparePokemonMetadataField('cardName', x.value, y.value, context) : dimensionComparison(x, y);
    if (comparison === 'conflict') add(DIMENSION_FIELDS[x.dimension], x, y,
      `${x.dimension} differs in ${sameSide ? 'independent original' : 'target/candidate'} Pokémon dimensions (${x.path}; ${y.path})`);
  };
  for (const facts of [targetFacts, candidateFacts]) facts.forEach((x, i) => facts.slice(i + 1).forEach(y => checkDimensions(x, y, true)));
  targetFacts.forEach(x => candidateFacts.forEach(y => checkDimensions(x, y, false)));
  if (a.truncated || b.truncated || numberOriginalsTruncated) conflicts.push({ field: 'pokemonMetadataReview', targetValue: a.truncated ? 'Bounded-out originals' : 'Originals retained',
    candidateValue: b.truncated || numberOriginalsTruncated ? 'Bounded-out originals' : 'Originals retained', reason: 'Pokémon original metadata read was bounded out; independent observations require manual review' });
  return conflicts;
}
