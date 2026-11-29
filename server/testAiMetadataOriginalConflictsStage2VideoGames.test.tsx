import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Video Games Stage2 model forbidden'); } }));
import * as api from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
const root='development';
type Kind = 'game' | 'console' | 'accessory';
type Case = { id: string; family: string; type: Kind; target: any; candidate: any; component: string; row: string; points: number; aliases: string[]; expectedAward: number; expectedResult: string; conflict?: boolean; preserve?: string };
const region = (id:string,type:Kind,candidate:any,expectedAward:number,expectedResult:string,extra:any={}) => ({id,family:'region',type,target:{region:'NTSC-U'},candidate,component:'region',row:'region',points:type==='console'?15:10,aliases:['region'],expectedAward,expectedResult,...extra});
const grade = (id:string,type:Kind,candidate:any,expectedAward:number,expectedResult:string,extra:any={}) => ({id,family:'structured_grade',type,target:{grade:'9'},candidate,component:'grade',row:'grade',points:type==='console'?5:10,aliases:['grade','numericGrade','gameGrade','finalGrade','professionalGrade'],expectedAward,expectedResult,...extra});
const cib = (id:string,type:Kind,candidate:any,expectedAward:number,expectedResult:string,extra:any={}) => ({id,family:'completeness',type,target:{completeInBox:'Yes'},candidate,component:'completeInBox',row:'completeInBox',points:type==='accessory'?10:5,aliases:type==='accessory'?['completeInBox','originalPackaging','packaging','packageType','boxIncluded']:['completeInBox','complete','isComplete','completeness','sealed','factorySealed','sealedStatus'],expectedAward,expectedResult,...extra});
const cases:Case[] = [
 region('region/game/direct-details-opposition','game',{title:'',region:'NTSC-U',details:{region:'PAL'},edition:'Standard'},0,'different',{target:{region:'NTSC-U',edition:'Standard'},conflict:true}),
 region('region/console/direct-details-opposition','console',{title:'',region:'NTSC-U',details:{region:'PAL'}},0,'different',{conflict:true}),
 region('region/game/normalized-label-opposition','game',{title:'',region:'NTSC-U','Region':'PAL'},0,'different',{conflict:true}),
 region('region/game/aspect-array-opposition','game',{title:'',region:'NTSC-U',localizedAspects:[{name:'Region',value:['NTSC-U','PAL']}]},0,'different',{conflict:true}),
 region('region/game/title-opposition','game',{title:'Metroid PAL',region:'NTSC-U'},0,'different',{conflict:true}),
 region('region/game/equivalent-duplicates','game',{title:'',region:'NTSC-U',details:{region:'NTSC-U'},aspects:[{name:'Region',value:['NTSC-U','NTSC-U']}]},10,'match',{preserve:'Duplicate genuine facts score once'}),
 region('region/game/unknown-not-opposition','game',{title:'',region:'NTSC-U',details:{region:'Unknown'}},10,'match',{preserve:'Unknown is not a contrary fact'}),
 region('region/game/missing','game',{title:''},0,'unknown',{preserve:'Missing remains unknown'}),
 region('region/game/different','game',{title:'',region:'PAL'},0,'different',{preserve:'Existing explicit different'}),
 grade('grade/game/numericGrade-opposition','game',{title:'',grade:'9',numericGrade:'8'},0,'different',{conflict:true}),
 grade('grade/console/numericGrade-opposition','console',{title:'',grade:'9',numericGrade:'8'},0,'different',{conflict:true}),
 grade('grade/game/gameGrade-opposition','game',{title:'',grade:'9',gameGrade:'8'},0,'different',{conflict:true}),
 grade('grade/game/direct-details-opposition','game',{title:'',grade:'9',details:{grade:'8'}},0,'different',{conflict:true}),
 grade('grade/game/aspect-array-opposition','game',{title:'',grade:'9',localizedAspects:[{name:'Grade',value:['9','8']}]},0,'different',{conflict:true}),
 grade('grade/game/equivalent-decimals','game',{title:'',grade:'9.00',numericGrade:'9',details:{grade:'9.0'}},10,'match',{preserve:'Canonical decimals are equivalent, not conflicts'}),
 grade('grade/game/soft-suffix-equivalence','game',{title:'',grade:'9 A+',numericGrade:'9 A++'},10,'match',{target:{grade:'9 A++'},preserve:'Accepted Video Games soft seal suffixes'}),
 grade('grade/game/structured-title-precedence','game',{title:'Metroid PSA 8.5',grade:'7.50'},10,'different',{target:{grade:'7.5'},preserve:'Accepted structured Grade7.50/title8.5 precedence'}),
 grade('grade/game/uncertain-qualifier','game',{title:'',grade:'9 Unknown'},0,'unknown',{preserve:'Uncertain grade qualifier cannot confirm grade'}),
 grade('grade/game/numeric-plus-difference','game',{title:'',grade:'9+'},0,'different',{preserve:'Numeric plus remains significant'}),
 grade('grade/game/uncertain-alias-not-known-opposition','game',{title:'',grade:'9',numericGrade:'9 Unknown'},10,'match',{preserve:'Incomplete alias is not a proven conflicting grade'}),
 grade('grade/game/unknown-alias-not-opposition','game',{title:'',grade:'9',numericGrade:'Unknown'},10,'match',{preserve:'Unknown grade alias does not suppress existing selected grade'}),
 grade('grade/game/raw-wrapper-opposition','game',{title:'',isGraded:'No',details:{grade:'9'}},0,'unknown',{target:{isGraded:'No'},component:'isGraded',row:'isGraded',points:25,aliases:['isGraded','grade'],preserve:'Existing raw versus graded conflict veto and pool'}),
 grade('grade/game/PSA-WATA-equivalence','game',{title:'',gradingCompany:'PSA',grader:'WATA'},5,'match',{target:{gradingCompany:'PSA'},component:'gradingCompany',row:'certificationCompany',points:5,aliases:['gradingCompany','certificationCompany','grader'],preserve:'Accepted PSA/WATA equivalence'}),
 grade('grade/console/VGA-title-over-WATA','console',{title:'NES VGA 9',gradingCompany:'WATA'},5,'different',{target:{gradingCompany:'VGA'},component:'gradingCompany',row:'certificationCompany',points:5,aliases:['gradingCompany','certificationCompany','grader'],preserve:'Accepted Console VGA title precedence, original WATA retained'}),
 cib('cib/game/alias-opposition','game',{title:'',completeInBox:'Yes',complete:'No',region:'NTSC-U'},0,'different',{target:{completeInBox:'Yes',region:'NTSC-U'},conflict:true}),
 cib('cib/game/direct-details-opposition','game',{title:'',completeInBox:'Yes',details:{completeInBox:'No'}},0,'different',{conflict:true}),
 cib('cib/game/aspect-array-opposition','game',{title:'',completeInBox:'Yes',localizedAspects:[{name:'Complete In Box',value:['Yes','No']}]},0,'different',{conflict:true}),
 cib('cib/accessory/packaging-opposition','accessory',{title:'',completeInBox:'Yes',originalPackaging:'No'},0,'different',{conflict:true}),
 cib('cib/accessory/direct-details-opposition','accessory',{title:'',completeInBox:'Yes',details:{completeInBox:'No'}},0,'different',{conflict:true}),
 cib('cib/game/equivalent-boolean-duplicates','game',{title:'',completeInBox:'Yes',complete:true,isComplete:1,details:{completeInBox:'Yes'}},5,'match',{preserve:'Equivalent explicit completeness aliases score once'}),
 cib('cib/game/unsealed-is-complementary','game',{title:'',completeInBox:'Yes',sealed:'No'},5,'match',{preserve:'Unsealed can still be complete in box; sealed No is not CIB No'}),
 cib('cib/game/sealed-affirmative-fallback','game',{title:'',sealed:'Yes'},5,'match',{preserve:'Existing sealed Yes alternate evidence does not create a new award'}),
 cib('cib/accessory/packaging-equivalence','accessory',{title:'',completeInBox:'Yes',originalPackaging:'original box'},10,'match',{preserve:'Existing accessory packaging affirmative semantics'}),
 cib('cib/game/missing-no','game',{title:''},0,'unknown',{target:{completeInBox:'No'},preserve:'Missing does not mean No'}),
 cib('cib/game/explicit-false-zero','game',{title:'',completeInBox:false,complete:0},5,'match',{target:{completeInBox:'No'},preserve:'Explicit No/false/0 are actual facts'}),
];
for(const [component,value,opposite,points,aliases] of [
 ['region','NTSC-U','PAL',10,['region']],['grade','9','8',10,['grade','numericGrade','gameGrade']],['completeInBox','Yes','No',5,['completeInBox','complete']],
] as const) {
 cases.push({id:`${component}/equivalent-only-array`,family:component,type:'game',target:{[component]:value},candidate:{title:'',localizedAspects:[{name:component,values:[value,value]}]},component,row:component,points,aliases:[...aliases],expectedAward:points,expectedResult:'match'},
 {id:`${component}/target-wrapper-opposition`,family:component,type:'game',target:{[component]:value,structuredMetadata:{[component]:opposite}},candidate:{title:'',details:{[component]:value}},component,row:component,points,aliases:[...aliases],expectedAward:0,expectedResult:'different',conflict:true},
 {id:`${component}/json-opposition`,family:component,type:'game',target:{[component]:value},candidate:{title:'',details:{[component]:value},itemDetails:JSON.stringify({[component]:opposite})},component,row:component,points,aliases:[...aliases],expectedAward:0,expectedResult:'different',conflict:true},
 {id:`${component}/missing-target`,family:component,type:'game',target:{[component]:'Unknown'},candidate:{title:'',details:{[component]:value}},component,row:component,points,aliases:[...aliases],expectedAward:0,expectedResult:'unknown'});
}
cases.push(grade('grade/game/finalGrade-original-opposition','game',{title:'',grade:'9',details:{finalGrade:'8'}},0,'different',{conflict:true}),grade('grade/game/uncertain-selected-title-not-rescue','game',{title:'PSA 9',grade:'9?'},0,'unknown'),region('region/title-only','game',{title:'Metroid NTSC-U'},10,'match'),cib('cib/accessory/equivalent-only-array','accessory',{title:'',localizedAspects:[{name:'Original Packaging',values:['Original Box','Yes']}]},10,'match'));
const records:any[]=[];
function decode(s:string){return s.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>');}
function pipeline(c:Case){
 const before=JSON.stringify(c.candidate);
 const metadata=api.buildVisualTargetMetadata({category:'video_games',itemType:c.type,title:'Neutral collectible',fullItemDetails:c.target});
 const scorer={game:api.videoGameGameVisualScore,console:api.videoGameConsoleVisualScore,accessory:api.videoGameAccessoryVisualScore}[c.type];
 const scoring=scorer(c.candidate,metadata);
 const supplied=api.annotatePreVisualComparableScores([c.candidate],metadata)[0];
 const built=api.buildMetadataFieldComparisons(metadata,supplied);
 const output=api.withMetadataFieldComparisons(metadata,supplied);
 const second=api.withMetadataFieldComparisons(metadata,output);
 expect(second.metadataFieldComparisons).toEqual(output.metadataFieldComparisons);expect(second.metadataScoreAwards).toEqual(output.metadataScoreAwards);expect(second.metadataMatchScore).toBe(output.metadataMatchScore);
 const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:output}));
 const cells=[...(html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]??'').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(r=>[...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(c=>c[1]));
 const rows=output.metadataFieldComparisons;
 const owner=rows.find((r:any)=>r.fieldKey===c.row);
 const ownerIndex=rows.indexOf(owner);
 const actualAward=scoring.awards.filter((a:any)=>a.field===c.component).reduce((s:number,a:any)=>s+a.awardedPoints,0);
 const record={rows,...c,sourceRoot:root,metadata,scoring,flatProjection:extractCandidateStructuredMetadata(c.candidate),originalObservations:metadataOwnerObservations(c.candidate,c.aliases),built,output,owner,ownerCells:cells[ownerIndex]?.map(decode),cells:cells.map(c=>c.map(decode)),highlights:cells.map(c=>({structured:/bg-cyan/.test(c[2]),title:/bg-violet/.test(c[4])})),html,actualAward,rawUnchanged:before===JSON.stringify(c.candidate)};
 records.push(record);
 return record;
}
describe('Video Games bounded Stage2 exact-component conflicts and preservation',()=>{
 for(const c of cases) it(c.id,()=>{
  const p=pipeline(c);
  expect(p.rawUnchanged).toBe(true);
  expect(p.owner).toBeDefined();
  expect(p.owner.rankingContribution.potentialPoints).toBe(c.points);
  expect(p.cells.reduce((s:number,c:string[])=>s+Number(c[6]),0)).toBe(p.scoring.score);
  expect(p.output.metadataFieldComparisons.reduce((s:number,r:any)=>s+(r.rankingContribution?.potentialPoints??0),0)).toBe(100);
  expect(p.rows??p.output.metadataFieldComparisons).toBeDefined();
  if(c.id==='region/game/direct-details-opposition') expect(p.scoring.awards.find((a:any)=>a.field==='edition')?.awardedPoints).toBe(5);
  if(c.id==='cib/game/alias-opposition') expect(p.scoring.awards.find((a:any)=>a.field==='region')?.awardedPoints).toBe(10);
  if(c.family==='structured_grade' && c.conflict && c.type==='game') expect(p.scoring.awards.find((a:any)=>a.field==='isGraded')?.awardedPoints).toBe(10);
  expect(p.actualAward,JSON.stringify({scoring:p.scoring,owner:p.owner,originalObservations:p.originalObservations})).toBe(c.expectedAward);
  expect(p.owner.status).toBe(c.expectedResult);
  expect(p.ownerCells[7]).toMatch(new RegExp(`^${c.expectedResult}(?:Original observations:|$)`));
  if(c.id.includes('equivalent-only-array')) {expect(p.owner.scoreExplanation).toContain('values[0]=');expect(p.owner.scoreExplanation).toContain('values[1]=');}
  if(c.expectedAward===0) {expect(p.owner.rankingContribution.awards).toEqual([]);expect(p.owner.rankingContribution.sources).toEqual([]);}
  expect(Number(p.ownerCells[6])).toBe(c.expectedAward);
  if(c.conflict) {
   expect(p.owner.rankingContribution.structured).toBe(false);
   expect(p.owner.rankingContribution.titleDerived).toBe(false);
   expect(p.highlights[p.output.metadataFieldComparisons.indexOf(p.owner)]).toEqual({structured:false,title:false});
   const visible=p.owner.candidateValue+' '+(p.owner.scoreExplanation??'');
   for(const observation of p.originalObservations) if(!observation.value.includes(',')) expect(visible).toContain(observation.value);
  }
  if(c.expectedAward>0) expect(Object.values(p.highlights[p.output.metadataFieldComparisons.indexOf(p.owner)])).toContain(true);
  if(c.id==='region/game/title-opposition') { expect(p.owner.candidateValue).toContain('NTSC-U');expect(p.owner.titleDerivedValue).toContain('PAL');expect(p.owner.titleDerivedStatus).toBe('different'); }
  if(c.id==='grade/game/structured-title-precedence') {expect(p.owner.candidateValue).toBe('7.50');expect(p.owner.titleDerivedValue).toContain('8.5');expect(p.scoring.awards.find((a:any)=>a.field==='grade')?.source).toBe('structured');}
  if(c.id==='grade/console/VGA-title-over-WATA') {expect(p.owner.candidateValue).toBe('WATA');expect(p.scoring.awards.find((a:any)=>a.field==='gradingCompany')?.source).toBe('title');}
 });
});
