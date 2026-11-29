import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw Error('Live models forbidden'); } }));
import { buildVisualTargetMetadata, comicsSingleVisualScore, videoGameGameVisualScore, annotatePreVisualComparableScores, buildMetadataFieldComparisons, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
type Fields = Record<string, unknown>;
const wrappers: [string, (fields: Fields) => Fields][] = [
  ['root', f => f], ['object', f => ({ fullItemDetails: f })], ['JSON', f => ({ fullItemDetails: JSON.stringify(f) })],
];
const scenarios = [
  { id: 'Comics dotted company', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { 'grading.Company': 'CGC', customGradingCompany: 'CBCS', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 10, total: 25, status: 'match' },
  { id: 'Game dotted grade', category: 'video_games', itemType: 'game', details: { grade: '9' }, fields: { 'g.r.a.d.e': '9', customGrade: '8' }, component: 'grade', owner: 'grade', points: 10, total: 20, status: 'match' },
  { id: 'Comics paired custom aliases', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { gradingCompany: 'CGC', certificationCompany: 'Other', customGradingCompany: 'CBCS', customCertificationCompany: 'CGC', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 10, total: 25, status: 'match' },
  { id: 'Comics dotted scalar arrays', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { 'grading.Company': ['CGC', 'CGC'], customGradingCompany: ['CBCS'], grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 10, total: 25, status: 'match' },
  { id: 'Game dotted scalar arrays', category: 'video_games', itemType: 'game', details: { grade: '9' }, fields: { 'g.r.a.d.e': ['9', '9'], customGrade: ['8'] }, component: 'grade', owner: 'grade', points: 10, total: 20, status: 'match' },
  { id: 'Comics only-custom fallback', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { customGradingCompany: 'CGC', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 10, total: 25, status: 'match' },
  // Custom grade recovery supplies Grade10, not an invented graded-state bonus.
  { id: 'Game only-custom fallback', category: 'video_games', itemType: 'game', details: { grade: '9' }, fields: { customGrade: '9' }, component: 'grade', owner: 'grade', points: 10, total: 10, status: 'match' },
  { id: 'Comics placeholder custom fallback', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { gradingCompany: 'Unknown', customGradingCompany: 'CGC', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 10, total: 25, status: 'match' },
  { id: 'Game placeholder custom fallback', category: 'video_games', itemType: 'game', details: { grade: '9' }, fields: { grade: 'Unknown', customGrade: '9' }, component: 'grade', owner: 'grade', points: 10, total: 10, status: 'match' },
  { id: 'Comics genuine independently active Other opposition', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { gradingCompany: 'CGC', certificationCompany: 'Other', customGradingCompany: 'CGC', customCertificationCompany: 'CBCS', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 0, total: 15, status: 'different' },
  { id: 'Comics genuine alias opposition', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { 'grading.Company': 'CGC', certificationCompany: 'CBCS', customGradingCompany: 'CGC', grade: '9.8' }, component: 'gradingCompany', owner: 'certificationCompany', points: 0, total: 15, status: 'different' },
  { id: 'Comics genuine nested wrapper opposition', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, fields: { 'grading.Company': 'CGC', customGradingCompany: 'CBCS', grade: '9.8', itemDetails: { gradingCompany: 'CBCS' } }, component: 'gradingCompany', owner: 'certificationCompany', points: 0, total: 15, status: 'different' },
] as const;
for (const s of scenarios) for (const [name, wrap] of wrappers) it(`Stage2 selector edge ${s.id}/${name}`, () => {
  const candidate = { title: '', ...wrap({ ...s.fields }) };
  const original = JSON.stringify(candidate);
  const target = buildVisualTargetMetadata({ title: 'Neutral collectible', category: s.category, itemType: s.itemType, fullItemDetails: { ...s.details } });
  const score = s.category === 'comics' ? comicsSingleVisualScore(candidate, target) : videoGameGameVisualScore(candidate, target);
  expect(score.score).toBe(s.total);
  expect(score.awards.filter(a => a.field === s.component)).toHaveLength(s.points ? 1 : 0);
  expect(score.awards.find(a => a.field === s.component)?.awardedPoints ?? 0).toBe(s.points);
  if (s.points) expect(score.awards.find(a => a.field === s.component)).toMatchObject({ source: 'structured' });
  const annotated = annotatePreVisualComparableScores([candidate], target)[0];
  const output = withMetadataFieldComparisons(target, annotated);
  for (const rows of [buildMetadataFieldComparisons(target, annotated), output.metadataFieldComparisons]) {
    expect(rows.find(r => r.fieldKey === s.owner)).toMatchObject({ status: s.status, rankingContribution: { awardedPoints: s.points } });
    expect(rows.reduce((sum, r) => sum + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(s.total);
    expect(rows.reduce((sum, r) => sum + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  }
  const html = renderToStaticMarkup(<MetadataComparisonTable listing={output} />);
  expect(html).toMatch(new RegExp(`>${s.status}(?:<div\\b|</td>)`));
  if (s.points) expect(html).toContain('bg-cyan');
  expect(withMetadataFieldComparisons(target, output).metadataFieldComparisons).toEqual(output.metadataFieldComparisons);
  expect(JSON.stringify(candidate)).toBe(original);
});
