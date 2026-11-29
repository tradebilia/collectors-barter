import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw Error('Stage2 forbids model calls'); } }));
import { buildVisualTargetMetadata, comicsSingleVisualScore, originalArtMarketRelevanceScore, annotateOriginalArtMarketCandidates, annotatePreVisualComparableScores, buildMetadataFieldComparisons, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import type { MetadataFieldComparison } from './testAiVisualSourceFilter';
type Case = { id: string; family: string; kind: 'contested' | 'control' | 'deferred'; target: Record<string, unknown>; candidate: any; desired: Record<string, number>; status?: Record<string, string>; type?: string; targetTitle?: string; original?: string[] };
const cases: Case[] = [
  { id: 'grade-alias-D23', family: 'grade', kind: 'contested', target: { grade: '9.8', publisher: 'Marvel' }, candidate: { title: 'Unrelated', grade: '9.8', numericGrade: '9.6', itemDetails: { publisher: 'Marvel' } }, desired: { grade: 0, publisher: 10 }, status: { grade: 'different' }, original: ['D23 independent grade conflict {"grade":"9.8","numericGrade":"9.6"} vetoes grade award'] },
  { id: 'grade-wrapper-D23', family: 'grade', kind: 'contested', target: { grade: '9.8' }, candidate: { title: 'Unrelated', grade: '9.8', itemDetails: { grade: '9.6' } }, desired: { grade: 0 }, status: { grade: 'different' }, original: ['D23 independent grade conflict {"grade":"9.8","itemDetails":{"grade":"9.6"}} vetoes grade award'] },
  { id: 'grade-normalized-label', family: 'grade', kind: 'contested', target: { grade: '9.8' }, candidate: { title: 'Unrelated', itemDetails: { grade: '9.8', Grade: '9.6' } }, desired: { grade: 0 }, status: { grade: 'different' } },
  { id: 'grade-aspect-values', family: 'grade', kind: 'contested', target: { grade: '9.8' }, candidate: { title: 'Unrelated', grade: '9.8', localizedAspects: [{ name: 'Grade', values: ['9.8', '9.6'] }] }, desired: { grade: 0 }, status: { grade: 'different' } },
  { id: 'grade-equivalent-duplicates', family: 'grade', kind: 'control', target: { grade: '9.8' }, candidate: { title: 'CGC 9.8', grade: '9.8', numericGrade: '9.80', itemDetails: { Grade: '9.800' }, localizedAspects: [{ name: 'Grade', values: ['9.8', '9.80'] }] }, desired: { grade: 15 }, status: { grade: 'match' } },
  { id: 'grade-equivalent-aspect-only', family: 'grade', kind: 'contested', target: { grade: '9.8' }, candidate: { title: 'Unrelated', localizedAspects: [{ name: 'Grade', values: ['9.8', '9.80'] }] }, desired: { grade: 15 }, status: { grade: 'match' } },
  { id: 'grade-missing-alias', family: 'grade', kind: 'control', target: { grade: '9.8' }, candidate: { title: 'Unrelated', grade: '9.8', numericGrade: 'Unknown' }, desired: { grade: 15 }, status: { grade: 'match' } },
  { id: 'grade-different', family: 'grade', kind: 'control', target: { grade: '9.8' }, candidate: { title: 'Unrelated', grade: '9.6' }, desired: { grade: 0 }, status: { grade: 'different' } },
  { id: 'grade-unknown', family: 'grade', kind: 'control', target: { grade: '9.8' }, candidate: { title: 'Unrelated' }, desired: { grade: 0 }, status: { grade: 'unknown' } },
  { id: 'grade-title-qualifier', family: 'grade', kind: 'control', target: { grade: '9.8 OC' }, candidate: { title: 'Spawn #300 CGC 9.8 OC' }, desired: { grade: 15 }, status: { grade: 'match' } },
  { id: 'grade-qualifier-uncertainty', family: 'grade', kind: 'control', target: { grade: '9.8 OC' }, candidate: { title: 'Unrelated', grade: '9.8' }, desired: { grade: 0 }, status: { grade: 'unknown' } },
  { id: 'grader-alias-D24', family: 'gradingCompany', kind: 'contested', target: { grade: '9.8', gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated', grade: '9.8', gradingCompany: 'CGC Comics', itemDetails: { grader: 'CBCS' } }, desired: { gradingCompany: 0, grade: 15 }, status: { certificationCompany: 'different' }, original: ['D24 independent grader aliases differ: no grader award'] },
  { id: 'grader-wrapper', family: 'gradingCompany', kind: 'contested', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated', gradingCompany: 'CGC Comics', structuredMetadata: { gradingCompany: 'CBCS' } }, desired: { gradingCompany: 0 }, status: { certificationCompany: 'different' } },
  { id: 'grader-aspect-values', family: 'gradingCompany', kind: 'contested', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated', gradingCompany: 'CGC Comics', localizedAspects: [{ name: 'Grading Company', values: ['CGC', 'CBCS'] }] }, desired: { gradingCompany: 0 }, status: { certificationCompany: 'different' } },
  { id: 'grader-equivalent-duplicates', family: 'gradingCompany', kind: 'control', target: { gradingCompany: 'CGC' }, candidate: { title: 'Unrelated', gradingCompany: 'CGC', itemDetails: { grader: 'CGC Comics' }, localizedAspects: [{ name: 'Certification Company', values: ['CGC', 'CGC Comics'] }] }, desired: { gradingCompany: 10 }, status: { certificationCompany: 'match' } },
  { id: 'grader-equivalent-aspect-only', family: 'gradingCompany', kind: 'contested', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated', localizedAspects: [{ name: 'Grading Company', values: ['CGC', 'CGC Comics'] }] }, desired: { gradingCompany: 10 }, status: { certificationCompany: 'match' } },
  { id: 'grader-original-spelling', family: 'gradingCompany', kind: 'control', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated', gradingCompany: 'CGC Comics' }, desired: { gradingCompany: 10 }, status: { certificationCompany: 'match' } },
  { id: 'grader-title', family: 'gradingCompany', kind: 'control', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Spawn #300 CGC 9.8' }, desired: { gradingCompany: 10 }, status: { certificationCompany: 'match' } },
  { id: 'grader-missing', family: 'gradingCompany', kind: 'control', target: { gradingCompany: 'CGC Comics' }, candidate: { title: 'Unrelated' }, desired: { gradingCompany: 0 }, status: { certificationCompany: 'unknown' } },
  { id: 'publisher-title-D11', family: 'literal-title', kind: 'contested', target: { publisher: 'Marvel', grade: '9.8' }, candidate: { title: 'Marvel', grade: '9.8', itemDetails: { publisher: 'DC' } }, desired: { publisher: 0, grade: 15 }, status: { publisher: 'different' }, original: ['D11 conflicting structured publisher and title must not earn points or render MATCH', 'conflict Single Comic owner publisher: different structured value vetoes matching title'] },
  { id: 'comic-title-D26', family: 'literal-title', kind: 'contested', target: { comicTitle: 'Spawn', issueNumber: '300' }, candidate: { title: 'Spawn #300', itemDetails: { comicTitle: 'Batman', issueNumber: '300' } }, desired: { comicTitle: 0, issueNumber: 20 }, status: { comicTitle: 'different' }, original: ['conflict Single Comic owner comicTitle: different structured value vetoes matching title'] },
  { id: 'publisher-wrapper-opposition', family: 'literal-title', kind: 'contested', target: { publisher: 'Marvel' }, candidate: { title: 'Unrelated', publisher: 'Marvel', structuredMetadata: { publisher: 'DC' } }, desired: { publisher: 0 }, status: { publisher: 'different' } },
  { id: 'comic-title-alias-opposition', family: 'literal-title', kind: 'contested', target: { comicTitle: 'Spawn' }, candidate: { title: 'Spawn', itemDetails: { comicTitle: 'Spawn', series: 'Batman' } }, desired: { comicTitle: 0 }, status: { comicTitle: 'different' } },
  { id: 'publisher-equivalent-duplicates', family: 'literal-title', kind: 'control', target: { publisher: 'Marvel' }, candidate: { title: 'Marvel', publisher: 'Marvel', localizedAspects: [{ name: 'Publisher', values: ['Marvel', 'marvel'] }] }, desired: { publisher: 10 }, status: { publisher: 'match' } },
  { id: 'publisher-title-only', family: 'literal-title', kind: 'control', target: { publisher: 'Marvel' }, candidate: { title: 'Marvel' }, desired: { publisher: 10 }, status: { publisher: 'match' } },
  { id: 'comic-title-ASM-alias', family: 'literal-title', kind: 'control', target: { comicTitle: 'The Amazing Spider-Man' }, candidate: { title: 'ASM #129', itemDetails: { comicTitle: 'Amazing Spider-Man', series: 'ASM' } }, desired: { comicTitle: 20 }, status: { comicTitle: 'match' } },
  { id: 'comic-title-structured-only', family: 'literal-title', kind: 'control', target: { comicTitle: 'Spawn' }, candidate: { title: 'Unrelated', itemDetails: { comicTitle: 'Spawn' } }, desired: { comicTitle: 20 }, status: { comicTitle: 'match' } },
  { id: 'raw-compatible-state-pool', family: 'grading-boundary', kind: 'control', target: { isGraded: 'No' }, candidate: { title: 'Unrelated Ungraded', isGraded: 'No', graded: false, itemDetails: { gradingStatus: 'Raw' } }, desired: { isGraded: 25, grade: 0, gradingCompany: 0 }, status: { isGraded: 'match' } },
  { id: 'raw-conflicted-state-pool', family: 'grading-boundary', kind: 'control', target: { isGraded: 'No' }, candidate: { title: 'Unrelated', isGraded: 'No', graded: true }, desired: { isGraded: 0, grade: 0, gradingCompany: 0 }, status: { isGraded: 'unknown' } },
  { id: 'variant-complementary-description-state', family: 'deferred-context', kind: 'control', target: { variantDescription: 'Sketch' }, candidate: { title: 'Unrelated', itemDetails: { variantDescription: 'Sketch', variantCover: 'Yes' } }, desired: { variant: 10 } },
  { id: 'original-art-stays-relevance', family: 'deferred-context', kind: 'control', type: 'original_art', target: { artistName: 'Todd McFarlane' }, candidate: { title: 'Unrelated', itemDetails: { creator: 'Todd McFarlane' } }, desired: { artistName: 30 } },
  { id: 'lot-stays-context', family: 'deferred-context', kind: 'control', type: 'collection_lot', target: { numberOfComics: 20 }, candidate: { title: '20 comics', itemDetails: { numberOfComics: 20 }, metadataMatchScore: 100, metadataScoreAwards: [{ field: 'publisher', source: 'combined', awardedPoints: 10 }] }, desired: { publisher: 0 } },
  { id: 'generic-spider-man-not-ASM', family: 'literal-title', kind: 'control', target: { comicTitle: 'The Amazing Spider-Man' }, candidate: { title: 'Spider-Man #129' }, desired: { comicTitle: 0 } },
  { id: 'grade-significant-qualifier-difference', family: 'grade', kind: 'control', target: { grade: '9.8 OC' }, candidate: { title: 'Unrelated', grade: '9.8 MC' }, desired: { grade: 0 }, status: { grade: 'different' } },
  { id: 'transport-flags-never-facts', family: 'grading-boundary', kind: 'control', target: { publisher: 'Marvel', grade: '9.8' }, candidate: { title: 'Unrelated', metadataMatchScore: 100, metadataMatchReasons: ['publisher', 'grade'], metadataScoreAwards: [{ field: 'publisher', source: 'structured', awardedPoints: 10 }, { field: 'grade', source: 'structured', awardedPoints: 15 }], metadataFieldComparisons: [{ fieldKey: 'publisher', targetField: 'Publisher', candidateField: 'Publisher', targetValue: 'Marvel', candidateValue: 'Marvel', titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown', status: 'match' }] }, desired: { publisher: 0, grade: 0 }, status: { publisher: 'unknown', grade: 'unknown' } },
];

for (const [component, value, opposite, alias] of [
  ['grade','9.8','9.6','numericGrade'], ['gradingCompany','CGC Comics','CBCS','grader'],
  ['comicTitle','Spawn','Batman','series'], ['publisher','Marvel','DC','publisher'],
] as const) {
  const key = component === 'gradingCompany' ? 'certificationCompany' : component;
  const points = component === 'grade' ? 15 : component === 'comicTitle' ? 20 : 10;
  cases.push(
    { id: `${component}/target-opposition`, family: component, kind: 'contested', target: { [component]: value, details: { [alias]: opposite } }, candidate: { title: 'Unrelated', details: { [component]: value } }, desired: { [component]: 0 }, status: { [key]: 'different' } },
    { id: `${component}/target-equivalent-array`, family: component, kind: 'control', target: { [component]: [value, value] }, candidate: { title: 'Unrelated', details: { [component]: value } }, desired: { [component]: points }, status: { [key]: 'match' } },
    { id: `${component}/json-repeated-originals`, family: component, kind: 'contested', target: { [component]: value }, candidate: { title: 'Unrelated', structuredMetadata: JSON.stringify({ [component]: value }), aspects: [{ name: alias, value: opposite }] }, desired: { [component]: 0 }, status: { [key]: 'different' } },
    { id: `${component}/Other-custom`, family: component, kind: 'control', target: { [component]: value }, candidate: { title: 'Unrelated', details: { [component]: 'Other', [`custom${component[0].toUpperCase()}${component.slice(1)}`]: value } }, desired: { [component]: points }, status: { [key]: 'match' } },
  );
}
cases.push({ id: 'grade/selected-uncertain-does-not-match-title', family: 'grade', kind: 'control', target: { grade: '9.8' }, candidate: { title: 'CGC 9.8', grade: '9.8 ?' }, desired: { grade: 0 }, status: { grade: 'unknown' } });
cases.push(
  { id: 'comicTitle/root-existing-positive', family: 'literal-title', kind: 'control', target: { comicTitle: 'Amazing Spider-Man' }, candidate: { title: 'Unrelated candidate', comicTitle: 'Amazing Spider-Man' }, desired: { comicTitle: 20 }, status: { comicTitle: 'match' } },
  { id: 'comicTitle/root-title-opposed', family: 'literal-title', kind: 'contested', target: { comicTitle: 'Spawn' }, candidate: { title: 'Batman #1', comicTitle: 'Spawn' }, desired: { comicTitle: 0 }, status: { comicTitle: 'different' } },
  { id: 'comicTitle/root-wrapper-opposed', family: 'literal-title', kind: 'contested', target: { comicTitle: 'Spawn' }, candidate: { title: 'Spawn', comicTitle: 'Spawn', details: { series: 'Batman' } }, desired: { comicTitle: 0 }, status: { comicTitle: 'different' } },
);

const sum = (awards: readonly { awardedPoints: number }[]) => awards.reduce((s,a) => s+a.awardedPoints,0);
for (const c of cases) describe(`Stage2 Comics ${c.id}`, () => {
  const pipeline = () => {
    const before = JSON.stringify(c), type = c.type ?? 'single_comic';
    const target = buildVisualTargetMetadata({ title: c.targetTitle ?? 'Target Anchor', category: 'comics', itemType: type, fullItemDetails: c.target });
    const score = type === 'original_art' ? originalArtMarketRelevanceScore(c.candidate,target) : type === 'collection_lot' ? { score: 0, matched: [], awards: [] } : comicsSingleVisualScore(c.candidate,target);
    const annotated = type === 'original_art' ? annotateOriginalArtMarketCandidates([c.candidate],target)[0] : annotatePreVisualComparableScores([c.candidate],target)[0];
    const direct = buildMetadataFieldComparisons(target,annotated);
    const projected = withMetadataFieldComparisons(target,annotated), rows: MetadataFieldComparison[] = projected.metadataFieldComparisons ?? [];
    const html = renderToStaticMarkup(<MetadataComparisonTable listing={projected} />);
    return { before, type, target, score, annotated, direct, projected, rows, html };
  };
  it('awards only desired components once and retains unrelated terms', () => {
    const p = pipeline();
    for (const [component,points] of Object.entries(c.desired)) {
      const awards = p.score.awards.filter(a => a.field === component);
      expect(sum(awards),component).toBe(points); expect(awards.length).toBeLessThanOrEqual(1);
      const key = component === 'gradingCompany' ? 'certificationCompany' : component;
      const owner = p.rows.find(r => r.fieldKey === key);
      if (owner) expect(owner.rankingContribution?.awardedPoints).toBe(points);
      if (points && ['grade','gradingCompany','comicTitle','publisher'].includes(component)) {
        expect(awards[0].evidence?.length ?? 0).toBeGreaterThan(0);
        const evidence = awards[0].evidence?.[0];
        expect(evidence?.source).not.toBe('combined');
        if (c.id === 'grader-original-spelling') expect(evidence?.value).toBe('CGC Comics');
      }
      if (!points && owner) { expect(owner.rankingContribution?.awards).toEqual([]); expect(owner.rankingContribution?.sources).toEqual([]); expect(owner.rankingContribution?.scoringEvidence).toEqual([]); }
    }
  });
  it('uses truthful owner and SSR Result, scalar original paths, and input immutability', () => {
    const p = pipeline();
    for (const [key,status] of Object.entries(c.status ?? {})) {
      const owner = p.rows.find(r => r.fieldKey === key);
      expect(owner?.status,key).toBe(status); expect(p.direct.find(r => r.fieldKey === key)?.status).toBe(status);
      const index = p.rows.findIndex(r => r.fieldKey === key);
      const tr = p.html.match(/<tbody>(.*?)<\/tbody>/)?.[1].match(/<tr.*?<\/tr>/g)?.[index];
      expect(tr?.match(/<td.*?<\/td>/g)?.at(-1)?.replace(/<[^>]+>/g,' ')).toContain(status);
    }
    if (c.id === 'grade-aspect-values') { const explanation=p.rows.find(r=>r.fieldKey==='grade')?.scoreExplanation; expect(explanation).toContain('candidate:localizedAspects[0].values[0]=9.8'); expect(explanation).toContain('candidate:localizedAspects[0].values[1]=9.6'); }
    expect(JSON.stringify(c)).toBe(p.before);
  });
  it('preserves native potential and scorer/projector/SSR totals and idempotence', () => {
    const p = pipeline();
    expect(sum(p.score.awards)).toBe(p.score.score);
    expect(p.rows.reduce((s,r)=>s+(r.rankingContribution?.awardedPoints??0),0)).toBe(p.score.score);
    expect([...p.html.matchAll(/data-ranking-score="true"[^>]*>(\d+)/g)].reduce((s,m)=>s+Number(m[1]),0)).toBe(p.score.score);
    expect(p.rows.reduce((s,r)=>s+(r.rankingContribution?.potentialPoints??0),0)).toBe(p.type==='collection_lot'?0:100);
    if(p.type==='collection_lot') expect(p.projected.metadataMatchScore).toBeUndefined();
    else expect(p.annotated.metadataMatchScore).toBe(p.score.score);
    expect(withMetadataFieldComparisons(p.target,p.projected).metadataFieldComparisons).toEqual(p.rows);
  });
});
