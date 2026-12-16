import { describe, expect, it } from 'vitest';
import { titleCertificationCompany, determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

const context = { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box' };
const title = (claim: string) => `1990-91 Fleer Basketball Unopened Wax Box ${claim} Michael Jordan HOF`;
const details = { year: '1990', manufacturer: 'Fleer', sport: 'Basketball', productType: 'Wax', productFormat: 'Box', factorySealed: 'Yes' };
const target = (company?: string) => buildVisualTargetMetadata({ title: '1990 Fleer Basketball Wax Box', ...context,
  itemDetails: JSON.stringify({ ...details, authenticationCompany: company, authenticationIncluded: 'No' }) });
const candidate = (claim: string) => ({ title: title(claim), normalizedStructuredMetadata: { authenticationCompany: 'Topps', productType: 'Wax' } });

// The user's simplified token rule supersedes earlier tape-only exclusions in
// actual Sports Card unopened-product context, not uncertainty or other categories.
describe('standalone BBCE is unopened-product authentication evidence', () => {
  it.each(['BBCE Sealed', 'BBCE', 'bbce', '(BBCE)', 'BBCE Wrapped', 'BBCE tape', '(BBCE tape)', '(BBCE) tape'])
  ('uses %s without requiring a certification phrase', claim => {
    const listing = candidate(claim), original = JSON.stringify(listing);
    expect(titleCertificationCompany(listing.title, context)).toBe('BBCE');
    const assessment = assessSportsCardCertificationSeal(target(), listing);
    expect(assessment.candidateCompany).toMatchObject({ company: 'bbce', source: 'title' });
    expect(assessment.ignoredCandidateManufacturers.map(w => w.value)).toContain('Topps');
    expect(assessment).toMatchObject({ pairedCertified: false, derived: false });
    expect(findMaterialMetadataConflicts(target(), listing)).toContainEqual(expect.objectContaining({ field: 'authenticationCompany', candidateValue: 'BBCE' }));
    const rows = buildMetadataFieldComparisons(target(), listing);
    expect(rows.find(row => row.fieldKey === 'authenticationCompany')).toMatchObject({ candidateValue: 'BBCE' });
    expect(determineExplicitGradingState(listing, { ...context, title: listing.title }).state).toBe('unknown');
    expect(JSON.stringify(listing)).toBe(original);
  });

  it.each(['BBCE', 'BBCE Sealed', 'BBCE tape'])('keeps the existing score and paired-seal policy for matching %s', claim => {
    const listing = candidate(claim), metadata = target('BBCE');
    expect(assessSportsCardCertificationSeal(metadata, listing)).toMatchObject({ pairedCertified: true, derived: true, companyConflict: false });
    const score = sportsCardUnopenedVisualScore(listing, metadata);
    expect(score.awards.filter(a => a.field === 'authenticationCompany')).toEqual([expect.objectContaining({ awardedPoints: 10, source: 'title' })]);
    expect(score.awards.filter(a => a.field === 'factorySealed')).toHaveLength(1);
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
  });

  it.each(['not BBCE', 'no BBCE Sealed', 'without BBCE', 'not (BBCE)', '(not BBCE)', 'maybe BBCE', 'maybe (BBCE)',
    'BBCE?', '(BBCE?)', 'BBCE Sealed?', 'BBCE Certified?', 'BBCE authentication style', '(BBCE) style',
    'BBCE-style', 'BBCE-like packaging', 'BBCE-Sealed-style', 'BBCE–style', 'BBCE (style)',
    'not BBCE authenticated (BBCE)', '(BBCE) unauthenticated'])('rejects negative or uncertain %s', claim => {
    const listing = candidate(claim);
    expect(titleCertificationCompany(listing.title, context)).toBe('');
    expect(assessSportsCardCertificationSeal(target('BBCE'), listing)).toMatchObject({ candidateCompany: undefined, derived: false });
  });

  it.each(['BBCEfoo', 'notBBCE', 'BBCE123'])('requires a standalone token, not %s', claim => {
    expect(titleCertificationCompany(title(claim), context)).toBe('');
  });

  it.each([{ category: 'comics', itemType: 'unopened_product', productFormat: 'Box' },
    { category: 'sports_cards', itemType: 'single_card', productFormat: 'Box' },
    { category: 'sports_cards', itemType: 'set', productFormat: 'Box' }, {}])('does not broaden unscoped context %j', options => {
    expect(titleCertificationCompany(title('BBCE Sealed'), options)).toBe('');
    expect(titleCertificationCompany(title('BBCE'), options)).toBe('');
  });

  it.each(['Pack', 'Case'])('recognizes the company for actual unopened %s products too', productFormat => {
    expect(titleCertificationCompany(`1990 Fleer Basketball ${productFormat} BBCE`, { ...context, productFormat })).toBe('BBCE');
  });

  it.each(['single_card', 'set'])('does not borrow target unopened context over explicit candidate %s', itemType => {
    for (const listing of [{ ...candidate('BBCE'), itemType },
      { ...candidate('BBCE'), normalizedStructuredMetadata: { itemType, authenticationCompany: 'Topps' } }]) {
      expect(assessSportsCardCertificationSeal(target('BBCE'), listing).candidateCompany).toBeUndefined();
      expect(sportsCardUnopenedVisualScore(listing, target('BBCE')).awards.filter(a => a.field === 'authenticationCompany')).toEqual([]);
      expect(buildMetadataFieldComparisons(target('BBCE'), listing).find(row => row.fieldKey === 'authenticationCompany')?.titleDerivedValue).toBe('Unknown');
    }
  });

  it.each([{ grade: '9' }, { isGraded: 'Yes' }, { gradingCompany: 'PSA' }])('keeps independent actual grading evidence %j', grading => {
    const listing = { ...candidate('BBCE Sealed'), ...grading };
    expect(determineExplicitGradingState(listing, { ...context, title: listing.title }).state).toBe('graded');
  });
});
