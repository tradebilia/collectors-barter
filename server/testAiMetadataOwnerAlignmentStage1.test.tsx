import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
vi.mock('./_core/llm',()=>({invokeLLM:()=>{throw Error('ROW_ALIGNMENT_FORBIDS_MODEL');}}));
import {buildVisualTargetMetadata,buildMetadataFieldComparisons,withMetadataFieldComparisons,pokemonVisualScore,videoGameAccessoryVisualScore,paperMoneyVisualScore,comicsSingleVisualScore,stampsSetVisualScore,disneyPinsIndividualVisualScore,disneyPinsSetVisualScore,sportsCardSingleVisualScore,sportsCardSetVisualScore,autographMarketRelevanceScore,musicVisualScore,moviesIndividualVisualScore,videoGameGameVisualScore,vintageToyVisualScore} from './testAiVisualSourceFilter';
import {MetadataComparisonTable} from '../client/src/components/TestAiMetadataComparisonTable';
import {rankingAwardFieldKey} from '../shared/testAiRankingAwards';
const target=(category:string,itemType:string,details:Record<string,unknown>)=>buildVisualTargetMetadata({category,itemType,title:'Unrelated collectible',fullItemDetails:details});
const examples=[
  {category:'pokemon',type:'set',field:'cardCount',row:'numberOfCardsInSet',value:'102',candidate:{numberOfCardsInSet:'102'},points:15,score:pokemonVisualScore},
  {category:'video_games',type:'accessory',field:'compatiblePlatform',row:'platform',value:'NES',candidate:{compatiblePlatform:'NES'},points:20,score:videoGameAccessoryVisualScore},
  {category:'coins',type:'paper_money',field:'country',row:'country',value:'Canada',candidate:{country:'Canada'},points:20,score:paperMoneyVisualScore},
  {category:'comics',type:'single_comic',field:'comicTitle',row:'comicTitle',value:'Amazing Spider-Man',candidate:{comicTitle:'Amazing Spider-Man'},points:20,score:comicsSingleVisualScore},
  {category:'stamps',type:'stamp_set',field:'setName',row:'setNameDescription',input:'setNameDescription',value:'Wild Flowers',candidate:{setNameDescription:'Wild Flowers'},points:25,score:stampsSetVisualScore},
  {category:'disney_pins',type:'single_pin',field:'artistProof',row:'artistProof',value:'Yes',candidate:{artistProof:'Yes'},points:4,score:disneyPinsIndividualVisualScore},
  {category:'disney_pins',type:'pin_set',field:'completeSet',row:'completeSet',value:'Yes',candidate:{completeSet:'Yes'},points:20,score:disneyPinsSetVisualScore},
  {category:'sports_cards',type:'single_card',field:'cardNumber',row:'cardNumber',value:'123',candidate:{cardNumber:'123'},points:15,score:sportsCardSingleVisualScore},
  {category:'sports_cards',type:'set',field:'missingCards',row:'missingCards',value:'No',candidate:{missingCards:'No'},points:15,score:sportsCardSetVisualScore},
  {category:'autographs',type:'signed_item',field:'authenticated',row:'authenticationIncluded',value:'yes',candidate:{isAuthenticated:'Yes'},points:10,score:autographMarketRelevanceScore},
  {category:'music',type:'vinyl',field:'catalogNumber',row:'catalogNumber',value:'ABC123',candidate:{fullItemDetails:{catalogNo:'ABC123'}},points:10,score:musicVisualScore},
  {category:'movies',type:'individual_movie',field:'format',row:'format',value:'Blu-ray',candidate:{mediaFormat:'BD'},points:25,score:moviesIndividualVisualScore},
];
describe('Stage 1 native owner alignment through actual scorer, builder, projector and React SSR',()=>{
  for(const example of examples) {
    it(`${example.category}/${example.type}/${example.field} original facts own existing points once`,()=>{
      const metadata=target(example.category,example.type,{[('input' in example ? example.input : example.row)!]:example.value});
      const candidate={title:'Unrelated candidate',...example.candidate};const before=JSON.stringify(candidate);
      const scoring=example.score(candidate,metadata);expect(scoring.awards.find(award=>award.field===example.field)?.awardedPoints).toBe(example.points);
      const built=buildMetadataFieldComparisons(metadata,{...candidate,metadataScoreAwards:scoring.awards});
      const output=withMetadataFieldComparisons(metadata,candidate);
      for(const rows of [built,output.metadataFieldComparisons]) {
        const owner=rows.find(row=>row.fieldKey===example.row)!;expect(owner).toBeDefined();expect(owner.targetValue).toBe(example.value);
        expect(owner.rankingContribution?.potentialPoints).toBe(example.points);expect(owner.rankingContribution?.awardedPoints).toBe(example.points);
        expect(owner.rankingContribution?.structured).toBe(true);expect(owner.status).toBe('match');
        expect(rows.flatMap(row=>row.rankingContribution?.awards??[]).filter(award=>award.field===example.field)).toHaveLength(1);
        if(example.category==='stamps') {
          expect(owner.candidateValue).toBe(example.value);
          expect(rows.find(row=>row.fieldKey==='setName')).toMatchObject({targetValue:'Unknown',candidateValue:'Unknown',rankingContribution:{potentialPoints:0,awardedPoints:0,structured:false,titleDerived:false}});
          expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.potentialPoints??0),0)).toBe(100);
          expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.awardedPoints??0),0)).toBe(scoring.score);
          expect(scoring.score).toBe(25);
          expect(scoring.awards).toEqual([{field:'setName',source:'structured',awardedPoints:25,evidence:[{field:'setNameDescription',source:'structured',value:example.value}]}]);
        }
      }
      const html=renderToStaticMarkup(<MetadataComparisonTable listing={output}/>);expect(html).toContain(`data-ranking-score-total="true">${scoring.score}<`);
      expect(JSON.stringify(candidate)).toBe(before);expect(withMetadataFieldComparisons(metadata,output)).toEqual(output);
    });
    it(`${example.category}/${example.type}/${example.field} missing original cannot earn owner`,()=>{
      const metadata=target(example.category,example.type,{[('input' in example ? example.input : example.row)!]:example.value});
      const candidate={title:'Unrelated candidate'};const output=withMetadataFieldComparisons(metadata,candidate);
      expect(example.score(candidate,metadata).awards.filter(award=>award.field===example.field)).toHaveLength(0);
      expect(output.metadataFieldComparisons.find(row=>row.fieldKey===example.row)?.rankingContribution?.awardedPoints).toBe(0);
    });
  }
  for(const [category,type,pool] of [['pokemon','set',10],['video_games','game',25],['coins','paper_money',20],['comics','single_comic',25],['music','vinyl',10],['movies','individual_movie',10],['stamps','stamp_set',9]] as const) {
    it(`${category} raw potential is target-only replacement ${pool}`,()=>{
      const metadata=target(category,type,{isGraded:'No'});
      for(const candidate of [{title:'Unrelated'},{title:'Unrelated',isGraded:'No'},{title:'Unrelated',isGraded:'Yes'}]) {
        const out=withMetadataFieldComparisons(metadata,candidate),rows=out.metadataFieldComparisons;
        expect(rows.find(row=>row.fieldKey==='isGraded')?.rankingContribution?.potentialPoints).toBe(pool);
        expect(rows.filter(row=>['grade','gradingCompany','certificationCompany'].includes(row.fieldKey??'')).every(row=>row.rankingContribution?.potentialPoints===0)).toBe(true);
        expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.potentialPoints??0),0)).toBe(100);
      }
    });
  }
  it('localizedAspects uses existing Video Game explicit grading-state scorer',()=>{
    const metadata=target('video_games','game',{isGraded:'Yes'}),candidate={title:'Unrelated',localizedAspects:[{name:'Is Graded',value:'Yes'}]};
    expect(videoGameGameVisualScore(candidate,metadata).awards.find(award=>award.field==='isGraded')?.awardedPoints).toBe(10);
    expect(withMetadataFieldComparisons(metadata,candidate).metadataFieldComparisons.find(row=>row.fieldKey==='isGraded')?.rankingContribution?.structured).toBe(true);
  });
  it('Vintage Toys genuine OR selects one original sound branch and retains the different light child',()=>{
    const metadata=target('vintage_toys','electronic_toy',{soundWorks:'Yes',lightsWork:'Yes'});
    const candidate={title:'Unrelated',itemDetails:{soundWorks:'Yes',lightsWork:'No'}};
    const score=vintageToyVisualScore(candidate,metadata);expect(score.score).toBe(5);
    expect(score.awards[0].evidence?.[0]).toMatchObject({field:'soundWorks',value:'Yes'});
    const out=withMetadataFieldComparisons(metadata,candidate),rows=out.metadataFieldComparisons;
    expect(rows.find(row=>row.fieldKey==='soundOrLights')?.status).toBe('match');
    expect(rows.find(row=>row.fieldKey==='lightsWork')?.rankingContribution?.awardedPoints).toBe(0);
    expect(rows.reduce((sum,row)=>sum+(row.rankingContribution?.awardedPoints??0),0)).toBe(5);
    expect(renderToStaticMarkup(<MetadataComparisonTable listing={out}/>)).toContain('soundWorks: Yes');
  });
  it('Vintage Toys physical Tags Attached owns the original with tags phrase, not synthetic Yes',()=>{
    const metadata=target('vintage_toys','plush_toy',{tagsAttached:'Yes'}),candidate={title:'Example Listing with tags'};
    const score=vintageToyVisualScore(candidate,metadata);expect(score.awards.find(award=>award.field==='tagsAttached')?.evidence?.[0]).toMatchObject({source:'title',value:'with tags'});
    const out=withMetadataFieldComparisons(metadata,candidate);
    expect(out.metadataFieldComparisons.find(row=>row.fieldKey==='tagsAttached')?.rankingContribution?.awardedPoints).toBe(10);
    expect(renderToStaticMarkup(<MetadataComparisonTable listing={out}/>)).toContain('with tags');
  });
  it('category-scoped catalog alias cannot confuse Music with Scott Number',()=>{
    expect(rankingAwardFieldKey('catalogNo','music')).toBe('catalognumber');expect(rankingAwardFieldKey('catalogNo','stamps')).toBe('scottnumber');
    expect(rankingAwardFieldKey('catalogNo','pokemon')).toBe('catalogno');
  });
  it('explicit DIFFERENT stays different even when a supported title source is scored',()=>{
    const metadata=target('pokemon','single_card',{cardName:'Charizard'});const out=withMetadataFieldComparisons(metadata,{title:'Pokemon Charizard',cardName:'Blastoise'});
    // Supported title-specific precedence is not changed by the renderer.
    const row=out.metadataFieldComparisons.find(row=>row.fieldKey==='cardName')!;row.status='different';row.rankingContribution!.titleDerived=true;row.titleDerivedStatus='match';
    const html=renderToStaticMarkup(<MetadataComparisonTable listing={out}/>);expect(html).toMatch(/uppercase text-red-300[^>]*>different/);
  });
  it('fresh Pokémon projection discards stale award and comparison claims without authority mutation',()=>{
    const metadata=target('pokemon','single_card',{language:'English'});const candidate={title:'Pokemon Japanese',language:'Japanese',metadataMatchScore:10,metadataScoreAwards:[{field:'language',source:'structured' as const,awardedPoints:10,evidence:[{field:'language',source:'structured' as const,value:'English'}]}],evidenceDisposition:'context_only',valuationEligible:false,sourceProof:{signature:'untouched'}};
    const out=withMetadataFieldComparisons(metadata,candidate);expect(out.metadataScoreAwards).toEqual([]);expect(out.metadataMatchScore).toBe(0);
    expect(out.sourceProof).toEqual(candidate.sourceProof);expect(out.evidenceDisposition).toBe('context_only');expect(out.valuationEligible).toBe(false);
  });
  for(const category of ['pokemon','video_games','coins','comics','stamps','sports_cards','music','movies','autographs','disney_pins','vintage_toys']) it(`${category} Collection context has no exact potential or awards`,()=>{
    const metadata=target(category,'collection_lot',{condition:'Good'}),out=withMetadataFieldComparisons(metadata,{title:'Collection',condition:'Good',metadataMatchScore:undefined as number|undefined,metadataScoreAwards:[]});
    expect(out.metadataMatchScore).toBe(category==='vintage_toys'?0:undefined);expect(out.metadataScoreAwards).toEqual([]);expect(out.metadataFieldComparisons.every(row=>(row.rankingContribution?.potentialPoints??0)===0)).toBe(true);
  });
});
