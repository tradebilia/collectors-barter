import { canonicalPokemonText as canonical, comparePokemonMetadataField, pokemonEditionMechanic, pokemonOrdinaryFinish, pokemonStandaloneMechanic } from '../shared/testAiPokemonSemanticIdentity';
import { comparePokemonCardNumberComponents, parsePokemonCardNumber } from '../shared/testAiPokemonCardNumber';
import type { CardsightLookupInput } from './cardsightAi';
import { itemDescriptionEvidenceView, itemDescriptionForParsing } from '../shared/testAiItemDescription';

type Row = Record<string, unknown>;
type Dimension = 'subject' | 'mechanic' | 'release' | 'series' | 'card number' | 'year' | 'language' | 'artist' | 'printing/finish' | 'ordinary finish' | 'original metadata';
type Fact = { dimension: Dimension; value: string };
type Facts = { facts: Fact[]; failures: Dimension[] };
export type PokemonAssessment = { exactIdentity: boolean; matched: string[]; failingDimensions: string[] };
export type PokemonParallel = { id: string | null; name: string | null; status: 'base' | 'exact' | 'review_required' };
const scalar = (v: unknown): string => typeof v === 'string' || typeof v === 'number' && Number.isFinite(v) ? String(v).trim() : '';
export const cardsightPokemonYear = (v: unknown): string => /^[1-9]\d{3}$/.test(scalar(v)) ? scalar(v) : '';
const key = (v: string) => canonical(v).replace(/ /g, '').replace(/^custom/, '');
const record = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(record) : [];
const placeholder = (v: string) => /^(?:other|regular|unknown|n a|not applicable|none|not specified)$/.test(canonical(v));
const unique = <T>(v: T[]): T[] => [...new Set(v)];
const aliases: Record<string, Dimension> = {};
for (const [dimension, names] of Object.entries({
  subject: 'cardName pokemonName character characterName name subject',
  release: 'setName cardSet set productName releaseName expansion', series: 'series',
  'card number': 'cardNumber cardNo number', year: 'year releaseYear cardYear yearManufactured yearOfManufacture manufactureYear issueYear',
  language: 'language cardLanguage printingLanguage', artist: 'artist illustrator', mechanic: 'mechanic cardType',
  'printing/finish': 'variant parallel parallelVariation printing edition editionEra finish finishVariant holoType variety varietyName',
}) as Array<[Dimension, string]>) for (const name of names.split(' ')) aliases[key(name)] = dimension;
const wrappers = new Set('itemDetails details fullItemDetails metadata rawMetadata structuredMetadata normalizedStructuredMetadata soldCompsMetadata itemSpecifics localizedAspects specifics aspects'.split(' ').map(key));
const series = (v: unknown): string | null => {
  // Presentation prefixes apply only to whole finite series labels, not releases.
  const s = canonical(v).replace(/^pokemon(?: tcg)? /, '');
  return /^(?:sun and moon|sm)$/.test(s) ? 'sun and moon' : /^(?:sword and shield|swsh)$/.test(s) ? 'sword and shield' : null;
};
const release = (v: unknown): string => {
  const s = canonical(v);
  if (/^(?:shadowless|unlimited|1st edition|first edition|red cheeks)$/.test(s)) return 'base set';
  if (/^base(?: set)?$/.test(s)) return 'base set';
  return s.replace(/^(?:sun and moon|sm\d*) team up$/, 'team up');
};
const language = (v: string) => /^(?:en|eng|english)$/.test(canonical(v)) ? 'english' : /^(?:ja|jp|japanese)$/.test(canonical(v)) ? 'japanese' : canonical(v);
function subject(v: string): { name: string; mechanic: string | null } {
  // Only one bounded terminal mechanic is separated, never arbitrary species tokens.
  const s = canonical(v), suffix = s.match(/\s+(gx|vmax|vstar|ex|v)$/);
  return { name: suffix ? s.slice(0, -suffix[0].length) : s, mechanic: suffix?.[1] ?? null };
}
const finishAliases = new Set('finish finishvariant holotype variant parallel parallelvariation'.split(' '));

/** All supported originals participate; malformed values are holds, never silent absence. */
function targetFacts(input: CardsightLookupInput, ordinaryEvidence = false): Facts {
  const result: Facts = { facts: [], failures: [] };
  const add = (name: string, value: unknown) => {
    const dimension = aliases[key(name)] ?? (ordinaryEvidence && /^(?:foil|foiltype)$/.test(key(name)) ? 'printing/finish' : undefined);
    if (!dimension || value === undefined || value === null || value === '') return;
    const s = scalar(value);
    if (!s || s.length > 4096) { result.failures.push(dimension); return; }
    if (dimension === 'year' && !cardsightPokemonYear(s)) { result.failures.push('year'); return; }
    if ((finishAliases.has(key(name)) || ordinaryEvidence && /^(?:foil|foiltype)$/.test(key(name))) && pokemonOrdinaryFinish(value)) {
      // A non-holo declaration, not a named parallel or a global placeholder.
      result.facts.push({ dimension: 'ordinary finish', value: s }); return;
    }
    if (placeholder(s)) return;
    const mechanic = pokemonStandaloneMechanic(s);
    if (dimension === 'subject') {
      const parsed = subject(s); result.facts.push({ dimension, value: parsed.name });
      if (parsed.mechanic) result.facts.push({ dimension: 'mechanic', value: parsed.mechanic });
    } else if (dimension === 'printing/finish' && /^(?:edition|editionera)$/.test(key(name)) && pokemonEditionMechanic(s)) {
      // Preserve the original Edition/Era text; its confirmed meaning is ex,
      // not an actual era or a separately named printing/finish partition.
      result.facts.push({ dimension: 'mechanic', value: 'ex' });
    } else if (dimension === 'mechanic' || dimension === 'printing/finish' && mechanic) {
      if (mechanic) result.facts.push({ dimension: 'mechanic', value: mechanic });
      else if (!/^(?:pokemon|pokemon tcg|pokemon card)$/.test(canonical(s))) result.failures.push('mechanic');
    } else if (dimension === 'printing/finish' && series(s)) {
      result.facts.push({ dimension: 'series', value: series(s)! });
    } else if (dimension === 'printing/finish' && /^(?:edition|editionera)$/.test(key(name))
      && /^(?:call of legends|team up|sun and moon team up)$/.test(canonical(s))) {
      // Existing inventories also put a named expansion under Edition/Era.
      // Keep it as an independently checked release, not a printing demand.
      result.facts.push({ dimension: 'release', value: s });
    } else result.facts.push({ dimension, value: s });
  };
  let remaining = 2048;
  const walk = (value: unknown, depth: number): void => {
    if (depth > 6 || --remaining < 0) { result.failures.push('original metadata'); return; }
    if (typeof value === 'string') {
      if (value.length > 200000) { result.failures.push('original metadata'); return; }
      try { walk(JSON.parse(value), depth + 1); } catch { result.failures.push('original metadata'); }
      return;
    }
    if (Array.isArray(value)) {
      if (value.length > 256) result.failures.push('original metadata');
      value.slice(0, 256).forEach(v => walk(v, depth + 1)); return;
    }
    if (!value || typeof value !== 'object') { result.failures.push('original metadata'); return; }
    const entries = Object.entries(value);
    if (entries.length > 512) result.failures.push('original metadata');
    const carrier = entries.find(([k]) => /^(?:name|key|label|propertyname)$/.test(key(k)));
    const values = entries.filter(([k]) => /^(?:value|values|propertyvalue)$/.test(key(k)));
    if (ordinaryEvidence && carrier && values.length && (!scalar(carrier[1]) || scalar(carrier[1]).length > 4096)) result.failures.push('original metadata');
    if (carrier && values.length) values.forEach(([, v]) => add(scalar(carrier[1]), v));
    for (const [k, v] of entries.slice(0, 512)) {
      if (carrier && values.length && /^(?:name|key|label|propertyname|value|values|propertyvalue)$/.test(key(k))) continue;
      if (ordinaryEvidence && /^(?:description|shortdescription)$/.test(key(k)) && v !== undefined && v !== null && v !== '') {
        if (typeof v !== 'string') { result.failures.push('original metadata'); continue; }
        const description = itemDescriptionForParsing(v);
        if (description.length > 200000) { result.failures.push('original metadata'); continue; }
        // Same finite named-clause grammar as the shared semantic owner; prose
        // and negated/reference values cannot become affirmative foil evidence.
        for (const match of description.matchAll(/(?:^|[;\n])\s*(Finish|Printing|Edition|Foil|Foil Type)\s*[:=]\s*([^;\n]+)/gi)) {
          if (!/\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/i.test(match[2])) add(match[1], match[2]);
        }
      } else if (wrappers.has(key(k)) && v !== undefined && v !== null && v !== '') walk(v, depth + 1);
      else add(k, v);
    }
  };
  if (input.itemDetails?.trim()) walk(input.itemDetails, 0);
  // Titles are independent mechanic declarations, not a species fallback.
  // Keep the exact bounded forms owned by titleWithoutConditionLabels in the
  // shared Pokémon semantic reader; do not erase standalone opposing mechanics.
  const title = input.title.replace(/\b(?:NM|MT|EX|VG|LP|MP|HP)\s*\/\s*(?:NM|MT|EX|VG|LP|MP|HP)\b/gi, ' ')
    .replace(/\bEX\s+condition\b|\bcondition\s*[:=]?\s*EX\b/gi, ' ')
    .replace(/\b(?:PSA|BGS|CGC|SGC)\s+(?:EX(?:[- ]MT)?|NM(?:[- ]MT)?)\s*\d+(?:\.\d+)?\b/gi, ' ');
  for (const match of canonical(title).matchAll(/\b(gx|vmax|vstar|v|ex)\b/g)) result.facts.push({ dimension: 'mechanic', value: match[1] });
  if (ordinaryEvidence && !/\b(?:not|no|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/i.test(title)
    && opposesOrdinaryFoil(title)) result.failures.push('printing/finish');
  return result;
}

function providerFacts(card: Row): Facts {
  const result: Facts = { facts: [], failures: [] };
  const add = (dimension: Dimension, value: unknown) => {
    if (value === undefined || value === null || value === '') return;
    const s = scalar(value);
    if (!s || s.length > 4096) { result.failures.push(dimension); return; }
    if (dimension === 'year' && !cardsightPokemonYear(s)) { result.failures.push('year'); return; }
    result.facts.push({ dimension, value: s });
  };
  const parsed = subject(scalar(card.name));
  add('subject', parsed.name); if (parsed.mechanic) add('mechanic', parsed.mechanic);
  add('card number', card.number); add('year', card.releaseYear); add('release', card.releaseName);
  if (!scalar(card.releaseName)) add('release', card.setName);
  add('language', card.language); add('artist', card.artist);
  for (const k of ['mechanic', 'cardType']) if (card[k] !== undefined) {
    const m = pokemonStandaloneMechanic(card[k]); if (m) add('mechanic', m); else result.failures.push('mechanic');
  }
  if (card.fields !== undefined && (!Array.isArray(card.fields) || card.fields.length > 256)) result.failures.push('original metadata');
  for (const f of rows(card.fields).slice(0, 256)) {
    const dimension = ({ series: 'series', language: 'language', artist: 'artist' } as Record<string, Dimension>)[key(scalar(f.key))];
    if (dimension) add(dimension, f.value);
  }
  for (const a of Array.isArray(card.attributes) ? card.attributes.slice(0, 256) : []) {
    const m = scalar(a).match(/^pokemon-(gx|vmax|vstar|ex|v)$/i)?.[1]?.toLowerCase();
    if (m) add('mechanic', m);
  }
  return result;
}
function providerField(card: Row, field: string): string[] {
  return rows(card.fields).slice(0, 256).filter(f => key(scalar(f.key)) === key(field)).map(f => scalar(f.value));
}
function providerNumbers(card: Row): { values: string[]; failures: Dimension[] } {
  const parsed = parsePokemonCardNumber(card.number);
  const totals = providerField(card, 'PRINTED_TOTAL');
  const values = [scalar(card.number)]; const failures: Dimension[] = [];
  if (!parsed) failures.push('card number');
  for (const total of totals) {
    const full = `${parsed?.canonical.split('/')[0] ?? ''}/${total}`;
    if (!parsePokemonCardNumber(full) || parsed?.denominator && comparePokemonCardNumberComponents(parsed.canonical, full) !== 'match') failures.push('card number');
    values.push(full);
  }
  return { values, failures };
}
const normalized = (d: Dimension, v: string) => d === 'year' ? cardsightPokemonYear(v) : d === 'language' ? language(v) : d === 'release' ? release(v) : d === 'series' ? series(v) ?? canonical(v) : canonical(v);

/** Compare every independent same-ID claim, including claims absent on the target.
 * Missing optional facts are not contradictions; original rows stay separate. */
export function assessCardsightPokemonCatalogSiblings(cards: Row[]): string[] {
  if (cards.length < 2) return [];
  const facts = cards.map(providerFacts), numbers = cards.map(providerNumbers);
  const failures: string[] = [...facts.flatMap(f => f.failures), ...numbers.flatMap(n => n.failures)];
  for (const d of ['subject', 'mechanic', 'release', 'year', 'series', 'language', 'artist'] as Dimension[]) {
    const values = facts.flatMap(f => f.facts.filter(fact => fact.dimension === d).map(fact => normalized(d, fact.value)));
    if (unique(values).length > 1) failures.push(d);
  }
  const values = numbers.flatMap(n => n.values);
  if (values.some((v, i) => values.slice(i + 1).some(w => comparePokemonCardNumberComponents(v, w) !== 'match'))) failures.push('card number');
  const codes = cards.flatMap(card => providerField(card, 'RELEASE_CODE')).map(canonical);
  if (codes.some(code => !code) || unique(codes).length > 1) failures.push('release');
  const artworks = cards.map(providerArtwork);
  if (artworks.some(a => a.malformed) || unique(artworks.flatMap(a => a.values)).length > 1) failures.push('printing/finish');
  if (cards.some(isMewPrintingIdentity) && cards.some(card => mewPrintingConflict(card))) failures.push('printing/finish');
  return unique(failures);
}

export function assessCardsightPokemonIdentity(input: CardsightLookupInput, card: Row): PokemonAssessment {
  const target = targetFacts(input), provider = providerFacts(card), numbers = providerNumbers(card);
  const failures: string[] = [...target.failures, ...provider.failures, ...numbers.failures];
  const matched: string[] = [];
  const expected = (d: Dimension) => target.facts.filter(f => f.dimension === d).map(f => f.value);
  const actual = (d: Dimension) => provider.facts.filter(f => f.dimension === d).map(f => f.value);
  for (const d of ['subject', 'mechanic', 'year', 'language', 'artist'] as Dimension[]) {
    const a = expected(d).map(v => normalized(d, v)), b = actual(d).map(v => normalized(d, v));
    const missingRequired = !b.length && d !== 'language' && d !== 'artist';
    if (unique(a).length > 1 || unique(b).length > 1 || (a.length && (missingRequired || a.some(v => b.some(w => w !== v))))
      || d === 'subject' && (!a.length || !b.length) || d === 'mechanic' && !a.length && b.length) failures.push(d);
    else if (a.length) matched.push(d);
  }
  const targetNumbers = expected('card number');
  if (!targetNumbers.length || targetNumbers.some(n => numbers.values.some(m => comparePokemonCardNumberComponents(n, m) !== 'match'))) failures.push('card number');
  else matched.push('card number');
  for (const values of [targetNumbers, numbers.values]) if (values.some((n, i) => values.slice(i + 1)
    .some(m => comparePokemonCardNumberComponents(n, m) !== 'match'))) failures.push('card number');
  const releases = expected('release'), seriesClaims = [...expected('series'), ...releases.filter(v => series(v))];
  if (seriesClaims.some(s => !actual('series').length || actual('series').some(v => (series(s) ?? canonical(s)) !== (series(v) ?? canonical(v))))) failures.push('series');
  const expansions = releases.filter(v => !series(v));
  if (expansions.some(e => !actual('release').length || actual('release').some(v => release(e) !== release(v)))) failures.push('release');
  // Broad SERIES is only hierarchy evidence alongside equal subject, mechanic,
  // number and year; unique/complete catalog population is checked by the caller.
  if (seriesClaims.length && (!expected('year').length || !actual('year').length)) failures.push('year');
  if (!failures.includes('release') && !failures.includes('series') && releases.length) matched.push('set');
  return { exactIdentity: failures.length === 0, matched: unique(matched), failingDimensions: unique(failures) };
}

/** Selected detail is a separate response and must preserve the selected identity. */
export function assessCardsightPokemonDetail(input: CardsightLookupInput, selected: Row, detail: Row, catalogSiblings: Row[] = []): string[] {
  const failures = assessCardsightPokemonIdentity(input, detail).failingDimensions;
  if (!scalar(selected.id) || scalar(detail.id) !== scalar(selected.id)) failures.push('catalog ID');
  const a = providerFacts(selected), b = providerFacts(detail);
  for (const d of ['subject', 'mechanic', 'release', 'year', 'series', 'language', 'artist'] as Dimension[]) {
    const before = a.facts.filter(f => f.dimension === d).map(f => normalized(d, f.value));
    const after = b.facts.filter(f => f.dimension === d).map(f => normalized(d, f.value));
    if (before.some(v => !after.includes(v)) || after.some(v => before.length && !before.includes(v))) failures.push(d);
  }
  for (const x of providerNumbers(selected).values) for (const y of providerNumbers(detail).values)
    if (comparePokemonCardNumberComponents(x, y) !== 'match') failures.push('card number');
  for (const f of ['RELEASE_CODE']) {
    const before = providerField(selected, f), after = providerField(detail, f);
    if (before.some(v => !after.some(w => canonical(v) === canonical(w)))) failures.push('release');
  }
  const catalogArtworks = [selected, ...catalogSiblings.filter(card => scalar(card.id) === scalar(selected.id))].map(providerArtwork);
  const before = { values: catalogArtworks.flatMap(a => a.values), malformed: catalogArtworks.some(a => a.malformed) };
  const after = providerArtwork(detail);
  if (before.malformed || after.malformed || unique(before.values).length > 1 || unique(after.values).length > 1
    || before.values.some(v => !after.values.includes(v))
    || after.values.some(v => before.values.length && !before.values.includes(v))) failures.push('printing/finish');
  const mewCatalog = [selected, ...catalogSiblings.filter(card => scalar(card.id) === scalar(selected.id))];
  if ([...mewCatalog, detail].some(isMewPrintingIdentity)) {
    const catalogPrinting = mewCatalog.flatMap(card => mewProviderPrinting(card).values);
    const detailPrinting = mewProviderPrinting(detail).values;
    if ([...mewCatalog, detail].some(card => mewPrintingConflict(card))
      || catalogPrinting.some(v => !detailPrinting.includes(v))) failures.push('printing/finish');
  }
  if (targetFacts(input).facts.some(f => f.dimension === 'ordinary finish')
    && [...mewCatalog, detail].some(ordinaryProviderFinishConflict)) failures.push('printing/finish');
  return unique(failures);
}

const artName = (v: unknown) => canonical(v).replace(/\b(?:alt|alternative)\b/g, 'alternate').replace(/^alternate art$/, 'alternate full art');
const fullArt = (v: string) => /^(?:full art|alternate full art)$/.test(v);
/** Keep catalog-owned artwork channels independent, including missing-on-detail claims. */
function providerArtwork(card: Row): { values: string[]; malformed: boolean } {
  const claims = [card.artwork, ...rows(card.fields).slice(0, 256)
    .filter(f => key(scalar(f.key)) === 'artwork').map(f => f.value)]
    .filter(v => v !== undefined && v !== null && v !== '');
  return { values: claims.filter(v => scalar(v)).map(artName),
    malformed: claims.some(v => !scalar(v) || scalar(v).length > 4096) };
}

/**
 * Independent exact artwork evidence, NOT rarity-derived and never copied from
 * the target. English Team Up 161/181 Magikarp & Wailord-GX, OOYAMA:
 * https://www.pokemon.com/us/pokemon-tcg/pokemon-cards/series/sm9/161/
 * https://www.tcgplayer.com/product/183964/pokemon-sm-team-up-magikarp-and-wailord-gx-alternate-full-art
 * English Brilliant Stars 154/172 Charizard V, Ryota Murayama:
 * https://www.pokemon.com/us/pokemon-tcg/pokemon-cards/series/swsh9/154/
 * https://www.tcgplayer.com/product/263873/pokemon-swsh09-brilliant-stars-charizard-v-alternate-full-art
 * Catalog cards and parallel submarkets remain separate:
 * https://cardsight.ai/solutions/price-data
 */
function verifiedArtwork(card: Row): string | null {
  const facts = providerFacts(card), numbers = providerNumbers(card);
  if (facts.failures.length || numbers.failures.length) return null;
  const is = (d: Dimension, v: string) => {
    const values = facts.facts.filter(f => f.dimension === d);
    return values.length > 0 && values.every(f => normalized(d, f.value) === v);
  };
  const exact = (claims: Array<[Dimension, string]>, code: string, number: string) => claims.every(([d, v]) => is(d, v))
    && providerField(card, 'RELEASE_CODE').length > 0 && providerField(card, 'RELEASE_CODE').every(v => canonical(v) === code)
    && numbers.values.some(v => parsePokemonCardNumber(v)?.canonical === number)
    && numbers.values.every(v => comparePokemonCardNumberComponents(v, number) === 'match');
  const magikarp = exact([['subject', 'magikarp and wailord'], ['mechanic', 'gx'], ['release', 'team up'],
    ['year', '2019'], ['series', 'sun and moon'], ['language', 'english'], ['artist', 'ooyama']], 'teu', '161/181');
  const charizard = exact([['subject', 'charizard'], ['mechanic', 'v'], ['release', 'brilliant stars'],
    ['year', '2022'], ['series', 'sword and shield'], ['language', 'english'], ['artist', 'ryota murayama']], 'brs', '154/172');
  return magikarp || charizard ? 'alternate full art' : null;
}

/** Scope the known printing without requiring the very facts being revalidated. */
function isMewPrintingIdentity(card: Row): boolean {
  const parsed = subject(scalar(card.name));
  return parsed.name === 'mew' && parsed.mechanic === 'ex'
    && cardsightPokemonYear(card.releaseYear) === '2024'
    && release(scalar(card.releaseName) || scalar(card.setName)) === 'paldean fates'
    && comparePokemonCardNumberComponents(scalar(card.number), '232/91') === 'match';
}

const foilName = (v: unknown) => artName(v).replace(/\bholofoil\b/g, 'holo');
/** Independent exact-card foil evidence, not artwork or a rarity heuristic:
 * https://www.pokemon.com/us/pokemon-tcg/pokemon-cards/series/sv4pt5/232/
 * https://www.tcgplayer.com/product/534919/pokemon-sv-paldean-fates-mew-ex-232-091
 * Every required provider-owned claim must exist and agree. No provider ID,
 * target finish or partial Reverse Holo submarket establishes the base foil. */
function verifiedMewHolofoil(card: Row): boolean {
  const facts = providerFacts(card), numbers = providerNumbers(card);
  if (facts.failures.length || numbers.failures.length) return false;
  if (card.series !== undefined && card.series !== null && card.series !== ''
    && (!scalar(card.series) || canonical(card.series) !== 'scarlet and violet')) return false;
  if (card.attributes !== undefined && (!Array.isArray(card.attributes) || card.attributes.length > 256
    || card.attributes.some(v => !scalar(v) || scalar(v).length > 4096))) return false;
  const fieldMechanics = rows(card.fields).filter(f => /^(?:mechanic|cardtype)$/.test(key(scalar(f.key)))).map(f => f.value);
  if (fieldMechanics.some(v => !scalar(v) || pokemonStandaloneMechanic(v) !== 'ex'
    && !/^(?:pokemon|pokemon tcg|pokemon card)$/.test(canonical(v)))) return false;
  const claims: Array<[Dimension, string]> = [['subject', 'mew'], ['mechanic', 'ex'], ['release', 'paldean fates'],
    ['year', '2024'], ['series', 'scarlet and violet'], ['language', 'english'], ['artist', 'usgmen']];
  return claims.every(([dimension, expected]) => {
    const values = facts.facts.filter(f => f.dimension === dimension);
    return values.length > 0 && values.every(f => normalized(dimension, f.value) === expected);
  }) && providerField(card, 'RELEASE_CODE').length > 0
    && providerField(card, 'RELEASE_CODE').every(v => canonical(v) === 'paf')
    && providerField(card, 'PRINTED_TOTAL').length > 0
    && providerField(card, 'PRINTED_TOTAL').every(v => parsePokemonCardNumber(v)?.canonical === '91')
    && numbers.values.some(v => parsePokemonCardNumber(v)?.canonical === '232/91')
    && numbers.values.every(v => comparePokemonCardNumberComponents(v, '232/91') === 'match');
}

/** Scoped original printing channels; parallels are separate submarkets.
 * This does not alter the existing target series/edition-era interpretation. */
function mewProviderPrinting(card: Row): { values: string[]; malformed: boolean } {
  const printingKeys = new Set('finish finishvariant holotype foil foiltype printing edition variant parallel parallelvariation variety varietyname'.split(' '));
  const claims = [...Object.entries(card).filter(([name]) => printingKeys.has(key(name))).map(([, value]) => value),
    ...rows(card.fields).slice(0, 256).filter(f => printingKeys.has(key(scalar(f.key)))).map(f => f.value)]
    .filter(v => v !== undefined && v !== null && v !== '');
  return { values: claims.filter(v => scalar(v) && !placeholder(scalar(v)) && pokemonStandaloneMechanic(v) !== 'ex').map(foilName),
    malformed: claims.some(v => !scalar(v) || scalar(v).length > 4096) };
}
function mewPrintingConflict(card: Row): boolean {
  const printing = mewProviderPrinting(card), artwork = providerArtwork(card);
  const mechanics = rows(card.fields).filter(f => /^(?:mechanic|cardtype)$/.test(key(scalar(f.key)))).map(f => f.value);
  return printing.malformed || artwork.malformed || printing.values.some(v => v !== 'holo')
    || artwork.values.some(v => foilName(v) !== 'holo')
    || card.series !== undefined && card.series !== null && card.series !== ''
      && (!scalar(card.series) || canonical(card.series) !== 'scarlet and violet')
    || mechanics.some(v => !scalar(v) || pokemonStandaloneMechanic(v) !== 'ex'
      && !/^(?:pokemon|pokemon tcg|pokemon card)$/.test(canonical(v)));
}

const opposesOrdinaryFoil = (value: unknown): boolean => !pokemonOrdinaryFinish(value)
  && /\b(?:holo(?:graphic|foil)?|foil|nonfoil)\b/.test(canonical(value))
  && comparePokemonMetadataField('finish', 'Non Holo', value) === 'conflict';

/** Reuse the bounded original reader; parallel siblings are separate markets.
 * Only explicit opposing foil is restrictive here, not rarity or missing foil. */
function ordinaryProviderFinishConflict(card: Row): boolean {
  const originals = targetFacts({ title: '', category: 'pokemon',
    itemDetails: JSON.stringify(itemDescriptionEvidenceView({ metadata: card, aspects: card.fields })) }, true);
  const foilClaims = [...originals.facts.filter(f => f.dimension === 'printing/finish').map(f => f.value),
    card.artwork,
    ...rows(card.fields).filter(f => /^(?:foil|foiltype|artwork)$/.test(key(scalar(f.key)))).map(f => f.value)];
  return originals.failures.some(d => d === 'printing/finish' || d === 'original metadata')
    || foilClaims.some(v => v !== undefined && v !== null && v !== ''
      && (!scalar(v) || scalar(v).length > 4096 || opposesOrdinaryFoil(v)))
    || verifiedMewHolofoil(card);
}

export function selectCardsightPokemonPartition(detail: Row, input: CardsightLookupInput): PokemonParallel {
  const base: PokemonParallel = { id: null, name: null, status: 'base' };
  const held: PokemonParallel = { id: null, name: null, status: 'review_required' };
  const original = targetFacts(input);
  const ordinaryFinish = original.facts.some(f => f.dimension === 'ordinary finish');
  const target = ordinaryFinish ? targetFacts(input, true) : original;
  if (target.failures.length) return held;
  const parallelName = foilName;
  const declarations = target.facts.filter(f => f.dimension === 'printing/finish').map(f => parallelName(f.value));
  if (ordinaryFinish && (declarations.some(opposesOrdinaryFoil)
    || ordinaryProviderFinishConflict(detail))) return held;
  const mewHolofoil = verifiedMewHolofoil(detail);
  const mewPrinting = isMewPrintingIdentity(detail);
  if (mewPrinting && (!assessCardsightPokemonIdentity(input, detail).exactIdentity
    || declarations.some(v => v !== 'holo') || mewPrintingConflict(detail))) return held;
  const isHolo = (Array.isArray(detail.attributes) && detail.attributes.some(v => canonical(v) === 'pokemon holo rare'))
    || providerField(detail, 'RARITY').some(v => /\bholo\b/.test(parallelName(v)) && !/\b(?:reverse|non)\b/.test(parallelName(v)));
  const baseArts = [detail.artwork, ...providerField(detail, 'ARTWORK'), verifiedArtwork(detail)].filter(v => scalar(v)).map(artName);
  if (declarations.includes('holo') && declarations.some(v => /\b(?:reverse|non) holo\b/.test(v))) return held;
  if (verifiedArtwork(detail) && declarations.some(v => /^(?:reverse|non) holo$/.test(v))) return held;
  if (detail.parallels !== undefined && (!Array.isArray(detail.parallels) || detail.parallels.length > 256)) return held;
  let selected = base;
  for (const declaration of declarations) {
    const candidates = rows(detail.parallels).filter(p => {
      const name = parallelName(p.name);
      return name === declaration || declaration === 'full art' && name === 'alternate full art';
    });
    const ids = unique(candidates.map(p => scalar(p.id)));
    if (ids.length > 1 || candidates.length && !ids[0]) return held;
    if (ids.length === 1) {
      if (ordinaryFinish && candidates.some(p => ordinaryProviderFinishConflict(p) || opposesOrdinaryFoil(p.name))) return held;
      if (selected.id && selected.id !== ids[0]) return held;
      selected = { id: ids[0], name: scalar(candidates[0].name), status: 'exact' }; continue;
    }
    if (mewPrinting && declaration === 'holo' && !mewHolofoil) return held;
    if (declaration === 'holo' && (isHolo || mewHolofoil)) continue;
    if (fullArt(declaration) && baseArts.length && baseArts.every(a => a === declaration || declaration === 'full art' && a === 'alternate full art')) continue;
    return held;
  }
  return selected;
}
