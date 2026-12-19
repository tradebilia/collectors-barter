import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata,
  sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardUnopenedVisualScore, withMetadataFieldComparisons } from './testAiVisualSourceFilter';

type Row = Record<string, any>;
function target(itemType = 'unopened_product', sport = 'Hockey', category = 'sports_cards') {
  return buildVisualTargetMetadata({ title: `1987 O-Pee-Chee ${sport} box`, category, itemType,
    fullItemDetails: { year: '1987', sport, manufacturer: 'O-Pee-Chee', productFormat: 'Box',
      authentication: 'Yes', authenticationCompany: 'BBCE' } });
}
function candidate(season = '1986-87', sport = 'Ice Hockey'): Row {
  return { title: `${season} O-Pee-Chee ${sport} BBCE Sealed Wax Box Unopened`,
    normalizedStructuredMetadata: { localizedAspects: [
      { name: 'Sport', value: sport }, { name: 'Set', value: `${season} O-Pee-Chee` },
      { name: 'Manufacturer', value: 'Topps' },
    ] } };
}
function cleanSeasonCandidate(season = '1986-87', sport = 'Ice Hockey'): Row {
  const raw = candidate(season, sport);
  raw.normalizedStructuredMetadata.localizedAspects[2].value = 'O-Pee-Chee';
  return raw;
}
const scoreFor = (type: string) => type === 'single_card' ? sportsCardSingleVisualScore
  : type === 'set' ? sportsCardSetVisualScore : sportsCardUnopenedVisualScore;

describe('Sports Card title-only adjacent-season evidence contract', () => {
  it.each(['single_card', 'set', 'unopened_product'])('owns season title evidence in the native %s scorer without fabricating a provider year', type => {
    const metadata = target(type), raw = candidate(), original = structuredClone(raw);
    const score = scoreFor(type)(raw, metadata);
    const points = type === 'unopened_product' ? 10 : 15;
    const awards = score.awards.filter(award => award.field === 'year');
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({ source: 'title', awardedPoints: points });
    const projected = withMetadataFieldComparisons(metadata, { ...raw, metadataScoreAwards: score.awards });
    const year = projected.metadataFieldComparisons.find(row => row.fieldKey === 'year')!;
    expect(year).toMatchObject({ candidateValue: '1986-87', status: 'soft_difference',
      candidateResolution: { state: 'resolved', source: 'title', originalValue: 'Unknown', value: '1986-87' },
      titleDerivedStatus: 'soft_difference', titleDerivedValue: '1986-87 (detected in title)',
      rankingContribution: { awardedPoints: points, sources: ['title'], titleDerived: true } });
    expect(withMetadataFieldComparisons(metadata, projected).metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);
    expect(findMaterialMetadataConflicts(metadata, raw).some(conflict => conflict.field === 'year')).toBe(false);
    expect(raw).toEqual(original);
  });
  it.each(['1986-87', '1986/87', '1986–87', '1986—87', '1986 to 87', '1986-1987', '1986/1987'])('accepts the adjacent season %s when no Year aspect exists', season => {
    const metadata = target(), raw = cleanSeasonCandidate(season);
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual([]);
    expect(buildDeclaredIdentityReviews([raw], metadata)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')).toMatchObject({
      status: 'soft_difference', titleDerivedStatus: 'soft_difference',
    });
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year', source: 'title', awardedPoints: 10 }),
    ]));
  });
  it.each(['year', 'releaseYear', 'issueYear'])('uses the same season rule for target year alias %s', alias => {
    const metadata = buildVisualTargetMetadata({ title: '1987 O-Pee-Chee Hockey box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { [alias]: '1987', sport: 'Hockey', authentication: 'Yes', authenticationCompany: 'BBCE' } });
    const raw = cleanSeasonCandidate();
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual([]);
    expect(buildDeclaredIdentityReviews([raw], metadata)).toEqual([]);
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year', source: 'title', awardedPoints: 10 }),
    ]));
  });
  it.each(['single_card', 'set', 'unopened_product'])('preserves the season title witness when a %s original reports only the first endpoint', type => {
    const metadata = target(type), raw: Row = { ...cleanSeasonCandidate(), year: '1986' };
    const score = scoreFor(type)(raw, metadata);
    const points = type === 'unopened_product' ? 10 : 15;
    expect(score.awards.filter(award => award.field === 'year')).toEqual([
      expect.objectContaining({ source: 'title', awardedPoints: points, evidence: expect.arrayContaining([
        expect.objectContaining({ source: 'title', value: raw.title }),
      ]) }),
    ]);
    expect(withMetadataFieldComparisons(metadata, { ...raw, metadataScoreAwards: score.awards }).metadataFieldComparisons
      .find(row => row.fieldKey === 'year')).toMatchObject({ candidateValue: '1986', status: 'soft_difference',
        rankingContribution: { titleDerived: true, sources: ['title'], awardedPoints: points } });
  });
  it.each(['Hockey', 'Ice Hockey', 'NHL', 'Basketball', 'NBA'])('uses the same narrow %s sport equivalence for title-only season evidence', sport => {
    const metadata = target('unopened_product', sport), raw = cleanSeasonCandidate('1986-87', sport);
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')).toMatchObject({
      status: 'soft_difference', titleDerivedStatus: 'soft_difference',
    });
  });
  it('uses the Hockey target title and provider sport when the target sport field is absent', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 O-Pee-Chee Hockey box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1987', manufacturer: 'O-Pee-Chee', productFormat: 'Box' } });
    const raw = cleanSeasonCandidate();
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual([
      expect.objectContaining({ field: 'authenticationCompany', candidateValue: 'BBCE' }),
    ]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')).toMatchObject({
      status: 'soft_difference', titleDerivedStatus: 'soft_difference',
    });
    const withoutAuthentication = { ...raw, title: raw.title.replace('BBCE Sealed ', '') };
    expect(findMaterialMetadataConflicts(metadata, withoutAuthentication)).toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, withoutAuthentication).find(row => row.fieldKey === 'year')).toMatchObject({
      status: 'soft_difference', titleDerivedStatus: 'soft_difference',
    });
  });
  it.each(['1985-86', '1986-88', '1986'])('preserves genuine title-only year conflict %s', season => {
    const metadata = target(), raw = candidate(season);
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year' }),
    ]));
    expect(buildDeclaredIdentityReviews([raw], metadata)).not.toEqual([]);
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards.some(award => award.field === 'year')).toBe(false);
  });
  it('does not apply the season exception to explicit Baseball even when the title says Hockey', () => {
    const metadata = target('unopened_product', 'Baseball'), raw = candidate();
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year' }),
    ]));
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')?.status).not.toBe('soft_difference');
  });
  it('does not apply the Sports Card exception to another category', () => {
    expect(findMaterialMetadataConflicts(target('single_coin', 'Hockey', 'coins'), candidate())).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year' }),
    ]));
  });
  it.each([{ year: '1984' }, { itemDetails: { issueYear: '1984' } }, { normalizedStructuredMetadata: { year: '1984' } },
    { year: '1986', itemDetails: { releaseYear: '1984' } }])(
    'does not hide a separately declared outside-season original year: %j', patch => {
      const metadata = target(), raw = { ...candidate(), ...patch };
      expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
        expect.objectContaining({ field: 'year' }),
      ]));
      expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')?.status).toBe('different');
      expect(sportsCardUnopenedVisualScore(raw, metadata).awards.some(award => award.field === 'year')).toBe(false);
    });
  it('does not let a compatible first array observation hide a contrary second year', () => {
    const metadata = target(), raw = { ...candidate(), year: ['1986', '1984'] };
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year', candidateValue: '1984' }),
    ]));
    expect(buildDeclaredIdentityReviews([raw], metadata)).not.toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')?.status).toBe('different');
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards.some(award => award.field === 'year')).toBe(false);
  });
  it.each([{ year: '1984-85' }, { year: ['1986', '1984-85'] }, { year: '1986', itemDetails: { issueYear: '1984-85' } },
    { year: '1984/1985' }, { year: '1987-88' }])('preserves a contrary original season range: %j', patch => {
    const metadata = target(), raw = { ...candidate(), ...patch };
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'year' }),
    ]));
    expect(buildDeclaredIdentityReviews([raw], metadata)).not.toEqual([]);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')?.status).toBe('different');
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards.some(award => award.field === 'year')).toBe(false);
  });
  it.each(['auction ends 1987', 'certificate 1987', 'price $1987', 'serial 1987'])('does not turn unrelated numeric title evidence into a year award: %s', suffix => {
    const metadata = target(), raw = candidate();
    raw.title += ` ${suffix}`;
    expect(sportsCardUnopenedVisualScore(raw, metadata).awards.some(award => award.field === 'year')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, raw).find(row => row.fieldKey === 'year')?.status).toBe('different');
  });
  it('preserves a genuine manufacturer conflict independently of season compatibility', () => {
    const metadata = target(), raw = { title: '1986-87 Upper Deck Hockey Wax Box BBCE', itemDetails: { manufacturer: 'Upper Deck' } };
    expect(findMaterialMetadataConflicts(metadata, raw)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'manufacturer' }),
    ]));
    expect(buildDeclaredIdentityReviews([raw], metadata)).not.toEqual([]);
  });
});
