import { describe, expect, it } from 'vitest';
import { comparePokemonCardNumberComponents, readPokemonCardNumbersFromTitle } from './testAiPokemonCardNumber';
import { comparePokemonMetadataField, pokemonSemanticMetadataConflicts, titleCardName } from './testAiPokemonSemanticIdentity';
import { pokemonFinishTitleValue, pokemonRarityTitleValue } from './testAiPokemonTitleFields';

const reported = 'Nidoran Male 1st Edition Normal C Base Set 55 LP';

describe('approved candidate-only compact Pokemon title public readers', () => {
  it('separates the exact reported full name while retaining explicit male identity', () => {
    expect(titleCardName(reported)).toBe('nidoran male');
    expect(comparePokemonMetadataField('cardName', 'Nidoran', titleCardName(reported))).toBe('match');
  });
  it('reads exact collector55, with original span, as the existing #55 component', () => {
    const result = readPokemonCardNumbersFromTitle(reported);
    expect(result.ambiguous).toBe(false);
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]).toMatchObject({ raw: '55', canonical: '55', index: reported.indexOf('55') });
    expect(comparePokemonCardNumberComponents('#55', result.observations[0]?.raw)).toBe('match');
  });
  it('reads the complete Normal finish independently of contextual rarity C', () => {
    expect(pokemonFinishTitleValue(reported)).toBe('Normal');
  });
  it('reads C as Common only in the complete compact rarity slot', () => {
    expect(pokemonRarityTitleValue(reported)).toBe('Common');
  });
  it.each([
    ['Nidoran', 'Nidoran Male', 'match'], ['Nidoran', 'Nidoran Female', 'match'],
    ['Nidoran Male', 'Nidoran Female', 'conflict'], ['Nidoran♂', 'Nidoran♀', 'conflict'],
    ['Nidoran Male', 'Nidoran♂', 'match'], ['Nidoran Female', 'Nidoran♀', 'match'],
    ['Indeedee Male', 'Indeedee Female', 'conflict'], ['Indeedee', 'Indeedee Male', 'match'],
  ])('retains general typed name/gender relation %s versus %s as %s', (left, right, result) => {
    expect(comparePokemonMetadataField('cardName', left, right)).toBe(result);
    expect(comparePokemonMetadataField('cardName', right, left)).toBe(result);
  });
  it('keeps an opposing original female observation despite a generic agreeing name', () => {
    const candidate = { title: reported, cardName: 'Nidoran', details: { character: 'Nidoran Female' } };
    const before = JSON.stringify(candidate);
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Nidoran' }, candidate).some(c => c.field === 'cardName')).toBe(true);
    expect(JSON.stringify(candidate)).toBe(before);
  });
});

// Imported only after the persistent public-reader RED was recorded.
import { readPokemonCompactTitle } from './testAiPokemonCompactTitle';
import { pokemonFinishTitleIsUnresolved, pokemonRarityTitleIsUnresolved } from './testAiPokemonTitleFields';
import { pokemonMechanicTitleValue, readPokemonSemanticObservations } from './testAiPokemonSemanticIdentity';
import { pokemonOriginalNumberGradeConflicts } from './testAiPokemonOriginalEvidence';

const compact = (subject = 'Abra', release = 'Jungle', number = '43', finish = 'Normal', rarity = 'C', condition = 'LP', edition = '1st Edition') =>
  `${subject} ${edition} ${finish} ${rarity} ${release} ${number} ${condition}`;

const independentNames = ['Abra', 'Mr. Mime', 'Farfetch’d', 'Ho-Oh', 'Porygon2', 'Porygon-Z', 'Type: Null',
  'Aether Paradise Conservation Area', 'Magikarp & Wailord GX', 'Reshiram and Zekrom GX', 'Indeedee Male', 'Meowstic Female'];
const independentReleases = ['Base Set', 'Base Set 2', 'Jungle', 'Team Rocket', 'Neo Genesis', 'Call of Legends',
  'Shining Fates Shiny Vault', 'Brilliant Stars Trainer Gallery', 'Legendary Collection', 'Team Magma vs Team Aqua',
  'Sun & Moon', "McDonald's Collection 2021", '151'];

describe('complete compact grammar and exact field witnesses', () => {
  it('exposes original title and every exact field span, without rewriting facts', () => {
    const parsed = readPokemonCompactTitle(reported)!;
    expect(parsed.title).toBe(reported);
    expect(parsed.subject).toMatchObject({ field: 'cardName', value: 'Nidoran Male', raw: 'Nidoran Male', start: 0, end: 12 });
    expect(parsed.gender).toMatchObject({ field: 'gender', value: 'male', raw: 'Male', start: 8, end: 12 });
    expect(parsed.condition).toMatchObject({ field: 'condition', source: 'title', raw: 'LP', value: 'Lightly Played' });
    expect(parsed.edition.value).toBe('1st Edition');
    expect(parsed.rarity).toMatchObject({ raw: 'C', value: 'Common' });
    for (const evidence of parsed.evidence) expect(reported.slice(evidence.start, evidence.end)).toBe(evidence.raw);
    expect(parsed.evidence.map(o => o.field)).toEqual(['cardName', 'gender', 'edition', 'finish', 'rarity', 'setName', 'cardNumber', 'condition']);
  });
  it.each(independentNames)('keeps the complete independent subject %s rather than target guessing', name => {
    const title = compact(name);
    const parsed = readPokemonCompactTitle(title);
    expect(parsed?.subject.raw).toBe(name);
    expect(comparePokemonMetadataField('cardName', name, titleCardName(title))).toBe('match');
    expect(comparePokemonMetadataField('cardName', 'Blastoise', titleCardName(title))).toBe('conflict');
    expect(readPokemonCardNumbersFromTitle(title).observations).toHaveLength(1);
    expect(pokemonFinishTitleValue(title)).toBe('Normal');
    expect(pokemonRarityTitleValue(title)).toBe('Common');
  });
  it.each(independentReleases)('requires the complete low-level known release %s', release => {
    const title = compact('Porygon2', release);
    expect(readPokemonCompactTitle(title)?.release.raw).toBe(release);
    expect(titleCardName(title)).toBe('porygon2');
    const numbers = readPokemonCardNumbersFromTitle(title);
    expect(numbers.ambiguous).toBe(false);
    expect(numbers.observations.map(o => o.raw)).toEqual(['43']);
  });
  it.each(['Normal', 'Regular'])('shares the whole-value ordinary Finish policy for %s', finish => {
    const title = compact('Mr. Mime', 'Base Set 2', '55', finish);
    expect(pokemonFinishTitleValue(title)).toBe(finish);
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
    expect(comparePokemonMetadataField('finish', 'Normal', pokemonFinishTitleValue(title))).toBe('match');
    expect(comparePokemonMetadataField('finish', 'Regular', pokemonFinishTitleValue(title))).toBe('match');
    expect(pokemonRarityTitleValue(title)).toBe('Common');
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(false);
  });
  it.each(['C', 'Common', 'common', 'c'])('reads %s only as the contextual compact rarity slot', rarity => {
    expect(pokemonRarityTitleValue(compact('Abra', 'Jungle', '43', 'Regular', rarity))).toBe('Common');
  });
  it.each(['1st Edition', 'First Edition', 'Unlimited'])('retains independently recognized edition %s', edition => {
    expect(readPokemonCompactTitle(compact('Abra', 'Jungle', '43', 'Normal', 'C', 'LP', edition))?.edition.value)
      .toBe(edition === 'Unlimited' ? 'Unlimited' : '1st Edition');
  });
  it.each([
    ['LP', 'Lightly Played'], ['MP', 'Moderately Played'], ['HP', 'Heavily Played'], ['NM', 'Near Mint'],
    ['Mint', 'Mint'], ['Near Mint', 'Near Mint'], ['Lightly Played', 'Lightly Played'],
    ['Moderately Played', 'Moderately Played'], ['Heavily Played', 'Heavily Played'],
  ])('keeps condition %s as independent title evidence %s', (raw, value) => {
    const title = compact('Abra', 'Jungle', '43', 'Regular', 'Common', raw);
    expect(readPokemonCompactTitle(title)?.condition).toMatchObject({ raw, value, source: 'title' });
    const candidate = { title, condition: 'Pre-Owned' };
    expect(readPokemonSemanticObservations(candidate).observations.filter(o => o.field === 'condition'))
      .toEqual([{ field: 'condition', value: 'Pre-Owned', path: 'condition' }]);
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Abra', condition: 'Mint' }, candidate)).toEqual([]);
    expect(candidate.condition).toBe('Pre-Owned');
  });
  it('does not invent language, year, grading or a Regular base mechanic', () => {
    const title = compact('Abra', 'Jungle', '43', 'Regular');
    const result = readPokemonCompactTitle(title)!;
    expect(result.evidence.some(o => ['language', 'year', 'grade', 'isGraded', 'cardType', 'mechanic'].includes(o.field))).toBe(false);
    expect(pokemonMechanicTitleValue(title)).toBeNull();
    expect(readPokemonSemanticObservations({ title }).observations).toEqual([]);
  });
  it.each(['55', '055', '#55', '55/102', '#55/102', '055 / 102'])('retains exact collector witness %s without duplicates', raw => {
    const title = compact('Mr. Mime', 'Base Set', raw);
    const result = readPokemonCardNumbersFromTitle(title);
    expect(result.ambiguous).toBe(false);
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]).toMatchObject({ raw, index: title.indexOf(raw) });
    expect(title.slice(result.observations[0].index, result.observations[0].index + raw.length)).toBe(raw);
    expect(comparePokemonCardNumberComponents('#55', raw)).toBe('match');
  });
  it('retains original offsets through leading whitespace and a surrogate-pair subject', () => {
    const title = `  𐐀bra Female\tFirst Edition\tRegular c Jungle 043 NM  `;
    const parsed = readPokemonCompactTitle(title)!;
    expect(parsed).not.toBeNull();
    for (const evidence of parsed.evidence) expect(title.slice(evidence.start, evidence.end)).toBe(evidence.raw);
    expect(readPokemonCardNumbersFromTitle(title).observations[0].index).toBe(parsed.cardNumber.start);
  });
});

describe('compact grammar does not promote shorthand or arbitrary numbers from unsafe formats', () => {
  const invalid = [
    'Abra Normal C Jungle 43 LP', 'Abra 1st Edition C Jungle 43 LP', 'Abra 1st Edition Normal Jungle 43 LP',
    'Abra 1st Edition Normal C 43 LP', 'Abra 1st Edition Normal C Jungle LP', 'Abra 1st Edition Normal C Jungle 43',
    '1st Edition Normal C Jungle 43 LP', 'Abra 1st Edition Normal C Future Jungle 43 LP',
    'Abra 1st Edition Normal C Shining Fates Shiny 43 LP', 'Abra 1st Edition Normal C Base Set 2 Extra 43 LP',
    'Abra 1st Edition Normal C Jungle PSA 43 LP', 'Abra 1st Edition Normal C Jungle cert 43 LP',
    'Abra 1st Edition Normal C Jungle date 43 LP', 'Abra 1st Edition Normal C Jungle price 43 LP',
    'Abra 1st Edition Normal C Jungle qty 43 LP', 'Abra 1st Edition Normal C Jungle serial 43 LP',
    'Abra 1st Edition Normal C Jungle $43 LP', 'Abra 1st Edition Normal C Jungle -43 LP',
    'Abra 1st Edition Normal C Jungle 43.5 LP', 'Abra 1st Edition Normal C Jungle 1999 LP',
    'Abra 1st Edition Normal C Jungle 2026 LP', 'Abra 1st Edition Normal C Jungle 12345 LP',
    'Abra 1st Edition Normal C Jungle 43 44 LP', 'Abra 1st Edition Normal C Jungle 43/64/7 LP',
    'Abra 1st Edition Normal C Jungle 11/09 LP', 'Abra 1st Edition Normal C Jungle 43/ LP',
    'Abra 1st Edition Normal C Jungle 43-44 LP', 'Abra 1st Edition Normal C Jungle 43LP',
    'Abra 1st Edition Normal C Jungle 43 LP?', 'Abra 1st Edition Normal C Jungle 43 LP great deal',
    'Abra 1st Edition Normal C Jungle 43 LP + Blastoise', 'Abra 1st Edition Normal C Jungle 43 LP or MP',
    'Abra 1st Edition Normal C Jungle 43 LP/MP', 'Abra 1st Edition Normal C Jungle 43 Pre-Owned',
    'Abra 1st Edition Normal/Regular C Jungle 43 LP', 'Abra 1st Edition Normal Holo C Jungle 43 LP',
    'Abra 1st Edition Regular Full Art C Jungle 43 LP', 'Abra 1st Edition (Normal) C Jungle 43 LP',
    'Abra 1st Edition Normal? C Jungle 43 LP', 'Abra 1st Edition Normal C/Common Jungle 43 LP',
    'Abra 1st Edition Normal CC Jungle 43 LP', 'Abra 1st Edition Normal U Jungle 43 LP',
    'Abra 1st Edition Normal C Jungle Fossil 43 LP', 'Abra 2nd Edition Normal C Jungle 43 LP',
    'not Abra 1st Edition Normal C Jungle 43 LP', 'Maybe Abra 1st Edition Normal C Jungle 43 LP',
    'Abra proxy 1st Edition Normal C Jungle 43 LP', 'Abra reference 1st Edition Normal C Jungle 43 LP',
    'Abra + Blastoise 1st Edition Normal C Jungle 43 LP', 'Abra / Blastoise 1st Edition Normal C Jungle 43 LP',
    'Abra & Blastoise 1st Edition Normal C Jungle 43 LP', 'Abra and Blastoise 1st Edition Normal C Jungle 43 LP',
    'Abra lot 1st Edition Normal C Jungle 43 LP', 'Abra 2 cards 1st Edition Normal C Jungle 43 LP',
    'Buy Abra 1st Edition Normal C Jungle 43 LP', 'This Abra 1st Edition Normal C Jungle 43 LP',
    'Abra with Blastoise 1st Edition Normal C Jungle 43 LP', 'Abra Male Female 1st Edition Normal C Jungle 43 LP',
    'Abra ♂♀ 1st Edition Normal C Jungle 43 LP', 'Abra\n1st Edition Normal C Jungle 43 LP',
    'Abra 1st Edition Normal C Jungle 43 LP\u200b', 'Abra 1st Edition Normal C Jungle 43 LP\u0000',
  ];
  it.each(invalid)('does not create compact-only evidence from %s', title => {
    expect(readPokemonCompactTitle(title)).toBeNull();
    expect(pokemonRarityTitleValue(title)).not.toBe('Common');
    // Existing explicit-number/fraction readers retain their own safeguards.
    expect(readPokemonCardNumbersFromTitle(title).observations.some(o => o.raw === '43')).toBe(false);
  });
  it.each(['C', 'Common C', 'Abra C', 'Abra #43 C', 'C Abra 43', 'Abra Normal C', 'Abra 43', '43 LP',
    'grade 43', 'PSA 43', 'cert 43', '1999', '$43', 'Quantity 43', 'Serial 43', 'Normal C Base Set 55 LP'])
  ('does not infer shorthand/bare collector from arbitrary %s', title => {
    expect(readPokemonCompactTitle(title)).toBeNull();
    expect(pokemonRarityTitleValue(title)).not.toBe('Common');
    expect(readPokemonCardNumbersFromTitle(title).observations.some(o => o.raw === '43' || o.raw === '55')).toBe(false);
  });
  it.each([null, undefined, {}, [], 55, true, '', 'x'.repeat(4097)])('is bounded and rejects non-title %j', value => {
    expect(readPokemonCompactTitle(value)).toBeNull();
  });
  it('does not strip unknown subject words into a target-name agreement', () => {
    const title = compact('Abra Amazing Treasure');
    expect(titleCardName(title)).toBe('abra amazing treasure');
    expect(comparePokemonMetadataField('cardName', 'Abra', titleCardName(title))).toBe('conflict');
  });
  it('keeps malformed multiple-number and known-denominator witnesses restrictive', () => {
    expect(readPokemonCardNumbersFromTitle('Abra #43 43/64 card number 43/65').ambiguous).toBe(true);
    expect(readPokemonCardNumbersFromTitle('Abra #43 card number 43/64/7').ambiguous).toBe(true);
    const candidateTitle = compact('Abra', 'Jungle', '43/64');
    expect(pokemonOriginalNumberGradeConflicts({ cardNumber: '43/65' }, {}, '', candidateTitle).conflicts).toHaveLength(1);
    expect(pokemonOriginalNumberGradeConflicts({ cardNumber: '43/64' }, { cardNumber: '43/65' }, '', candidateTitle).conflicts.length).toBeGreaterThan(0);
    expect(comparePokemonCardNumberComponents('TG43', 'GG43/64')).toBe('different');
    expect(comparePokemonCardNumberComponents('TG43', '43')).toBe('partial');
  });
});

describe('explicit gender and original opposing dimensions stay independent and restrictive', () => {
  it.each(['Male', 'Female', '♂', '♀'])('does not invent gender in a generic target against %s', gender => {
    const title = compact(`Indeedee${gender.length === 1 ? '' : ' '}${gender}`, 'Paldean Fates');
    const full = titleCardName(title)!;
    expect(full).toBe(/^(?:Male|♂)$/.test(gender) ? 'indeedee male' : 'indeedee female');
    expect(comparePokemonMetadataField('cardName', 'Indeedee', full)).toBe('match');
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Indeedee' }, { title, cardName: 'Indeedee' })).toEqual([]);
  });
  it.each([
    ['Male', 'Female'], ['Male', '♀'], ['♂', 'Female'], ['♂', '♀'],
    ['Female', 'Male'], ['Female', '♂'], ['♀', 'Male'], ['♀', '♂'],
  ])('retains opposing %s/%s originals and title on BOTH sides', (first, opposing) => {
    const candidateTitle = compact(`Indeedee ${opposing}`, 'Paldean Fates');
    const target = { cardName: `Indeedee ${first}` };
    const candidate = { title: candidateTitle, cardName: 'Indeedee', rawMetadata: { character: `Indeedee ${first}` } };
    const before = JSON.stringify({ target, candidate });
    const found = pokemonSemanticMetadataConflicts(target, candidate);
    expect(found.some(c => c.field === 'cardName' && c.candidateValue.includes('title='))).toBe(true);
    expect(pokemonSemanticMetadataConflicts(candidate, target).some(c => c.field === 'cardName')).toBe(true);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });
  it.each(['value', 'values', 'propertyValue'])('never discards opposing original named %s gender siblings', field => {
    const carrier = { name: 'Character', value: 'Indeedee', [field]: field === 'values' ? ['Indeedee Male', 'Indeedee♀'] : 'Indeedee♀' };
    const candidate = { title: compact('Indeedee Male', 'Paldean Fates'), cardName: 'Indeedee', localizedAspects: [carrier] };
    const observations = readPokemonSemanticObservations(candidate).observations;
    expect(observations.some(o => o.path.includes(`localizedAspects[0].${field}`) && o.value === 'Indeedee♀')).toBe(true);
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Indeedee' }, candidate).some(c => c.field === 'cardName')).toBe(true);
  });
  it('retains explicit opposing originals even without any compact title', () => {
    const candidate = { cardName: 'Meowstic', details: { character: 'Meowstic♂', pokemonName: 'Meowstic♀' } };
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Meowstic' }, candidate).some(c => c.field === 'cardName')).toBe(true);
    expect(comparePokemonMetadataField('cardName', ['Meowstic', 'Meowstic♂', 'Meowstic♀'], 'Meowstic')).toBe('conflict');
  });
  it.each(['Holo', 'Reverse Holo', 'Full Art Holo', 'Holo Full Art'])('preserves opposing original %s despite compact Normal', finish => {
    const candidate = { title: reported, finish: 'Regular', rawMetadata: { finishVariant: finish } };
    const found = pokemonSemanticMetadataConflicts({ cardName: 'Nidoran', finish: 'Normal' }, candidate);
    expect(found.some(c => /finish/.test(c.field))).toBe(true);
    expect(found.some(c => c.candidateValue.includes(`rawMetadata.finishVariant=${finish}`))).toBe(true);
  });
  it.each(['Holo', 'Reverse Holo'])('retains compact ordinary title opposition to matching %s originals', finish => {
    const candidate = { title: reported, finish };
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Nidoran', finish }, candidate)
      .some(c => c.field === 'finish' && c.candidateValue.includes('title='))).toBe(true);
  });
  it('retains opposing original species despite valid compact title and generic matching metadata', () => {
    const candidate = { title: reported, cardName: 'Nidoran', localizedAspects: [{ name: 'Character', value: 'Blastoise' }] };
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Nidoran' }, candidate)
      .some(c => c.field === 'cardName' && c.candidateValue.includes('Blastoise'))).toBe(true);
  });
  it('does not confer name or gender equivalence in unsupported/other fields', () => {
    for (const field of ['productName', 'language', 'finish', 'condition']) {
      expect(comparePokemonMetadataField(field, 'Indeedee', 'Indeedee Male')).not.toBe('match');
    }
  });
});

describe('compact lexical and release-boundary closure', () => {
  it.each(['Shamale', 'Alfemale', 'Femaleon'])('does not read a letter suffix in %s as explicit gender', name => {
    const parsed = readPokemonCompactTitle(compact(name))!;
    expect(parsed.subject.raw).toBe(name);
    expect(parsed.gender).toBeNull();
    expect(titleCardName(compact(name))).toBe(name.toLowerCase());
  });
  it('retains literal tabs in paired/mechanic subject spans', () => {
    const title = compact('Magikarp\t&\tWailord\tGX');
    const parsed = readPokemonCompactTitle(title)!;
    expect(parsed.subject.raw).toBe('Magikarp\t&\tWailord\tGX');
    expect(titleCardName(title)).toBe('magikarp and wailord gx');
  });
  it('requires an independent collector after a release with a numeric tail', () => {
    const incomplete = compact('Abra', 'Base Set', '2');
    expect(readPokemonCompactTitle(incomplete)).toBeNull();
    expect(readPokemonCardNumbersFromTitle(incomplete).observations).toEqual([]);
    const complete = compact('Abra', 'Base Set 2', '43');
    expect(readPokemonCompactTitle(complete)?.release.raw).toBe('Base Set 2');
    expect(readPokemonCardNumbersFromTitle(complete).observations.map(o => o.raw)).toEqual(['43']);
    expect(readPokemonCompactTitle(compact('Abra', 'Base Set', '#2'))?.cardNumber.raw).toBe('#2');
  });
  it.each(['Magikarp & Wailord & Pikachu GX', 'Abra maybe Male', 'Abra versus Blastoise',
    'Abra Unknown', 'Abra Grade PSA9', 'Abra certificated', 'Abra2x', '2x Abra'])('does not fabricate a known target name from %s', name => {
    const title = compact(name);
    expect(comparePokemonMetadataField('cardName', 'Abra', titleCardName(title))).not.toBe('match');
  });
});

// Narrow independent-review closure: only pure native consumers are exercised.
import { afterAll, beforeAll, vi } from 'vitest';
vi.mock('../server/_core/llm', () => ({ invokeLLM: () => { throw new Error('COMPACT_ORIGINAL_FORBIDS_MODEL'); } }));
vi.mock('../server/db', () => { throw new Error('COMPACT_ORIGINAL_FORBIDS_DATABASE'); });
import { findMaterialMetadataConflicts } from './testAiMetadataConflict';
import { buildVisualTargetMetadata, pokemonVisualScore, buildDeclaredIdentityReviews } from '../server/testAiVisualSourceFilter';

beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('COMPACT_ORIGINAL_FORBIDS_NETWORK'); }));
afterAll(() => vi.unstubAllGlobals());

const closureTarget = { cardName: 'Abra', cardNumber: '43', setName: 'Jungle', finish: 'Normal', rarity: 'Common', editionEra: '1st Edition' };
const closureMetadata = (details: Record<string, unknown>) => buildVisualTargetMetadata({
  title: 'Pokemon collectible', category: 'pokemon', itemType: 'single_card', itemDetails: JSON.stringify(details),
});
type OriginalCarrier = { label: string; path: string; wrap: (original: string, compatible: string) => Record<string, unknown> };
const originalCarriers: OriginalCarrier[] = [
  { label: 'direct Character', path: 'Character', wrap: original => ({ Character: original }) },
  { label: 'direct cardName', path: 'cardName', wrap: original => ({ cardName: original }) },
  { label: 'raw character', path: 'rawMetadata.character', wrap: original => ({ rawMetadata: { character: original } }) },
  { label: 'JSON details cardName', path: 'details.cardName', wrap: original => ({ details: JSON.stringify({ cardName: original }) }) },
  ...(['localizedAspects', 'itemSpecifics'] as const).flatMap(wrapper =>
    (['value', 'values', 'propertyValue'] as const).map(channel => ({
      label: `${wrapper} Character ${channel} with compatible channels and siblings`,
      path: `${wrapper}[0].${channel}${channel === 'values' ? '[1]' : ''}`,
      wrap: (original: string, compatible: string) => ({ [wrapper]: [{
        name: 'Character', value: compatible, values: [compatible], propertyValue: compatible,
        cardName: 'Abra', rawMetadata: { character: compatible },
        [channel]: channel === 'values' ? [compatible, original] : original,
      }] }),
    }))),
  { label: 'named carrier direct sibling', path: 'localizedAspects[0].cardName', wrap: (original, compatible) => ({
    localizedAspects: [{ name: 'Character', value: compatible, cardName: original }],
  }) },
  { label: 'named carrier wrapper sibling', path: 'localizedAspects[0].rawMetadata.character', wrap: (original, compatible) => ({
    localizedAspects: [{ name: 'Character', value: compatible, rawMetadata: { character: original } }],
  }) },
];

function assertOriginalMaterialHold(target: Record<string, unknown>, candidate: Record<string, unknown>, field: string,
  original: string, path: string): void {
  const before = JSON.stringify({ target, candidate });
  const observations = readPokemonSemanticObservations(candidate);
  expect(observations.truncated).toBe(false);
  expect(observations.observations).toContainEqual({ field: 'cardName', value: original, path });
  const semantic = pokemonSemanticMetadataConflicts(target, candidate);
  expect(semantic.some(c => c.field === field && c.candidateValue === `${path}=${original}`)).toBe(true);
  const metadata = closureMetadata(target);
  const actual = findMaterialMetadataConflicts(metadata, candidate);
  expect(actual.some(c => c.field === field && c.candidateValue === `${path}=${original}`)).toBe(true);
  const reviews = buildDeclaredIdentityReviews([candidate], metadata);
  expect(reviews).toHaveLength(1);
  expect(reviews[0].verdict).toBe('mismatch');
  expect(reviews[0].rationale).toMatch(/retained for manual review/i);
  expect(reviews[0].rationale).toContain(path);
  expect(JSON.stringify({ target, candidate })).toBe(before);
}

describe('compact original material dimensions independent-review closure', () => {
  it.each(originalCarriers)('retains candidate Unlimited versus first-edition through $label', ({ wrap, path }) => {
    const compatible = compact();
    const original = compact('Abra', 'Jungle', '43', 'Normal', 'C', 'LP', 'Unlimited');
    const candidate = { title: compatible, cardName: 'Abra', ...wrap(original, compatible) };
    assertOriginalMaterialHold(closureTarget, candidate, 'edition', original, path);
    expect(pokemonSemanticMetadataConflicts(closureTarget, candidate).some(c => c.field === 'edition'
      && /independent original/.test(c.reason))).toBe(true);
    expect(pokemonVisualScore(candidate, closureMetadata(closureTarget)).awards.some(a => a.field === 'editionEra')).toBe(false);
  });

  it.each(originalCarriers)('retains candidate first-edition versus Unlimited through $label', ({ wrap, path }) => {
    const target = { ...closureTarget, editionEra: 'Unlimited' };
    const compatible = compact('Abra', 'Jungle', '43', 'Normal', 'C', 'LP', 'Unlimited');
    const original = compact();
    const candidate = { title: compatible, cardName: 'Abra', ...wrap(original, compatible) };
    assertOriginalMaterialHold(target, candidate, 'edition', original, path);
    expect(pokemonVisualScore(candidate, closureMetadata(target)).awards.some(a => a.field === 'editionEra')).toBe(false);
  });

  for (const finish of ['Holo', 'Reverse Holo']) {
    it.each(originalCarriers)(`retains compact original Normal against independently declared ${finish} through $label`, ({ wrap, path }) => {
      // No candidate title: the ordinary finish must come from the compact
      // original, not be rescued by the already-correct title finish reader.
      const original = compact();
      const target = { ...closureTarget, finish };
      const candidate = { cardName: 'Abra', cardNumber: '43', setName: 'Jungle', finish, rarity: 'Common', editionEra: '1st Edition',
        ...wrap(original, original) };
      assertOriginalMaterialHold(target, candidate, 'finish', original, path);
      expect(pokemonVisualScore(candidate, closureMetadata(target)).awards.some(a => a.field === 'finish')).toBe(false);
    });
  }

  it.each(['Holo', 'Reverse Holo'])('retains original %s against compact original Normal even with agreeing generic metadata', finish => {
    const original = compact();
    const candidate = { cardName: 'Abra', rawMetadata: { character: original }, finish: 'Normal', details: { finishVariant: finish } };
    const target = { ...closureTarget, finish };
    assertOriginalMaterialHold(target, candidate, 'finish', original, 'rawMetadata.character');
    expect(pokemonSemanticMetadataConflicts(closureTarget, candidate).some(c => c.field === 'finish'
      && c.candidateValue === `details.finishVariant=${finish}`)).toBe(true);
  });

  it.each(originalCarriers)('compatible compact originals are no-op through $label', ({ wrap }) => {
    const compatible = compact();
    const equivalent = compact('Abra', 'Jungle', '43', 'Regular', 'Common', 'NM', 'First Edition');
    const candidate = { title: compatible, cardName: 'Abra', condition: 'Pre-Owned', ...wrap(equivalent, compatible) };
    const before = JSON.stringify(candidate);
    expect(pokemonSemanticMetadataConflicts(closureTarget, candidate)).toEqual([]);
    const metadata = closureMetadata(closureTarget);
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(70);
    expect(candidate.condition).toBe('Pre-Owned');
    expect(JSON.stringify(candidate)).toBe(before);
  });

  it.each(['Holo', 'Reverse Holo'])('retains target compact original Normal against candidate %s', finish => {
    const original = compact();
    const target = { ...closureTarget, finish, rawMetadata: { character: original } };
    const candidate = { cardName: 'Abra', cardNumber: '43', setName: 'Jungle', finish, rarity: 'Common', editionEra: '1st Edition' };
    const before = JSON.stringify({ target, candidate });
    const found = pokemonSemanticMetadataConflicts(target, candidate);
    expect(found.some(c => c.field === 'finish' && c.targetValue === original
      && c.reason.includes('rawMetadata.character'))).toBe(true);
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'finish'
      && c.targetValue === original && c.reason.includes('rawMetadata.character'))).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toHaveLength(1);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });

  it('retains target compact Unlimited without misidentifying its subject', () => {
    const original = compact('Abra', 'Jungle', '43', 'Normal', 'C', 'LP', 'Unlimited');
    const target = { ...closureTarget, rawMetadata: { character: original } };
    const candidate = { title: compact(), cardName: 'Abra' };
    const found = pokemonSemanticMetadataConflicts(target, candidate);
    expect(found.some(c => c.field === 'edition' && c.targetValue === original
      && c.reason.includes('rawMetadata.character'))).toBe(true);
    expect(found.some(c => c.field === 'cardName')).toBe(false);
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === 'edition' && c.targetValue === original)).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toHaveLength(1);
  });

  it.each([
    { subject: 'Abra GX', target: { cardType: 'V' }, field: 'mechanic' },
    { subject: 'Abra Full Art', target: { finishVariant: 'Rainbow Holo' }, field: 'finishVariant' },
    { subject: 'Abra Shadowless', target: { printing: 'Shadowed' }, field: 'printing' },
  ])('retains previously material $field in the full $subject original', ({ subject, target, field }) => {
    const original = compact(subject);
    expect(readPokemonCompactTitle(original)?.subject.value).toBe(subject);
    assertOriginalMaterialHold({ ...closureTarget, ...target }, { cardName: 'Abra', rawMetadata: { character: original } },
      field, original, 'rawMetadata.character');
  });

  it.each(['Male', 'Female', '♂', '♀'])('preserves explicit compact original %s and compatible unspecified name', gender => {
    const subject = `Indeedee${gender.length === 1 ? '' : ' '}${gender}`;
    const original = compact(subject, 'Paldean Fates');
    const target = { ...closureTarget, cardName: 'Indeedee', setName: 'Paldean Fates' };
    const candidate = { title: original, cardName: 'Indeedee', rawMetadata: { character: original } };
    expect(titleCardName(original)).toBe(/^(?:Male|♂)$/.test(gender) ? 'indeedee male' : 'indeedee female');
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(70);
  });

  it('preserves an opposing explicit original gender independently of the generic subject', () => {
    const original = compact('Indeedee Female', 'Paldean Fates');
    const candidate = { title: compact('Indeedee Male', 'Paldean Fates'), cardName: 'Indeedee', rawMetadata: { character: original } };
    assertOriginalMaterialHold({ ...closureTarget, cardName: 'Indeedee Male', setName: 'Paldean Fates' }, candidate,
      'cardName', original, 'rawMetadata.character');
  });

  it('keeps exact generic Nidoran native70 and no material hold, with original LP separate from Pre-Owned', () => {
    const target = { cardName: 'Nidoran', cardNumber: '55', setName: 'Base Set', finish: 'Normal', rarity: 'Common', editionEra: '1st Edition', condition: 'Mint' };
    const candidate = { title: reported, condition: 'Pre-Owned' };
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(70);
    expect(readPokemonCompactTitle(candidate.title)?.condition.value).toBe('Lightly Played');
    expect(candidate.condition).toBe('Pre-Owned');
  });
});


describe('compact original exact number and release follow-up closure', () => {
  for (const [expected, opposing] of [['43', '44'], ['43/64', '43/65']] as const) {
    it.each(originalCarriers)(`retains original collector ${opposing} versus ${expected} through $label`, ({ wrap, path }) => {
      const compatible = compact('Abra', 'Jungle', expected);
      const original = compact('Abra', 'Jungle', opposing);
      const target = { ...closureTarget, cardNumber: expected };
      const candidate = { title: compatible, cardName: 'Abra', cardNumber: expected, ...wrap(original, compatible) };
      assertOriginalMaterialHold(target, candidate, 'cardNumber', original, path);
      expect(pokemonSemanticMetadataConflicts(target, candidate).some(c => c.field === 'cardNumber'
        && /independent original/.test(c.reason))).toBe(true);
      expect(pokemonVisualScore(candidate, closureMetadata(target)).awards.some(a => a.field === 'cardNumber')).toBe(false);
    });
  }
  it.each(originalCarriers)('retains known Base Set original versus Jungle through $label', ({ wrap, path }) => {
    const compatible = compact();
    const original = compact('Abra', 'Base Set');
    const candidate = { title: compatible, cardName: 'Abra', setName: 'Jungle', ...wrap(original, compatible) };
    assertOriginalMaterialHold(closureTarget, candidate, 'setName', original, path);
    expect(pokemonVisualScore(candidate, closureMetadata(closureTarget)).awards.some(a => a.field === 'setName')).toBe(false);
  });
  it.each([
    ['55', '55/102'], ['55/102', '55'], ['055', '#55/102'], ['43/64', '043 / 064'],
  ])('keeps compatible original collector %s versus %s with omitted/identical total', (expected, observed) => {
    const target = { ...closureTarget, cardNumber: expected };
    const candidate = { title: compact('Abra', 'Jungle', expected), cardName: 'Abra', cardNumber: expected,
      rawMetadata: { character: compact('Abra', 'Jungle', observed) } };
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(70);
  });
  it('retains a compact original number without a candidate title or direct number to rescue it', () => {
    const original = compact('Abra', 'Jungle', '44');
    assertOriginalMaterialHold(closureTarget, { cardName: 'Abra', rawMetadata: { character: original } },
      'cardNumber', original, 'rawMetadata.character');
  });
  it('retains compact original number opposition to a separately named original number', () => {
    const original = compact();
    const candidate = { cardName: 'Abra', rawMetadata: { character: original },
      localizedAspects: [{ name: 'Card Number', value: '44', values: ['43'], propertyValue: '43' }] };
    const target = { ...closureTarget, cardNumber: 'Unknown' };
    const before = JSON.stringify(candidate);
    const found = pokemonSemanticMetadataConflicts(target, candidate);
    expect(found.some(c => c.field === 'cardNumber' && c.targetValue === original
      && c.candidateValue === 'localizedAspects[0].value=44')).toBe(true);
    expect(findMaterialMetadataConflicts(closureMetadata(target), candidate).some(c => c.field === 'cardNumber'
      && c.targetValue === original && c.candidateValue === 'localizedAspects[0].value=44')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], closureMetadata(target))).toHaveLength(1);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each(['TG43/TG64', 'GG43/GG64', '43A/64'])('does not invent a missing compact namespace/suffix against separate original %s', opposing => {
    const original = compact('Abra', 'Jungle', '43/64');
    const target = { ...closureTarget, cardNumber: 'Unknown' };
    const candidate = { cardName: 'Abra', rawMetadata: { character: original }, cardNumber: opposing };
    expect(pokemonSemanticMetadataConflicts(target, candidate).some(c => c.field === 'cardNumber'
      && c.targetValue === original && c.candidateValue === `cardNumber=${opposing}`)).toBe(false);
    expect(findMaterialMetadataConflicts(closureMetadata(target), candidate).some(c => c.field === 'cardNumber')).toBe(false);
    expect(buildDeclaredIdentityReviews([candidate], closureMetadata(target))).toEqual([]);
  });
  it.each([
    ['cardNumber', '44', 'Jungle'], ['cardNumber', '43/65', 'Jungle'], ['setName', '43', 'Base Set'],
  ])('retains opposing target compact original $0', (field, number, release) => {
    const original = compact('Abra', release, number);
    const target = { ...closureTarget, cardNumber: number.includes('/') ? '43/64' : '43', rawMetadata: { character: original } };
    const candidate = { title: compact('Abra', 'Jungle', target.cardNumber), cardName: 'Abra' };
    const found = pokemonSemanticMetadataConflicts(target, candidate);
    expect(found.some(c => c.field === field && c.targetValue === original && c.reason.includes('rawMetadata.character'))).toBe(true);
    const metadata = closureMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate).some(c => c.field === field && c.targetValue === original)).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toHaveLength(1);
  });
  it.each(['Abra Jungle 44 LP', 'Abra 1st Edition Normal C Jungle 44', 'Abra 1st Edition Normal C Future Jungle 44 LP',
    'Abra 1st Edition Normal C Jungle PSA 44 LP', 'Abra 1st Edition Normal C Jungle $44 LP'])
  ('does not infer a new compact original number/release claim from incomplete or unsafe %s', original => {
    expect(readPokemonCompactTitle(original)).toBeNull();
    const found = pokemonSemanticMetadataConflicts(closureTarget, { cardName: 'Abra', rawMetadata: { character: original } });
    expect(found.some(c => ['cardNumber', 'setName'].includes(c.field)
      && c.candidateValue === `rawMetadata.character=${original}`)).toBe(false);
  });
});
