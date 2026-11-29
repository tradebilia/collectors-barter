import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('POKEMON_STAGE2_FORBIDS_MODEL'); } }));
import { pokemonVisualScore, buildVisualTargetMetadata, buildMetadataFieldComparisons, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';

const captures: any[] = [];
const title = 'Tangible Pokemon Collectible';
const graded = { isGraded:'Yes', gradingCompany:'PSA', grade:'9' };
type Case = { id:string; family:string; type?:string; field:string; target:any; candidate:any; expectedPoints:number; expectedResult?:string; expectedSource?:string; originalId?:string; requiredObservations?:string[]; preservation?:boolean };
const cases:Case[] = [
  {id:'cardname-wrapper-opposition',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Unrelated candidate',cardName:'Charizard',fullItemDetails:{cardName:'Blastoise'}},expectedPoints:0,expectedResult:'different',originalId:'WRAPPER-CONFLICT-single_card-cardName',requiredObservations:['Charizard','Blastoise']},
  {id:'cardname-alias-opposition',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Unrelated candidate',cardName:'Charizard',fullItemDetails:{pokemonName:'Blastoise'}},expectedPoints:0,expectedResult:'different',requiredObservations:['Charizard','Blastoise']},
  {id:'cardname-aspect-duplicate-label',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Unrelated candidate',itemSpecifics:[{name:'Card Name',values:['Charizard']},{name:'card_name',values:['Blastoise']}]},expectedPoints:0,expectedResult:'different',requiredObservations:['Charizard','Blastoise']},
  {id:'cardname-equivalent-complementary',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Pokemon Charizard',cardName:'Charizard',fullItemDetails:{pokemonName:'Charizard ex'}},expectedPoints:20,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'cardname-unknown-recovers-wrapper',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Unrelated candidate',cardName:'Unknown',fullItemDetails:{pokemonName:'Charizard'}},expectedPoints:20,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'cardname-missing-stays-unknown',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Unrelated candidate'},expectedPoints:0,expectedResult:'unknown',preservation:true},
  {id:'cardname-target-alias-opposition',family:'cardName',field:'cardName',target:{cardName:'Charizard',pokemonName:'Blastoise'},candidate:{title:'Unrelated candidate',cardName:'Charizard'},expectedPoints:0,expectedResult:'different'},
  ...['single_card','set','unopened_product'].map(type=>({id:`language-wrapper-opposition-${type}`,family:'language',type,field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate',language:'English',fullItemDetails:{language:'Japanese'}},expectedPoints:0,expectedResult:'different',originalId:`WRAPPER-CONFLICT-${type}-language`,requiredObservations:['English','Japanese']})),
  {id:'language-title-opposition',family:'language',field:'language',target:{language:'English'},candidate:{title:'Pokemon Japanese',language:'English'},expectedPoints:0,expectedResult:'different',originalId:'LANGUAGE-CONFLICT'},
  {id:'language-aspect-value-array',family:'language',field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate',localizedAspects:[{name:'Language',values:['English','Japanese']}]},expectedPoints:0,expectedResult:'different',requiredObservations:['English','Japanese']},
  {id:'language-equivalent-duplicate',family:'language',field:'language',target:{language:'English'},candidate:{title:'Pokemon English',language:'English',itemSpecifics:[{name:'LANGUAGE',values:['english','English']}]},expectedPoints:10,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'language-placeholder-recovers-wrapper',family:'language',field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate',language:'None',itemDetails:JSON.stringify({language:'English'})},expectedPoints:10,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'language-missing-stays-unknown',family:'language',field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate'},expectedPoints:0,expectedResult:'unknown',preservation:true},
  {id:'language-equivalent-array-without-root',family:'language',field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate',localizedAspects:[{name:'Language',values:['English','english']}]},expectedPoints:10,expectedResult:'match',expectedSource:'structured'},
  {id:'cardname-conflict-unrelated-language-kept',family:'cardName',field:'language',target:{cardName:'Charizard',language:'English'},candidate:{title:'Unrelated candidate',cardName:'Charizard',language:'English',fullItemDetails:{pokemonName:'Blastoise'}},expectedPoints:10,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'language-conflict-unrelated-cardname-kept',family:'language',field:'cardName',target:{cardName:'Charizard',language:'English'},candidate:{title:'Unrelated candidate',cardName:'Charizard',language:'English',fullItemDetails:{language:'Japanese'}},expectedPoints:20,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'grade-conflict-unrelated-language-kept',family:'grade',field:'language',target:{...graded,language:'English'},candidate:{title:'Pokemon PSA 8',grade:'9',gradingCompany:'PSA',language:'English'},expectedPoints:10,expectedResult:'match',expectedSource:'structured',preservation:true},
  ...['single_card','set','unopened_product'].map(type=>({id:`grade-wrapper-opposition-${type}`,family:'grade',type,field:'grade',target:graded,candidate:{title:'Unrelated candidate',grade:'9',gradingCompany:'PSA',fullItemDetails:{grade:'8'}},expectedPoints:0,expectedResult:'different',originalId:`WRAPPER-CONFLICT-${type}-grade`,requiredObservations:['9','8']})),
  {id:'grade-title-opposition',family:'grade',field:'grade',target:graded,candidate:{title:'Pokemon PSA 8',grade:'9',gradingCompany:'PSA'},expectedPoints:0,expectedResult:'different',originalId:'GRADE-CONFLICT'},
  {id:'grade-independent-alias-opposition',family:'grade',field:'grade',target:graded,candidate:{title:'Unrelated candidate',grade:'9',numericGrade:'8',gradingCompany:'PSA'},expectedPoints:0,expectedResult:'different',requiredObservations:['9','8']},
  {id:'grade-equivalent-decimal-qualifiers',family:'grade',field:'grade',target:{...graded,grade:'9 OC'},candidate:{title:'Pokemon PSA 9 OC',grade:'9 OC',gradingCompany:'PSA',fullItemDetails:{numericGrade:'9.00 (OC)'}},expectedPoints:5,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'grade-qualifier-incomplete-remains-unknown',family:'grade',field:'grade',target:{...graded,grade:'9 OC'},candidate:{title:'Pokemon PSA 9',grade:'9',gradingCompany:'PSA'},expectedPoints:0,preservation:true},
  {id:'grade-qualifier-uncertainty-remains-unknown',family:'grade',field:'grade',target:graded,candidate:{title:'Pokemon PSA 9',grade:'9 ?',gradingCompany:'PSA'},expectedPoints:0,expectedResult:'unknown'},
  {id:'grade-full-year-prefixed-title-source',family:'grade',field:'grade',target:graded,candidate:{title:'1999 Pokemon PSA 9'},expectedPoints:5,expectedResult:'match',expectedSource:'title',preservation:true},
  {id:'grade-raw-pool-preservation',family:'grade',field:'isGraded',target:{isGraded:'No'},candidate:{title:'Pokemon Ungraded',isGraded:'No'},expectedPoints:10,expectedResult:'match',expectedSource:'structured',preservation:true},
  {id:'grade-raw-versus-graded-conflict',family:'grade',field:'isGraded',target:{isGraded:'No'},candidate:{title:'Unrelated candidate',isGraded:'No',fullItemDetails:{grade:'9',gradingCompany:'PSA'}},expectedPoints:0,expectedResult:'unknown',preservation:true},
  {id:'collection-context-stays-zero',family:'deferred-context',type:'collection_lot',field:'language',target:{language:'English'},candidate:{title:'Pokemon Collection',language:'English',fullItemDetails:{language:'Japanese'}},expectedPoints:0,preservation:true},
];
const aliases:Record<string,string[]>={cardName:['cardName','pokemonName','name'],language:['language'],grade:['grade','numericGrade','professionalGrade','finalGrade'],isGraded:['isGraded','graded','gradingStatus','gradingState']};
for(const [field,value,opposite,alias,points] of [
 ['cardName','Charizard','Blastoise','pokemonName',20],['language','English','Japanese','language',10],['grade','9','8','numericGrade',5],
] as const) {
 cases.push(
  {id:`${field}/target-wrapper-conflict`,family:field,field,target:{[field]:value,structuredMetadata:{[alias]:opposite}},candidate:{title:'Unrelated candidate',details:{[field]:value}},expectedPoints:0,expectedResult:'different'},
  {id:`${field}/target-equivalent-array`,family:field,field,target:{[field]:[value,value]},candidate:{title:'Unrelated candidate',details:{[field]:value}},expectedPoints:points,expectedResult:'match',expectedSource:'structured'},
  {id:`${field}/duplicate-normalized-label`,family:field,field,target:{[field]:value},candidate:{title:'Unrelated candidate',details:{[field]:value,[field.toUpperCase()]:opposite}},expectedPoints:0,expectedResult:'different'},
  {id:`${field}/equivalent-only-array`,family:field,field,target:{[field]:value},candidate:{title:'Unrelated candidate',localizedAspects:[{name:field,values:[value,value]}]},expectedPoints:points,expectedResult:'match',expectedSource:'structured'},
  {id:`${field}/opposed-only-array`,family:field,field,target:{[field]:value},candidate:{title:'Unrelated candidate',localizedAspects:[{name:field,values:[value,opposite]}]},expectedPoints:0,expectedResult:'different'},
  {id:`${field}/other-custom`,family:field,field,target:{[field]:value},candidate:{title:'Unrelated candidate',details:{[field]:'Other',[`custom${field[0].toUpperCase()}${field.slice(1)}`]:value}},expectedPoints:points,expectedResult:'match',expectedSource:'structured'},
  {id:`${field}/missing-target`,family:field,field,target:{[field]:'Unknown'},candidate:{title:'Unrelated candidate',details:{[field]:value}},expectedPoints:0,expectedResult:'unknown'},
 );
}
cases.push(
 {id:'cardName/target-name-opposition',family:'cardName',field:'cardName',target:{cardName:'Charizard',name:'Blastoise'},candidate:{title:'Charizard',cardName:'Charizard'},expectedPoints:0,expectedResult:'different'},
 {id:'cardName/title-only-source',family:'cardName',field:'cardName',target:{cardName:'Charizard'},candidate:{title:'Pokemon Charizard'},expectedPoints:20,expectedResult:'match',expectedSource:'title'},
 {id:'language/title-only-source',family:'language',field:'language',target:{language:'English'},candidate:{title:'Pokemon English'},expectedPoints:10,expectedResult:'match',expectedSource:'title'},
 {id:'grade/missing-candidate',family:'grade',field:'grade',target:{grade:'9'},candidate:{title:'Unrelated candidate'},expectedPoints:0,expectedResult:'unknown'},
 {id:'grade/json-secondary-opposition',family:'grade',field:'grade',target:{grade:'9'},candidate:{title:'Unrelated candidate',grade:'9',details:JSON.stringify({finalGrade:'8'})},expectedPoints:0,expectedResult:'different'},
 {id:'language/stale-flags-excluded',family:'language',field:'language',target:{language:'English'},candidate:{title:'Unrelated candidate',providerMetadata:{language:'English'},metadataMatchScore:100,metadataScoreAwards:[{field:'language',source:'structured',awardedPoints:10,evidence:[{field:'language',source:'structured',value:'English'}]}]},expectedPoints:0,expectedResult:'unknown'},
);
function run(c:Case) {
  const type=c.type || 'single_card';
  const metadata=buildVisualTargetMetadata({category:'pokemon',itemType:type,title,fullItemDetails:c.target});
  const candidate=JSON.parse(JSON.stringify(c.candidate));
  const original=JSON.stringify(candidate);
  const score=pokemonVisualScore(candidate,metadata);
  const annotated=annotatePreVisualComparableScores([candidate],metadata)[0];
  const built=buildMetadataFieldComparisons(metadata,annotated);
  const output=withMetadataFieldComparisons(metadata,annotated);
  const direct=withMetadataFieldComparisons(metadata,candidate);
  const second=withMetadataFieldComparisons(metadata,output);
  const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:output}));
  const body=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '';
  const cells=[...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row=>[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell=>cell[1]));
  const rows=output.metadataFieldComparisons;
  const row=rows.find((r:any)=>r.fieldKey===c.field);
  const index=rows.indexOf(row);
  const observations=metadataOwnerObservations(candidate,aliases[c.field] || [c.field]);
  const targetObservations=metadataOwnerObservations(c.target,aliases[c.field] || [c.field],true);
  captures.push({...c,type,metadata,candidate,flattened:extractCandidateStructuredMetadata(candidate),observations,targetObservations,score,built,rows,cells,html,directScore:direct.metadataMatchScore,secondScore:second.metadataMatchScore,ownerRow:row,ownerCells:cells[index]});
  expect(JSON.stringify(candidate)).toBe(original);
  expect(score.score).toBe(score.awards.reduce((sum:number,a:any)=>sum+a.awardedPoints,0));
  if(type==='collection_lot') expect(output.metadataMatchScore).toBeUndefined();
  else expect(output.metadataMatchScore).toBe(score.score);
  expect(direct.metadataMatchScore).toBe(output.metadataMatchScore);
  expect(second.metadataMatchScore).toBe(output.metadataMatchScore);
  expect(second.metadataScoreAwards).toEqual(output.metadataScoreAwards);
  expect(cells.reduce((sum:number,cs:string[])=>sum+Number(cs[6]),0)).toBe(score.score);
  expect(html).toContain(`data-ranking-score-total="true">${score.score}<`);
  expect(built.reduce((sum:number,r:any)=>sum+r.rankingContribution.potentialPoints,0)).toBe(type==='collection_lot'?0:100);
  for(const value of c.requiredObservations || []) expect(observations.some(o=>o.value===value)).toBe(true);
  const componentAwards=score.awards.filter((a:any)=>a.field===c.field);
  if(c.family==='grade' && c.field==='grade' && c.candidate.gradingCompany==='PSA') expect(score.awards.find((a:any)=>a.field==='gradingCompany')?.awardedPoints).toBe(5);
  expect(componentAwards.reduce((sum:number,a:any)=>sum+a.awardedPoints,0)).toBe(c.expectedPoints);
  if(c.expectedPoints) {
    expect(componentAwards).toHaveLength(1);
    if(c.expectedSource) expect(componentAwards[0].source).toBe(c.expectedSource);
    expect(Number(cells[index][6])).toBe(c.expectedPoints);
  }
  if(c.expectedResult) {
    expect(row.status).toBe(c.expectedResult); expect(built.find((r:any)=>r.fieldKey===c.field)?.status).toBe(c.expectedResult);
    expect(cells[index][7].replace(/<[^>]+>/g,' ')).toContain(c.expectedResult);
  }
  expect(componentAwards.length).toBeLessThanOrEqual(1);
  expect(second.metadataFieldComparisons).toEqual(rows);
  if(c.id.includes('equivalent-only-array')) {
    expect(row.scoreExplanation).toContain('candidate:localizedAspects[0].values[0]=');
    expect(row.scoreExplanation).toContain('candidate:localizedAspects[0].values[1]=');
  }
  if(c.id.includes('target-wrapper-conflict')) expect(row.scoreExplanation).toContain('target:fullItemDetails.structuredMetadata.');
  if(!c.expectedPoints) { expect(row.rankingContribution.awards).toEqual([]); expect(row.rankingContribution.sources).toEqual([]); expect(row.rankingContribution.scoringEvidence).toEqual([]); expect(row.rankingContribution.structured).toBe(false); expect(row.rankingContribution.titleDerived).toBe(false); }
  if(c.expectedPoints && ['grade','language','cardName'].includes(c.field)) {
    expect(row.rankingContribution.awardedPoints).toBe(c.expectedPoints);
    expect(componentAwards[0].evidence?.length).toBeGreaterThan(0);
    if(c.expectedSource==='structured') expect(row.rankingContribution.structured).toBe(true);
    if(c.expectedSource==='title') expect(row.rankingContribution.titleDerived).toBe(true);
    if(c.id==='grade-full-year-prefixed-title-source') expect(componentAwards[0].evidence?.[0].value).toBe('1999 Pokemon PSA 9');
  }
}
describe('Pokemon Stage2 bounded originals through actual scorer builder projector SSR',()=>{
  for(const c of cases) it(`${c.id} ${c.preservation?'PRESERVE':'EXPECTED-CORRECT'}`,()=>run(c));
});
