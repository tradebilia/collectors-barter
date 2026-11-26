import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Synthetic fixtures only: importing the real environment, DB or model is forbidden.
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-coin-redistribution-key', appId: 'offline-redistribution' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
vi.mock('./db', () => ({
  getDb: vi.fn(() => { throw new Error('DB forbidden'); }),
  requireDb: vi.fn(() => { throw new Error('DB forbidden'); }),
}));
import { invokeLLM } from './_core/llm';
import {
  buildVisualTargetMetadata, coinsSingleVisualScore, coinsSingleVisualCap, coinsSetVisualScore,
  buildMetadataFieldComparisons, withMetadataFieldComparisons, buildDeclaredIdentityReviews,
  prepareVisualSourceReviewOpportunity, filterVisualSourceCandidates,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import type { RankingAward } from '../shared/testAiRankingAwards';

const WEIGHTS = [
  ['year', 'yearDate', 20], ['denomination', 'denomination', 15], ['mintMark', 'mintMark', 15],
  ['variety', 'variety', 20], ['grade', 'numericGrade', 12], ['certificationCompany', 'gradingCompany', 8],
  ['designation', 'designationStrikeFinish', 5], ['composition', 'compositionMetal', 3],
  ['country', 'countryIssuingAuthority', 2],
] as const;
const SCREEN_DETAILS = {
  year: '1945', denomination: '50C', variety: 'Walking Liberty', country: 'US',
  grade: 'MS65', gradingCompany: 'PCGS', mintMark: 'S', composition: 'Silver',
};
const metadata = (details: Record<string, unknown> = SCREEN_DETAILS, title = '1945-S 50C PCGS MS65', category = 'coins', itemType = 'single_coin') =>
  buildVisualTargetMetadata({ title, category, itemType, fullItemDetails: details });
const screenshot = (patch: VisualSourceCandidate = {}): VisualSourceCandidate => ({
  title: '1945 Walking Liberty Half Dollar PCGS MS65', saleId: 'offline-1945-half-dollar',
  imageUrl: 'https://example.test/redistribution-candidate.jpg', price: 123, currency: 'USD',
  itemDetails: {
    series: 'Liberty Walking', denomination: '50C', year: '1945', composition: 'Silver',
    countryOfOrigin: 'US', mintLocation: 'Philadelphia',
  }, ...patch,
});
const FULL_DETAILS = { ...SCREEN_DETAILS, series: 'Walking Liberty Half Dollar', designation: 'Business Strike', isGraded: 'Yes' };
const fullTarget = () => metadata(FULL_DETAILS, '1945-S Walking Liberty Half Dollar PCGS MS65 Business Strike');
const fullCandidate = (patch: VisualSourceCandidate = {}): VisualSourceCandidate => screenshot({
  title: '1945-S Walking Liberty Half Dollar PCGS MS65 Business Strike', itemDetails: { ...FULL_DETAILS }, ...patch,
});
const model = vi.mocked(invokeLLM);
const field = (rows: MetadataFieldComparison[], key: string) => {
  const found = rows.filter(row => row.fieldKey === key);
  expect(found, `one canonical ${key} row`).toHaveLength(1);
  return found[0]!;
};
const total = (rows: MetadataFieldComparison[], key: 'potentialPoints' | 'awardedPoints') =>
  rows.reduce((sum, row) => sum + (row.rankingContribution?.[key] ?? 0), 0);
function pipeline(input = screenshot(), target = metadata()) {
  const before = structuredClone(input);
  const score = coinsSingleVisualScore(input, target);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards,
    metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown };
  const direct = buildMetadataFieldComparisons(target, scored);
  const listing = withMetadataFieldComparisons(target, { ...scored, metadataFieldComparisons: direct });
  expect(input).toEqual(before);
  return { score, direct, listing, rows: listing.metadataFieldComparisons };
}
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
function rendered(listing: { metadataFieldComparisons: MetadataFieldComparison[] }) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row =>
    [...row[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]!));
  expect(cells).toHaveLength(listing.metadataFieldComparisons.length);
  expect(cells.every(row => row.length === 8)).toBe(true);
  return { html, cells };
}
function renderedField(listing: { metadataFieldComparisons: MetadataFieldComparison[] }, key: string) {
  field(listing.metadataFieldComparisons, key);
  return rendered(listing).cells[listing.metadataFieldComparisons.findIndex(row => row.fieldKey === key)]!;
}
function accounting(rows: MetadataFieldComparison[], score: number, raw = false) {
  expect(total(rows, 'potentialPoints')).toBe(100);
  expect(total(rows, 'awardedPoints')).toBe(score);
  expect(rows.filter(row => (row.rankingContribution?.potentialPoints ?? 0) > 0).map(row => row.fieldKey).sort())
    .toEqual([...WEIGHTS.filter(([key]) => !(raw && ['grade', 'certificationCompany'].includes(key))).map(([key]) => key), ...(raw ? ['isGraded'] : [])].sort());
  for (const [key, component, points] of WEIGHTS) {
    expect(field(rows, key)).toMatchObject({ scoreComponent: component, rankingContribution: { potentialPoints: raw && ['grade', 'certificationCompany'].includes(key) ? 0 : points } });
  }
  expect(field(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(raw ? 20 : 0);
  for (const row of rows) expect(row.rankingContribution?.awardedPoints ?? 0, `${row.fieldKey} score <= potential`).toBeLessThanOrEqual(row.rankingContribution?.potentialPoints ?? 0);
  expect(field(rows, 'coinTitleSeriesType').rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0, matched: false });
  // Existing policy emits subtype only when a target/candidate Type is observed.
  const subtypes = rows.filter(row => row.fieldKey === 'coinSubtype');
  expect(subtypes.length).toBeLessThanOrEqual(1);
  for (const subtype of subtypes) {
    expect(subtype.rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0, matched: false });
  }
  const awards = rows.flatMap(row => row.rankingContribution?.awards ?? []);
  expect(awards.some(award => award.field === 'coinTitleSeriesType')).toBe(false);
  expect(new Set(awards.map(award => `${award.field}|${award.source}|${award.awardedPoints}`)).size).toBe(awards.length);
}
function noCorePoints(score: ReturnType<typeof coinsSingleVisualScore>) {
  expect(score.awards.some(award => award.field === 'coinTitleSeriesType')).toBe(false);
  expect(score.matched).not.toContain('coinTitleSeriesType');
  expect(score.awards.reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(score.score);
}
beforeEach(() => {
  model.mockReset();
  model.mockImplementation(async () => { throw new Error('Unexpected model call'); });
  vi.stubGlobal('fetch', () => { throw new Error('Network forbidden'); });
});

describe('SingleCoin redistribution: scorer → builder → projector → actual table SSR', () => {
  it('reproduces the screenshot-shaped controlled 78 without inferring issuing country or mint', () => {
    const { score, direct, listing } = pipeline();
    expect(score.score).toBe(78);
    expect(score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['yearDate', 20], ['denomination', 15], ['variety', 20], ['numericGrade', 12], ['gradingCompany', 8], ['compositionMetal', 3],
    ]);
    noCorePoints(score);
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      accounting(rows, 78);
      for (const key of ['mintMark', 'country']) expect(field(rows, key)).toMatchObject({
        candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown',
        rankingContribution: { awardedPoints: 0, structured: false, titleDerived: false },
      });
      expect(field(rows, 'variety')).toMatchObject({ targetValue: 'Walking Liberty', candidateValue: 'Liberty Walking', status: 'match',
        rankingContribution: { awardedPoints: 20, structured: true, titleDerived: false } });
      // A sparse target title need not become a newly invented full core identity.
      expect(field(rows, 'coinTitleSeriesType').status).not.toBe('different');
      for (const key of ['countryOfOrigin', 'mintLocation']) expect(field(rows, key).rankingContribution)
        .toMatchObject({ potentialPoints: 0, awardedPoints: 0 });
    }
    const { html, cells } = rendered(listing);
    expect(html).toContain('potential 100/100');
    expect(html).toContain('data-ranking-score-total="true">78<');
    expect(html).not.toContain('reported 78');
    expect(cells.reduce((sum, row) => sum + Number(plain(row[6]!)), 0)).toBe(78);
    expect(renderedField(listing, 'variety')[2]).toContain('bg-cyan');
    expect(renderedField(listing, 'variety')[4]).not.toContain('bg-violet');
    for (const key of ['mintMark', 'country', 'coinTitleSeriesType']) {
      expect(renderedField(listing, key)[2]).not.toContain('bg-cyan');
      expect(renderedField(listing, key)[4]).not.toContain('bg-violet');
    }
    expect(findMaterialMetadataConflicts(metadata(), screenshot())).toEqual([]);
    expect(buildDeclaredIdentityReviews([screenshot()], metadata())).toEqual([]);
    expect((listing as VisualSourceCandidate).valuationEligible).not.toBe(true);
    expect(listing.visualExecution).toBeUndefined();
    expect(model).not.toHaveBeenCalled();
  });

  it('has exactly nine weighted rows totaling 100, while supported core and subtype remain informational MATCH', () => {
    const target = metadata(FULL_DETAILS, '1945-S Walking Liberty Half Dollar Type 2 PCGS MS65 Business Strike');
    const { score, direct, listing } = pipeline(fullCandidate({ title: '1945-S Walking Liberty Half Dollar Type II PCGS MS65 Business Strike' }), target);
    expect(score.score).toBe(100); noCorePoints(score);
    expect(score.awards.map(award => [award.field, award.awardedPoints])).toEqual(WEIGHTS.map(([, component, points]) => [component, points]));
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      accounting(rows, 100);
      expect(field(rows, 'coinTitleSeriesType').status).toBe('match');
      expect(field(rows, 'coinSubtype').status).toBe('match');
    }
    for (const [key, , points] of WEIGHTS) expect(renderedField(listing, key).map(plain).slice(5)).toEqual([String(points), String(points), 'match']);
    for (const key of ['coinTitleSeriesType', 'coinSubtype']) expect(renderedField(listing, key).map(plain).slice(5)).toEqual(['0', '0', 'match']);
    expect(rendered(listing).html).toContain('data-ranking-score-total="true">100<');
  });

  it.each([false, true])('refreshes old core20 and old weights, including reversed stale rows=%s, without changing authority or rank bindings', reverse => {
    const { score, listing } = pipeline();
    const oldPoints: Record<string, number> = { yearDate: 15, variety: 10 };
    const awards: RankingAward[] = [
      { field: 'coinTitleSeriesType', awardedPoints: 20, source: 'structured', evidence: [{ field: 'series', source: 'structured', value: 'Liberty Walking' }] },
      ...score.awards.map(award => ({ ...award, awardedPoints: oldPoints[award.field] ?? award.awardedPoints })),
    ];
    const staleRows = listing.metadataFieldComparisons.map(row => ({ ...row, rankingContribution: {
      ...row.rankingContribution!, potentialPoints: row.fieldKey === 'coinTitleSeriesType' ? 20 : row.fieldKey === 'year' ? 15 : row.fieldKey === 'mintMark' || row.fieldKey === 'variety' ? 10 : row.rankingContribution!.potentialPoints,
      awardedPoints: row.fieldKey === 'coinTitleSeriesType' ? 20 : row.fieldKey === 'year' ? 15 : row.fieldKey === 'variety' ? 10 : row.rankingContribution!.awardedPoints,
    } }));
    const input = { ...screenshot(), metadataMatchScore: 83, metadataScoreAwards: awards, metadataMatchReasons: ['coinTitleSeriesType', 'saved'],
      metadataUnknownFields: ['saved-unknown'], metadataFieldComparisons: reverse ? staleRows.reverse() : staleRows,
      metadataMatchRank: 7, metadataRanking: { populationId: 'synthetic-bound-population', sourceId: 'synthetic-source',
        occurrenceKey: 'synthetic-occurrence', ordinal: 0, populationSize: 1, scorerRole: 'exact_comparable' as const, score: 83, rank: 7 },
      ranking: { score: 83, rank: 7 }, rawMetadata: { providerNote: 'unchanged raw payload' },
      visualReviewStatus: 'not_reviewed', evidenceDisposition: 'context_only', valuationEligible: false,
    };
    const before = structuredClone(input);
    const direct = buildMetadataFieldComparisons(metadata(), input);
    expect(field(direct, 'coinTitleSeriesType').rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0, matched: false });
    expect(direct.flatMap(row => row.rankingContribution?.awards ?? []).some(award => award.field === 'coinTitleSeriesType')).toBe(false);
    const output = withMetadataFieldComparisons(metadata(), input);
    expect(input).toEqual(before);
    expect(output.metadataMatchScore).toBe(78);
    expect(output.metadataScoreAwards).toEqual(score.awards);
    expect(output.metadataMatchReasons).toEqual(score.matched);
    expect(output.metadataUnknownFields).toEqual(score.unknown);
    accounting(output.metadataFieldComparisons, 78);
    for (const key of ['metadataRanking', 'ranking', 'rawMetadata', 'metadataMatchRank', 'visualReviewStatus', 'evidenceDisposition', 'valuationEligible'] as const) expect(output[key]).toEqual(input[key]);
    expect(withMetadataFieldComparisons(metadata(), output)).toEqual(output);
    expect(rendered(output).html).toContain('data-ranking-score-total="true">78<');
    expect(model).not.toHaveBeenCalled();
  });

  it('preserves raw IsGraded20 instead of also awarding Grade12/Company8, even under the 40-row cap', () => {
    const extras = Object.fromEntries(Array.from({ length: 45 }, (_, index) => [`providerNote${index}`, `offline-${index}`]));
    const details = { ...FULL_DETAILS, ...extras, grade: 'Raw', gradingCompany: 'None', isGraded: 'No' };
    const target = metadata(details, '1945-S Walking Liberty Half Dollar raw Business Strike');
    const { score, direct, listing } = pipeline(fullCandidate({ title: '1945-S Walking Liberty Half Dollar raw Business Strike', itemDetails: details }), target);
    expect(score.score).toBe(100); noCorePoints(score);
    expect(score.awards.find(award => award.field === 'isGraded')).toMatchObject({ awardedPoints: 20 });
    expect(score.awards.some(award => ['numericGrade', 'gradingCompany'].includes(award.field))).toBe(false);
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(rows).toHaveLength(40); accounting(rows, 100, true);
      expect(field(rows, 'isGraded').rankingContribution).toMatchObject({ potentialPoints: 20, awardedPoints: 20 });
      expect(field(rows, 'grade').rankingContribution?.awardedPoints).toBe(0);
      expect(field(rows, 'certificationCompany').rankingContribution?.awardedPoints).toBe(0);
    }
    expect(rendered(listing).cells.reduce((sum, row) => sum + Number(plain(row[6]!)), 0)).toBe(100);
  });
});

describe('one complete Walking Liberty ↔ Liberty Walking alias; no arbitrary word sorting', () => {
  it.each([
    ['Walking Liberty', 'Liberty Walking', 'structured'], ['Liberty Walking', 'Walking Liberty', 'structured'],
    ['Walking Liberty', 'Liberty Walking', 'title'], ['Liberty Walking', 'Walking Liberty', 'title'],
  ] as const)('matches target %s to candidate %s using only the selected %s witness', (targetName, candidateName, source) => {
    const target = metadata({ ...SCREEN_DETAILS, series: `${targetName} Half Dollar`, variety: targetName }, `1945 ${targetName} Half Dollar PCGS MS65`);
    const input = screenshot({ title: `1945 ${candidateName} Half Dollar PCGS MS65`,
      itemDetails: source === 'title' ? { year: '1945', denomination: '50C', composition: 'Silver' }
        : { year: '1945', denomination: '50C', composition: 'Silver', series: candidateName } });
    const { score, direct, listing } = pipeline(input, target);
    expect(score.score).toBe(78); noCorePoints(score);
    expect(score.awards.find(award => award.field === 'variety')).toMatchObject({ source, awardedPoints: 20 });
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      accounting(rows, 78);
      expect(field(rows, 'variety')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 20, structured: source === 'structured', titleDerived: source === 'title' } });
      expect(field(rows, 'coinTitleSeriesType').status).toBe('match');
    }
    const cells = renderedField(listing, 'variety');
    expect(cells[2].includes('bg-cyan')).toBe(source === 'structured');
    expect(cells[4].includes('bg-violet')).toBe(source === 'title');
    expect(findMaterialMetadataConflicts(target, input)).toEqual([]);
    expect(buildDeclaredIdentityReviews([input], target)).toEqual([]);
  });

  it('does not generalize the alias to reversed arbitrary series/variety words', () => {
    const target = metadata({ year: '1945', denomination: 'Dollar', series: 'Festival Dragon', variety: 'Festival Dragon' }, '1945 Festival Dragon Dollar');
    const input = screenshot({ title: '1945 Dragon Festival Dollar', itemDetails: { year: '1945', denomination: 'Dollar', series: 'Dragon Festival', variety: 'Dragon Festival' } });
    const { score, rows, listing } = pipeline(input, target);
    expect(score.awards.some(award => award.field === 'variety')).toBe(false);
    expect(field(rows, 'variety').status).toBe('different');
    expect(field(rows, 'coinTitleSeriesType').status).toBe('different');
    expect(findMaterialMetadataConflicts(target, input).length).toBeGreaterThan(0);
    expect(buildDeclaredIdentityReviews([input], target)).toHaveLength(1);
    expect(plain(renderedField(listing, 'variety')[7]!)).toBe('different');
  });

  it.each(['Liberty Walking VAM 2', 'Liberty Walking Type 1', 'Liberty Walking Memorial'])('does not award the complete-series alias to modified structured value %s', series => {
    const target = metadata({ variety: 'Walking Liberty', denomination: '50C', country: 'US' }, 'Walking Liberty Half Dollar');
    const input = screenshot({ title: 'Collector item', itemDetails: { variety: series, denomination: '50C' } });
    const { score, rows, listing } = pipeline(input, target);
    expect(score.awards.some(award => award.field === 'variety')).toBe(false);
    expect(field(rows, 'variety')).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
    expect(renderedField(listing, 'variety')[2]).not.toContain('bg-cyan');
  });

  it('does not turn a negated title-only alias into affirmative Variety evidence', () => {
    const target = metadata({ variety: 'Walking Liberty', denomination: '50C', country: 'US' }, 'Walking Liberty Half Dollar');
    const input = screenshot({ title: '1945 Half Dollar, not Liberty Walking', itemDetails: { denomination: '50C' } });
    const { score, rows, listing } = pipeline(input, target);
    expect(score.awards.some(award => award.field === 'variety')).toBe(false);
    // Independent legacy title hints are not a selected affirmative scoring witness.
    expect(field(rows, 'variety').rankingContribution).toMatchObject({ awardedPoints: 0, titleDerived: false });
    expect(renderedField(listing, 'variety')[4]).not.toContain('bg-violet');
    expect(findMaterialMetadataConflicts(target, input)).toEqual([]);
    expect(buildDeclaredIdentityReviews([input], target)).toEqual([]);
  });

  it.each([
    ['different VAM', 'Walking Liberty Half Dollar VAM 1A', 'Liberty Walking Half Dollar VAM 2A'],
    ['different FS', 'Walking Liberty Half Dollar FS-101', 'Liberty Walking Half Dollar FS-102'],
    ['different Type', 'Walking Liberty Half Dollar Type 2', 'Liberty Walking Half Dollar Type 1'],
    ['different material', 'Walking Liberty Half Dollar Silver', 'Liberty Walking Half Dollar Bronze'],
    ['different strike', 'Walking Liberty Half Dollar Business Strike', 'Liberty Walking Half Dollar Proof'],
    ['Standing Liberty is another family', 'Walking Liberty Half Dollar', 'Standing Liberty Half Dollar'],
  ] as const)('preserves %s despite the informational zero-point core', (_label, targetSeries, candidateSeries) => {
    const target = metadata({ denomination: '50C', series: targetSeries, variety: targetSeries, country: 'US' }, `1945 ${targetSeries}`);
    const input = screenshot({ title: `1945 ${candidateSeries}`, itemDetails: { denomination: '50C', series: candidateSeries, variety: candidateSeries } });
    const { score, direct, listing } = pipeline(input, target); noCorePoints(score);
    for (const rows of [direct, listing.metadataFieldComparisons]) expect(field(rows, 'coinTitleSeriesType')).toMatchObject({ status: 'different', rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
    expect(plain(renderedField(listing, 'coinTitleSeriesType')[7]!)).toBe('different');
    expect(findMaterialMetadataConflicts(target, input).length).toBeGreaterThan(0);
    expect(buildDeclaredIdentityReviews([input], target)).toHaveLength(1);
  });

  it.each([
    ['raw contrary family', { rawMetadata: { series: 'Standing Liberty Half Dollar' } }],
    ['raw contrary denomination', { rawMetadata: { denomination: 'Quarter' } }],
    ['matching Type II title with raw Type 1', { title: '1945 Walking Liberty Half Dollar Type II PCGS MS65', rawMetadata: { subtype: 'Type 1' } }],
    ['preferred matching series with contrary accepted alias', { itemDetails: { ...FULL_DETAILS, coinSeries: 'Standing Liberty Half Dollar' } }],
  ] as const)('does not let matching preferred evidence hide %s', (_label, patch) => {
    const target = metadata(FULL_DETAILS, '1945-S Walking Liberty Half Dollar Type 2 PCGS MS65 Business Strike');
    const input = fullCandidate(patch);
    const { score, rows } = pipeline(input, target); noCorePoints(score);
    expect(field(rows, 'coinTitleSeriesType').status).toBe('different');
    expect(findMaterialMetadataConflicts(target, input).length).toBeGreaterThan(0);
    expect(buildDeclaredIdentityReviews([input], target)).toHaveLength(1);
  });
});

describe('explicit non-series Variety evidence is not shadowed by a series alias', () => {
  const cases = ['VAM 2', 'doubled die', 'overdate'].flatMap(variety =>
    ['Walking Liberty', 'Liberty Walking'].flatMap(spelling =>
      ['title', 'structured'].map(source => [variety, spelling, source] as const)));
  it.each(cases)('retains %s with series %s and %s award evidence', (variety, spelling, source) => {
    const target = metadata({ year: '1945', country: 'US', denomination: 'Half Dollar',
      series: 'Walking Liberty', variety, grade: 'MS65', gradingCompany: 'PCGS', isGraded: 'Yes' },
    `1945 Walking Liberty Half Dollar ${variety} PCGS MS65`);
    const input = screenshot({ title: `1945 ${spelling} Half Dollar ${variety} PCGS MS65`,
      itemDetails: source === 'structured' ? { variety } : {} });
    const { score, direct, listing } = pipeline(input, target);
    expect(score.score).toBe(75);
    expect(score.awards.find(award => award.field === 'variety')).toEqual({ field: 'variety', source,
      awardedPoints: 20, evidence: [{ field: 'variety', source, value: variety }] });
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      accounting(rows, 75);
      expect(field(rows, 'variety')).toMatchObject({ titleDerivedValue: `${variety} (detected in title)`,
        titleDerivedStatus: 'match', status: 'match', rankingContribution: { awardedPoints: 20,
          structured: source === 'structured', titleDerived: source === 'title' } });
    }
    expect(findMaterialMetadataConflicts(target, input)).toEqual([]);
    expect(buildDeclaredIdentityReviews([input], target)).toEqual([]);
    const prepared = prepareVisualSourceReviewOpportunity({ targetMetadata: target, listings: [input] });
    expect(prepared.minimumMetadataScore).toBe(60);
    expect(prepared.selectedCandidates).toHaveLength(1);
    expect(model).not.toHaveBeenCalled();
  });
});

describe('real preparation and visual filter: unchanged min60, caps and first-match finality', () => {
  it('keeps all existing cap boundaries, including 59/60, 79/80 and 89/90', () => {
    for (const [score, cap] of [[0, 0], [59, 0], [60, 4], [69, 4], [70, 4], [79, 4], [80, 6], [89, 6], [90, 8], [100, 8]]) expect(coinsSingleVisualCap(score!)).toBe(cap);
  });

  it('actually holds a scored59 candidate and selects scored60 without model dispatch', () => {
    const target = fullTarget();
    const at59 = fullCandidate({ title: 'Collector item', itemDetails: { year: '1945', variety: 'Walking Liberty', grade: 'MS65', designation: 'Business Strike', country: 'US' } });
    const at60 = fullCandidate({ title: 'Collector item', saleId: 'offline-boundary-60', itemDetails: { year: '1945', denomination: '50C', variety: 'Walking Liberty', designation: 'Business Strike' } });
    expect(coinsSingleVisualScore(at59, target).score).toBe(59);
    expect(coinsSingleVisualScore(at60, target).score).toBe(60);
    const prepared = prepareVisualSourceReviewOpportunity({ targetMetadata: target, listings: [at59, at60] });
    expect(prepared).toMatchObject({ supported: true, minimumMetadataScore: 60, cap: 4, eligibleCount: 1 });
    expect(prepared.selectedCandidates.map(candidate => candidate.candidateIndex)).toEqual([1]);
    expect(prepared.heldCandidates.find(candidate => candidate.candidateIndex === 0)?.reason).toMatch(/minimum.*60/i);
    expect(prepared.preparedListings.every(listing => listing.valuationEligible !== true)).toBe(true);
    expect(model).not.toHaveBeenCalled();
  });

  it.each([['controlled78', 78, 4], ['full100', 100, 8]] as const)('actually caps %s (score %d) at %d without losing held occurrences', (label, expectedScore, cap) => {
    const target = label === 'controlled78' ? metadata() : fullTarget();
    const candidates = Array.from({ length: cap + 1 }, (_, index) => (label === 'controlled78' ? screenshot : fullCandidate)({ saleId: `offline-cap-${index}`, imageUrl: `https://example.test/cap-${index}.jpg` }));
    const prepared = prepareVisualSourceReviewOpportunity({ targetMetadata: target, listings: candidates });
    expect(prepared).toMatchObject({ supported: true, cap, eligibleCount: cap, minimumMetadataScore: 60 });
    expect(prepared.selectedCandidates.every(candidate => candidate.item.metadataMatchScore === expectedScore)).toBe(true);
    expect(prepared.preparedListings).toHaveLength(cap + 1);
    expect(prepared.heldCandidates).toHaveLength(1);
    expect(prepared.heldCandidates[0]?.reason).toMatch(/cap reached/i);
    expect(model).not.toHaveBeenCalled();
  });

  it('actual screenshot-shaped first visual MATCH is final after exactly one synthetic model call', async () => {
    model.mockResolvedValue({ id: 'offline-coin-match', created: 0, model: 'synthetic-offline', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ reviews: [{ candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic fixture confirms the same coin and readable PCGS MS65 holder.', visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, mintMarkMatches: true, slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false } }] }) } }] });
    const result = await filterVisualSourceCandidates({ targetMetadata: metadata(), targetImageUrl: 'https://example.test/redistribution-target.jpg', listings: [screenshot()], sourceRole: 'marketplace', sourceLabel: 'Offline redistribution fixture', visualProvider: 'openai' });
    expect(model).toHaveBeenCalledTimes(1);
    const rows = [...result.listings, ...(result.contextListings ?? [])];
    expect(rows).toHaveLength(1);
    const listing = rows[0]!;
    expect(listing.metadataMatchScore).toBe(78);
    expect(listing.visualReviewStatus).toBe('match');
    expect(listing.visualExecution).toMatchObject({ state: 'completed', identity: { result: 'match', origin: 'visual' }, attempts: [{ ordinal: 1, stage: 'initial', outcome: 'usable_review' }] });
    expect(listing.visualExecution?.attempts).toHaveLength(1);
    expect(listing.visualAudit).toMatchObject({ finalPass: 'initial', retryStatus: 'not_needed' });
    const projected = withMetadataFieldComparisons(metadata(), listing);
    accounting(projected.metadataFieldComparisons, 78);
    expect(rendered(projected).html).toContain('data-ranking-score-total="true">78<');
    expect(field(projected.metadataFieldComparisons, 'mintMark').rankingContribution?.awardedPoints).toBe(0);
    expect(field(projected.metadataFieldComparisons, 'country').rankingContribution?.awardedPoints).toBe(0);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('zero core points never remove the actual hard identity hold or create a model call', async () => {
    const input = fullCandidate({ rawMetadata: { series: 'Standing Liberty Half Dollar' } });
    const result = await filterVisualSourceCandidates({ targetMetadata: fullTarget(), targetImageUrl: 'https://example.test/redistribution-target.jpg', listings: [input], sourceRole: 'marketplace', sourceLabel: 'Offline identity hold', visualProvider: 'openai' });
    expect(model).not.toHaveBeenCalled();
    const rows = [...result.listings, ...(result.contextListings ?? [])];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.visualExecution).toMatchObject({ hardExclusion: true, attempts: [] });
    expect(rows[0]?.visualReviewStatus).toBe('mismatch');
    expect(rows[0]?.valuationEligible).not.toBe(true);
  });
});

describe('redistribution is scoped to SingleCoin, not CoinSet or other category/type', () => {
  it('keeps CoinSet title score75, original weights, stale-award policy and renderer unchanged', () => {
    const title = '1950 United States Silver Mint Set';
    const target = metadata({ setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set', numberOfCoins: 5, originalPackagingIncluded: 'No' }, title, 'coins', 'coin_set');
    const input = { title, imageUrl: 'https://example.test/coin-set.jpg' };
    const score = coinsSetVisualScore(input, target);
    expect(score.score).toBe(75);
    expect(score.awards.map(award => [award.field, award.awardedPoints])).toEqual([['setNameSeries', 25], ['yearDate', 20], ['countryIssuingAuthority', 15], ['setType', 15]]);
    const old = { ...input, metadataMatchScore: 45, metadataScoreAwards: score.awards.slice(0, 2) };
    const listing = withMetadataFieldComparisons(target, old);
    expect(listing.metadataMatchScore).toBe(45);
    expect(listing.metadataScoreAwards).toEqual(old.metadataScoreAwards);
    expect(total(listing.metadataFieldComparisons, 'potentialPoints')).toBe(100);
    expect(total(listing.metadataFieldComparisons, 'awardedPoints')).toBe(45);
    expect(listing.metadataFieldComparisons.some(row => row.scoreComponent || ['coinTitleSeriesType', 'coinSubtype'].includes(row.fieldKey ?? ''))).toBe(false);
    expect(rendered(listing).html).toContain('data-ranking-score-total="true">45<');
  });

  it.each([['coins', 'paper_money'], ['coins', 'unknown'], ['coins', 'other'], ['paper_money', 'single_note']] as const)('does not refresh scores or inject SingleCoin rows for %s/%s', (category, itemType) => {
    const target = metadata({ year: '1945', country: 'United States' }, '1945 United States Note', category, itemType);
    const awards: RankingAward[] = [{ field: 'yearDate', source: 'title', awardedPoints: 15, evidence: [{ field: 'year', source: 'title', value: '1945' }] }];
    const input = { title: '1945 United States Note', metadataMatchScore: 15, metadataScoreAwards: awards };
    const listing = withMetadataFieldComparisons(target, input);
    expect(listing.metadataMatchScore).toBe(15);
    expect(listing.metadataScoreAwards).toBe(awards);
    // Generic Coins historically can expose a core row, but not the scoped marker/subtype policy.
    expect(listing.metadataFieldComparisons.some(row => row.scoreComponent || row.fieldKey === 'coinSubtype')).toBe(false);
    if (category === 'coins') {
      // These non-Single types historically use an old comparison fallback.
      // The approved redistribution must not silently revise that policy.
      expect(total(listing.metadataFieldComparisons, 'potentialPoints')).toBe(100);
      expect(field(listing.metadataFieldComparisons, 'coinTitleSeriesType').rankingContribution?.potentialPoints).toBe(20);
      expect(field(listing.metadataFieldComparisons, 'mintMark').rankingContribution?.potentialPoints).toBe(10);
      expect(field(listing.metadataFieldComparisons, 'variety').rankingContribution?.potentialPoints).toBe(10);
      expect(listing.metadataFieldComparisons.filter(row => ['year', 'yearDate'].includes(row.fieldKey ?? ''))
        .reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(15);
    }
    expect(model).not.toHaveBeenCalled();
  });

  it('keeps the genuinely empty legacy Coins type in scope, distinct from explicit unknown/other', () => {
    const target = metadata(SCREEN_DETAILS, '1945-S 50C PCGS MS65', 'coins', '').replace('itemType=unknown;', 'itemType=;');
    const { score, rows } = pipeline(screenshot(), target);
    expect(score.score).toBe(78); accounting(rows, 78); noCorePoints(score);
  });
});
