import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Stamps specialist forbids live model calls'); }) }));
import { annotatePreVisualComparableScores, buildMetadataFieldComparisons, buildVisualTargetMetadata, stampsSingleVisualScore, stampsSetVisualScore, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
const observations: any[]=[];
const clone=(value:any)=>JSON.parse(JSON.stringify(value));
const owners=[
 {field:'scottNumber',alias:'catalogNumber',value:'277a',opposed:'277b',equivalent:'Scott #277A',title:'Scott #277a',opposedTitle:'Scott #277b',points:35,labelDuplicate:'SCOTT NUMBER'},
 {field:'country',alias:'issuingCountry',value:'United States',opposed:'Canada',equivalent:'US',title:'United States',opposedTitle:'Canada',points:10,labelDuplicate:'COUNTRY'},
 {field:'year',alias:'issueYear',value:'1895',opposed:'1896',equivalent:1895,title:'1895',opposedTitle:'1896',points:15,labelDuplicate:'YEAR'},
];
function pipeline(name:string, owner:any, candidate:any, desired:number, type='single_stamp', details:any={[owner.field]:owner.value}, expectedStatus=desired>0?'match':'different') {
 const input=clone(candidate);
 const target=buildVisualTargetMetadata({title:'Audit target',category:'stamps',itemType:type,fullItemDetails:details});
 const direct=type==='single_stamp'?stampsSingleVisualScore(candidate,target):stampsSetVisualScore(candidate,target);
 const annotated=annotatePreVisualComparableScores([candidate],target)[0];
 const built=buildMetadataFieldComparisons(target,annotated);
 const projected=withMetadataFieldComparisons(target,{...annotated,metadataFieldComparisons:built});
 const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:projected}));
 const row=projected.metadataFieldComparisons?.find((r:any)=>r.fieldKey===owner.field);
 const htmlRows=[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m=>m[1]);
 const ownerHtml=htmlRows.find(r=>r.includes(`>${row?.targetField}</span>`))||'';
 const actualAward=direct.awards.filter((a:any)=>a.field===owner.field).reduce((s:number,a:any)=>s+a.awardedPoints,0);
 const ssrTotal=Number(html.match(/data-ranking-score-total[^>]*>(\d+)<\/td>/)?.[1]);
 observations.push({name,type,owner:owner.field,rawTarget:{title:'Audit target',category:'stamps',itemType:type,fullItemDetails:details},target,candidate:input,flattened:extractCandidateStructuredMetadata(candidate),originalObservations:metadataOwnerObservations(candidate,[owner.field,owner.alias]),direct,annotatedScore:annotated.metadataMatchScore,annotatedAwards:annotated.metadataScoreAwards,built,projectedRows:projected.metadataFieldComparisons,row,ownerHtml,html,actualAward,ssrTotal,desiredAward:desired,desiredStatus:expectedStatus});
 expect(candidate).toEqual(input);
 expect(direct.score).toBe(annotated.metadataMatchScore);
 expect(ssrTotal).toBe(direct.score);
 expect(row).toBeDefined();
 expect(row?.rankingContribution?.potentialPoints).toBe(type!=='single_stamp'&&owner.field==='country'?15:owner.points);
 expect(built.find(r=>r.fieldKey===owner.field)?.status).toBe(expectedStatus);
 expect(row?.status).toBe(expectedStatus);
 expect(projected.metadataFieldComparisons.reduce((n:number,r:any)=>n+(r.rankingContribution?.potentialPoints??0),0)).toBe(100);
 expect(projected.metadataFieldComparisons.reduce((n:number,r:any)=>n+(r.rankingContribution?.awardedPoints??0),0)).toBe(direct.score);
 expect(withMetadataFieldComparisons(target,projected).metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);
 expect(direct.awards.filter(a=>a.field===owner.field).length).toBeLessThanOrEqual(1);
 if(!desired) { expect(row?.rankingContribution?.awards).toEqual([]); expect(row?.rankingContribution?.sources).toEqual([]); expect(row?.rankingContribution?.scoringEvidence).toEqual([]); expect(row?.rankingContribution?.structured).toBe(false); expect(row?.rankingContribution?.titleDerived).toBe(false); }
 return {direct,row,actualAward,ownerHtml,html,ssrTotal};
}
for(const o of owners) describe(`bounded ${o.field}`,()=>{
 const conflicts:any[]=[
  ['aliases',{title:'Candidate observation',itemDetails:{[o.field]:o.value,[o.alias]:o.opposed}}],
  ['wrappers',{title:'Candidate observation',structuredMetadata:{[o.field]:o.value},itemDetails:{[o.field]:o.opposed}}],
  ['normalized-labels',{title:'Candidate observation',itemDetails:{[o.field]:o.value,[o.labelDuplicate]:o.opposed}}],
  ['duplicate-aspects',{title:'Candidate observation',itemSpecifics:[{name:o.field,value:o.value},{name:o.field,value:o.opposed}]}],
  ['title-opposed',{title:o.opposedTitle,fullItemDetails:{[o.field]:o.value}}],
 ];
 for(const [kind,candidate] of conflicts) it(`REGRESSION ${kind} retain original opposition, zero only contested existing component`,()=>{
  const p=pipeline(`${o.field}/${kind}`,o,candidate,0);
  expect(p.actualAward).toBe(0);
  expect(p.row?.rankingContribution?.awardedPoints).toBe(0);
  expect(p.row?.status).toBe('different');
  expect(p.ownerHtml).toContain('different');
 });
 const positives:any[]=[
  ['equivalent-alias',{title:'Candidate observation',itemDetails:{[o.field]:o.value,[o.alias]:o.equivalent}}],
  ['equivalent-wrappers',{title:'Candidate observation',structuredMetadata:{[o.field]:o.value},itemDetails:{[o.field]:o.equivalent}}],
  ['equivalent-aspects',{title:'Candidate observation',itemSpecifics:[{name:o.field,value:o.value},{name:o.alias,value:o.equivalent}]}],
  ['title-only',{title:o.title}],
 ];
 for(const [kind,candidate] of positives) it(`CONTROL ${kind} scores existing points once with honest source`,()=>{
  const p=pipeline(`${o.field}/${kind}`,o,candidate,o.points);
  expect(p.actualAward).toBe(o.points);
  expect(p.row?.status).toBe('match');
  expect(p.row?.rankingContribution?.awardedPoints).toBe(o.points);
  expect(p.row?.rankingContribution?.sources).toEqual([kind==='title-only'?'title':'structured']);
  expect(p.ownerHtml).toContain(kind==='title-only'?'bg-violet':'bg-cyan');
 });
 it('CONTROL missing stays Unknown without matching title or invented award',()=>{
  const p=pipeline(`${o.field}/missing`,o,{title:'Unrelated observation'},0,'single_stamp',undefined,'unknown');
  expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('unknown'); expect(p.row?.candidateValue).toBe('Unknown');
 });
 it('CONTROL explicit independent difference stays Different zero',()=>{
  const p=pipeline(`${o.field}/explicit-different`,o,{title:'Unrelated observation',itemDetails:{[o.field]:o.opposed}},0);
  expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('different');
 });
 it('CONTROL Unknown alias is missing not contrary to a real match',()=>{
  const p=pipeline(`${o.field}/placeholder-alias`,o,{title:'Unrelated observation',itemDetails:{[o.field]:o.value,[o.alias]:'Unknown'}},o.points);
  expect(p.actualAward).toBe(o.points); expect(p.row?.status).toBe('match');
 });
 it('CONTROL missing target stays Unknown even if candidate declares a fact',()=>{
  const p=pipeline(`${o.field}/missing-target`,o,{title:'Unrelated observation',itemDetails:{[o.field]:o.value}},0,'single_stamp',{[o.field]:'Unknown'},'unknown');
  expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('unknown');
 });
});
it('REGRESSION year aspect values array cannot use first matching substring',()=>{
 const o=owners[2]; const p=pipeline('year/values-array',o,{title:'Candidate observation',localizedAspects:[{name:'year',values:['1895','1896']}]},0);
 expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('different');
});
it('CONTROL country Set equivalent aliases retain 15 once',()=>{
 const o=owners[1]; const p=pipeline('country/set-equivalent',o,{title:'Candidate observation',metadata:{aspects:[{name:'country',value:'United States'},{name:'issuingCountry',value:'US'}]}},15,'stamp_set');
 expect(p.actualAward).toBe(15); expect(p.row?.status).toBe('match');
});
it('REGRESSION year Set wrapper opposition loses only existing 15',()=>{
 const o=owners[2]; const p=pipeline('year/set-wrappers',o,{title:'Candidate observation',structuredMetadata:{year:'1895'},itemDetails:{year:'1896'}},0,'stamp_set');
 expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('different');
});
it('REGRESSION Scott conflict preserves unrelated matching Country10 and genuine total',()=>{
 const o=owners[0]; const p=pipeline('scottNumber/unrelated-country-preserved',o,{title:'Candidate observation',itemDetails:{scottNumber:'277a',catalogNumber:'277b',country:'United States'}},0,'single_stamp',{scottNumber:'277a',country:'United States'});
 expect(p.direct.awards.find(a=>a.field==='country')?.awardedPoints).toBe(10);
 expect(p.actualAward).toBe(0); expect(p.direct.score).toBe(10); expect(p.ssrTotal).toBe(10);
});
it('CONTROL Other custom Scott is recovery, not independent contradiction',()=>{
 const o=owners[0]; const p=pipeline('scottNumber/other-custom',o,{title:'Candidate observation',itemDetails:{scottNumber:'Other',customScottNumber:'277a'}},35);
 expect(p.actualAward).toBe(35); expect(p.row?.status).toBe('match');
});
it('CONTROL transported owner MATCH never supplies source observation',()=>{
 const o=owners[0]; const p=pipeline('scottNumber/transported-match',o,{title:'Unrelated observation',metadataMatchScore:100,metadataScoreAwards:[{field:'scottNumber',source:'structured',awardedPoints:35,evidence:[{field:'scottNumber',source:'structured',value:'277a'}]}],metadataFieldComparisons:[{fieldKey:'scottNumber',targetValue:'277a',candidateValue:'277a',status:'match'}]},0,'single_stamp',undefined,'unknown');
 expect(p.actualAward).toBe(0); expect(p.row?.status).toBe('unknown'); expect(p.row?.candidateValue).toBe('Unknown');
});
for(const [index,otherField,otherValue] of [[0,'certificationNumber','277b'],[1,'countryOfOrigin','Canada'],[2,'manufactureYear','1896']] as const) it(`CONTROL ${owners[index].field} complementary ${otherField} is not a same-fact alias`,()=>{
 const o=owners[index]; const p=pipeline(`${o.field}/complementary-${otherField}`,o,{title:'Candidate observation',itemDetails:{[o.field]:o.value,[otherField]:otherValue}},o.points);
 expect(p.actualAward).toBe(o.points); expect(p.row?.status).toBe('match');
});

for (const o of owners) {
 it(`Stage2 ${o.field} equivalent-only scalar array recovers once`,()=>{
  const p=pipeline(`${o.field}/equivalent-array`,o,{title:'Candidate observation',localizedAspects:[{name:o.field,values:[o.value,o.equivalent]}]},o.points);
  expect(p.actualAward).toBe(o.points); expect(p.row?.scoreExplanation).toContain(`candidate:localizedAspects[0].values[0]=${o.value}`);
  expect(p.row?.scoreExplanation).toContain(`candidate:localizedAspects[0].values[1]=${o.equivalent}`);
 });
 it(`Stage2 ${o.field} opposed scalar array`,()=>{
  const p=pipeline(`${o.field}/opposed-array`,o,{title:'Candidate observation',localizedAspects:[{name:o.field,values:[o.value,o.opposed]}]},0);
  expect(p.actualAward).toBe(0);
 });
 it(`Stage2 ${o.field} target original wrapper conflict`,()=>{
  const p=pipeline(`${o.field}/target-wrapper`,o,{title:'Candidate observation',details:{[o.field]:o.value}},0,'single_stamp',{[o.field]:o.value,structuredMetadata:{[o.alias]:o.opposed}});
  expect(p.actualAward).toBe(0); expect(p.row?.scoreExplanation).toContain(`target:fullItemDetails.structuredMetadata.${o.alias}=${o.opposed}`);
 });
 it(`Stage2 ${o.field} target equivalent array`,()=>{
  const p=pipeline(`${o.field}/target-equivalent-array`,o,{title:'Candidate observation',details:{[o.field]:o.value}},o.points,'single_stamp',{[o.field]:[o.value,o.equivalent]});
  expect(p.actualAward).toBe(o.points);
 });
 it(`Stage2 ${o.field} bounded JSON original opposition`,()=>{
  const p=pipeline(`${o.field}/json`,o,{title:'Candidate observation',structuredMetadata:JSON.stringify({[o.field]:o.value,[o.alias]:o.opposed})},0);
  expect(p.actualAward).toBe(0);
 });
}
for(const type of ['stamp_set','stamp_set___sheet','stamp_set_sheet']) for(const o of owners.slice(1)) it(`Stage2 ${type} ${o.field} independent title opposition`,()=>{
 const p=pipeline(`${type}/${o.field}/title`,o,{title:o.opposedTitle,details:{[o.field]:o.value}},0,type); expect(p.actualAward).toBe(0);
});
it('Stage2 invalid joined Scott identifier remains Unknown',()=>{
 const o=owners[0],p=pipeline('scott/range',o,{title:'Candidate observation',details:{scottNumber:'277a/277b'}},0,'single_stamp',undefined,'unknown');expect(p.actualAward).toBe(0);
});
