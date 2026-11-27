import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Copy unchanged to server/testAiCoinEvidenceDisplay.test.tsx. No live boundaries.
const boundaries = vi.hoisted(() => ({
  model: vi.fn(() => { throw new Error('Coin evidence tests forbid model calls'); }),
  db: vi.fn(() => { throw new Error('Coin evidence tests forbid database calls'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-coin-evidence-synthetic-only' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: boundaries.model }));
vi.mock('./db', () => ({ getDb: boundaries.db, requireDb: boundaries.db }));
import {
  buildVisualTargetMetadata, coinsSingleVisualScore, coinsSetVisualScore, paperMoneyVisualScore,
  buildMetadataFieldComparisons, withMetadataFieldComparisons,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { usCoinOneDollarEquivalent } from '../shared/testAiMetadataConflict';
import type { RankingAward } from '../shared/testAiRankingAwards';

afterEach(() => {
  expect(boundaries.model).not.toHaveBeenCalled();
  expect(boundaries.db).not.toHaveBeenCalled();
});

const model = [
  ['year', 20], ['denomination', 15], ['mintMark', 15], ['variety', 20],
  ['grade', 12], ['certificationCompany', 8], ['designation', 5], ['composition', 3], ['country', 2],
] as const;
const target = (details: Record<string, unknown>, title = 'Collector target', category = 'coins', itemType = 'single_coin') =>
  buildVisualTargetMetadata({ title, category, itemType, fullItemDetails: details });
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
const awardKey = (award: RankingAward) => `${award.field}|${award.source}|${award.awardedPoints}`;
function row(rows: MetadataFieldComparison[], key: string) {
  const found = rows.filter(value => value.fieldKey === key);
  expect(found, `exactly one ${key} row`).toHaveLength(1);
  return found[0]!;
}
function render(listing: Record<string, unknown>) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(match =>
    [...match[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]!));
  return { html, cells };
}
function accounting(rows: MetadataFieldComparison[], score: number) {
  expect(rows.length).toBeLessThanOrEqual(40);
  expect(new Set(rows.map(value => value.fieldKey)).size).toBe(rows.length);
  expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score);
  for (const value of rows) {
    const contribution = value.rankingContribution;
    expect(contribution?.awardedPoints ?? 0, `${value.fieldKey}: score <= potential`)
      .toBeLessThanOrEqual(contribution?.potentialPoints ?? 0);
  }
  const awards = rows.flatMap(value => value.rankingContribution?.awards ?? []);
  expect(new Set(awards.map(awardKey)).size, 'each actual award has one row owner').toBe(awards.length);
}
function renderedAccounting(listing: Record<string, unknown>, rows: MetadataFieldComparison[], score: number) {
  const result = render(listing);
  expect(result.cells).toHaveLength(rows.length);
  expect(result.cells.every(cells => cells.length === 8)).toBe(true);
  expect(result.cells.reduce((sum, cells) => sum + Number(plain(cells[5]!)), 0)).toBe(100);
  expect(result.cells.reduce((sum, cells) => sum + Number(plain(cells[6]!)), 0)).toBe(score);
  for (const cells of result.cells) expect(Number(plain(cells[6]!))).toBeLessThanOrEqual(Number(plain(cells[5]!)));
  expect(result.html).toContain(`data-ranking-score-total="true">${score}<`);
  expect(result.html).not.toContain(`reported ${score}`);
  return result;
}
function pipeline<T extends VisualSourceCandidate>(details: Record<string, unknown>, input: T, title = 'Collector target') {
  const metadata = target(details, title);
  const before = structuredClone(input), beforeDetails = structuredClone(details);
  const score = coinsSingleVisualScore(input, metadata);
  const scoreBefore = structuredClone(score);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
  const scoredBefore = structuredClone(scored);
  const direct = buildMetadataFieldComparisons(metadata, scored);
  const transported = { ...scored, metadataFieldComparisons: direct };
  const transportedBefore = structuredClone(transported);
  const output = withMetadataFieldComparisons(metadata, transported);
  const rows = output.metadataFieldComparisons;
  for (const compared of [direct, rows]) {
    accounting(compared, score.score);
    expect(compared.flatMap(value => value.rankingContribution?.awards ?? []).map(awardKey).sort())
      .toEqual(score.awards.map(awardKey).sort());
  }
  expect(output.metadataMatchScore).toBe(score.score);
  expect(output.metadataScoreAwards).toEqual(score.awards);
  expect(withMetadataFieldComparisons(metadata, output)).toEqual(output);
  expect(input).toEqual(before); expect(details).toEqual(beforeDetails);
  expect(score).toEqual(scoreBefore); expect(scored).toEqual(scoredBefore);
  expect(transported).toEqual(transportedBefore);
  const rendered = renderedAccounting(output, rows, score.score);
  return { metadata, score, direct, output, rows, ...rendered,
    row: (key: string) => row(rows, key),
    cellsFor: (key: string) => rendered.cells[rows.indexOf(row(rows, key))]!,
  };
}
function pool(result: ReturnType<typeof pipeline>, raw: boolean) {
  for (const rows of [result.direct, result.rows]) {
    expect(row(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(raw ? 20 : 0);
    for (const [key, points] of model) expect(row(rows, key).rankingContribution?.potentialPoints)
      .toBe(raw && ['grade', 'certificationCompany'].includes(key) ? 0 : points);
  }
}
function titleAward(result: ReturnType<typeof pipeline>, key: string, field: string, value: string, points: number) {
  expect(result.score.awards.find(award => award.field === field)).toMatchObject({ source: 'title', awardedPoints: points });
  for (const rows of [result.direct, result.rows]) expect(row(rows, key)).toMatchObject({
    candidateValue: 'Unknown', titleDerivedValue: key === 'grade' ? value : `${value} (detected in title)`, status: 'match',
    rankingContribution: { awardedPoints: points, titleDerived: true, structured: false },
  });
  expect(result.cellsFor(key)[4]).toContain('bg-violet');
  expect(plain(result.cellsFor(key)[6]!)).toBe(String(points));
  expect(plain(result.cellsFor(key)[7]!)).toBe('match');
}

describe('SingleCoin target-state potential and observed provenance', () => {
  it.each([
    ['raw', { isGraded: 'No' }, 'Collector coin', 20],
    ['absent', {}, 'Collector coin', 0],
    ['graded', { isGraded: 'Yes', grade: 'MS63' }, 'Collector coin', 0],
    ['conflicted', { isGraded: 'No', grade: 'MS63' }, 'Collector coin', 0],
    ['uncertain', {}, 'Collector coin raw maybe', 0],
    ['grade Raw alone', { grade: 'Raw' }, 'Collector coin', 0],
  ] as const)('raw target owns the pool even with %s candidate evidence', (_label, itemDetails, title, points) => {
    const result = pipeline({ isGraded: 'No' }, { title, itemDetails });
    pool(result, true); expect(result.score.score).toBe(points);
    expect(result.row('isGraded').rankingContribution?.awardedPoints).toBe(points);
  });
  it('Boolean false uses the existing shared raw-state contract', () => {
    const result = pipeline({ isGraded: false }, { title: 'Collector coin', isGraded: false });
    pool(result, true); expect(result.score.score).toBe(20);
  });
  it.each([
    ['unknown', { isGraded: 'Unknown' }], ['absent', {}],
    ['grade Raw is not explicit raw', { grade: 'Raw' }],
    ['conflicted', { isGraded: 'No', grade: 'MS63' }],
  ] as const)('non-raw target %s retains Grade12 / Company8', (_label, details) => {
    const result = pipeline(details, { title: 'Collector coin', isGraded: 'No' });
    pool(result, false); expect(result.score.score).toBe(0);
    expect(determineExplicitGradingState(details).state).not.toBe('raw');
  });
  it('target RAW title witness is observed, labeled, and not invented structured metadata', () => {
    const details = {};
    const result = pipeline(details, { title: 'Collector coin raw' }, 'Collector target RAW');
    pool(result, true); expect(result.score.score).toBe(20);
    for (const rows of [result.direct, result.rows]) expect(row(rows, 'isGraded')).toMatchObject({
      targetValue: 'No (inferred from target title)', candidateValue: 'Unknown', status: 'match',
    });
    expect(result.cellsFor('isGraded')[1]).toContain('inferred from target title');
    expect(result.html).toContain('available 20'); expect(details).toEqual({});
  });
});

describe('Existing title captures: actual awards and honest contrary values', () => {
  it.each(['1', '1.00', '1d', '1 Dollar', '$1'])('accepted target dollar alias %s preserves actual Dollar title and MATCH15', denomination => {
    const result = pipeline({ denomination, country: 'United States' }, { title: 'Collector Dollar' });
    expect(result.score.score).toBe(15);
    titleAward(result, 'denomination', 'denomination', 'Dollar', 15);
  });
  it('Mexico Onza title preserves the actual unit while retaining existing one-Onza MATCH15', () => {
    const result = pipeline({ denomination: '1', country: 'Mexico' }, { title: 'Collector 1 Onza' });
    expect(result.score.score).toBe(15);
    titleAward(result, 'denomination', 'denomination', '1 Onza', 15);
  });
  it.each(['50C', '50 cents', 'Half Dollar'])('same structured US half-dollar unit %s is not contradicted by its Half Dollar title', denomination => {
    const result = pipeline({ denomination, country: 'United States' },
      { title: 'Collector Half Dollar', denomination });
    expect(result.score.score).toBe(15);
    expect(result.row('denomination')).toMatchObject({ candidateValue: denomination,
      titleDerivedValue: 'Half Dollar (detected in title)', titleDerivedStatus: 'match', status: 'match',
      rankingContribution: { awardedPoints: 15, structured: true } });
    expect(plain(result.cellsFor('denomination')[7]!)).toBe('match');
  });
  it('US Half Dollar and 50C alias observations are equivalent display units, not a Conflicted row', () => {
    const result = pipeline({ denomination: '50C', country: 'United States' },
      { title: 'Collector coin', denomination: '50C', coinDenomination: 'Half Dollar' });
    expect(result.score.score).toBe(15);
    expect(result.row('denomination')).toMatchObject({ candidateValue: '50C', status: 'match',
      rankingContribution: { awardedPoints: 15, structured: true } });
  });
  it.each(['Australia', 'Mexico'])('foreign %s does not acquire the new US half-dollar display equivalence', country => {
    const result = pipeline({ denomination: '50C', country },
      { title: 'Collector Half Dollar', denomination: '50C' });
    expect(result.score.score).toBe(15);
    expect(result.row('denomination')).toMatchObject({ titleDerivedValue: 'Half Dollar (detected in title)',
      titleDerivedStatus: 'different', status: 'different' });
  });
  it.each(['Half Dollar', 'Dime', 'Nickel'])('accepted %s title earns and displays the existing 15', denomination => {
    const result = pipeline({ denomination, country: 'United States' }, { title: `Collector ${denomination}` });
    expect(result.score.score).toBe(15); titleAward(result, 'denomination', 'denomination', denomination, 15);
  });
  it.each([
    ['Half Dollar', 'Dollar', 15], ['Dollar', 'Half Dollar', 15],
    ['1c', '1/2 Dollar', 0], ['Dollar', '1/2 Dollar', 15], ['Dollar', '1 1/2 Dollars', 15],
  ] as const)('does not alias target %s to observed %s (preserves scorer %i)', (denomination, observed, points) => {
    const result = pipeline({ denomination, country: 'United States' }, { title: `Collector ${observed}` });
    expect(result.score.score).toBe(points);
    expect(result.row('denomination')).toMatchObject({ titleDerivedValue: `${observed} (detected in title)`, status: 'different' });
    expect(plain(result.cellsFor('denomination')[7]!)).toBe('different');
    if (observed !== 'Dollar') expect(usCoinOneDollarEquivalent(observed)).toBe(false);
    // Existing substring scoring is not permission to broaden comparison/admission aliases.
  });
  it('matching structured Dollar cannot hide contrary Half Dollar title or erase its actual 15', () => {
    const result = pipeline({ denomination: 'Dollar', country: 'United States' },
      { title: 'Collector Half Dollar', itemDetails: { denomination: 'Dollar' } });
    expect(result.score.score).toBe(15);
    expect(result.row('denomination')).toMatchObject({ candidateValue: 'Dollar', titleDerivedStatus: 'different', status: 'different',
      rankingContribution: { structured: true, titleDerived: false, awardedPoints: 15 } });
    expect(result.cellsFor('denomination')[2]).toContain('bg-cyan');
    expect(plain(result.cellsFor('denomination')[7]!)).toBe('different');
  });
  it.each(['Reverse Proof', 'Proof', 'Business Strike', 'First Strike', 'First Releases', 'First Day of Issue',
    'Early Releases', 'Deep Cameo', 'Cameo'])('existing designation %s has selected title evidence and visible MATCH5', designation => {
    const result = pipeline({ designation }, { title: `Collector ${designation}` });
    expect(result.score.score).toBe(5); titleAward(result, 'designation', 'designationStrikeFinish', designation, 5);
  });
  it('matching structured designation cannot hide contrary Proof title', () => {
    const result = pipeline({ designation: 'First Strike' }, { title: 'Collector Proof', designation: 'First Strike' });
    expect(result.score.score).toBe(5);
    expect(result.row('designation')).toMatchObject({ titleDerivedValue: 'Proof (detected in title)', status: 'different',
      rankingContribution: { structured: true, titleDerived: false, awardedPoints: 5 } });
    expect(plain(result.cellsFor('designation')[7]!)).toBe('different');
  });
  it.each(['1786-S coin', '1886-S coin', 'Mint mark S coin'])('existing non-US mint capture %s remains visible and scored', title => {
    const result = pipeline({ mintMark: 'S', country: 'Australia' }, { title });
    expect(result.score.score).toBe(15); titleAward(result, 'mintMark', 'mintMark', 'S', 15);
  });
  it('US O / New Orleans title equivalence is still handled by the US mint reader', () => {
    const result = pipeline({ year: '1903', mintMark: 'New Orleans', country: 'United States' }, { title: '1903-O coin' });
    expect(result.score.score).toBe(35); titleAward(result, 'mintMark', 'mintMark', 'O', 15);
  });
  it('US historic D / Dahlonega retains its year context', () => {
    const result = pipeline({ year: '1850', mintMark: 'Dahlonega', country: 'United States' }, { title: '1850-D coin' });
    expect(result.score.score).toBe(35); titleAward(result, 'mintMark', 'mintMark', 'D', 15);
  });
  it('contrary US S title rejects O mint despite matching structured New Orleans', () => {
    const result = pipeline({ year: '1903', mintMark: 'New Orleans', country: 'United States' },
      { title: '1903-S coin', mintMark: 'New Orleans' });
    expect(result.score.score).toBe(20);
    expect(result.row('mintMark')).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0, titleDerived: false } });
    expect(plain(result.cellsFor('mintMark')[7]!)).toBe('different');
  });
  it('matching structured United States keeps 2 but independently exposes contrary Canada title', () => {
    const result = pipeline({ country: 'United States' }, { title: 'Collector Canada', country: 'United States' });
    expect(result.score.score).toBe(2);
    expect(result.row('country')).toMatchObject({ candidateValue: 'United States', titleDerivedValue: 'Canada (detected in title)',
      status: 'different', rankingContribution: { awardedPoints: 2, structured: true, titleDerived: false } });
    expect(plain(result.cellsFor('country')[7]!)).toBe('different');
  });
  it('compact UnitedStates is not a newly authorized spaced-country alias', () => {
    const result = pipeline({ country: 'UnitedStates', denomination: '1c' }, { title: 'Collector United States Cent' });
    expect(result.score.score).toBe(0);
    expect(result.row('country')).toMatchObject({ titleDerivedValue: 'United States (detected in title)', status: 'different',
      rankingContribution: { awardedPoints: 0, titleDerived: false } });
  });
});

describe('Grade source-aware attribution without rewriting selected witnesses', () => {
  it.each(['1903 Collector PCGS MS63', 'Collector PCGS MS63'])('full selected title %s supports the exact grade highlight', title => {
    const result = pipeline({ grade: 'MS63' }, { title });
    expect(result.score.score).toBe(12);
    const award = result.score.awards.find(value => value.field === 'numericGrade')!;
    expect(award.evidence).toEqual([{ field: 'grade', source: 'title', value: title }]);
    titleAward(result, 'grade', 'numericGrade', 'MS63', 12);
    expect(result.row('grade').rankingContribution?.scoringEvidence?.[0]?.evidence).toEqual(award.evidence);
  });
  it.each([
    ['MS63', '1903 Collector PCGS MS64', 'different'],
    ['MS63+', '1903 Collector PCGS MS63', 'different'],
    ['MS63 PL', '1903 Collector PCGS MS63', 'unknown'],
    ['MS63', '1903 Collector PCGS MS63 NGC MS64', 'unknown'],
  ] as const)('target %s vs %s keeps strict %s and no grade highlight', (grade, title, status) => {
    const result = pipeline({ grade }, { title });
    expect(result.score.score).toBe(0);
    expect(result.row('grade')).toMatchObject({ status, rankingContribution: { awardedPoints: 0, titleDerived: false } });
    expect(result.cellsFor('grade')[4]).not.toContain('bg-violet');
  });
  it('selected structured MS63 keeps 12 but cannot conceal contrary MS64 title or change authority fields', () => {
    const input = { title: '1903 Collector PCGS MS64', grade: 'MS63', price: 12.5, currency: 'USD',
      valuationEligible: false, visualReviewStatus: 'pending', metadataRanking: {
        score: 83, rank: 7, populationId: 'offline-population', sourceId: 'offline-source',
        occurrenceKey: 'synthetic-occurrence', ordinal: 0, populationSize: 7, scorerRole: 'exact_comparable' as const,
      },
      metadataOriginOccurrenceKey: 'synthetic-occurrence', rawMetadata: { retained: 'offline' } };
    const result = pipeline({ grade: 'MS63' }, input);
    expect(result.score.score).toBe(12);
    expect(result.row('grade')).toMatchObject({ candidateValue: 'MS63', titleDerivedValue: 'MS64', status: 'different',
      rankingContribution: { awardedPoints: 12, structured: true, titleDerived: false } });
    expect(result.cellsFor('grade')[2]).toContain('bg-cyan');
    expect(result.cellsFor('grade')[4]).not.toContain('bg-violet');
    expect(plain(result.cellsFor('grade')[7]!)).toBe('different');
    for (const key of ['price', 'currency', 'valuationEligible', 'visualReviewStatus', 'metadataRanking',
      'metadataOriginOccurrenceKey', 'rawMetadata'] as const) expect(result.output[key]).toEqual(input[key]);
  });
  it.each(['stale opposed full title', 'empty witness', 'legacy missing evidence'])('%s cannot borrow the current displayed grade for attribution', kind => {
    const metadata = target({ grade: 'MS63' });
    const selectedTitle = '1904 Collector PCGS MS64';
    const award: RankingAward = { field: 'numericGrade', source: 'title', awardedPoints: 12,
      ...(kind === 'legacy missing evidence' ? {} : { evidence: [{ field: 'grade', source: 'title', value: kind === 'empty witness' ? '' : selectedTitle }] }),
    };
    const input = { title: '1903 Collector PCGS MS63', metadataMatchScore: 12, metadataScoreAwards: [award] };
    const before = structuredClone(input);
    const direct = buildMetadataFieldComparisons(metadata, input);
    accounting(direct, 12);
    expect(row(direct, 'grade')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 12, titleDerived: false } });
    expect(row(direct, 'grade').rankingContribution?.awards).toEqual([award]);
    const directSSR = renderedAccounting({ ...input, metadataFieldComparisons: direct }, direct, 12);
    expect(directSSR.cells[direct.indexOf(row(direct, 'grade'))]![4]).not.toContain('bg-violet');
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: direct });
    const actual = coinsSingleVisualScore(input, metadata);
    expect(output.metadataScoreAwards).toEqual(actual.awards);
    expect(row(output.metadataFieldComparisons, 'grade').rankingContribution?.titleDerived).toBe(true);
    expect(actual.awards[0]?.evidence?.[0]?.value).toBe(input.title);
    accounting(output.metadataFieldComparisons, actual.score);
    renderedAccounting(output, output.metadataFieldComparisons, actual.score);
    expect(input).toEqual(before);
  });
});

describe('Supported Variety matches earn actual ranking points without synthesizing awards', () => {
  it.each(['Indian Head', 'Franklin', 'Liberty'])('%s title MATCH earns the actual source-bound Variety20', variety => {
    const result = pipeline({ variety }, { title: `Collector ${variety}` });
    expect(result.score.score).toBe(20); titleAward(result, 'variety', 'variety', variety, 20);
    for (const rows of [result.direct, result.rows]) expect(row(rows, 'variety')).toMatchObject({
      titleDerivedValue: `${variety} (detected in title)`, status: 'match',
      rankingContribution: { potentialPoints: 20, awardedPoints: 20, matched: true, titleDerived: true,
        awards: [{ field: 'variety', source: 'title', awardedPoints: 20,
          evidence: [{ field: 'variety', source: 'title', value: variety }] }] },
    });
    expect(result.row('variety').scoreExplanation).toBeUndefined();
    expect(plain(result.cellsFor('variety')[6]!)).toBe('20');
    expect(result.cellsFor('variety')[4]).toContain('bg-violet');
    expect(result.cellsFor('variety')[7]).not.toContain('data-ranking-score-explanation="true"');
    expect(plain(result.cellsFor('variety')[7]!)).toBe('match');
  });
  it('structured Indian Head genuinely earns the unchanged Variety20 and needs no unscored-match explanation', () => {
    const result = pipeline({ variety: 'Indian Head' }, { title: 'Collector Indian Head', variety: 'Indian Head' });
    expect(result.score.score).toBe(20);
    expect(result.row('variety')).toMatchObject({ status: 'match', rankingContribution: { structured: true, titleDerived: false, awardedPoints: 20 } });
    expect(result.row('variety').scoreExplanation).toBeUndefined();
    expect(result.cellsFor('variety')[2]).toContain('bg-cyan');
    expect(result.cellsFor('variety')[7]).not.toContain('data-ranking-score-explanation');
  });
  it.each(['Walking Liberty', 'Liberty Walking'])('explicit approved %s title alias keeps the real Variety20', observed => {
    const result = pipeline({ variety: 'Walking Liberty' }, { title: `Collector ${observed} Half Dollar` });
    expect(result.score.score).toBe(20); titleAward(result, 'variety', 'variety', observed, 20);
  });
  it('Morgan remains the existing first capture before VAM 2, with no new precedence rule', () => {
    const result = pipeline({ variety: 'VAM 2' }, { title: '1903 Morgan Dollar VAM 2' });
    expect(result.score.score).toBe(0);
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'Morgan (detected in title)', status: 'different',
      rankingContribution: { awardedPoints: 0, titleDerived: false } });
  });
  it('structured VAM 2 retains scorer precedence despite independently contrary Morgan title', () => {
    const result = pipeline({ variety: 'VAM 2' }, { title: '1903 Morgan Dollar VAM 2', variety: 'VAM 2' });
    expect(result.score.score).toBe(20);
    expect(result.row('variety')).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 20, structured: true, titleDerived: false } });
    expect(plain(result.cellsFor('variety')[7]!)).toBe('different');
  });
});

describe('Direct transport defense, complete totals, and scope boundaries', () => {
  it('exact duplicate transported year awards are owned once already in the direct builder', () => {
    const metadata = target({ year: '1903' });
    const listing = { title: '1903 Collector coin' };
    const score = coinsSingleVisualScore(listing, metadata);
    expect(score.score).toBe(20);
    const input = { ...listing, metadataMatchScore: score.score, metadataScoreAwards: [...score.awards, ...structuredClone(score.awards)] };
    const before = structuredClone(input);
    const direct = buildMetadataFieldComparisons(metadata, input);
    accounting(direct, 20);
    expect(row(direct, 'year').rankingContribution?.awards).toEqual(score.awards);
    renderedAccounting({ ...input, metadataFieldComparisons: direct }, direct, 20);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: direct });
    expect(output.metadataScoreAwards).toEqual(score.awards);
    accounting(output.metadataFieldComparisons, 20); renderedAccounting(output, output.metadataFieldComparisons, 20);
    expect(withMetadataFieldComparisons(metadata, output)).toEqual(output); expect(input).toEqual(before);
  });
  it('40-row cap preserves active raw20 even when no candidate earns it', () => {
    const extra = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`providerInfo${index}`, `offline-${index}`]));
    const result = pipeline({ ...extra, isGraded: 'No' }, { title: 'Collector coin', itemDetails: extra });
    pool(result, true); expect(result.score.score).toBe(0); expect(result.rows).toHaveLength(40);
  });
  it.each(['raw', 'graded'] as const)('fully populated %s model remains exactly 100 with one grading pool', state => {
    const details = { year: '1903', denomination: 'Dollar', mintMark: 'S', variety: 'Morgan',
      designation: 'First Strike', composition: 'Silver', country: 'United States',
      ...(state === 'raw' ? { isGraded: 'No' } : { isGraded: 'Yes', grade: 'MS63', certificationCompany: 'PCGS' }) };
    const result = pipeline(details, { title: 'Collector coin', itemDetails: { ...details } });
    pool(result, state === 'raw'); expect(result.score.score).toBe(100);
    expect(result.html).toContain('potential 100/100; available 100');
    expect(result.score.awards.filter(award => ['isGraded', 'numericGrade', 'gradingCompany'].includes(award.field))
      .reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(20);
  });
  it.each(['unknown', 'other'])('explicit Coins/%s keeps legacy weights and does not acquire SingleCoin display policy', itemType => {
    const metadata = target({ isGraded: 'No', year: '1903' }, '1903 Collector', 'coins', itemType);
    const listing = { title: '1903 Collector', itemDetails: { isGraded: 'No' } };
    const actual = coinsSingleVisualScore(listing, metadata);
    expect(actual.score).toBe(40); // Explicit call is not automatic scope authorization.
    const awards: RankingAward[] = [{ field: 'yearDate', source: 'title', awardedPoints: 15,
      evidence: [{ field: 'year', source: 'title', value: '1903' }] }];
    const input = { ...listing, metadataMatchScore: 15, metadataScoreAwards: awards };
    const before = structuredClone(input), direct = buildMetadataFieldComparisons(metadata, input);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: direct });
    for (const rows of [direct, output.metadataFieldComparisons]) {
      // Legacy generic Coins attaches the same year award to year/yearDate.
      // Keep that out-of-scope contract; actual SSR still owns the award once.
      expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(30);
      expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
      expect(rows.some(value => value.scoreComponent || value.scoreExplanation || value.fieldKey === 'coinSubtype')).toBe(false);
      expect(row(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(0);
      expect(row(rows, 'numericGrade').rankingContribution?.potentialPoints).toBe(12);
      expect(row(rows, 'grade').rankingContribution?.potentialPoints).toBe(0);
      expect(row(rows, 'mintMark').rankingContribution?.potentialPoints).toBe(10);
      expect(row(rows, 'variety').rankingContribution?.potentialPoints).toBe(10);
    }
    expect(output.metadataMatchScore).toBe(15); expect(output.metadataScoreAwards).toBe(awards);
    renderedAccounting(output, output.metadataFieldComparisons, 15); expect(input).toEqual(before);
  });
  it('Paper Money uses its actual scorer, retains its existing raw pool display, and never injects SingleCoin markers', () => {
    const metadata = target({ isGraded: 'No', year: '1903' }, '1903 Collector note', 'paper_money', 'single_note');
    const listing = { title: '1903 Collector note', isGraded: 'No' };
    const score = paperMoneyVisualScore(listing, metadata);
    const input = { ...listing, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
    const before = structuredClone(input), direct = buildMetadataFieldComparisons(metadata, input);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: direct });
    expect(output.metadataScoreAwards).toBe(score.awards); expect(output.metadataMatchScore).toBe(score.score);
    for (const rows of [direct, output.metadataFieldComparisons]) {
      expect(rows.some(value => value.scoreComponent || value.scoreExplanation || value.fieldKey === 'coinSubtype')).toBe(false);
      expect(row(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(0);
      expect(row(rows, 'numericGrade').rankingContribution?.potentialPoints).toBe(12);
      expect(row(rows, 'grade').rankingContribution?.potentialPoints).toBe(0);
      expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    }
    // Paper Money's retained raw20/potential0 is out of this SingleCoin repair scope.
    const rendered = render(output);
    expect(rendered.cells.reduce((sum, cells) => sum + Number(plain(cells[6]!)), 0)).toBe(score.score);
    expect(input).toEqual(before);
  });
  it('CoinSet retains its actual 75-point title score and unchanged non-SingleCoin projection', () => {
    const title = '1950 United States Silver Mint Set';
    const metadata = target({ setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set',
      numberOfCoins: 5, originalPackagingIncluded: 'No' }, title, 'coins', 'coin_set');
    const listing = { title }, score = coinsSetVisualScore(listing, metadata);
    expect(score.score).toBe(75);
    const input = { ...listing, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
    const before = structuredClone(input), direct = buildMetadataFieldComparisons(metadata, input);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataFieldComparisons: direct });
    for (const rows of [direct, output.metadataFieldComparisons]) {
      accounting(rows, score.score);
      expect(rows.some(value => value.scoreComponent || value.scoreExplanation || value.fieldKey === 'coinSubtype')).toBe(false);
    }
    expect(output.metadataScoreAwards).toBe(score.awards);
    renderedAccounting(output, output.metadataFieldComparisons, score.score);
    expect(withMetadataFieldComparisons(metadata, output)).toEqual(output); expect(input).toEqual(before);
  });
});
