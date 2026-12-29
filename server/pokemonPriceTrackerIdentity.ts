import type { PokemonPriceTrackerLookupInput } from './pokemonPriceTracker';
import { meaningfulMetadataText } from '../shared/testAiMetadataValues';
import { comparePokemonMetadataField, canonicalPokemonText, pokemonMechanicTitleValue, pokemonMechanicTitleIsUnresolved,
  pokemonSemanticMetadataConflicts, pokemonStandaloneMechanic, readPokemonSemanticObservations } from '../shared/testAiPokemonSemanticIdentity';
import { collectPokemonOriginalEvidence, pokemonOriginalNumberGradeConflicts } from '../shared/testAiPokemonOriginalEvidence';
import { comparePokemonCardNumbers, parsePokemonCardNumber, readPokemonCardNumbersFromTitle } from '../shared/testAiPokemonCardNumber';
import { pokemonPriceTrackerNameMatches, pokemonPriceTrackerSetMatches } from '../shared/testAiPokemonPriceTracker';
import { itemDescriptionForParsing } from '../shared/testAiItemDescription';

type Row = Record<string, unknown>;
type Field = 'cardName' | 'mechanic' | 'setName' | 'series' | 'finish' | 'printing' | 'edition' | 'language' | 'year' | 'cardNumber' | 'totalSetNumber';
type Claims = { values: Partial<Record<Field, string[]>>; failing: string[]; mechanicPresent: boolean; titles: string[] };
const key = (value: string) => canonicalPokemonText(value).replace(/ /g, '').replace(/^custom/, '');
const aliases: Record<Field, string[]> = {
  cardName: ['cardname', 'pokemonname', 'name', 'character', 'charactername'],
  mechanic: ['mechanic', 'cardtype'], setName: ['setname', 'set', 'cardset', 'expansion'], series: ['series'],
  finish: ['finish', 'finishvariant', 'holotype', 'variant', 'variation', 'parallel', 'parallelvariation'],
  printing: ['printing', 'variety', 'varietyname'], edition: ['edition', 'editionera'],
  language: ['language', 'cardlanguage', 'printinglanguage'],
  year: ['year', 'releaseyear', 'issueyear', 'manufactureyear', 'yearmanufactured'],
  cardNumber: ['cardnumber', 'cardno', 'number'], totalSetNumber: ['totalsetnumber'],
};
const fieldFor = (label: string): Field | undefined => (Object.keys(aliases) as Field[]).find(field => aliases[field].includes(key(label)));
const wrappers = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails',
  'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const scalar = (value: unknown): string => (typeof value === 'string' || typeof value === 'number') ? meaningfulMetadataText(value) : '';
const unique = (values: string[]) => [...new Set(values)];
const values = (claims: Claims, field: Field): string[] => claims.values[field] ?? [];

/** Supplement the shared physical readers only for provider labels and malformed
 * values. Read every named value sibling; never project a convenient winner. */
function claimsOf(input: Row, provider: boolean): Claims {
  const result: Claims = { values: {}, failing: [], mechanicPresent: false, titles: [] };
  const ancestors = new WeakSet<object>();
  let remaining = 2048;
  const add = (field: Field, raw: unknown): void => {
    if (field === 'mechanic' && raw != null && raw !== '') result.mechanicPresent = true;
    if (Array.isArray(raw)) {
      if (raw.length > 256) result.failing.push(field);
      raw.slice(0, 256).forEach(member => {
        if (Array.isArray(member)) result.failing.push(field); else add(field, member);
      });
      return;
    }
    if (raw === null || raw === undefined || typeof raw === 'string' && !meaningfulMetadataText(raw)) return;
    if (!['string', 'number'].includes(typeof raw) || typeof raw === 'number' && !Number.isFinite(raw)) {
      result.failing.push(field); return;
    }
    const value = scalar(raw);
    if (!value || value.length > 4096) { result.failing.push(field); return; }
    (result.values[field] ??= []).push(value);
  };
  const visit = (raw: unknown, depth: number): void => {
    if (depth > 6 || remaining-- <= 0) { result.failing.push('metadata'); return; }
    if (typeof raw === 'string') {
      if (!/^\s*[\[{]/.test(raw) || raw.length > 200000) { result.failing.push('metadata'); return; }
      try { visit(JSON.parse(raw), depth + 1); } catch { result.failing.push('metadata'); }
      return;
    }
    if (!raw || typeof raw !== 'object' || ancestors.has(raw)) { if (raw != null) result.failing.push('metadata'); return; }
    ancestors.add(raw);
    try {
      if (Array.isArray(raw)) {
        if (raw.length > 256) result.failing.push('metadata');
        raw.slice(0, 256).forEach(member => visit(member, depth + 1)); return;
      }
      const entries = Object.entries(raw);
      if (entries.length > 512) result.failing.push('metadata');
      const labels = entries.filter(([label, child]) => ['name', 'key', 'label', 'propertyname'].includes(key(label))
        && typeof child === 'string' && fieldFor(child));
      const named = labels.length > 0 && entries.some(([label]) => ['value', 'values', 'propertyvalue'].includes(key(label)));
      if (named) for (const [, label] of labels) for (const [carrier, child] of entries.slice(0, 512)) {
        if (['value', 'values', 'propertyvalue'].includes(key(carrier))) add(fieldFor(label as string)!, child);
      }
      for (const [label, child] of entries.slice(0, 512)) {
        const normalized = key(label);
        if (named && ['name', 'key', 'label', 'propertyname', 'value', 'values', 'propertyvalue'].includes(normalized)) continue;
        if (provider && normalized === 'set' && child && typeof child === 'object' && !Array.isArray(child)) {
          add('setName', record(child).name); continue;
        }
        if (provider && normalized === 'prices' && child && typeof child === 'object' && !Array.isArray(child)) {
          if (record(child).primaryPrinting != null) add('printing', record(child).primaryPrinting);
          continue;
        }
        if (['title', 'itemtitle', 'listingtitle'].includes(normalized) && child != null && child !== '') {
          const titles = Array.isArray(child) ? child : [child];
          if (titles.length > 256) result.failing.push('metadata');
          for (const title of titles.slice(0, 256)) {
            if (typeof title !== 'string' || title.length > 4096) result.failing.push('mechanic');
            else if (title.trim()) result.titles.push(title);
          }
        }
        if (wrappers.has(normalized)) { if (child != null && child !== '') visit(child, depth + 1); continue; }
        const field = fieldFor(label);
        if (field && (provider || normalized !== 'name' || depth > 0)) add(field, child);
        if (['description', 'shortdescription'].includes(normalized) && typeof child === 'string') {
          const description = itemDescriptionForParsing(child);
          if (description.length > 200000) { result.failing.push('metadata'); continue; }
          for (const match of description.matchAll(/(?:^|[;\n])\s*(Card Name|Mechanic|Finish|Set Name|Series|Edition|Printing|Language|Year|Card Number)\s*[:=]\s*([^;\n]+)/gi)) {
            add(fieldFor(match[1])!, match[2]);
          }
        }
      }
    } finally { ancestors.delete(raw); }
  };
  visit(input, 0);
  // Keep the existing bounded reader as the owner of physical semantic aliases.
  const semantic = readPokemonSemanticObservations(input);
  if (semantic.truncated) result.failing.push('metadata');
  for (const observation of semantic.observations) {
    const field = fieldFor(observation.field);
    if (field) add(field, observation.value);
  }
  for (const field of Object.keys(result.values) as Field[]) result.values[field] = unique(values(result, field));
  return result;
}

type Name = { subject: string; mechanic: string | null; artwork: string | null; shiny: boolean };
function parseName(raw: string): Name | null {
  // Terminal mechanics and this finite parenthesized artwork vocabulary only.
  const match = raw.trim().match(/^([^()]+?)(?:\s+(V|VMAX|VSTAR|GX|ex))?(?:\s+\((Shiny|Full Art|Alternate Full Art|Rainbow Rare)\))?$/i);
  if (!match) return null;
  const subject = canonicalPokemonText(match[1]);
  if (!subject || /\b(?:v|vmax|vstar|gx|ex)\b/.test(subject)) return null;
  return { subject, mechanic: match[2] ? pokemonStandaloneMechanic(match[2]) : null,
    artwork: match[3] && !/^shiny$/i.test(match[3]) ? canonicalPokemonText(match[3]) : null,
    shiny: /^shiny$/i.test(match[3] ?? '') };
}
function series(raw: string): string | null {
  const clean = canonicalPokemonText(raw).replace(/^pokemon(?: tcg)? /, '');
  const names: Record<string, string> = { swsh: 'sword and shield', 'sword and shield': 'sword and shield',
    sm: 'sun and moon', 'sun and moon': 'sun and moon' };
  return names[clean] ?? null;
}
function artwork(raw: string): string | null {
  const clean = canonicalPokemonText(raw);
  if (/\b(?:alternate|alternative|alt) (?:full )?art\b/.test(clean)) return 'alternate full art';
  if (/\bfull art\b/.test(clean) || clean === 'fa') return 'full art';
  if (/\brainbow(?: rare)?\b/.test(clean)) return 'rainbow rare';
  return null;
}

/** Affirmative target-owned class wording, not absence of enhanced mechanics.
 * Require the entire title envelope and every original name/title to agree. */
function targetGenericClassFromTitle(claims: Claims, names: Name[], title: string): boolean {
  if (claims.mechanicPresent || claims.failing.some(field => ['mechanic', 'cardName', 'metadata'].includes(field))
    || !names.length || names.length !== values(claims, 'cardName').length
    || names.some(name => name.mechanic) || new Set(names.map(name => name.subject)).size !== 1) return false;
  const originals = unique([title, ...claims.titles]);
  return originals.every(original => {
    if (!original || original.length > 4096) return false;
    const clean = original.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();
    if (/[?\r\n]/.test(clean)) return false;
    const envelope = clean.match(/^(?:(\d{4})\s+)?pokemon(?:\s+(?:tcg|card))?\s+(.+)$/i);
    if (!envelope || /\b(?:not|no|non|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/i.test(clean)) return false;
    if (envelope[1] && (!/^(?:18|19|20)\d{2}$/.test(envelope[1])
      || values(claims, 'year').some(year => year !== envelope[1]))) return false;
    // Keep legitimate internal name punctuation, but never erase extra wrappers,
    // uncertainty marks or offer separators to manufacture a complete name.
    const completeName = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
    return values(claims, 'cardName').every(name => completeName(name) === completeName(envelope[2]));
  });
}

function mechanics(claims: Claims, names: Name[], title = '', targetTitleEvidence = false): string[] {
  const typed = values(claims, 'mechanic').flatMap(value => {
    if (canonicalPokemonText(value) === 'regular') return ['regular'];
    const mechanic = pokemonStandaloneMechanic(value);
    if (mechanic) return [mechanic];
    if (!/^(?:pokemon|pokemon tcg|pokemon card)$/i.test(value)) claims.failing.push('mechanic');
    return [];
  });
  // Use the semantic owner's finite word-boundary vocabulary for compound values
  // too: GX Holofoil still declares GX, and multiple mechanics remain conflicts.
  const fromFinish = [...values(claims, 'finish'), ...values(claims, 'printing')]
    .flatMap(value => canonicalPokemonText(value).match(/\b(?:vmax|vstar|gx|ex|v)\b/g) ?? []);
  const originalTitles = unique([title, ...claims.titles]).filter(Boolean);
  const fromTitles = originalTitles.flatMap(original => {
    const mechanic = pokemonMechanicTitleValue(original);
    return mechanic ? [pokemonStandaloneMechanic(mechanic)!] : [];
  });
  if (originalTitles.some(original => pokemonMechanicTitleIsUnresolved(original))) claims.failing.push('mechanic');
  const declared = unique([...typed, ...fromFinish, ...names.flatMap(name => name.mechanic ? [name.mechanic] : []),
    ...fromTitles]);
  // An explicit generic card class plus coherent complete names describes base,
  // not an enhanced mechanic. Missing/unknown class and all opposing originals stay held.
  const genericClass = values(claims, 'mechanic').some(value => /^(?:pokemon|pokemon tcg|pokemon card)$/i.test(value))
    || targetTitleEvidence && targetGenericClassFromTitle(claims, names, title);
  const completeNames = names.length > 0 && names.length === values(claims, 'cardName').length
    && new Set(names.map(name => name.subject)).size === 1 && !claims.failing.includes('cardName');
  if (!declared.length && genericClass && completeNames && !claims.failing.includes('mechanic')) return ['regular'];
  return declared;
}
function years(claims: Claims, title = ''): string[] {
  const all = values(claims, 'year');
  for (const value of all) if (!/^(?:18|19|20)\d{2}$/.test(value)) claims.failing.push('year');
  for (const match of title.matchAll(/\b(?:18|19|20)\d{2}\b/g)) {
    const before = title.slice(0, match.index), after = title.slice(match.index! + match[0].length);
    if (/[\d./:+-]$/.test(before) || /^[\d./:+-]/.test(after)) claims.failing.push('year');
    else all.push(match[0]);
  }
  const result = unique(all);
  if (result.length > 1) claims.failing.push('year');
  return result;
}
function releaseYear(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.slice(0, 10) ? value.slice(0, 4) : null;
}
function id(value: unknown): string {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? String(value) : '';
  return typeof value === 'string' && value.trim() && value.length <= 128 ? value.trim() : '';
}
function productId(value: unknown): string {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? String(value) : '';
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? value : '';
}
function databaseId(row: Row): string {
  return typeof row.id === 'string' && /^[a-f\d]{24}$/i.test(row.id) ? row.id.toLowerCase() : '';
}
function cardId(row: Row): string {
  // API `id` is a database namespace; public `id` is a product-ID alias.
  // A valid database ID never excuses a malformed/opposing numeric alias.
  const database = databaseId(row);
  const ids = [row.tcgPlayerId, ...(database ? [] : [row.id])].filter(value => value != null).map(productId);
  if (ids.length) return ids.every(value => value && value === ids[0]) ? `product:${ids[0]}` : '';
  return database ? `database:${database}` : '';
}
function setId(row: Row): string {
  const ids = [row.setId, row.tcgPlayerNumericId, record(row.set).id].filter(value => value != null).map(id);
  return ids.length && ids.every(value => value && value === ids[0]) ? ids[0] : '';
}
function strictNumber(expected: string, returned: string): boolean {
  const a = parsePokemonCardNumber(expected), b = parsePokemonCardNumber(returned);
  if (!a || !b || a.numerator.number !== b.numerator.number || a.numerator.prefix !== b.numerator.prefix || a.numerator.suffix !== b.numerator.suffix) return false;
  if (!a.denominator) return true;
  return Boolean(b.denominator && a.denominator.number === b.denominator.number && a.denominator.prefix === b.denominator.prefix && a.denominator.suffix === b.denominator.suffix);
}
function numbers(claims: Claims): string[] {
  const result = values(claims, 'cardNumber').slice();
  const totals = values(claims, 'totalSetNumber');
  for (const value of [...result, ...totals]) if (!parsePokemonCardNumber(value)) claims.failing.push('cardNumber');
  if (totals.some(value => parsePokemonCardNumber(value)?.denominator)) claims.failing.push('cardNumber');
  for (const total of totals) for (const number of values(claims, 'cardNumber')) {
    const parsed = parsePokemonCardNumber(number);
    if (!parsed) continue;
    if (parsed.denominator) {
      if (parsePokemonCardNumber(`${parsed.canonical.split('/')[0]}/${total}`)?.canonical !== parsed.canonical) claims.failing.push('cardNumber');
    } else result.push(`${number}/${total}`);
  }
  for (const a of result) for (const b of result) {
    if (comparePokemonCardNumbers(a, b) === 'different') claims.failing.push('cardNumber');
    const x = parsePokemonCardNumber(a), y = parsePokemonCardNumber(b);
    if (x && y && (x.numerator.prefix !== y.numerator.prefix || x.numerator.suffix !== y.numerator.suffix)) claims.failing.push('cardNumber');
  }
  return unique(result);
}
function semanticView(row: Row, provider: boolean): Row {
  const parsed = parseName(scalar(row.cardName ?? row.name));
  return provider ? { ...row, cardName: parsed?.subject ?? row.cardName ?? row.name,
    ...(parsed?.mechanic ? { mechanic: row.mechanic ?? parsed.mechanic } : {}) } : row;
}
function targetOf(input: PokemonPriceTrackerLookupInput): Row {
  if (!input.itemDetails || input.itemDetails.length > 200000) return { title: input.title, itemDetails: '{malformed' };
  try {
    const details = JSON.parse(input.itemDetails);
    if (!details || typeof details !== 'object' || Array.isArray(details)) throw new Error('Malformed details');
    return { title: input.title, itemDetails: details };
  } catch { return { title: input.title, itemDetails: '{malformed' }; }
}

export function assessPokemonPriceTrackerIdentity(input: PokemonPriceTrackerLookupInput, card: Row, setMetadata: Row[] = []):
  { exactIdentity: boolean; matched: string[]; failingDimensions: string[]; identityDiagnostics: string[] } {
  const target = targetOf(input), a = claimsOf(target, false), b = claimsOf(card, true);
  const failing: string[] = [];
  const matched: string[] = [];
  const an = values(a, 'cardName').map(parseName), bn = values(b, 'cardName').map(parseName);
  if (!an.length || !bn.length || an.some(name => !name) || bn.some(name => !name)) failing.push('cardName');
  const targetNames = an.filter((name): name is Name => Boolean(name)), cardNames = bn.filter((name): name is Name => Boolean(name));
  for (const x of targetNames) for (const y of cardNames) {
    if (y.shiny) {
      if (!pokemonPriceTrackerNameMatches(x.subject, `${y.subject} (Shiny)`, input.title)) failing.push('cardName');
    } else if (x.shiny !== y.shiny || x.subject !== y.subject) failing.push('cardName');
  }
  const shinyCandidate = cardNames.length > 0 && cardNames.every(name => name.shiny);
  const targetSubject = (name: Name) => shinyCandidate ? name.subject.replace(/^shiny /, '') : name.subject;
  if (new Set(targetNames.map(targetSubject)).size > 1 || new Set(cardNames.map(name => name.subject)).size > 1) failing.push('cardName');
  const am = mechanics(a, targetNames, input.title, true), bm = mechanics(b, cardNames, scalar(card.title));
  if (am.length > 1 || bm.length > 1 || bm.length && (!am.length || am[0] !== bm[0]) || am.length && (!bm.length || am[0] !== bm[0])) failing.push('mechanic');
  const ay = years(a, input.title), by = years(b, scalar(card.title));
  if (ay.length && by.some(value => value !== ay[0])) failing.push('year');
  const aa = unique([...targetNames.flatMap(name => name.artwork ? [name.artwork] : []),
    ...[...values(a, 'finish'), ...values(a, 'printing')].flatMap(value => artwork(value) ? [artwork(value)!] : [])]);
  const ba = unique([...cardNames.flatMap(name => name.artwork ? [name.artwork] : []),
    ...[...values(b, 'finish'), ...values(b, 'printing')].flatMap(value => artwork(value) ? [artwork(value)!] : [])]);
  if (aa.length > 1 || ba.length > 1 || aa.length !== ba.length || aa.length && !(aa[0] === ba[0] || aa[0] === 'full art' && ba[0] === 'alternate full art')) failing.push('artwork');
  const na = numbers(a), nb = numbers(b);
  const targetTitles = readPokemonCardNumbersFromTitle(input.title), candidateTitles = readPokemonCardNumbersFromTitle(card.title);
  if (targetTitles.ambiguous || candidateTitles.ambiguous) failing.push('cardNumber');
  if (!na.length || !nb.length || !na.every(expected => nb.some(returned => strictNumber(expected, returned)))) failing.push('cardNumber');
  for (const expected of [...na, ...targetTitles.observations.map(value => value.raw)]) for (const returned of [...nb, ...candidateTitles.observations.map(value => value.raw)]) {
    const x = parsePokemonCardNumber(expected), y = parsePokemonCardNumber(returned);
    if (comparePokemonCardNumbers(expected, returned) === 'different' || x && y && (x.numerator.prefix !== y.numerator.prefix || x.numerator.suffix !== y.numerator.suffix)) failing.push('cardNumber');
  }
  const originals = pokemonOriginalNumberGradeConflicts(target, card, input.title, scalar(card.title));
  if (originals.truncated || collectPokemonOriginalEvidence(target).truncated || collectPokemonOriginalEvidence(card).truncated) failing.push('metadata');
  failing.push(...originals.conflicts.filter(conflict => conflict.field === 'cardNumber').map(conflict => conflict.field));

  const targetSets = values(a, 'setName'), cardSets = values(b, 'setName');
  if (!targetSets.length || !cardSets.length || cardSets.some(value => series(value))) failing.push('setName');
  if (cardSets.some(x => cardSets.some(y => !pokemonPriceTrackerSetMatches(x, y)))) failing.push('setName');
  const generic = targetSets.some(value => series(value));
  if (!Array.isArray(setMetadata) || setMetadata.length > 512) failing.push('setMetadata');
  const bound = (Array.isArray(setMetadata) ? setMetadata.slice(0, 512) : []).filter(row => setId(row) && setId(row) === setId(card)
    || scalar(row.name) && cardSets.some(name => pokemonPriceTrackerSetMatches(name, scalar(row.name))));
  if (generic) {
    const targetSeries = unique([...targetSets.map(series), ...values(a, 'series').map(series), ...values(a, 'edition').map(series)].filter((value): value is string => Boolean(value)));
    if (!setId(card) || !bound.length || targetSeries.length !== 1 || ay.length !== 1) failing.push('setMetadata');
    for (const row of bound) {
      if (!setId(row) || setId(row) !== setId(card) || !scalar(row.name) || !cardSets.every(name => pokemonPriceTrackerSetMatches(name, scalar(row.name)))
        || series(scalar(row.series)) !== targetSeries[0] || releaseYear(row.releaseDate) !== ay[0]) failing.push('setMetadata');
    }
  }
  for (const expected of targetSets) if (!series(expected) && !cardSets.every(returned => pokemonPriceTrackerSetMatches(expected, returned))) failing.push('setName');
  // Independent set facts cannot conceal contrary API card facts or originals.
  for (const row of bound) {
    const year = releaseYear(row.releaseDate), releaseSeries = series(scalar(row.series));
    if (!year || !releaseSeries || setId(row) !== setId(card) || !cardSets.every(name => pokemonPriceTrackerSetMatches(name, scalar(row.name)))) failing.push('setMetadata');
    if (ay.length && year !== ay[0] || by.length && year !== by[0]) failing.push('year');
    for (const value of [...values(a, 'series'), ...values(b, 'series'), ...values(a, 'edition'), ...values(b, 'edition')]) {
      if (series(value) && series(value) !== releaseSeries) failing.push('series');
    }
  }
  for (const x of [...values(a, 'series'), ...values(a, 'edition')].filter(value => series(value))) {
    for (const y of [...values(b, 'series'), ...values(b, 'edition')].filter(value => series(value))) if (series(x) !== series(y)) failing.push('series');
  }
  const semanticConflicts = pokemonSemanticMetadataConflicts(semanticView(target, false), semanticView(card, true), scalar(card.title));
  failing.push(...semanticConflicts.filter(conflict => !['setName', 'rarity'].includes(conflict.field)
    && !(shinyCandidate && conflict.field === 'cardName')).map(conflict => conflict.field));
  // Expansion comparisons above are provider-local; every original named set
  // must still agree, and pure era facts are independent of physical editions.
  for (const field of ['finish', 'printing', 'edition', 'language'] as const) {
    const av = values(a, field).filter(value => !pokemonStandaloneMechanic(value) && !(field === 'edition' && series(value)));
    const bv = values(b, field).filter(value => !pokemonStandaloneMechanic(value) && !(field === 'edition' && series(value)));
    for (const members of [av, bv]) for (const x of members) for (const y of members) if (comparePokemonMetadataField(field, x, y) === 'conflict') failing.push(field);
    for (const x of av) for (const y of bv) if (comparePokemonMetadataField(field, x, y) === 'conflict') failing.push(field);
  }
  const af = [...values(a, 'finish'), ...values(a, 'printing')], bf = [...values(b, 'finish'), ...values(b, 'printing')];
  for (const members of [af, bf]) for (const x of members) for (const y of members) if (comparePokemonMetadataField('finish', x, y) === 'conflict') failing.push('finish');
  for (const x of af) for (const y of bf) if (comparePokemonMetadataField('finish', x, y) === 'conflict') failing.push('finish');
  if (card.tcgPlayerId != null || card.id != null) { if (!cardId(card)) failing.push('catalogId'); }
  if (card.setId != null && !setId(card)) failing.push('setId');
  failing.push(...a.failing, ...b.failing);
  const failingDimensions = unique(failing);
  if (!failingDimensions.includes('cardName')) matched.push('card name');
  if (!failingDimensions.includes('cardNumber')) matched.push('card number');
  if (!failingDimensions.some(value => ['setName', 'setMetadata', 'series', 'year'].includes(value))) matched.push('set');
  if (aa.length && !failingDimensions.includes('artwork')) matched.push('artwork');
  if (am.length && !failingDimensions.includes('mechanic')) matched.push('mechanic');
  const labels: Record<string, string> = { cardName: 'Card Name', cardNumber: 'Card Number', setName: 'Set Name',
    setMetadata: 'Independent set metadata', catalogId: 'Catalog ID', setId: 'Set ID', metadata: 'Original metadata' };
  const identityDiagnostics = failingDimensions.map(field => field === 'mechanic'
    ? !am.length ? 'Missing target Card Type: no unambiguous target-owned type evidence was established.'
      : !bm.length ? 'Missing provider Card Type: no unambiguous provider-owned type evidence was established.'
      : 'Card Type/mechanic conflicts or has unresolved original claims.'
    : `${labels[field] ?? field.charAt(0).toUpperCase() + field.slice(1)} does not satisfy the exact identity checks.`);
  return { exactIdentity: !failingDimensions.length, matched, failingDimensions, identityDiagnostics };
}

/** Sibling checks compare known claims, not prices, images or scoring flags. */
function rowsDisagree(left: Row, right: Row, requireKnown = false): string[] {
  const a = claimsOf(left, true), b = claimsOf(right, true);
  const failing: string[] = [];
  const an = values(a, 'cardName').map(parseName), bn = values(b, 'cardName').map(parseName);
  if ([...an, ...bn].some(value => !value)) failing.push('cardName');
  const am = mechanics(a, an.filter((value): value is Name => Boolean(value)), scalar(left.title));
  const bm = mechanics(b, bn.filter((value): value is Name => Boolean(value)), scalar(right.title));
  if (am.length > 1 || bm.length > 1 || am.length && bm.length && am[0] !== bm[0] || requireKnown && am.length && !bm.length) failing.push('mechanic');
  const ay = years(a, scalar(left.title)), by = years(b, scalar(right.title));
  if (ay.length && by.length && ay[0] !== by[0] || requireKnown && ay.length && !by.length) failing.push('year');
  const art = (claims: Claims, names: Array<Name | null>) => unique([...names.flatMap(name => name?.artwork ? [name.artwork] : []),
    ...[...values(claims, 'finish'), ...values(claims, 'printing')].flatMap(value => artwork(value) ? [artwork(value)!] : [])]);
  const aa = art(a, an), ba = art(b, bn);
  if (aa.length > 1 || ba.length > 1 || aa.length && ba.length && aa[0] !== ba[0] || requireKnown && aa.length && !ba.length) failing.push('artwork');
  if (cardId(left) !== cardId(right)) failing.push('catalogId');
  if (databaseId(left) && databaseId(right) && databaseId(left) !== databaseId(right)) failing.push('catalogId');
  if (setId(left) && (!setId(right) || setId(left) !== setId(right)) || setId(right) && setId(left) && setId(left) !== setId(right)) failing.push('setId');
  const na = numbers(a), nb = numbers(b);
  for (const x of na) for (const y of nb) {
    const nx = parsePokemonCardNumber(x), ny = parsePokemonCardNumber(y);
    if (requireKnown ? !strictNumber(x, y) : comparePokemonCardNumbers(x, y) === 'different'
      || nx && ny && (nx.numerator.prefix !== ny.numerator.prefix || nx.numerator.suffix !== ny.numerator.suffix)) failing.push('cardNumber');
  }
  for (const field of ['cardName', 'setName', 'series', 'finish', 'printing', 'edition', 'language', 'year'] as const) {
    const av = values(a, field), bv = values(b, field);
    if (requireKnown && av.length && !bv.length) failing.push(field);
    for (const x of av) for (const y of bv) {
      if (field === 'setName' ? !pokemonPriceTrackerSetMatches(x, y)
        : field === 'cardName' ? canonicalPokemonText(x) !== canonicalPokemonText(y)
        : field === 'year' ? x !== y : comparePokemonMetadataField(field, x, y) === 'conflict') failing.push(field);
    }
  }
  if (requireKnown && na.length && !nb.length) failing.push('cardNumber');
  failing.push(...pokemonSemanticMetadataConflicts(semanticView(left, true), semanticView(right, true)).filter(conflict => !['setName', 'rarity'].includes(conflict.field)).map(conflict => conflict.field));
  const af = [...values(a, 'finish'), ...values(a, 'printing')], bf = [...values(b, 'finish'), ...values(b, 'printing')];
  for (const members of [af, bf]) for (const x of members) for (const y of members) if (comparePokemonMetadataField('finish', x, y) === 'conflict') failing.push('finish');
  for (const x of af) for (const y of bf) if (comparePokemonMetadataField('finish', x, y) === 'conflict') failing.push('finish');
  failing.push(...a.failing, ...b.failing);
  return unique(failing);
}

export function assessPokemonPriceTrackerDetail(input: PokemonPriceTrackerLookupInput, selected: Row, detail: Row,
  setMetadata: Row[] = [], responseLanguage?: unknown): string[] {
  if (!Object.keys(record(detail)).length) return ['detail'];
  const language = typeof responseLanguage === 'string' && responseLanguage.length <= 4096 ? scalar(responseLanguage) : '';
  const languageFailures: string[] = [];
  if (responseLanguage !== undefined && !language) languageFailures.push('language');
  if (language) for (const [row, provider] of [[targetOf(input), false], [selected, true], [detail, true]] as const) {
    const claims = claimsOf(row, provider);
    if (claims.failing.includes('language')) languageFailures.push('language');
    for (const claim of values(claims, 'language')) {
      if (comparePokemonMetadataField('language', language, claim) !== 'match') languageFailures.push('language');
    }
    languageFailures.push(...pokemonSemanticMetadataConflicts({ language }, row, scalar(row.title))
      .filter(conflict => conflict.field === 'language').map(conflict => conflict.field));
  }
  const originalClaims = claimsOf(detail, true);
  // Only independently bound, otherwise-absent language enters this ephemeral
  // comparison view. Raw detail and all explicit/nested originals are retained.
  const comparisonDetail = language && !values(originalClaims, 'language').length && !originalClaims.failing.includes('language')
    ? { ...detail, language } : detail;
  const failing = [...assessPokemonPriceTrackerIdentity(input, selected, setMetadata).failingDimensions,
    ...assessPokemonPriceTrackerIdentity(input, comparisonDetail, setMetadata).failingDimensions,
    ...rowsDisagree(selected, comparisonDetail, true), ...languageFailures];
  if (!cardId(selected) || !cardId(detail) || cardId(selected) !== cardId(detail)) failing.push('catalogId');
  return unique(failing);
}

export function pokemonPriceTrackerCatalogRowsAgree(rows: Row[]): boolean {
  if (!Array.isArray(rows) || rows.length > 512) return false;
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!Object.keys(record(row)).length) return false;
    const identity = cardId(row);
    if (!identity) return false;
    const siblings = groups.get(identity) ?? [];
    if (siblings.some(sibling => rowsDisagree(sibling, row).length || rowsDisagree(row, sibling).length)) return false;
    siblings.push(row); groups.set(identity, siblings);
  }
  return true;
}
