import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// These tests exercise deterministic code only. No real environment, model or DB.
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'single-coin-display-synthetic-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('LLM forbidden in single-coin display tests'); }) }));
vi.mock('./db', () => ({
  getDb: vi.fn(() => { throw new Error('DB forbidden in single-coin display tests'); }),
  requireDb: vi.fn(() => { throw new Error('DB forbidden in single-coin display tests'); }),
}));

import {
  buildVisualTargetMetadata, coinsSingleVisualScore, coinsSingleVisualCap, coinsSetVisualScore,
  buildMetadataFieldComparisons, withMetadataFieldComparisons,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

// Public row identifiers are deliberately distinct from scorer VALUE aliases.
const MODEL = [
  ['year', 'yearDate', 20, '1903'],
  ['composition', 'compositionMetal', 3, 'Silver'],
  ['country', 'countryIssuingAuthority', 2, 'United States'],
  ['grade', 'numericGrade', 12, 'MS63'],
  ['designation', 'designationStrikeFinish', 5, 'First Strike'],
  ['certificationCompany', 'gradingCompany', 8, 'PCGS'],
  ['denomination', 'denomination', 15, '1 Dollar'],
  ['mintMark', 'mintMark', 15, 'S'],
  ['variety', 'variety', 20, 'Morgan'],
  ['coinTitleSeriesType', 'coinTitleSeriesType', 0, 'Morgan Dollar'],
] as const;
const GRADED_TITLE = '1903-S Morgan Silver Dollar PCGS MS63 First Strike';
const GRADED_DETAILS = {
  series: 'Morgan Dollar', year: '1903', denomination: '1 Dollar', mintMark: 'S',
  variety: 'Morgan', designation: 'First Strike', composition: 'Silver', country: 'United States',
  grade: 'MS63', certificationCompany: 'PCGS', isGraded: 'Yes',
};
const SCREEN_TITLE = '1886 Indian Head Bronze 1c';
const SCREEN_DETAILS = {
  year: '1886', composition: 'Bronze', denomination: '1c', country: 'US', variety: 'Indian Head',
  grade: 'Raw', isGraded: 'No',
};
const target = (details: Record<string, unknown> = GRADED_DETAILS, title = GRADED_TITLE) =>
  buildVisualTargetMetadata({ title, category: 'coins', itemType: 'single_coin', fullItemDetails: details });
const screenTarget = () => target(SCREEN_DETAILS, SCREEN_TITLE);
const candidate = (overrides: Record<string, unknown> = {}): VisualSourceCandidate => ({
  title: GRADED_TITLE, imageUrl: 'https://example.test/synthetic-coin.jpg', price: 123,
  currency: 'USD', endedAt: '2026-11-18', itemDetails: { ...GRADED_DETAILS }, ...overrides,
});
function pipeline(input = candidate(), metadata = target()) {
  const score = coinsSingleVisualScore(input, metadata);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
  const direct = buildMetadataFieldComparisons(metadata, scored);
  const listing = withMetadataFieldComparisons(metadata, { ...scored, metadataFieldComparisons: direct });
  return { score, scored, direct, listing, rows: listing.metadataFieldComparisons };
}
function one(rows: MetadataFieldComparison[], key: string): MetadataFieldComparison {
  const found = rows.filter(row => row.fieldKey === key);
  expect(found, `exactly one canonical ${key} row`).toHaveLength(1);
  return found[0]!;
}
const potentialTotal = (rows: MetadataFieldComparison[]) => rows.reduce((n, row) => n + (row.rankingContribution?.potentialPoints ?? 0), 0);
const awardedTotal = (rows: MetadataFieldComparison[]) => rows.reduce((n, row) => n + (row.rankingContribution?.awardedPoints ?? 0), 0);
function rendered(listing: Record<string, unknown>) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row =>
    [...row[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]!));
  return { html, cells };
}
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
function renderedField(listing: { metadataFieldComparisons: MetadataFieldComparison[] }, key: string) {
  one(listing.metadataFieldComparisons, key);
  const index = listing.metadataFieldComparisons.findIndex(row => row.fieldKey === key);
  const cells = rendered(listing).cells[index]!;
  expect(cells).toHaveLength(8);
  return cells;
}
function expectAccounting(rows: MetadataFieldComparison[], score: number, raw = false) {
  expect(potentialTotal(rows)).toBe(100);
  expect(awardedTotal(rows)).toBe(score);
  expect(rows.filter(row => (row.rankingContribution?.potentialPoints ?? 0) > 0).map(row => row.fieldKey).sort())
    .toEqual([...MODEL.filter(([key, , points]) => points > 0 && !(raw && ['grade', 'certificationCompany'].includes(key))).map(([key]) => key), ...(raw ? ['isGraded'] : [])].sort());
  for (const [key, component, points] of MODEL) {
    expect(one(rows, key)).toMatchObject({ scoreComponent: component, rankingContribution: { potentialPoints: raw && ['grade', 'certificationCompany'].includes(key) ? 0 : points } });
  }
  expect(one(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(raw ? 20 : 0);
  for (const row of rows) expect(row.rankingContribution?.awardedPoints ?? 0, `${row.fieldKey} score <= potential`).toBeLessThanOrEqual(row.rankingContribution?.potentialPoints ?? 0);
  const awards = rows.flatMap(row => row.rankingContribution?.awards ?? []);
  expect(new Set(awards.map(award => `${award.field}|${award.source}|${award.awardedPoints}`)).size).toBe(awards.length);
}

// Each expanded it.each entry is a focused regression case.
describe('Coins / single_coin actual scorer → canonical comparison → actual SSR', () => {
  it.each(['structured', 'title'] as const)('fixes the 1886/Bronze screenshot with %s evidence, without changing the score', source => {
    const input = source === 'structured'
      ? candidate({ title: 'Collector item', itemDetails: { ...SCREEN_DETAILS } })
      : candidate({ title: `${SCREEN_TITLE} US raw`, itemDetails: {} });
    const { score, direct, listing } = pipeline(input, screenTarget());
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expectAccounting(rows, score.score, true);
      expect(one(rows, 'year')).toMatchObject({ targetValue: '1886', status: 'match',
        rankingContribution: { potentialPoints: 20, awardedPoints: 20, structured: source === 'structured', titleDerived: source === 'title' } });
      expect(one(rows, 'composition')).toMatchObject({ targetValue: 'Bronze', status: 'match',
        rankingContribution: { potentialPoints: 3, awardedPoints: 3, structured: source === 'structured', titleDerived: source === 'title' } });
      for (const key of ['yearDate', 'compositionMetal']) expect(rows.some(row => row.fieldKey === key)).toBe(false);
      for (const [key, value] of [['year', '1886'], ['composition', 'Bronze']] as const) {
        const compared = one(rows, key);
        expect(source === 'structured' ? compared.candidateValue : compared.titleDerivedValue).toContain(value);
        expect(compared.rankingContribution?.scoringEvidence?.[0]?.evidence).toEqual([
          { field: key, source, value },
        ]);
      }
    }
    const yearCells = renderedField(listing, 'year');
    const metalCells = renderedField(listing, 'composition');
    expect(yearCells.map(plain).slice(5)).toEqual(['20', '20', 'match']);
    expect(metalCells.map(plain).slice(5)).toEqual(['3', '3', 'match']);
    expect(plain(yearCells[1]!)).toBe('1886');
    expect(plain(metalCells[1]!)).toBe('Bronze');
    const { html } = rendered(listing);
    expect(html).not.toContain('Year Date');
    expect(html).not.toContain('Composition Metal');
    expect(html).toContain('potential 100/100');
    expect(html).toContain(`data-ranking-score-total="true">${score.score}<`);
    expect(listing.metadataMatchScore).toBe(score.score);
    expect(listing.metadataScoreAwards).toEqual(score.awards);
  });

  it.each(MODEL)('attaches the approved %s component weight and actual award to one populated row', (key, component, points, value) => {
    const { score, direct, listing } = pipeline();
    expect(score.score).toBe(100);
    if (points) expect(score.awards.find(award => award.field === component)?.awardedPoints).toBe(points);
    else expect(score.awards.find(award => award.field === component)).toBeUndefined();
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(one(rows, key)).toMatchObject({ targetValue: value, status: 'match', scoreComponent: component,
        rankingContribution: { potentialPoints: points, awardedPoints: points } });
    }
    const cells = renderedField(listing, key);
    expect(cells.map(plain).slice(5)).toEqual([String(points), String(points), 'match']);
    expect(plain(cells[1]!)).toBe(value);
  });

  it('shows nine scored components plus informational core, total potential 100, and each actual award exactly once', () => {
    const { score, direct, listing } = pipeline(candidate({ itemDetails: {
      ...GRADED_DETAILS, releaseYear: '1903', publicationYear: '1903', manufactureYear: '1903',
    } }));
    expect(score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['yearDate', 20], ['denomination', 15], ['mintMark', 15], ['variety', 20],
      ['numericGrade', 12], ['gradingCompany', 8], ['designationStrikeFinish', 5], ['compositionMetal', 3], ['countryIssuingAuthority', 2],
    ]);
    for (const rows of [direct, listing.metadataFieldComparisons]) expectAccounting(rows, 100);
    for (const extra of listing.metadataFieldComparisons.filter(row => ['releaseYear', 'publicationYear', 'manufactureYear'].includes(row.fieldKey ?? ''))) {
      expect(extra.rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0, matched: false, awards: [] });
    }
    expect(one(listing.metadataFieldComparisons, 'manufactureYear').rankingContribution?.awardedPoints).toBe(0);
    const { html, cells } = rendered(listing);
    expect(cells.reduce((n, row) => n + Number(plain(row[6]!)), 0)).toBe(score.score);
    expect(html).toContain('potential 100/100');
    expect(html).toContain('data-ranking-score-total="true">100<');
    expect(html).not.toContain('reported 100');
    for (const alias of ['yearDate', 'compositionMetal', 'countryIssuingAuthority', 'numericGrade', 'designationStrikeFinish', 'gradingCompany', 'coinDenomination']) {
      expect(listing.metadataFieldComparisons.some(row => row.fieldKey === alias)).toBe(false);
    }
  });

  it('keeps core identity informational and distinct from Variety20 with a real structured series witness', () => {
    const { score, rows, listing } = pipeline();
    expect(score.awards.find(award => award.field === 'coinTitleSeriesType')).toBeUndefined();
    expect(score.matched).not.toContain('coinTitleSeriesType');
    expect(score.unknown).not.toContain('coinTitleSeriesType');
    const identity = one(rows, 'coinTitleSeriesType');
    expect(identity).toMatchObject({ targetValue: 'Morgan Dollar', status: 'match',
      rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false,
        awards: [], sources: [], scoringEvidence: [] } });
    expect(one(rows, 'variety')).toMatchObject({ targetValue: 'Morgan', candidateValue: 'Morgan', rankingContribution: { potentialPoints: 20, awardedPoints: 20 } });
    const cells = renderedField(listing, 'coinTitleSeriesType');
    expect(cells[2]).not.toContain('bg-cyan');
    expect(cells[4]).not.toContain('bg-violet');
    expect(cells.map(plain).slice(5)).toEqual(['0', '0', 'match']);
  });

  it('uses the actual fallback target title for informational core, never the separate Variety value', () => {
    const { score, rows, listing } = pipeline(candidate({ title: `${SCREEN_TITLE} US raw`, itemDetails: {} }), screenTarget());
    expect(score.awards.find(award => award.field === 'coinTitleSeriesType')).toBeUndefined();
    expect(one(rows, 'coinTitleSeriesType').targetValue).toBe(SCREEN_TITLE);
    expect(one(rows, 'variety').targetValue).toBe('Indian Head');
    expect(one(rows, 'coinTitleSeriesType')).toMatchObject({ status: 'match',
      rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    const cells = renderedField(listing, 'coinTitleSeriesType');
    expect(cells[2]).not.toContain('bg-cyan');
    expect(cells[4]).not.toContain('bg-violet');
  });

  it('reads meaningful accepted provider aliases behind Unknown primaries, without duplicate or fabricated source rows', () => {
    const input = candidate({ title: 'Collector item', itemDetails: {
      series: 'Morgan Dollar', year: 'Unknown', issueYear: '1903', denomination: 'Unknown', coinDenomination: '1 Dollar',
      mintMark: 'Unknown', mint: 'S', variety: 'Unknown', varietyName: 'Morgan', grade: 'Unknown', numericGrade: 'MS63',
      certificationCompany: 'Unknown', gradingCompany: 'PCGS', designation: 'Unknown', finish: 'First Strike',
      composition: 'Unknown', metal: 'Silver', country: 'Unknown', issuingCountry: 'United States', isGraded: 'Yes',
    } });
    const { score, rows, listing } = pipeline(input);
    expect(score.score).toBe(100);
    expectAccounting(rows, 100);
    for (const [key, , , value] of MODEL.filter(([key]) => key !== 'coinTitleSeriesType')) {
      expect(one(rows, key)).toMatchObject({ candidateValue: value, titleDerivedValue: 'Unknown', status: 'match',
        rankingContribution: { structured: true, titleDerived: false } });
      expect(renderedField(listing, key)[2]).toContain('bg-cyan');
    }
  });

  it.each([
    ['yearDate', 'year', '1886'], ['compositionMetal', 'composition', 'Bronze'],
    ['countryIssuingAuthority', 'country', 'US'], ['designationStrikeFinish', 'designation', 'Proof'],
  ] as const)('treats %s as a row identifier, NOT a newly authorized scorer value', (alias, key, value) => {
    const realTarget = target({ [key]: value }, 'Target collectible');
    const input = candidate({ title: 'Collector item', itemDetails: { [alias]: value } });
    const { score, rows, listing } = pipeline(input, realTarget);
    expect(score.awards.some(award => award.field === MODEL.find(([field]) => field === key)?.[1])).toBe(false);
    expect(one(rows, key)).toMatchObject({ targetValue: value, candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown',
      rankingContribution: { awardedPoints: 0, structured: false, titleDerived: false } });
    expect(plain(renderedField(listing, key)[7]!)).toBe('unknown');
    const identifierOnlyTarget = target({ [alias]: value }, 'Target collectible');
    const reversed = pipeline(candidate({ title: 'Collector item', itemDetails: { [key]: value } }), identifierOnlyTarget);
    expect(one(reversed.rows, key)).toMatchObject({ targetValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
  });

  it.each([
    ['countryOfOrigin', 'country', 'US'], ['mintLocation', 'mintMark', 'S'], ['strikeType', 'designation', 'Proof'],
    ['date', 'year', '1886'], ['endedAt', 'year', '1886'],
  ] as const)('does not invent %s as a scored value alias; informational rows retain zero points', (alias, key, value) => {
    const metadata = target({ [key]: value }, 'Target collectible');
    const { score, rows, listing } = pipeline(candidate({ title: 'Collector item', itemDetails: { [alias]: value }, [alias]: value, price: 1886 }), metadata);
    expect(one(rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
    expect(score.awards.some(award => award.field === MODEL.find(([field]) => field === key)?.[1])).toBe(false);
    for (const extra of rows.filter(row => row.fieldKey === alias)) {
      expect(extra.rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0 });
    }
    expect(plain(renderedField(listing, key)[7]!)).toBe('unknown');
  });

  it('missing and placeholder values are Unknown, never matching because the display knows a model component', () => {
    for (const details of [{}, { year: 'Unknown', composition: 'Unknown', country: 'Unknown', designation: 'Unknown' }]) {
      const { rows } = pipeline(candidate({ title: 'Collector item', itemDetails: details }), screenTarget());
      for (const key of ['year', 'composition', 'country', 'designation']) {
        expect(one(rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
      }
    }
    const emptyTarget = target({}, 'Target collectible');
    const { rows } = pipeline(candidate(), emptyTarget);
    for (const key of ['year', 'composition', 'country', 'designation']) {
      expect(one(rows, key)).toMatchObject({ targetValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
    }
  });

  it.each([
    ['year', { year: '1903', issueYear: '1904' }],
    ['composition', { composition: 'Silver', metal: 'Bronze' }],
    ['country', { country: 'United States', issuingCountry: 'Canada' }],
    ['designation', { designation: 'First Strike', finish: 'Proof' }],
    ['grade', { grade: 'MS63', numericGrade: 'MS64' }],
    ['certificationCompany', { certificationCompany: 'PCGS', gradingCompany: 'NGC' }],
  ] as const)('keeps contradictory accepted %s aliases visible and SSR DIFFERENT despite a matching title', (key, conflicting) => {
    const input = candidate({ itemDetails: { ...GRADED_DETAILS, ...conflicting } });
    const before = coinsSingleVisualScore(input, target());
    const { score, rows, listing } = pipeline(input);
    expect(score).toEqual(before);
    const compared = one(rows, key);
    expect(compared.status).toBe('different');
    expect(compared.candidateValue).toMatch(/^Conflicted \(/);
    for (const value of Object.values(conflicting)) expect(compared.candidateValue).toContain(value);
    const cells = renderedField(listing, key);
    expect(plain(cells[3]!)).toContain('Conflicted');
    expect(plain(cells[7]!)).toBe('different');
    expect(cells[2]).not.toContain('bg-cyan');
    expect(listing.metadataMatchScore).toBe(before.score);
    expect(listing.metadataScoreAwards).toEqual(before.awards);
  });

  it('contrary structured facts remain DIFFERENT and earn no identity-field award even when the title matches', () => {
    const input = candidate({ itemDetails: { ...GRADED_DETAILS, year: '1904', composition: 'Bronze', country: 'Canada', denomination: 'Quarter', designation: 'Proof' } });
    const { score, rows, listing } = pipeline(input);
    for (const key of ['year', 'composition', 'country', 'denomination', 'designation']) {
      expect(one(rows, key)).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0, structured: false, titleDerived: false } });
      expect(plain(renderedField(listing, key)[7]!)).toBe('different');
      expect(score.awards.some(award => award.field === MODEL.find(([field]) => field === key)?.[1])).toBe(false);
    }
  });
});

describe('single_coin deterministic score refresh, immutable authority and scope safeguards', () => {
  it.each([false, true])('rebuilds old split scored/real rows in either order and is idempotent: reverse=%s', reverse => {
    const { score, listing } = pipeline();
    const stale = MODEL.flatMap(([key, component, points, value]) => [
      { fieldKey: component, targetField: component, targetValue: 'Unknown', candidateField: component, candidateValue: 'Unknown', titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown', status: 'unknown',
        rankingContribution: { potentialPoints: points, awardedPoints: points, matched: true } },
      { fieldKey: key, targetField: key, targetValue: value, candidateField: key, candidateValue: value, titleDerivedValue: value, titleDerivedStatus: 'match', status: 'match',
        rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false } },
    ]);
    const old = { ...listing, metadataFieldComparisons: reverse ? stale.reverse() : stale };
    const snapshot = structuredClone(old);
    const refreshed = withMetadataFieldComparisons(target(), old);
    expect(refreshed.metadataFieldComparisons).toEqual(listing.metadataFieldComparisons);
    expect(old).toEqual(snapshot);
    expect(refreshed.metadataMatchScore).toBe(score.score);
    expect(refreshed.metadataScoreAwards).toEqual(score.awards);
    expectAccounting(refreshed.metadataFieldComparisons, score.score);
    const html = rendered(refreshed).html;
    for (let repeat = 0; repeat < 3; repeat++) {
      const repeated = withMetadataFieldComparisons(target(), refreshed);
      expect(repeated.metadataFieldComparisons).toEqual(refreshed.metadataFieldComparisons);
      expect(rendered(repeated).html).toBe(html);
    }
  });

  it.each(['absent', 'empty'] as const)('direct builder with %s awards remains zero; final projection recomputes actual input awards', state => {
    const input = { ...candidate(), metadataMatchScore: 0, metadataMatchReasons: MODEL.map(([, component]) => component),
      ...(state === 'empty' ? { metadataScoreAwards: [] } : {}) };
    const before = structuredClone(input);
    const direct = buildMetadataFieldComparisons(target(), input);
    const listing = withMetadataFieldComparisons(target(), { ...input, metadataFieldComparisons: direct });
    for (const rows of [direct]) {
      expectAccounting(rows, 0);
      expect(rows.every(row => !row.rankingContribution?.matched && !row.rankingContribution?.structured && !row.rankingContribution?.titleDerived)).toBe(true);
      expect(rows.flatMap(row => row.rankingContribution?.scoringEvidence ?? [])).toEqual([]);
    }
    const rescored = coinsSingleVisualScore(input, target());
    expect(rescored.score).toBe(100);
    expectAccounting(listing.metadataFieldComparisons, 100);
    expect(listing.metadataMatchScore).toBe(100);
    expect(listing.metadataScoreAwards).toEqual(rescored.awards);
    expect(rendered(listing).html).toContain('data-ranking-score-total="true">100<');
    expect(input).toEqual(before);
  });

  it('refreshes score snapshots and comparisons while rank bindings, raw inputs and authority flags stay untouched', () => {
    const metadata = target();
    const { score, scored } = pipeline(candidate(), metadata);
    const input = { ...scored, metadataMatchScore: 37, metadataMatchRank: 9, metadataMatchLabel: 'saved snapshot',
      metadataMatchReasons: ['saved-reason'], metadataUnknownFields: ['saved-unknown'],
      metadataRanking: { populationId: 'synthetic-run', sourceId: 'synthetic-provider', occurrenceKey: 'synthetic-occurrence', ordinal: 0,
        populationSize: 12, scorerRole: 'exact_comparable' as const, score: 37, rank: 9 },
      ranking: { score: 37, rank: 9 }, rawMetadata: { title: 'Original provider title', country: 'Canada', price: 987 },
      visualReviewStatus: 'not_reviewed', evidenceDisposition: 'context_only', valuationEligible: false,
    };
    const before = structuredClone(input);
    const output = withMetadataFieldComparisons(metadata, input);
    expect(input).toEqual(before);
    const { metadataFieldComparisons: _display, metadataMatchScore: _score, metadataScoreAwards: _awards,
      metadataMatchReasons: _reasons, metadataUnknownFields: _unknown, ...unchanged } = output;
    const { metadataMatchScore: _oldScore, metadataScoreAwards: _oldAwards, metadataMatchReasons: _oldReasons,
      metadataUnknownFields: _oldUnknown, ...retained } = input;
    expect(unchanged).toEqual(retained);
    expect(output.metadataMatchScore).toBe(score.score);
    expect(output.metadataScoreAwards).toEqual(score.awards);
    expect(output.metadataMatchReasons).toEqual(score.matched);
    expect(output.metadataUnknownFields).toEqual(score.unknown);
    expect(output.metadataRanking).toBe(input.metadataRanking);
    expect(output.rawMetadata).toBe(input.rawMetadata);
    expectAccounting(output.metadataFieldComparisons, score.score);
    expect(rendered(output).html).not.toContain('reported 37');
    expect(rendered(output).html).toContain('data-ranking-score-total="true">100<');
    expect(coinsSingleVisualScore(input, metadata)).toEqual(score);
  });

  it('retains every scorable model row ahead of informational rows under the existing forty-row cap, even without awards', () => {
    const extra = Object.fromEntries(Array.from({ length: 70 }, (_, index) => [`providerNote${index}`, `Synthetic information ${index}`]));
    const metadata = target({ ...extra, ...GRADED_DETAILS });
    const input = candidate({ itemDetails: { ...extra, ...GRADED_DETAILS }, metadataScoreAwards: [], metadataMatchScore: 0 });
    const direct = buildMetadataFieldComparisons(metadata, input);
    const listing = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: [...direct].reverse() });
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(rows).toHaveLength(40);
      expectAccounting(rows, rows === direct ? 0 : 100);
      expect(rows.filter(row => row.fieldKey?.startsWith('providerNote')).every(row => row.rankingContribution?.potentialPoints === 0 && row.rankingContribution?.awardedPoints === 0)).toBe(true);
    }
    expect(rendered(listing).html).toContain('potential 100/100');
  });

  it('preserves raw IsGraded20 with Grade0/Company0 potential under the forty-row cap', () => {
    const extra = Object.fromEntries(Array.from({ length: 70 }, (_, index) => [`rawProviderNote${index}`, `Synthetic information ${index}`]));
    const metadata = target({ ...extra, ...SCREEN_DETAILS }, SCREEN_TITLE);
    const input = candidate({ title: 'Collector item', itemDetails: { ...extra, ...SCREEN_DETAILS } });
    const { score, direct, listing } = pipeline(input, metadata);
    expect(score.awards.find(award => award.field === 'isGraded')).toMatchObject({ awardedPoints: 20, source: 'structured' });
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(rows).toHaveLength(40);
      expectAccounting(rows, score.score, true);
      expect(one(rows, 'isGraded')).toMatchObject({ targetValue: 'No', candidateValue: 'No', rankingContribution: { potentialPoints: 20, awardedPoints: 20 } });
      expect(one(rows, 'grade').rankingContribution?.awardedPoints).toBe(0);
      expect(one(rows, 'certificationCompany').rankingContribution?.awardedPoints).toBe(0);
    }
    const { html, cells } = rendered(listing);
    expect(cells.reduce((n, row) => n + Number(plain(row[6]!)), 0)).toBe(score.score);
    expect(html).toContain(`data-ranking-score-total="true">${score.score}<`);
  });

  it('leaves approved single-coin visual caps and minimum unchanged', () => {
    for (const [score, cap] of [[100, 8], [90, 8], [89, 6], [80, 6], [79, 4], [70, 4], [69, 4], [60, 4], [59, 0], [0, 0]]) {
      expect(coinsSingleVisualCap(score!)).toBe(cap);
    }
  });

  it('leaves Coin Set scoring, canonical rows, weights and title evidence under the set policy', () => {
    const title = '1950 United States Silver Mint Set';
    const metadata = buildVisualTargetMetadata({ title, category: 'coins', itemType: 'coin_set', fullItemDetails: {
      setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set', numberOfCoins: 5, originalPackagingIncluded: 'No',
    } });
    const input = { title, imageUrl: 'https://example.test/synthetic-set.jpg' };
    const score = coinsSetVisualScore(input, metadata);
    expect(score.score).toBe(75);
    const listing = withMetadataFieldComparisons(metadata, { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
    expect(potentialTotal(listing.metadataFieldComparisons)).toBe(100);
    expect(awardedTotal(listing.metadataFieldComparisons)).toBe(75);
    expect(one(listing.metadataFieldComparisons, 'year')).toMatchObject({ targetValue: '1950', titleDerivedStatus: 'match', rankingContribution: { potentialPoints: 20, awardedPoints: 20 } });
    expect(listing.metadataFieldComparisons.some(row => 'scoreComponent' in row)).toBe(false);
    expect(listing.metadataFieldComparisons.some(row => row.fieldKey === 'coinTitleSeriesType')).toBe(false);
    expect(listing.metadataMatchScore).toBe(75);
    expect(listing.metadataScoreAwards).toBe(score.awards);
  });

  it.each([['coins', 'paper_money'], ['paper_money', 'single_note']] as const)('does not apply the single-coin marker or conflict override to %s/%s', (category, itemType) => {
    const metadata = buildVisualTargetMetadata({ title: '1886 United States Note', category, itemType, fullItemDetails: { year: '1886', country: 'United States' } });
    const input = { title: '1886 United States Note', year: '1887', metadataMatchScore: 15,
      metadataScoreAwards: [{ field: 'yearDate', source: 'title' as const, awardedPoints: 15, evidence: [{ field: 'year', source: 'title' as const, value: '1886' }] }] };
    const listing = withMetadataFieldComparisons(metadata, input);
    expect(listing.metadataFieldComparisons.some(row => 'scoreComponent' in row)).toBe(false);
    const compared = one(listing.metadataFieldComparisons, 'year');
    expect(compared).toMatchObject({ candidateValue: '1887', status: 'different', titleDerivedStatus: 'match', rankingContribution: { titleDerived: true } });
    // Existing non-single-coin renderer policy is deliberately not changed.
    expect(plain(renderedField(listing, 'year')[7]!)).toBe('match');
    expect(listing.metadataScoreAwards).toBe(input.metadataScoreAwards);
    expect(listing.metadataMatchScore).toBe(15);
  });
});


describe('independent-review single-coin display regressions, unchanged scorer authority', () => {
  it('retains scalar-only target MS63 and PCGS, their real 12/8 awards and available potential', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Morgan Dollar', category: 'coins', itemType: 'single_coin',
      grade: 'MS63', certificationCompany: 'PCGS', isGraded: 'Yes',
      fullItemDetails: { series: 'Morgan Dollar', isGraded: 'Yes' } });
    const input = candidate({ title: 'Morgan Dollar PCGS MS63', itemDetails: {
      series: 'Morgan Dollar', grade: 'MS63', gradingCompany: 'PCGS', isGraded: 'Yes',
    } });
    const before = coinsSingleVisualScore(input, metadata);
    const { score, direct, listing } = pipeline(input, metadata);
    expect(score).toEqual(before);
    for (const [key, component, points, value] of [
      ['grade', 'numericGrade', 12, 'MS63'], ['certificationCompany', 'gradingCompany', 8, 'PCGS'],
    ] as const) {
      expect(score.awards.find(award => award.field === component)).toMatchObject({ source: 'structured', awardedPoints: points });
      for (const rows of [direct, listing.metadataFieldComparisons]) {
        expect(one(rows, key)).toMatchObject({ targetValue: value, candidateValue: value, status: 'match',
          rankingContribution: { potentialPoints: points, awardedPoints: points, structured: true, titleDerived: false } });
      }
      const cells = renderedField(listing, key);
      expect(plain(cells[1]!)).toBe(value);
      expect(cells[2]).toContain('bg-cyan');
      expect(cells.map(plain).slice(5)).toEqual([String(points), String(points), 'match']);
    }
    const available = MODEL.filter(([key]) => ['coinTitleSeriesType', 'variety', 'grade', 'certificationCompany'].includes(key))
      .reduce((sum, [, , points]) => sum + points, 0);
    for (const rows of [direct, listing.metadataFieldComparisons]) expectAccounting(rows, score.score);
    expect(rendered(listing).html).toContain(`potential 100/100; available ${available}`);
    expect(listing.metadataMatchScore).toBe(before.score);
    expect(listing.metadataScoreAwards).toEqual(score.awards);
  });

  it('shows opposing scalar/details target grade and company as Conflicted/DIFFERENT without removing real awards', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Morgan Dollar', category: 'coins', itemType: 'single_coin',
      grade: 'MS63', certificationCompany: 'PCGS', isGraded: 'Yes',
      fullItemDetails: { series: 'Morgan Dollar', grade: 'MS64', gradingCompany: 'NGC', isGraded: 'Yes' } });
    const input = candidate({ title: 'Morgan Dollar PCGS MS63', itemDetails: {
      series: 'Morgan Dollar', grade: 'MS63', gradingCompany: 'PCGS', isGraded: 'Yes',
    } });
    const before = coinsSingleVisualScore(input, metadata);
    const { score, direct, listing } = pipeline(input, metadata);
    expect(score).toEqual(before);
    for (const [key, component, points, scalar, detail] of [
      ['grade', 'numericGrade', 12, 'MS63', 'MS64'], ['certificationCompany', 'gradingCompany', 8, 'PCGS', 'NGC'],
    ] as const) {
      expect(score.awards.find(award => award.field === component)?.awardedPoints).toBe(points);
      for (const rows of [direct, listing.metadataFieldComparisons]) {
        const row = one(rows, key);
        expect(row.targetValue).toMatch(/^Conflicted \(/);
        expect(row.targetValue).toContain(scalar);
        expect(row.targetValue).toContain(detail);
        expect(row).toMatchObject({ candidateValue: scalar, status: 'different',
          rankingContribution: { potentialPoints: points, awardedPoints: points } });
      }
      const cells = renderedField(listing, key);
      expect(plain(cells[1]!)).toContain('Conflicted');
      expect(cells.map(plain).slice(5)).toEqual([String(points), String(points), 'different']);
    }
    for (const rows of [direct, listing.metadataFieldComparisons]) expectAccounting(rows, score.score);
    expect(listing.metadataMatchScore).toBe(before.score);
    expect(listing.metadataScoreAwards).toEqual(score.awards);
  });

  it('lets matching structured Morgan identity MATCH while explicit Peace identity stays DIFFERENT despite the independent title match', () => {
    const metadata = target({ series: 'Morgan Dollar' }, 'Morgan Dollar');
    for (const [series, status] of [['Morgan Dollar', 'match'], ['Peace Dollar', 'different']] as const) {
      const input = candidate({ title: 'Morgan Dollar', itemDetails: { series } });
      const before = coinsSingleVisualScore(input, metadata);
      const { score, direct, listing } = pipeline(input, metadata);
      expect(score).toEqual(before);
      const award = score.awards.find(award => award.field === 'coinTitleSeriesType');
      expect(award).toBeUndefined();
      for (const rows of [direct, listing.metadataFieldComparisons]) {
        expect(one(rows, 'coinTitleSeriesType')).toMatchObject({ targetValue: 'Morgan Dollar', candidateValue: series,
          titleDerivedValue: 'Morgan Dollar (detected in title)', titleDerivedStatus: 'match', status,
          rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false,
            awards: [], sources: [], scoringEvidence: [] } });
        expectAccounting(rows, score.score);
      }
      const cells = renderedField(listing, 'coinTitleSeriesType');
      expect(cells[2]).not.toContain('bg-cyan');
      expect(cells[4]).not.toContain('bg-violet');
      expect(plain(cells[4]!)).toBe('Morgan Dollar (detected in title)');
      expect(cells.map(plain).slice(5)).toEqual(['0', '0', status]);
      expect(listing.metadataScoreAwards).toEqual(score.awards);
    }
  });
  it('makes title-only whole identity MATCH with a title witness, while structured identity stays Unknown and unhighlighted', () => {
    const metadata = target({ series: 'Morgan Dollar' }, 'Morgan Dollar');
    const { score, direct, listing } = pipeline(candidate({ title: 'Morgan Dollar', itemDetails: {} }), metadata);
    expect(score.awards.find(entry => entry.field === 'coinTitleSeriesType')).toBeUndefined();
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(one(rows, 'coinTitleSeriesType')).toMatchObject({ targetValue: 'Morgan Dollar', candidateValue: 'Unknown',
        titleDerivedValue: 'Morgan Dollar (detected in title)', titleDerivedStatus: 'match', status: 'match',
        rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false,
          awards: [], sources: [], scoringEvidence: [] } });
      expectAccounting(rows, score.score);
    }
    const cells = renderedField(listing, 'coinTitleSeriesType');
    expect(cells[2]).not.toContain('bg-cyan');
    expect(cells[4]).not.toContain('bg-violet');
    expect(cells.map(plain).slice(5)).toEqual(['0', '0', 'match']);
    expect(listing.metadataScoreAwards).toEqual(score.awards);
    expect(listing.metadataMatchScore).toBe(score.score);
  });
  it('does not highlight independently matching 1903 as the retained scorer-selected 1904 title witness', () => {
    const oldInput = candidate({ title: '1904 Morgan Dollar', itemDetails: {} });
    const oldScore = coinsSingleVisualScore(oldInput, target({ year: '1904' }, 'Morgan Dollar'));
    const selected = oldScore.awards.find(award => award.field === 'yearDate')!;
    expect(selected).toEqual({ field: 'yearDate', source: 'title', awardedPoints: 20,
      evidence: [{ field: 'year', source: 'title', value: '1904' }] });
    const metadata = target({ year: '1903' }, 'Morgan Dollar');
    const input = candidate({ title: '1903 Morgan Dollar', itemDetails: {}, metadataMatchScore: selected.awardedPoints,
      metadataScoreAwards: [selected] });
    const retained = { ...input, metadataMatchScore: selected.awardedPoints };
    const snapshot = structuredClone(input);
    const direct = buildMetadataFieldComparisons(metadata, input);
    const listing = withMetadataFieldComparisons(metadata, { ...retained, metadataFieldComparisons: direct });
    // The builder cannot relabel a transported 1904 witness as selected 1903.
    // Final projection instead rescoring the current input selects real 1903.
    for (const rows of [direct]) {
      expect(one(rows, 'year')).toMatchObject({ targetValue: '1903', candidateValue: 'Unknown',
        titleDerivedValue: '1903', titleDerivedStatus: 'match', status: 'match',
        rankingContribution: { matched: true, potentialPoints: 20, awardedPoints: 20, structured: false, titleDerived: false,
          awards: [selected], sources: ['title'], scoringEvidence: [{ awardField: 'yearDate', source: 'title', awardedPoints: 20,
            evidence: [{ field: 'year', source: 'title', value: '1904' }] }] } });
      expectAccounting(rows, selected.awardedPoints);
    }
    const cells = renderedField(listing, 'year');
    expect(plain(cells[4]!)).toBe('1903');
    expect(renderedField({ metadataFieldComparisons: direct }, 'year')[4]).not.toContain('bg-violet');
    expect(cells[4]).toContain('bg-violet');
    expect(cells.map(plain).slice(5)).toEqual(['20', '20', 'match']);
    const refreshed = coinsSingleVisualScore(input, metadata);
    expect(refreshed.score).toBe(20);
    expectAccounting(listing.metadataFieldComparisons, 20);
    expect(one(listing.metadataFieldComparisons, 'year').rankingContribution?.scoringEvidence?.[0]?.evidence).toEqual([{ field: 'year', source: 'title', value: '1903' }]);
    expect(listing.metadataMatchScore).toBe(20);
    expect(listing.metadataScoreAwards).toEqual(refreshed.awards);
    expect(input).toEqual(snapshot);
  });

  it('does not select an empty title witness or fabricate evidence for a legacy no-evidence title award', () => {
    const metadata = target({ year: '1903' }, 'Morgan Dollar');
    const selected = coinsSingleVisualScore(candidate({ title: '1903 Morgan Dollar', itemDetails: {} }), metadata)
      .awards.find(award => award.field === 'yearDate')!;
    expect(selected).toMatchObject({ source: 'title', awardedPoints: 20,
      evidence: [{ field: 'year', source: 'title', value: '1903' }] });
    const { evidence: _originalEvidence, ...legacyAward } = selected;
    const emptyWitnessAward = { ...selected, evidence: [{ field: 'year', source: 'title' as const, value: '' }] };
    for (const [state, award] of [['empty-witness', emptyWitnessAward], ['legacy-no-evidence', legacyAward]] as const) {
      const input = candidate({ title: '1903 Morgan Dollar', itemDetails: {}, metadataMatchScore: award.awardedPoints,
        metadataScoreAwards: [award] });
      const retained = { ...input, metadataMatchScore: award.awardedPoints };
      const snapshot = structuredClone(input);
      const direct = buildMetadataFieldComparisons(metadata, input);
      const listing = withMetadataFieldComparisons(metadata, { ...retained, metadataFieldComparisons: direct });
      // Transport evidence stays honest in the builder; the final projection
      // obtains a fresh nonempty witness from the actual current title.
      for (const rows of [direct]) {
        const row = one(rows, 'year');
        expect(row).toMatchObject({ targetValue: '1903', titleDerivedValue: '1903',
          titleDerivedStatus: 'match', status: 'match', rankingContribution: { matched: true, awardedPoints: 20,
            sources: ['title'], awards: [award] } });
        expect(row.rankingContribution?.scoringEvidence?.[0]?.evidence).toEqual(state === 'empty-witness' ? emptyWitnessAward.evidence : []);
        if (state === 'empty-witness') expect(row.rankingContribution?.titleDerived).toBe(false);
        // Legacy source attribution remains title; no selected 1903 witness is invented.
        if (state === 'legacy-no-evidence') expect(row.rankingContribution?.awards?.[0]?.evidence).toBeUndefined();
        expectAccounting(rows, award.awardedPoints);
      }
      const cells = renderedField(listing, 'year');
      if (state === 'empty-witness') expect(renderedField({ metadataFieldComparisons: direct }, 'year')[4]).not.toContain('bg-violet');
      expect(cells[4]).toContain('bg-violet');
      expect(cells.map(plain).slice(5)).toEqual(['20', '20', 'match']);
      const refreshed = coinsSingleVisualScore(input, metadata);
      expect(refreshed.score).toBe(20);
      expectAccounting(listing.metadataFieldComparisons, 20);
      expect(one(listing.metadataFieldComparisons, 'year').rankingContribution?.scoringEvidence?.[0]?.evidence).toEqual(selected.evidence);
      expect(listing.metadataMatchScore).toBe(20);
      expect(listing.metadataScoreAwards).toEqual(refreshed.awards);
      expect(input).toEqual(snapshot);
    }
  });

  it('shows Australia P/S accepted mint alias conflicts on either side while preserving the actual 15-point award', () => {
    for (const side of ['candidate', 'target'] as const) {
      const metadata = target({ country: 'Australia', mintMark: 'P', ...(side === 'target' ? { mint: 'S' } : {}) }, 'Collector item');
      const input = candidate({ title: 'Collector item', itemDetails: {
        country: 'Australia', mintMark: 'P', ...(side === 'candidate' ? { mint: 'S' } : {}),
      } });
      const before = coinsSingleVisualScore(input, metadata);
      const { score, direct, listing } = pipeline(input, metadata);
      expect(score).toEqual(before);
      const award = score.awards.find(entry => entry.field === 'mintMark')!;
      expect(award).toEqual({ field: 'mintMark', source: 'structured', awardedPoints: 15,
        evidence: [{ field: 'mintMark', source: 'structured', value: 'P' }] });
      for (const rows of [direct, listing.metadataFieldComparisons]) {
        const row = one(rows, 'mintMark');
        const conflicted = side === 'candidate' ? row.candidateValue : row.targetValue;
        expect(conflicted).toMatch(/^Conflicted \(/);
        expect(conflicted).toContain('mintMark=P');
        expect(conflicted).toContain('mint=S');
        expect(row).toMatchObject({ status: 'different', rankingContribution: {
          potentialPoints: 15, awardedPoints: 15, awards: [award], sources: ['structured'],
        } });
        if (side === 'candidate') expect(row.rankingContribution?.structured).toBe(false);
        expect(rows.some(entry => entry.fieldKey === 'mint')).toBe(false);
        expectAccounting(rows, score.score);
      }
      const cells = renderedField(listing, 'mintMark');
      expect(plain(cells[side === 'candidate' ? 3 : 1]!)).toContain('Conflicted');
      expect(cells.map(plain).slice(5)).toEqual(['15', '15', 'different']);
      if (side === 'candidate') expect(cells[2]).not.toContain('bg-cyan');
      expect(listing.metadataMatchScore).toBe(before.score);
      expect(listing.metadataScoreAwards).toEqual(score.awards);
    }
  });

  it('retains US year-aware mint equivalence and rejection of an actually contrary alias', () => {
    for (const [year, expectedMint, alias, status, points] of [
      ['1950', 'Denver Mint', 'Denver Mint', 'match', 15],
      ['1850', 'Dahlonega Mint', 'Dahlonega Mint', 'match', 15],
      ['1950', 'Denver Mint', 'Philadelphia', 'different', 0],
    ] as const) {
      const metadata = target({ country: 'United States', year, mintMark: expectedMint }, 'Example Coin');
      const input = candidate({ title: 'Example Coin', itemDetails: { country: 'United States', year, mintMark: 'D', mint: alias } });
      const before = coinsSingleVisualScore(input, metadata);
      const { score, direct, listing } = pipeline(input, metadata);
      expect(score).toEqual(before);
      const awards = score.awards.filter(award => award.field === 'mintMark');
      expect(awards).toHaveLength(points ? 1 : 0);
      if (points) expect(awards[0]).toMatchObject({ source: 'structured', awardedPoints: points });
      for (const rows of [direct, listing.metadataFieldComparisons]) {
        const row = one(rows, 'mintMark');
        expect(row).toMatchObject({ targetValue: expectedMint, status,
          rankingContribution: { potentialPoints: 15, awardedPoints: points, structured: points > 0 } });
        if (status === 'match') expect(row.candidateValue).not.toContain('Conflicted');
        else expect(row.candidateValue).toMatch(/^Conflicted \(/);
        expect(rows.some(entry => entry.fieldKey === 'mint')).toBe(false);
        expectAccounting(rows, score.score);
      }
      const cells = renderedField(listing, 'mintMark');
      expect(cells.map(plain).slice(5)).toEqual(['15', String(points), status]);
      if (points) expect(cells[2]).toContain('bg-cyan');
      else expect(cells[2]).not.toContain('bg-cyan');
      expect(listing.metadataMatchScore).toBe(before.score);
      expect(listing.metadataScoreAwards).toEqual(score.awards);
    }
  });
});


describe('controlled 73-point coin arithmetic, not a recovered user payload', () => {
  it('renders canonical Year/Composition MATCH with the redistributed actual 73-point score, reasons and awards', () => {
    const metadata = target({ year: '1886', composition: 'Bronze', denomination: '1c', country: 'United States',
      variety: 'Indian Head', mintMark: 'Philadelphia', isGraded: 'No' }, '1886 Indian Head Type 1 Bronze Cent');
    const input = candidate({ title: '1886-P Indian Head Cent Bronze 1c', itemDetails: {
      year: '1886', composition: 'Bronze', denomination: 'Small Cent', variety: 'Indian Head',
    } });
    const before = coinsSingleVisualScore(input, metadata);
    const { score, scored, direct } = pipeline(input, metadata);
    expect(score).toEqual(before);
    expect(score.score).toBe(73);
    expect(score.matched).toEqual(['yearDate', 'denomination', 'mintMark', 'variety', 'compositionMetal']);
    expect(score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['yearDate', 20], ['denomination', 15], ['mintMark', 15], ['variety', 20], ['compositionMetal', 3],
    ]);
    expect(score.awards.some(award => ['countryIssuingAuthority', 'isGraded'].includes(award.field))).toBe(false);
    const retained = { ...scored, metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown,
      metadataFieldComparisons: direct };
    const snapshot = structuredClone(retained);
    const listing = withMetadataFieldComparisons(metadata, retained);
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expectAccounting(rows, 73, true);
      expect(one(rows, 'coinSubtype')).toMatchObject({ candidateValue: 'Unknown', status: 'unknown', rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
      expect(one(rows, 'year')).toMatchObject({ targetValue: '1886', candidateValue: '1886', status: 'match',
        rankingContribution: { potentialPoints: 20, awardedPoints: 20, structured: true } });
      expect(one(rows, 'composition')).toMatchObject({ targetValue: 'Bronze', candidateValue: 'Bronze', status: 'match',
        rankingContribution: { potentialPoints: 3, awardedPoints: 3, structured: true } });
      expect(rows.some(row => ['yearDate', 'compositionMetal'].includes(row.fieldKey ?? ''))).toBe(false);
    }
    expect(renderedField(listing, 'year').map(plain).slice(5)).toEqual(['20', '20', 'match']);
    expect(renderedField(listing, 'composition').map(plain).slice(5)).toEqual(['3', '3', 'match']);
    const { html, cells } = rendered(listing);
    expect(cells.reduce((sum, row) => sum + Number(plain(row[6]!)), 0)).toBe(73);
    expect(html).toContain('potential 100/100');
    expect(html).toContain('data-ranking-score-total="true">73<');
    expect(listing.metadataMatchScore).toBe(73);
    expect(listing.metadataMatchReasons).toEqual(score.matched);
    expect(listing.metadataUnknownFields).toEqual(score.unknown);
    expect(listing.metadataScoreAwards).toEqual(score.awards);
    expect(retained).toEqual(snapshot);
  });
});
