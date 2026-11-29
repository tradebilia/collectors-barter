import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
vi.mock('./_core/llm',()=>({invokeLLM:()=>{throw Error('CORRECTIVE_STAGE1_FORBIDS_MODEL');}}));
import {buildVisualTargetMetadata,buildMetadataFieldComparisons,withMetadataFieldComparisons,comicsSingleVisualScore,sportsCardSingleVisualScore,sportsCardSetVisualScore,sportsCardUnopenedVisualScore,stampsSingleVisualScore,stampsSetVisualScore,videoGameGameVisualScore,autographMarketRelevanceScore} from './testAiVisualSourceFilter';
import {MetadataComparisonTable} from '../client/src/components/TestAiMetadataComparisonTable';
import type {VisualSourceCandidate} from './testAiVisualSourceFilter';
import type {MetadataScoreResult} from '../shared/testAiRankingAwards';
type Scorer=(candidate:VisualSourceCandidate,metadata:string)=>MetadataScoreResult;
const metadata=(category:string,itemType:string,details:Record<string,unknown>,top:Record<string,unknown>={})=>buildVisualTargetMetadata({category,itemType,title:'Unrelated collectible',fullItemDetails:details,...top});
function pipeline(category:string,type:string,details:Record<string,unknown>,candidate:VisualSourceCandidate,scorer:Scorer,top:Record<string,unknown>={}) {
 const target=metadata(category,type,details,top),before=JSON.stringify(candidate),score=scorer(candidate,target);
 const built=buildMetadataFieldComparisons(target,{...candidate,metadataMatchScore:score.score,metadataScoreAwards:score.awards});
 const out=withMetadataFieldComparisons(target,candidate),html=renderToStaticMarkup(<MetadataComparisonTable listing={out}/>);
 for(const rows of [built,out.metadataFieldComparisons]) {
  expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.awardedPoints??0),0)).toBe(score.score);
  expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.potentialPoints??0),0)).toBe(100);
 }
 expect(out.metadataScoreAwards).toEqual(score.awards);expect(out.metadataMatchScore).toBe(score.score);
 expect(score.awards.reduce((sum,award)=>sum+award.awardedPoints,0)).toBe(score.score);
 expect(html).toContain(`data-ranking-score-total="true">${score.score}<`);
 expect(JSON.stringify(candidate)).toBe(before);expect(withMetadataFieldComparisons(target,out)).toEqual(out);
 return {score,built,out,html,rows:[built,out.metadataFieldComparisons]};
}
const wrappers=[(values:Record<string,unknown>)=>values,(values:Record<string,unknown>)=>({itemDetails:values}),(values:Record<string,unknown>)=>({fullItemDetails:values})];
describe('Stage 1 independent corrective blockers: original contradictions and physical owners',()=>{
 for(const [index,wrap] of wrappers.entries()) {
  for(const fixture of [
   {id:'new-sports-number-conflict',category:'sports_cards',type:'single_card',field:'cardNumber',value:'123',title:'Sports Card #456',scorer:sportsCardSingleVisualScore,contrary:'456'},
   {id:'new-comic-title-conflict',category:'comics',type:'single_comic',field:'comicTitle',value:'Spawn',title:'Batman #1',scorer:comicsSingleVisualScore,contrary:'Batman #1'},
   {id:'new-sports-missing-conflict',category:'sports_cards',type:'set',field:'missingCards',value:'No',title:'Incomplete set missing cards',scorer:sportsCardSetVisualScore,contrary:'Yes'},
   {id:'new-sports-missing-reverse',category:'sports_cards',type:'set',field:'missingCards',value:'Yes',title:'Complete set',scorer:sportsCardSetVisualScore,contrary:'No'},
  ]) it(`${fixture.id} wrapper${index} refuses new award and preserves both originals`,()=>{
   const x=pipeline(fixture.category,fixture.type,{[fixture.field]:fixture.value},{title:fixture.title,...wrap({[fixture.field]:fixture.value})},fixture.scorer);
   expect(x.score.awards.filter(a=>a.field===fixture.field)).toEqual([]);
   for(const rows of x.rows) {const r=rows.find(r=>r.fieldKey===fixture.field)!;expect(r.candidateValue).toBe(fixture.value);expect(r.status).toBe('different');expect(r.titleDerivedValue).toContain(fixture.contrary);expect(r.rankingContribution?.awardedPoints).toBe(0);}
   expect(x.html).toContain(fixture.value);expect(x.html).toContain(fixture.contrary);expect(x.html).toMatch(/text-red-300[^>]*>different/);
  });
  for(const fixture of [
   {category:'sports_cards',type:'single_card',field:'cardNumber',value:'123',points:15,scorer:sportsCardSingleVisualScore},
   {category:'comics',type:'single_comic',field:'comicTitle',value:'Spawn',points:20,scorer:comicsSingleVisualScore},
   {category:'sports_cards',type:'set',field:'missingCards',value:'No',points:15,scorer:sportsCardSetVisualScore},
  ]) it(`${fixture.field} wrapper${index} structured-only gap remains approved`,()=>{
   const x=pipeline(fixture.category,fixture.type,{[fixture.field]:fixture.value},{title:'Unrelated candidate',...wrap({[fixture.field]:fixture.value})},fixture.scorer);
   expect(x.score.awards.find(a=>a.field===fixture.field)).toMatchObject({awardedPoints:fixture.points,source:'structured'});
   for(const rows of x.rows)expect(rows.find(r=>r.fieldKey===fixture.field)).toMatchObject({candidateValue:fixture.value,status:'match',rankingContribution:{awardedPoints:fixture.points,structured:true,titleDerived:false}});
  });
 }
 it('selected-grade750 retains approved scorer70 Grade10 but original DIFFERENT and unselected sibling',()=>{
  const x=pipeline('video_games','game',{gameTitle:'The Legend of Zelda',platform:'NES',isGraded:'Yes'},{title:'The Legend of Zelda NES PSA 8.5',grade:'7.50',numericGrade:'8.5',grader:'PSA'},videoGameGameVisualScore,{title:'The Legend of Zelda NES',grade:'7.5',certificationCompany:'PSA'});
  expect(x.score.score).toBe(70);expect(x.score.awards.find(a=>a.field==='grade')).toMatchObject({awardedPoints:10,source:'structured',evidence:[{field:'grade',value:'7.50',source:'structured'}]});
  for(const rows of x.rows) {expect(rows.find(r=>r.fieldKey==='grade')).toMatchObject({candidateValue:'7.50',status:'different',titleDerivedValue:'8.5',titleDerivedStatus:'different',rankingContribution:{awardedPoints:10,structured:true,titleDerived:false}});expect(rows.find(r=>r.fieldKey==='numericGrade')).toMatchObject({candidateValue:'8.5',rankingContribution:{awardedPoints:0,potentialPoints:0,structured:false,titleDerived:false}});}
  expect(x.html).toContain('7.50');expect(x.html).toContain('8.5');expect(x.html).toMatch(/text-red-300[^>]*>different/);
 });
 for(const state of [false,'No'])for(const [index,wrap] of wrappers.entries())it(`conflicted-isgraded ${String(state)} wrapper${index} retains unknown and original conflict`,()=>{
  const x=pipeline('video_games','game',{gameTitle:'The Legend of Zelda',platform:'NES',isGraded:'No'},{title:'The Legend of Zelda NES PSA 7.5',...wrap({isGraded:state})},videoGameGameVisualScore,{title:'The Legend of Zelda NES'});
  expect(x.score.score).toBe(45);expect(x.score.awards.filter(a=>['isGraded','grade','gradingCompany'].includes(a.field))).toEqual([]);
  for(const rows of x.rows) {const r=rows.find(r=>r.fieldKey==='isGraded')!;expect(r.candidateValue).toContain('Conflicted');expect(r.candidateValue).toContain(String(state));expect(r.candidateValue).toContain('PSA 7.5');expect(r.status).toBe('unknown');expect(r.titleDerivedStatus).toBe('unknown');expect(r.rankingContribution?.awardedPoints).toBe(0);}
  expect(x.html).toContain('Conflicted');expect(x.html).toContain('PSA 7.5');
 });
 for(const fixture of [
  {id:'sports-year',category:'sports_cards',type:'single_card',field:'year',value:'2020',title:'2020 collectible',points:15,scorer:sportsCardSingleVisualScore},
  {id:'comic-publisher',category:'comics',type:'single_comic',field:'publisher',value:'Marvel',title:'Marvel collectible',points:10,scorer:comicsSingleVisualScore},
  {id:'stamp-watermark',category:'stamps',type:'single_stamp',field:'watermark',value:'Multiple Crown CA',title:'Multiple Crown CA',points:3,scorer:stampsSingleVisualScore},
 ])for(const source of ['title','structured'] as const)it(`${fixture.id} exact existing-predicate ${source} witness`,()=>{
  const candidate=source==='title'?{title:fixture.title}:{title:'Unrelated',itemDetails:{[fixture.field]:fixture.value}};
  const x=pipeline(fixture.category,fixture.type,{[fixture.field]:fixture.value},candidate,fixture.scorer);
  expect(x.score.awards.find(a=>a.field===fixture.field)).toMatchObject({source,awardedPoints:fixture.points,evidence:[{field:fixture.field,value:source==='title'?fixture.title:fixture.value,source}]});
  for(const rows of x.rows)expect(rows.find(r=>r.fieldKey===fixture.field)).toMatchObject({status:'match',rankingContribution:{awardedPoints:fixture.points,structured:source==='structured',titleDerived:source==='title'}});
  expect(x.html).toContain(source==='title'?fixture.title:fixture.value);
  if(fixture.field==='watermark' && source==='title')for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='watermark')).toMatchObject({titleDerivedValue:'Unknown',titleDerivedStatus:'unknown',rankingContribution:{titleDerived:true,scoringEvidence:[{evidence:[{value:'Multiple Crown CA',source:'title'}]}]}});
  });
  it('watermark combined legacy rule has no manufactured independent witness',()=>{
  const x=pipeline('stamps','single_stamp',{watermark:'Multiple Crown CA'},{title:'Multiple Crown',itemDetails:{watermark:'CA'}},stampsSingleVisualScore);
  expect(x.score.awards.find(a=>a.field==='watermark')).toMatchObject({source:'combined',awardedPoints:3});
  expect(x.score.awards.find(a=>a.field==='watermark')?.evidence).toBeUndefined();
  expect(x.out.metadataFieldComparisons.find(r=>r.fieldKey==='watermark')?.rankingContribution).toMatchObject({awardedPoints:3,structured:false,titleDerived:false});
 });
 for(const fixture of [
  {id:'stamp-physical-set',type:'stamp_set',component:'setName',physical:'setNameDescription',alias:'setName',value:'Wild Flowers',points:25,scorer:stampsSetVisualScore},
  {id:'stamp-physical-gum',type:'single_stamp',component:'gumType',physical:'gum',alias:'gumType',value:'Original Gum',points:2,scorer:stampsSingleVisualScore},
 ])for(const sourceKey of [fixture.physical,fixture.alias])for(const [index,wrap] of wrappers.entries())it(`${fixture.id} ${sourceKey} wrapper${index} one physical owner and neutral legacy alias`,()=>{
  const x=pipeline('stamps',fixture.type,{[fixture.physical]:fixture.value},{title:'Unrelated',...wrap({[sourceKey]:fixture.value})},fixture.scorer);
  expect(x.score.awards.find(a=>a.field===fixture.component)).toMatchObject({source:'structured',awardedPoints:fixture.points,evidence:[{field:sourceKey,value:fixture.value}]});
  for(const rows of x.rows) {expect(rows.find(r=>r.fieldKey===fixture.physical)).toMatchObject({targetValue:fixture.value,candidateValue:fixture.value,status:'match',rankingContribution:{potentialPoints:fixture.points,awardedPoints:fixture.points,structured:true}});expect(rows.find(r=>r.fieldKey===fixture.alias)?.rankingContribution).toMatchObject({potentialPoints:0,awardedPoints:0,structured:false,titleDerived:false});expect(rows.flatMap(r=>r.rankingContribution?.awards??[]).filter(a=>a.field===fixture.component)).toHaveLength(1);}
  const bodies=[...x.html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map(m=>m[1]).join('');expect([...bodies.matchAll(new RegExp(`data-ranking-score="true">${fixture.points}<`,'g'))]).toHaveLength(1);
  });
  it('Stamps alternate gum original remains visible and neutral, not merged into physical original',()=>{
  const x=pipeline('stamps','single_stamp',{gum:'Original Gum'},{title:'Unrelated',gum:'Original Gum',gumType:'No Gum'},stampsSingleVisualScore);
  for(const rows of x.rows){expect(rows.find(r=>r.fieldKey==='gum')).toMatchObject({candidateValue:'Original Gum',rankingContribution:{awardedPoints:2}});expect(rows.find(r=>r.fieldKey==='gumType')).toMatchObject({targetValue:'Unknown',candidateValue:'No Gum',status:'unknown',rankingContribution:{awardedPoints:0,potentialPoints:0}});}
  expect(x.html).toContain('No Gum');
  });
 for(const fixture of [
  {category:'sports_cards',type:'single_card',field:'cardNumber',value:'123',title:'Sports Card #123',points:15,scorer:sportsCardSingleVisualScore},
  {category:'comics',type:'single_comic',field:'comicTitle',value:'Spawn',title:'Spawn #1',points:20,scorer:comicsSingleVisualScore},
  {category:'sports_cards',type:'set',field:'missingCards',value:'No',title:'Complete set',points:15,scorer:sportsCardSetVisualScore},
 ])it(`${fixture.field} existing matching title-only score is unchanged`,()=>{
  const x=pipeline(fixture.category,fixture.type,{[fixture.field]:fixture.value},{title:fixture.title},fixture.scorer);
  expect(x.score.awards.find(a=>a.field===fixture.field)?.awardedPoints).toBe(fixture.points);
  for(const rows of x.rows)expect(rows.find(r=>r.fieldKey===fixture.field)).toMatchObject({candidateValue:'Unknown',status:'match',rankingContribution:{awardedPoints:fixture.points}});
 });
 for(const fixture of [
  {type:'stamp_set',component:'setName',physical:'setNameDescription',alias:'setName',value:'Wild Flowers',points:25,scorer:stampsSetVisualScore},
  {type:'single_stamp',component:'gumType',physical:'gum',alias:'gumType',value:'Original Gum',points:2,scorer:stampsSingleVisualScore},
 ])it(`Stamps legacy target ${fixture.alias} resolves physical ${fixture.physical} without duplicate credit`,()=>{
  const x=pipeline('stamps',fixture.type,{[fixture.alias]:fixture.value},{title:'Unrelated',itemDetails:{[fixture.alias]:fixture.value}},fixture.scorer);
  for(const rows of x.rows){expect(rows.find(r=>r.fieldKey===fixture.physical)).toMatchObject({targetValue:fixture.value,candidateValue:fixture.value,status:'match',rankingContribution:{awardedPoints:fixture.points,potentialPoints:fixture.points,structured:true}});expect(rows.find(r=>r.fieldKey===fixture.alias)?.rankingContribution).toMatchObject({awardedPoints:0,potentialPoints:0});}
 });
});

describe('Final Stage 1 F1–F4 bounded corrections',()=>{
 const sources=[
  {id:'remaining-sports-grade',category:'sports_cards',type:'single_card',details:{isGraded:'Yes',grade:'9',gradingCompany:'PSA'},values:{grade:'9',gradingCompany:'PSA'},title:'PSA 9',scorer:sportsCardSingleVisualScore,fields:[['grade','grade',10],['gradingCompany','certificationCompany',10]],total:25},
  {id:'remaining-sports-unopened-year',category:'sports_cards',type:'unopened_product',details:{year:'1989'},values:{year:'1989'},title:'1989 Tangible collectible',scorer:sportsCardUnopenedVisualScore,fields:[['year','year',10]],total:10},
  {id:'remaining-stamp-single-format',category:'stamps',type:'single_stamp',details:{format:'single_stamp'},values:{format:'single_stamp'},title:'single stamp',scorer:stampsSingleVisualScore,fields:[['format','format',5]],total:5},
  {id:'remaining-stamp-set-format',category:'stamps',type:'stamp_set',details:{format:'set'},values:{format:'set'},title:'stamp set',scorer:stampsSetVisualScore,fields:[['format','format',3]],total:18},
  {id:'remaining-stamp-overprint',category:'stamps',type:'single_stamp',details:{overprintSurcharge:'SPECIMEN'},values:{overprintSurcharge:'SPECIMEN'},title:'SPECIMEN',scorer:stampsSingleVisualScore,fields:[['overprintSurcharge','overprintSurcharge',2]],total:2},
 ] as const;
 for(const f of sources) {
  it(`F1 ${f.id} exact title original witness and unchanged native total`,()=>{
   const x=pipeline(f.category,f.type,f.details,{title:f.title},f.scorer);expect(x.score.score).toBe(f.total);
   for(const [field,key,points] of f.fields) {
    expect(x.score.awards.filter(a=>a.field===field)).toHaveLength(1);
    expect(x.score.awards.find(a=>a.field===field)).toMatchObject({source:'title',awardedPoints:points,evidence:[{field,value:f.title,source:'title'}]});
    for(const rows of x.rows)expect(rows.find(r=>r.fieldKey===key)).toMatchObject({candidateValue:'Unknown',status:'match',rankingContribution:{potentialPoints:points,awardedPoints:points,titleDerived:true,structured:false}});
   }
   expect(x.html).toContain(f.title);
   if(f.id==='remaining-stamp-overprint')for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='overprintSurcharge')).toMatchObject({titleDerivedValue:'Unknown',titleDerivedStatus:'unknown'});
   if(f.id==='remaining-stamp-single-format')for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='format')).toMatchObject({titleDerivedValue:'Unknown',titleDerivedStatus:'unknown',rankingContribution:{titleDerived:true}});
  });
  for(const [index,wrap] of wrappers.entries())it(`F1 ${f.id} structured wrapper${index} preserves selected raw original once`,()=>{
   const x=pipeline(f.category,f.type,f.details,{title:'Unrelated candidate',...wrap(f.values)},f.scorer);
   for(const [field,key,points] of f.fields) {
    const value=f.values[field as keyof typeof f.values];
    expect(x.score.awards.filter(a=>a.field===field)).toHaveLength(1);
    expect(x.score.awards.find(a=>a.field===field)).toMatchObject({source:'structured',awardedPoints:points,evidence:[{field,value,source:'structured'}]});
    for(const rows of x.rows)expect(rows.find(r=>r.fieldKey===key)).toMatchObject({candidateValue:value,status:'match',rankingContribution:{potentialPoints:points,awardedPoints:points,titleDerived:false,structured:true}});
   }
  });
 }
 it('F1 split overprint predicate and single-card rule stay un-witnessed, not synthetic literals',()=>{
  const x=pipeline('stamps','single_stamp',{overprintSurcharge:'SPECIMEN SURCHARGE'},{title:'SPECIMEN',itemDetails:{overprintSurcharge:'SURCHARGE'}},stampsSingleVisualScore);
  expect(x.score.awards.find(a=>a.field==='overprintSurcharge')).toEqual({field:'overprintSurcharge',source:'combined',awardedPoints:2});
  expect(x.out.metadataFieldComparisons.find(r=>r.fieldKey==='overprintSurcharge')?.rankingContribution).toMatchObject({structured:false,titleDerived:false,awardedPoints:2});
  const y=pipeline('sports_cards','single_card',{isGraded:'Yes',grade:'9',gradingCompany:'PSA'},{title:'PSA 9'},sportsCardSingleVisualScore);
  expect(y.score.awards.find(a=>a.field==='singleCardForm')).toEqual({field:'singleCardForm',source:'rule',awardedPoints:5});
 });
 for(const [index,wrap] of wrappers.entries()) {
  for(const [state,title,contrary,total] of [['No','Factory sealed set','Yes',0],['Yes','Opened set','No',10]] as const)it(`F2 factory-conflict-${state} wrapper${index} original DIFFERENT and original score${total}`,()=>{
   const x=pipeline('sports_cards','set',{factorySealed:state},{title,...wrap({factorySealed:state})},sportsCardSetVisualScore);
   expect(x.score.score).toBe(total);expect(x.score.awards.filter(a=>a.field==='factorySealed')).toHaveLength(total?1:0);
   if(total)expect(x.score.awards.find(a=>a.field==='factorySealed')).toEqual({field:'factorySealed',source:'combined',awardedPoints:10});
   for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='factorySealed')).toMatchObject({candidateValue:state,status:'different',titleDerivedValue:`${contrary} (inferred from title)`,titleDerivedStatus:'different',rankingContribution:{potentialPoints:10,awardedPoints:total,structured:false,titleDerived:false}});
   expect(x.html).toContain(state);expect(x.html).toContain(contrary);expect(x.html).toMatch(/text-red-300[^>]*>different/);
  });
  for(const state of ['No','Yes'])it(`F2 factory positive ${state} wrapper${index} approved structured-only award`,()=>{
   const x=pipeline('sports_cards','set',{factorySealed:state},{title:'Unrelated candidate',...wrap({factorySealed:state})},sportsCardSetVisualScore);
   expect(x.score.score).toBe(10);expect(x.score.awards).toEqual([{field:'factorySealed',source:'structured',awardedPoints:10,evidence:[{field:'factorySealed',source:'structured',value:state}]}]);
   for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='factorySealed')).toMatchObject({candidateValue:state,status:'match',rankingContribution:{potentialPoints:10,awardedPoints:10,structured:true}});
  });
  for(const type of ['stamp_set','stamp_set_sheet','stamp_set___sheet'])for(const alias of ['setNameDescription','setName','series']) {
   it(`F3 stamp-new-set-conflict ${type} ${alias} wrapper${index} no new25 and truthful physical owner`,()=>{
    const x=pipeline('stamps',type,{setNameDescription:'Bicentennial'},{title:'Olympics',...wrap({[alias]:'Bicentennial'})},stampsSetVisualScore);
    expect(x.score.score).toBe(0);expect(x.score.awards.filter(a=>a.field==='setName')).toEqual([]);
    for(const rows of x.rows) {expect(rows.find(r=>r.fieldKey==='setNameDescription')).toMatchObject({targetValue:'Bicentennial',candidateValue:'Bicentennial',titleDerivedValue:'Olympics',titleDerivedStatus:'different',status:'different',rankingContribution:{potentialPoints:25,awardedPoints:0}});expect(rows.find(r=>r.fieldKey==='setName')?.rankingContribution).toMatchObject({potentialPoints:0,awardedPoints:0});}
    expect(x.html).toContain('Bicentennial');expect(x.html).toContain('Olympics');expect(x.html).toMatch(/text-red-300[^>]*>different/);
   });
   it(`F3 stamp positive ${type} ${alias} wrapper${index} Unrelated candidate retains25 once`,()=>{
    const x=pipeline('stamps',type,{setNameDescription:'Bicentennial'},{title:'Unrelated candidate',...wrap({[alias]:'Bicentennial'})},stampsSetVisualScore);
    expect(x.score.score).toBe(25);expect(x.score.awards).toEqual([{field:'setName',source:'structured',awardedPoints:25,evidence:[{field:alias,source:'structured',value:'Bicentennial'}]}]);
    for(const rows of x.rows){expect(rows.find(r=>r.fieldKey==='setNameDescription')).toMatchObject({candidateValue:'Bicentennial',status:'match',rankingContribution:{potentialPoints:25,awardedPoints:25,structured:true}});expect(rows.find(r=>r.fieldKey==='setName')?.rankingContribution).toMatchObject({potentialPoints:0,awardedPoints:0});}
   });
  }
  it(`F4 autograph-no-coa-root-conflict wrapper${index} original negative predicate refuses new10`,()=>{
   const x=pipeline('autographs','signed_item',{authenticationIncluded:'Yes'},{title:'Collectible without COA',...wrap({isAuthenticated:'Yes'})},autographMarketRelevanceScore);
   expect(x.score.score).toBe(0);expect(x.score.awards.filter(a=>a.field==='authenticated')).toEqual([]);
   for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='authenticationIncluded')).toMatchObject({candidateValue:'Yes',status:'different',titleDerivedValue:'No (inferred from title)',titleDerivedStatus:'different',rankingContribution:{potentialPoints:10,awardedPoints:0}});
   expect(x.html).toContain('Yes');expect(x.html).toContain('No');expect(x.html).toMatch(/text-red-300[^>]*>different/);
  });
  for(const title of ['Unrelated candidate','Collectible with COA'])it(`F4 positive authentication ${title} wrapper${index} preserves native10`,()=>{
   const x=pipeline('autographs','signed_item',{authenticationIncluded:'Yes'},{title,...wrap({isAuthenticated:'Yes'})},autographMarketRelevanceScore);
   expect(x.score.score).toBe(10);expect(x.score.awards).toEqual([{field:'authenticated',source:'structured',awardedPoints:10,evidence:[{field:'isAuthenticated',source:'structured',value:'Yes'}]}]);
   for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='authenticationIncluded')).toMatchObject({candidateValue:'Yes',status:'match',rankingContribution:{potentialPoints:10,awardedPoints:10,structured:true}});
  });
 }
 for(const title of ['Bicentennial','Unrelated candidate'])it(`F3 existing ${title} name title does not lose valid structured25`,()=>{
  const x=pipeline('stamps','stamp_set',{setNameDescription:'Bicentennial'},{title,setNameDescription:'Bicentennial'},stampsSetVisualScore);expect(x.score.score).toBe(25);
 });
 for(const title of ['Collectible with COA','Authenticated collectible'])it(`F4 existing title-positive ${title} keeps original native10`,()=>{
  const x=pipeline('autographs','signed_item',{authenticationIncluded:'Yes'},{title},autographMarketRelevanceScore);expect(x.score.score).toBe(10);expect(x.score.awards.find(a=>a.field==='authenticated')).toMatchObject({source:'title',awardedPoints:10});
 });
 for(const titleKey of ['normalizedListingTitle','itemTitle','listingTitle'])it(`F3 canonical candidate ${titleKey} contrary bare set-name retains original observations`,()=>{
  const x=pipeline('stamps','stamp_set',{setNameDescription:'Bicentennial'},{[titleKey]:'Olympics',setNameDescription:'Bicentennial'},stampsSetVisualScore);
  expect(x.score.score).toBe(0);expect(x.score.awards).toEqual([]);
  for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='setNameDescription')).toMatchObject({candidateValue:'Bicentennial',titleDerivedValue:'Olympics',titleDerivedStatus:'different',status:'different',rankingContribution:{potentialPoints:25,awardedPoints:0}});
 });
 for(const [index,wrap] of wrappers.entries())it(`F4 legacy authenticationIncluded wrapper${index} retains old scoring precedence, not broad grammar repair`,()=>{
  const x=pipeline('autographs','signed_item',{authenticationIncluded:'Yes'},{title:'Collectible without COA',...wrap({authenticationIncluded:'Yes'})},autographMarketRelevanceScore);
  expect(x.score.score).toBe(10);expect(x.score.awards.filter(a=>a.field==='authenticated')).toHaveLength(1);
  for(const rows of x.rows)expect(rows.find(r=>r.fieldKey==='authenticationIncluded')).toMatchObject({candidateValue:'Yes',status:'different',titleDerivedValue:'No (inferred from title)',titleDerivedStatus:'different',rankingContribution:{awardedPoints:10}});
 });
});

describe('Final F3 preservation: existing stamp status captions are not set names', () => {
 const captions = ['Mint', 'Used', 'Unused', 'Cancelled', 'Canceled', 'MNH', 'NH', 'Hinged', 'LH', 'VLH', 'MH', 'HH', 'HR', 'Unhinged', 'CTO', 'Mixed', 'OG', 'POG', 'DG', 'RG', 'Regummed', 'NG', 'MNG', 'Lot', 'Collection'];
 for (const title of captions) for (const [index, wrap] of wrappers.entries()) {
  it(`${title} established non-name caption wrapper${index} preserves the actual set-name25 owner`, () => {
   const x = pipeline('stamps', 'stamp_set', {setNameDescription:'Bicentennial'}, {title,...wrap({setNameDescription:'Bicentennial'})}, stampsSetVisualScore);
   expect(x.score.awards.filter(a => a.field === 'setName')).toEqual([{field:'setName',source:'structured',awardedPoints:25,evidence:[{field:'setNameDescription',source:'structured',value:'Bicentennial'}]}]);
   for (const rows of x.rows) {
    expect(rows.find(r => r.fieldKey === 'setNameDescription')).toMatchObject({targetValue:'Bicentennial',candidateValue:'Bicentennial',status:'match',titleDerivedValue:'Unknown',titleDerivedStatus:'unknown',rankingContribution:{potentialPoints:25,awardedPoints:25,structured:true,titleDerived:false}});
    expect(rows.find(r => r.fieldKey === 'setName')?.rankingContribution).toMatchObject({potentialPoints:0,awardedPoints:0});
    expect(rows.flatMap(r => r.rankingContribution?.awards ?? []).filter(a => a.field === 'setName')).toHaveLength(1);
   }
   expect(x.html).toContain('Bicentennial');
   expect([...x.html.matchAll(/data-ranking-score="true">25</g)]).toHaveLength(1);
  });
 }
});
