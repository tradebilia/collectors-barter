import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Comics parser tests forbid model calls'); } }));
import { EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing } from '../shared/testAiMarketplaceCandidate';
import {
  buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata,
  comicsSingleVisualScore, isMultiItemLot, multiItemLotReason, prepareVisualSourceReviewOpportunity,
  type VisualSourceCandidate,
} from './testAiVisualSourceFilter';

const reportedTitle = 'Marvel CGC 9.8 The Uncanny X-Men 266 Comic Book First Appearance of Gambit';
function targetFor(comicTitle = 'The Uncanny X-Men', issueNumber = '266', title = `${comicTitle} #${issueNumber}`) {
  return buildVisualTargetMetadata({
    title, category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC',
    fullItemDetails: { comicTitle, issueNumber, publisher: 'Marvel', publicationYear: '1990', printing: '1st Printing', quantity: 1 },
  });
}
const target = targetFor();

describe('Comics candidate-owned issue-number title evidence', () => {
  it('awards the reported bare issue its existing twenty points exactly once', () => {
    const score = comicsSingleVisualScore({ title: reportedTitle }, target);
    expect(score.score).toBe(80);
    expect(score.awards.filter(award => award.field === 'issueNumber')).toEqual([
      expect.objectContaining({ field: 'issueNumber', awardedPoints: 20, source: 'title' }),
    ]);
  });

  it('shows the same actual parsed issue and twenty-point contribution in the metadata row', () => {
    const listing = { title: reportedTitle };
    const score = comicsSingleVisualScore(listing, target);
    const row = buildMetadataFieldComparisons(target, { ...listing, metadataScoreAwards: score.awards })
      .find(entry => entry.fieldKey === 'issueNumber');
    expect(row).toMatchObject({ titleDerivedValue: '266 (detected in title)', titleDerivedStatus: 'match' });
    expect(row?.rankingContribution?.awardedPoints).toBe(20);
  });

  it('does not reinterpret the reported issue as a 266-item transaction', () => {
    expect(extractMarketplaceLotQuantity(reportedTitle, target)).toBeNull();
    expect(isExplicitMultiItemListing({ title: reportedTitle }, target)).toBe(false);
    expect(isMultiItemLot({ title: reportedTitle }, target)).toBe(false);
    expect(multiItemLotReason({ title: reportedTitle }, target)).toBeNull();
  });

  it('passes the actual pre-dispatch opportunity gate without manufacturing a visual Match', () => {
    const original: VisualSourceCandidate = { title: reportedTitle, imageUrl: 'https://example.com/comic.jpg', price: 550, currency: 'USD' };
    const before = structuredClone(original);
    const opportunity = prepareVisualSourceReviewOpportunity({ listings: [original], targetMetadata: target, sourceId: 'mercari_sold_comps' });
    expect(opportunity.heldCandidates).toEqual([]);
    expect(opportunity.eligibleCount).toBe(1);
    expect(opportunity.selectedCandidates[0]?.item.title).toBe(reportedTitle);
    expect(opportunity.preparedListings[0].metadataMatchScore).toBe(80);
    expect(opportunity.preparedListings[0].visualReviewFinalDecision).not.toBe('match');
    expect(original).toEqual(before);
  });

  it.each([
    ['Amazing Spider-Man', '300', 'Marvel CGC 9.8 Amazing Spider-Man 300 Comic Book'],
    ['New Mutants', '98', 'Marvel New Mutants 98 Comic Book CGC 9.8'],
    ['Daredevil', '168', 'Marvel CGC 9.8 Daredevil 168 Comic Book First Appearance'],
  ])('applies to %s issue %s instead of hardcoding the reported comic', (series, issue, title) => {
    const metadata = targetFor(series, issue);
    expect(comicsSingleVisualScore({ title }, metadata).matched).toContain('issueNumber');
    expect(multiItemLotReason({ title }, metadata)).toBeNull();
    expect(buildMetadataFieldComparisons(metadata, { title }).find(row => row.fieldKey === 'issueNumber')?.titleDerivedValue)
      .toBe(`${issue} (detected in title)`);
  });

  it.each(['CGC 9.8 The Uncanny X-Men Comic Book', 'The Uncanny X-Men 1990 Comic Book', 'The Uncanny X-Men 266 pages',
    'The Uncanny X-Men cert number 266', 'The Uncanny X-Men price $266', 'The Uncanny X-Men ends 266'])
  ('does not award issue266 from unrelated numeric roles: %s', title => {
    expect(comicsSingleVisualScore({ title }, target).matched).not.toContain('issueNumber');
  });

  it('rejects a genuinely different bare candidate issue without selecting the target number', () => {
    const listing = { title: reportedTitle.replace(' 266 ', ' 267 ') };
    expect(comicsSingleVisualScore(listing, target).matched).not.toContain('issueNumber');
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.rationale).toMatch(/issue number differs.*#266.*#267/i);
  });

  it('preserves a meaningful structured issue conflict even when the title agrees', () => {
    const listing = { title: reportedTitle, itemDetails: JSON.stringify({ issueNumber: '267' }) };
    expect(comicsSingleVisualScore(listing, target).matched).not.toContain('issueNumber');
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.rationale).toMatch(/issue number differs.*#266.*#267/i);
  });

  it.each(['issueNumber', 'issueNo', 'issue', 'number'])('fills genuinely Unknown %s from the title', key => {
    const listing = { title: reportedTitle, itemDetails: JSON.stringify({ [key]: 'Unknown' }) };
    expect(comicsSingleVisualScore(listing, target).matched).toContain('issueNumber');
  });

  it('preserves large explicitly marked or structured issues without treating bare four-digit years as issues', () => {
    const metadata = targetFor('Action Comics', '1000');
    expect(comicsSingleVisualScore({ title: 'Action Comics #1000 CGC 9.8' }, metadata).matched).toContain('issueNumber');
    expect(comicsSingleVisualScore({ title: 'Action Comics', itemDetails: { issueNumber: '1000' } }, metadata).matched).toContain('issueNumber');
    expect(comicsSingleVisualScore({ title: 'Action Comics 1990 Comic Book' }, targetFor('Action Comics', '1990')).matched).not.toContain('issueNumber');
  });

  it('does not confuse a certificate range with multiple offered issues', () => {
    const title = 'The Uncanny X-Men #266 Cert #123-456 CGC 9.8';
    expect(comicsSingleVisualScore({ title }, target).matched).toContain('issueNumber');
    expect(isExplicitMultiItemListing({ title }, target)).toBe(false);
    expect(isMultiItemLot({ title }, target)).toBe(false);
  });
});

describe('Comics genuine multi-item safeguards', () => {
  it.each(['The Uncanny X-Men lot of 266 comics', `${reportedTitle} lot of 2`, 'The Uncanny X-Men 266 comics',
    'The Uncanny X-Men 2 comic books', 'The Uncanny X-Men issues 266-267', 'The Uncanny X-Men #266, #267, #268',
    'The Uncanny X-Men #266, #267', 'The Uncanny X-Men #266-267', 'The Uncanny X-Men issue 266 and 267',
    `${reportedTitle} Qty: 2`, `${reportedTitle} 2 copies`, 'The Uncanny X-Men (2) Comic Book',
    'The Uncanny X-Men #266, 267', 'The Uncanny X-Men #266 + 267', 'The Uncanny X-Men #266 #267',
    'The Uncanny X-Men #266—267', 'The Uncanny X-Men #266 to #267',
    '(2) The Uncanny X-Men #266 Comic Book CGC 9.8', `${reportedTitle} 2 ComicBooks`,
    `${reportedTitle} Qty: 1 Qty: 2`, `${reportedTitle} 1 copies 2 copies`,
    `${reportedTitle} bundle`])('keeps the true multi-item candidate held: %s', title => {
    expect(isExplicitMultiItemListing({ title }, target)).toBe(true);
    expect(isMultiItemLot({ title }, target)).toBe(true);
    expect(multiItemLotReason({ title }, target)).toBeTruthy();
  });

  it.each(['quantity', 'itemCount', 'numberOfItems', 'lotQuantity'])('does not erase an explicit original %s', key => {
    for (const listing of [{ title: reportedTitle, [key]: 2 }, { title: reportedTitle, itemDetails: JSON.stringify({ [key]: 2 }) }]) {
      expect(isExplicitMultiItemListing(listing, target)).toBe(true);
      expect(isMultiItemLot(listing, target)).toBe(true);
    }
  });

  it('does not let the target issue-before-Comic-Book title disable genuine candidate lot checks', () => {
    const targetWithDescriptor = targetFor('The Uncanny X-Men', '266', reportedTitle);
    expect(isMultiItemLot({ title: `${reportedTitle} lot of 2` }, targetWithDescriptor)).toBe(true);
    expect(isMultiItemLot({ title: reportedTitle }, targetWithDescriptor)).toBe(false);
  });

  it('does not change context-free or other-category counted-title parsing', () => {
    expect(extractMarketplaceLotQuantity(reportedTitle)).toBe(266);
    expect(extractMarketplaceLotQuantity(reportedTitle, 'category=movies;itemType=single_movie;')).toBe(266);
  });
});

it('refreshes stale issue/lot response caches without losing the Mercari fallback discriminator or exceeding input bounds', () => {
  expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v31-unopened');
  for (const version of [EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION]) {
    expect(version).toContain(VISUAL_DECISION_CONTRACT_VERSION);
    expect(version.length).toBeLessThanOrEqual(80);
  }
  expect(MERCARI_VISUAL_REVIEW_VERSION).toMatch(/pokemon-find-v1-comics-q2-t1$/);
});
