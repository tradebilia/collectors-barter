import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Metadata audit forbids model calls'); } }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, vintageToyVisualScore, withMetadataFieldComparisons, buildDeclaredIdentityReviews } from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
type RecordValue = Record<string, any>;
const target = (details: RecordValue, itemType = 'vehicle', title = 'Batmobile') => buildVisualTargetMetadata({ title, category: 'vintage_toys', itemType, fullItemDetails: details });
const row = (listing: RecordValue, key: string) => listing.metadataFieldComparisons.find((r: RecordValue) => r.fieldKey === key);
function run(details: RecordValue, candidate: RecordValue, itemType = 'vehicle', title = 'Batmobile') {
  const metadata = target(details, itemType, title);
  const score = vintageToyVisualScore(candidate, metadata);
  const scored = { ...candidate, metadataMatchScore: score.score, metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown, metadataScoreAwards: score.awards };
  const output = withMetadataFieldComparisons(metadata, scored);
  const direct = buildMetadataFieldComparisons(metadata, scored);
  expect(output.metadataMatchScore).toBe(score.score);
  expect(output.metadataScoreAwards).toEqual(score.awards);
  expect(direct).toEqual(output.metadataFieldComparisons);
  expect(output.metadataFieldComparisons.reduce((s: number, r: RecordValue) => s + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(output.metadataFieldComparisons.reduce((s: number, r: RecordValue) => s + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score.score);
  for (const r of output.metadataFieldComparisons) expect(r.rankingContribution?.awardedPoints ?? 0).toBeLessThanOrEqual(r.rankingContribution?.potentialPoints ?? 0);
  return { metadata, score, output };
}
const points = (output: RecordValue, key: string) => row(output, key)?.rankingContribution?.awardedPoints ?? 0;
const fields = ['brand', 'franchise', 'year', 'vehicleType', 'packagingType', 'workingFeatures', 'vehicleName'] as const;
const equivalent = { brand: 'Hot Wheels', franchise: 'Hot Wheels', year: '1985', vehicleType: 'Car', packagingType: 'Carded', workingFeatures: 'No', vehicleName: 'Batmobile' };
const contrary = { brand: 'Matchbox', franchise: 'Matchbox', year: '1984', vehicleType: 'Truck', packagingType: 'Loose', workingFeatures: 'Yes', vehicleName: 'Ford Mustang' };
const aliases = { brand: 'manufacturer', franchise: 'series', year: 'releaseYear', vehicleType: 'type', packagingType: 'packageType', workingFeatures: 'features', vehicleName: 'vehicleName' };
const FEATURES = 'Chase, Limited Edition, Special Edition, Unopened Box';
describe('Vintage Toy smart metadata evidence audit', () => {
  it('reconstructs the Hot Wheels rows: Franchise MATCH10, irrelevant Features UNKNOWN0, truthful65 total', () => {
    // The complete original provider packet was not supplied; this is an explicit screenshot-shaped reconstruction.
    const details = { isGraded: 'No', vehicleName: "70 Plymouth AAR Cuda", brand: 'Hot Wheels', franchise: 'Hot Wheels', vehicleType: 'Car', packagingType: 'Carded', workingFeatures: 'No', condition: 'mint', quantity: 1 };
    const candidate = { title: "Hot Wheels '70 Plymouth AAR Cuda 2026 P Case", itemDetails: { brand: 'Hot Wheels', franchise: 'Hot Wheels Treasure Hunt', vehicleType: 'Car', features: FEATURES, condition: 'New', 'Vehicle Make': 'Plymouth', 'Year of Manufacture': '2026', 'Vehicle Year': '1970', Model: 'Cuda', Theme: 'Super Treasure Hunt', Scale: '1:64', Color: 'Gold', Material: 'Diecast' } };
    const { output } = run(details, candidate, 'vehicle', "70 Plymouth AAR Cuda");
    expect(output.metadataMatchScore).toBe(65);
    expect(row(output, 'franchise')).toMatchObject({ candidateValue: 'Hot Wheels Treasure Hunt', status: 'match', rankingContribution: { awardedPoints: 10 } });
    expect(row(output, 'workingFeatures')).toMatchObject({ status: 'unknown', rankingContribution: { awardedPoints: 0 } });
    expect(JSON.stringify(output.metadataFieldComparisons)).toContain(FEATURES);
    for (const key of ['year', 'packagingType', 'isGraded']) expect(points(output, key), key).toBe(0);
    for (const key of ['color', 'material', 'scale', 'vehicleYear', 'model', 'theme', 'condition']) expect(points(output, key), key).toBe(0);
    for (const r of output.metadataFieldComparisons) if ((r.rankingContribution?.awardedPoints ?? 0) > 0) expect(r.status, r.fieldKey).toBe('match');
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: output }));
    expect(html).toContain('65'); expect(html).toContain('Hot Wheels Treasure Hunt');
  });
  it('shows explicit Nintendo and numeric-free Graded AFA title evidence with real15/10 awards, not structured inventions', () => {
    const { output, metadata } = run({ toyNameCharacter: 'Donkey Kong', brand: 'Nintendo', year: '1998', tagsAttached: 'Yes', condition: 'mint', isGraded: 'Yes', grade: '7.50', certificationCompany: 'AFA' }, { title: 'Nintendo Collectibles Talking Plush Character Donkey Kong 15" 1998 Graded AFA', itemDetails: { condition: 'Pre-Owned' } }, 'plush', 'Donkey Kong');
    expect(row(output, 'brand')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: expect.stringContaining('Nintendo'), status: 'match', rankingContribution: { awardedPoints: 15, titleDerived: true, structured: false } });
    expect(row(output, 'certificationCompany')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: expect.stringContaining('AFA'), status: 'match', rankingContribution: { awardedPoints: 10, titleDerived: true, structured: false } });
    expect(points(output, 'grade')).toBe(0); expect(row(output, 'grade').status).toBe('unknown');
    expect(points(output, 'tagsAttached')).toBe(0); expect(row(output, 'tagsAttached').status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([output], metadata).some(r => /tags.*differs/i.test(r.rationale ?? ''))).toBe(false);
    expect(output.metadataMatchScore).toBe(60);
  });
  it.each(['Hot Wheels Treasure Hunt', 'Hot Wheels Super Treasure Hunt'])('allows broad Hot Wheels family versus documented child %s', child => {
    const { output } = run({ franchise: 'Hot Wheels' }, { title: 'Batmobile', itemDetails: { franchise: child } });
    expect(row(output, 'franchise').status).toBe('match'); expect(points(output, 'franchise')).toBe(10);
  });
  it.each([['Hot Wheels Treasure Hunt', 'Hot Wheels'], ['Hot Wheels Treasure Hunt', 'Hot Wheels Super Treasure Hunt'], ['Batman', 'Batmania']])('does not collapse specific/unrelated franchises %s and %s', (a, b) => {
    const { output } = run({ franchise: a }, { title: 'Batmobile', itemDetails: { franchise: b } });
    expect(points(output, 'franchise')).toBe(0); expect(row(output, 'franchise').status).not.toBe('match');
  });
  it('treats GI Joe punctuation and official subtitle variants as the same franchise across scoring and admission', () => {
    const metadata = target({ toyNameCharacter: 'Snake Eyes', brand: 'Hasbro', franchise: 'GI Joe', year: '1982' }, 'action_figure', 'Snake Eyes');
    const candidate = {
      title: 'Vintage 1982 Snake Eyes Straight Arm G.I. Joe 100% Complete Action Figure',
      itemDetails: { franchise: 'G.I. Joe A Real American Hero' },
      localizedAspects: [{ name: 'Franchise', value: 'G.I. Joe' }, { name: 'Series', value: 'G.I. Joe A Real American Hero' }],
    };
    const { output } = run({ toyNameCharacter: 'Snake Eyes', brand: 'Hasbro', franchise: 'GI Joe', year: '1982' }, candidate, 'action_figure', 'Snake Eyes');
    expect(row(output, 'franchise')).toMatchObject({ status: 'match', titleDerivedValue: expect.stringContaining('G.I. Joe'), rankingContribution: { awardedPoints: 15 } });
    expect(row(output, 'franchise').candidateValue).not.toMatch(/^Conflicted/);
    expect(findMaterialMetadataConflicts(metadata, candidate).filter(conflict => /franchise/i.test(conflict.field))).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
  });
  it('matches Playmates Toys with Playmates and TMNT with Teenage Mutant Ninja Turtles across all admission layers', () => {
    const metadata = target({
      toyNameCharacter: 'Scratch the Cat',
      brand: 'Playmates',
      franchise: 'Teenage Mutant Ninja Turtles',
      year: '1993',
    }, 'action_figure', 'Scratch the Cat Playmates Teenage Mutant Ninja Turtles');
    const candidate = {
      title: 'Scratch the Cat Teenage Mutant Ninja Turtles TMNT 1993 Playmates NEW SEALED',
      itemDetails: { brand: 'Playmates Toys', franchise: 'TMNT', year: '1993' },
    };
    const { output } = run({
      toyNameCharacter: 'Scratch the Cat',
      brand: 'Playmates',
      franchise: 'Teenage Mutant Ninja Turtles',
      year: '1993',
    }, candidate, 'action_figure', 'Scratch the Cat Playmates Teenage Mutant Ninja Turtles');
    expect(row(output, 'brand')).toMatchObject({ candidateValue: 'Playmates Toys', status: 'match', rankingContribution: { awardedPoints: 15 } });
    expect(row(output, 'franchise')).toMatchObject({ candidateValue: 'TMNT', titleDerivedValue: expect.stringContaining('Teenage Mutant Ninja Turtles'), status: 'match', rankingContribution: { awardedPoints: 15 } });
    expect(findMaterialMetadataConflicts(metadata, candidate).filter(conflict => /brand|franchise/i.test(conflict.field))).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
  });
  it('does not hard-exclude a title-confirmed character when explicit identity text adds the same toy franchise', () => {
    const metadata = target({ toyNameCharacter: 'Scratch Cat', brand: 'Playmates', franchise: 'Teenage Mutant Ninja Turtles', year: '1993' }, 'action_figure', 'Scratch Cat');
    const candidate = {
      title: '1993 TMNT Scratch The Cat Authentic Teenage Mutant Ninja Turtles Playmates',
      itemDetails: { toyNameCharacter: 'TMNT Scratch The Cat', brand: 'Playmates', franchise: 'Teenage Mutant Ninja Turtles', year: '1993' },
    };
    const { output } = run({ toyNameCharacter: 'Scratch Cat', brand: 'Playmates', franchise: 'Teenage Mutant Ninja Turtles', year: '1993' }, candidate, 'action_figure', 'Scratch Cat');
    expect(row(output, 'toyName')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 25 } });
    expect(findMaterialMetadataConflicts(metadata, candidate).filter(conflict => /toy|character|name/i.test(conflict.field))).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
  });
  it('does not hard-exclude the screenshot-shaped RAR1 Scratch the Cat listing', () => {
    const metadata = target({ toyNameCharacter: 'Scratch the Cat', brand: 'Playmates', franchise: 'Teenage Mutant Ninja Turtles', year: '1993' }, 'action_figure', 'Scratch the Cat');
    const candidate = {
      title: 'RARE 1993 TMNT SCRATCH THE CAT – ORIGINAL PLAYMATES TOYS',
      itemDetails: { toyNameCharacter: 'TMNT Scratch The Cat / Leonardo / Donatello', brand: 'Playmates Toys', franchise: 'TMNT', year: '1993' },
    };
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(findMaterialMetadataConflicts(metadata, candidate).filter(conflict => /toy|character|name/i.test(conflict.field))).toEqual([]);
  });
  it.each([['Ty', 'Tyco'], ['Nintendo', 'Hasbro'], ['Hot Wheels', 'Matchbox']])('does not accept brand substrings or contrary brands %s/%s', (a, b) => {
    const { output } = run({ brand: a }, { title: `${a} Batmobile`, itemDetails: { brand: b } });
    expect(points(output, 'brand')).toBe(0); expect(row(output, 'brand').status).toBe('different');
  });
  it('does not promote Brand or Theme to a Franchise award', () => {
    const { output } = run({ franchise: 'Hot Wheels' }, { title: 'Batmobile', itemDetails: { brand: 'Hot Wheels', theme: 'Hot Wheels' } });
    expect(points(output, 'franchise')).toBe(0); expect(row(output, 'franchise').status).toBe('unknown');
  });
  it.each(fields)('suppresses %s points for contrary candidate aliases or independent wrapper observations', field => {
    const candidate = field === 'vehicleName' ? { [field]: equivalent[field], raw: { itemSpecifics: [{ name: field, value: contrary[field] }] } }
      : { itemDetails: { [field]: equivalent[field], [aliases[field]]: contrary[field] } };
    const { output } = run({ [field]: equivalent[field] }, { title: 'Batmobile', ...candidate });
    expect(points(output, field)).toBe(0); expect(row(output, field).status).toBe('different');
    expect(JSON.stringify(row(output, field))).toContain(contrary[field]);
  });
  it.each(fields.filter(f => f !== 'vehicleName'))('suppresses %s points for contrary target aliases', field => {
    const { output } = run({ [field]: equivalent[field], [aliases[field]]: contrary[field] }, { title: 'Batmobile', itemDetails: { [field]: equivalent[field] } });
    expect(points(output, field)).toBe(0); expect(row(output, field).status).toBe('different');
  });
  it.each(['Unopened Box', FEATURES, 'Chase', 'Limited Edition', 'No international shipping', 'Not Yes'])('never treats unrelated Features=%s as working No', features => {
    const { output } = run({ workingFeatures: 'No' }, { title: 'Batmobile', itemDetails: { features } });
    expect(points(output, 'workingFeatures')).toBe(0); expect(row(output, 'workingFeatures').status).toBe('unknown');
  });
  it.each([['Yes', true], ['Yes', 1], ['No', false], ['No', 0]])('normalizes operational Boolean %s/%s', (a, b) => {
    const { output } = run({ workingFeatures: a }, { title: 'Batmobile', itemDetails: { workingFeatures: b, features: FEATURES } });
    expect(points(output, 'workingFeatures')).toBe(10); expect(row(output, 'workingFeatures').status).toBe('match');
  });
  it.each(['No international shipping Batmobile', 'Batmobile Unopened Box', 'Batmobile no returns'])('does not search arbitrary title %s for working No', title => {
    const { output } = run({ workingFeatures: 'No' }, { title }); expect(points(output, 'workingFeatures')).toBe(0);
  });
  it('treats NIB as New in Box and awards Working Features Yes from the title', () => {
    const { output } = run({ workingFeatures: 'Yes' }, { title: '1992 Vintage Kenner Batman The Animated Series Batmobile NIB' });
    expect(row(output, 'workingFeatures')).toMatchObject({
      titleDerivedValue: expect.stringContaining('Yes'),
      titleDerivedStatus: 'match',
      status: 'match',
      rankingContribution: { awardedPoints: 10, titleDerived: true },
    });
    expect(points(output, 'workingFeatures')).toBe(10);
  });
  it('does not infer Working Features Yes from NIB when the title explicitly says not working', () => {
    const { output } = run({ workingFeatures: 'Yes' }, { title: '1992 Vintage Kenner Batman The Animated Series Batmobile NIB not working' });
    expect(points(output, 'workingFeatures')).toBe(0);
    expect(row(output, 'workingFeatures').status).not.toBe('match');
  });
  it.each([['Car', 'Automobile'], ['Truck', 'Pickup'], ['Spaceship', 'Space Ship']])('compares equivalent vehicle families %s/%s without false hard conflict', (a, b) => {
    const { output, metadata } = run({ vehicleType: a }, { title: 'Batmobile', itemDetails: { vehicleType: b } });
    expect(points(output, 'vehicleType')).toBe(15); expect(row(output, 'vehicleType').status).toBe('match');
    expect(findMaterialMetadataConflicts(metadata, output).some(c => /vehicletype|^type$/i.test(c.field))).toBe(false);
  });
  it.each(['Carpet', 'Carded', 'Scarlet'])('does not infer Car from %s', value => {
    const { output } = run({ vehicleType: 'Car' }, { title: value, itemDetails: { vehicleType: value } }); expect(points(output, 'vehicleType')).toBe(0);
  });
  it.each(['Batmobile II', 'Batmobile 2', 'Cuda'])('rejects partial or materially suffixed structured vehicle name %s', name => {
    const expected = name === 'Cuda' ? '70 Plymouth AAR Cuda' : 'Batmobile';
    const { output } = run({ vehicleName: expected }, { title: 'Example Listing', itemDetails: { vehicleName: name } });
    expect(points(output, 'vehicleName')).toBe(0); expect(row(output, 'vehicleName').status).toBe('different');
  });
  it.each(['MOC', 'On Card', 'Blister Card'])('aligns existing Carded packaging alias %s and actual witness', packaging => {
    const { output } = run({ packagingType: 'Carded' }, { title: `Batmobile ${packaging}` });
    expect(points(output, 'packagingType')).toBe(10); expect(row(output, 'packagingType')).toMatchObject({ status: 'match', rankingContribution: { titleDerived: true } });
  });
  it.each(['Not Carded', 'No Longer Carded', 'Uncarded', 'Sealed Box', 'Carded Loose'])('does not award Carded from ambiguous or contrary title %s', suffix => {
    const { output } = run({ packagingType: 'Carded' }, { title: `Batmobile ${suffix}` }); expect(points(output, 'packagingType')).toBe(0);
  });
  it('does not accept Unboxed as Boxed', () => { const { output } = run({ packagingType: 'Boxed' }, { title: 'Batmobile', itemDetails: { packagingType: 'Unboxed' } }); expect(points(output, 'packagingType')).toBe(0); expect(row(output, 'packagingType').status).toBe('different'); });
  it.each(['Batmobile $1985', 'Batmobile Certificate #1985', 'Batmobile 1985 pieces'])('does not award release year from unrelated number in %s', title => {
    const { output } = run({ year: '1985' }, { title }); expect(points(output, 'year')).toBe(0); expect(row(output, 'year').status).not.toBe('match');
  });
  it('does not confuse model Vehicle Year with the toy release year', () => {
    const { output } = run({ year: '2026' }, { title: '1970 Plymouth Cuda Hot Wheels 2026', itemDetails: { 'Vehicle Year': '1970', 'Year of Manufacture': '2026' } });
    expect(row(output, 'year').status).not.toBe('different'); expect(points(output, 'year')).toBe(5);
    expect(points(output, 'vehicleYear')).toBe(0);
  });
  it.each(['Puzzle 100 pieces 2000', 'Puzzle 100 pcs 2000', 'Puzzle 100 parts 2000'])('keeps a separate title year after completed piece count in %s', title => {
    const { output } = run({ gamePuzzleName: 'Puzzle', numberOfPieces: '100', year: '2000' }, { title }, 'board_game', 'Puzzle');
    expect(points(output, 'year')).toBe(5); expect(row(output, 'year')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: '2000', status: 'match' });
  });
  it.each(['Puzzle pieces 2000', 'Puzzle 2000 pieces', 'Puzzle count: 2000'])('keeps an actual piece-count/quantity number out of Year in %s', title => {
    const { output } = run({ year: '2000' }, { title }, 'board_game', 'Puzzle');
    expect(points(output, 'year')).toBe(0); expect(row(output, 'year').status).toBe('unknown');
  });
  it('does not score an invalid descriptive Working Features target as an operational Boolean', () => {
    const { output } = run({ workingFeatures: 'Rolling Wheels' }, { title: 'Batmobile', itemDetails: { workingFeatures: 'Rolling Wheels' } });
    expect(points(output, 'workingFeatures')).toBe(0); expect(row(output, 'workingFeatures').status).toBe('unknown');
  });
  it.each(['numericGrade', 'professionalGrade', 'finalGrade'])('removes a false Grade award against contrary %s', alias => {
    const { output } = run({ isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' }, { title: 'Batmobile AFA 80', itemDetails: { grade: '80', [alias]: '90', certificationCompany: 'AFA' } });
    expect(points(output, 'grade')).toBe(0); expect(row(output, 'grade').status).toBe('different');
  });
  it.each(['gradingCompany', 'grader'])('removes a false Company award against contrary %s', alias => {
    const { output } = run({ isGraded: 'Yes', certificationCompany: 'AFA' }, { title: 'Batmobile Graded AFA', itemDetails: { certificationCompany: 'AFA', [alias]: 'CAS' } });
    expect(points(output, 'certificationCompany')).toBe(0); expect(row(output, 'certificationCompany').status).toBe('different');
  });
  it.each(['fake AFA', 'AFA style', 'AFA ready', 'not AFA', 'without AFA'])('does not award a grading company for %s', phrase => {
    const { output } = run({ isGraded: 'Yes', certificationCompany: 'AFA' }, { title: `Batmobile ${phrase}` }); expect(points(output, 'certificationCompany')).toBe(0);
  });
  it.each(['CAS', 'UKG'])('shows supported toy title company %s and rejects contradictory raw bonuses', company => {
    const graded = run({ isGraded: 'Yes', certificationCompany: company }, { title: `Batmobile Graded ${company}` });
    expect(points(graded.output, 'certificationCompany')).toBe(5); expect(row(graded.output, 'certificationCompany').status).toBe('match');
    const raw = run({ isGraded: 'No' }, { title: `Batmobile ${company} 80`, itemDetails: { isGraded: 'No' } }); expect(points(raw.output, 'isGraded')).toBe(0);
  });
  it('shows known metadata-derived candidate graded state rather than UNKNOWN', () => {
    const { output } = run({ isGraded: 'No' }, { title: 'Batmobile', itemDetails: { certificationCompany: 'AFA' } });
    expect(row(output, 'isGraded').status).toBe('different'); expect(row(output, 'isGraded').candidateValue).toMatch(/^Yes .*metadata/); expect(points(output, 'isGraded')).toBe(0);
  });
  it('preserves opposed localized provider state and blocks raw pool', () => {
    const { output } = run({ isGraded: 'No' }, { title: 'Batmobile', isGraded: 'No', localizedAspects: [{ name: 'Is Graded', values: ['Yes'] }] });
    expect(points(output, 'isGraded')).toBe(0); expect(row(output, 'isGraded').candidateValue).toContain('Conflicted');
  });
  it('keeps optional Working Features aliases from becoming hard identity exclusions', () => {
    const metadata = target({ features: 'No' });
    expect(findMaterialMetadataConflicts(metadata, { title: 'Batmobile', itemDetails: { features: 'Yes' } }).filter(c => /features/i.test(c.field))).toEqual([]);
  });
  it('preserves genuine TagsNo disagreement while treating missing tags as unknown', () => {
    const metadata = target({ toyNameCharacter: 'Donkey Kong', tagsAttached: 'Yes' }, 'plush', 'Donkey Kong');
    const missing = buildDeclaredIdentityReviews([{ title: 'Donkey Kong Plush Graded AFA' }], metadata);
    expect(missing.some(r => /tags.*differs/i.test(r.rationale ?? ''))).toBe(false);
    const opposed = buildDeclaredIdentityReviews([{ title: 'Donkey Kong Plush No Tags', itemDetails: { tagsAttached: 'No' } }], metadata);
    expect(opposed.some(r => /tags.*differs/i.test(r.rationale ?? ''))).toBe(true);
  });
  it('removes stale false awards without mutating rank, proof, review, or valuation authority', () => {
    const metadata = target({ workingFeatures: 'No', franchise: 'Hot Wheels' });
    const candidate = { title: 'Batmobile', itemDetails: { features: FEATURES, franchise: 'Hot Wheels Treasure Hunt' }, metadataMatchScore: 75, metadataScoreAwards: [{ field: 'workingFeatures', awardedPoints: 10, source: 'structured' }], metadataFieldComparisons: [{ fieldKey: 'workingFeatures', status: 'match' }], metadataMatchRank: 7, sourceEvidence: { sentinel: 'immutable-proof' }, visualReviewStatus: 'match', evidenceDisposition: 'context_only', valuationEligible: false };
    const original = structuredClone(candidate); const output = withMetadataFieldComparisons(metadata, candidate);
    expect(candidate).toEqual(original); expect(output.metadataMatchScore).toBe(35); expect(points(output, 'workingFeatures')).toBe(0);
    for (const key of ['metadataMatchRank', 'sourceEvidence', 'visualReviewStatus', 'evidenceDisposition', 'valuationEligible'] as const) expect(output[key]).toEqual(candidate[key]);
    expect(withMetadataFieldComparisons(metadata, output)).toEqual(output);
  });
  it.each(['action_figure', 'board_game', 'electronic_toy', 'lego_set', 'model_kit', 'playset', 'plush', 'vehicle'])('retains total100 and suppresses contrary grading awards for subtype %s', itemType => {
    const { output } = run({ isGraded: 'Yes', grade: '80', numericGrade: '90', certificationCompany: 'AFA', gradingCompany: 'CAS' }, { title: 'Example AFA 80', itemDetails: { grade: '80', certificationCompany: 'AFA' } }, itemType, 'Example');
    expect(points(output, 'grade')).toBe(0); expect(points(output, 'certificationCompany')).toBe(0);
  });
  it.each(['coins', 'video_games'])('does not extend CAS toy grading-state recognition to %s', category => {
    expect(determineExplicitGradingState({ isGraded: 'No', certificationCompany: 'CAS' }, { category }).state).toBe('raw');
  });
});

// Independent BLOCK findings B1/B2/B3: actual scorer -> builder -> final -> SSR.
import { assessVintageToyFieldEvidence } from '../shared/testAiVintageToyFieldEvidence';
import { readSourceGradeClaimsFromTitle } from '../shared/testAiGradeComparison';
function correctiveHtmlRow(output: RecordValue, key: string): string {
  const index = output.metadataFieldComparisons.findIndex((r: RecordValue) => r.fieldKey === key);
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: output }));
  const rows = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1].match(/<tr\b[\s\S]*?<\/tr>/g) ?? [];
  expect(index).toBeGreaterThanOrEqual(0);
  expect(rows).toHaveLength(output.metadataFieldComparisons.length);
  return rows[index];
}
function correctiveNoAward(result: ReturnType<typeof run>, key: string, expectedStatus = 'unknown') {
  const comparison = row(result.output, key), html = correctiveHtmlRow(result.output, key);
  expect(comparison.status).toBe(expectedStatus);
  expect(points(result.output, key)).toBe(0);
  expect(result.score.awards.filter(a => a.field === key).reduce((sum, a) => sum + a.awardedPoints, 0)).toBe(0);
  expect(comparison.rankingContribution).toMatchObject({ matched: false, structured: false, titleDerived: false, awardedPoints: 0, scoringEvidence: [], awards: [] });
  expect(html).toContain(`>${expectedStatus}`);
  expect(html).toContain('data-ranking-score="true">0</td>');
  for (const unsupported of ['bg-sky-900/50', 'bg-cyan-900/60', 'bg-violet-900/60', 'data-ranking-contribution']) expect(html).not.toContain(unsupported);
  // No unknown/conflicted row elsewhere in the actual output may inherit stale highlights.
  for (const r of result.output.metadataFieldComparisons) if (r.status !== 'match' || /Conflicted/.test(`${r.targetValue} ${r.candidateValue}`)) {
    expect(r.rankingContribution?.awardedPoints, r.fieldKey).toBe(0);
    expect(r.rankingContribution?.matched, r.fieldKey).toBe(false);
  }
  expect(withMetadataFieldComparisons(result.metadata, result.output)).toEqual(result.output);
}
function correctiveTitleAward(result: ReturnType<typeof run>, key: string, amount: number, sourceTitle: string, witness: string) {
  const comparison = row(result.output, key), html = correctiveHtmlRow(result.output, key);
  expect(comparison).toMatchObject({ status: 'match', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: amount, titleDerived: true, structured: false } });
  const evidence = comparison.rankingContribution.scoringEvidence.flatMap((a: RecordValue) => a.evidence);
  expect(evidence).toContainEqual(expect.objectContaining({ source: 'title', path: 'title', value: witness }));
  for (const e of evidence) if (e.source === 'title') expect(sourceTitle).toContain(e.value);
  expect(html).toContain('bg-violet-900/60'); expect(html).toContain('>match');
  expect(html).toContain(`data-ranking-score="true">${amount}</td>`);
}
describe('Vintage Toy corrective BLOCK regression pipeline', () => {
  const gradeTarget = { isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' };
  it.each(['Batmobile AFA 80 qualifier unknown', 'Batmobile AFA 80 (ZZ)', 'Batmobile AFA 80 - ZZ'])('B1 retains original incomplete comparable and raw uncertainty: %s', title => {
    expect(readSourceGradeClaimsFromTitle(title, { category: 'vintage_toys' }).some(c => c.comparable.qualifierUncertain)).toBe(true);
    const candidate = { title, itemDetails: { grade: '80', certificationCompany: 'AFA' } };
    const result = run(gradeTarget, candidate); correctiveNoAward(result, 'grade');
    const assessment = assessVintageToyFieldEvidence({ field: 'grade', target: gradeTarget, candidate, candidateTitle: title });
    expect(assessment.titleObservations.some(o => o.gradeComparable?.qualifierUncertain && title.includes(o.value))).toBe(true);
    expect(assessment.witness).toBeUndefined(); expect(assessment.titleStatus).toBe('unknown');
    expect(row(result.output, 'grade').titleDerivedValue).toBe(`${title} (detected in title)`);
    expect(correctiveHtmlRow(result.output, 'grade')).toContain(title);
  });
  it('B1 title-only incomplete claim never invents Grade80', () => {
    const result = run(gradeTarget, { title: 'Batmobile AFA 80 qualifier unknown' });
    correctiveNoAward(result, 'grade'); expect(row(result.output, 'grade').candidateValue).toBe('Unknown');
  });
  it('B1 NM80 compatibility never erases qualifier uncertainty', () => {
    const result = run(gradeTarget, { title: 'Batmobile AFA NM 80 qualifier unknown', itemDetails: { grade: '80', certificationCompany: 'AFA' } });
    correctiveNoAward(result, 'grade'); expect(row(result.output, 'grade').titleDerivedStatus).toBe('unknown');
  });
  it.each(['CAS', 'UKG'])('B1 toy-only %s reader preserves trailing uncertainty', company => {
    const title = `Batmobile ${company} 80 qualifier unknown`;
    const details = { ...gradeTarget, certificationCompany: company }, candidate = { title, itemDetails: { grade: '80', certificationCompany: company } };
    const result = run(details, candidate); correctiveNoAward(result, 'grade');
    const assessment = assessVintageToyFieldEvidence({ field: 'grade', target: details, candidate, candidateTitle: title });
    expect(assessment.titleObservations.some(o => o.gradeComparable?.qualifierUncertain)).toBe(true);
    expect(row(result.output, 'grade').titleDerivedValue).toContain(title);
  });
  it.each(['Not Batmobile', 'Not a Batmobile', 'Ford Mustang - not Batmobile', 'Batmobile style'])('B2 negated/nonidentity name never earns25 or title highlight: %s', title => {
    const result = run({ vehicleName: 'Batmobile' }, { title }); correctiveNoAward(result, 'vehicleName');
    expect(row(result.output, 'vehicleName').titleDerivedValue).toBe('Unknown');
  });
  it.each(['Hot Wheels Not Treasure Hunt', 'Hot Wheels - not Super Treasure Hunt'])('B3 negated child never supplies a synthetic franchise witness: %s', title => {
    const franchise = title.includes('Super') ? 'Hot Wheels Super Treasure Hunt' : 'Hot Wheels Treasure Hunt';
    const result = run({ franchise }, { title }); correctiveNoAward(result, 'franchise');
    const assessment = assessVintageToyFieldEvidence({ field: 'franchise', target: { franchise }, candidate: { title }, candidateTitle: title });
    expect(assessment.witness).toBeUndefined(); expect(assessment.candidateConflicted).toBe(false);
    expect(assessment.titleObservations.map(o => o.value)).toEqual(['Hot Wheels']);
    expect(findMaterialMetadataConflicts(result.metadata, result.output).some(c => /franchise/i.test(c.field))).toBe(false);
  });
  it.each(['AFA', 'CAS', 'UKG'])('clean complete %s numeric grade keeps exact title-owned5 witness', company => {
    const title = `Batmobile ${company} 80`, result = run({ ...gradeTarget, certificationCompany: company }, { title });
    correctiveTitleAward(result, 'grade', 5, title, '80');
  });
  it.each(['CAS', 'UKG'])('toy-only %s uncertainty grammar and fragment boundaries stay strict', company => {
    for (const suffix of ['(ZZ)', '- ZZ', 'qualifier unreadable', 'qualifier unspecified', 'qualifier ?', 'xyz', '_model']) {
      const title = `Batmobile ${company} 80${/^(?:xyz|_)/.test(suffix) ? '' : ' '}${suffix}`;
      // A rejected model fragment is no title grade claim at all; test it
      // title-only rather than denying an independently real structured80.
      const candidate = /^(?:xyz|_)/.test(suffix) ? { title } : { title, itemDetails: { grade: '80', certificationCompany: company } };
      correctiveNoAward(run({ ...gradeTarget, certificationCompany: company }, candidate), 'grade');
    }
  });
  it('numeric80 plus clean title NM80 keeps only genuine structured Grade5 and independent title UNKNOWN', () => {
    const result = run(gradeTarget, { title: 'Batmobile AFA NM 80', itemDetails: { grade: '80', certificationCompany: 'AFA' } });
    expect(row(result.output, 'grade')).toMatchObject({ status: 'match', titleDerivedStatus: 'unknown', rankingContribution: { awardedPoints: 5, structured: true, titleDerived: false } });
    expect(row(result.output, 'grade').rankingContribution.scoringEvidence[0].evidence).toContainEqual(expect.objectContaining({ source: 'structured', value: '80', path: 'itemDetails.grade' }));
    const html = correctiveHtmlRow(result.output, 'grade'); expect(html).toContain('bg-cyan-900/60'); expect(html).not.toContain('bg-violet-900/60');
  });
  it.each([['NM 80 OC', 'unknown'], ['NM 80+', 'different'], ['MS 80', 'unknown'], ['NM 90', 'different']])('numeric/NM exception never relaxes %s', (grade, status) => {
    correctiveNoAward(run(gradeTarget, { title: `Batmobile AFA ${grade}`, itemDetails: { grade: '80', certificationCompany: 'AFA' } }), 'grade', status);
  });
  it('structured numeric80/NM80 aliases remain unresolved rather than title compatibility', () => {
    correctiveNoAward(run(gradeTarget, { title: 'Batmobile', itemDetails: { grade: '80', numericGrade: 'NM 80', certificationCompany: 'AFA' } }), 'grade');
  });
  it('target-side qualifier uncertainty stays complete and cannot earn Grade5', () => {
    const result = run(gradeTarget, { title: 'Batmobile AFA 80', itemDetails: { grade: '80', certificationCompany: 'AFA' } }, 'vehicle', 'Batmobile AFA 80 qualifier unknown');
    correctiveNoAward(result, 'grade');
  });
  it.each([['Batmobile', 'Batmobile'], ['Ford Mustang - Batmobile', 'Batmobile'], ['Not Batmobile; Batmobile', 'Batmobile'], ['70--Plymouth AAR Cuda', '70 Plymouth AAR Cuda']])('clean vehicle name uses real source span: %s', (title, expected) => {
    const result = run({ vehicleName: expected }, { title });
    correctiveTitleAward(result, 'vehicleName', 25, title, expected === 'Batmobile' ? 'Batmobile' : title);
  });
  it('punctuated negative vehicle span uses original offsets and never earns25', () => {
    correctiveNoAward(run({ vehicleName: '70 Plymouth AAR Cuda' }, { title: 'Ford Mustang - not a 70--Plymouth AAR Cuda' }), 'vehicleName');
  });
  it.each(['Batmobile II', 'Batmobile-2'])('real title generation %s remains a distinct identity', title => {
    correctiveNoAward(run({ vehicleName: 'Batmobile' }, { title }), 'vehicleName', 'different');
  });
  it('structured contrary vehicle identity remains strict despite a clean target phrase', () => {
    const result = run({ vehicleName: 'Batmobile' }, { title: 'Batmobile', itemDetails: { vehicleName: 'Ford Mustang' } });
    correctiveNoAward(result, 'vehicleName', 'different'); expect(row(result.output, 'vehicleName').candidateValue).toContain('Conflicted');
  });
  it.each(['Hot Wheels Treasure Hunt', 'Hot Wheels Super Treasure Hunt', 'Hot Wheels - Treasure Hunt', 'Hot Wheels Batmobile Super Treasure Hunt'])('broad family keeps genuine associated child MATCH10 with exact witness: %s', title => {
    correctiveTitleAward(run({ franchise: 'Hot Wheels' }, { title }), 'franchise', 10, title, title);
  });
  it.each(['Hot Wheels Treasure Hunt', 'Hot Wheels Super Treasure Hunt'])('specific child uses its own real affirmative span: %s', title => {
    correctiveTitleAward(run({ franchise: title }, { title }), 'franchise', 10, title, title);
  });
  it('specific TH versus explicit STH remains different0', () => {
    correctiveNoAward(run({ franchise: 'Hot Wheels Treasure Hunt' }, { title: 'Hot Wheels Super Treasure Hunt' }), 'franchise', 'different');
  });
  it.each(['Hot Wheels Batmobile', 'Hot Wheels Treasure Hunt style', 'Hot Wheels; Treasure Hunt', 'Hot Wheels | Super Treasure Hunt'])('generic/disassociated/uncertain family title %s cannot guess a known TH child', title => {
    const result = run({ franchise: 'Hot Wheels Treasure Hunt' }, { title }); correctiveNoAward(result, 'franchise');
    expect(row(result.output, 'franchise').titleDerivedStatus).toBe('unknown');
    expect(findMaterialMetadataConflicts(result.metadata, result.output).some(c => /franchise/i.test(c.field))).toBe(false);
  });
  it('another explicit family cannot lend its child span to Hot Wheels', () => {
    const title = 'Hot Wheels Matchbox Treasure Hunt', result = run({ franchise: 'Hot Wheels Treasure Hunt' }, { title });
    correctiveNoAward(result, 'franchise', 'different');
    const assessment = assessVintageToyFieldEvidence({ field: 'franchise', target: { franchise: 'Hot Wheels Treasure Hunt' }, candidate: { title }, candidateTitle: title });
    expect(assessment.titleObservations.map(o => o.value)).toEqual(['Hot Wheels', 'Matchbox']);
  });
  it('structured real TH remains compatible with generic HW title, without title highlight', () => {
    const result = run({ franchise: 'Hot Wheels Treasure Hunt' }, { title: 'Hot Wheels Batmobile', itemDetails: { franchise: 'Hot Wheels Treasure Hunt' } });
    expect(row(result.output, 'franchise')).toMatchObject({ status: 'match', titleDerivedStatus: 'unknown', rankingContribution: { awardedPoints: 10, structured: true, titleDerived: false } });
    const html = correctiveHtmlRow(result.output, 'franchise'); expect(html).toContain('bg-cyan-900/60'); expect(html).not.toContain('bg-violet-900/60');
    expect(findMaterialMetadataConflicts(result.metadata, result.output).some(c => /franchise/i.test(c.field))).toBe(false);
  });
  it('specific TH versus explicit structured generic HW remains strict', () => {
    correctiveNoAward(run({ franchise: 'Hot Wheels Treasure Hunt' }, { title: 'Batmobile', itemDetails: { franchise: 'Hot Wheels' } }), 'franchise', 'different');
  });
});
