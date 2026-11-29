import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: {} }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Coins Stage2 model forbidden'); } }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('Coins Stage2 DB forbidden'); }, requireDb: () => { throw new Error('Coins Stage2 DB forbidden'); } }));
import { buildVisualTargetMetadata, coinsSingleVisualScore, coinsSetVisualScore, paperMoneyVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
const records: any[] = [];
type Fixture={id:string;type:string;target:any;input:any;row:string;component:string;desired:number;desiredStatus?:string;desiredTitle?:string};
const fixtures:Fixture[] = [
 { id:'year-single-wrapper', type:'single_coin', target:{year:'1903'}, input:{normalizedStructuredMetadata:{year:'1903'},itemDetails:{year:'1904'}}, row:'year',component:'yearDate',desired:0 },
 { id:'year-set-wrapper', type:'coin_set', target:{year:'1950'}, input:{normalizedStructuredMetadata:{year:'1950'},itemDetails:{year:'1951'}},row:'year',component:'yearDate',desired:0 },
 { id:'year-paper-wrapper',type:'paper_money',target:{year:'1934'},input:{normalizedStructuredMetadata:{year:'1934'},itemDetails:{year:'1935'}},row:'year',component:'yearDate',desired:0 },
 { id:'year-single-alias',type:'single_coin',target:{year:'1903'},input:{itemDetails:{year:'1903',issueYear:'1904'}},row:'year',component:'yearDate',desired:0 },
 { id:'year-single-duplicate-label',type:'single_coin',target:{year:'1903'},input:{itemDetails:{year:'1903','Year':'1904'}},row:'year',component:'yearDate',desired:0 },
 { id:'year-single-aspect',type:'single_coin',target:{year:'1903'},input:{localizedAspects:[{name:'Year',value:'1903'},{name:'Year',value:'1904'}]},row:'year',component:'yearDate',desired:0 },
 { id:'year-single-array',type:'single_coin',target:{year:'1903'},input:{itemDetails:{year:['1903','1904']}},row:'year',component:'yearDate',desired:0 },
 { id:'year-target-alias',type:'single_coin',target:{year:'1903',issueYear:'1904'},input:{itemDetails:{year:'1903'}},row:'year',component:'yearDate',desired:0 },
 { id:'year-date-title',type:'single_coin',target:{year:'1903'},input:{title:'Auction ends 11/20/1903',itemDetails:{}},row:'year',component:'yearDate',desired:0 },
 { id:'grade-single-wrapper',type:'single_coin',target:{grade:'MS63'},input:{normalizedStructuredMetadata:{grade:'MS63'},itemDetails:{grade:'MS64'}},row:'grade',component:'numericGrade',desired:0 },
 { id:'grade-paper-wrapper',type:'paper_money',target:{grade:'64'},input:{normalizedStructuredMetadata:{grade:'64'},itemDetails:{grade:'65'}},row:'grade',component:'numericGrade',desired:0 },
 { id:'grade-single-alias',type:'single_coin',target:{grade:'MS63'},input:{itemDetails:{grade:'MS63',numericGrade:'MS64'}},row:'grade',component:'numericGrade',desired:0 },
 { id:'grader-single-wrapper',type:'single_coin',target:{certificationCompany:'PCGS'},input:{normalizedStructuredMetadata:{certificationCompany:'PCGS'},itemDetails:{certificationCompany:'NGC'}},row:'certificationCompany',component:'gradingCompany',desired:0 },
 { id:'grader-paper-wrapper',type:'paper_money',target:{certificationCompany:'PMG'},input:{normalizedStructuredMetadata:{certificationCompany:'PMG'},itemDetails:{certificationCompany:'PCGS'}},row:'certificationCompany',component:'gradingCompany',desired:0 },
 { id:'count-set-wrapper',type:'coin_set',target:{numberOfCoins:5},input:{normalizedStructuredMetadata:{numberOfCoins:5},itemDetails:{numberOfCoins:6}},row:'numberOfCoins',component:'numberOfCoins',desired:0 },
 { id:'count-set-alias',type:'coin_set',target:{numberOfCoins:5},input:{itemDetails:{numberOfCoins:5,coinCount:6}},row:'numberOfCoins',component:'numberOfCoins',desired:0 },
 { id:'packaging-set-wrapper',type:'coin_set',target:{originalPackagingIncluded:'Yes'},input:{normalizedStructuredMetadata:{originalPackagingIncluded:'Yes'},itemDetails:{originalPackagingIncluded:'No'}},row:'originalPackagingIncluded',component:'originalPackagingIncluded',desired:0 },
 { id:'packaging-set-alias',type:'coin_set',target:{originalPackagingIncluded:'Yes'},input:{itemDetails:{originalPackagingIncluded:'Yes',originalPackaging:'No'}},row:'originalPackagingIncluded',component:'originalPackagingIncluded',desired:0 },
 { id:'packaging-without-title',type:'coin_set',target:{originalPackagingIncluded:'No'},input:{title:'without original packaging',itemDetails:{}},row:'originalPackagingIncluded',component:'originalPackagingIncluded',desired:10,desiredTitle:'No (detected in title)' },
 { id:'control-year-equivalent',type:'single_coin',target:{year:'1903'},input:{normalizedStructuredMetadata:{year:1903},itemDetails:{issueYear:'1903'},localizedAspects:[{name:'Year',values:['1903','1903']}]},row:'year',component:'yearDate',desired:20 },
 { id:'control-year-placeholder-fallback',type:'single_coin',target:{year:'1903'},input:{normalizedStructuredMetadata:{year:'Unknown'},itemDetails:{year:'1903'}},row:'year',component:'yearDate',desired:20 },
 { id:'control-year-missing',type:'paper_money',target:{year:'1934'},input:{itemDetails:{}},row:'year',component:'yearDate',desired:0,desiredStatus:'unknown' },
 { id:'control-grade-equivalent',type:'single_coin',target:{grade:'MS63'},input:{normalizedStructuredMetadata:{grade:'MS 63'},itemDetails:{numericGrade:'MS63'}},row:'grade',component:'numericGrade',desired:12 },
 { id:'control-grade-qualifier',type:'single_coin',target:{grade:'MS63 PL'},input:{itemDetails:{grade:'MS63'}},row:'grade',component:'numericGrade',desired:0,desiredStatus:'unknown' },
 { id:'control-grade-qualified-equal',type:'single_coin',target:{grade:'MS63+'},input:{itemDetails:{grade:'MS63+'}},row:'grade',component:'numericGrade',desired:12 },
 { id:'control-grader-custom',type:'single_coin',target:{gradingCompany:'Other',customGradingCompany:'PCGS'},input:{itemDetails:{gradingCompany:'Other',customGradingCompany:'PCGS'}},row:'certificationCompany',component:'gradingCompany',desired:8 },
 { id:'control-count-equivalent',type:'coin_set',target:{numberOfCoins:5},input:{itemDetails:{numberOfCoins:5,coinCount:'5'}},row:'numberOfCoins',component:'numberOfCoins',desired:15 },
 { id:'control-count-title',type:'coin_set',target:{numberOfCoins:5},input:{title:'5-coin set',itemDetails:{}},row:'numberOfCoins',component:'numberOfCoins',desired:15 },
 { id:'control-count-target-quantity',type:'coin_set',target:{quantity:5},input:{itemDetails:{numberOfCoins:5}},row:'numberOfCoins',component:'numberOfCoins',desired:0 },
 { id:'control-packaging-equivalent',type:'coin_set',target:{originalPackagingIncluded:'No'},input:{itemDetails:{originalPackagingIncluded:'No',packaging:'No'}},row:'originalPackagingIncluded',component:'originalPackagingIncluded',desired:10 },
 { id:'control-complementary-set-type',type:'coin_set',target:{setType:'Proof Set'},input:{normalizedStructuredMetadata:{setType:'Proof Silver Set'},itemDetails:{setForm:'Proof Set'}},row:'setType',component:'setType',desired:15 },
 { id:'control-unrelated-single-country',type:'single_coin',target:{year:'1903',country:'United States'},input:{normalizedStructuredMetadata:{year:'1903',country:'United States'},itemDetails:{year:'1904'}},row:'country',component:'countryIssuingAuthority',desired:2 },
 { id:'control-unrelated-set-country',type:'coin_set',target:{numberOfCoins:5,country:'United States'},input:{normalizedStructuredMetadata:{numberOfCoins:5,country:'United States'},itemDetails:{numberOfCoins:6}},row:'country',component:'countryIssuingAuthority',desired:15 },
];
for(const [type,row,component,value,opposite,points,alias] of [
 ['single_coin','year','yearDate','1903','1904',20,'issueYear'],
 ['coin_set','year','yearDate','1950','1951',20,'yearDate'],
 ['paper_money','year','yearDate','1934','1935',15,'issueYear'],
 ['single_coin','grade','numericGrade','MS63','MS64',12,'finalGrade'],
 ['paper_money','grade','numericGrade','64','65',12,'professionalGrade'],
 ['single_coin','certificationCompany','gradingCompany','PCGS','NGC',8,'grader'],
 ['coin_set','numberOfCoins','numberOfCoins','5','6',15,'coinCount'],
 ['coin_set','originalPackagingIncluded','originalPackagingIncluded','Yes','No',10,'packaging'],
] as const) {
 fixtures.push(
 {id:`${type}/${row}/equivalent-array`,type,row,component,target:{[row]:value},input:{localizedAspects:[{name:row,values:[value,value]}]},desired:points,desiredStatus:'match'},
 {id:`${type}/${row}/opposed-array`,type,row,component,target:{[row]:value},input:{localizedAspects:[{name:row,values:[value,opposite]}]},desired:0,desiredStatus:'different'},
 {id:`${type}/${row}/target-wrapper`,type,row,component,target:{[row]:value,structuredMetadata:{[alias]:opposite}},input:{details:{[row]:value}},desired:0,desiredStatus:'different'},
 {id:`${type}/${row}/json-wrapper`,type,row,component,target:{[row]:value},input:{details:{[row]:value},itemDetails:JSON.stringify({[alias]:opposite})},desired:0,desiredStatus:'different'},
 {id:`${type}/${row}/missing-target`,type,row,component,target:{[row]:'Unknown'},input:{details:{[row]:value}},desired:0,desiredStatus:'unknown'},
 );
}
for(const type of ['single_coin','coin_set','paper_money']) fixtures.push({id:`${type}/auction-date`,type,row:'year',component:'yearDate',target:{year:'1903'},input:{title:'Auction ends 11/20/1903'},desired:0,desiredStatus:'unknown'},{id:`${type}/genuine-year-before-date`,type,row:'year',component:'yearDate',target:{year:'1903'},input:{title:'1903 collector object Auction ends 11/20/1904'},desired:type==='paper_money'?15:20,desiredStatus:'match'});
fixtures.push({id:'raw20-preserved',type:'single_coin',row:'isGraded',component:'isGraded',target:{isGraded:'No'},input:{isGraded:false},desired:20,desiredStatus:'match'}, {id:'stale-transport-excluded',type:'single_coin',row:'year',component:'yearDate',target:{year:'1903'},input:{metadataMatchScore:100,metadataScoreAwards:[{field:'yearDate',source:'structured',awardedPoints:20,evidence:[{field:'year',source:'structured',value:'1903'}]}]},desired:0,desiredStatus:'unknown'});
const aliases:Record<string,string[]>={year:['year','issueYear','mintYear','yearDate'],grade:['grade','numericGrade','professionalGrade','finalGrade'],certificationCompany:['certificationCompany','gradingCompany','grader'],numberOfCoins:['numberOfCoins','numberOfCoinsInSet','coinCount','quantity'],originalPackagingIncluded:['originalPackagingIncluded','originalPackaging','packaging'],setType:['setType','setForm','type'],country:['country','issuingCountry','issuingAuthority']};
const plain=(value:string)=>value.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'");
for(const fixture of fixtures) it(fixture.id,()=>{
 const target=buildVisualTargetMetadata({category:'coins',itemType:fixture.type,title:'Collector target',fullItemDetails:fixture.target});
 const input={title:'Collector object',imageUrl:'https://example.test/coins-offline.jpg',...fixture.input};
 const before=structuredClone(input);
 const scorer=fixture.type==='single_coin'?coinsSingleVisualScore:fixture.type==='coin_set'?coinsSetVisualScore:paperMoneyVisualScore;
 const score=scorer(input,target);
 const scored=annotatePreVisualComparableScores([input],target)[0];
 const direct=buildMetadataFieldComparisons(target,scored);
 const output=withMetadataFieldComparisons(target,{...scored,metadataFieldComparisons:direct});
 const second=withMetadataFieldComparisons(target,output);
 expect(second.metadataFieldComparisons).toEqual(output.metadataFieldComparisons);
 expect(second.metadataMatchScore).toBe(output.metadataMatchScore);
 expect(second.metadataScoreAwards).toEqual(output.metadataScoreAwards);
 const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:output}));
 const body=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]??'';
 const rawCells=[...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(r=>[...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(c=>c[1]));
 const rows=output.metadataFieldComparisons;
 const row=rows.find((r:any)=>r.fieldKey===fixture.row);
 const selected=score.awards.filter(a=>a.field===fixture.component);
 const componentAward=selected.reduce((sum,a)=>sum+a.awardedPoints,0);
 records.push({id:fixture.id,type:fixture.type,rawTarget:fixture.target,input,target,score,component:fixture.component,currentAward:componentAward,desiredAward:fixture.desired,originalObservations:metadataOwnerObservations(input,aliases[fixture.row] || [fixture.row]),targetObservations:metadataOwnerObservations(fixture.target,aliases[fixture.row] || [fixture.row]),direct,rows,row,selectedAward:selected,rawCells,cells:rawCells.map(c=>c.map(plain)),ssrTotal:rawCells.reduce((sum,c)=>sum+Number(plain(c[6])),0),outputScore:output.metadataMatchScore,html});
 expect(input).toEqual(before);
 expect(rawCells.every(c=>c.length===8)).toBe(true);
 expect(rows.reduce((sum:number,r:any)=>sum+(r.rankingContribution?.potentialPoints??0),0)).toBe(100);
 expect(rawCells.reduce((sum,c)=>sum+Number(plain(c[6])),0)).toBe(output.metadataMatchScore);
 expect(componentAward).toBe(fixture.desired);
 expect(selected.length).toBeLessThanOrEqual(1);
 if(fixture.id.includes('/equivalent-array')) { expect(row?.scoreExplanation).toContain('localizedAspects[0].values[0]=');expect(row?.scoreExplanation).toContain('localizedAspects[0].values[1]='); }
 if(fixture.id.includes('/target-wrapper')) expect(row?.scoreExplanation).toContain('target:fullItemDetails.structuredMetadata.');
 if(fixture.desired===0) { expect(row?.rankingContribution?.awards).toEqual([]);expect(row?.rankingContribution?.sources).toEqual([]);expect(row?.rankingContribution?.scoringEvidence).toEqual([]); }
 if(fixture.id==='packaging-without-title') {expect(row?.status).toBe('match');expect(row?.rankingContribution?.titleDerived).toBe(true);expect(selected[0].evidence?.[0].value).toBe('No');}

 if(!fixture.id.startsWith('control-') && fixture.desired===0 && !fixture.desiredStatus) {
  expect(row?.status).toBe(fixture.id==='year-date-title'?'unknown':'different');
  expect(row?.rankingContribution?.awardedPoints).toBe(0);
  expect(row?.rankingContribution?.structured).toBe(false);
  expect(row?.rankingContribution?.titleDerived).toBe(false);
 }
 if('desiredTitle' in fixture) expect(row?.titleDerivedValue).toBe(fixture.desiredTitle);
 if('desiredStatus' in fixture) expect(row?.status).toBe(fixture.desiredStatus);
});
