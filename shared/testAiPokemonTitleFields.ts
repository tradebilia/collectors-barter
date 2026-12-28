/**
 * Candidate-owned title evidence only. No target, catalog, score, card ID, name
 * helper or semantic-comparison dependency. These readers do not grant a Match.
 * Values are canonical descriptors, not rewritten provider/inventory facts.
 */
import { readPokemonCardNumbersFromTitle } from './testAiPokemonCardNumber';
import { POKEMON_TITLE_RELEASE_NAMES, withoutPokemonTitleReleaseNames } from './testAiPokemonReleaseNames';
import { readPokemonCompactTitle } from './testAiPokemonCompactTitle';

type Assessment = { value: string | null; unresolved: boolean };
type Word = { text: string; start: number; end: number };
type Claim = { value: string; dimension: string; start: number; end: number; first: number; last: number };
type Phrase = { words: string[]; value: string; dimension: string };
const absent = (): Assessment => ({ value: null, unresolved: false });
const unresolved = (): Assessment => ({ value: null, unresolved: true });

const finishPhrases: Phrase[] = [
  ['alternate full art', 'Alternate Full Art', 'art'], ['alternative full art', 'Alternate Full Art', 'art'],
  ['alt full art', 'Alternate Full Art', 'art'], ['alternate art', 'Alternate Art', 'art'],
  ['alternative art', 'Alternate Art', 'art'], ['alt art', 'Alternate Art', 'art'],
  ['full art', 'Full Art', 'art'], ['reverse holographic', 'Reverse Holo', 'foil'],
  ['reverse holofoil', 'Reverse Holo', 'foil'], ['reverse holo', 'Reverse Holo', 'foil'],
  ['reverse foil', 'Reverse Holo', 'foil'], ['non holographic', 'Non Holo', 'foil'],
  ['non holofoil', 'Non Holo', 'foil'], ['non holo', 'Non Holo', 'foil'],
  ['non foil', 'Non Holo', 'foil'], ['nonfoil', 'Non Holo', 'foil'],
  ['holographic', 'Holo', 'foil'], ['holofoil', 'Holo', 'foil'], ['holo', 'Holo', 'foil'],
  ['foil', 'Holo', 'foil'], ['normal', 'Normal', 'foil'],
  ['rainbow', 'Rainbow', 'art'], ['gold', 'Gold', 'art'],
].map(([words, value, dimension]) => ({ words: words.split(' '), value, dimension }));

// Longest whole declarations precede their component words. Holo by itself is
// never a rarity; Ultra Rare Holo is Ultra Rare plus a separate foil descriptor.
const rarityNames = [
  'Special Illustration Rare', 'Shiny Ultra Rare', 'Illustration Rare', 'Rainbow Rare',
  'Secret Rare', 'Double Rare', 'Hyper Rare', 'Shiny Rare', 'Ultra Rare',
  'Holo Rare LV.X', 'Holo Rare VSTAR', 'Holo Rare VMAX', 'Holo Rare EX', 'Holo Rare GX', 'Holo Rare V',
  'Holo Rare', 'Rare ACE', 'Rare BREAK', 'Amazing Rare', 'Radiant Rare', 'ACE SPEC Rare',
  'Classic Collection', 'Black White Rare', 'Mega Attack Rare', 'Uncommon', 'Common', 'Rare', 'Promo',
];
const rarityPhrases: Phrase[] = rarityNames.flatMap(value => {
  const words = value.toLowerCase().split(' ');
  const phrases: Phrase[] = [{ words, value, dimension: 'rarity' }];
  if (words[0] === 'holo' && words[1] === 'rare') {
    phrases.push({ words: ['rare', 'holo', ...words.slice(2)], value, dimension: 'rarity' });
  } else if (['Ultra Rare', 'Secret Rare', 'Rainbow Rare', 'Shiny Rare'].includes(value)) {
    phrases.push({ words: ['rare', ...words.slice(0, -1)], value, dimension: 'rarity' });
  }
  return phrases;
}).sort((a, b) => b.words.length - a.words.length);

// Comparison spelling matches the shared release separator. Every comparison
// character retains its input offset; masking never compacts the original title.
function releaseProjection(text: string): { text: string; offsets: number[] } {
  let expanded = '';
  const positions: number[] = [];
  for (let i = 0; i < text.length;) {
    const char = String.fromCodePoint(text.codePointAt(i)!);
    const normalized = char.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
    const part = /[’']/u.test(normalized) ? '' : normalized === '&' ? ' and '
      : normalized.replace(/[^\p{L}\p{N}]/gu, ' ');
    expanded += part;
    positions.push(...Array.from({ length: part.length }, () => i));
    i += char.length;
  }
  const tokens = [...expanded.matchAll(/[\p{L}\p{N}]+/gu)];
  let canonical = '';
  const offsets: number[] = [];
  for (const token of tokens) {
    if (canonical) { canonical += ' '; offsets.push(positions[token.index!]); }
    canonical += token[0];
    offsets.push(...positions.slice(token.index!, token.index! + token[0].length));
  }
  return { text: canonical, offsets };
}
const releaseLabels = [...new Set([...POKEMON_TITLE_RELEASE_NAMES, 'Base Set'].map(label => releaseProjection(label).text))]
  .sort((a, b) => b.length - a.length || a.localeCompare(b));
const releasePattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${releaseLabels.join('|')})(?![\\p{L}\\p{N}])`, 'gu');

function prepare(title: string): { text: string; original: string; words: Word[]; unsafe: boolean; terminalClause: boolean } | null {
  if (typeof title !== 'string' || title.length > 4096) return null;
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-');
  const original = normalize(title);
  if (original.length > 4096) return null;
  const numbers = readPokemonCardNumbersFromTitle(title);
  let text = original;
  const mask = (start: number, end: number) => {
    text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
  };
  let partialRelease = false, segmentStart = 0;
  // Read the exact original first. Only validated observations create number
  // boundaries; raw namespace, index and number ownership remain with its reader.
  const boundaries = numbers.observations.map(number => ({
    start: normalize(title.slice(0, number.index)).length,
    end: normalize(title.slice(0, number.index + number.raw.length)).length,
  }));
  for (let i = 0; i <= boundaries.length; i++) {
    const end = boundaries[i]?.start ?? original.length;
    const projected = releaseProjection(original.slice(segmentStart, end));
    // Shared partial-label guard prevents a short label swallowing an incomplete
    // longer label. Unknown remainder is retained for ordinary suffix closure.
    const separated = withoutPokemonTitleReleaseNames(projected.text);
    partialRelease ||= separated.unresolved;
    for (const match of projected.text.matchAll(new RegExp(releasePattern.source, releasePattern.flags))) {
      // A sole pre-number complete release may itself be the actual card name.
      // Do not erase that subject to turn its suffix rarity into a bare label.
      if (i === 0 && separated.possibleName) continue;
      if (!match[0].includes(' ') && !(i > 0 && match.index === 0 && /\p{L}/u.test(match[0]))) continue;
      const start = segmentStart + projected.offsets[match.index!];
      const last = segmentStart + projected.offsets[match.index! + match[0].length - 1];
      mask(start, last + String.fromCodePoint(original.codePointAt(last)!).length);
    }
    if (boundaries[i]) { mask(boundaries[i].start, boundaries[i].end); segmentStart = boundaries[i].end; }
  }
  // Only these COMPLETE terminal clauses are presentation. Individual deal or
  // shipping words and arbitrary adjacent prose are never wrapper vocabulary.
  const clause = /(?<![\p{L}\p{N}])(?:incredible\s+deal|great\s+deal|free\s+shipping)\s*[.!]?\s*$/u.exec(original);
  if (clause) mask(clause.index, text.length);
  // HP is also the existing condition abbreviation. Only numeric HP claims
  // need this exact positive integer grammar; do not turn decimals/signs/long
  // values into harmless numeric tokens by splitting them into words.
  const malformedFusedHP = [...text.matchAll(/(?<![\p{L}\p{N}])(?:[+-]?\d+(?:\.\d+)?hp|hp[+-]?\d+(?:\.\d+)?)(?![\p{L}\p{N}.])/gu)]
    .some(match => !/^(?:[1-9]\d{0,2}hp|hp[1-9]\d{0,2})$/u.test(match[0]));
  const malformedHP = malformedFusedHP || [...text.matchAll(/(?<![\p{L}\p{N}])hp(?![\p{L}\p{N}])/gu)].some(match => {
    // HP 330 takes its value to the right, not an earlier listing year.
    const after = /^\s+([+-]?\d+(?:\.\d+)?)(?![\p{L}\p{N}.])/u.exec(text.slice(match.index! + 2));
    const before = /(?<![\p{L}\p{N}.])([+-]?\d+(?:\.\d+)?)\s+$/u.exec(text.slice(0, match.index));
    const number = after?.[1] ?? before?.[1];
    return Boolean(number && !/^[1-9]\d{0,2}$/u.test(number));
  });
  const words = [...text.matchAll(/[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*/gu)]
    .map(m => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }));
  const stack: string[] = [];
  let malformed = false;
  for (const char of original) {
    if (char === '(' || char === '[') stack.push(char);
    if (char === ')' || char === ']') {
      if (stack.pop() !== (char === ')' ? '(' : '[')) malformed = true;
    }
  }
  const unsafe = malformed || stack.length > 0 || numbers.ambiguous || partialRelease || malformedHP
    || /[\r\n\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f{}<>?]/u.test(original)
    || /\b(?:not|no|without|maybe|possibly|perhaps|probably|uncertain|unsure|unknown|style|inspired|reference|proxy|replica|reproduction|fake|lot|bundle|collection|choose|pick|select|selection|mystery|random|assorted|either|or|versus|vs|similar|wanted|looking|poster|sleeve|sleeves|pack|packs|box|boxes)\b/u.test(text)
    || /\b(?:\d+|two|three|multiple)\s+(?:cards|copies|items)\b/u.test(text);
  return { text, original, words, unsafe, terminalClause: Boolean(clause) };
}

function scan(text: string, words: Word[], phrases: Phrase[]): { claims: Claim[]; malformed: boolean } {
  const claims: Claim[] = [];
  let malformed = false;
  for (let i = 0; i < words.length; i++) {
    const phrase = phrases.find(p => p.words.every((word, j) => words[i + j]?.text === word));
    if (!phrase) continue;
    const last = i + phrase.words.length - 1;
    const validGaps = phrase.words.every((_, j) => j === 0 || /^[\s-]+$/u.test(text.slice(words[i + j - 1].end, words[i + j].start)));
    if (!validGaps) malformed = true;
    claims.push({ value: phrase.value, dimension: phrase.dimension, start: words[i].start,
      end: words[last].end, first: i, last });
    i = last;
  }
  return { claims, malformed };
}

// Listing wrappers allowed after a suffix declaration, not arbitrary prose.
// These finite tokens cannot manufacture a subject or an expansion identity.
const tailWords = new Set(('holo holographic holofoil foil reverse non nonfoil full art alt alternate alternative normal rainbow gold '
  + 'special illustration shiny ultra secret double hyper rare uncommon common promo amazing radiant ace spec classic collection '
  + 'v vmax vstar gx ex lv.x break pokemon pokémon tcg card cards rarity finish variant english japanese french german italian spanish korean chinese '
  + 'psa bgs cgc sgc tag beckett graded raw ungraded gem mint pristine near nm mt lp mp hp vg condition unlimited shadowless first 1st edition '
  + 'wotc wizards authentic').split(' '));
function wrapper(word: string): boolean {
  return tailWords.has(word) || /^\d+(?:\.\d+)?$/u.test(word)
    || /^(?:[1-9]\d{0,2}hp|hp[1-9]\d{0,2})$/u.test(word);
}
function fieldLabel(words: Word[], claim: Claim, text: string, label: string): boolean {
  return claim.first > 0 && words[claim.first - 1].text === label
    && /^\s*[:=]\s*-?\s*$/u.test(text.slice(words[claim.first - 1].end, claim.start));
}
function suffixContext(words: Word[], claim: Claim): boolean {
  return words.slice(claim.last + 1).every(word => wrapper(word.text));
}
function subjectBefore(words: Word[], claim: Claim): boolean {
  // A descriptor alone or just a Pokemon/TCG wrapper is not a named offer.
  return words.slice(0, claim.first).some(word => !wrapper(word.text));
}
function prefixSubjectClosed(words: Word[], claims: Claim[]): boolean {
  const first = Math.min(...claims.map(claim => claim.first));
  const last = Math.max(...claims.map(claim => claim.last));
  const tail = words.slice(last + 1);
  const subjects = tail.filter(word => !wrapper(word.text) && word.text !== 'and');
  return words.slice(0, first).every(word => wrapper(word.text) && !['finish', 'rarity'].includes(word.text))
    && subjects.length > 0 && subjects.length <= 4
    && !tail.some(word => /^(?:deal|bargain|discount|shipping|may|be|2x)$/u.test(word.text));
}
function multiOffer(text: string, words: Word[], claims: Claim[]): boolean {
  // Ampersand/and in a named TAG TEAM subject is retained. Connectors between
  // actual descriptors are allowed; a new subject after a connector is not.
  const prefix = text.slice(0, claims[0]?.start ?? text.length);
  if (/[\p{L}]\s*[+/]\s*[\p{L}]/u.test(prefix)
    && !/\b(?:nm|mt|ex|vg|lp|mp|hp)\s*\/\s*(?:nm|mt|ex|vg|lp|mp|hp)\b/u.test(prefix)) return true;
  if (/\band\b/u.test(prefix) && !/\b(?:gx|tag team)\b/u.test(prefix)) return true;
  const tail = text.slice(Math.max(...claims.map(claim => claim.end)));
  if (prefixSubjectClosed(words, claims) && !/[+/]/u.test(tail)
    && /^[\s\p{L}.\d-]+(?:&|\band\b)[\s\p{L}.\d-]+\b(?:gx|tag team)\b[\s\p{L}.\d-]*$/u.test(tail)) return false;
  return /(?:\+|\/|&|\band\b)/gu.test(text.slice(claims[0]?.start ?? text.length))
    && claims.some(claim => words.slice(claim.last + 1).some((word, j, rest) => {
      if (word.text === 'and' && rest[j + 1] && !wrapper(rest[j + 1].text)) return true;
      const before = text.slice(claim.end, word.start);
      return !wrapper(word.text) && /[+/&]/u.test(before);
    }));
}

function finishSuffixClosed(words: Word[], claims: Claim[]): boolean {
  const last = Math.max(...claims.map(claim => claim.last));
  if (words.slice(last + 1).every(word => wrapper(word.text))) return true;
  // Complete prefix artwork/foil descriptors may precede a named subject.
  return prefixSubjectClosed(words, claims);
}

function attachedNegative(text: string, claims: Claim[]): boolean {
  return claims.some(claim => claim.start > 0 && text[claim.start - 1] === '-'
    && (claim.start < 2 || /[\s([:=]/u.test(text[claim.start - 2])));
}

function finishAssessment(title: string): Assessment {
  const compact = readPokemonCompactTitle(title);
  if (compact) return { value: compact.finish.value, unresolved: false };
  const prepared = prepare(title);
  if (!prepared) return unresolved();
  const { text, original, words, unsafe } = prepared;
  const { claims, malformed } = scan(original, words, finishPhrases);
  if (!claims.length) return absent();
  // Simple prefix words can be a card's name (Rainbow Energy, Gold Potion,
  // Holo Energy), not a finish. A complete finish phrase or named field is
  // supported; incidental prefix names are excluded without asserting conflict.
  const actual = claims.filter(claim => {
    if (!claim.value.includes(' ') && words[claim.last + 1]
      && !fieldLabel(words, claim, text, 'finish')
      && !wrapper(words[claim.last + 1].text)
      && words.slice(0, claim.first).every(word => wrapper(word.text))
      && !claims.some(other => other.last < claim.first && other.value.includes(' '))) return false;
    return claim.first > 0 || claim.last === words.length - 1
      || claim.value.includes(' ') || fieldLabel(words, claim, text, 'finish') || suffixContext(words, claim);
  });
  if (!actual.length) return absent();
  if (unsafe || malformed || attachedNegative(text, actual) || multiOffer(text, words, actual)) return unresolved();
  if (!finishSuffixClosed(words, actual)) return unresolved();
  // Different observations in the same dimension are never silently erased.
  const art = [...new Set(actual.filter(c => c.dimension === 'art').map(c => c.value))];
  const foil = [...new Set(actual.filter(c => c.dimension === 'foil').map(c => c.value))];
  if (art.length > 1 || foil.length > 1) return unresolved();
  return { value: [...art, ...foil].join(' ') || null, unresolved: false };
}

function rarityAssessment(title: string): Assessment {
  const compact = readPokemonCompactTitle(title);
  if (compact) return { value: compact.rarity.value, unresolved: false };
  const prepared = prepare(title);
  if (!prepared) return unresolved();
  const { text, original, words, unsafe, terminalClause } = prepared;
  const scanned = scan(original, words, rarityPhrases);
  const malformed = scanned.malformed;
  const claims = scanned.claims.filter(claim => !(claim.value === 'Rare' && words[claim.last + 1]?.text === 'candy'));
  if (!claims.length) return absent();
  const actual = claims.filter(claim => fieldLabel(words, claim, text, 'rarity') && suffixContext(words, claim)
    || (subjectBefore(words, claim) && suffixContext(words, claim))
    || (claim.first === 0 && claim.value.includes(' ') && (prefixSubjectClosed(words, claims)
      || terminalClause && suffixContext(words, claim))));
  // A rarity-looking suffix followed by unrecognized offer prose is unresolved,
  // whereas an initial Rare Candy/name or descriptor-only title is absent.
  const suspect = claims.some(claim => subjectBefore(words, claim)
    && !/^\s+candy\b/u.test(text.slice(claim.end))
    || fieldLabel(words, claim, text, 'rarity')
    || claim.first === 0 && claim.value.includes(' ') && words.slice(claim.last + 1).some(word => !wrapper(word.text)));
  if (!actual.length) return suspect ? unresolved() : absent();
  if (unsafe || malformed || attachedNegative(text, claims) || multiOffer(text, words, claims)) return unresolved();
  const values = [...new Set(claims.filter(claim => actual.includes(claim) || subjectBefore(words, claim)).map(claim => claim.value))];
  if (values.length !== 1) return unresolved();
  return { value: values[0], unresolved: false };
}

export function pokemonFinishTitleValue(title: string): string | null {
  return finishAssessment(title).value;
}
export function pokemonRarityTitleValue(title: string): string | null {
  return rarityAssessment(title).value;
}
/** A complete compact condition witness only; never marketplace state or grade. */
export function pokemonConditionTitleValue(title: string): string | null {
  return readPokemonCompactTitle(title)?.condition.value ?? null;
}
/** True only for bounded-out reads or unsafe/malformed/opposing actual claims. */
export function pokemonFinishTitleIsUnresolved(title: string): boolean {
  return finishAssessment(title).unresolved;
}
/** Rarity remains descriptive: this flag does not authorize a material hold. */
export function pokemonRarityTitleIsUnresolved(title: string): boolean {
  return rarityAssessment(title).unresolved;
}
