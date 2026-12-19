import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { assessSportsCardRookie, assessSportsCardRookieFromTitle } from '../shared/testAiSportsCardRookieEvidence';
import { EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { annotatePreVisualComparableScores, buildVisualTargetMetadata, sportsCardSingleVisualScore, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';

const TITLE = 'Upper Deck 2024-25 Series 2 Young Guns #451 Macklin Celebrini RC Sharks';
const DETAILS = { year: '2024', sport: 'Hockey', manufacturer: 'Upper Deck', player: 'Macklin Celebrini', cardNumber: '451' };
function target(patch: Record<string, unknown> = {}) {
  return buildVisualTargetMetadata({ title: '2024 Upper Deck Macklin Celebrini #451', category: 'sports_cards', itemType: 'single_card',
    fullItemDetails: { ...DETAILS, rookieCard: 'yes', isGraded: 'no', autograph: 'no', serialNumbered: 'no', ...patch } });
}
function candidate(patch: Record<string, unknown> = {}): Record<string, any> {
  return { sourceId: 'the_card_api', title: TITLE, itemDetails: { ...DETAILS, features: 'Rookie' }, price: null,
    visualReviewFinalDecision: 'inconclusive', visualRequirement: 'required', sourceEvidence: { sentinel: 'original' }, ...patch };
}
function project(row = candidate(), metadata = target()): any {
  return withMetadataFieldComparisons(metadata, annotatePreVisualComparableScores([row], metadata)[0]);
}
function rookieRow(output: any): any { return output.metadataFieldComparisons.find((row: any) => row.fieldKey === 'rookieCard'); }

const titleCases: Array<[string, string]> = [
  [TITLE, 'yes'], ['Celebrini (rc)', 'yes'], ['Celebrini: RC!', 'yes'], ['Celebrini Rookie Card', 'yes'],
  ['Celebrini Rookie', 'yes'], ['Celebrini non-RC', 'no'], ['Celebrini nonRC', 'no'], ['Celebrini not a rookie', 'no'],
  ['Celebrini no RC', 'no'], ['Celebrini without a rookie card', 'no'], ['Celebrini', 'unknown'],
  ['RACING ARCHIVE MERCURY RC123', 'unknown'], ['Celebrini RC?', 'unknown'], ['Celebrini maybe RC', 'unknown'],
  ['Celebrini not sure if rookie', 'unknown'], ['Celebrini RC non-rookie', 'conflicted'],
  ['Celebrini not a true rookie', 'no'], ['Celebrini not yet a rookie', 'no'], ['Celebrini no longer a rookie', 'no'],
  ['Celebrini not an actual RC', 'no'], ['Celebrini could be RC', 'unknown'], ['Celebrini RC (maybe)', 'unknown'],
  ['Celebrini RC - uncertain', 'unknown'], ['Celebrini RC-style', 'unknown'], ['Celebrini rookie-like', 'unknown'],
  ['Celebrini possibly not RC', 'unknown'], ['Celebrini maybe non-rookie', 'unknown'], ['Celebrini RC-123', 'unknown'],
];
describe('Sports Card rookie evidence is bounded and field-specific', () => {
  it.each(titleCases)('%s resolves %s', (title, expected) => expect(assessSportsCardRookieFromTitle(title).state).toBe(expected));
  it('does not turn unrelated No/autograph/serial/base text into rookie mismatch', () => {
    const output = project(candidate({ itemDetails: { ...DETAILS, isGraded: 'no', autograph: 'no', serialNumbered: 'no', parallel: 'Base' } }));
    expect(rookieRow(output)).toMatchObject({ candidateValue: 'Yes', status: 'match', rankingContribution: { awardedPoints: 3 } });
  });
  it.each([
    { rookieCard: false }, { details: { rookieStatus: 'no' } }, { itemSpecifics: [{ name: 'Rookie Card', value: 'No' }] },
    { normalizedStructuredMetadata: { rookieCard: 'yes' }, itemDetails: { rookieStatus: 'no' } },
    { raw: { itemDetails: { rookieCard: 'no' } } }, { fullItemDetails: JSON.stringify({ rookieCard: ['yes', 'no'] }) },
  ])('keeps opposing original aliases and wrappers conflicting: %j', original => {
    const input = { title: TITLE, ...original }, before = JSON.stringify(input);
    expect(assessSportsCardRookie(input).state).toBe('conflicted');
    expect(JSON.stringify(input)).toBe(before);
    const output = project(candidate(original));
    expect(rookieRow(output)).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
    expect(output.metadataScoreAwards.filter((award: any) => award.field === 'rookieStatus')).toEqual([]);
  });
  it('keeps missing, uncertain structured values and truncation unknown', () => {
    expect(assessSportsCardRookie({ title: 'Celebrini' }).state).toBe('unknown');
    expect(assessSportsCardRookie({ title: TITLE, rookieCard: 'possibly' }).state).toBe('unknown');
    expect(assessSportsCardRookieFromTitle('RC ' + 'x'.repeat(20000)).state).toBe('unknown');
    expect(assessSportsCardRookie({ title: TITLE, itemDetails: { rookieCard: 'Unknown' } }).state).toBe('yes');
  });
});

describe('actual single-card scorer, DTO and rendered Rookie Card row agree', () => {
  it('reproduces the reported 70 to 73 correction with one three-point title award and no manufactured source facts', () => {
    const original = candidate(), before = JSON.stringify(original), metadata = target();
    const output = project(original, metadata), row = rookieRow(output);
    expect(output.metadataMatchScore).toBe(73);
    expect(sportsCardSingleVisualScore(candidate({ title: TITLE.replace(' RC ', ' '), itemDetails: DETAILS }), metadata).score).toBe(70);
    expect(row).toMatchObject({ targetValue: 'yes', candidateValue: 'Yes', status: 'match', titleDerivedValue: 'Yes (inferred from title)',
      titleDerivedStatus: 'match', scoreComponent: 'rookieStatus', rankingContribution: { awardedPoints: 3, potentialPoints: 3, structured: false, titleDerived: true } });
    expect(row.rankingContribution.awards).toEqual([{ field: 'rookieStatus', source: 'title', awardedPoints: 3,
      evidence: [{ field: 'rookieCard', source: 'title', value: 'RC' }] }]);
    expect(output.metadataFieldComparisons.filter((value: any) => /rookie/i.test(value.fieldKey))).toHaveLength(1);
    expect(output.metadataFieldComparisons.reduce((sum: number, value: any) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(output.metadataMatchScore);
    const rowHtml = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: { ...output, metadataFieldComparisons: [row] } }));
    const body = rowHtml.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
    const cells = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1]);
    expect(cells).toHaveLength(8); expect(cells[3].replace(/<[^>]+>/g, '')).toBe('YesSource: title'); expect(cells[4]).toContain('Yes (inferred from title)'); expect(cells[7]).toBe('match');
    expect(rowHtml).not.toContain('Original rookie witnesses'); expect(JSON.stringify(original)).toBe(before);
    expect(output).toMatchObject({ price: null, visualReviewFinalDecision: 'inconclusive', visualRequirement: 'required', sourceEvidence: { sentinel: 'original' } });
    expect(output).not.toHaveProperty('rookieCard'); expect(output.itemDetails).not.toHaveProperty('rookieCard');
    expect(output.identityApproval).toBeUndefined();
    expect(currentMarketContextAdmission({ ...output, saleStatus: 'active', priceBasis: 'asking' }).eligible).toBe(false);
  });
  it.each(['the_card_api', 'ebay', 'sold_comps', 'mercari', 'goldin', 'hakes', 'cardsight_ai'])('uses the same correction for %s without source-specific assumptions', sourceId => {
    expect(rookieRow(project(candidate({ sourceId })))).toMatchObject({ candidateValue: 'Yes', status: 'match', rankingContribution: { awardedPoints: 3 } });
  });
  it.each(['itemTitle', 'listingTitle', 'normalizedListingTitle'])('normalizes %s title evidence before projection', field => {
    expect(rookieRow(project(candidate({ title: undefined, [field]: TITLE })))).toMatchObject({ candidateValue: 'Yes', status: 'match' });
  });
  it('retains original No and conflicting target aliases, without borrowing a positive title award', () => {
    const row = rookieRow(project(candidate({ itemDetails: { ...DETAILS, rookieCard: 'no' } })));
    expect(row).toMatchObject({ candidateValue: 'no', status: 'different', titleDerivedValue: 'Yes (inferred from title)', rankingContribution: { awardedPoints: 0 } });
    expect(rookieRow(project(candidate(), target({ rookieCard: 'yes', rookieStatus: 'no' })))).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
    expect(rookieRow(project(candidate(), target({ rookieCard: 'no' })))).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
  });
  it('keeps real description-derived rookie metadata and provider precedence intact', () => {
    const title = TITLE.replace(' RC ', ' ');
    const enriched = extractDescriptionMetadataWithSources({ title, description: 'Offered is this rookie card.', provider: {} });
    expect(enriched.metadata.rookieCard).toBe('yes');
    expect(enriched.descriptionMetadataFields).toContain('rookieCard');
    expect(rookieRow(project(candidate({ title, itemDetails: { ...DETAILS, ...enriched.metadata } })))).toMatchObject({ candidateValue: 'yes', status: 'match', rankingContribution: { awardedPoints: 3 } });
    const preserved = extractDescriptionMetadataWithSources({ title, description: 'Rookie card.', provider: { rookieCard: 'no' } });
    expect(preserved.metadata.rookieCard).toBe('no');
    expect(rookieRow(project(candidate({ itemDetails: { ...DETAILS, ...preserved.metadata } })))).toMatchObject({ candidateValue: 'no', status: 'different', rankingContribution: { awardedPoints: 0 } });
  });
  it('uses structured description enrichment and preserves original aliases as informative, never duplicate points', () => {
    const output = project(candidate({ title: TITLE.replace(' RC ', ' '), itemDetails: { ...DETAILS, rookieStatus: 'yes' } }));
    expect(rookieRow(output)).toMatchObject({ candidateValue: 'yes', status: 'match', rankingContribution: { awardedPoints: 3, structured: true } });
    expect(output.metadataFieldComparisons.find((row: any) => row.fieldKey === 'rookieStatus').rankingContribution.awardedPoints).toBe(0);
    expect(output.metadataScoreAwards.filter((award: any) => award.field === 'rookieStatus')).toHaveLength(1);
  });
  it('preserves absence as Unknown and leaves other categories unchanged', () => {
    expect(rookieRow(project(candidate({ title: TITLE.replace(' RC ', ' '), itemDetails: DETAILS })))).toMatchObject({ candidateValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
    const metadata = buildVisualTargetMetadata({ title: 'Remote control toy', category: 'vintage_toys', itemType: 'vehicle', fullItemDetails: { rookieCard: 'yes' } });
    const row = rookieRow(project(candidate({ title: 'RC remote control toy', itemDetails: {} }), metadata));
    expect(row.candidateValue).toBe('Unknown'); expect(row.titleDerivedValue).toBe('Unknown');
  });
  it('freshens all response keys without losing source suffixes or the eighty-character bound', () => {
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v10-reader');
    for (const key of [EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION]) {
      expect(key).toContain(VISUAL_DECISION_CONTRACT_VERSION); expect(key.length).toBeLessThanOrEqual(80);
    }
    expect(EBAY_VISUAL_REVIEW_VERSION).toMatch(/sports-season-v4-bbce-box-v7$/);
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).toMatch(/sports-season-v4-ba8$/);
  });
});
