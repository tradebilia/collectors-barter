import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Live LLM calls forbidden in certificate-date regressions'); }) }));
import { parseSourceGradeFromTitle, readSourceGradeClaimsFromTitle } from '../shared/testAiGradeComparison';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata,
  multiItemLotReason, stampsSingleVisualScore } from './testAiVisualSourceFilter';
import { extractGradeFromTitle, filterListingsByGrade } from './testAIRouter';
import { assessComparableCategoryIdentity, scoreComparable } from './testAiComparableEngine';
import { stampCertificateMetadataText } from '../shared/testAiStampCertificateDate';

const details = { scottNumber: '277a', country: 'United States', year: '1895', mintOrUsed: 'Mint',
  hinged: 'Hinged', gum: 'OG', isGraded: 'yes' };
const target = buildVisualTargetMetadata({ title: 'US Scott #277a 1895 Mint H OG PSE 90', category: 'stamps',
  itemType: 'single_stamp', condition: 'mint', grade: '90', certificationCompany: 'PSE', fullItemDetails: details });
const candidate = (notation: string) => ({ title: `US Scott #277a 1895 Mint H OG ${notation} Cert`,
  imageUrl: 'https://example.test/stamp.jpg' });
const dateNotations = ['PSE (09/13)', 'PSE 09/13', 'PSE "09/13"', "PSE '09/13'", 'pse ( 09 / 13 )',
  'PSE ("09/13")', 'PSE "(09/13)"', 'PSE “09/13”', 'PSE (09/2013)', 'PSE (45/99)'];

describe('Stamp-only PSE certificate-date parsing boundary', () => {
  it('uses an idempotent parsing-only view that preserves PSE and does not strip unrelated slash identifiers', () => {
    const title = 'US Scott #277a 1895 PSE (09/2013) Cert';
    const semantic = stampCertificateMetadataText(title, 'stamps');
    expect(semantic).toContain('PSE');
    expect(semantic).not.toContain('2013');
    expect(stampCertificateMetadataText(semantic, 'stamps')).toBe(semantic);
    for (const text of ['US Scott 09/13', 'PSE 09/13ABC', 'PSA 9 (OC)', 'PSE 90', 'PSE (90)']) {
      expect(stampCertificateMetadataText(text, 'stamps')).toBe(text);
    }
    expect(stampCertificateMetadataText('PSE (09/13)', 'pokemon')).toBe('PSE (09/13)');
    const row = Object.freeze({ title, normalizedListingTitle: title });
    const scored = scoreComparable({ title: 'US Scott #277a', category: 'stamps', itemType: 'single_stamp', itemDetails: JSON.stringify(details) }, { ...row, price: 100 });
    expect(scored.title).toBe(title);
    buildMetadataFieldComparisons(target, row);
    expect(row.title).toBe(title);
  });

  it.each(dateNotations)('does not compare %s as grade or stamp identity metadata', notation => {
    const row = candidate(notation);
    expect(readSourceGradeClaimsFromTitle(row.title, { category: 'stamps' })).toEqual([]);
    expect(parseSourceGradeFromTitle(row.title, { category: 'Stamps' })).toBeNull();
    expect(extractGradeFromTitle(row.title, 'stamps')).toBeNull();
    expect(filterListingsByGrade([row], 90, 'stamps', 'PSE')).toEqual([row]);
    expect(findMaterialMetadataConflicts(target, row).filter(conflict => conflict.field === 'grade')).toEqual([]);
    const comparisons = buildMetadataFieldComparisons(target, row);
    expect(comparisons.find(field => field.fieldKey === 'grade')).toMatchObject({ titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown' });
    expect(comparisons.find(field => field.fieldKey === 'year')).toMatchObject({ titleDerivedValue: '1895', titleDerivedStatus: 'match' });
    expect(stampsSingleVisualScore(row, target).awards.find(award => award.field === 'year')?.evidence?.[0]?.value).toBe('1895');
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    expect(multiItemLotReason(row, target)).toBeNull();
    expect(row.title).toContain(notation);
  });

  it('does not turn the certificate year into an issue-year award or conflict when no issue year exists', () => {
    const row = { ...candidate('PSE (09/2013)'), title: 'US Scott #277a Mint H OG PSE (09/2013) Cert' };
    expect(stampsSingleVisualScore(row, target).awards.find(award => award.field === 'year')).toBeUndefined();
    expect(buildMetadataFieldComparisons(target, row).find(field => field.fieldKey === 'year')).toMatchObject({ titleDerivedValue: 'Unknown' });
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    const identity = assessComparableCategoryIdentity({ title: 'US Scott #277a', category: 'stamps', itemType: 'single_stamp' } as any,
      { ...details, catalogNumber: '277a' }, row.title, '277a');
    expect(identity.conflicts.join(' ')).not.toContain('2013');
  });

  it.each(['year', 'issueYear', 'country', 'scottNumber', 'denomination', 'hinged', 'gum', 'perforation', 'grade'])('ignores a PSE date misplaced in structured %s without erasing independent title identity', field => {
    const row = { ...candidate('PSE 90'), [field]: 'PSE (09/2013)' };
    expect(findMaterialMetadataConflicts(target, row)).toEqual([]);
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    const comparison = buildMetadataFieldComparisons(target, row).find(item => item.fieldKey === field);
    if (comparison) expect(comparison.candidateValue).toBe('Unknown');
  });

  it('does not award issue-year points from a structured certificate date, but keeps a real adjacent year', () => {
    const target2013 = buildVisualTargetMetadata({ title: 'US Scott #277a', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { ...details, year: '2013' } });
    const row = { ...candidate('PSE 90'), title: 'US Scott #277a Mint H OG PSE 90', year: 'PSE (09/2013)' };
    expect(stampsSingleVisualScore(row, target2013).awards.some(award => award.field === 'year')).toBe(false);
    const realYear = { ...row, year: '1895 PSE (09/2013)' };
    expect(stampsSingleVisualScore(realYear, target).awards.find(award => award.field === 'year')?.evidence?.[0]?.value).toBe('1895');
    expect(buildDeclaredIdentityReviews([realYear], target)).toEqual([]);
  });

  it('retains the original-title echo exemption when Stamp dates are present', () => {
    const row = candidate('PSE (09/13)');
    const brandedTarget = buildVisualTargetMetadata({ title: 'US Scott #277a', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { ...details, manufacturer: 'United States', brand: 'USPS' } });
    expect(findMaterialMetadataConflicts(brandedTarget, { ...row, manufacturer: row.title, brand: row.title })).toEqual([]);
  });

  it('preserves PSE company evidence and a genuine numeric grade adjacent to structured date noise', () => {
    const row = { ...candidate('PSE 90'), certificationCompany: 'PSE (09/2013)', grade: '90 PSE (09/2013)' };
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    const gradeRow = buildMetadataFieldComparisons(target, row).find(field => field.fieldKey === 'grade');
    expect(gradeRow).toMatchObject({ candidateValue: '90', status: 'match' });
    expect(findMaterialMetadataConflicts(target, { ...row, grade: '85 PSE (09/2013)' })).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'grade' })]));
  });

  it.each(['PSE90', 'PSE 90', 'PSE (90)', 'XF 90 Grade PSE Cert', 'XF 90 Grade PSE (09/13) Cert'])('preserves genuine numeric grade in %s', notation => {
    expect(parseSourceGradeFromTitle(notation, { category: 'stamps' })?.comparable.numeric).toBe('90');
  });

  it('does not manufacture a grader-bound grade by bridging across a removed date', () => {
    expect(parseSourceGradeFromTitle('US PSE (09/13) 90 Cert', { category: 'stamps' })).toBeNull();
    expect(extractGradeFromTitle('US PSE (09/13) 90 Cert', 'stamps')).toBeNull();
  });

  it.each([{ title: 'US PSE (09/13) Cert PSE 85' }, { title: 'US PSE (09/13) Cert', grade: '85' },
    { title: 'US PSE (09/13) Cert', grade: '09' }])('preserves a genuine opposing grade declaration %j', row => {
    expect(findMaterialMetadataConflicts(target, row)).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'grade' })]));
  });

  it('removes the false 09 grade but preserves the exact reported Hinged versus NH exclusion', () => {
    const row = { title: 'MALACK 277a F/VF+ OG NH w/PSE (09/13) CERT post of MORE', catalogNumber: '277a',
      imageUrl: 'https://example.test/stamp.jpg' };
    expect(findMaterialMetadataConflicts(target, row).some(conflict => conflict.field === 'grade')).toBe(false);
    const reviews = buildDeclaredIdentityReviews([row], target);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toMatch(/hinge|hinged|unhinged/i);
    expect(reviews[0].rationale).not.toMatch(/candidate=09|numeric grade/);
    const hinge = buildMetadataFieldComparisons(target, row).find(field => field.fieldKey === 'hingeStatus');
    expect(hinge).toMatchObject({ titleDerivedValue: 'Never Hinged (detected in title)', titleDerivedStatus: 'different' });
    expect(stampsSingleVisualScore(row, target).awards.some(award => award.field === 'hingeStatus')).toBe(false);
  });

  it('preserves non-Stamp slash identifiers, qualifiers and existing default parser behavior', () => {
    expect(parseSourceGradeFromTitle('PSE (09/13)', { category: 'coins' })?.comparable.numeric).toBe('9');
    expect(extractGradeFromTitle('PSE (09/13)')).toBe(9);
    expect(parseSourceGradeFromTitle('PSA 9 (OC) 4/102 Card', { category: 'sports_cards' })?.comparable.qualifiers).toEqual(['OC']);
    expect(parseSourceGradeFromTitle('PCGS MS65+ PL', { category: 'coins' })?.comparable).toMatchObject({ numeric: '65', plus: true, qualifiers: ['PL'] });
    expect(parseSourceGradeFromTitle('CGC 9.8-A++', { category: 'video_games' })?.comparable.numeric).toBe('9.8');
  });
});
