import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-points-audit-synthetic-only' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw Error('No model calls in points audit'); }) }));
vi.mock('./db', () => ({ getDb: vi.fn(() => { throw Error('No DB in points audit'); }), requireDb: vi.fn(() => { throw Error('No DB in points audit'); }) }));
import { buildVisualTargetMetadata, coinsSingleVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, coinsSingleVisualCap,
  type VisualSourceCandidate, type MetadataFieldComparison } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

const fields = [
  ['year', 'yearDate', 20, '1903'], ['denomination', 'denomination', 15, '1 Dollar'],
  ['mintMark', 'mintMark', 15, 'S'], ['variety', 'variety', 20, 'Morgan'],
  ['grade', 'numericGrade', 12, 'MS63'], ['certificationCompany', 'gradingCompany', 8, 'PCGS'],
  ['designation', 'designationStrikeFinish', 5, 'First Strike'], ['composition', 'compositionMetal', 3, 'Silver'],
  ['country', 'countryIssuingAuthority', 2, 'United States'],
] as const;
const details = { series: 'Morgan Dollar', year: '1903', denomination: '1 Dollar', mintMark: 'S', variety: 'Morgan',
  grade: 'MS63', certificationCompany: 'PCGS', designation: 'First Strike', composition: 'Silver', country: 'United States', isGraded: 'Yes' };
const title = '1903-S Morgan Silver Dollar United States PCGS MS63 First Strike';
const metadata = (values: Record<string, unknown> = details, name = title, itemType = 'single_coin') =>
  buildVisualTargetMetadata({ title: name, category: 'coins', itemType, fullItemDetails: values });
const candidate = (values: Record<string, unknown> = details, name = 'Collector coin'): VisualSourceCandidate => ({
  title: name, itemDetails: values, imageUrl: 'https://example.test/offline-coin.jpg', price: 6.24, currency: 'USD', endedAt: '2026-11-20',
});
const row = (rows: MetadataFieldComparison[], key: string) => {
  const matches = rows.filter(value => value.fieldKey === key);
  expect(matches, `one ${key} row`).toHaveLength(1); return matches[0]!;
};
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
function render(listing: Record<string, unknown>) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(value =>
    [...value[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]!));
  return { html, cells };
}
function accounting(rows: MetadataFieldComparison[], score: number, raw = false) {
  expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(rows.reduce((sum, value) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score);
  for (const value of rows) {
    const contribution = value.rankingContribution;
    expect(contribution?.awardedPoints ?? 0, `${value.fieldKey} score <= potential`).toBeLessThanOrEqual(contribution?.potentialPoints ?? 0);
  }
  expect(row(rows, 'isGraded').rankingContribution?.potentialPoints).toBe(raw ? 20 : 0);
  for (const [key, , points] of fields) expect(row(rows, key).rankingContribution?.potentialPoints).toBe(raw && ['grade', 'certificationCompany'].includes(key) ? 0 : points);
  const awards = rows.flatMap(value => value.rankingContribution?.awards ?? []);
  expect(new Set(awards.map(award => `${award.field}|${award.source}|${award.awardedPoints}`)).size).toBe(awards.length);
}
function pipeline(input = candidate(), target = metadata(), raw = false) {
  const before = structuredClone(input);
  const score = coinsSingleVisualScore(input, target);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
  const direct = buildMetadataFieldComparisons(target, scored);
  const output = withMetadataFieldComparisons(target, { ...scored, metadataFieldComparisons: direct });
  for (const rows of [direct, output.metadataFieldComparisons]) accounting(rows, score.score, raw);
  const rendered = render(output);
  expect(rendered.cells).toHaveLength(output.metadataFieldComparisons.length);
  expect(rendered.cells.every(cells => cells.length === 8)).toBe(true);
  expect(rendered.cells.reduce((sum, cells) => sum + Number(plain(cells[5]!)), 0)).toBe(100);
  expect(rendered.cells.reduce((sum, cells) => sum + Number(plain(cells[6]!)), 0)).toBe(score.score);
  for (const cells of rendered.cells) expect(Number(plain(cells[6]!))).toBeLessThanOrEqual(Number(plain(cells[5]!)));
  expect(rendered.html).not.toContain(`reported ${score.score}`);
  expect(withMetadataFieldComparisons(target, output)).toEqual(output);
  expect(input).toEqual(before);
  return { score, direct, output, rows: output.metadataFieldComparisons, ...rendered };
}

describe('Single Coin complete row-level points audit', () => {
  it.each(fields)('aligns actual structured %s values/potential/score/result/source and rendered columns', (key, component, points, value) => {
    const result = pipeline(); expect(result.score.score).toBe(100);
    const compared = row(result.rows, key);
    expect(compared).toMatchObject({ candidateValue: value, status: 'match', rankingContribution: { potentialPoints: points, awardedPoints: points, structured: true } });
    expect(compared.rankingContribution?.awards?.[0]?.field).toBe(component);
    const cells = result.cells[result.rows.indexOf(compared)]!;
    expect(cells.map(plain).slice(5)).toEqual([String(points), String(points), 'match']);
    expect(cells[2]).toContain('bg-cyan');
  });
  it.each(fields.filter(([key]) => key !== 'mintMark'))('aligns actual title %s values/potential/score/result/source and rendered columns', (key, component, points) => {
    const result = pipeline(candidate({}, title));
    const compared = row(result.rows, key);
    expect(result.score.awards.find(award => award.field === component)?.awardedPoints).toBe(points);
    expect(compared.candidateValue).toBe('Unknown');
    expect(compared.titleDerivedValue).not.toBe('Unknown');
    expect(compared).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: points, titleDerived: true, structured: false } });
    const cells = result.cells[result.rows.indexOf(compared)]!;
    expect(cells.map(plain).slice(5)).toEqual([String(points), String(points), 'match']);
    expect(cells[4]).toContain('bg-violet');
  });
  it.each(['structured', 'title'] as const)('fixes the screenshot IsGraded and IndianHead Variety with %s evidence', source => {
    const target = metadata({ year: '1886', denomination: '1c', variety: 'Indian Head', composition: 'Bronze', country: 'United States', isGraded: 'No' }, 'Antique 1886 Type 2 Indian Head Cent');
    const values = source === 'structured' ? { year: '1886', denomination: '1c', variety: 'Indian Head', isGraded: 'No' } : {};
    const result = pipeline(candidate(values, '1886 INDIAN HEAD CENT 1C raw'), target, true);
    expect(result.score.score).toBe(75);
    expect(row(result.rows, 'isGraded')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 20, awardedPoints: 20 } });
    expect(row(result.rows, 'variety')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 20, awardedPoints: 20,
      structured: source === 'structured', titleDerived: source === 'title' } });
    if (source === 'title') {
      expect(row(result.rows, 'variety').scoreExplanation).toBeUndefined();
      expect(result.html).not.toContain('Metadata match only; no ranking points awarded.');
      expect(result.score.awards.filter(award => award.field === 'variety')).toEqual([{ field: 'variety', source: 'title', awardedPoints: 20,
        evidence: [{ field: 'variety', source: 'title', value: 'INDIAN HEAD' }] }]);
    }
    for (const key of ['grade', 'certificationCompany']) expect(row(result.rows, key).rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0, matched: false });
  });

  const targetStates = [
    ['explicit No', { isGraded: 'No' }, true], ['Boolean false', { isGraded: false }, true],
    ['grade Raw only stays unknown', { grade: 'Raw' }, false], ['title raw', {}, true],
    ['explicit Yes', { isGraded: 'Yes' }, false], ['unknown', { isGraded: 'Unknown' }, false],
    ['conflicted', { isGraded: 'No', grade: 'MS63', certificationCompany: 'PCGS' }, false],
  ] as const;
  const candidateStates = [
    ['raw', { isGraded: 'No' }, 'Collector coin raw'], ['graded', { isGraded: 'Yes', grade: 'MS63', certificationCompany: 'PCGS' }, 'Collector coin'],
    ['unknown', {}, 'Collector coin'], ['conflicted', { isGraded: 'No', grade: 'MS63', certificationCompany: 'PCGS' }, 'Collector coin'],
  ] as const;
  it.each(targetStates.flatMap(([targetLabel, targetValues, raw]) => candidateStates.map(([candidateLabel, candidateValues, candidateTitle]) =>
    ({ targetLabel, targetValues, raw, candidateLabel, candidateValues, candidateTitle }))))('uses target-dependent grading potential for $targetLabel / $candidateLabel', ({ targetLabel, targetValues, raw, candidateLabel, candidateValues, candidateTitle }) => {
    const target = metadata({ year: '1903', denomination: '1 Dollar', country: 'United States', ...targetValues }, targetLabel === 'title raw' ? '1903 coin raw' : '1903 coin');
    const result = pipeline(candidate({ year: '1903', denomination: '1 Dollar', ...candidateValues }, candidateTitle), target, raw);
    expect(result.score.awards.find(award => award.field === 'isGraded')?.awardedPoints ?? 0).toBe(raw && candidateLabel === 'raw' ? 20 : 0);
  });
  it.each([false, true])('retains applicable raw potential through the 40-row cap without awards=%s', awarded => {
    const extra = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`providerInfo${index}`, `offline-${index}`]));
    const target = metadata({ ...extra, isGraded: 'No' }, 'Collector coin');
    const input = candidate(awarded ? { ...extra, isGraded: 'No' } : extra);
    const result = pipeline(input, target, true);
    expect(result.rows).toHaveLength(40);
    expect(row(result.rows, 'isGraded').rankingContribution?.awardedPoints).toBe(awarded ? 20 : 0);
  });
  it('rebuilds stale raw/grade potentials without changing occurrence, visual or financial facts', () => {
    const target = metadata({ isGraded: 'No', year: '1903' }, 'Collector coin');
    const input = { ...candidate({ isGraded: 'No', year: '1903' }), metadataMatchScore: 999, metadataScoreAwards: [{ field: 'numericGrade', awardedPoints: 12, source: 'structured' }],
      metadataFieldComparisons: [{ fieldKey: 'isGraded', targetField: 'Is Graded', rankingContribution: { potentialPoints: 0, awardedPoints: 20 } }],
      metadataRanking: { score: 83, rank: 7 }, visualReviewStatus: 'match', valuationEligible: false, rawMetadata: { intact: true } };
    const before = structuredClone(input); const output = withMetadataFieldComparisons(target, input);
    accounting(output.metadataFieldComparisons, 40, true);
    for (const key of ['metadataRanking', 'visualReviewStatus', 'valuationEligible', 'rawMetadata'] as const) expect(output[key]).toEqual(input[key]);
    expect(input).toEqual(before);
  });
  it('keeps minimum and numerical caps unchanged', () => {
    for (const [score, cap] of [[59, 0], [60, 4], [69, 4], [70, 4], [80, 6], [90, 8], [100, 8]]) expect(coinsSingleVisualCap(score!)).toBe(cap);
  });
});
