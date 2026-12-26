import { describe, expect, it, vi } from 'vitest';

vi.mock('./_core/llm', () => ({
  invokeLLM: () => { throw new Error('Synthetic Pokémon scoring tests forbid model calls'); },
}));
vi.mock('./db', () => new Proxy({}, {
  get: (_target, name) => { throw new Error(`Synthetic Pokémon scoring tests forbid database access: ${String(name)}`); },
}));

import {
  buildDeclaredIdentityReviews,
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  pokemonVisualScore,
  withMetadataFieldComparisons,
} from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import {
  comparePokemonMetadataField,
  pokemonSemanticMetadataConflicts,
  readPokemonSemanticObservations,
} from '../shared/testAiPokemonSemanticIdentity';

// All fixtures are synthetic. No specimen identifiers, certificates, photos,
// credentials, captured provider packets or private approval evidence are used.
const MEW_TITLE = 'Mew ex 232/091 CGC 10 GEM MINT | Pokemon Paldean Fates | English | "Bubble Mew"';
const PALDEAN_LABELS = ['Paldean Fates', 'SV: Paldean Fates', 'Scarlet & Violet: Paldean Fates'] as const;
const MEW_DETAILS = {
  cardName: 'Mew Ex', cardNumber: '232', setName: 'Paldean Fates',
  cardType: 'Regular', finish: 'Holo', rarity: 'Special Illustration Rare',
  language: 'English', grade: '10', gradingCompany: 'CGC', isGraded: 'yes',
  editionEra: 'EX Series', year: '2024', condition: 'mint',
};
const mewTarget = (patch: Record<string, unknown> = {}) => buildVisualTargetMetadata({
  title: 'Mew Ex', category: 'pokemon', itemType: 'single_card',
  grade: '10', certificationCompany: 'CGC', isGraded: 'yes', condition: 'mint',
  fullItemDetails: { ...MEW_DETAILS, ...patch },
});
const mewCandidate = (setName: unknown = 'SV: Paldean Fates') => ({
  title: MEW_TITLE, sourceId: 'ebay_active', price: 1195, currency: 'USD',
  condition: 'Graded',
  normalizedStructuredMetadata: {
    cardName: 'Mew', cardNumber: '232/091', cardType: 'Pokémon',
    language: 'English', finish: 'Holo', rarity: 'Special Illustration Rare',
    condition: 'Graded',
    localizedAspects: [
      { name: 'Character', value: 'Mew' },
      { name: 'Card Number', value: '232/091' },
      { name: 'Language', value: 'English' },
      { name: 'Set', value: setName },
    ],
  },
});
const setPoints = (candidate: Record<string, unknown>, target = mewTarget()) =>
  pokemonVisualScore(candidate, target).awards.filter(a => a.field === 'setName')
    .reduce((sum, award) => sum + award.awardedPoints, 0);
const setConflicts = (target: Record<string, unknown>, candidate: Record<string, unknown>) =>
  pokemonSemanticMetadataConflicts(target, candidate).filter(c => c.field === 'setName');
const nativeSetTarget = (setName: unknown, patch: Record<string, unknown> = {}) =>
  mewTarget({ setName, ...patch });

// The expansion canonicalizer is private. Exercise it through both public
// consumers: scalar comparison and whole-original dimension aggregation.
describe('recognized Pokémon release-family colon labels compare the complete expansion suffix', () => {
  it.each(PALDEAN_LABELS.flatMap(left => PALDEAN_LABELS.map(right => [left, right] as const)))(
    'matches scalar %s symmetrically with %s', (left, right) => {
      expect(comparePokemonMetadataField('setName', left, right)).toBe('match');
      expect(comparePokemonMetadataField('setName', right, left)).toBe('match');
    },
  );

  it.each([
    ['Paldean Fates', 'SWSH: Paldean Fates'],
    ['Silver Tempest', 'SWSH12: Silver Tempest'],
    ['Obsidian Flames', 'SV: Obsidian Flames'],
    ['Obsidian Flames', 'Scarlet & Violet: Obsidian Flames'],
    ['Silver Tempest', 'Sword & Shield: Silver Tempest'],
    ['Team Up', 'SM9: Team Up'],
    ['Team Up', 'Sun & Moon: Team Up'],
    ['Evolutions', 'XY12: Evolutions'],
  ])('compares full suffix %s with recognized label %s without inferring series', (plain, prefixed) => {
    expect(comparePokemonMetadataField('setName', plain, prefixed)).toBe('match');
    expect(comparePokemonMetadataField('setName', prefixed, plain)).toBe('match');
    expect(setConflicts({ setName: plain }, { setName: prefixed })).toEqual([]);
    expect(setConflicts({ setName: prefixed }, { setName: plain })).toEqual([]);
    expect(setPoints(mewCandidate(prefixed), nativeSetTarget(plain))).toBe(15);
  });

  it('canonicalizes original expansion dimensions as well as scalar equality', () => {
    const target = { setName: 'Paldean Fates', cardSet: 'Scarlet & Violet: Paldean Fates' };
    const candidate = { normalizedStructuredMetadata: { localizedAspects: [{
      name: 'Set', value: 'SV: Paldean Fates',
      values: ['Paldean Fates'], propertyValue: 'Scarlet & Violet: Paldean Fates',
    }] } };
    const before = JSON.stringify({ target, candidate });
    expect(pokemonSemanticMetadataConflicts(target, candidate)).toEqual([]);
    expect(pokemonSemanticMetadataConflicts(candidate, target)).toEqual([]);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });

  it('retains all named sibling values and their physical paths without rewriting spelling', () => {
    const candidate = { normalizedStructuredMetadata: { localizedAspects: [{
      name: 'Set', value: 'SV: Paldean Fates',
      values: ['Paldean Fates'], propertyValue: 'Scarlet & Violet: Paldean Fates',
    }] } };
    expect(readPokemonSemanticObservations(candidate).observations).toEqual(expect.arrayContaining([
      { field: 'setName', value: 'SV: Paldean Fates', path: 'normalizedStructuredMetadata.localizedAspects[0].value' },
      { field: 'setName', value: 'Paldean Fates', path: 'normalizedStructuredMetadata.localizedAspects[0].values[0]' },
      { field: 'setName', value: 'Scarlet & Violet: Paldean Fates', path: 'normalizedStructuredMetadata.localizedAspects[0].propertyValue' },
    ]));
  });

  it('matches equivalent arrays only when every original member is compatible', () => {
    expect(comparePokemonMetadataField('setName', [...PALDEAN_LABELS], 'Paldean Fates')).toBe('match');
    expect(comparePokemonMetadataField('setName', 'Paldean Fates', [...PALDEAN_LABELS])).toBe('match');
    expect(comparePokemonMetadataField('setName', ['Paldean Fates', 'Obsidian Flames'], 'Paldean Fates')).toBe('conflict');
  });
});

describe('synthetic screenshot-shaped Mew ex native scoring and metadata result', () => {
  it('awards only the existing15 Set Name points with the original nested eBay aspect', () => {
    const target = mewTarget(), candidate = mewCandidate();
    const before = JSON.stringify({ target, candidate });
    const scoring = pokemonVisualScore(candidate, target);
    const control = pokemonVisualScore(mewCandidate('Paldean Fates'), target);
    const awards = scoring.awards.filter(a => a.field === 'setName');
    expect.soft(setPoints(candidate, target)).toBe(15);
    expect.soft(awards).toHaveLength(1);
    expect.soft(awards[0]?.source).toBe('structured');
    expect.soft(awards[0]?.evidence?.[0]?.value).toBe('SV: Paldean Fates');
    expect.soft(scoring.score).toBe(control.score);
    expect.soft(scoring.awards.filter(a => a.field !== 'setName')).toEqual(control.awards.filter(a => a.field !== 'setName'));
    expect.soft(readPokemonSemanticObservations(candidate).observations).toContainEqual({
      field: 'setName', value: 'SV: Paldean Fates',
      path: 'normalizedStructuredMetadata.localizedAspects[3].value',
    });
    expect.soft(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect.soft(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(JSON.stringify({ target, candidate })).toBe(before);
  });

  it('shows Set Name MATCH and existing15-point ownership while preserving provider spelling and provenance', () => {
    const target = mewTarget(), candidate = mewCandidate(), before = JSON.stringify(candidate);
    const scoring = pokemonVisualScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: scoring.awards });
    const row = rows.find(r => r.fieldKey === 'setName');
    expect.soft(rows.filter(r => r.fieldKey === 'setName')).toHaveLength(1);
    expect.soft(row?.targetValue).toBe('Paldean Fates');
    expect.soft(row?.candidateValue).toBe('SV: Paldean Fates');
    expect.soft(row?.status).toBe('match');
    expect.soft(row?.rankingContribution?.awardedPoints).toBe(15);
    expect.soft(readPokemonSemanticObservations(candidate).observations).toContainEqual({
      field: 'setName', value: 'SV: Paldean Fates',
      path: 'normalizedStructuredMetadata.localizedAspects[3].value',
    });
    expect(JSON.stringify(candidate)).toBe(before);
  });

  it('rebuilds a stale75-point projection to90 only in an independently supplied edition-era control', () => {
    const target = mewTarget();
    // This separate calibration fixture supplies an otherwise missing edition;
    // it is not asserted to be part of the screenshot-shaped provider evidence.
    const candidate = { ...mewCandidate(), fullItemDetails: { editionEra: 'EX Series' } };
    const projected = withMetadataFieldComparisons(target, {
      ...candidate, metadataMatchScore: 75, metadataScoreAwards: [],
      visualReviewStatus: 'not_reviewed', visualRequirement: 'required', valuationEligible: false,
    });
    const score = pokemonVisualScore(candidate, target);
    expect.soft(score.score).toBe(90);
    expect.soft(projected.metadataMatchScore).toBe(90);
    expect.soft(projected.metadataFieldComparisons.find(r => r.fieldKey === 'setName')?.status).toBe('match');
    expect.soft(projected.metadataFieldComparisons.reduce((sum, r) => sum + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score.score);
    expect.soft(projected.visualReviewStatus).toBe('not_reviewed');
    expect.soft(projected.visualRequirement).toBe('required');
    expect(projected.valuationEligible).toBe(false);
  });

  it('keeps Regular versus original Pokémon/ex unresolved without equating enhanced mechanics globally', () => {
    const target = mewTarget(), candidate = mewCandidate('Paldean Fates');
    const score = pokemonVisualScore(candidate, target);
    const row = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards })
      .find(r => r.fieldKey === 'cardType');
    expect(row?.targetValue).toBe('Regular');
    expect(row?.candidateValue).toBe('Pokémon');
    expect(row?.status).toBe('unknown');
    expect(score.awards.filter(a => a.field === 'cardType')).toEqual([]);
    expect(comparePokemonMetadataField('cardType', 'Regular', 'Pokémon')).toBe('independent');
    expect(comparePokemonMetadataField('cardType', 'Regular', 'ex')).not.toBe('match');
    expect(comparePokemonMetadataField('cardType', 'GX', 'ex')).toBe('conflict');
  });

  it('keeps mint physical quality independent of Graded marketplace condition', () => {
    const target = mewTarget(), candidate = mewCandidate('Paldean Fates');
    expect(comparePokemonMetadataField('condition', 'mint', 'Graded')).toBe('independent');
    expect(comparePokemonMetadataField('condition', 'Graded', 'mint')).toBe('independent');
    expect(findMaterialMetadataConflicts(target, candidate).filter(c => c.field === 'condition')).toEqual([]);
    expect(pokemonSemanticMetadataConflicts(MEW_DETAILS, candidate).filter(c => c.field === 'condition')).toEqual([]);
  });
});

describe('opposing original releases, series and malformed suffixes remain independent blockers', () => {
  it.each([
    'Obsidian Flames', 'SV: Obsidian Flames', 'Arbitrary: Paldean Fates',
    'SV: Paldean Fates / Obsidian Flames', 'SV: Paldean Fates and Obsidian Flames',
    'SV: Paldean Fates: Obsidian Flames', 'SV:', 'SV: : Paldean Fates',
  ])('does not accept %s just because the candidate title agrees with Paldean Fates', label => {
    const target = mewTarget(), candidate = mewCandidate(label);
    expect(comparePokemonMetadataField('setName', 'Paldean Fates', label)).not.toBe('match');
    expect(comparePokemonMetadataField('setName', label, 'Paldean Fates')).not.toBe('match');
    expect(setPoints(candidate, target)).toBe(0);
    expect(findMaterialMetadataConflicts(target, candidate).some(c => c.field === 'setName')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], target).length).toBeGreaterThan(0);
  });

  it.each(['value', 'values', 'propertyValue'] as const)(
    'does not hide an opposing original named %s channel behind an equivalent first alias or matching title', channel => {
      const candidate = mewCandidate();
      const aspect = candidate.normalizedStructuredMetadata.localizedAspects[3];
      Object.assign(aspect, { [channel]: channel === 'values' ? ['Obsidian Flames'] : 'Obsidian Flames' });
      const original = { ...candidate, setName: 'Paldean Fates' };
      const before = JSON.stringify(original);
      const found = findMaterialMetadataConflicts(mewTarget(), original);
      expect(setPoints(original)).toBe(0);
      expect(found.some(c => c.field === 'setName' && c.candidateValue.includes('Obsidian Flames'))).toBe(true);
      expect(found.some(c => c.candidateValue.includes(`localizedAspects[3].${channel}`))).toBe(true);
      expect(buildDeclaredIdentityReviews([original], mewTarget()).length).toBeGreaterThan(0);
      expect(JSON.stringify(original)).toBe(before);
    },
  );

  it('keeps independent target release aliases restrictive even when candidate and title agree', () => {
    const target = nativeSetTarget('Paldean Fates', { cardSet: 'Obsidian Flames' });
    const candidate = mewCandidate('Paldean Fates');
    expect(setPoints(candidate, target)).toBe(0);
    expect(findMaterialMetadataConflicts(target, candidate).some(c => c.field === 'setName')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], target).length).toBeGreaterThan(0);
  });

  it('keeps mixed original set arrays unawarded rather than choosing the matching member', () => {
    const candidate = mewCandidate(['SV: Paldean Fates', 'Obsidian Flames']);
    expect(setPoints(candidate)).toBe(0);
    expect(findMaterialMetadataConflicts(mewTarget(), candidate).some(c => c.field === 'setName')).toBe(true);
  });

  it('keeps a separately declared opposing SERIES restrictive despite matching expansion suffixes', () => {
    const target = mewTarget({ series: 'Scarlet & Violet' });
    const candidate = { ...mewCandidate('SWSH: Paldean Fates'), series: 'Sword & Shield' };
    expect(comparePokemonMetadataField('setName', 'Paldean Fates', 'SWSH: Paldean Fates')).toBe('match');
    expect(pokemonSemanticMetadataConflicts({ setName: 'Paldean Fates', series: 'Scarlet & Violet' }, candidate)
      .some(c => c.field === 'series')).toBe(true);
    expect(findMaterialMetadataConflicts(target, candidate).some(c => c.field === 'series')).toBe(true);
    expect(buildDeclaredIdentityReviews([candidate], target).length).toBeGreaterThan(0);
  });
});

describe('independent review closure: original dimensions and actual prefix grammar', () => {
  it.each([
    { candidate: { setName: 'XY: Evolutions Holo', finish: 'Reverse Holo' }, field: 'finish', set: 'XY: Evolutions Holo' },
    { candidate: { setName: 'XY: Evolutions Holo', rawMetadata: { finish: 'Reverse Holo' } }, field: 'finish', set: 'XY: Evolutions Holo' },
    { candidate: { setName: 'XY: Evolutions Holo', description: 'Finish: Reverse Holo' }, field: 'finish', set: 'XY: Evolutions Holo' },
    { candidate: { setName: 'SV: Base Set Shadowless', printing: 'Unlimited' }, field: 'printing', set: 'SV: Base Set Shadowless' },
  ])('retains original $field dimensions alongside canonical named expansion', ({ candidate, field, set }) => {
    const target = { setName: set };
    expect(pokemonSemanticMetadataConflicts(target, candidate).some(conflict => conflict.field === field)).toBe(true);
    expect(findMaterialMetadataConflicts(mewTarget({ setName: set }), candidate).some(conflict => conflict.field === field)).toBe(true);
  });
  it.each(['SV/1: Paldean Fates', 'SV /: Paldean Fates', 'SV1/: Paldean Fates'])('does not normalize malformed prefix %s into a recognized family', value => {
    expect(comparePokemonMetadataField('setName', 'Paldean Fates', value)).toBe('conflict');
    expect(pokemonSemanticMetadataConflicts({ setName: 'Paldean Fates' }, { setName: value }).some(conflict => conflict.field === 'setName')).toBe(true);
    expect(setPoints(mewCandidate(value))).toBe(0);
  });
  it('preserves agreeing original foil/printing dimensions without creating a false conflict', () => {
    expect(pokemonSemanticMetadataConflicts({ setName: 'XY: Evolutions Holo' }, { setName: 'XY: Evolutions Holo', finish: 'Holo' })).toEqual([]);
    expect(pokemonSemanticMetadataConflicts({ setName: 'SV: Base Set Shadowless' }, { setName: 'SV: Base Set Shadowless', printing: 'Shadowless' })).toEqual([]);
  });
});
