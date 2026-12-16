import { describe, expect, it } from 'vitest';
import { filterListingsByTargetGradingState } from './testAIRouter';
import { explicitGradingStateConflict, normalizeVisualSourceCandidate, prepareUniversalVisualCandidates } from './testAiVisualSourceFilter';

const title = '1987 Topps Baseball Unopened Wax Box - BBCE Certified - FASC!';
const context = { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box', title: '1987 Topps Baseball Wax Box' };
const target = (isGraded?: string) => `title=${context.title};category=sports_cards;itemType=unopened_product;fullItemDetails=${JSON.stringify({
  productFormat: 'Box', authenticationCompany: 'BBCE', ...(isGraded ? { isGraded } : {}),
})}`;

describe('BBCE box authentication is not automatic numerical grading', () => {
  it.each(['Unknown', 'No'])('retains an authentication-only BBCE Certified box with original Is Graded %s', isGraded => {
    const row = Object.freeze({ title, isGraded });
    // The route supplies actual category/type/product context; legacy callers remain unchanged.
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target(isGraded), row)).toBeNull();
    expect(row.isGraded).toBe(isGraded);
  });

  it('does not invent raw state for a box with missing grading fields', () => {
    const row = Object.freeze({ title });
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target(), row)).toBeNull();
    expect(row).not.toHaveProperty('isGraded');
  });

  it.each([
    { isGraded: 'Yes' },
    { grade: '9' },
    { structuredMetadata: { gradingCompany: 'PSA' } },
    { isGraded: 'No', details: { isGraded: 'Yes' } },
    { localizedAspects: [{ name: 'Graded', value: 'Yes' }] },
    { isGraded: 'No', aspects: [{ name: 'Grade', value: '9' }] },
  ])('preserves independently declared graded/original-conflicting facts: %j', facts => {
    const row = { title, ...facts };
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([]);
  });

  it.each(['PSA 10', 'Grade 9', 'graded', 'slabbed', 'encapsulated', 'certified'])
  ('does not erase an independent %s claim from a BBCE box title', suffix => {
    const row = { title: `${title} ${suffix}` };
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([]);
  });

  it.each([
    { category: 'comics', itemType: 'single_comic', productFormat: 'Box', title: 'Comic' },
    { category: 'sports_cards', itemType: 'single_card', productFormat: 'Box', title: 'Card' },
    { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Pack', title: 'Wax Pack' },
  ])('does not extend the box exception to an unrelated target: %j', other => {
    expect(filterListingsByTargetGradingState([{ title }], false, other)).toEqual([]);
  });

  it('does not reinterpret an actual candidate pack title or explicit single-card type as a box', () => {
    for (const row of [{ title: '1987 Topps Wax Pack BBCE Certified' }, { title, itemType: 'single_card' }]) {
      expect(filterListingsByTargetGradingState([row], false, context)).toEqual([]);
    }
  });

  it('preserves the legacy two-argument filter and graded-target behavior', () => {
    const row = { title };
    expect(filterListingsByTargetGradingState([row], false)).toEqual([]);
    expect(filterListingsByTargetGradingState([row], true, context)).toEqual([row]);
  });

  it('retains a title-only BBCE box after normalization adds a blank itemType', () => {
    const original = { title, imageUrl: 'https://example.test/box.jpg' };
    const normalized = normalizeVisualSourceCandidate(original);
    expect(normalized.itemType).toBe('');
    expect(explicitGradingStateConflict(target('No'), normalized)).toBeNull();
    expect(prepareUniversalVisualCandidates([original], target('No')).contextReasons.size).toBe(0);
  });

  it.each([
    { isGraded: 'No', details: { isGraded: 'Yes' } },
    { isGraded: 'No', aspects: [{ name: 'Grade', value: '9' }] },
    { isGraded: 'No', localizedAspects: [{ name: 'Graded', value: 'Yes' }] },
    { isGraded: 'No', structuredMetadata: [{ isGraded: 'No' }, { isGraded: 'Yes' }] },
  ])('preserves opposed original facts through direct and universal late gates: %j', facts => {
    const original = { title, imageUrl: 'https://example.test/box.jpg', ...facts };
    expect(explicitGradingStateConflict(target('No'), original)).toMatch(/grading state/i);
    expect(prepareUniversalVisualCandidates([original], target('No')).contextReasons.get(0)).toMatch(/grading state/i);
  });

  it('honors meaningful target and candidate format aliases without borrowing target Box format', () => {
    const aliasTarget = 'title=1987 Topps Baseball;category=sports_cards;itemType=unopened_product;fullItemDetails={"productFormat":"Unknown","format":"Box","authenticationCompany":"BBCE","isGraded":"No"}';
    const row = { title, format: 'Box', isGraded: 'No' };
    expect(explicitGradingStateConflict(aliasTarget, row)).toBeNull();
    expect(filterListingsByTargetGradingState([row], false, { ...context, productFormat: 'Box' })).toEqual([row]);
    for (const facts of [{ format: 'Pack' }, { productFormat: 'Unknown', format: 'Pack' }, { itemDetails: { format: 'Pack' } }]) {
      const candidate = { title, ...facts };
      // A format description alone is already soft under the approved box policy.
      expect(filterListingsByTargetGradingState([candidate], false, context)).toEqual([candidate]);
      expect(explicitGradingStateConflict(target('No'), candidate)).toBeNull();
      expect(filterListingsByTargetGradingState([{ ...candidate, title: '1987 Topps Wax Pack BBCE Certified' }], false, context)).toEqual([]);
    }
  });

  it('keeps actual grading and certification-company contradictions in the later gate', () => {
    expect(explicitGradingStateConflict(target('No'), { title, isGraded: 'Yes' })).toMatch(/grading state/i);
    expect(explicitGradingStateConflict(target('No'), { title, isGraded: 'No', details: { isGraded: 'Yes' } })).toMatch(/grading state/i);
    const noCompany = 'title=1987 Topps Wax Box;category=sports_cards;itemType=unopened_product;fullItemDetails={"productFormat":"Box","isGraded":"No"}';
    expect(explicitGradingStateConflict(noCompany, { title })).toMatch(/certification company/i);
  });
});
