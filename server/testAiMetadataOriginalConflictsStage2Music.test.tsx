import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw Error('Music Stage2 forbids model calls'); } }));
import * as api from './testAiVisualSourceFilter';
import { MetadataComparisonTable as Table } from '../client/src/components/TestAiMetadataComparisonTable';
const potentials:Record<string,number>={artist:20,releaseYear:8,edition:5,isGraded:10,format:15};
type Case={id:string;field:string;details:Record<string,unknown>;candidate:any;want:number;status?:string;defect?:boolean;type?:string;other?:Record<string,number>};
const cases:Case[]=[
 {id:'artist-alias-conflict-D7',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemDetails:JSON.stringify({artist:'Nirvana',performer:'Pearl Jam'})},want:0,status:'different',defect:true},
 {id:'artist-root-wrapper-conflict-D7',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',artist:'Nirvana',itemDetails:JSON.stringify({artist:'Pearl Jam'})},want:0,status:'different',defect:true},
 {id:'artist-wrapper-conflict-D11',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',fullItemDetails:{artist:'Nirvana'},itemDetails:JSON.stringify({artist:'Pearl Jam'})},want:0,status:'different',defect:true},
 {id:'artist-normalized-label-conflict',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemDetails:JSON.stringify({artist:'Nirvana','Artist':'Pearl Jam'})},want:0,status:'different',defect:true},
 {id:'artist-aspect-array-conflict',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemSpecifics:[{name:'artist',values:['Nirvana','Pearl Jam']}]},want:0,status:'different',defect:true},
 {id:'artist-tribute-substring-D6',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemDetails:JSON.stringify({artist:'Nirvana Tribute Band'})},want:0,status:'different',defect:true},
 {id:'artist-title-does-not-rescue-opposed-structured',field:'artist',details:{artist:'Nirvana'},candidate:{title:'Nirvana',itemDetails:JSON.stringify({artist:'Pearl Jam'})},want:0,status:'different'},
 {id:'artist-compatible-region-aliases',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemDetails:JSON.stringify({artist:'Nirvana',performer:'Nirvana (US)'})},want:20,status:'match'},
 {id:'artist-equivalent-aspect-duplicates',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemSpecifics:[{name:'Artist',values:['Nirvana','Nirvana (US)']}]},want:20,status:'match'},
 {id:'artist-equivalent-wrappers-once',field:'artist',details:{artist:'Nirvana'},candidate:{title:'Nirvana',artist:'Nirvana',normalizedStructuredMetadata:{artist:'Nirvana'},fullItemDetails:{artist:'Nirvana'},itemDetails:JSON.stringify({artist:'Nirvana'})},want:20,status:'match'},
 {id:'artist-absent-unknown',field:'artist',details:{artist:'Nirvana'},candidate:{title:''},want:0,status:'unknown'},
 {id:'artist-placeholder-wrapper-not-conflict',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',fullItemDetails:{artist:'Other'},itemDetails:JSON.stringify({artist:'Nirvana'})},want:20,status:'match'},
 {id:'artist-unsupported-creator-no-support',field:'artist',details:{artist:'Nirvana'},candidate:{title:'',itemDetails:JSON.stringify({creator:'Pearl Jam'})},want:0,status:'unknown'},
 {id:'artist-conflict-does-not-suppress-releaseTitle',field:'artist',details:{artist:'Nirvana',releaseTitle:'Nevermind'},candidate:{title:'',fullItemDetails:{artist:'Nirvana',releaseTitle:'Nevermind'},itemDetails:JSON.stringify({artist:'Pearl Jam'})},want:0,status:'different',defect:true,other:{releaseTitle:15}},
 {id:'year-wrapper-conflict-D11',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'',fullItemDetails:{releaseYear:'1991'},itemDetails:JSON.stringify({releaseYear:'2001'})},want:0,status:'different',defect:true},
 {id:'year-alias-conflict',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'',itemDetails:JSON.stringify({releaseYear:'1991',year:'2001'})},want:0,status:'different',defect:true},
 {id:'year-title-different-D3',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'2001'},want:0,status:'different',defect:true},
 {id:'year-structured-title-both-different-D3',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'Nirvana Nevermind 2001',itemDetails:JSON.stringify({releaseYear:'2001'})},want:0,status:'different',defect:true},
 {id:'year-structured-different-matching-title',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'Nirvana Nevermind 1991',itemDetails:JSON.stringify({releaseYear:'2001'})},want:0,status:'different',defect:true},
 {id:'year-equivalent-alias-wrappers',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'',fullItemDetails:{releaseYear:1991},itemDetails:JSON.stringify({year:'1991'})},want:8,status:'match'},
 {id:'year-title-exact-positive',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:'Nirvana Nevermind 1991'},want:8,status:'match'},
 {id:'year-absent-unknown',field:'releaseYear',details:{releaseYear:'1991'},candidate:{title:''},want:0,status:'unknown'},
 {id:'year-numeric-zero-preserved',field:'releaseYear',details:{releaseYear:0},candidate:{title:'',itemDetails:JSON.stringify({releaseYear:0})},want:8,status:'match'},
 {id:'edition-wrapper-conflict-D11',field:'edition',details:{edition:'First Pressing'},candidate:{title:'',fullItemDetails:{edition:'First Pressing'},itemDetails:JSON.stringify({edition:'Second Pressing'})},want:0,status:'different',defect:true},
 {id:'edition-alias-conflict',field:'edition',details:{edition:'First Pressing'},candidate:{title:'',itemDetails:JSON.stringify({edition:'First Pressing',pressing:'Second Pressing'})},want:0,status:'different',defect:true},
 {id:'edition-first-equivalent-complementary',field:'edition',details:{edition:'1st Edition'},candidate:{title:'',fullItemDetails:{edition:'First Pressing'},itemDetails:JSON.stringify({pressing:'First Edition, First Pressing'})},want:5,status:'match'},
 {id:'edition-competing-pressing-not-equivalent',field:'edition',details:{edition:'First Pressing'},candidate:{title:'',itemDetails:JSON.stringify({edition:'First Edition, Second Pressing'})},want:0,status:'different'},
 {id:'edition-title-does-not-rescue-structured',field:'edition',details:{edition:'1st Edition'},candidate:{title:'First Pressing',itemDetails:JSON.stringify({edition:'Second Pressing'})},want:0,status:'different'},
 {id:'edition-supported-title-only',field:'edition',details:{edition:'1st Edition'},candidate:{title:'First Pressing'},want:5,status:'match'},
 {id:'edition-pressingDetails-own-zero-note',field:'edition',details:{edition:'First Edition',pressingDetails:'First Pressing'},candidate:{title:'',itemDetails:JSON.stringify({pressingDetails:'First Pressing'})},want:5,status:'match',other:{pressingDetails:0}},
 {id:'edition-matrix-notes-complementary',field:'edition',details:{edition:'First Pressing',pressingDetails:'A1 / B1 matrix'},candidate:{title:'',itemDetails:JSON.stringify({edition:'First Pressing',pressingDetails:'A1 / B1 matrix'})},want:5,status:'match',other:{pressingDetails:0}},
 {id:'edition-color-variant-complementary',field:'edition',details:{edition:'First Pressing'},candidate:{title:'',itemDetails:JSON.stringify({edition:'First Pressing',variant:'Red Vinyl'})},want:5,status:'match'},
 {id:'edition-absent-unknown',field:'edition',details:{edition:'First Pressing'},candidate:{title:''},want:0,status:'unknown'},
 {id:'raw-pool-preserved',field:'isGraded',details:{isGraded:'no'},candidate:{title:'',isGraded:'no'},want:10,status:'match',other:{grade:0,certificationCompany:0}},
 {id:'raw-conflicted-state-preserved',field:'isGraded',details:{isGraded:'no'},candidate:{title:'',isGraded:'no',graded:'yes'},want:0,status:'unknown'},
 {id:'format-informational-itemType-preserved',field:'format',details:{},candidate:{title:'',itemDetails:JSON.stringify({format:'vinyl_record',itemType:'vinyl_record'})},want:15,status:'match',other:{itemType:0}},
 {id:'legacy-collection-not-promoted',field:'artist',details:{artist:'Nirvana'},candidate:{title:'Nirvana',itemDetails:JSON.stringify({artist:'Nirvana'})},type:'collection_lot',want:0},
];

for(const [field,value,opposite,alias,points] of [['artist','Nirvana','Pearl Jam','performer',20],['releaseYear','1991','2001','year',8],['edition','First Pressing','Second Pressing','variant',5]] as const) {
 cases.push({id:`${field}/target-wrapper-conflict`,field,details:{[field]:value,structuredMetadata:{[alias]:opposite}},candidate:{itemDetails:{[field]:value}},want:0,status:'different'},
 {id:`${field}/equivalent-only-array`,field,details:{[field]:value},candidate:{localizedAspects:[{name:field,values:[value,value]}]},want:points,status:'match'},
 {id:`${field}/target-equivalent`,field,details:{[field]:value,structuredMetadata:{[field]:value}},candidate:{itemDetails:{[field]:value}},want:points,status:'match'});
}
function inspect(c:Case){
 const meta=api.buildVisualTargetMetadata({title:'Nevermind',category:'music',itemType:c.type??'vinyl_record',fullItemDetails:c.details});
 const before=JSON.stringify(c.candidate);const scoring=api.musicVisualScore(c.candidate,meta);
 const scored={...c.candidate,metadataMatchScore:scoring.score,metadataMatchReasons:scoring.matched,metadataUnknownFields:scoring.unknown,metadataScoreAwards:scoring.awards};
 const annotated=api.annotatePreVisualComparableScores([c.candidate],meta)[0]; expect(annotated.metadataMatchScore??0).toBe(scoring.score); const built=api.buildMetadataFieldComparisons(meta,scored);const projected=api.withMetadataFieldComparisons(meta,scored);const rows=projected.metadataFieldComparisons;
 const second=api.withMetadataFieldComparisons(meta,projected);expect(second.metadataFieldComparisons).toEqual(rows);expect(second.metadataScoreAwards).toEqual(projected.metadataScoreAwards);
 const html=renderToStaticMarkup(<Table listing={projected}/>);
 const body=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]??'';
 const cells=[...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m=>[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(x=>x[1]));
 const idx=rows.findIndex((r:any)=>r.fieldKey===c.field);const row=rows[idx];const renderedTotal=Number(html.match(/data-ranking-score-total[^>]*>([^<]*)/)?.[1]);
 //traces.push({subject,id:c.id,raw_target:{title:'Nevermind',category:'music',itemType:c.type??'vinyl_record',fullItemDetails:c.details},candidate:c.candidate,targetMetadata:meta,observations:metadataOwnerObservations(c.candidate,aliases[c.field]??[c.field]),flattened:extractCandidateStructuredMetadata(c.candidate),scoring,builtRows:built,projectedRows:rows,renderedFocus:cells[idx],renderedTotal,desired:{ownerAward:c.want,status:c.status,existingPotential:potentials[c.field],unrelatedAwards:c.other??{}}});
 expect(JSON.stringify(c.candidate)).toBe(before);
 expect(renderedTotal).toBe(scoring.score);
 expect(projected.metadataMatchScore??0).toBe(scoring.score);
 if(!c.type) {expect(row?.rankingContribution?.potentialPoints).toBe(potentials[c.field]);expect(rows.reduce((sum:number,r:any)=>sum+(r.rankingContribution?.potentialPoints??0),0)).toBe(100);}
 if(c.id==='year-title-exact-positive') {expect(row?.titleDerivedValue).toContain('1991');expect(row?.rankingContribution?.titleDerived).toBe(true);}
 if(c.want===0 && c.status==='different') {expect(row?.rankingContribution?.sources).toEqual([]);expect(row?.rankingContribution?.awards).toEqual([]);expect(cells[idx]?.[7]).toContain('different');}
 for(const [field,points] of Object.entries(c.other??{})) expect(rows.find((r:any)=>r.fieldKey===field)?.rankingContribution?.awardedPoints??0).toBe(points);
 return {scoring,row,cells:cells[idx]};
}
describe(`Music specialist bounded desired actual scorer builder projector SSR`,()=>{
 for(const c of cases) it(`${c.defect?'EXPECTED-CORRECT':'PRESERVE'} ${c.id}`,()=>{
  const p=inspect(c);expect(p.row?.rankingContribution?.awardedPoints??0).toBe(c.want);
  if(c.status) expect(p.row?.status).toBe(c.status);
  if(c.want>0) expect(p.scoring.awards.filter(a=>a.field===c.field)).toHaveLength(1);
  if(c.want===0) expect(p.row?.rankingContribution?.matched).toBe(false);
  if(c.defect && c.want===0) {expect(p.row?.rankingContribution?.structured).toBe(false);expect(p.row?.rankingContribution?.titleDerived).toBe(false);}
 });
});
