import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm',()=>({invokeLLM:()=>{throw Error('Disney Pins Stage2 expected suite forbids real models');}}));
import { buildVisualTargetMetadata, disneyPinsIndividualVisualScore, disneyPinsSetVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
import { meaningfulMetadataText } from '../shared/testAiMetadataValues';
const cases:any[]=[
 {id:'text-series-wrapper-conflict',type:'single_pin',field:'series',details:{series:'Sorcerer'},candidate:{normalizedStructuredMetadata:{series:'Sorcerer'},itemDetails:{series:'Villains'}},desiredAward:0,desiredStatus:'different'},
 {id:'text-series-aspect-conflict',type:'single_pin',field:'series',details:{series:'Sorcerer'},candidate:{localizedAspects:[{name:'Series',value:'Sorcerer'},{name:'series',value:'Villains'}]},desiredAward:0,desiredStatus:'different'},
 {id:'text-event-alias-conflict',type:'single_pin',field:'pinTradingEvent',details:{pinTradingEvent:'D23'},candidate:{itemDetails:{pinTradingEvent:'D23',event:'EPCOT'}},desiredAward:0,desiredStatus:'different'},
 {id:'text-event-duplicate-label-conflict',type:'single_pin',field:'pinTradingEvent',details:{pinTradingEvent:'D23'},candidate:{itemDetails:{pinTradingEvent:'D23','Pin Trading Event':'EPCOT'}},desiredAward:0,desiredStatus:'different'},
 {id:'text-pinName-title-structured-conflict',type:'single_pin',field:'pinName',details:{pinName:'Mickey Sorcerer'},candidate:{title:'Disney Mickey Sorcerer Pin',itemDetails:{pinName:'Donald Sailor'}},desiredAward:0,desiredStatus:'different'},
 {id:'text-series-equivalent-wrapper-control',type:'single_pin',field:'series',details:{series:'Sorcerer'},candidate:{normalizedStructuredMetadata:{series:'Sorcerer'},itemDetails:{series:'SORCERER'}},desiredAward:15,desiredStatus:'match'},
 {id:'text-series-complementary-control',type:'single_pin',field:'series',details:{series:'Sorcerer'},candidate:{normalizedStructuredMetadata:{series:'Sorcerer'},itemDetails:{series:'Sorcerer Collection'}},desiredAward:15,desiredStatus:'match'},
 {id:'text-event-equivalent-alias-control',type:'single_pin',field:'pinTradingEvent',details:{pinTradingEvent:'D23'},candidate:{itemDetails:{pinTradingEvent:'D23',event:'d23'}},desiredAward:10,desiredStatus:'match'},
 {id:'text-pinName-title-only-control',type:'single_pin',field:'pinName',details:{pinName:'Mickey Sorcerer'},candidate:{title:'Disney Mickey Sorcerer Pin'},desiredAward:25,desiredStatus:'match'},
 {id:'text-series-missing-control',type:'single_pin',field:'series',details:{series:'Sorcerer'},candidate:{normalizedStructuredMetadata:{series:'Unknown'},itemDetails:{series:null}},desiredAward:0,desiredStatus:'unknown'},
 {id:'text-conflict-independent-character-control',type:'single_pin',field:'series',details:{series:'Sorcerer',character:'Mickey Mouse'},candidate:{normalizedStructuredMetadata:{series:'Sorcerer'},itemDetails:{series:'Villains',character:'Mickey Mouse'}},desiredAward:0,desiredStatus:'different',independent:{field:'character',award:15}},
 {id:'count-wrapper-conflict',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5'},candidate:{normalizedStructuredMetadata:{numberOfPins:'5'},itemDetails:{numberOfPins:'6'}},desiredAward:0,desiredStatus:'different'},
 {id:'count-alias-conflict',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5'},candidate:{itemDetails:{numberOfPins:'5',pinCount:'6'}},desiredAward:0,desiredStatus:'different'},
 {id:'count-aspect-array-conflict',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5'},candidate:{itemSpecifics:[{Name:'Number Of Pins',Value:['5','6']}]},desiredAward:0,desiredStatus:'different'},
 {id:'count-equivalent-alias-and-quantity-control',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5',quantity:'5'},candidate:{itemDetails:{numberOfPins:5,pinCount:'05',quantity:'5'}},desiredAward:15,desiredStatus:'match',informational:{field:'quantity',award:0,potential:0}},
 {id:'count-title-only-control',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5'},candidate:{title:'Disney Set of 5 Pins'},desiredAward:15,desiredStatus:'match'},
 {id:'count-unrelated-number-control',type:'pin_set',field:'numberOfPins',details:{numberOfPins:'5'},candidate:{price:5,certificationNumber:'5',itemDetails:{unrelatedCount:5}},desiredAward:0,desiredStatus:'unknown'},
 {id:'boolean-edition-wrapper-conflict',type:'single_pin',field:'limitedEdition',details:{limitedEdition:'Yes'},candidate:{normalizedStructuredMetadata:{limitedEdition:'Yes'},itemDetails:{limitedEdition:'No'}},desiredAward:0,desiredStatus:'different'},
 {id:'boolean-complete-aspect-conflict',type:'pin_set',field:'completeSet',details:{completeSet:'Yes'},candidate:{itemSpecifics:[{Name:'Complete Set',Value:'Yes'},{Name:'completeSet',Value:false}]},desiredAward:0,desiredStatus:'different'},
 {id:'boolean-No-false-equivalent-control',type:'pin_set',field:'completeSet',details:{completeSet:'No'},candidate:{normalizedStructuredMetadata:{completeSet:'No'},itemDetails:{completeSet:false}},desiredAward:20,desiredStatus:'match'},
 {id:'boolean-No-zero-equivalent-control',type:'single_pin',field:'limitedEdition',details:{limitedEdition:'No'},candidate:{normalizedStructuredMetadata:{limitedEdition:'No'},itemDetails:{limitedEdition:0}},desiredAward:10,desiredStatus:'match'},
 {id:'boolean-missing-is-not-No-control',type:'single_pin',field:'limitedEdition',details:{limitedEdition:'No'},candidate:{itemDetails:{limitedEdition:'Unknown'}},desiredAward:0,desiredStatus:'unknown'},
 {id:'boolean-No-false-only-control',type:'pin_set',field:'completeSet',details:{completeSet:'No'},candidate:{itemDetails:{completeSet:false}},desiredAward:20,desiredStatus:'match'},
 {id:'boolean-No-zero-only-control',type:'single_pin',field:'limitedEdition',details:{limitedEdition:'No'},candidate:{itemDetails:{limitedEdition:0}},desiredAward:10,desiredStatus:'match'},
 {id:'boolean-independent-missingPins-None-control',type:'pin_set',field:'completeSet',details:{completeSet:'Yes',missingPins:'None'},candidate:{normalizedStructuredMetadata:{completeSet:'Yes'},itemDetails:{completeSet:'No',missingPins:'None'}},desiredAward:0,desiredStatus:'different',independent:{field:'missingPins',award:5}},
];

for(const [field,value,other,points,type] of [['series','Sorcerer','Villains',15,'pin_set'],['pinTradingEvent','D23','EPCOT',10,'single_pin'],['pinName','Mickey Sorcerer','Donald Sailor',25,'single_pin'],['numberOfPins','5','6',15,'pin_set'],['limitedEdition','No','Yes',10,'single_pin'],['completeSet','No','Yes',20,'pin_set']] as const){
 cases.push({id:`${field}/target-wrapper-conflict`,type,field,details:{[field]:value,structuredMetadata:{[field]:other}},candidate:{itemDetails:{[field]:value}},desiredAward:0,desiredStatus:'different'},
 {id:`${field}/equivalent-only-array`,type,field,details:{[field]:value},candidate:{localizedAspects:[{name:field,values:[value,value]}]},desiredAward:points,desiredStatus:'match'},
 {id:`${field}/json-conflict`,type,field,details:{[field]:value},candidate:{structuredMetadata:{[field]:value},itemDetails:JSON.stringify({[field]:other})},desiredAward:0,desiredStatus:'different'});
}
describe('Disney Pins Stage2 expected-correct recommended families and durable controls',()=>{
 for(const c of cases) it(c.id,()=>{
  const before=JSON.stringify(c.candidate);
  const metadata=buildVisualTargetMetadata({title:'Atlas Portrait',category:'disney_pins',itemType:c.type,fullItemDetails:c.details});
  const score=(c.type==='pin_set'?disneyPinsSetVisualScore:disneyPinsIndividualVisualScore)(c.candidate,metadata);
  const annotated=annotatePreVisualComparableScores([c.candidate],metadata)[0];
  const built=buildMetadataFieldComparisons(metadata,annotated);
  const output=withMetadataFieldComparisons(metadata,annotated);
  const second=withMetadataFieldComparisons(metadata,output);expect(second.metadataFieldComparisons).toEqual(output.metadataFieldComparisons);expect(second.metadataScoreAwards).toEqual(output.metadataScoreAwards);
  const rows=output.metadataFieldComparisons;
  const html=renderToStaticMarkup(createElement(MetadataComparisonTable,{listing:output}));
  const cells=[...(html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]||'').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m=>[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(t=>t[1]));
  const row=rows.find((r:any)=>r.fieldKey===c.field)!;
  expect.soft(score.awards.filter(a=>a.field===c.field).reduce((s,a)=>s+a.awardedPoints,0)).toBe(c.desiredAward);
  expect.soft(built.find(r=>r.fieldKey===c.field)?.status).toBe(c.desiredStatus);
  expect.soft(row.status).toBe(c.desiredStatus);
  expect.soft(row.rankingContribution?.awardedPoints).toBe(c.desiredAward);
  expect.soft(cells[rows.findIndex((r:any)=>r.fieldKey===c.field)][7].split('<')[0]).toBe(c.desiredStatus);
  expect.soft(cells[rows.findIndex((r:any)=>r.fieldKey===c.field)][6]).toBe(String(c.desiredAward));
  expect.soft(rows.reduce((s:number,r:any)=>s+Number(r.rankingContribution?.potentialPoints||0),0)).toBe(100);
  expect.soft([...html.matchAll(/data-ranking-score="true">(\d+)<\/td>/g)].reduce((s,m)=>s+Number(m[1]),0)).toBe(score.score);
  expect.soft(JSON.stringify(c.candidate)).toBe(before);
  const aliases=c.field==='numberOfPins'?['numberOfPins','pinCount','quantity']:c.field==='pinTradingEvent'?['pinTradingEvent','event']:[c.field];
  // Preservation only: this helper never decides scorer truth or an award.
  const originals=metadataOwnerObservations(c.candidate,aliases).filter(o=>meaningfulMetadataText(o.value));
  const visible=`${row.candidateValue} ${row.titleDerivedValue} ${row.scoreExplanation||''}`;
  for(const original of originals) expect.soft(visible).toContain(original.value);
  if(c.desiredAward>0) {
   expect.soft(row.rankingContribution?.[c.candidate.title?'titleDerived':'structured']).toBe(true);
   expect.soft(score.awards.find(a=>a.field===c.field)?.source).toBe(c.candidate.title?'title':'structured');
  } else {
   expect.soft(row.rankingContribution?.structured).toBe(false);
   expect.soft(row.rankingContribution?.titleDerived).toBe(false);
  }
  if(c.independent) expect.soft(rows.find((r:any)=>r.fieldKey===c.independent.field)?.rankingContribution?.awardedPoints).toBe(c.independent.award);
  if(c.informational) expect.soft(rows.find((r:any)=>r.fieldKey===c.informational.field)?.rankingContribution).toMatchObject({awardedPoints:c.informational.award,potentialPoints:c.informational.potential});
 });
});
