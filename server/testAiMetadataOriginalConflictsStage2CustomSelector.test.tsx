import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw Error('Live models forbidden'); } }));
import { buildVisualTargetMetadata, comicsSingleVisualScore, videoGameGameVisualScore, annotatePreVisualComparableScores, buildMetadataFieldComparisons, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

type Fields = Record<string, unknown>;
const wrappers: [string, (fields: Fields) => Fields][] = [
  ['root', fields => fields],
  ['itemDetails', fields => ({ itemDetails: fields })],
  ['fullItemDetails', fields => ({ fullItemDetails: fields })],
  ['JSON', fields => ({ fullItemDetails: JSON.stringify(fields) })],
];
const scenarios = [
  { id: 'Comics ordinary company', category: 'comics', itemType: 'single_issue', details: { gradingCompany: 'CGC', grade: '9.8' }, concrete: 'gradingCompany', custom: 'customGradingCompany', value: 'CGC', contrary: 'CBCS', component: 'gradingCompany', owner: 'certificationCompany', expectedTotal: 25 },
  { id: 'Game ordinary grade', category: 'video_games', itemType: 'game', details: { grade: '9' }, concrete: 'grade', custom: 'customGrade', value: '9', contrary: '8', component: 'grade', owner: 'grade', expectedTotal: 20 },
] as const;

describe('Stage2 RF-01: inactive custom selectors preserve valid original values', () => {
  for (const scenario of scenarios) for (const [wrapperName, wrap] of wrappers) {
    for (const arrays of [false, true]) it(`${scenario.id}/${wrapperName}/${arrays ? 'scalar arrays' : 'scalars'}`, () => {
      const fields: Fields = { ...scenario.details, [scenario.concrete]: arrays ? [scenario.value, scenario.value] : scenario.value, [scenario.custom]: arrays ? [scenario.contrary] : scenario.contrary };
      const candidate = { title: '', ...wrap(fields) };
      const original = JSON.stringify(candidate);
      const target = buildVisualTargetMetadata({ title: 'Neutral collectible', category: scenario.category, itemType: scenario.itemType, fullItemDetails: { ...scenario.details } });
      const score = scenario.category === 'comics' ? comicsSingleVisualScore(candidate, target) : videoGameGameVisualScore(candidate, target);
      expect(score.score).toBe(scenario.expectedTotal);
      expect(score.awards.filter(a => a.field === scenario.component)).toHaveLength(1);
      expect(score.awards.find(a => a.field === scenario.component)).toMatchObject({ awardedPoints: 10, source: 'structured' });
      const annotated = annotatePreVisualComparableScores([candidate], target)[0];
      const built = buildMetadataFieldComparisons(target, annotated);
      const projected = withMetadataFieldComparisons(target, annotated);
      for (const rows of [built, projected.metadataFieldComparisons]) {
        const row = rows.find(r => r.fieldKey === scenario.owner)!;
        expect(row).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 10, structured: true, titleDerived: false } });
        expect(row.candidateValue).toContain(scenario.value);
        expect(row.candidateValue).not.toContain('Conflicted');
        expect(rows.reduce((sum, r) => sum + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score.score);
        expect(rows.reduce((sum, r) => sum + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
      }
      const html = renderToStaticMarkup(<MetadataComparisonTable listing={projected} />);
      expect(html).toContain(scenario.value);
      expect(html).toContain(scenario.contrary);
      expect(html).toContain('bg-cyan');
      expect(withMetadataFieldComparisons(target, projected).metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);
      expect(JSON.stringify(candidate)).toBe(original);
    });
    it(`${scenario.id}/${wrapperName}/active Other recovery`, () => {
      const fields: Fields = { ...scenario.details, [scenario.concrete]: 'Other', [scenario.custom]: scenario.value };
      const candidate = { title: '', ...wrap(fields) };
      const target = buildVisualTargetMetadata({ title: 'Neutral collectible', category: scenario.category, itemType: scenario.itemType, fullItemDetails: { ...scenario.details } });
      const score = scenario.category === 'comics' ? comicsSingleVisualScore(candidate, target) : videoGameGameVisualScore(candidate, target);
      expect(score.awards.filter(a => a.field === scenario.component)).toHaveLength(1);
      expect(score.awards.find(a => a.field === scenario.component)?.awardedPoints).toBe(10);
      const out = withMetadataFieldComparisons(target, annotatePreVisualComparableScores([candidate], target)[0]);
      expect(out.metadataFieldComparisons.find(r => r.fieldKey === scenario.owner)).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 10 } });
    });
  }
});
