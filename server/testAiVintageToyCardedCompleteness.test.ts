import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('No live model calls'); }) }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { buildVisualTargetMetadata, withMetadataFieldComparisons, vintageToyVisualScore, buildDeclaredIdentityReviews } from './testAiVisualSourceFilter';
import { scoreComparable, type ComparableTarget } from './testAiComparableEngine';
import { titleCompletenessState } from '../shared/testAiTitleEvidence';

const TITLE = '1985 Hasbro Transformers Bumblebee (Yellow) Series 2 Minicar Carded Action Figure - AFA NM 80';
const details = { toyName: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers', year: '1985', packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes', isGraded: 'Yes', certificationCompany: 'AFA', grade: '80' };
const target = (extra: Record<string, unknown> = {}): ComparableTarget => ({ title: 'Bumblebee', category: 'vintage_toys', itemType: 'action_figure', grade: '80', certificationCompany: 'AFA', itemDetails: JSON.stringify({ ...details, ...extra }) });
const pipeline = (title = TITLE, candidateDetails: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
  const metadata = buildVisualTargetMetadata(target(extra));
  const candidate = { title, itemDetails: { grade: '80', certificationCompany: 'AFA', ...candidateDetails } };
  const score = vintageToyVisualScore(candidate, metadata);
  const projected = withMetadataFieldComparisons(metadata, { ...candidate, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
  const complete = projected.metadataFieldComparisons.find(row => row.fieldKey === 'complete')!;
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: projected }));
  return { metadata, candidate, score, projected, complete, html };
};
const final = (title = TITLE, extra: Record<string, unknown> = {}) => scoreComparable(target(extra), { title, price: 120, currency: 'USD', date: '2026-11-01T00:00:00.000Z', saleStatus: 'completed', priceBasis: 'closed', visualRequirement: 'not_required' });

describe('Vintage Toy carded implies completeness, not accessories or valuation authority', () => {
  it('adds one real title-owned completeness10, score90 and truthful SSR without filling structured unknown', () => {
    const result = pipeline();
    expect(result.score.score).toBe(90);
    expect(result.complete).toMatchObject({ targetValue: 'Yes', candidateValue: 'Unknown', titleDerivedValue: 'Yes (inferred from title)', status: 'match', rankingContribution: { potentialPoints: 10, awardedPoints: 10, titleDerived: true, structured: false } });
    expect(result.score.awards?.filter(award => award.field === 'complete')).toEqual([expect.objectContaining({ source: 'title', awardedPoints: 10 })]);
    expect(result.score.awards?.find(award => award.field === 'complete')?.evidence?.[0].value).toBe('Yes');
    expect(result.html).toContain('data-ranking-score-total="true">90<');
    expect(result.projected.metadataFieldComparisons.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(result.projected.metadataFieldComparisons.reduce((sum, row) => sum + (row.rankingContribution?.awardedPoints ?? 0), 0)).toBe(90);
    expect(result.projected.metadataFieldComparisons.find(row => row.fieldKey === 'accessoriesIncluded')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', rankingContribution: { awardedPoints: 0 } });
    expect(result.candidate.itemDetails).not.toHaveProperty('complete');
    expect(withMetadataFieldComparisons(result.metadata, result.projected)).toEqual(result.projected);
  });
  it.each(['Carded', 'MOC', 'Mint on Card', 'On Card', 'Blister Card', 'Blister Pack'])('uses bounded existing carded vocabulary %s for final completeness', phrase => {
    const title = TITLE.replace('Carded', phrase);
    expect(pipeline(title).complete.rankingContribution?.awardedPoints).toBe(10);
    expect(final(title).categoryIdentity).toMatchObject({ status: 'direct_confirmed', unconfirmedFields: [] });
    expect(final(title).categoryIdentity.confirmedFields).toContain('Completeness');
  });
  it('clears only the actual completeness category blocker without inventing visual approval', () => {
    const result = final();
    expect(result.accepted).toBe(true);
    expect(result.identityAdmission?.blockerCodes).not.toContain('CATEGORY_REVIEW_REQUIRED');
    expect(result.identityAdmission).toMatchObject({ serverFinalApprovalVerified: false, basis: 'title_evidence' });
  });
  it.each(['Yes', true, 1])('does not double count independent structured complete=%s', complete => {
    const result = pipeline(TITLE, { complete });
    expect(result.score.awards?.filter(award => award.field === 'complete')).toHaveLength(1);
    expect(result.complete.rankingContribution).toMatchObject({ awardedPoints: 10, structured: true });
  });
  it.each(['complete', 'isComplete', 'completeness'])('uses existing target completeness alias %s at final gate', alias => {
    const extra: Record<string, unknown> = { complete: undefined, [alias]: true };
    expect(final(TITLE, extra).categoryIdentity.confirmedFields).toContain('Completeness');
    expect(final(TITLE, { complete: undefined, [alias]: false }).accepted).toBe(false);
  });
  it.each(['Incomplete', 'Missing Parts', 'Missing Accessories', 'Parts Missing', 'Not Complete', 'Parts Only'])('does not promote contrary carded title %s', qualifier => {
    const title = `${TITLE} ${qualifier}`;
    expect(pipeline(title).complete.rankingContribution?.awardedPoints).toBe(0);
    expect(final(title).accepted).toBe(false);
    expect(final(title).categoryIdentity.conflicts).toContain('Completeness differs (incomplete)');
  });
  it.each(['No Accessories', 'Without Accessories'])('preserves explicit absent contents: %s', qualifier => {
    expect(pipeline(`${TITLE} ${qualifier}`).complete.rankingContribution?.awardedPoints).toBe(0);
    expect(final(`${TITLE} ${qualifier}`).accepted).toBe(false);
  });
  it.each(['Never Opened', 'Not Opened', 'Not Resealed', 'No Missing Parts', 'Not Missing Any Pieces'])('does not misread negated contrary facts: %s', qualifier => {
    expect(pipeline(`${TITLE} ${qualifier}`).complete.rankingContribution?.awardedPoints).toBe(10);
    expect(final(`${TITLE} ${qualifier}`).accepted).toBe(true);
  });
  it('a negated missing-parts clause cannot hide a separate actual missing accessory', () => {
    expect(pipeline(`${TITLE} No Missing Parts but Missing Accessories`).complete.rankingContribution?.awardedPoints).toBe(0);
    expect(final(`${TITLE} No Missing Parts but Missing Accessories`).accepted).toBe(false);
  });
  it.each(['Opened', 'Resealed', 'Unsealed', 'Re-carded', 'Not Carded', 'Not Mint on Card', 'Not Blister Pack', 'Loose', 'Empty Card', 'Card Only'])('does not infer completeness from contradicted carded wording %s', qualifier => {
    const title = `${TITLE} ${qualifier}`;
    expect(pipeline(title).complete.rankingContribution?.awardedPoints).toBe(0);
    expect(final(title).accepted).toBe(false);
    expect(final(title).categoryIdentity.confirmedFields).not.toContain('Completeness');
  });
  it.each(['No Longer Carded', 'Carded - Not Sealed', 'Carded - Open Blister', 'Carded - Empty Backing Card'])('does not infer completeness across independently reproduced title contradiction %s', phrase => {
    const title = TITLE.replace('Carded', phrase);
    expect(pipeline(title).complete.rankingContribution?.awardedPoints).toBe(0);
    expect(final(title).accepted).toBe(false);
  });
  it.each([{ sealedStatus: 'No' }, { sealStatus: false }])('vetoes an actual explicit seal-status negative %j', contrary => {
    expect(pipeline(TITLE, contrary).complete.rankingContribution?.awardedPoints).toBe(0);
  });
  it.each([{ complete: 'No' }, { complete: false }, { isComplete: 'No' }, { completeness: 'Incomplete' }, { packagingType: 'Loose' }, { sealedStatus: 'Opened' }, { accessoriesIncluded: 'No' }, { complete: 'Unknown', isComplete: 'No' }])('does not infer a title award over actual contrary provider facts %j', contrary => {
    expect(pipeline(TITLE, contrary).complete.rankingContribution?.awardedPoints).toBe(0);
  });
  it('does not infer from graded/boxed/no packaging text alone', () => {
    for (const phrase of ['Boxed', 'Graded', '']) {
      const title = TITLE.replace('Carded', phrase);
      expect(pipeline(title).complete.rankingContribution?.awardedPoints).toBe(0);
      expect(final(title).accepted).toBe(false);
    }
  });
  it('preserves incomplete-target conflict, unchanged Year exclusion and missing Brand review', () => {
    expect(final(TITLE, { complete: 'No' }).categoryIdentity.conflicts).toContain('Completeness differs (complete)');
    const wrongYear = pipeline(TITLE.replace('1985', '1984'));
    expect(wrongYear.score.score).toBe(85);
    expect(buildDeclaredIdentityReviews([wrongYear.candidate], wrongYear.metadata).length).toBeGreaterThan(0);
    expect(final(TITLE.replace('Hasbro ', '')).categoryIdentity.unconfirmedFields).toContain('Brand');
    expect(final(TITLE.replace('Hasbro ', '')).accepted).toBe(false);
  });
  it('preserves category-neutral Carded UNKNOWN and Video Game carded completeness hold', () => {
    expect(titleCompletenessState('MOC Carded')).toBe('unknown');
    const game = scoreComparable({ title: 'Metroid NES', category: 'video_games', itemType: 'game', itemDetails: JSON.stringify({ gameTitle: 'Metroid', platform: 'NES', completeInBox: 'Yes' }) }, { title: 'Metroid NES Carded', price: 120, currency: 'USD', saleStatus: 'completed', priceBasis: 'sold' });
    expect(game.accepted).toBe(false);
  });
});
