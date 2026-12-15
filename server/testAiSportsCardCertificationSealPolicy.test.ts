import { describe, expect, it } from 'vitest';
import { buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';

const target = buildVisualTargetMetadata({ title: '1987 O-Pee-Chee Hockey Box', category: 'sports_cards', itemType: 'unopened_product', certificationCompany: 'BBCE',
  itemDetails: JSON.stringify({ productName: 'O-Pee-Chee', productFormat: 'Box', manufacturer: 'O-Pee-Chee', sport: 'Hockey', year: '1987', factorySealed: 'No', isGraded: 'No' }) });
const candidate = { title: '1986-87 O-Pee-Chee Hockey Wax Box BBCE AUTHENTIC', imageUrl: 'https://example.test/box.jpg',
  itemDetails: { certificationCompany: 'BBCE', factorySealed: 'No', manufacturer: 'O-Pee-Chee', productFormat: 'Box' } };

describe('certification sealing through native pre-vision and metadata', () => {
  it('compares Yes/Yes with original No/No retained and only five native seal points', () => {
    const before = JSON.stringify(candidate);
    const score = sportsCardUnopenedVisualScore(candidate, target);
    const seals = score.awards.filter(award => award.field === 'factorySealed');
    expect(seals).toHaveLength(1);
    expect(seals[0]).toMatchObject({ awardedPoints: 5, source: 'structured' });
    expect(seals[0].evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'target.certificationCompany', value: 'BBCE', source: 'structured' }),
      expect.objectContaining({ field: 'candidate.certificationCompany', value: 'BBCE', source: 'structured' }),
    ]));
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    const sealed = rows.find(row => row.fieldKey === 'factorySealed');
    expect(sealed).toMatchObject({ targetValue: 'Yes', candidateValue: 'Yes', status: 'match', rankingContribution: { awardedPoints: 5 } });
    expect(sealed?.scoreExplanation).toContain('Original Factory Sealed: target=no, candidate=no');
    expect(JSON.stringify(candidate)).toBe(before);
    expect(target).toContain('"factorySealed":"No"');
  });
  it('keeps title-only certification as a genuine title witness rather than a fake provider seal', () => {
    const listing = { title: candidate.title, imageUrl: candidate.imageUrl };
    const award = sportsCardUnopenedVisualScore(listing, target).awards.find(a => a.field === 'factorySealed');
    expect(award).toMatchObject({ awardedPoints: 5, source: 'title' });
    expect(award?.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'candidate.title', value: candidate.title, source: 'title' })]));
  });
  it.each(['Opened Box', 'Resealed Box', 'Unsealed Box', 'Broken Seal', 'Empty Box'])('does not let certification or positive seal metadata hide %s', title => {
    const listing = { ...candidate, title: `1987 O-Pee-Chee Hockey ${title} BBCE AUTHENTIC`, itemDetails: { ...candidate.itemDetails, factorySealed: 'Yes' } };
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'factorySealed')).toEqual([]);
    expect(findMaterialMetadataConflicts(target, listing).some(c => c.field === 'factorySealed')).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.verdict).toBe('mismatch');
  });
  it('does not waive a different company or create a seal inference for one-sided certification', () => {
    const conflict = { ...candidate, title: '1987 O-Pee-Chee Hockey Box', itemDetails: { ...candidate.itemDetails, certificationCompany: 'PSA' } };
    expect(sportsCardUnopenedVisualScore(conflict, target).awards.filter(a => a.field === 'factorySealed')).toEqual([]);
    expect(buildDeclaredIdentityReviews([conflict], target)[0]?.verdict).toBe('mismatch');
    const noCompany = { title: '1987 O-Pee-Chee Hockey Box', imageUrl: candidate.imageUrl };
    expect(sportsCardUnopenedVisualScore(noCompany, target).awards.filter(a => a.field === 'factorySealed')).toEqual([]);
    expect(buildMetadataFieldComparisons(target, noCompany).find(row => row.fieldKey === 'factorySealed')?.targetValue).toBe('No');
  });
});
