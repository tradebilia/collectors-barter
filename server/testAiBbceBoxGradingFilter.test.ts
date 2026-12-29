import { describe, expect, it } from 'vitest';
import { filterListingsByTargetGradingState } from './testAIRouter';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildDeclaredIdentityReviews, explicitGradingStateConflict, normalizeVisualSourceCandidate, prepareUniversalVisualCandidates } from './testAiVisualSourceFilter';

const title = '1987 Topps Baseball Unopened Wax Box - BBCE Certified - FASC!';
const context = { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box', title: '1987 Topps Baseball Wax Box' };
const target = (isGraded?: string) => `title=${context.title};category=sports_cards;itemType=unopened_product;fullItemDetails=${JSON.stringify({
  productFormat: 'Box', authenticationCompany: 'BBCE', ...(isGraded ? { isGraded } : {}),
})}`;

describe('BBCE box authentication is not automatic numerical grading', () => {
  it.each(['Unknown', 'No'])('retains an authentication-only BBCE Certified box with original Is Graded %s', isGraded => {
    const row = Object.freeze({ title, isGraded });
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target(isGraded), row)).toBeNull();
    expect(determineExplicitGradingState(row, context).state).toBe(isGraded === 'No' ? 'raw' : 'unknown');
    expect(row.isGraded).toBe(isGraded);
  });

  it('does not invent raw state for a box with missing grading fields', () => {
    const row = Object.freeze({ title });
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target(), row)).toBeNull();
    expect(determineExplicitGradingState(row, context).state).toBe('unknown');
    expect(row).not.toHaveProperty('isGraded');
  });

  it.each([
    { facts: { isGraded: 'Yes' }, state: 'graded', field: 'isGraded', value: 'Yes' },
    { facts: { grade: '9' }, state: 'graded', field: 'grade', value: '9' },
    { facts: { structuredMetadata: { gradingCompany: 'PSA' } }, state: 'graded', field: 'structuredMetadata.gradingCompany', value: 'PSA' },
    { facts: { isGraded: 'No', details: { isGraded: 'Yes' } }, state: 'conflicted', field: 'details.isGraded', value: 'Yes' },
    { facts: { localizedAspects: [{ name: 'Graded', value: 'Yes' }] }, state: 'graded', field: 'localizedAspects[0].Graded.value', value: 'Yes' },
    { facts: { isGraded: 'No', aspects: [{ name: 'Grade', value: '9' }] }, state: 'conflicted', field: 'aspects[0].Grade.value', value: '9' },
  ])('retains original $field evidence without an early numeric-grading hold', ({ facts, state, field, value }) => {
    const row = { title, ...facts };
    const original = structuredClone(row);
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target('No'), row)).toBeNull();
    const observed = determineExplicitGradingState(row, context);
    expect(observed.state).toBe(state);
    expect(observed.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ field, value, state: 'graded', source: 'structured' }),
    ]));
    // A retained early row still has to pass the real authentication-company owner.
    if (field === 'structuredMetadata.gradingCompany') {
      expect(findMaterialMetadataConflicts(target('No'), row)).toEqual(expect.arrayContaining([
        expect.objectContaining({ field: 'authenticationCompany' }),
      ]));
      expect(buildDeclaredIdentityReviews([row], target('No'))[0]).toMatchObject({ verdict: 'mismatch' });
      expect(prepareUniversalVisualCandidates([row], target('No')).contextReasons.get(0)).toMatch(/authentication company differs/i);
    }
    expect(row).toEqual(original);
  });

  it.each(['PSA 10', 'Grade 9', 'graded', 'slabbed', 'encapsulated', 'certified'])
  ('preserves an original %s title claim without using it as an early unopened grading filter', suffix => {
    const row = Object.freeze({ title: `${title} ${suffix}` });
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(explicitGradingStateConflict(target('No'), row)).toBeNull();
    const observed = determineExplicitGradingState(row, { ...context, title: row.title });
    expect(observed.state).toBe(suffix === 'certified' ? 'unknown' : 'graded');
    if (suffix !== 'certified') expect(observed.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'title', source: 'title', state: 'graded' }),
    ]));
    if (suffix === 'PSA 10') {
      expect(buildDeclaredIdentityReviews([row], target('No'))[0]).toMatchObject({ verdict: 'mismatch' });
      expect(prepareUniversalVisualCandidates([row], target('No')).contextReasons.get(0)).toMatch(/authentication company differs/i);
    } else {
      expect(buildDeclaredIdentityReviews([row], target('No'))).toEqual([]);
      expect(prepareUniversalVisualCandidates([row], target('No')).contextReasons.size).toBe(0);
    }
    expect(row.title).toBe(`${title} ${suffix}`);
  });

  it.each([
    { category: 'comics', itemType: 'single_comic', productFormat: 'Box', title: 'Comic' },
    { category: 'sports_cards', itemType: 'single_card', productFormat: 'Box', title: 'Card' },
    { category: 'sports_cards', productFormat: 'Box', title: '1987 Topps Unopened Wax Box' },
    { category: 'sports_cards', itemType: '', productFormat: 'Box', title: '1987 Topps Unopened Wax Box' },
  ])('does not infer certification-only target scope from a box title or format: %j', other => {
    expect(filterListingsByTargetGradingState([{ title }], false, other)).toEqual([]);
  });

  it.each(['Pack', 'Case'])('uses the actual explicit unopened target type for a %s rather than requiring Box', productFormat => {
    const row = Object.freeze({ title, isGraded: 'Yes', grade: '9' });
    expect(filterListingsByTargetGradingState([row], false, { ...context, productFormat, title: `1987 Topps Wax ${productFormat}` })).toEqual([row]);
  });

  it('retains a pack label for native review but preserves explicit single-card opposition at its real owner', () => {
    const pack = { title: '1987 Topps Wax Pack BBCE Certified' };
    expect(filterListingsByTargetGradingState([pack], false, context)).toEqual([pack]);
    expect(buildDeclaredIdentityReviews([pack], target('No'))).toEqual([]);
    expect(prepareUniversalVisualCandidates([pack], target('No')).contextReasons.size).toBe(0);
    const singleCard = { title, itemType: 'single_card' };
    expect(filterListingsByTargetGradingState([singleCard], false, context)).toEqual([singleCard]);
    expect(buildDeclaredIdentityReviews([singleCard], target('No'))[0]).toMatchObject({ verdict: 'mismatch', rationale: expect.stringMatching(/product form conflict/i) });
    expect(prepareUniversalVisualCandidates([singleCard], target('No')).contextReasons.get(0)).toMatch(/opposing original offered-product forms/i);
  });

  it.each(['1987 Topps Baseball single card', '1987 Topps Baseball Complete Set', '1987 Topps Baseball collection lot'])
  ('keeps the independently offered non-unopened product blocked by declared identity: %s', offeredTitle => {
    const row = { title: offeredTitle };
    expect(filterListingsByTargetGradingState([row], false, context)).toEqual([row]);
    expect(buildDeclaredIdentityReviews([row], target('No'))[0]).toMatchObject({
      verdict: 'mismatch', rationale: expect.stringMatching(/individual card, set, collection, or lot rather than unopened product/i),
    });
  });

  it('preserves the legacy two-argument filter and graded-target behavior', () => {
    const row = { title };
    expect(filterListingsByTargetGradingState([row], false)).toEqual([]);
    expect(filterListingsByTargetGradingState([row], true, context)).toEqual([row]);
  });

  it.each(['single_card', 'set'])('preserves raw-versus-graded native restrictions for a non-unopened %s target', itemType => {
    const metadata = `title=1987 Topps Baseball;category=sports_cards;itemType=${itemType};fullItemDetails={"isGraded":"No"}`;
    const row = { title: '1987 Topps Baseball', isGraded: 'No', details: { isGraded: 'Yes' } };
    expect(determineExplicitGradingState(row, { category: 'sports_cards', itemType }).state).toBe('conflicted');
    expect(explicitGradingStateConflict(metadata, row)).toMatch(/grading state/i);
    expect(prepareUniversalVisualCandidates([row], metadata).contextReasons.get(0)).toMatch(/grading state/i);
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
  ])('preserves opposed original numeric-state facts without direct or universal unopened grading holds: %j', facts => {
    const original = { title, imageUrl: 'https://example.test/box.jpg', ...facts };
    const before = structuredClone(original);
    const observed = determineExplicitGradingState(original, context);
    expect(observed.state).toBe('conflicted');
    expect(observed.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ state: 'raw', value: 'No' }), expect.objectContaining({ state: 'graded' }),
    ]));
    expect(explicitGradingStateConflict(target('No'), original)).toBeNull();
    const prepared = prepareUniversalVisualCandidates([original], target('No'));
    expect(prepared.contextReasons.size).toBe(0);
    expect(prepared.listings[0]).toMatchObject(facts);
    expect(original).toEqual(before);
  });

  it('honors meaningful target and candidate format aliases without borrowing target Box format', () => {
    const aliasTarget = 'title=1987 Topps Baseball;category=sports_cards;itemType=unopened_product;fullItemDetails={"productFormat":"Unknown","format":"Box","authenticationCompany":"BBCE","isGraded":"No"}';
    const row = { title, format: 'Box', isGraded: 'No' };
    expect(explicitGradingStateConflict(aliasTarget, row)).toBeNull();
    expect(filterListingsByTargetGradingState([row], false, { ...context, productFormat: 'Box' })).toEqual([row]);
    for (const facts of [{ format: 'Pack' }, { productFormat: 'Unknown', format: 'Pack' }, { itemDetails: { format: 'Pack' } }]) {
      for (const offeredTitle of [title, '1987 Topps Wax Pack BBCE Certified']) {
        const candidate = { title: offeredTitle, ...facts };
        const before = structuredClone(candidate);
        // Sports form labels remain soft; eligibility does not establish a visual Match.
        expect(filterListingsByTargetGradingState([candidate], false, context)).toEqual([candidate]);
        expect(explicitGradingStateConflict(target('No'), candidate)).toBeNull();
        expect(buildDeclaredIdentityReviews([candidate], target('No'))).toEqual([]);
        expect(prepareUniversalVisualCandidates([candidate], target('No')).contextReasons.size).toBe(0);
        expect(candidate).toEqual(before);
      }
    }
  });

  it('retains numeric originals without a grade hold and enforces certification through the real native company owner', () => {
    for (const facts of [{ isGraded: 'Yes' }, { isGraded: 'No', details: { isGraded: 'Yes' } }]) {
      const row = { title, ...facts };
      expect(determineExplicitGradingState(row, context).state).toBe(facts.isGraded === 'Yes' ? 'graded' : 'conflicted');
      expect(explicitGradingStateConflict(target('No'), row)).toBeNull();
      expect(prepareUniversalVisualCandidates([row], target('No')).contextReasons.size).toBe(0);
    }
    const noCompany = 'title=1987 Topps Wax Box;category=sports_cards;itemType=unopened_product;fullItemDetails={"productFormat":"Box","isGraded":"No"}';
    const row = Object.freeze({ title });
    // The old /certification company/ assertion already failed in the original baseline.
    // Numeric-state gating is no longer the company owner for an explicit unopened target.
    expect(explicitGradingStateConflict(noCompany, row)).toBeNull();
    expect(findMaterialMetadataConflicts(noCompany, row)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'authenticationCompany', candidateValue: 'BBCE', reason: expect.stringMatching(/target is not BBCE-authenticated/i) }),
    ]));
    expect(buildDeclaredIdentityReviews([row], noCompany)[0]).toMatchObject({
      candidateIndex: 0, verdict: 'mismatch', confidence: 'high',
      rationale: expect.stringMatching(/BBCE authentication-company evidence while the target is not BBCE-authenticated/i),
    });
    const opposingCompany = { title, structuredMetadata: { authenticationCompany: 'PSA' } };
    expect(findMaterialMetadataConflicts(target('No'), opposingCompany)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'authenticationCompany' }),
    ]));
    expect(buildDeclaredIdentityReviews([opposingCompany], target('No'))[0]).toMatchObject({ verdict: 'mismatch' });
    expect(prepareUniversalVisualCandidates([opposingCompany], target('No')).contextReasons.get(0)).toMatch(/authentication company differs/i);
  });
});
