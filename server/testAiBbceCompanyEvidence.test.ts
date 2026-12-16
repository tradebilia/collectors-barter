import { describe, expect, it } from 'vitest';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { titleCertificationCompany } from '../shared/testAiExplicitGradingState';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata, prepareUniversalVisualCandidates, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

const TITLE = '1987 Topps Baseball Wax Box BBCE/FASC. FROM A SEALED CASE! FASC!';
const target = buildVisualTargetMetadata({
  title: '1987 Topps Baseball Wax Box', category: 'sports_cards', itemType: 'unopened_product',
  itemDetails: JSON.stringify({ year: '1987', manufacturer: 'Topps', sport: 'Baseball', productFormat: 'Box',
    authenticationCompany: 'BBCE', authenticated: 'Yes', factorySealed: 'No', fromASealedCase: 'Yes' }),
});
const candidate = (companyField = 'authenticationCompany', value = 'Topps') => ({
  title: TITLE, imageUrl: 'https://example.test/bbce-company/box.jpg',
  structuredMetadata: { [companyField]: value, manufacturer: 'Topps', brand: 'Topps', factorySealed: 'No' },
});

describe('Sports unopened company evidence is not manufacturer evidence', () => {
  it.each(['BBCE/FASC', 'BBCE FASC', 'BBCE-FASC', 'BBCE: FASC'])('recognizes contextual %s as BBCE company evidence', claim => {
    expect(titleCertificationCompany(`1987 Topps Baseball Wax Box ${claim}`)).toBe('BBCE');
  });
  it.each(['not BBCE/FASC', 'no BBCE FASC', 'BBCE/FASC?', 'BBCE/FASC style', 'BBCE tape', 'BBCE'])('does not promote negated, uncertain or packaging-only %s', claim => {
    expect(titleCertificationCompany(`1987 Topps Baseball Wax Box ${claim}`)).toBe('');
  });
  it.each(['authenticationCompany', 'certificationCompany', 'gradingCompany', 'grader'])('resolves misplaced Topps in %s consistently without mutating originals', field => {
    const listing = candidate(field);
    const before = JSON.stringify(listing);
    const assessment = assessSportsCardCertificationSeal(target, listing);
    expect(assessment).toMatchObject({ companyConflict: false, derived: true, candidateCompany: { company: 'bbce', source: 'title' } });
    expect(findMaterialMetadataConflicts(target, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
    const score = sportsCardUnopenedVisualScore(listing, target);
    expect(score.awards.filter(a => a.field === 'authenticationCompany')).toEqual([
      expect.objectContaining({ awardedPoints: 10, source: 'title' }),
    ]);
    const rows = buildMetadataFieldComparisons(target, { ...listing, metadataScoreAwards: score.awards });
    const auth = rows.find(row => row.fieldKey === 'authenticationCompany');
    expect(auth).toMatchObject({ targetValue: 'BBCE', candidateValue: 'BBCE', status: 'match',
      titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 10, titleDerived: true } });
    expect(auth?.scoreExplanation).toContain('Topps');
    expect(auth?.scoreExplanation).toContain('manufacturer');
    expect(rows.find(row => row.fieldKey === 'factorySealed')).toMatchObject({ targetValue: 'Yes', candidateValue: 'Yes', status: 'match' });
    expect(JSON.stringify(listing)).toBe(before);
  });
  it.each(['Topps', 'The Topps Company', 'Fleer', 'Panini', 'Upper Deck', 'O-Pee-Chee'])('does not infer authentication from the manufacturer %s alone', manufacturer => {
    const listing = { ...candidate(), title: '1987 Topps Baseball Wax Box',
      structuredMetadata: { authenticationCompany: manufacturer, manufacturer: 'Topps', brand: 'Topps' } };
    const assessment = assessSportsCardCertificationSeal(target, listing);
    expect(assessment.candidateCompany).toBeUndefined();
    expect(assessment.derived).toBe(false);
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'authenticationCompany' || a.field === 'factorySealed')).toEqual([]);
  });
  it.each(['PSA', 'BGS', 'Acme Authentication'])('does not overwrite the independent authenticator %s with title BBCE', company => {
    const listing = candidate('authenticationCompany', company);
    expect(assessSportsCardCertificationSeal(target, listing).companyConflict).toBe(true);
    expect(findMaterialMetadataConflicts(target, listing).some(c => c.field === 'authenticationCompany')).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.verdict).toBe('mismatch');
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'authenticationCompany')).toEqual([]);
    expect(buildMetadataFieldComparisons(target, listing).find(row => row.fieldKey === 'authenticationCompany')?.status).toBe('different');
  });
  it('keeps opposing original aliases while dropping only manufacturer contamination', () => {
    const listing = { ...candidate(), itemDetails: { certificationCompany: 'PSA' } };
    expect(assessSportsCardCertificationSeal(target, listing).companyConflict).toBe(true);
    expect(findMaterialMetadataConflicts(target, listing).some(c => c.field === 'authenticationCompany')).toBe(true);
  });
  it.each(['root', 'itemDetails', 'json', 'aspects', 'localizedAspects', 'custom'])('validates original manufacturer company in %s without losing title evidence', channel => {
    const field = { authenticationCompany: 'Topps' };
    const extra = channel === 'root' ? field : channel === 'json' ? { itemDetails: JSON.stringify(field) }
      : channel === 'itemDetails' ? { itemDetails: field } : channel === 'custom' ? { itemDetails: { authenticationCompany: 'Other', customAuthenticationCompany: 'Topps' } }
      : { [channel]: [{ name: 'Authentication Company', value: 'Topps' }] };
    const listing = { title: TITLE, ...extra };
    const before = JSON.stringify(listing);
    const assessment = assessSportsCardCertificationSeal(target, listing);
    expect(assessment).toMatchObject({ companyConflict: false, candidateCompany: { company: 'bbce', source: 'title' } });
    expect(assessment.ignoredCandidateManufacturers.some(w => w.value === 'Topps')).toBe(true);
    expect(JSON.stringify(listing)).toBe(before);
  });
  it('retains an independent localized PSA authenticator despite Topps and title BBCE', () => {
    const listing = { ...candidate(), localizedAspects: [{ name: 'Authentication Company', value: 'PSA' }] };
    const result = assessSportsCardCertificationSeal(target, listing);
    expect(result.companyConflict).toBe(true);
    expect(result.candidateCompany).toMatchObject({ company: 'psa', path: expect.stringContaining('localizedAspects') });
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.verdict).toBe('mismatch');
  });
  it.each(['gradingCompany', 'certificationCompany', 'grader'])('does not revive the discarded %s at the universal gate or duplicate row', field => {
    const topLevel = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      certificationCompany: 'BBCE', itemDetails: JSON.stringify({ authenticationCompany: 'BBCE', manufacturer: 'Topps', productFormat: 'Box' }) });
    const listing = candidate(field);
    expect(prepareUniversalVisualCandidates([listing], topLevel).contextReasons.size).toBe(0);
    const rows = buildMetadataFieldComparisons(topLevel, listing);
    const alias = rows.find(r => r.fieldKey === 'certificationCompany');
    expect(alias).toMatchObject({ candidateValue: 'BBCE', status: 'match', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 0 } });
    const conflict = candidate(field, 'PSA');
    expect(prepareUniversalVisualCandidates([conflict], topLevel).contextReasons.size).toBe(1);
    expect(buildMetadataFieldComparisons(topLevel, conflict).find(r => r.fieldKey === 'certificationCompany')?.status).toBe('different');
  });
  it.each(['PSA authenticated', 'BBCE/FASC PSA authenticated', 'PSA', 'BBCE/FASC BGS certified'])('retains independent title-company conflict %s without requiring a numeric grade', claim => {
    const gradedTarget = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      certificationCompany: 'BBCE', itemDetails: JSON.stringify({ authenticationCompany: 'BBCE', productFormat: 'Box', isGraded: 'Yes' }) });
    const listing = { title: `1987 Topps Baseball Box ${claim}`, itemDetails: { isGraded: 'Yes' } };
    expect(assessSportsCardCertificationSeal(gradedTarget, listing).companyConflict).toBe(true);
    expect(prepareUniversalVisualCandidates([listing], gradedTarget).contextReasons.size).toBe(1);
    expect(buildDeclaredIdentityReviews([listing], gradedTarget)[0]?.verdict).toBe('mismatch');
    expect(sportsCardUnopenedVisualScore(listing, gradedTarget).awards.filter(a => a.field === 'authenticationCompany')).toEqual([]);
  });
  it('aligns company alias title status when valid structured BBCE coexists with rejected Topps', () => {
    const listing = { ...candidate('gradingCompany'), authenticationCompany: 'BBCE' };
    const score = sportsCardUnopenedVisualScore(listing, target);
    const rows = buildMetadataFieldComparisons(target, { ...listing, metadataScoreAwards: score.awards });
    expect(rows.find(r => r.fieldKey === 'certificationCompany')).toMatchObject({ targetValue: 'BBCE', candidateValue: 'BBCE',
      status: 'match', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 0 } });
  });
  it.each(['single_card', 'set'])('does not reinterpret Topps company records for non-unopened %s targets', itemType => {
    const unscoped = buildVisualTargetMetadata({ title: '1987 Topps', category: 'sports_cards', itemType, certificationCompany: 'BBCE' });
    expect(assessSportsCardCertificationSeal(unscoped, candidate()).candidateCompany?.company).toBe('topps');
  });
});
