import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('No model calls permitted'); }) }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, vintageToyVisualScore, withMetadataFieldComparisons, buildDeclaredIdentityReviews } from './testAiVisualSourceFilter';

const subtypeCases = [
  ['action_figure', 'toyName', 'Bumblebee', { toyName: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers', year: '1985', packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes' }, 25],
  ['board_game', 'gamePuzzleName', 'Monopoly', { gamePuzzleName: 'Monopoly', publisherBrand: 'Parker Brothers', year: '1965', complete: 'Yes', numberOfPieces: '100', instructionsIncluded: 'Yes', boxIncluded: 'Yes' }, 20],
  ['electronic_toy', 'toyName', 'Speak & Spell', { toyName: 'Speak & Spell', brand: 'Texas Instruments', year: '1978', tested: 'Yes', workingCondition: 'Working', batteryCompartmentCondition: 'Clean', soundWorks: 'Yes', lightsWork: 'Yes' }, 20],
  ['lego_set', 'setNumber', '6285', { setNumber: '6285', theme: 'Pirates', complete: 'Yes', packagingType: 'Boxed', releaseYear: '1989', pieceCount: '592', minifiguresIncluded: 'Yes', retiredStatus: 'Retired' }, 25],
  ['model_kit', 'modelKitName', 'P-51 Mustang', { modelKitName: 'P-51 Mustang', brand: 'Monogram', scale: '1:48', builtOrUnbuilt: 'Unbuilt', complete: 'Yes', instructionsIncluded: 'Yes', year: '1980' }, 20],
  ['playset', 'playsetName', 'Ewok Village', { playsetName: 'Ewok Village', brand: 'Kenner', franchise: 'Star Wars', year: '1983', complete: 'Yes', missingPieces: 'No', originalBoxIncluded: 'Yes' }, 20],
  ['plush', 'toyName', 'Mickey Mouse', { toyName: 'Mickey Mouse', brand: 'Steiff', franchise: 'Disney', year: '1932', tagsAttached: 'Yes', condition: 'Mint' }, 25],
  ['vehicle', 'vehicleName', 'Batmobile', { vehicleName: 'Batmobile', brand: 'Corgi', franchise: 'Batman', year: '1966', vehicleType: 'die-cast', packagingType: 'Boxed', workingFeatures: 'Yes' }, 25],
] as const;
function target(itemType: string, details: Record<string, unknown>, title = 'Bumblebee') {
  return buildVisualTargetMetadata({ title, category: 'vintage_toys', itemType, fullItemDetails: details });
}
function scored(metadata: string, listing: Record<string, any>) {
  const score = vintageToyVisualScore(listing, metadata);
  return { score, listing: { ...listing, metadataMatchScore: score.score, metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown, metadataScoreAwards: score.awards } };
}
function row(rows: ReturnType<typeof buildMetadataFieldComparisons>, key: string) {
  return rows.find(value => value.fieldKey === key);
}
function accounting(rows: ReturnType<typeof buildMetadataFieldComparisons>, expected: number) {
  expect(rows.reduce((sum, r) => sum + Number(r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(rows.reduce((sum, r) => sum + Number(r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(expected);
  for (const r of rows) expect(Number(r.rankingContribution?.awardedPoints ?? 0), r.fieldKey).toBeLessThanOrEqual(Number(r.rankingContribution?.potentialPoints ?? 0));
  expect(new Set(rows.map(r => r.fieldKey)).size).toBe(rows.length);
}
function render(listing: any) { return renderToStaticMarkup(createElement(MetadataComparisonTable, { listing })); }

const screenshotTarget = target('action_figure', { toyName: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers', year: '1985', packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' });
const screenshotCandidate = { title: 'Hasbro Transformers Bumblebee 1984 Carded AFA 80', itemDetails: { character: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers', grade: '80', yearManufactured: '1984', condition: 'New' } };

describe('Vintage Toy scoring component row alignment', () => {
  it('puts the existing 25-point award on the populated Toy Name row and includes Carded completeness in the actual 85 score', () => {
    const input = scored(screenshotTarget, screenshotCandidate);
    expect(input.score.score).toBe(85);
    for (const rows of [buildMetadataFieldComparisons(screenshotTarget, input.listing), withMetadataFieldComparisons(screenshotTarget, input.listing).metadataFieldComparisons]) {
      accounting(rows, 85);
      expect(row(rows, 'toyName')).toMatchObject({ targetValue: 'Bumblebee', candidateValue: 'Bumblebee', status: 'match', scoreComponent: 'toyNameCharacter', rankingContribution: { potentialPoints: 25, awardedPoints: 25, structured: true } });
      expect(row(rows, 'toyNameCharacter')).toBeUndefined();
      expect(row(rows, 'year')).toMatchObject({ targetValue: '1985', rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
      expect(row(rows, 'complete')).toMatchObject({ targetValue: 'Yes', candidateValue: 'Unknown', titleDerivedValue: 'Yes (inferred from title)', rankingContribution: { potentialPoints: 10, awardedPoints: 10, titleDerived: true } });
      expect(row(rows, 'packagingType')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
    }
    const output = withMetadataFieldComparisons(screenshotTarget, input.listing);
    const html = render(output);
    expect(html).toContain('potential 100/100');
    expect(html).toContain('data-ranking-score-total="true">85<');
    const nameHtml = html.match(/<tr\b[^>]*>[\s\S]*?Toy Name[\s\S]*?<\/tr>/)?.[0] ?? '';
    expect(nameHtml).toContain('Bumblebee');
    expect(html).not.toContain('Toy name or character');
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    expect(buildDeclaredIdentityReviews([screenshotCandidate], screenshotTarget).length).toBeGreaterThan(0); // year policy is not repaired here
  });

  it('does not report a character difference when Unknown structured metadata is confirmed by the title', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Shredder', brand: 'Playmates', franchise: 'TMNT' }, '1988 TMNT Shredder');
    const candidate = { title: '1988 TMNT Shredder UNPUNCHED Carded MOC Playmates', toyNameCharacter: 'Unknown' };
    const input = scored(metadata, candidate);
    const projected = withMetadataFieldComparisons(metadata, input.listing);
    const name = row(projected.metadataFieldComparisons, 'toyName');

    expect(name).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Shredder (detected in title)', status: 'match' });
    expect(buildDeclaredIdentityReviews([candidate], metadata).some(review => /toy name or character differs/i.test(review.rationale))).toBe(false);
  });

  it('routes a matching title-derived Darth Vader MOC listing as Carded evidence rather than a character conflict', () => {
    const metadata = target('action_figure', {
      toyNameCharacter: 'Darth Vader', brand: 'Kenner', franchise: 'Star Wars', year: '1977',
      packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes',
    }, 'Darth Vader');
    const candidate = {
      title: 'Vintage 1977 Kenner STAR WARS 12 Back-B DARTH VADER - MOC New Scaled w/Case',
      itemDetails: { toyNameCharacter: 'Unknown', brand: 'Unknown', franchise: 'Unknown', packagingType: 'Unknown' },
    };
    const input = scored(metadata, candidate);
    const output = withMetadataFieldComparisons(metadata, input.listing);
    const name = row(output.metadataFieldComparisons, 'toyName');
    const packaging = row(output.metadataFieldComparisons, 'packagingType');

    expect(input.score.score).toBeGreaterThanOrEqual(80);
    expect(name).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Darth Vader (detected in title)', status: 'match' });
    expect(packaging).toMatchObject({ targetValue: 'Carded', titleDerivedValue: 'MOC (detected in title)', status: 'match', rankingContribution: { awardedPoints: 10 } });
    expect(buildDeclaredIdentityReviews([candidate], metadata).some(review => /toy name or character differs/i.test(review.rationale))).toBe(false);
  });

  it('keeps an explicit contrary structured character as a real conflict', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Shredder' }, '1988 TMNT Shredder');
    const candidate = { title: '1988 TMNT Shredder Carded', itemDetails: { toyNameCharacter: 'Skeletor' } };
    const reviews = buildDeclaredIdentityReviews([candidate], metadata);
    expect(reviews.some(review => /toy name or character differs/i.test(review.rationale))).toBe(true);
  });

  it.each(subtypeCases)('projects all existing components and actual identity values for %s', (type, nameKey, name, details, points) => {
    const metadata = target(type, { ...details, isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' }, name);
    const input = scored(metadata, { title: name, itemDetails: { ...details, isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' } });
    for (const rows of [buildMetadataFieldComparisons(metadata, input.listing), withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons]) {
      accounting(rows, input.score.score);
      expect(row(rows, nameKey)).toMatchObject({ targetValue: name, candidateValue: name, status: 'match', rankingContribution: { potentialPoints: points, awardedPoints: points } });
    }
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    expect(output.metadataMatchScore).toBe(input.score.score);
    expect(render(output)).toContain('potential 100/100');
  });

  it('uses the revised plush allocation and does not score cleanliness or Is Graded', () => {
    const metadata = target('plush', {
      toyName: 'Donkey Kong', brand: 'Nintendo', franchise: 'Nintendo', year: '1998',
      tagsAttached: 'Yes', condition: 'Mint', cleanlinessOdorNotes: 'Clean',
      isGraded: 'Yes', certificationCompany: 'AFA', grade: '7.5',
    }, 'Donkey Kong');
    const input = scored(metadata, { title: 'Nintendo Donkey Kong Plush 1998 AFA 7.5', itemDetails: {
      toyName: 'Donkey Kong', brand: 'Nintendo', franchise: 'Nintendo', year: '1998',
      tagsAttached: 'Yes', condition: 'Mint', cleanlinessOdorNotes: 'Clean',
      isGraded: 'Yes', certificationCompany: 'AFA', grade: '7.5',
    } });
    expect(input.score.score).toBe(95);
    expect(input.score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['toyNameCharacter', 25], ['brand', 15], ['franchise', 10], ['year', 5],
      ['tagsAttached', 10], ['condition', 10], ['gradingCompany', 10], ['grade', 10],
    ]);
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    expect(row(rows, 'tagsAttached')).toMatchObject({ rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
    expect(row(rows, 'condition')).toMatchObject({ rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
    expect(row(rows, 'certificationCompany')).toMatchObject({ rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
    expect(row(rows, 'grade')).toMatchObject({ rankingContribution: { potentialPoints: 10, awardedPoints: 10 } });
    expect(row(rows, 'cleanlinessOdorNotes')).toMatchObject({ rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
    expect(row(rows, 'isGraded')).toMatchObject({ rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
    accounting(rows, 95);
  });

  it.each(subtypeCases)('retains missing evidence honestly with full potential for %s', (type, _key, name, details) => {
    const metadata = target(type, { ...details, isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' }, name);
    const input = scored(metadata, { title: 'Unrelated listing' });
    accounting(withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons, input.score.score);
  });

  it.each(subtypeCases)('shows the existing raw grading pool once for %s', (type, _key, name, details) => {
    const metadata = target(type, { ...details, isGraded: 'No' }, name);
    const input = scored(metadata, { title: name, itemDetails: { ...details, isGraded: 'No' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    accounting(output.metadataFieldComparisons, input.score.score);
    const rawPool = type === 'plush' ? 20 : 10;
    expect(row(output.metadataFieldComparisons, 'isGraded')?.rankingContribution).toMatchObject({ potentialPoints: rawPool, awardedPoints: rawPool });
    expect(row(output.metadataFieldComparisons, 'grade')?.rankingContribution?.potentialPoints).toBe(0);
    expect(row(output.metadataFieldComparisons, 'certificationCompany')?.rankingContribution?.potentialPoints).toBe(0);
  });

  it('consolidates equivalent Toy Name/Character aliases without counting the 25 points twice', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', toyNameCharacter: 'Bumblebee', character: 'Bumblebee' });
    const input = scored(metadata, { title: 'Bumblebee', itemDetails: { toyName: 'Bumblebee', toyNameCharacter: 'Bumblebee', character: 'Bumblebee' } });
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    accounting(rows, input.score.score);
    expect(rows.filter(r => r.scoreComponent === 'toyNameCharacter')).toHaveLength(1);
  });

  it('keeps contrary identity aliases visible even if the unchanged scorer awarded its preferred alias', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee' });
    const input = scored(metadata, { title: 'Bumblebee', itemDetails: { toyNameCharacter: 'Bumblebee', character: 'Optimus Prime' } });
    expect(input.score.score).toBe(25);
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    expect(row(rows, 'toyName')?.candidateValue).toContain('Optimus Prime');
    expect(row(rows, 'toyName')?.status).toBe('different');
    expect(row(rows, 'toyName')?.rankingContribution?.structured).toBe(false);
    accounting(rows, 25);
    const nameResult = render({ metadataFieldComparisons: [row(rows, 'toyName')] });
    expect(nameResult).toContain('different');
    expect(nameResult).not.toMatch(/>match</);
  });

  it('does not label unknown composite Sound/Light values as structured just because a child earned 5 points', () => {
    const metadata = target('electronic_toy', { toyName: 'Speak & Spell', soundWorks: 'Yes', lightsWork: 'No' }, 'Speak & Spell');
    const input = scored(metadata, { title: 'Speak & Spell', itemDetails: { soundWorks: 'Yes', lightsWork: 'No' } });
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    accounting(rows, input.score.score);
    const composite = row(rows, 'soundOrLights');
    expect(composite?.targetValue).toContain('Sound');
    expect(composite?.candidateValue).toContain('Yes');
    expect(composite?.rankingContribution).toMatchObject({ potentialPoints: 5, awardedPoints: 5 });
    expect(rows.filter(r => r.rankingContribution?.awardedPoints === 5 && (r.rankingContribution?.awards ?? []).some(a => a.field === 'soundOrLights'))).toHaveLength(1);
  });

  it('does not invent a title or structured source for a legacy combined award', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee' });
    const input = scored(metadata, { title: 'Bumblebee' });
    expect(input.score.awards[0]).toMatchObject({ source: 'combined' });
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    expect(row(rows, 'toyName')).toMatchObject({ targetValue: 'Bumblebee', candidateValue: 'Unknown', titleDerivedValue: 'Bumblebee (detected in title)', rankingContribution: { awardedPoints: 25, structured: false, titleDerived: false } });
  });

  it('rebuilds a stale split table without inventing new awards or modifying other authority fields', () => {
    const input = scored(screenshotTarget, screenshotCandidate);
    const oldRows = [{ fieldKey: 'toyName', targetField: 'Toy Name', candidateField: 'Toy Name', targetValue: 'Bumblebee', candidateValue: 'Unknown', titleDerivedValue: 'Bumblebee (detected in title)', status: 'match' as const, titleDerivedStatus: 'match' as const }, { fieldKey: 'toyNameCharacter', targetField: 'Toy name or character', candidateField: 'Toy name or character', targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' as const, titleDerivedStatus: 'unknown' as const }];
    const listing = { ...input.listing, metadataFieldComparisons: oldRows, metadataMatchRank: 7, canonicalSourceProof: 'unchanged-proof', visualReviewStatus: 'not_reviewed', evidenceDisposition: 'pre_vision_excluded' };
    const before = structuredClone(listing);
    const output = withMetadataFieldComparisons(screenshotTarget, listing);
    accounting(output.metadataFieldComparisons, 85);
    expect(row(output.metadataFieldComparisons, 'toyNameCharacter')).toBeUndefined();
    for (const key of Object.keys(listing).filter(k => k !== 'metadataFieldComparisons')) expect(output[key as keyof typeof output]).toEqual(listing[key as keyof typeof listing]);
    expect(listing).toEqual(before);
    expect(withMetadataFieldComparisons(screenshotTarget, output)).toEqual(output);
  });

  it('retains all model rows and the raw pool under the existing 40-row cap', () => {
    const extras = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`other${i}`, `value${i}`]));
    const metadata = target('action_figure', { ...extras, toyName: 'Bumblebee', isGraded: 'No' });
    const input = scored(metadata, { title: 'Bumblebee Raw' });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(output.metadataFieldComparisons.length).toBeLessThanOrEqual(40);
    accounting(output.metadataFieldComparisons, input.score.score);
    expect(row(output.metadataFieldComparisons, 'isGraded')?.rankingContribution?.potentialPoints).toBe(10);
  });

  it('leaves unknown subtype and collection/lot outside the active toy model', () => {
    for (const itemType of ['unrecognized', 'collection_lot']) {
      const metadata = target(itemType, { toyName: 'Bumblebee', year: '1984' });
      expect(vintageToyVisualScore({ title: 'Bumblebee' }, metadata).score).toBe(0);
      const rows = withMetadataFieldComparisons(metadata, { title: 'Bumblebee' }).metadataFieldComparisons;
      expect(rows.some(r => r.scoreComponent)).toBe(false);
    }
  });

  it.each(['action_figure___doll', 'doll', 'board_game___puzzle', 'puzzle', 'lego', 'model___kit', 'plush___stuffed_toy'])('uses the unchanged semantic subtype resolution for %s', (type) => {
    const rows = buildMetadataFieldComparisons(target(type, {}), { title: 'Unrelated' });
    accounting(rows, 0);
  });

  it.each([{ title: 'Unknown listing' }, { title: 'AFA 80', itemDetails: { isGraded: 'Yes' } }, { title: 'Raw AFA 80', itemDetails: { isGraded: 'No', grade: '80', certificationCompany: 'AFA' } }])('keeps raw potential even when candidate is not a confirmed raw match %#', (candidate) => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'No' });
    const input = scored(metadata, candidate);
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    accounting(rows, input.score.score);
    expect(row(rows, 'isGraded')?.rankingContribution).toMatchObject({ potentialPoints: 10, awardedPoints: 0 });
  });

  it.each([
    [{ soundWorks: 'Yes', lightsWork: 'Yes' }, 'Robot', 'soundWorks'],
    [{ soundWorks: 'No', lightsWork: 'Yes' }, 'Robot', 'lightsWork'],
    [{ soundWorks: 'No' }, 'Robot lights work', 'lightsWork'],
    [{ soundWorks: 'No', lightsWork: 'No' }, 'Robot', null],
  ])('keeps the original selected sound/light branch and one numeric owner %#', (details, title, selected) => {
    const metadata = target('electronic_toy', { toyName: 'Robot', soundWorks: 'Yes', lightsWork: 'Yes' }, 'Robot');
    const input = scored(metadata, { title, itemDetails: details });
    const award = input.score.awards.find(a => a.field === 'soundOrLights');
    if (selected) expect(award?.evidence?.[0].field).toBe(selected); else expect(award).toBeUndefined();
    const output = withMetadataFieldComparisons(metadata, { ...input.listing, metadataFieldComparisons: [{ fieldKey: 'lightsWork', targetField: 'Lights Work', candidateField: 'Lights Work', targetValue: 'Yes', candidateValue: 'Yes', titleDerivedValue: 'Unknown', status: 'match', titleDerivedStatus: 'unknown' }] });
    accounting(output.metadataFieldComparisons, input.score.score);
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    expect(row(output.metadataFieldComparisons, 'soundOrLights')?.rankingContribution?.awardedPoints).toBe(selected ? 5 : 0);
    expect(row(output.metadataFieldComparisons, 'lightsWork')?.rankingContribution?.awardedPoints).toBe(0);
  });

  it('does not promote a target LEGO numberOfPieces into the scorer-only pieceCount value', () => {
    const metadata = target('lego', { setNumber: '6285', numberOfPieces: '592' }, 'LEGO Pirates');
    const input = scored(metadata, { title: 'LEGO Pirates', itemDetails: { setNumber: '6285', pieceCount: '592' } });
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    accounting(rows, input.score.score);
    expect(row(rows, 'pieceCount')).toMatchObject({ targetValue: 'Unknown', candidateValue: '592', rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
  });

  it.each(['model_kit', 'playset'])('keeps a title-only identity hint distinct from combined scoring provenance for %s', (type) => {
    const key = type === 'model_kit' ? 'modelKitName' : 'playsetName';
    const metadata = target(type, { [key]: 'Example Name' }, 'Example Name');
    const input = scored(metadata, { title: 'Example Name' });
    const rows = withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons;
    expect(row(rows, key)).toMatchObject({ targetValue: 'Example Name', candidateValue: 'Unknown', titleDerivedValue: 'Example Name (detected in title)', rankingContribution: { awardedPoints: 20, structured: false, titleDerived: false } });
    accounting(rows, input.score.score);
  });

  it('labels a missing stored-name target fallback without writing it to raw metadata', () => {
    const metadata = target('action_figure', {}, 'Bumblebee');
    const candidate = { title: 'Bumblebee' };
    const input = scored(metadata, candidate);
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(row(output.metadataFieldComparisons, 'toyName')).toMatchObject({ targetValue: 'Bumblebee', scoreExplanation: expect.stringContaining('listing-title fallback') });
    expect(candidate).toEqual({ title: 'Bumblebee' });
    accounting(output.metadataFieldComparisons, input.score.score);
  });

  it('maps the existing vehicle type alias to its populated 15-point component', () => {
    const metadata = target('vehicle', { vehicleName: 'Batmobile', type: 'die-cast' }, 'Batmobile');
    const input = scored(metadata, { title: 'Batmobile', itemDetails: { vehicleName: 'Batmobile', type: 'die-cast' } });
    expect(input.score.awards.find(a => a.field === 'vehicleType')?.awardedPoints).toBe(15);
    const output = withMetadataFieldComparisons(metadata, input.listing);
    accounting(output.metadataFieldComparisons, input.score.score);
    expect(row(output.metadataFieldComparisons, 'vehicleType')).toMatchObject({ targetValue: 'die-cast', candidateValue: 'die-cast', status: 'match', rankingContribution: { potentialPoints: 15, awardedPoints: 15 } });
    expect(row(output.metadataFieldComparisons, 'type')).toBeUndefined();
  });

  it.each(['numericGrade', 'professionalGrade', 'finalGrade'])('preserves contrary candidate %s instead of dropping it behind Grade', (alias) => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' });
    const input = scored(metadata, { title: 'Bumblebee AFA 80', itemDetails: { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', [alias]: '90', certificationCompany: 'AFA' } });
    const before = structuredClone(input.listing);
    const output = withMetadataFieldComparisons(metadata, input.listing);
    accounting(output.metadataFieldComparisons, input.score.score);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ candidateValue: expect.stringContaining(`${alias}=90`), status: 'different', rankingContribution: { structured: false } });
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    expect(input.listing).toEqual(before);
  });

  it.each(['gradingCompany', 'grader'])('preserves contrary candidate %s alongside Certification Company', (alias) => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' });
    const input = scored(metadata, { title: 'Bumblebee AFA 80', itemDetails: { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA', [alias]: 'CAS' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    accounting(output.metadataFieldComparisons, input.score.score);
    expect(row(output.metadataFieldComparisons, 'certificationCompany')).toMatchObject({ candidateValue: expect.stringContaining(`${alias}=CAS`), status: 'different', rankingContribution: { structured: false } });
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
  });

  it('preserves contrary top-level candidate grading facts beside detailed aliases', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' });
    const input = scored(metadata, { title: 'Bumblebee', grade: '90', certificationCompany: 'CAS', itemDetails: { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ candidateValue: expect.stringContaining('90'), status: 'different', rankingContribution: { structured: false } });
    expect(row(output.metadataFieldComparisons, 'certificationCompany')).toMatchObject({ candidateValue: expect.stringContaining('CAS'), status: 'different', rankingContribution: { structured: false } });
    accounting(output.metadataFieldComparisons, input.score.score);
  });

  it('keeps conflicting target grading aliases visible without changing target or scorer', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', numericGrade: '90', certificationCompany: 'AFA', gradingCompany: 'CAS' });
    const input = scored(metadata, { title: 'Bumblebee AFA 80', itemDetails: { toyName: 'Bumblebee', grade: '80', certificationCompany: 'AFA' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ targetValue: expect.stringContaining('90'), status: 'different' });
    expect(row(output.metadataFieldComparisons, 'certificationCompany')).toMatchObject({ targetValue: expect.stringContaining('CAS'), status: 'different' });
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    accounting(output.metadataFieldComparisons, input.score.score);
  });

  it('uses the Goldin title grade when structured grade 198 is invalid transport metadata', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Snake Eyes', brand: 'Hasbro', franchise: 'GI Joe', isGraded: 'Yes', grade: '90', certificationCompany: 'AFA' }, 'Snake Eyes');
    const candidate = { title: '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure (34-Back) - AFA NM+/MT 90', itemDetails: { toyNameCharacter: 'Snake Eyes', brand: 'Hasbro', franchise: 'GI Joe', isGraded: 'Yes', grade: '198', certificationCompany: 'AFA' } };
    const input = scored(metadata, candidate);
    const output = withMetadataFieldComparisons(metadata, input.listing);
    const grade = row(output.metadataFieldComparisons, 'grade');
    expect(input.score.awards.find(award => award.field === 'grade')?.awardedPoints).toBeGreaterThan(0);
    expect(grade).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: '90 (detected in title)', status: 'match' });
    expect(grade?.candidateValue).not.toContain('198');
    expect(output.metadataMatchReasons).toContain('grade');
  });

  it('keeps a valid structured 80 versus title 90 as a real conflict', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Snake Eyes', isGraded: 'Yes', grade: '90', certificationCompany: 'AFA' }, 'Snake Eyes');
    const candidate = { title: 'Snake Eyes AFA NM+/MT 90', itemDetails: { toyNameCharacter: 'Snake Eyes', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' } };
    const output = withMetadataFieldComparisons(metadata, scored(metadata, candidate).listing);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ candidateValue: expect.stringContaining('grade=80'), titleDerivedValue: '90 (detected in title)', status: 'different' });
  });

  it('does not confirm an invalid structured grade when the title has no valid grade', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Snake Eyes', isGraded: 'Yes', grade: '90', certificationCompany: 'AFA' }, 'Snake Eyes');
    const candidate = { title: '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure', itemDetails: { toyNameCharacter: 'Snake Eyes', isGraded: 'Yes', grade: '198' } };
    const output = withMetadataFieldComparisons(metadata, scored(metadata, candidate).listing);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' });
    expect(output.metadataScoreAwards?.some(award => award.field === 'grade')).toBe(false);
  });

  it('consolidates equivalent grading aliases and retains real selected structured highlights', () => {
    const metadata = target('action_figure', { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA' });
    const input = scored(metadata, { title: 'Bumblebee', itemDetails: { toyName: 'Bumblebee', isGraded: 'Yes', grade: '80', numericGrade: '80.0', certificationCompany: 'AFA', gradingCompany: 'AFA' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    expect(row(output.metadataFieldComparisons, 'grade')).toMatchObject({ candidateValue: '80', status: 'match', rankingContribution: { structured: true } });
    expect(row(output.metadataFieldComparisons, 'certificationCompany')).toMatchObject({ candidateValue: 'AFA', status: 'match', rankingContribution: { structured: true } });
    accounting(output.metadataFieldComparisons, input.score.score);
  });

  it('highlights an actual LEGO number-only structured witness on Set Number without rewriting evidence', () => {
    const metadata = target('lego_set', { setNumber: '6285' }, 'LEGO');
    const input = scored(metadata, { title: 'LEGO', itemDetails: { number: '6285' } });
    const output = withMetadataFieldComparisons(metadata, input.listing);
    const component = row(output.metadataFieldComparisons, 'setNumber');
    expect(component).toMatchObject({ targetValue: '6285', candidateValue: '6285', rankingContribution: { awardedPoints: 25, structured: true, titleDerived: false } });
    expect(component?.rankingContribution?.awards?.[0]?.evidence).toEqual([{ field: 'number', source: 'structured', value: '6285' }]);
    expect(render({ metadataFieldComparisons: [component] }).match(/<tbody>[\s\S]*?<\/tbody>/)?.[0]).toContain('ring-cyan-400/60');
    expect(output.metadataScoreAwards).toEqual(input.score.awards);
    accounting(output.metadataFieldComparisons, input.score.score);
  });

  it('does not highlight a stale LEGO alias witness that differs from the displayed number', () => {
    const metadata = target('lego_set', { setNumber: '6285' }, 'LEGO');
    const input = scored(metadata, { title: 'LEGO', itemDetails: { number: '6285' } });
    const output = withMetadataFieldComparisons(metadata, { ...input.listing, itemDetails: { number: '6286' } });
    expect(row(output.metadataFieldComparisons, 'setNumber')).toMatchObject({ candidateValue: '6286', status: 'different', rankingContribution: { awardedPoints: 0, structured: false } });
    expect(output.metadataScoreAwards).toEqual([]);
    expect(output.metadataMatchScore).toBe(0);
    accounting(output.metadataFieldComparisons, 0);
  });
  it('hard-excludes only when target and candidate model numbers are both present and differ', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Bumblebee', modelNumber: 'XK-204' }, 'Bumblebee');
    const matching = { title: 'Bumblebee Model # XK-204' };
    const differing = { title: 'Bumblebee Model Number XK-205' };
    const missingCandidate = { title: 'Bumblebee Carded' };
    const missingTarget = target('action_figure', { toyNameCharacter: 'Bumblebee' }, 'Bumblebee');
    expect(buildDeclaredIdentityReviews([matching], metadata).some(review => /model \/ item number differs/i.test(review.rationale))).toBe(false);
    expect(buildDeclaredIdentityReviews([differing], metadata).some(review => /model \/ item number differs/i.test(review.rationale))).toBe(true);
    expect(buildDeclaredIdentityReviews([missingCandidate], metadata).some(review => /model \/ item number differs/i.test(review.rationale))).toBe(false);
    expect(buildDeclaredIdentityReviews([differing], missingTarget).some(review => /model \/ item number differs/i.test(review.rationale))).toBe(false);
  });

  it('awards exactly 5 points for a matching model number parsed from a labeled title', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Bumblebee', modelNumber: 'XK-204' }, 'Bumblebee');
    const input = scored(metadata, { title: 'Bumblebee Model # XK-204' });
    expect(input.score.awards.find(award => award.field === 'modelNumber')?.awardedPoints).toBe(5);
    expect(row(withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons, 'modelNumber')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 5, awardedPoints: 5 } });
  });

  it('parses an unlabeled numeric model number without treating the title year as the model', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Bumblebee', modelNumber: '4853' }, 'Bumblebee');
    const input = scored(metadata, { title: 'Vintage 1979 Bumblebee 4853 Carded' });
    expect(input.score.awards.find(award => award.field === 'modelNumber')?.awardedPoints).toBe(5);
  });

  it('awards exactly 5 points for Accessories Included', () => {
    const metadata = target('action_figure', { toyNameCharacter: 'Bumblebee', accessoriesIncluded: 'Yes' }, 'Bumblebee');
    const input = scored(metadata, { title: 'Bumblebee with accessories' });
    expect(input.score.awards.find(award => award.field === 'accessoriesIncluded')?.awardedPoints).toBe(5);
    expect(row(withMetadataFieldComparisons(metadata, input.listing).metadataFieldComparisons, 'accessoriesIncluded')).toMatchObject({ rankingContribution: { potentialPoints: 5, awardedPoints: 5 } });
  });

});
