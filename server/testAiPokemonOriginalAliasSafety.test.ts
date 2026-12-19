import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('POKEMON_ALIAS_FORBIDS_MODEL'); } }));
vi.mock('./db', () => { throw new Error('POKEMON_ALIAS_FORBIDS_DATABASE'); });
import { buildVisualTargetMetadata, pokemonVisualScore, buildDeclaredIdentityReviews } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { collectPokemonOriginalEvidence, pokemonOriginalNumberGradeConflicts } from '../shared/testAiPokemonOriginalEvidence';

const target = {
  title: '2022 Charizard', category: 'pokemon', itemType: 'single_card',
  grade: '10', certificationCompany: 'PSA',
  fullItemDetails: {
    cardName: 'Charizard', cardNumber: '154/172', setName: 'Brilliant Stars',
    mechanic: 'V', finishVariant: 'Full Art', language: 'English', year: '2022', isGraded: 'yes',
  },
};
const candidate = {
  title: '2022 Pokemon Brilliant Stars Charizard V #154/172 PSA 10 English',
  cardName: 'Charizard V', cardNumber: '154/172', setName: 'Brilliant Stars',
  mechanic: 'V', finish: 'Full Art', language: 'English', gradingCompany: 'PSA',
  grade: '10', year: '2022', isGraded: 'yes',
};
const components = [
  { field: 'cardNumber', label: 'Card Number', matching: '154/172', opposing: ['154/173', '154/174'], points: 15 },
  { field: 'grade', label: 'Grade', matching: '10', opposing: ['9', '8'], points: 5 },
] as const;
const points = (score: ReturnType<typeof pokemonVisualScore>, field: string) => score.awards
  .filter(award => award.field === field).reduce((sum, award) => sum + award.awardedPoints, 0);

beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('POKEMON_ALIAS_FORBIDS_NETWORK'); }));
afterAll(() => vi.unstubAllGlobals());

describe('Pokémon original number and grade named-channel safety (review finding 1)', () => {
  it('preserves the independently verified 90-point agreeing control', () => {
    const metadata = buildVisualTargetMetadata(target);
    expect(findMaterialMetadataConflicts(metadata, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(pokemonVisualScore(candidate, metadata).score).toBe(90);
  });

  for (const wrapper of ['localizedAspects', 'itemSpecifics'] as const) {
    for (const component of components) {
      for (const side of ['target', 'candidate'] as const) {
        for (const channel of ['value', 'values', 'propertyValue'] as const) {
          it(`${side} ${wrapper} ${component.field}: opposing ${channel} cannot hide behind matching siblings`, () => {
            const named = { name: component.label, value: component.matching,
              values: [component.matching], propertyValue: component.matching,
              [channel]: channel === 'values' ? [...component.opposing] : component.opposing[0] };
            const inputTarget = side === 'target'
              ? { ...target, fullItemDetails: { ...target.fullItemDetails, [wrapper]: [named] } } : target;
            const row = side === 'candidate' ? { ...candidate, [wrapper]: [named] } : { ...candidate };
            const original = JSON.stringify({ inputTarget, row });
            const metadata = buildVisualTargetMetadata(inputTarget);
            const conflicts = findMaterialMetadataConflicts(metadata, row).filter(conflict => conflict.field === component.field);
            expect(conflicts.length).toBeGreaterThan(0);
            for (const opposing of channel === 'values' ? component.opposing : [component.opposing[0]]) {
              expect(conflicts.some(conflict => conflict.targetValue.includes(opposing) || conflict.candidateValue.includes(opposing))).toBe(true);
            }
            expect(conflicts.some(conflict => conflict.reason.includes(`${wrapper}[0].${channel}`))).toBe(true);
            const score = pokemonVisualScore(row, metadata);
            expect(points(score, component.field)).toBe(0);
            expect(score.score).toBe(90 - component.points);
            expect(points(score, component.field === 'grade' ? 'cardNumber' : 'grade')).toBe(component.field === 'grade' ? 15 : 5);
            const reviews = buildDeclaredIdentityReviews([row], metadata);
            expect(reviews).toHaveLength(1);
            expect(reviews[0].rationale).toMatch(/retained for manual review/i);
            expect(reviews[0].rationale).toContain(`${wrapper}[0].${channel}`);
            expect(JSON.stringify({ inputTarget, row })).toBe(original);
          });
        }
      }
      it(`${wrapper} ${component.field}: keeps all three simultaneous original channels`, () => {
        const row = { ...candidate, [wrapper]: [{ name: component.label, value: component.matching,
          values: [component.opposing[0]], propertyValue: component.opposing[1] }] };
        const metadata = buildVisualTargetMetadata(target);
        const conflicts = findMaterialMetadataConflicts(metadata, row).filter(conflict => conflict.field === component.field);
        for (const opposing of component.opposing) expect(conflicts.some(conflict => conflict.candidateValue === opposing)).toBe(true);
        expect(points(pokemonVisualScore(row, metadata), component.field)).toBe(0);
        expect(buildDeclaredIdentityReviews([row], metadata)).toHaveLength(1);
      });
      it(`${wrapper} ${component.field}: equivalent duplicate channels do not create a hold or lose points`, () => {
        const row = { ...candidate, [wrapper]: [{ name: component.label, value: component.matching,
          values: [component.matching, component.matching], propertyValue: component.matching }] };
        const metadata = buildVisualTargetMetadata(target);
        expect(findMaterialMetadataConflicts(metadata, row)).toEqual([]);
        expect(buildDeclaredIdentityReviews([row], metadata)).toEqual([]);
        expect(points(pokemonVisualScore(row, metadata), component.field)).toBe(component.points);
      });
    }
  }
});

describe('Pokémon supplemental originals retain parser ownership and bounded physical reads', () => {
  it('retains every raw scalar and channel path without joining or changing values', () => {
    const input = { localizedAspects: [{ name: 'Card Number', value: '154/172',
      values: ['154/173', '154/174'], propertyValue: '154/175' }],
      itemSpecifics: [{ name: 'Grade', value: 10, values: ['9 OC', '9 ?'], propertyValue: '8 MC' }] };
    const original = JSON.stringify(input);
    const ledger = collectPokemonOriginalEvidence(input);
    expect(ledger.truncated).toBe(false);
    expect(ledger.observations.map(o => [o.physicalPath, o.rawScalar])).toEqual([
      ['localizedAspects[0].value', '154/172'], ['localizedAspects[0].values[0]', '154/173'],
      ['localizedAspects[0].values[1]', '154/174'], ['localizedAspects[0].propertyValue', '154/175'],
      ['itemSpecifics[0].value', 10], ['itemSpecifics[0].values[0]', '9 OC'],
      ['itemSpecifics[0].values[1]', '9 ?'], ['itemSpecifics[0].propertyValue', '8 MC'],
    ]);
    expect(JSON.stringify(input)).toBe(original);
  });

  it('retains wrapper and direct siblings of a named carrier, including JSON wrapper paths', () => {
    const row = { localizedAspects: [{ name: 'Grade', value: '10', finalGrade: '9',
      rawMetadata: JSON.stringify({ numericGrade: '8' }) }] };
    const result = pokemonOriginalNumberGradeConflicts({ grade: '10' }, row, '', '');
    expect(result.conflicts.some(c => c.reason.includes('candidate:localizedAspects[0].finalGrade'))).toBe(true);
    expect(result.conflicts.some(c => c.reason.includes('candidate:localizedAspects[0].rawMetadata.numericGrade'))).toBe(true);
  });

  it.each([
    ['TG004a/TG030b', 'TG4A/TG30B', false],
    ['TG004a/TG030b', 'GG4A/TG30B', true],
    ['TG004a/TG030b', 'TG4A/TG31B', true],
    ['TG004a/TG030b', '4', false],
    ['154/172', '154/173 garbage', false],
  ])('delegates exact number namespace/denominator comparison: %s / %s', (expected, observed, different) => {
    const result = pokemonOriginalNumberGradeConflicts({ cardNumber: expected },
      { itemSpecifics: [{ name: 'Card Number', propertyValue: observed }] }, '', '');
    expect(result.conflicts.length > 0).toBe(different);
  });

  it.each([
    ['9 OC', '9.00 (OC)', false], ['9 OC', '9 MC', true],
    ['9 OC', '9', false], ['9', '9 ?', false], ['9', '9+', true],
  ])('delegates numeric/qualifier/uncertainty comparison: %s / %s', (expected, observed, different) => {
    const result = pokemonOriginalNumberGradeConflicts({ grade: expected },
      { localizedAspects: [{ name: 'Grade', values: [observed] }] }, '', '');
    expect(result.conflicts.length > 0).toBe(different);
  });

  it('does not coerce label arrays, object values, boolean grades, arbitrary objects, or transported awards', () => {
    const row = { localizedAspects: [{ name: ['Grade'], value: '8' },
      { name: 'Grade', value: { grade: '8' }, values: [true, {}, 'Unknown'] }],
      arbitrary: { grade: '8' }, metadataScoreAwards: [{ grade: '8', cardNumber: '154/173' }] };
    expect(pokemonOriginalNumberGradeConflicts({ grade: '10', cardNumber: '154/172' }, row, '', '').conflicts).toEqual([]);
  });

  it('keeps partial number and grade qualifier evidence unknown rather than inventing a difference', () => {
    const metadata = buildVisualTargetMetadata({ ...target, grade: '9 OC',
      fullItemDetails: { ...target.fullItemDetails, cardNumber: 'TG4/TG30' } });
    const row = { ...candidate, title: 'Charizard V PSA 9 English', grade: '9', cardNumber: '4',
      localizedAspects: [{ name: 'Card Number', value: '4' }, { name: 'Grade', propertyValue: '9 ?' }] };
    expect(findMaterialMetadataConflicts(metadata, row).filter(c => ['cardNumber', 'grade'].includes(c.field))).toEqual([]);
    expect(points(pokemonVisualScore(row, metadata), 'cardNumber')).toBe(0);
    expect(points(pokemonVisualScore(row, metadata), 'grade')).toBe(0);
  });

  it('retains repeated physical object paths without collapsing the second reference', () => {
    const named = { name: 'Grade', value: '9' };
    const ledger = collectPokemonOriginalEvidence({ localizedAspects: [named], itemSpecifics: [named] });
    expect(ledger.observations.map(o => o.physicalPath)).toEqual(['localizedAspects[0].value', 'itemSpecifics[0].value']);
  });

  it('reports array-bound truncation as unknown instead of proof of agreement or absence', () => {
    const input = { localizedAspects: Array.from({ length: 257 }, (_, index) => ({ name: 'Grade', value: index === 256 ? '8' : '10' })) };
    const ledger = collectPokemonOriginalEvidence(input);
    expect(ledger.truncated).toBe(true);
    expect(ledger.observations).toHaveLength(256);
    const result = pokemonOriginalNumberGradeConflicts({ grade: '10' }, input, '', '');
    expect(result.truncated).toBe(true);
    expect(result.conflicts).toEqual([]);
  });
});
