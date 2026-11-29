import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Vintage Toys Stage2 offline probe forbids model/provider calls'); } }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { buildVisualTargetMetadata, vintageToyVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
type Case = {id:string; family:string; type:string; details:Record<string,unknown>; candidate:Record<string,unknown>; key:string; desired:number; desiredStatus?:string; preserve?:boolean};
const cases:Case[] = [
 {id:'numeric-set-wrapper',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{structuredMetadata:{setNumber:'6285'},itemDetails:{setNumber:'6286'}},key:'setNumber',desired:0,desiredStatus:'different'},
 {id:'numeric-set-target-alias',family:'numeric',type:'lego',details:{setNumber:'6285',setNo:'6286'},candidate:{itemDetails:{setNumber:'6285'}},key:'setNumber',desired:0,desiredStatus:'different'},
 {id:'numeric-count-wrapper',family:'numeric',type:'board_game',details:{numberOfPieces:'100'},candidate:{structuredMetadata:{numberOfPieces:'100'},itemDetails:{numberOfPieces:'101'}},key:'numberOfPieces',desired:0,desiredStatus:'different'},
 {id:'numeric-count-target-alias',family:'numeric',type:'board_game',details:{numberOfPieces:'100',pieceCount:'101'},candidate:{itemDetails:{numberOfPieces:'100'}},key:'numberOfPieces',desired:0,desiredStatus:'different'},
 {id:'numeric-piece-wrapper',family:'numeric',type:'lego',details:{pieceCount:'592'},candidate:{structuredMetadata:{pieceCount:'592'},itemDetails:{pieceCount:'593'}},key:'pieceCount',desired:0,desiredStatus:'different'},
 {id:'numeric-set-aspect-shadow',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{structuredMetadata:{setNumber:'6285'},localizedAspects:[{name:'Set Number',values:['6286']}]},key:'setNumber',desired:0,desiredStatus:'different'},
 {id:'numeric-array-equivalent',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{localizedAspects:[{name:'Set Number',values:['6285','6285']}]},key:'setNumber',desired:25,desiredStatus:'match'},
 {id:'numeric-array-opposed',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{localizedAspects:[{name:'Set Number',values:['6285','6286']}]},key:'setNumber',desired:0,desiredStatus:'different'},
 {id:'numeric-equivalent-scalar',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{structuredMetadata:{setNumber:'LEGO set 6285'},itemDetails:{setNo:'#6285'}},key:'setNumber',desired:25,desiredStatus:'match',preserve:true},
 {id:'numeric-count-equivalent',family:'numeric',type:'board_game',details:{numberOfPieces:'100'},candidate:{structuredMetadata:{numberOfPieces:'100 pieces'},itemDetails:{pieceCount:'100'}},key:'numberOfPieces',desired:10,desiredStatus:'match',preserve:true},
 {id:'numeric-leading-zero-distinct',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{itemDetails:{setNumber:'06285'}},key:'setNumber',desired:0,desiredStatus:'different',preserve:true},
 {id:'numeric-missing',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{},key:'setNumber',desired:0,desiredStatus:'unknown',preserve:true},
 {id:'identity-candidate-alias',family:'identity',type:'action_figure',details:{toyName:'Example Name'},candidate:{itemDetails:{toyName:'Example Name',character:'Contrary Name'}},key:'toyName',desired:0,desiredStatus:'different'},
 {id:'identity-wrapper',family:'identity',type:'plush_toy',details:{toyNameCharacter:'Example Name'},candidate:{structuredMetadata:{toyNameCharacter:'Example Name'},itemDetails:{toyNameCharacter:'Contrary Name'}},key:'toyName',desired:0,desiredStatus:'different'},
 {id:'identity-target-alias',family:'identity',type:'model_kit',details:{modelKitName:'Example Name',modelName:'Contrary Name'},candidate:{itemDetails:{modelKitName:'Example Name'}},key:'modelKitName',desired:0,desiredStatus:'different'},
 {id:'identity-normalized-label-shadow',family:'identity',type:'electronic_toy',details:{toyName:'Example Name'},candidate:{itemDetails:{toyName:'Example Name','Toy Name':'Contrary Name'}},key:'toyName',desired:0,desiredStatus:'different'},
 {id:'identity-aspect-shadow',family:'identity',type:'playset',details:{playsetName:'Example Name'},candidate:{structuredMetadata:{playsetName:'Example Name'},itemSpecifics:[{name:'Playset Name',value:'Contrary Name'}]},key:'playsetName',desired:0,desiredStatus:'different'},
 {id:'identity-complementary-character',family:'identity',type:'action_figure',details:{toyName:'Darth Vader'},candidate:{itemDetails:{toyName:'Darth Vader Action Figure',character:'Darth Vader'}},key:'toyName',desired:25,preserve:true},
 {id:'identity-equivalent',family:'identity',type:'action_figure',details:{toyName:'Example Name'},candidate:{structuredMetadata:{toyName:'Example Name'},itemDetails:{character:'example name'}},key:'toyName',desired:25,desiredStatus:'match',preserve:true},
 {id:'identity-title-positive',family:'identity',type:'model_kit',details:{modelKitName:'Example Name'},candidate:{title:'Example Name'},key:'modelKitName',desired:25,desiredStatus:'match',preserve:true},
 {id:'identity-missing',family:'identity',type:'action_figure',details:{toyName:'Example Name'},candidate:{},key:'toyName',desired:0,desiredStatus:'unknown',preserve:true},
 {id:'state-working-negative',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{itemDetails:{workingCondition:'Not Working'}},key:'workingCondition',desired:0,desiredStatus:'different'},
 {id:'state-working-title-rescue',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{title:'Example Listing working',itemDetails:{workingCondition:'Not Working'}},key:'workingCondition',desired:0,desiredStatus:'different'},
 {id:'state-working-alias',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{itemDetails:{workingCondition:'Working',functionality:'Not Working'}},key:'workingCondition',desired:0,desiredStatus:'different'},
 {id:'state-working-wrapper',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{structuredMetadata:{workingCondition:'Working'},itemDetails:{workingCondition:'Not Working'}},key:'workingCondition',desired:0,desiredStatus:'different'},
 {id:'state-build-target-alias',family:'operating_build_state',type:'model_kit',details:{builtOrUnbuilt:'Unbuilt',buildStatus:'Built'},candidate:{itemDetails:{builtOrUnbuilt:'Unbuilt'}},key:'builtOrUnbuilt',desired:0,desiredStatus:'different'},
 {id:'state-build-wrapper',family:'operating_build_state',type:'model_kit',details:{builtOrUnbuilt:'Unbuilt'},candidate:{structuredMetadata:{builtOrUnbuilt:'Unbuilt'},itemDetails:{builtOrUnbuilt:'Built'}},key:'builtOrUnbuilt',desired:0,desiredStatus:'different'},
 {id:'state-build-equivalent',family:'operating_build_state',type:'model_kit',details:{builtOrUnbuilt:'Unbuilt'},candidate:{structuredMetadata:{builtOrUnbuilt:'Unbuilt'},itemDetails:{buildStatus:'unbuilt'}},key:'builtOrUnbuilt',desired:15,desiredStatus:'match',preserve:true},
 {id:'state-working-equivalent',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{structuredMetadata:{workingCondition:'Working'},itemDetails:{functionality:'working'}},key:'workingCondition',desired:15,desiredStatus:'match',preserve:true},
 {id:'state-partial-distinct',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{itemDetails:{workingCondition:'Partially Working'}},key:'workingCondition',desired:0,desiredStatus:'different'},
 {id:'state-missing',family:'operating_build_state',type:'electronic_toy',details:{workingCondition:'Working'},candidate:{},key:'workingCondition',desired:0,desiredStatus:'unknown',preserve:true},
 {id:'preserve-carded',family:'preservation',type:'action_figure',details:{complete:'Yes',packagingType:'Carded',accessoriesIncluded:'Yes'},candidate:{title:'Unrelated listing MOC'},key:'complete',desired:10,desiredStatus:'match',preserve:true},
 {id:'preserve-carded-contrary',family:'preservation',type:'action_figure',details:{complete:'Yes'},candidate:{title:'Unrelated listing Carded incomplete'},key:'complete',desired:0,preserve:true},
 {id:'preserve-or-complement',family:'preservation',type:'electronic_toy',details:{soundWorks:'Yes',lightsWork:'Yes'},candidate:{itemDetails:{soundWorks:'Yes',lightsWork:'No'}},key:'soundOrLights',desired:5},
 {id:'preserve-or-same-branch-conflict',family:'deferred',type:'electronic_toy',details:{soundWorks:'Yes'},candidate:{structuredMetadata:{soundWorks:'Yes'},itemDetails:{soundWorks:'No'}},key:'soundOrLights',desired:0},
 {id:'preserve-raw-plush',family:'preservation',type:'plush_toy',details:{isGraded:'No'},candidate:{itemDetails:{isGraded:0}},key:'isGraded',desired:20,desiredStatus:'match',preserve:true},
 {id:'preserve-lot',family:'preservation',type:'collection_lot',details:{lotName:'Mixed toys'},candidate:{itemDetails:{lotName:'Mixed toys'}},key:'lotName',desired:0,desiredStatus:'match',preserve:true},
 {id:'preserve-plush-info',family:'preservation',type:'plush_toy',details:{cleanlinessOdorNotes:'Clean'},candidate:{itemDetails:{cleanlinessOdorNotes:'Clean'}},key:'cleanlinessOdorNotes',desired:0,desiredStatus:'match',preserve:true}
];
cases.push(
 {id:'numeric-unparseable-array-stays-unresolved',family:'numeric',type:'lego',details:{setNumber:'6285'},candidate:{localizedAspects:[{name:'Set Number',values:['6285','not a set number']}]},key:'setNumber',desired:0,desiredStatus:'unknown',preserve:true},
 {id:'numeric-unparseable-wrapper-stays-unresolved',family:'numeric',type:'board_game',details:{numberOfPieces:'100'},candidate:{structuredMetadata:{numberOfPieces:'100'},itemDetails:{pieceCount:'100 or 101 pieces'}},key:'numberOfPieces',desired:0,desiredStatus:'unknown',preserve:true},
 {id:'numeric-set-and-count-independent',family:'numeric',type:'lego',details:{setNumber:'6285',pieceCount:'592'},candidate:{itemDetails:{setNumber:'6285',pieceCount:'592'}},key:'setNumber',desired:25,desiredStatus:'match',preserve:true},
 {id:'identity-board-game-disjoint-originals',family:'identity',type:'board_game',details:{gamePuzzleName:'Masters of the Universe'},candidate:{structuredMetadata:{gamePuzzleName:'MOTU'},itemDetails:{gameName:'Monopoly'}},key:'gamePuzzleName',desired:0,desiredStatus:'different',preserve:true},
 {id:'identity-richer-character-stays-complement',family:'identity',type:'plush_toy',details:{toyNameCharacter:'Darth Vader'},candidate:{itemDetails:{toyNameCharacter:'Darth Vader Plush',character:'Darth Vader'}},key:'toyName',desired:30,desiredStatus:'match',preserve:true}
);
const observations:any[]=[];
function run(c:Case){
 const details={isGraded:'Yes',...c.details},candidate={title:'Unrelated listing',...c.candidate};
 const original=structuredClone({details,candidate});
 const metadata=buildVisualTargetMetadata({title:'Audit target',category:'vintage_toys',itemType:c.type,fullItemDetails:details});
 const score=vintageToyVisualScore(candidate,metadata);
 const scored={...candidate,metadataMatchScore:score.score,metadataMatchReasons:score.matched,metadataUnknownFields:score.unknown,metadataScoreAwards:score.awards};
 const annotated=annotatePreVisualComparableScores<any>([candidate],metadata)[0];expect(annotated.metadataMatchScore??0).toBe(score.score);
 const direct=buildMetadataFieldComparisons(metadata,scored),projected=withMetadataFieldComparisons(metadata,scored);
 const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:projected}));
 const rendered=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]?.match(/<tr\b[\s\S]*?<\/tr>/g)??[];
 const row=projected.metadataFieldComparisons.find((r:any)=>r.fieldKey===c.key);
 const rowHtml=rendered[projected.metadataFieldComparisons.findIndex((r:any)=>r.fieldKey===c.key)];
 observations.push({...c,rawTarget:{title:'Audit target',category:'vintage_toys',itemType:c.type,fullItemDetails:details},rawCandidate:candidate,metadata,score,direct,projected,row,rowHtml,html});
 expect({details,candidate}).toEqual(original);
 expect(projected.metadataMatchScore).toBe(score.score);
 expect(projected.metadataScoreAwards).toEqual(score.awards);
 expect(projected.metadataFieldComparisons).toEqual(direct);
 expect(withMetadataFieldComparisons(metadata,projected)).toEqual(projected);
 expect(new Set(direct.map((r:any)=>r.fieldKey)).size).toBe(direct.length);
 expect(rendered.length).toBe(direct.length);
 expect(direct.reduce((n:number,r:any)=>n+(r.rankingContribution?.awardedPoints??0),0)).toBe(score.score);
 expect(direct.reduce((n:number,r:any)=>n+(r.rankingContribution?.potentialPoints??0),0)).toBe(c.type==='collection_lot'?0:100);
 expect(html).toContain(`data-ranking-score-total="true">${score.score}<`);
 if(c.family!=='deferred'){
  expect(row?.rankingContribution?.awardedPoints??0).toBe(c.desired);
  if(c.desiredStatus)expect(row?.status).toBe(c.desiredStatus);
 }
 if(c.desired===0 && c.desiredStatus==='different') {expect(row?.rankingContribution?.sources).toEqual([]);expect(row?.rankingContribution?.awards).toEqual([]);expect(rowHtml).toContain('different');}
 if(c.id==='preserve-carded'){
  expect(direct.find((r:any)=>r.fieldKey==='packagingType')?.rankingContribution?.awardedPoints).toBe(10);
  expect(direct.find((r:any)=>r.fieldKey==='accessoriesIncluded')?.rankingContribution?.awardedPoints).toBe(0);
 }
 if(c.id==='preserve-or-complement'){
  expect(row?.rankingContribution?.awardedPoints).toBe(5);
  for(const key of ['soundWorks','lightsWork'])expect(direct.find((r:any)=>r.fieldKey===key)?.rankingContribution?.awardedPoints).toBe(0);
 }
 if(c.id==='preserve-raw-plush'){
  for(const key of ['grade','certificationCompany'])expect(direct.find((r:any)=>r.fieldKey===key)?.rankingContribution?.potentialPoints).toBe(0);
 }
 return {row,score,rowHtml};
}
describe('vintage_toys bounded read-only current-pipeline observations and preservation',()=>{
 it.each(cases)('$id',c=>{run(c);});
});
describe('vintage_toys bounded expected-correctness contract, actual defects remain failures',()=>{
 it.each(cases.filter(c=>!c.preserve && ['numeric','identity','operating_build_state'].includes(c.family)))('$id',c=>{
  const {row,score,rowHtml}=run(c);
  expect(row?.rankingContribution?.awardedPoints??0).toBe(c.desired);
  if(c.desiredStatus)expect(row?.status).toBe(c.desiredStatus);
  if(c.desired===0){
   expect(score.awards.filter(a=>a.field===row?.scoreComponent)).toEqual([]);
   expect(row?.rankingContribution?.matched).toBe(false);
   expect(rowHtml).toContain('data-ranking-score="true">0</td>');
  }
 });
});
