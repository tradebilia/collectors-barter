import { describe, expect, it } from 'vitest';
import { ALL_FIELD_DEFINITIONS } from './fieldDefinitionsComplete';
import { CATEGORY_ITEM_TYPES } from './fieldDefinitionsRemaining';
import { CATEGORY_DEFINITIONS, GRADING_COMPANIES_BY_CATEGORY, type FieldDefinition } from './formFieldDefinitions';

const originalOptions = ['VGA', 'IGS', 'VHSDNA', 'CGC', 'Rewind', 'Other'];
const requestedOptions = ['VGA', 'IGS', 'VHSDNA', 'CGC', 'Rewind', 'Beckett', 'Other'];

function gradingField(fields: FieldDefinition[]) {
  const field = fields.find(candidate => candidate.name === 'gradingCompany');
  expect(field).toBeDefined();
  return field!;
}

describe('Movies inventory Beckett grading option', () => {
  it.each(['individual_movie', 'box_set'] as const)('offers and stores Beckett once in both effective %s registries', itemType => {
    for (const fields of [ALL_FIELD_DEFINITIONS.movies[itemType], CATEGORY_ITEM_TYPES.movies[itemType]]) {
      const field = gradingField(fields);
      expect(field.dropdownOptions).toEqual(requestedOptions);
      expect(field.dropdownOptions!.filter(option => option === 'Beckett')).toHaveLength(1);
      expect(field.dropdownOptions!.filter(option => option !== 'Beckett')).toEqual(originalOptions);
      expect(field.displayLabels?.Beckett ?? 'Beckett').toBe('Beckett');
    }
  });

  it('preserves blank initialization, grading visibility, custom entry and existing text grade controls', () => {
    for (const itemType of ['individual_movie', 'box_set']) {
      const fields = ALL_FIELD_DEFINITIONS.movies[itemType];
      expect(gradingField(fields)).toMatchObject({ inputType: 'dropdown', requirement: 'required', supportsOther: true,
        inlineCustomField: true, otherFieldName: 'Custom Grading Company', conditionalLogic: 'Is Graded = yes' });
      expect(gradingField(fields).defaultValue).toBeUndefined();
      expect(fields.find(field => field.name === 'grade')).toMatchObject({ inputType: 'text', maxLength: 4,
        requirement: 'required', conditionalLogic: 'Is Graded = yes' });
      expect(fields.find(field => field.name === 'certificationNumber')?.conditionalLogic).toBe('Is Graded = yes');
    }
  });

  it('aligns Movies category form choices without promoting Beckett into another category', () => {
    expect(GRADING_COMPANIES_BY_CATEGORY.movies).toEqual(['CGC Home Video', 'VHS Grading', 'IGS', 'Beckett']);
    expect(CATEGORY_DEFINITIONS.movies.gradingCompanies).toBe(GRADING_COMPANIES_BY_CATEGORY.movies);
    for (const [category, options] of Object.entries(GRADING_COMPANIES_BY_CATEGORY)) {
      if (category !== 'movies') expect(options).not.toContain('Beckett');
    }
    for (const [category, itemTypes] of Object.entries(ALL_FIELD_DEFINITIONS)) {
      if (category !== 'movies') {
        for (const fields of Object.values(itemTypes)) {
          for (const field of fields) expect(field.dropdownOptions ?? []).not.toContain('Beckett');
        }
      }
    }
  });

  it('does not add grading-company controls to Movies collection lots', () => {
    for (const fields of [ALL_FIELD_DEFINITIONS.movies.collection_lot, CATEGORY_ITEM_TYPES.movies.collection_lot]) {
      expect(fields.some(field => field.name === 'gradingCompany')).toBe(false);
    }
  });
});
