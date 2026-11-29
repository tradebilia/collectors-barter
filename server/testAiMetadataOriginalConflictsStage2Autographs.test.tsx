import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Autographs Stage2 forbids real models/providers'); } }));
import { autographMarketRelevanceScore, buildMetadataFieldComparisons, buildVisualTargetMetadata, withMetadataFieldComparisons, annotatePreVisualComparableScores } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
import { metadataOwnerObservations } from '../shared/testAiMetadataOwners';
const snapshots: any[] = [];
const allAliases = ['signer','autographSigner','signedItemType','autographItemType','itemType','productType','form','authenticationIncluded','authenticated','authenticationStatus','isAuthenticated','authenticationCompany','customAuthenticationCompany','certificationCompany','authenticator','gradingCompany','inscription','inscriptionText','inscriptionPresent','personalization'];
function pipeline(id: string, details: any, candidate: any, subtype='signed_item') {
  const rawBefore=JSON.stringify(candidate);
  const t=buildVisualTargetMetadata({title:'Audit object',category:'autographs',itemType:subtype,fullItemDetails:details});
  const scoring=subtype==='signed_item'?autographMarketRelevanceScore(candidate,t):{score:undefined,matched:[],unknown:[],awards:[]};
  const scored={...candidate,metadataMatchScore:scoring.score,metadataMatchReasons:scoring.matched,metadataUnknownFields:scoring.unknown,metadataScoreAwards:scoring.awards};
  const annotated=annotatePreVisualComparableScores([candidate],t)[0];expect(annotated.metadataMatchScore).toBeUndefined();
  const built=buildMetadataFieldComparisons(t,scored);
  const projected=withMetadataFieldComparisons(t,scored);
  const second=withMetadataFieldComparisons(t,projected);expect(second.metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);expect(second.metadataScoreAwards).toEqual(projected.metadataScoreAwards);
  const html=renderToStaticMarkup(<MetadataComparisonTable listing={projected}/>);
  const rows=projected.metadataFieldComparisons;
  const cells=[...(html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]??'').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m=>[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(c=>c[1]));
  const result={id,details,candidate,subtype,target:t,scoring,built,projectedScore:projected.metadataMatchScore,projectedAwards:projected.metadataScoreAwards,rows,cells,html,flattened:extractCandidateStructuredMetadata(candidate),originalObservations:metadataOwnerObservations(candidate,allAliases),rawUnchanged:JSON.stringify(candidate)===rawBefore};
  snapshots.push(result);
  expect(result.rawUnchanged).toBe(true);
  expect(cells.every(c=>c.length===8)).toBe(true);
  const total=rows.reduce((s:number,r:any)=>s+Number(r.rankingContribution?.awardedPoints??0),0);
  expect(total).toBe(projected.metadataMatchScore??0);
  expect(html).toContain(`data-ranking-score-total="true">${total}<`);
  expect(rows.reduce((s:number,r:any)=>s+Number(r.rankingContribution?.potentialPoints??0),0)).toBe(subtype==='signed_item'?100:0);
  return result;
}
function owner(p: ReturnType<typeof pipeline>,field: string) {return p.rows.find((r:any)=>r.fieldKey===field)!;}
function points(p: ReturnType<typeof pipeline>,field: string) {return owner(p,field)?.rankingContribution?.awardedPoints??0;}
function check(p: ReturnType<typeof pipeline>,field: string,award: number,status: string) {
  expect(points(p,field)).toBe(award);
  expect(owner(p,field).status).toBe(status);
  const index=p.rows.findIndex((r:any)=>r.fieldKey===field);
  expect(p.cells[index][6]).toBe(String(award));
  expect(p.cells[index][7]).toContain(status);
}
const defects=[
 {id:'AG-S2-SIGNER-ALIAS',field:'signer',d:{signer:'Jane Doe'},c:{title:'Opaque listing',itemDetails:{signer:'Jane Doe',autographSigner:'John Roe'}}},
 {id:'AG-S2-SIGNER-WRAPPERS',field:'signer',d:{signer:'Jane Doe'},c:{title:'Opaque listing',normalizedStructuredMetadata:{signer:'Jane Doe'},itemDetails:{signer:'John Roe'}}},
 {id:'AG-S2-SIGNER-ASPECTS',field:'signer',d:{signer:'Jane Doe'},c:{title:'Opaque listing',localizedAspects:[{name:'Signer',values:['Jane Doe']},{name:'signer',value:'John Roe'}]}},
 {id:'AG-S2-SIGNER-TITLE',field:'signer',d:{signer:'Jane Doe'},c:{title:'Photo signed by John Roe',itemDetails:{signer:'Jane Doe'}}},
 {id:'AG-S2-OBJECT-ALIAS',field:'signedItemType',d:{signedItemType:'Photo'},c:{title:'Opaque listing',itemDetails:{signedItemType:'Photo',autographItemType:'Book'}}},
 {id:'AG-S2-OBJECT-TITLE',field:'signedItemType',d:{signedItemType:'Photo'},c:{title:'Jane Doe signed book',itemDetails:{signedItemType:'Photo'}}},
 {id:'AG-S2-AUTH-STATE-ALIAS',field:'authenticationIncluded',d:{authenticationIncluded:'yes'},c:{title:'Opaque listing',itemDetails:{authenticationIncluded:'yes',authenticated:'no'}}},
 {id:'AG-S2-AUTH-COMPANY-ALIAS',field:'authenticationCompany',d:{authenticationIncluded:'yes',authenticationCompany:'JSA'},c:{title:'Opaque listing',itemDetails:{authenticationIncluded:'yes',authenticationCompany:'JSA',authenticator:'BAS'}}},
 {id:'AG-S2-AUTH-COMPANY-TITLE',field:'authenticationCompany',d:{authenticationIncluded:'yes',authenticationCompany:'JSA'},c:{title:'Jane Doe signed photo BAS',itemDetails:{authenticationIncluded:'yes',authenticationCompany:'JSA'}}},
 {id:'AG-S2-AUTH-STATE-TITLE',field:'authenticationIncluded',d:{authenticationIncluded:'no'},c:{title:'Jane Doe signed photo JSA',itemDetails:{authenticationIncluded:'no'}}},
] as const;
describe('Autographs Stage2 bounded expected-correct regressions',()=>{
 for(const f of defects) it(f.id,()=>{const p=pipeline(f.id,f.d,f.c);check(p,f.field,0,'different');});
});
describe('Autographs Stage2 durable positive and negative preservation',()=>{
 it('AG-S2-CONTROL-SIGNER-EQUIVALENT-ALIASES',()=>{const p=pipeline('AG-S2-CONTROL-SIGNER-EQUIVALENT-ALIASES',{signer:'Jane Doe'},{title:'Opaque listing',itemDetails:{signer:'Jane Doe',autographSigner:'jane doe'}});check(p,'signer',35,'match');});
 it('AG-S2-CONTROL-SIGNER-EQUIVALENT-ASPECTS',()=>{const p=pipeline('AG-S2-CONTROL-SIGNER-EQUIVALENT-ASPECTS',{signer:'Jane Doe'},{title:'Opaque listing',localizedAspects:[{name:'Signer',values:['Jane Doe']},{name:'signer',value:'jane doe'}]});check(p,'signer',35,'match');});
 it('AG-S2-CONTROL-SIGNER-MISSING',()=>{check(pipeline('AG-S2-CONTROL-SIGNER-MISSING',{signer:'Jane Doe'},{title:'Opaque listing'}),'signer',0,'unknown');});
 it('AG-S2-CONTROL-SIGNER-DIFFERENT',()=>{check(pipeline('AG-S2-CONTROL-SIGNER-DIFFERENT',{signer:'Jane Doe'},{title:'Opaque listing',itemDetails:{signer:'John Roe'}}),'signer',0,'different');});
 it('AG-S2-CONTROL-OBJECT-PUCK-EQUIVALENCE',()=>{check(pipeline('AG-S2-CONTROL-OBJECT-PUCK-EQUIVALENCE',{signedItemType:'Hockey Puck'},{title:'Opaque listing',itemDetails:{signedItemType:'Hockey Puck',autographItemType:'Puck'}}),'signedItemType',25,'match');});
 it('AG-S2-CONTROL-OBJECT-ENVELOPE-PRECEDENCE',()=>{const p=pipeline('AG-S2-CONTROL-OBJECT-ENVELOPE-PRECEDENCE',{signedItemType:'Paper'},{title:'Jane Doe signed baseball envelope JSA',itemDetails:{signedItemType:'Baseball'}});check(p,'signedItemType',25,'match');expect(owner(p,'signedItemType').candidateValue).toBe('Baseball');expect(owner(p,'signedItemType').rankingContribution?.titleDerived).toBe(true);});
 it('AG-S2-CONTROL-UNRELATED-OBJECT-MUST-SURVIVE-SIGNER-CONFLICT',()=>{const p=pipeline('AG-S2-CONTROL-UNRELATED-OBJECT-MUST-SURVIVE-SIGNER-CONFLICT',{signer:'Jane Doe',signedItemType:'Photo'},{title:'Opaque listing',itemDetails:{signer:'Jane Doe',autographSigner:'John Roe',signedItemType:'Photo'}});check(p,'signedItemType',25,'match');});
 it('AG-S2-CONTROL-AUTH-EQUIVALENT-BOOL-COMPANY',()=>{const p=pipeline('AG-S2-CONTROL-AUTH-EQUIVALENT-BOOL-COMPANY',{authenticationIncluded:'yes',authenticationCompany:'JSA'},{title:'Opaque listing',itemDetails:{authenticationIncluded:'yes',authenticated:true,isAuthenticated:1,authenticationCompany:'JSA',authenticator:'James Spence Authentication'}});check(p,'authenticationIncluded',10,'match');check(p,'authenticationCompany',10,'match');});
 it('AG-S2-CONTROL-AUTH-COMPANY-DIFFERENCE-KEEPS-STATE',()=>{const p=pipeline('AG-S2-CONTROL-AUTH-COMPANY-DIFFERENCE-KEEPS-STATE',{authenticationIncluded:'yes',authenticationCompany:'JSA'},{title:'Opaque listing',itemDetails:{authenticationIncluded:'yes',authenticationCompany:'BAS'}});check(p,'authenticationIncluded',10,'match');check(p,'authenticationCompany',0,'different');});
 it('AG-S2-CONTROL-AUTH-NO-COMPANY-GATE',()=>{const p=pipeline('AG-S2-CONTROL-AUTH-NO-COMPANY-GATE',{authenticationIncluded:'no',authenticationCompany:'JSA'},{title:'Opaque listing',itemDetails:{authenticationIncluded:'no',authenticationCompany:'JSA'}});check(p,'authenticationIncluded',10,'match');expect(points(p,'authenticationCompany')).toBe(0);});
 it('AG-S2-CONTROL-INSCRIPTION-PRESENCE-TEXT-COMPLEMENTARY',()=>{const p=pipeline('AG-S2-CONTROL-INSCRIPTION-PRESENCE-TEXT-COMPLEMENTARY',{inscriptionPresent:'yes',inscriptionText:'To Alice'},{title:'Opaque listing',itemDetails:{inscriptionPresent:'yes',inscriptionText:'To Alice'}});check(p,'inscription',10,'match');expect(points(p,'inscriptionPresent')).toBe(0);expect(points(p,'inscriptionText')).toBe(0);});
 it('AG-S2-CONTROL-ALL-POOLS-ONCE-100',()=>{const d={signer:'Jane Doe',signedItemType:'Photo',autographCategory:'Sports',authenticationIncluded:'yes',authenticationCompany:'JSA',inscription:'To Alice'};const p=pipeline('AG-S2-CONTROL-ALL-POOLS-ONCE-100',d,{title:'Jane Doe signed sports photo JSA',...d,itemDetails:d,structuredMetadata:d});expect(p.scoring.score).toBe(100);expect(p.scoring.awards).toHaveLength(6);});
 it('AG-S2-CONTROL-AUTH-MISSING-UNKNOWN',()=>{const p=pipeline('AG-S2-CONTROL-AUTH-MISSING-UNKNOWN',{authenticationIncluded:'no',authenticationCompany:'JSA'},{title:'Opaque listing'});check(p,'authenticationIncluded',0,'unknown');check(p,'authenticationCompany',0,'unknown');});
});

for(const [field,value,opposite,alias,points,key] of [['signer','Jane Doe','John Roe','autographSigner',35,'signer'],['signedItemType','Photo','Book','autographItemType',25,'signedItemType'],['authenticationIncluded','yes','no','authenticated',10,'authenticationIncluded'],['authenticationCompany','JSA','BAS','authenticator',10,'authenticationCompany']] as const) {
 const targetAlias=field==='signer'||field==='signedItemType'?field:field==='authenticationCompany'?'certificationCompany':alias;
 for(const channel of ['json','target','array-equivalent','normalized-label','wrapper-equivalent'] as const) it(`${field}/${channel}`,()=>{
 const d:any={authenticationIncluded:'yes',[field]:value};let c:any={itemDetails:{authenticationIncluded:'yes',[field]:value}};let want:number=0;
 if(channel==='target') d.structuredMetadata={[targetAlias]:opposite};
 if(channel==='json') c.details=JSON.stringify({[alias]:opposite});
 if(channel==='normalized-label') c.itemDetails[field.replace(/([a-z])([A-Z])/g,'$1 $2')]=opposite;
 if(channel==='array-equivalent') {c={authenticationIncluded:'yes',localizedAspects:[{name:field,values:[value,value]}]};want=points;}
 if(channel==='wrapper-equivalent'){c.details={[alias]:value};want=points;}
 const p=pipeline(`${field}/${channel}`,d,c);check(p,key,want,want?'match':'different');
 if(!want){expect(owner(p,key).rankingContribution?.awards).toEqual([]);expect(owner(p,key).rankingContribution?.sources).toEqual([]);}
 if(channel==='array-equivalent'){expect(owner(p,key).scoreExplanation).toContain('values[0]=');expect(owner(p,key).scoreExplanation).toContain('values[1]=');}
 });
}
it('Mixed state remains unknown, not manufactured yes',()=>check(pipeline('mixed',{authenticationIncluded:'yes'},{itemDetails:{authenticationIncluded:'Mixed'}}),'authenticationIncluded',0,'unknown'));

it('genuine multi-signer set keeps native exact identity35',()=>{const p=pipeline('multisigner',{signer:'Jane Doe and John Roe'},{itemDetails:{signer:'Jane Doe and John Roe'}});expect(p.scoring.awards.find(a=>a.field==='signer')?.awardedPoints).toBe(35);});
it('genuine signer array does not become exclusive alias veto',()=>{const p=pipeline('signer-array',{signer:'Jane Doe'},{localizedAspects:[{name:'Signer',values:['Jane Doe','John Roe']}]});expect(p.scoring.awards.find(a=>a.field==='signer')).toBeUndefined();});
it('genuine dual company retains native state10 and company10',()=>{const p=pipeline('dual',{authenticationIncluded:'yes',authenticationCompany:'JSA & BAS'},{title:'Dual JSA & BAS authenticated',itemDetails:{authenticationIncluded:'yes',authenticationCompany:'JSA & BAS'}});expect(p.scoring.score).toBe(20);});
it('no-COA isAuthenticated bound remains native No10 company0',()=>{const p=pipeline('no-coa',{authenticationIncluded:'no',authenticationCompany:'JSA'},{title:'Signed photo without COA',itemDetails:{isAuthenticated:'yes'}});check(p,'authenticationIncluded',10,'match');expect(points(p,'authenticationCompany')).toBe(0);});
it('envelope title does not excuse independent Photo/Book aliases',()=>{const p=pipeline('envelope-opposed',{signedItemType:'Paper'},{title:'Signed envelope',itemDetails:{signedItemType:'Photo',autographItemType:'Book'}});check(p,'signedItemType',0,'different');});
it('stale transported signer35 cannot revive opposed originals',()=>{const p=pipeline('stale',{signer:'Jane Doe'},{itemDetails:{signer:'Jane Doe',autographSigner:'John Roe'},metadataMatchScore:100,metadataScoreAwards:[{field:'signer',source:'structured',awardedPoints:35,evidence:[{field:'signer',source:'structured',value:'Jane Doe'}]}],metadataFieldComparisons:[{fieldKey:'signer',status:'match'}]});check(p,'signer',0,'different');});
