import { describe, expect, it } from 'vitest';
import { canonicalPokemonText, comparePokemonMetadataField, pokemonSemanticMetadataConflicts,
  readPokemonSemanticObservations } from './testAiPokemonSemanticIdentity';
import { findMaterialMetadataConflicts } from './testAiMetadataConflict';

const finishAliases = ['finish', 'finishVariant', 'holoType', 'variant', 'parallel', 'parallelVariation'];
const ordinaryPairs = [['Normal', 'Regular'], ['Regular', 'Normal']] as const;
const metadata = (details: Record<string, unknown>, category = 'pokemon') =>
  `category=${category}; itemType=single_card; fullItemDetails=${JSON.stringify(details)}`;
const finishConflicts = (target: Record<string, unknown>, candidate: Record<string, unknown>) =>
  pokemonSemanticMetadataConflicts(target, candidate).filter(conflict => conflict.field === 'finish');

// Synthetic original facts; no member records, photos or private credentials.
describe('owner-confirmed Pokemon Normal/Regular finish equivalence', () => {
  it.each(ordinaryPairs)('matches whole Finish %s versus %s', (left, right) => {
    expect(comparePokemonMetadataField('finish', left, right)).toBe('match');
  });
  it('retains named eBay aspect paths without a false original finish conflict', () => {
    const target = { category: 'pokemon', fullItemDetails: { finish: 'Normal' } };
    const candidate = { localizedAspects: [{ name: 'Finish', value: 'Regular' }],
      normalizedStructuredMetadata: { localizedAspects: [{ name: 'Finish', value: 'Regular' }] } };
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    expect(findMaterialMetadataConflicts(metadata(target.fullItemDetails), candidate)).toEqual([]);
  });
  it.each(finishAliases)('agrees symmetrically for direct and labeled %s aliases', alias => {
    for (const [left, right] of ordinaryPairs) {
      for (const field of [alias, `custom${alias}`, alias.toUpperCase()]) {
        expect(comparePokemonMetadataField(field, left, right)).toBe('match');
        expect(comparePokemonMetadataField(field, `  ${left.toUpperCase()}\t`, `\n${right.toLowerCase()} `)).toBe('match');
      }
      const target = { fullItemDetails: { [alias]: left } };
      const candidate = { rawMetadata: { [alias]: right } };
      expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
      expect(findMaterialMetadataConflicts(metadata(target.fullItemDetails), candidate)).toEqual([]);
    }
  });
  it.each(finishAliases)('preserves every named sibling and physical %s path on both sides', alias => {
    for (const [left, right] of ordinaryPairs) {
      const target = { localizedAspects: [{ name: alias, value: left, values: [right, left], propertyValue: right }] };
      const candidate = { rawMetadata: { itemSpecifics: [{ propertyName: alias, value: right, values: [left], propertyValue: right }] } };
      const before = JSON.stringify({ target, candidate });
      expect(readPokemonSemanticObservations(target, 'target').observations).toEqual([
        { field: 'finish', value: left, path: 'localizedAspects[0].value' },
        { field: 'finish', value: right, path: 'localizedAspects[0].values[0]' },
        { field: 'finish', value: left, path: 'localizedAspects[0].values[1]' },
        { field: 'finish', value: right, path: 'localizedAspects[0].propertyValue' },
      ]);
      expect(readPokemonSemanticObservations(candidate).observations).toEqual([
        { field: 'finish', value: right, path: 'rawMetadata.itemSpecifics[0].value' },
        { field: 'finish', value: left, path: 'rawMetadata.itemSpecifics[0].values[0]' },
        { field: 'finish', value: right, path: 'rawMetadata.itemSpecifics[0].propertyValue' },
      ]);
      expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
      expect(pokemonSemanticMetadataConflicts(candidate, target)).toEqual([]);
      expect(JSON.stringify({ target, candidate })).toBe(before);
    }
  });
  it('allows duplicate agreeing finish aliases and arrays without selecting only the first value', () => {
    const target = { finish: ['Normal', 'Regular'], fullItemDetails: { finishVariant: 'NORMAL' } };
    const candidate = { finish: 'Regular', parallel: 'Normal', rawMetadata: { holoType: ['Regular', 'Normal'] } };
    expect(comparePokemonMetadataField('finish', target.finish, candidate.finish)).toBe('match');
    expect(comparePokemonMetadataField('finish', candidate.finish, target.finish)).toBe('match');
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    expect(pokemonSemanticMetadataConflicts(candidate, target)).toEqual([]);
  });
});

describe('ordinary finish retains genuine independent opposition', () => {
  it.each(['Holo', 'Reverse Holo'])('blocks scalar and original %s opposition in both directions', opposing => {
    for (const ordinary of ['Normal', 'Regular']) {
      for (const alias of finishAliases) {
        expect(comparePokemonMetadataField(alias, ordinary, opposing)).toBe('conflict');
        expect(comparePokemonMetadataField(alias, opposing, ordinary)).toBe('conflict');
        expect(finishConflicts({ [alias]: ordinary }, { [alias]: opposing }).length).toBeGreaterThan(0);
        expect(finishConflicts({ [alias]: opposing }, { [alias]: ordinary }).length).toBeGreaterThan(0);
      }
    }
  });
  it.each(['value', 'values', 'propertyValue'])('does not hide opposing named %s siblings behind agreeing originals', carrier => {
    for (const [left, right] of ordinaryPairs) for (const opposing of ['Holo', 'Reverse Holo']) {
      const contrary = { name: 'Finish Variant', value: right, values: [left], propertyValue: right,
        [carrier]: carrier === 'values' ? [right, opposing] : opposing };
      const target = { finish: left };
      const candidate = { finish: right, rawMetadata: { localizedAspects: [contrary] } };
      const found = finishConflicts(target, candidate);
      expect(found.some(conflict => conflict.candidateValue.includes(
        `rawMetadata.localizedAspects[0].${carrier}${carrier === 'values' ? '[1]' : ''}=${opposing}`))).toBe(true);
      expect(finishConflicts(candidate, target).length).toBeGreaterThan(0);
      expect(findMaterialMetadataConflicts(metadata(target), candidate).some(conflict => conflict.field === 'finish')).toBe(true);
    }
  });
  it.each(['Holo', 'Reverse Holo'])('checks every direct opposing %s alias despite agreeing ordinary values', opposing => {
    for (const [left, right] of ordinaryPairs) for (const alias of finishAliases) {
      const target = { finish: left };
      const candidate = { finish: right, rawMetadata: { [alias]: opposing } };
      expect(finishConflicts(target, candidate).some(conflict => conflict.candidateValue.includes(`rawMetadata.${alias}=${opposing}`))).toBe(true);
      expect(finishConflicts(candidate, target).length).toBeGreaterThan(0);
    }
  });
  it.each(['Holo', 'Reverse Holo', 'Full Art Holo', 'Holo Full Art'])('keeps actual title %s opposition when original Regular agrees', opposing => {
    for (const [left, right] of ordinaryPairs) {
      const target = { finish: left };
      const candidate = { finish: right, title: `Pokemon Abra #43 ${opposing}` };
      expect(comparePokemonMetadataField('finish', left, right)).toBe('match');
      expect(finishConflicts(target, candidate).some(conflict => conflict.candidateValue === `title=${candidate.title}`)).toBe(true);
      expect(finishConflicts(candidate, target).length).toBeGreaterThan(0);
      expect(findMaterialMetadataConflicts(metadata(target), candidate).some(conflict => conflict.field === 'finish')).toBe(true);
    }
  });
  it.each(['description', 'shortDescription'])('retains explicit %s opposition on target and candidate', channel => {
    for (const [left, right] of ordinaryPairs) for (const opposing of ['Holo', 'Reverse Holo']) {
      const target = { finish: left };
      const candidate = { finish: right, rawMetadata: { [channel]: `Other text; Finish: ${opposing}` } };
      expect(finishConflicts(target, candidate).some(conflict => conflict.candidateValue.includes(`rawMetadata.${channel}:`) && conflict.candidateValue.endsWith(`=${opposing}`))).toBe(true);
      expect(finishConflicts(candidate, target).length).toBeGreaterThan(0);
      // A named ordinary finish description is also a typed witness, not a replacement scalar.
      expect(finishConflicts({ [channel]: `Finish: ${left}` }, { title: opposing }).length).toBeGreaterThan(0);
    }
  });
  it('keeps Full Art-only scalar conflicts and preexisting independent artwork/foil dimensions', () => {
    for (const ordinary of ['Normal', 'Regular']) {
      expect(comparePokemonMetadataField('finish', ordinary, 'Full Art')).toBe('conflict');
      expect(comparePokemonMetadataField('finish', 'Full Art', ordinary)).toBe('conflict');
      expect(finishConflicts({ finish: ordinary }, { title: 'Pokemon Abra #43 Full Art' })).toEqual([]);
      expect(finishConflicts({ finish: ordinary }, { title: 'Pokemon Abra #43 Non Holo' })).toEqual([]);
    }
    expect(comparePokemonMetadataField('finish', 'Full Art', 'Holo')).toBe('independent');
    expect(comparePokemonMetadataField('finish', 'Full Art', 'Alternate Full Art')).toBe('unknown');
    expect(comparePokemonMetadataField('finish', 'Holo', 'Reverse Holo')).toBe('conflict');
    expect(comparePokemonMetadataField('finish', 'Holo', 'Non Holo')).toBe('conflict');
    for (const mechanic of ['GX', 'V', 'VMAX', 'VSTAR', 'ex']) {
      expect(comparePokemonMetadataField('finish', 'Normal', mechanic)).toBe('independent');
      expect(comparePokemonMetadataField('finish', mechanic, 'Regular')).toBe('independent');
      expect(pokemonSemanticMetadataConflicts({ finish: 'Normal', cardType: mechanic }, { finish: 'Regular', finishVariant: mechanic })).toEqual([]);
    }
  });
});

describe('ordinary finish equivalence is strictly local and whole-value', () => {
  it.each([undefined, null, '', 'Unknown', 'Other', 'N/A', NaN, {}, { value: 'Normal' }])('does not resolve absent or unsupported %j to an ordinary finish', value => {
    for (const ordinary of ['Normal', 'Regular']) {
      expect(comparePokemonMetadataField('finish', ordinary, value)).toBe('unknown');
      expect(comparePokemonMetadataField('finish', value, ordinary)).toBe('unknown');
    }
  });
  it.each(['Normal?', 'Normal.', '(Normal)', 'Regular!', 'Normal / Regular', 'Normal or Regular',
    'Normal Full Art', 'Regular card', 'normal-condition', true, 0])('does not normalize malformed or mixed %j into ordinary finish', value => {
    for (const ordinary of ['Normal', 'Regular']) {
      expect(comparePokemonMetadataField('finish', ordinary, value)).toBe('conflict');
      expect(comparePokemonMetadataField('finish', value, ordinary)).toBe('conflict');
    }
    // These values must not fabricate non-holo opposition when only a title supplies foil.
    expect(finishConflicts({ finish: value }, { title: 'Holo' })).toEqual([]);
  });
  it.each(['Normal Holo', 'Regular Reverse Holo', 'Normal / Holo'])('retains actual opposing foil in mixed %s', value => {
    expect(comparePokemonMetadataField('finish', 'Normal', value)).toBe('conflict');
    expect(comparePokemonMetadataField('finish', value, 'Regular')).toBe('conflict');
    expect(finishConflicts({ finish: 'Normal' }, { finish: 'Regular', parallel: value }).length).toBeGreaterThan(0);
  });
  it('does not accept missing, malformed or opposing array members as ordinary agreement', () => {
    for (const values of [[], ['Normal', 'Unknown'], ['Regular', null], [['Normal']], ['Normal', {}]]) {
      expect(comparePokemonMetadataField('finish', 'Regular', values)).toBe('unknown');
      expect(comparePokemonMetadataField('finish', values, 'Normal')).toBe('unknown');
    }
    for (const values of [['Normal', 'Holo'], ['Regular', 'Reverse Holo'], ['Normal', 'Normal?']]) {
      expect(comparePokemonMetadataField('finish', 'Regular', values)).toBe('conflict');
      expect(comparePokemonMetadataField('finish', values, 'Normal')).toBe('conflict');
    }
  });
  it.each(['condition', 'mechanic', 'cardType', 'edition', 'editionEra', 'printing', 'features', 'cardName', 'setName'])('does not equate Normal/Regular in %s', field => {
    for (const [left, right] of ordinaryPairs) {
      expect(comparePokemonMetadataField(field, left, right)).toBe('conflict');
      expect(pokemonSemanticMetadataConflicts({ [field]: left }, { [field]: right }).some(conflict => conflict.field === (field === 'editionEra' ? 'edition' : field))).toBe(true);
    }
  });
  it('does not interpret Normal/Regular condition, names, editions or incidental prose as foil', () => {
    for (const ordinary of ['Normal', 'Regular']) {
      const target = { condition: ordinary, cardName: ordinary, edition: ordinary, features: ordinary,
        title: `Normal ${ordinary} condition`, description: `The card is ${ordinary} and clean.` };
      expect(finishConflicts(target, { title: 'Holo' })).toEqual([]);
      expect(finishConflicts({ finish: ordinary }, { description: 'This Holo word is incidental prose.' })).toEqual([]);
    }
    expect(canonicalPokemonText('Normal')).toBe('normal');
    expect(canonicalPokemonText('Regular')).toBe('regular');
    expect(canonicalPokemonText('Normal')).not.toBe(canonicalPokemonText('Regular'));
  });
  it.each(['sports cards', 'coins'])('does not change the material-conflict owner for %s', category => {
    expect(findMaterialMetadataConflicts(metadata({ finish: 'Normal' }, category), { finish: 'Regular' }).some(conflict => conflict.field === 'finish')).toBe(true);
  });
});
