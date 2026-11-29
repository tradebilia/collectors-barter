import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Movies Stage2: model invocation forbidden'); } }));
import { buildVisualTargetMetadata, moviesIndividualVisualScore, moviesBoxSetVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
const gradeTarget = { isGraded: 'Yes', grade: '8', gradingCompany: 'CGC' };
const movieTarget = { title: 'Cinema Anchor', format: 'DVD' };
const companyTarget = { isGraded: 'Yes', gradingCompany: 'CGC' };
type Fixture = { id: string; family: string; type?: string; details: any; candidate: any; field: string; key?: string; current: number; desired: number; rawTarget?: any };
const fixtures: Fixture[] = [
  { id: 'identity-title-structured-D14', family: 'identity', details: movieTarget, candidate: { title: 'Cinema Anchor DVD', movieTitle: 'Alien', format: 'DVD' }, field: 'movieTitle', current: 25, desired: 0 },
  { id: 'identity-same-key-wrapper', family: 'identity', details: movieTarget, candidate: { movieTitle: 'Cinema Anchor', details: { movieTitle: 'Alien' }, format: 'DVD' }, field: 'movieTitle', current: 25, desired: 0 },
  { id: 'identity-normalized-label', family: 'identity', details: movieTarget, candidate: { movieTitle: 'Cinema Anchor', 'Movie Title': 'Alien', format: 'DVD' }, field: 'movieTitle', current: 25, desired: 0 },
  { id: 'identity-aspect-duplicate', family: 'identity', details: movieTarget, candidate: { itemSpecifics: [{ name: 'movieTitle', values: ['Cinema Anchor'] }, { name: 'movieTitle', values: ['Alien'] }], format: 'DVD' }, field: 'movieTitle', current: 25, desired: 0 },
  { id: 'identity-compatible-title', family: 'identity', details: { title: 'Disney Hercules', format: 'Blu-ray' }, candidate: { title: 'Hercules Blu-ray 1997', movieTitle: 'Disney Hercules', format: 'BD' }, field: 'movieTitle', current: 25, desired: 25 },
  { id: 'identity-equivalent-wrapper', family: 'identity', details: movieTarget, candidate: { movieTitle: 'Cinema Anchor', fullItemDetails: { movieTitle: 'Cinema Anchor DVD' }, format: 'DVD' }, field: 'movieTitle', current: 25, desired: 25 },
  { id: 'identity-missing', family: 'identity', details: movieTarget, candidate: { format: 'DVD' }, field: 'movieTitle', current: 0, desired: 0 },
  { id: 'identity-existing-conan-anchor', family: 'identity', details: { title: 'Conan The Destroyer', format: 'VHS', ...gradeTarget }, candidate: { title: 'Conan CGC 8.0 A VHS Tape' }, field: 'movieTitle', current: 25, desired: 25 },
  { id: 'identity-box-alias-contradiction', family: 'identity', type: 'box_set', details: { boxSetName: 'Cinema Anthology', format: 'DVD' }, candidate: { boxSetName: 'Cinema Anthology', seriesName: 'Alien Anthology', format: 'DVD' }, field: 'boxSetName', current: 30, desired: 0 },
  { id: 'identity-box-compatible', family: 'identity', type: 'box_set', details: { boxSetName: 'Disney Hercules', format: 'DVD' }, candidate: { boxSetName: 'Disney Hercules', seriesName: 'Hercules', title: 'Hercules DVD Box Set', format: 'DVD' }, field: 'boxSetName', current: 30, desired: 30 },
  { id: 'grade-alias-D18', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, numericGrade: '9' }, field: 'grade', current: 5, desired: 0 },
  { id: 'grade-same-key-wrapper', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, details: { grade: '9' } }, field: 'grade', current: 5, desired: 0 },
  { id: 'grade-normalized-label', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, Grade: '9' }, field: 'grade', current: 5, desired: 0 },
  { id: 'grade-aspect-duplicate', family: 'grade', details: gradeTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC', localizedAspects: [{ name: 'grade', values: ['8'] }, { name: 'Grade', values: ['9'] }] }, field: 'grade', current: 5, desired: 0 },
  { id: 'grade-structured-title', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, title: 'Unrelated CGC 9.0' }, field: 'grade', current: 5, desired: 0 },
  { id: 'grade-decimal-equivalent', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, numericGrade: '8.00', details: { grade: '8.0' } }, field: 'grade', current: 5, desired: 5 },
  { id: 'grade-equivalent-aspect-array', family: 'grade', details: gradeTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC', itemSpecifics: [{ name: 'grade', values: ['8', '8.00'] }] }, field: 'grade', current: 0, desired: 5 },
  { id: 'grade-conflicting-aspect-array', family: 'grade', details: gradeTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC', itemSpecifics: [{ name: 'grade', values: ['8', '9'] }] }, field: 'grade', current: 0, desired: 0 },
  { id: 'grade-missing', family: 'grade', details: gradeTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC', grade: 'Unknown' }, field: 'grade', current: 0, desired: 0 },
  { id: 'grade-qualified-unknown', family: 'grade', details: gradeTarget, candidate: { ...gradeTarget, grade: '8 OC' }, field: 'grade', current: 0, desired: 0 },
  { id: 'grade-title-cgc-A-compatibility', family: 'grade', details: gradeTarget, candidate: { title: 'Unrelated CGC 8.0 A' }, field: 'grade', current: 5, desired: 5 },
  { id: 'grade-box-conflict-AND', family: 'grade', type: 'box_set', details: { ...gradeTarget, format: 'DVD' }, candidate: { ...gradeTarget, numericGrade: '9', format: 'DVD' }, field: 'gradingDetails', current: 10, desired: 0 },
  { id: 'grade-box-positive-AND', family: 'grade', type: 'box_set', details: gradeTarget, candidate: { ...gradeTarget, numericGrade: '8.00' }, field: 'gradingDetails', current: 10, desired: 10 },
  { id: 'grade-box-missing-child-AND', family: 'grade', type: 'box_set', details: gradeTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC' }, field: 'gradingDetails', current: 0, desired: 0 },
  { id: 'company-alias-D19', family: 'company', details: companyTarget, candidate: { isGraded: 'Yes', certificationCompany: 'CGC', gradingCompany: 'PSA' }, field: 'gradingCompany', key: 'certificationCompany', current: 5, desired: 0 },
  { id: 'company-same-key-wrapper', family: 'company', details: { ...gradeTarget, format: 'DVD' }, candidate: { ...gradeTarget, gradingCompany: 'CGC', details: { gradingCompany: 'PSA' }, format: 'DVD' }, field: 'gradingCompany', key: 'certificationCompany', current: 5, desired: 0 },
  { id: 'company-aspect-duplicate', family: 'company', details: companyTarget, candidate: { isGraded: 'Yes', itemSpecifics: [{ name: 'gradingCompany', values: ['CGC'] }, { name: 'Grading Company', values: ['PSA'] }] }, field: 'gradingCompany', key: 'certificationCompany', current: 5, desired: 0 },
  { id: 'company-equivalent-normalization', family: 'company', details: companyTarget, candidate: { isGraded: 'Yes', gradingCompany: 'CGC', grader: 'CGC Grading', details: { certificationCompany: 'cgc' } }, field: 'gradingCompany', key: 'certificationCompany', current: 5, desired: 5 },
  { id: 'company-equivalent-aspect-array', family: 'company', details: companyTarget, candidate: { isGraded: 'Yes', itemSpecifics: [{ name: 'gradingCompany', values: ['CGC', 'CGC Grading'] }] }, field: 'gradingCompany', key: 'certificationCompany', current: 0, desired: 5 },
  { id: 'company-box-conflict-AND', family: 'company', type: 'box_set', details: gradeTarget, candidate: { ...gradeTarget, certificationCompany: 'CGC', gradingCompany: 'PSA' }, field: 'gradingDetails', current: 10, desired: 0 },
  { id: 'company-missing', family: 'company', details: companyTarget, candidate: { isGraded: 'Yes' }, field: 'gradingCompany', key: 'certificationCompany', current: 0, desired: 0 },
  { id: 'wrapper-title-D20-individual', family: 'deferred', details: { title: 'Cinema Anchor' }, candidate: { fullItemDetails: { title: 'Cinema Anchor DVD' } }, field: 'movieTitle', current: 25, desired: 25 },
  { id: 'wrapper-title-D20-box', family: 'deferred', type: 'box_set', details: { boxSetName: 'Cinema Anchor' }, candidate: { fullItemDetails: { title: 'Cinema Anchor DVD' } }, field: 'boxSetName', current: 30, desired: 30 },
  { id: 'raw-negative-Boolean', family: 'preservation', details: { isGraded: 'No' }, candidate: { isGraded: false }, field: 'isGraded', current: 10, desired: 10 },
  { id: 'raw-opposite', family: 'preservation', details: { isGraded: 'No' }, candidate: { isGraded: 'Yes' }, field: 'isGraded', current: 0, desired: 0 },
  { id: 'collection-context', family: 'deferred', type: 'collection_lot', details: { notableTitles: 'Cinema Anchor', formatsIncluded: 'DVD' }, candidate: { title: 'Cinema Anchor DVD' }, field: 'movieTitle', current: 0, desired: 0 },
];
for(const [field,value,opposite,alias,points] of [
 ['movieTitle','Cinema Anchor','Alien','movieTitle',25],['grade','8','9','finalGrade',5],['gradingCompany','CGC','PSA','certificationCompany',5],
] as const) {
 const key=field==='gradingCompany'?'certificationCompany':field;
 const family=field==='movieTitle'?'identity':field==='grade'?'grade':'company';
 fixtures.push({id:`${field}/target-wrapper-opposition`,family,details:{...gradeTarget,[field]:value,structuredMetadata:{[alias]:opposite}},candidate:{...gradeTarget,[field]:value},field,key,current:points,desired:0},
 {id:`${field}/json-opposition`,family,details:{...gradeTarget,[field]:value},candidate:{...gradeTarget,[field]:value,details:JSON.stringify({[alias]:opposite})},field,key,current:points,desired:0},
 {id:`${field}/equivalent-only-array`,family,details:{...gradeTarget,[field]:value},candidate:{isGraded:'Yes',...(field==='grade'?{gradingCompany:'CGC'}:field==='gradingCompany'?{grade:'8'}:{}),localizedAspects:[{name:field,values:[value,value]}]},field,key,current:points,desired:points});
}
const observations: any[] = [];
function pipeline(f: Fixture) {
  const type = f.type ?? 'individual_movie';
  const target = buildVisualTargetMetadata(f.rawTarget ?? { title: 'Owner Control Anchor', category: 'movies', itemType: type, fullItemDetails: f.details });
  const before = JSON.stringify(f.candidate);
  const direct = (type === 'box_set' ? moviesBoxSetVisualScore : moviesIndividualVisualScore)(f.candidate, target);
  const supplied = annotatePreVisualComparableScores([f.candidate],target)[0];
  const built = buildMetadataFieldComparisons(target, supplied);
  const projected = withMetadataFieldComparisons(target, supplied);
  const second=withMetadataFieldComparisons(target,projected);
  expect(second.metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);expect(second.metadataScoreAwards).toEqual(projected.metadataScoreAwards);expect(second.metadataMatchScore).toBe(projected.metadataMatchScore);
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: projected }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1]));
  const key = f.key ?? f.field;
  const row = projected.metadataFieldComparisons.find((r:any) => r.fieldKey === key);
  const index = projected.metadataFieldComparisons.indexOf(row!);
  const award = direct.awards.filter(a => a.field === f.field).reduce((s, a) => s + a.awardedPoints, 0);
  const aliases = f.family === 'identity' ? ['movieTitle', 'boxSetName', 'seriesName'] : f.family === 'grade' ? ['grade', 'numericGrade', 'professionalGrade', 'finalGrade'] : ['certificationCompany', 'gradingCompany', 'grader'];
  const observation = { fixture: f, target, currentAward: award, direct, flattened: extractCandidateStructuredMetadata(f.candidate), originals: metadataOwnerObservations(f.candidate, aliases), built, projected, row, cells: cells[index], renderedScoreTotal: cells.reduce((s, c) => s + Number(c[6].replace(/<[^>]+>/g, '')), 0), html };
  observations.push(observation);
  expect(JSON.stringify(f.candidate)).toBe(before);
  expect(observation.renderedScoreTotal).toBe(direct.score);
  if (type === 'collection_lot') expect(projected.metadataMatchScore).toBeUndefined();
  else expect(projected.metadataMatchScore).toBe(direct.score);
  if (type !== 'collection_lot') {
    expect(projected.metadataFieldComparisons.reduce((s:number, r:any) => s + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(cells[index]).toHaveLength(8);
  }
  return observation;
}
describe('Movies Stage2 bounded desired originals and preservation', () => {
  for (const f of fixtures) it(f.id, () => {
    const p = pipeline(f);
    const desiredMode = true;
    expect(p.currentAward, JSON.stringify(p.direct)).toBe(desiredMode ? f.desired : f.current);
    if(f.id.includes('/equivalent-only-array')) {expect(p.row?.scoreExplanation).toContain('values[0]=');expect(p.row?.scoreExplanation).toContain('values[1]=');}
    if(f.id.includes('/target-wrapper')) expect(p.row?.scoreExplanation).toContain('target:fullItemDetails.structuredMetadata.');
    if(f.desired===0 && f.family!=='deferred') {expect(p.row?.rankingContribution?.awards).toEqual([]);expect(p.row?.rankingContribution?.sources).toEqual([]);}
    if(f.field==='gradingDetails') {for(const r of p.projected.metadataFieldComparisons.filter((r:any)=>['grade','certificationCompany'].includes(r.fieldKey??''))) {expect(r.rankingContribution?.potentialPoints).toBe(0);expect(r.rankingContribution?.awardedPoints).toBe(0);}}
    if (desiredMode && f.family !== 'deferred' && f.family !== 'preservation') {
      expect(p.row?.rankingContribution?.awardedPoints).toBe(f.desired);
      if (f.current !== f.desired || f.id === 'grade-conflicting-aspect-array') {
        expect(p.row?.status).toBe(f.desired === 0 ? 'different' : 'match');
        expect(p.cells[7]).toContain(f.desired === 0 ? 'different' : 'match');
      }
    }
    if (['identity-title-structured-D14', 'identity-same-key-wrapper', 'identity-normalized-label', 'identity-aspect-duplicate', 'identity-missing', 'identity-box-alias-contradiction', 'grade-box-conflict-AND', 'company-same-key-wrapper'].includes(f.id)) {
      const format = p.projected.metadataFieldComparisons.find((r:any) => r.fieldKey === 'format');
      expect(format?.rankingContribution?.awardedPoints).toBe(f.type === 'box_set' ? 20 : 25);
    }
    if (f.family === 'grade' && f.type !== 'box_set') expect(p.direct.awards.find(a => a.field === 'gradingCompany')?.awardedPoints).toBe(5);
    if (f.id === 'company-same-key-wrapper') expect(p.direct.awards.find(a => a.field === 'grade')?.awardedPoints).toBe(5);
    if (f.family === 'deferred' && f.id.startsWith('wrapper-title')) {
      expect(p.row?.titleDerivedValue).toContain('Cinema Anchor');
      expect(p.row?.rankingContribution?.titleDerived).toBe(true);
      expect(p.cells[7]).toContain('match');
    }
  });
});
describe('Movies Stage2 DESIRED conflict contracts (real failing assertions, not xfail)', () => {
  for (const f of fixtures.filter(f => f.current !== f.desired || f.id === 'grade-conflicting-aspect-array')) it(f.id, () => {
    const p = observations.find(p => p.fixture.id === f.id) ?? pipeline(f);
    expect(p.currentAward, JSON.stringify({ direct: p.direct, row: p.row, originals: p.originals })).toBe(f.desired);
    expect(p.row.rankingContribution.awardedPoints).toBe(f.desired);
    expect(p.row.status).toBe(f.desired === 0 ? 'different' : 'match');
    expect(p.cells[7]).toContain(f.desired === 0 ? 'different' : 'match');
  });
});
