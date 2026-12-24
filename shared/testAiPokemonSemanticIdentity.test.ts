import { describe, expect, it } from 'vitest';
import { canonicalPokemonText, canonicalPokemonGradingCompany, comparePokemonMetadataField,
  pokemonSemanticMetadataConflicts, readPokemonSemanticObservations, pokemonStandaloneMechanic, pokemonTypedMetadataView, pokemonSetSeriesCoverage, pokemonMechanicTitleValue } from './testAiPokemonSemanticIdentity';
import { findMaterialMetadataConflicts, metadataConflictReviewReason } from './testAiMetadataConflict';

const metadata = (details: Record<string, unknown>, extra = '') =>
  `category=pokemon; itemType=single_card; title=Pokemon collectible; fullItemDetails=${JSON.stringify(details)}${extra}`;
const conflicts = (target: Record<string, unknown>, candidate: Record<string, unknown>) =>
  findMaterialMetadataConflicts(metadata(target), candidate);
const duo = { cardName: 'Magikarp & Wailord', cardNumber: '161', setName: 'Sun & Moon', finishVariant: 'GX' };
const exactDuo = { title: '2019 Magikarp & Wailord-GX #161/181 Team Up PSA 10', cardName: 'Magikarp', cardNumber: '161/181', setName: 'SM-Team Up' };

describe('Pokémon typed mechanic and series coverage views', () => {
  it.each(['NM/EX', 'EX condition', 'condition: EX', 'PSA EX 5'])('reads independent GX title evidence without confusing %s condition', condition => {
    expect(pokemonMechanicTitleValue(`Pokemon Magikarp & Wailord GX Team Up #161 ${condition}`)).toBe('GX');
    expect(pokemonMechanicTitleValue(`Pokemon Charizard #4 ${condition}`)).toBeNull();
  });
  it.each(['not GX', 'GX style', 'maybe GX', 'GX VMAX', 'Pokemon card'])('leaves ambiguous or non-affirmative title %s unresolved', title => {
    expect(pokemonMechanicTitleValue(title)).toBeNull();
  });
  it.each(['GX', 'V', 'VMAX', 'VSTAR', 'ex'])('keeps standalone %s mechanic evidence and physical alias provenance', mechanic => {
    const candidate = { fullItemDetails: { finish: 'Normal', finishVariant: mechanic, cardType: 'Unknown' } };
    const before = JSON.stringify(candidate);
    const observations = readPokemonSemanticObservations(candidate).observations;
    expect(observations).toContainEqual({ field: 'cardType', value: mechanic, path: 'fullItemDetails.finishVariant' });
    expect(observations.some(o => o.field === 'finish' && o.value === mechanic)).toBe(false);
    expect(pokemonTypedMetadataView(candidate, candidate.fullItemDetails)).toEqual({ finish: 'Normal', cardType: mechanic });
    expect(conflicts({ finish: 'Normal', cardType: mechanic }, candidate)).toEqual([]);
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it('keeps named value/values siblings independently typed without dropping genuine finish opposition', () => {
    const candidate = { localizedAspects: [{ name: 'Finish Variant', value: 'GX', values: ['Reverse Holo'] }] };
    const observations = readPokemonSemanticObservations(candidate).observations;
    expect(observations).toContainEqual({ field: 'cardType', value: 'GX', path: 'localizedAspects[0].value' });
    expect(observations).toContainEqual({ field: 'finish', value: 'Reverse Holo', path: 'localizedAspects[0].values[0]' });
    expect(conflicts({ cardType: 'GX', finish: 'Holo' }, candidate).some(c => c.field === 'finish')).toBe(true);
  });
  it.each(['GX Reverse Holo', 'Full Art GX', 'not GX', 'GX style', 'Unknown', { value: 'GX' }, ['GX', 'VMAX']])('does not relabel mixed, uncertain or unsupported %j as one standalone mechanic', value => {
    expect(pokemonStandaloneMechanic(value)).toBeNull();
  });
  it('does not resolve conflicting or bounded-out mechanic observations into a fabricated Card Type', () => {
    const candidate = { fullItemDetails: { finishVariant: 'GX' }, rawMetadata: { variant: 'VMAX' } };
    expect(pokemonTypedMetadataView(candidate, { finishVariant: 'GX' }).cardType).toBeUndefined();
    expect(conflicts({ cardType: 'GX' }, candidate).some(c => /cardType|mechanic/.test(c.field))).toBe(true);
    const bounded = { localizedAspects: Array.from({ length: 257 }, () => ({ name: 'Finish', value: 'GX' })) };
    expect(pokemonTypedMetadataView(bounded, {}).cardType).toBeUndefined();
  });
  it('leaves original Pokémon class authoritative rather than borrowing a mechanic into it', () => {
    const candidate = { cardType: 'Pokémon', finishVariant: 'GX' };
    expect(pokemonTypedMetadataView(candidate, candidate)).toEqual({ cardType: 'Pokémon' });
  });
  it('permits known series coverage only for scoring, without equating explicit expansions', () => {
    expect(pokemonSetSeriesCoverage('Sun & Moon', 'Pokemon Sun & Moon Team Up')).toBe(true);
    expect(pokemonSetSeriesCoverage('SM-Team Up', 'Sun & Moon')).toBe(true);
    expect(comparePokemonMetadataField('setName', 'Sun & Moon', 'Pokemon Sun & Moon Team Up')).toBe('independent');
    for (const [left, right] of [['Sun & Moon', 'Sword & Shield Brilliant Stars'], ['Sun & Moon Team Up', 'Sun & Moon Cosmic Eclipse'],
      ['Team Up', 'Brilliant Stars'], ['Sun & Moon', 'Unrecognized release'], ['Sun & Moon', 'not Sun & Moon Team Up']]) {
      expect(pokemonSetSeriesCoverage(left, right)).toBe(false);
    }
  });
});

describe('Pokémon semantic comparison views', () => {
  it('folds decomposed and composed diacritics without coercing unsupported objects', () => {
    expect(canonicalPokemonText('Pokémon TCG')).toBe('pokemon tcg');
    expect(canonicalPokemonText('Poke\u0301mon')).toBe('pokemon');
    expect(canonicalPokemonText({ value: 'Charizard' })).toBe('');
    expect(canonicalPokemonText(['Charizard'])).toBe('');
    expect(canonicalPokemonText(Infinity)).toBe('');
    expect(canonicalPokemonText('Pokémon TCG')).toBe(canonicalPokemonText('Pokemon TCG'));
    expect(comparePokemonMetadataField('productName', 'Pokémon TCG', 'Pokemon TCG')).toBe('unknown');
  });
  it.each(['productName', 'productType', 'setType', 'authenticationCompany'])('leaves unsupported %s comparisons with the existing owner', field => {
    expect(comparePokemonMetadataField(field, 'Pokemon', 'Wizards Pokemon TCG Base Set Booster Box')).toBe('unknown');
    expect(comparePokemonMetadataField(field, 'Pokemon', 'Pokemon')).toBe('unknown');
  });
  it.each(['PSA', 'Professional Sports Authenticator', 'Professional Sports Authenticator (PSA)'])('canonicalizes physical PSA spelling %s', company => {
    expect(canonicalPokemonGradingCompany(company)).toBe('psa');
    expect(comparePokemonMetadataField('gradingCompany', 'PSA', company)).toBe('match');
  });
  it.each(['PSA/DNA', 'PSA DNA', 'Professional Sports Authenticator DNA', 'BGS', 'CGC', 'SGC'])('does not merge %s with physical PSA', company => {
    expect(canonicalPokemonGradingCompany(company)).not.toBe('psa');
    expect(comparePokemonMetadataField('gradingCompany', 'PSA', company)).toBe('conflict');
  });
  it.each([
    ['Charizard', 'FULL ART/CHARIZARD V'], ['Charizard', 'Charizard-Holo'], ['Charizard', 'Charizard ex'],
    ['Magikarp & Wailord', 'Magikarp and Wailord-GX'],
  ])('separates subject name %s from compatible descriptive name %s', (left, right) => {
    expect(comparePokemonMetadataField('cardName', left, right)).toBe('match');
  });
  it.each(['V', 'GX', 'VMAX', 'VSTAR', 'ex'])('retains actual %s mechanic opposition in named values', suffix => {
    const different = suffix === 'V' ? 'VMAX' : 'V';
    expect(comparePokemonMetadataField('cardName', `Charizard ${suffix}`, `Charizard ${different}`)).toBe('conflict');
  });
  it.each([
    ['finish', 'GX', 'Full Art'], ['finish', 'Full Art', 'Holo'], ['setName', 'Sun & Moon', 'SM-Team Up'],
    ['setName', 'Sword & Shield', 'Brilliant Stars'], ['setName', 'Shadowless', '1999 POKEMON GAME'],
  ])('marks %s %s versus %s independent, never a scoring match', (field, left, right) => {
    expect(comparePokemonMetadataField(field, left, right)).toBe('independent');
  });
  it.each([
    ['finish', 'Holo', 'Reverse Holo'], ['finish', 'Holo', 'Non-Holo'], ['finish', 'GX', 'V'],
    ['setName', 'Team Up', 'Brilliant Stars'], ['series', 'Sun & Moon', 'Sword & Shield'],
    ['edition', '1st Edition', 'Unlimited'], ['printing', 'Shadowless', 'Unlimited'],
    ['cardName', 'Charizard', 'Blastoise'], ['setName', 'Unrecognized release A', 'Unrecognized release B'],
  ])('retains same-dimension %s conflict %s versus %s', (field, left, right) => {
    expect(comparePokemonMetadataField(field, left, right)).toBe('conflict');
  });
  it('keeps broad Full Art treatment unresolved against alternate Full Art', () => {
    expect(comparePokemonMetadataField('finish', 'Full Art', 'Alternate Full Art')).toBe('unknown');
  });
  it('keeps Pokémon class distinct from a mechanic without granting mechanic agreement', () => {
    expect(comparePokemonMetadataField('cardType', 'V', 'Pokémon')).toBe('independent');
    expect(conflicts({ cardName: 'Charizard', mechanic: 'V' }, { cardName: 'FA/Charizard V', cardType: 'Pokémon' })).toEqual([]);
    expect(conflicts({ cardName: 'Charizard', mechanic: 'V' }, { cardName: 'FA/Charizard VMAX', cardType: 'Pokémon' }).some(c => c.field === 'mechanic')).toBe(true);
  });
  it('parses a full presentation title in Card Name without losing opposing subjects', () => {
    const title = '1999 Pokemon Base Set Shadowless Charizard Holo #4/102 PSA MINT 9 English';
    expect(comparePokemonMetadataField('cardName', 'Charizard', title)).toBe('match');
    expect(conflicts({ cardName: 'Charizard' }, { cardName: title })).toEqual([]);
    expect(conflicts({ cardName: 'Charizard' }, { cardName: title.replace('Charizard', 'Blastoise') }).some(c => c.field === 'cardName')).toBe(true);
    expect(conflicts({ cardName: 'Charizard', printing: 'Unlimited' }, { cardName: title }).some(c => c.field === 'printing')).toBe(true);
  });
  it.each(['NM/EX', 'EX condition', 'condition: EX', 'PSA EX 5'])('does not read %s as a card mechanic', condition => {
    expect(conflicts({ cardName: 'Charizard', mechanic: 'V' }, { title: `2022 Pokemon Charizard V #154/172 ${condition}`, cardName: 'Charizard V' })).toEqual([]);
    expect(conflicts({ mechanic: 'V' }, { title: '2022 Pokemon Charizard ex #154/172' }).some(c => c.field === 'mechanic')).toBe(true);
  });
  it.each(['New', 'Brand New', 'New/Factory Sealed', 'Graded', 'Pre-Owned', 'Used', 'New (Other)'])('keeps %s marketplace state independent of Mint quality', state => {
    expect(comparePokemonMetadataField('condition', 'Mint', state)).toBe('independent');
    expect(conflicts({ condition: 'Mint' }, { condition: state })).toEqual([]);
    expect(conflicts({ condition: 'Mint' }, { condition: state, localizedAspects: [{ name: 'Condition', values: ['Damaged'] }] }).some(c => c.field === 'condition')).toBe(true);
    expect(comparePokemonMetadataField('condition', 'Factory Sealed', 'Opened')).toBe('conflict');
  });
  it('Holy Grail remains unknown without independently established exact candidate product facts', () => {
    expect(comparePokemonMetadataField('cardName', 'Charizard', 'Holy Grail')).toBe('unknown');
    expect(comparePokemonMetadataField('cardName', 'Blastoise', 'Holy Grail')).toBe('unknown');
    const candidate = { title: '1999 Pokemon Game Shadowless Holo Charizard #4 PSA 9 Holy Grail', character: 'Charizard', setName: 'Base Set' };
    expect(comparePokemonMetadataField('cardName', 'Charizard', 'Holy Grail', { candidate })).toBe('independent');
    for (const variant of [
      { ...candidate, title: 'Holy Grail' }, { ...candidate, title: '1999 Shadowless Blastoise #4' },
      { ...candidate, cardNumber: '5' }, { ...candidate, setName: 'Team Up' },
      { ...candidate, title: 'Shadowless Charizard PSA 9', cardNumber: undefined },
      { ...candidate, character: 'Blastoise' },
    ]) expect(comparePokemonMetadataField('cardName', 'Charizard', 'Holy Grail', { candidate: variant })).toBe('unknown');
  });
  it('admits truncated TAG TEAM subject only with candidate-owned exact product anchors', () => {
    expect(comparePokemonMetadataField('cardName', duo.cardName, 'Magikarp')).toBe('conflict');
    expect(comparePokemonMetadataField('cardName', duo.cardName, 'Magikarp', { target: duo, candidate: exactDuo })).toBe('match');
    expect(comparePokemonMetadataField('cardName', duo.cardName, 'Magikarp', { target: { ...duo, title: exactDuo.title }, candidate: { cardName: 'Magikarp' } })).toBe('conflict');
  });
  it.each([
    { title: 'Magikarp #161/181 Team Up', cardNumber: '161/181', setName: 'Team Up' },
    { ...exactDuo, cardNumber: '161/182' }, { ...exactDuo, cardNumber: 'TG161/181' },
    { ...exactDuo, fullItemDetails: { cardNumber: '162/181' } }, { ...exactDuo, setName: 'Special Bond' },
    { ...exactDuo, title: 'NOT Magikarp & Wailord-GX #161/181 Team Up' },
  ])('does not repair truncated subject using contrary or incomplete candidate anchors', candidate => {
    expect(comparePokemonMetadataField('cardName', duo.cardName, 'Magikarp', { candidate })).toBe('conflict');
  });
  it('compares full-title fallback as title, not as a competing full species name', () => {
    const title = '2022 Pokemon Brilliant Stars #154 FULL ART/CHARIZARD V PSA 10';
    expect(comparePokemonMetadataField('cardName', 'Charizard', title, { candidateTitle: title })).toBe('match');
    expect(comparePokemonMetadataField('cardName', 'Blastoise', title, { candidateTitle: title })).toBe('conflict');
  });
  it('does not infer a subject from unresolved full-offer fallback', () => {
    const title = 'Pokemon choose your mystery card collection lot';
    expect(comparePokemonMetadataField('cardName', 'Charizard', title, { candidateTitle: title })).toBe('unknown');
  });
  it.each(['cardNumber', 'grade', 'numericGrade', 'gradeQualifier', 'gradeDesignation'])('does not replace existing %s grammar', field => {
    expect(comparePokemonMetadataField(field, '9', '9')).toBe('unknown');
  });
  it('handles equivalent arrays without losing opposing members', () => {
    expect(comparePokemonMetadataField('language', ['English', 'english'], 'English')).toBe('match');
    expect(comparePokemonMetadataField('cardName', 'Charizard', ['Charizard', 'CHARIZARD'])).toBe('match');
    expect(comparePokemonMetadataField('language', ['English', 'Japanese'], 'English')).toBe('conflict');
    expect(comparePokemonMetadataField('cardName', ['Charizard', 'Blastoise'], 'Charizard')).toBe('conflict');
    expect(comparePokemonMetadataField('cardName', [], 'Charizard')).toBe('unknown');
  });
  it('retains independent direct aliases and wrappers beside a named aspect carrier', () => {
    const candidate = { title: 'Charizard V #154', localizedAspects: [{ name: 'Character', value: 'Charizard V', cardName: 'Blastoise V', details: { cardName: 'Venusaur V' } }] };
    const before = JSON.stringify(candidate);
    const values = readPokemonSemanticObservations(candidate).observations;
    expect(values).toContainEqual({ field: 'cardName', value: 'Charizard V', path: 'localizedAspects[0].value' });
    expect(values).toContainEqual({ field: 'cardName', value: 'Blastoise V', path: 'localizedAspects[0].cardName' });
    expect(values).toContainEqual({ field: 'cardName', value: 'Venusaur V', path: 'localizedAspects[0].details.cardName' });
    expect(values.some(o => o.value === 'Character')).toBe(false);
    expect(conflicts({ cardName: 'Charizard V' }, candidate).length).toBeGreaterThan(0);
    expect(JSON.stringify(candidate)).toBe(before);
  });
});

describe('Pokémon shared material conflict boundary and original channels', () => {
  it('does not reintroduce string conflicts for complementary card subject, series and finish', () => {
    const target = { cardName: 'Charizard', setName: 'Pokemon Sword & Shield', editionEra: 'Sword & Shield', finish: 'Full Art', cardNumber: '154', language: 'English' };
    const candidate = { title: '2022 Pokemon Brilliant Stars Charizard V #154 PSA 10', itemSpecifics: [
      { name: 'Card Name', value: 'FULL ART/CHARIZARD V' }, { name: 'Set', value: 'Brilliant Stars' },
      { name: 'Finish', value: 'Holo' }, { name: 'Language', values: ['English', 'english'] },
    ] };
    expect(conflicts(target, candidate)).toEqual([]);
  });
  it('retains equivalent-array cases without changing existing Stage2 expectations', () => {
    for (const field of ['cardName', 'language']) {
      const value = field === 'cardName' ? 'Charizard' : 'English';
      expect(conflicts({ [field]: [value, value] }, { details: { [field]: value } })).toEqual([]);
      expect(conflicts({ [field]: value }, { localizedAspects: [{ name: field, values: [value, value] }] })).toEqual([]);
    }
  });
  it('sees every named sibling and records its original physical path', () => {
    const candidate = { itemSpecifics: [{ name: 'Card Name', value: 'Charizard', values: ['Charizard'], propertyValue: 'Blastoise' }] };
    const observations = readPokemonSemanticObservations(candidate).observations;
    expect(observations.some(o => o.path === 'itemSpecifics[0].propertyValue' && o.value === 'Blastoise')).toBe(true);
    expect(conflicts({ cardName: 'Charizard' }, candidate).some(c => c.candidateValue.includes('Blastoise'))).toBe(true);
  });
  it('never mistakes aspect carrier labels or a root listing name for a species', () => {
    const candidate = { name: 'Promotional listing name', normalizedStructuredMetadata: { localizedAspects: [
      { name: 'Character', value: 'Charizard' }, { name: 'Card Name', value: 'FULL ART/CHARIZARD V' },
      { name: 'Game', value: 'Pokemon TCG' },
    ] }, localizedAspects: [{ name: 'Character', value: 'Charizard' }] };
    const observed = readPokemonSemanticObservations(candidate).observations;
    expect(observed.filter(o => o.field === 'cardName').map(o => o.value)).toEqual(['Charizard', 'FULL ART/CHARIZARD V', 'Charizard']);
    expect(observed.some(o => /\.name$/.test(o.path))).toBe(false);
    expect(conflicts({ cardName: 'Charizard' }, candidate)).toEqual([]);
  });
  it('preserves opposing wrapper, custom and duplicate-label aliases on both sides', () => {
    const candidate = { cardName: 'Charizard', details: { cardName: 'Charizard', CARD_NAME: 'Blastoise' } };
    expect(conflicts({ cardName: 'Charizard' }, candidate).some(c => c.field === 'cardName')).toBe(true);
    expect(conflicts({ cardName: 'Charizard', pokemonName: 'Blastoise' }, { cardName: 'Charizard' }).some(c => c.field === 'cardName')).toBe(true);
    expect(conflicts({ language: 'English' }, { language: 'English', itemDetails: JSON.stringify({ language: 'Other', customLanguage: 'Japanese' }) }).some(c => c.field === 'language')).toBe(true);
  });
  it('retains mechanics across independently named original fields and title', () => {
    expect(conflicts({ cardName: 'Charizard', mechanic: 'V', finish: 'Full Art' }, {
      title: 'Charizard VMAX #154', cardName: 'Charizard', finish: 'Holo', details: { mechanic: 'V' },
    }).some(c => c.field === 'mechanic')).toBe(true);
    expect(conflicts({ cardName: 'Charizard', mechanic: 'V' }, {
      cardName: 'Charizard V', rawMetadata: { localizedAspects: [{ name: 'Finish', values: ['Full Art', 'GX'] }] },
    }).some(c => c.field === 'mechanic')).toBe(true);
  });
  it('retains independently contradictory foil and variety evidence despite cross-dimension independence', () => {
    expect(conflicts({ finish: 'Full Art', holoType: 'Holo' }, { finish: 'Full Art', rawMetadata: { finishVariant: 'Reverse Holo' } }).some(c => c.field === 'finish')).toBe(true);
    expect(conflicts({ setName: 'Shadowless', finishVariant: 'Holo' }, { setName: '1999 Pokemon Game', features: 'Unlimited' }).some(c => c.field === 'printing')).toBe(true);
  });
  it('retains original year alias contradictions without importing Sports Cards season policy', () => {
    expect(conflicts({ year: '2022' }, { year: '2022', rawMetadata: { localizedAspects: [{ name: 'Year Manufactured', values: ['2021'] }] } }).some(c => c.field === 'year')).toBe(true);
    expect(conflicts({ year: '2022' }, { manufactureYear: '2022' })).toEqual([]);
    expect(conflicts({ year: '2022' }, { title: '2021 Pokemon Charizard' }).some(c => c.field === 'year')).toBe(true);
  });
  it('retains title-bound and named-description opposing mechanics independently', () => {
    expect(pokemonSemanticMetadataConflicts({ mechanic: 'V' }, { mechanic: 'V', description: 'Mechanic: VSTAR' }).some(c => c.field === 'mechanic')).toBe(true);
    expect(pokemonSemanticMetadataConflicts({ mechanic: 'V' }, { mechanic: 'V', rawMetadata: { description: 'Mechanic: GX' } }).some(c => c.field === 'mechanic')).toBe(true);
    expect(pokemonSemanticMetadataConflicts({ cardName: 'Charizard' }, { cardName: 'Charizard', rawMetadata: { description: 'Card Name: Blastoise' } }).some(c => c.field === 'cardName')).toBe(true);
  });
  it('preserves target-title-only English against original German box language', () => {
    const target = { title: '1999 English Pokemon Base Set Booster Box' };
    expect(pokemonSemanticMetadataConflicts(target, { title: '1999 German Pokemon Base Set Booster Box', language: 'German' }).some(c => c.field === 'language')).toBe(true);
    expect(pokemonSemanticMetadataConflicts(target, { title: '1999 English Pokemon Base Set Booster Box', language: 'English' })).toEqual([]);
    expect(pokemonSemanticMetadataConflicts(target, { title: '1999 Pokemon Booster Box' })).toEqual([]);
  });
  it('restores truncated duo review eligibility but never clears an independent original name', () => {
    expect(conflicts(duo, exactDuo)).toEqual([]);
    expect(conflicts(duo, { ...exactDuo, fullItemDetails: { pokemonName: 'Blastoise' } }).some(c => c.field === 'cardName')).toBe(true);
  });
  it('Holy Grail does not hide a genuine Character opposition', () => {
    expect(conflicts({ cardName: 'Charizard', setName: 'Shadowless' }, {
      title: '1999 Shadowless Charizard #4 PSA 9', cardName: 'Holy Grail', character: 'Charizard', setName: 'Base Set', features: 'Shadowless',
    })).toEqual([]);
    expect(conflicts({ cardName: 'Charizard' }, { cardName: 'Holy Grail' }).some(c => c.reason.includes('manual identity review'))).toBe(true);
    expect(conflicts({ cardName: 'Charizard' }, { cardName: 'Holy Grail', character: 'Blastoise' }).some(c => c.field === 'cardName')).toBe(true);
  });
  it('canonicalizes expanded PSA aliases while independently blocking actual graders', () => {
    expect(conflicts({ gradingCompany: 'PSA' }, { grader: 'PSA', grading_company: 'Professional Sports Authenticator' })).toEqual([]);
    expect(conflicts({ gradingCompany: 'PSA' }, { grader: 'PSA', rawMetadata: { gradingCompany: 'CGC' } }).some(c => c.field === 'gradingCompany')).toBe(true);
    expect(conflicts({ gradingCompany: 'PSA' }, { gradingCompany: 'PSA/DNA' }).some(c => c.field === 'gradingCompany')).toBe(true);
  });
  it('keeps original Common rarity without a card-specific assumed Ultra Rare hold', () => {
    const target = { ...duo, rarity: 'Common' };
    const original = JSON.stringify(target);
    for (const candidate of [exactDuo, { ...exactDuo, rarity: 'Ultra Rare' }, { ...exactDuo, rarity: 'Common' }]) {
      const found = conflicts(target, candidate);
      expect(found).toEqual([]);
      expect(metadataConflictReviewReason(found)).toBe('');
    }
    expect(JSON.stringify(target)).toBe(original);
  });
  it.each(['Common', 'Uncommon', 'Rare', 'Holo Rare', 'Ultra Rare', 'Secret Rare', 'Special Illustration Rare'])('keeps different %s rarity descriptive rather than material', rarity => {
    const target = { cardName: 'Charizard', rarity: 'Illustration Rare' };
    const candidate = { cardName: 'Charizard', rarity };
    const before = JSON.stringify({ target, candidate });
    expect(comparePokemonMetadataField('rarity', 'Illustration Rare', rarity)).toBe('conflict');
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    expect(conflicts(target, candidate)).toEqual([]);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });
  it('retains opposing original rarity aliases and physical paths without material exclusions', () => {
    const target = { ...duo, rarity: 'Common', fullItemDetails: { rarity: 'Rare' } };
    const candidate = { ...exactDuo, rarity: 'Ultra Rare', itemSpecifics: [{ name: 'Rarity', value: 'Common', values: ['Secret Rare'], propertyValue: 'Hyper Rare' }] };
    const before = JSON.stringify({ target, candidate });
    const observed = readPokemonSemanticObservations(candidate).observations;
    expect(observed).toContainEqual({ field: 'rarity', value: 'Secret Rare', path: 'itemSpecifics[0].values[0]' });
    expect(observed).toContainEqual({ field: 'rarity', value: 'Hyper Rare', path: 'itemSpecifics[0].propertyValue' });
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    expect(conflicts(target, candidate)).toEqual([]);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });
  it('preserves independently declared foil and mechanic conflicts alongside rarity differences', () => {
    const target = { rarity: 'Common', finish: 'Holo', cardType: 'GX' };
    const candidate = { rarity: 'Ultra Rare', finish: 'Reverse Holo', cardType: 'VMAX' };
    const found = conflicts(target, candidate);
    expect(found.some(c => c.field === 'rarity')).toBe(false);
    expect(found.some(c => c.field === 'finish')).toBe(true);
    expect(found.some(c => /cardType|mechanic/.test(c.field))).toBe(true);
  });
  it('keeps prefix, denominator and original contradictory number checks under the number parser', () => {
    for (const number of ['161/182', '162/181']) {
      expect(conflicts({ cardNumber: '161/181' }, { cardNumber: number }).some(c => c.field === 'cardNumber')).toBe(true);
    }
    expect(conflicts({ cardNumber: 'TG161/181' }, { cardNumber: 'GG161/181' }).some(c => c.field === 'cardNumber')).toBe(true);
    expect(conflicts({ cardNumber: '161/181' }, { cardNumber: '161/181', details: { number: '162/181' } }).some(c => c.field === 'cardNumber')).toBe(true);
  });
  it('does not erase numerical grades or qualifiers', () => {
    expect(conflicts({ grade: '9 OC' }, { grade: '9 MC' }).some(c => c.field === 'grade')).toBe(true);
    expect(conflicts({ grade: '9' }, { grade: '8' }).some(c => c.field === 'grade')).toBe(true);
    expect(conflicts({ gradeQualifier: 'OC' }, { gradeQualifier: 'MC' }).some(c => c.field === 'gradeQualifier')).toBe(true);
  });
  it('keeps language, edition, signature, year and original provider data restrictive', () => {
    const candidate = { cardName: 'FULL ART/CHARIZARD V', language: 'Japanese', edition: 'Unlimited', autograph: 'Yes', year: '2021' };
    const original = JSON.stringify(candidate);
    const found = conflicts({ cardName: 'Charizard', language: 'English', edition: '1st Edition', autograph: 'No', year: '2022' }, candidate);
    for (const field of ['language', 'edition', 'autograph', 'year']) expect(found.some(c => c.field === field)).toBe(true);
    expect(JSON.stringify(candidate)).toBe(original);
  });
  it('does not apply Pokémon subject or grader spelling policies to other categories', () => {
    const target = 'category=coins; itemType=single_coin; fullItemDetails={"series":"Charizard","grade":"9"}';
    expect(findMaterialMetadataConflicts(target, { series: 'FULL ART/CHARIZARD V', grade: '8' }).some(c => c.field === 'series')).toBe(true);
  });
  it('retains a review hold if an original semantic channel exceeds the reader bound', () => {
    const candidate = { localizedAspects: Array.from({ length: 257 }, () => ({ name: 'Card Name', value: 'Charizard' })) };
    expect(conflicts({ cardName: 'Charizard' }, candidate).some(c => c.field === 'pokemonMetadataReview')).toBe(true);
  });
});
