import { describe, expect, it } from 'vitest';
import { titleCertificationCompany, determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, buildDeclaredIdentityReviews, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

const TITLE = '1987 Topps Baseball Wax Box (BBCE)';
const context = { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Box' };
const target = buildVisualTargetMetadata({ title: '1987 Topps Baseball Wax Box', category: 'sports_cards', itemType: 'unopened_product',
  itemDetails: JSON.stringify({ manufacturer: 'Topps', sport: 'Baseball', year: '1987', productName: 'Topps Wax Box',
    productFormat: 'Box', productType: 'Wax', authenticationCompany: 'BBCE', factorySealed: 'No', fromASealedCase: 'Yes' }) });
const candidate = { title: TITLE, imageUrl: 'https://example.test/bbce-wax/box.jpg',
  structuredMetadata: { year: '1987', manufacturer: 'Topps', isGraded: 'No' } };

describe('parenthesized BBCE and Wax in an actual sports-box title', () => {
  it.each(['(BBCE)', '(bbce)', '( BBCE )'])('recognizes the exact certification marker %s in box context', marker => {
    expect(titleCertificationCompany(`1987 Topps Baseball Wax Box ${marker}`, context)).toBe('BBCE');
  });
  it.each(['(BBCE tape)', '(not BBCE)', '(BBCE?)', 'maybe (BBCE)', 'not (BBCE)', '(BBCE) style', 'BBCE tape',
    '(BBCE) tape', 'not BBCE authenticated (BBCE)', '(BBCE) unauthenticated'])('does not promote ambiguous/negative packaging %s', marker => {
    const title = `1987 Topps Baseball Wax Box ${marker}`;
    expect(titleCertificationCompany(title, context)).toBe('');
    const listing = { ...candidate, title };
    expect(assessSportsCardCertificationSeal(target, listing)).toMatchObject({ derived: false, candidateCompany: undefined });
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => ['authenticationCompany', 'factorySealed'].includes(a.field))).toEqual([]);
  });
  it.each([{ category: 'comics', itemType: 'unopened_product', productFormat: 'Box' },
    { category: 'sports_cards', itemType: 'single_card', productFormat: 'Box' },
    { category: 'sports_cards', itemType: 'unopened_product', productFormat: 'Pack' }])('does not extend the parenthesized box rule to %s', options => {
    expect(titleCertificationCompany('1987 Topps Baseball (BBCE)', options)).toBe('');
  });
  it('does not treat a parenthesized box authenticator as a numerical grade', () => {
    expect(determineExplicitGradingState({ title: TITLE }, context).state).toBe('unknown');
    expect(determineExplicitGradingState({ ...candidate, isGraded: 'No' }, context).state).toBe('raw');
    expect(determineExplicitGradingState({ title: TITLE, grade: '9' }, context).state).toBe('graded');
  });
  it('uses BBCE and Wax title evidence for scored metadata without changing provider originals', () => {
    const before = JSON.stringify(candidate);
    const assessment = assessSportsCardCertificationSeal(target, candidate);
    expect(assessment).toMatchObject({ candidateCompany: { company: 'bbce', source: 'title' }, companyConflict: false, derived: true });
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const score = sportsCardUnopenedVisualScore(candidate, target);
    expect(score.awards.filter(a => a.field === 'authenticationCompany')).toEqual([expect.objectContaining({ awardedPoints: 10, source: 'title' })]);
    expect(score.awards.filter(a => a.field === 'productType')).toEqual([expect.objectContaining({ awardedPoints: 15, source: 'title' })]);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(rows.find(r => r.fieldKey === 'authenticationCompany')).toMatchObject({ candidateValue: 'BBCE', status: 'match', titleDerivedStatus: 'match' });
    expect(rows.find(r => r.fieldKey === 'productType')).toMatchObject({ candidateValue: 'Wax', status: 'match', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 15, titleDerived: true } });
    expect(rows.find(r => r.fieldKey === 'fromASealedCase')?.candidateValue).toBe('Unknown');
    expect(JSON.stringify(candidate)).toBe(before);
  });
  it.each(['Wax Box', 'Wax-Box', 'wax box'])('extracts Wax from %s using the existing product-type weight', phrase => {
    const listing = { ...candidate, title: `1987 Topps Baseball ${phrase}` };
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'productType')).toEqual([expect.objectContaining({ awardedPoints: 15, source: 'title' })]);
    expect(assessSportsCardCertificationSeal(target, listing).derived).toBe(false);
  });
  it.each(['no wax box', 'not a wax box', 'wax paper', 'waxed wrapper'])('does not derive Wax product type from %s', phrase => {
    const listing = { ...candidate, title: `1987 Topps Baseball ${phrase}` };
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'productType')).toEqual([]);
  });
  it('retains an explicit different product type as soft metadata rather than replacing it with Wax', () => {
    const listing = { ...candidate, structuredMetadata: { ...candidate.structuredMetadata, productType: 'Hobby' } };
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'productType')).toEqual([]);
    expect(buildMetadataFieldComparisons(target, listing).find(r => r.fieldKey === 'productType')).toMatchObject({ candidateValue: 'Hobby', status: 'soft_difference', titleDerivedStatus: 'match' });
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
  });
  it('retains an independently recovered description Product Type as a soft difference against Wax title', () => {
    const listing = { ...candidate, normalizedStructuredMetadata: { ...candidate.structuredMetadata, productType: 'Hobby' }, descriptionMetadataFields: ['productType'] };
    expect(sportsCardUnopenedVisualScore(listing, target).awards.filter(a => a.field === 'productType')).toEqual([]);
    expect(buildMetadataFieldComparisons(target, listing).find(r => r.fieldKey === 'productType')).toMatchObject({ candidateValue: 'Hobby', status: 'soft_difference', titleDerivedStatus: 'match' });
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
  });
  it.each(['single_card', 'set'])('does not display a parenthesized BBCE company match for target/candidate type %s', itemType => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Card', category: 'sports_cards', itemType,
      itemDetails: JSON.stringify({ authenticationCompany: 'BBCE' }) });
    for (const listing of [{ title: TITLE, itemType }, { title: TITLE, structuredMetadata: { itemType } }]) {
      expect(assessSportsCardCertificationSeal(metadata, listing)).toMatchObject({ scoped: false, candidateCompany: undefined });
      expect(buildMetadataFieldComparisons(metadata, listing).find(r => r.fieldKey === 'authenticationCompany')).toMatchObject({ titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown' });
    }
  });
});
