import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Mercari Comics title tests forbid model calls'); } }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { normalizeMercariSoldCandidate } from './soldCompsAdditionalMarketData';
import {
  annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons,
  buildVisualTargetMetadata, comicsSingleVisualScore, multiItemLotReason, prepareVisualSourceReviewOpportunity,
  withMetadataFieldComparisons, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

const reportedTitle = 'Amazing spiderman 361 cbcs 9.0';
function targetFor(comicTitle = 'The Amazing Spider-Man', issueNumber = '361', itemType = 'single_comic') {
  return buildVisualTargetMetadata({ title: `${comicTitle} #${issueNumber}`, category: 'comics', itemType,
    grade: '9.0', certificationCompany: 'CBCS', fullItemDetails: {
      comicTitle, issueNumber, publisher: 'Marvel', publicationYear: '1992', printing: '1st Printing', quantity: 1,
    } });
}
const target = targetFor();
const mercari = (title = reportedTitle, extra: VisualSourceCandidate = {}): VisualSourceCandidate => ({ title, sourceId: 'mercari_sold_comps', ...extra });
function pipeline(listing: VisualSourceCandidate, metadata = target) {
  const score = comicsSingleVisualScore(listing, metadata);
  const annotated = annotatePreVisualComparableScores([listing], metadata)[0];
  const projected = withMetadataFieldComparisons(metadata, annotated);
  const row = projected.metadataFieldComparisons.find(entry => entry.fieldKey === 'comicTitle');
  return { score, annotated, projected, row };
}
const titlePoints = (listing: VisualSourceCandidate, metadata = target) => comicsSingleVisualScore(listing, metadata).awards
  .filter(award => award.field === 'comicTitle').reduce((sum, award) => sum + award.awardedPoints, 0);

describe('Mercari Comics full series title formatting', () => {
  it('repairs the reported title score from fifty to seventy, awarding the existing twenty once', () => {
    const { score, row } = pipeline(mercari());
    expect(score.score).toBe(70);
    expect(score.awards.filter(award => award.field === 'comicTitle')).toEqual([
      expect.objectContaining({ field: 'comicTitle', source: 'title', awardedPoints: 20 }),
    ]);
    expect(row).toMatchObject({ status: 'match', titleDerivedValue: 'Amazing spiderman (detected in title)', titleDerivedStatus: 'match' });
    expect(row?.rankingContribution).toMatchObject({ potentialPoints: 20, awardedPoints: 20, titleDerived: true });
    expect(row?.rankingContribution?.scoringEvidence?.[0]?.evidence[0]?.value).toBe('Amazing spiderman');
  });

  it('uses actual Mercari ingress and preserves the original title, price, currency and raw metadata', () => {
    const input = { title: reportedTitle, price: 110, currency: 'USD', itemId: 'title-format-361', imageUrl: 'https://example.com/comic.jpg' };
    const before = structuredClone(input);
    const normalized = normalizeMercariSoldCandidate(input)!;
    expect(normalized.sourceId).toBe('mercari_sold_comps');
    expect(pipeline(normalized).score.score).toBe(70);
    expect(normalized).toMatchObject({ title: reportedTitle, price: 110, currency: 'USD' });
    expect(input).toEqual(before);
  });

  it('renders matching series evidence with the native twenty-point contribution', () => {
    const { projected, row } = pipeline(mercari());
    const html = renderToStaticMarkup(React.createElement(MetadataComparisonTable, { listing: projected }));
    expect(html).toContain('Amazing spiderman');
    expect(row?.status).toBe('match');
    expect(row?.rankingContribution?.awardedPoints).toBe(20);
    expect(projected.metadataFieldComparisons.reduce((sum, entry) => sum + (entry.rankingContribution?.awardedPoints ?? 0), 0)).toBe(70);
    expect(withMetadataFieldComparisons(target, projected).metadataFieldComparisons.find(entry => entry.fieldKey === 'comicTitle')).toEqual(row);
  });

  it.each([
    ['The Amazing Spider-Man', '361', 'Amazing spider-man 361 cbcs 9.0'],
    ['The Amazing Spider-Man', '361', 'Amazing spider man 361 cbcs 9.0'],
    ['The Amazing Spider-Man', '361', 'ASM 361 cbcs 9.0'],
    ['The Uncanny X-Men', '266', 'Uncanny Xmen #266 CBCS 9.0'],
    ['New Mutants', '98', 'NewMutants #98 CBCS 9.0'],
    ['X-Men', '1', 'Xmen #1 CBCS 9.0'],
    ['Spider-Man 2099', '1', 'Spider-Man 2099 #1 CBCS 9.0'],
    ['The New 52 Batman', '1', 'The New 52 Batman #1 CBCS 9.0'],
    ['The Amazing Spider-Man', '361', 'Amazing Spider–Man #361 CBCS 9.0'],
    ['The Amazing Spider-Man', '361', 'Ａｍａｚｉｎｇ Ｓｐｉｄｅｒ－Ｍａｎ #361 CBCS 9.0'],
    ['The Uncanny X-Men', '266', 'Marvel CGC 9.8 The Uncanny X-Men 266 Comic Book First Appearance of Gambit'],
    ['Marvel Zombies', '1', 'Marvel Zombies #1 CBCS 9.0'],
    ['Batman 66', '1', 'Batman 66 #1 CBCS 9.0'],
    ['X-Men 92', '1', 'X-Men 92 #1 CBCS 9.0'],
  ])('supports the general formatting class for %s: %s / %s', (series, issue, title) => {
    expect(titlePoints(mercari(title), targetFor(series, issue))).toBe(20);
  });

  it.each([
    ['The Amazing Spider-Man', 'Spectacular spiderman #361 CBCS 9.0'],
    ['Batman', 'Batman Beyond #361 CBCS 9.0'],
    ['X-Men', 'Uncanny X-Men #361 CBCS 9.0'],
    ['Spider-Man', 'Spider-Man 2099 #361 CBCS 9.0'],
    ['The New Batman', 'The New 52 Batman #361 CBCS 9.0'],
    ['Batman', 'Batman/Superman #361 CBCS 9.0'],
    ['Batman', 'Batmans #361 CBCS 9.0'],
    ['Ultimate Spider-Man', 'Ultimate Comics Spider-Man #361 CBCS 9.0'],
    ['The Amazing Spider-Man', 'Amazing Spidermann #361 CBCS 9.0'],
    ['Zombies', 'Marvel Zombies #361 CBCS 9.0'],
    ['Batman', 'Batman 66 #361 CBCS 9.0'],
    ['X-Men', 'X-Men 92 #361 CBCS 9.0'],
  ])('does not use substring or fuzzy agreement for %s versus %s', (series, title) => {
    expect(titlePoints(mercari(title), targetFor(series))).toBe(0);
  });

  it.each(['Amazing spiderman', 'Amazing spiderman #362 CBCS 9.0', 'Amazing spiderman #361 #362 CBCS 9.0'])
  ('does not grant compact-spacing points without independent matching issue evidence: %s', title => {
    expect(titlePoints(mercari(title))).toBe(0);
  });

  it.each(['Buy now Amazing spiderman #361 CBCS 9.0', 'Amazing Spidermann #361 CBCS 9.0', 'AS #361 CBCS 9.0'])
  ('keeps uncertain title-only evidence neutral rather than creating a hard series exclusion: %s', title => {
    const listing = mercari(title);
    expect(pipeline(listing).row?.status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([listing], target).some(review => /comic title|series title/i.test(review.rationale))).toBe(false);
  });

  it('does not treat A B and AB as a proven identity through compact keys', () => {
    expect(titlePoints(mercari('AB #361 CBCS 9.0'), targetFor('A B'))).toBe(0);
  });

  it.each(['comicTitle', 'series'])('preserves opposing meaningful structured %s instead of replacing it with title text', field => {
    const listing = mercari(reportedTitle, { itemDetails: { [field]: 'The Spectacular Spider-Man' } });
    expect(titlePoints(listing)).toBe(0);
    expect(pipeline(listing).row?.status).toBe('different');
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.rationale).toMatch(/comic title differs/i);
  });

  it('accepts compact structured spellings only with independent candidate issue support', () => {
    const listing = mercari(reportedTitle, { itemDetails: { comicTitle: 'Amazing spiderman' } });
    expect(titlePoints(listing)).toBe(20);
    expect(pipeline(listing).row?.rankingContribution?.structured).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
  });

  it('does not let title agreement erase an unresolved meaningful original', () => {
    const listing = mercari(reportedTitle, { itemDetails: { comicTitle: 'Amazing Spidermann' } });
    expect(titlePoints(listing)).toBe(0);
    expect(pipeline(listing).row?.status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
  });

  it.each(['root', 'nested'])('does not award a title Match from truncated %s series originals', channel => {
    const values = [...Array(256).fill('Batman'), 'Superman'];
    const listing = mercari('Batman #1 CBCS 9.0', channel === 'root' ? { comicTitle: values } : { itemDetails: { comicTitle: values } });
    const metadata = targetFor('Batman', '1');
    expect(titlePoints(listing, metadata)).toBe(0);
    expect(pipeline(listing, metadata).row?.status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
  });

  it('does not award a title Match from truncated target series originals', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Batman #1', category: 'comics', itemType: 'single_comic',
      fullItemDetails: { comicTitle: [...Array(256).fill('Batman'), 'Superman'], issueNumber: '1' } });
    const listing = mercari('Batman #1 CBCS 9.0');
    expect(titlePoints(listing, metadata)).toBe(0);
    expect(pipeline(listing, metadata).row?.status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
  });

  it('retains a genuine observed series conflict even when later metadata exceeds bounds', () => {
    const listing = mercari('Batman #1 CBCS 9.0', { itemDetails: { comicTitle: ['Superman', ...Array(256).fill('Batman')] } });
    const metadata = targetFor('Batman', '1');
    expect(titlePoints(listing, metadata)).toBe(0);
    expect(pipeline(listing, metadata).row?.status).toBe('different');
    expect(buildDeclaredIdentityReviews([listing], metadata)[0]?.rationale).toMatch(/comic title differs/i);
  });

  it('preserves original alias opposition even when the selected series and title match', () => {
    const listing = mercari(reportedTitle, { comicTitle: 'The Amazing Spider-Man', details: { series: 'Batman' } });
    expect(titlePoints(listing)).toBe(0);
    expect(pipeline(listing).row?.status).toBe('different');
  });

  it('does not allow structured agreement to hide an independently different offered series', () => {
    const listing = mercari('Batman Beyond #361 CBCS 9.0', { comicTitle: 'Batman' });
    expect(titlePoints(listing, targetFor('Batman'))).toBe(0);
    expect(pipeline(listing, targetFor('Batman')).row?.status).toBe('different');
  });

  it('fills genuinely unknown structured series using candidate-owned title evidence', () => {
    expect(titlePoints(mercari(reportedTitle, { itemDetails: { comicTitle: 'Unknown', series: 'Unknown' } }))).toBe(20);
  });

  it('retains structured-only exact title evidence independently of a missing listing title', () => {
    expect(titlePoints(mercari('', { itemDetails: { comicTitle: 'The Amazing Spider-Man' } }))).toBe(20);
  });
});

describe('Mercari-only boundary and independent safeguards', () => {
  it.each(['ebay_active', 'sold_comps', 'goldin', 'hakes', undefined])('leaves source %s title normalization unchanged', sourceId => {
    const listing = { title: reportedTitle, sourceId, marketplace: 'Mercari' };
    expect(titlePoints(listing)).toBe(0);
    expect(comicsSingleVisualScore(listing, target).score).toBe(50);
    // This old permissive predicate is intentionally not repaired outside Mercari.
    expect(titlePoints({ title: 'Batman Beyond #361 CBCS 9.0', sourceId }, targetFor('Batman'))).toBe(20);
  });

  it.each(['original_art', 'collection_lot'])('does not activate the new single-comic policy for %s', itemType => {
    expect(titlePoints(mercari(), targetFor('The Amazing Spider-Man', '361', itemType))).toBe(0);
  });

  it.each(['single_issue', 'comic'])('uses the same Mercari policy for the existing single-comic type %s', itemType => {
    expect(titlePoints(mercari(), targetFor('The Amazing Spider-Man', '361', itemType))).toBe(20);
  });

  it('does not infer Mercari from a listing title, URL or nested provider source declaration', () => {
    const listing = { title: reportedTitle, sourceId: 'ebay_active', itemUrl: 'https://www.mercari.com/us/item/test/',
      rawMetadata: { sourceId: 'mercari_sold_comps', marketplace: 'Mercari' } };
    expect(titlePoints(listing)).toBe(0);
  });

  it('does not interpret the issue as quantity and retains genuine independent lot holds', () => {
    expect(multiItemLotReason(mercari(), target)).toBeNull();
    for (const listing of [mercari(`${reportedTitle} lot of 2`), mercari(reportedTitle, { quantity: 2 }), mercari(`${reportedTitle} Qty: 1 Qty: 2`)]) {
      expect(multiItemLotReason(listing, target)).toBeTruthy();
    }
  });

  it('offers the seventy-point candidate to the existing bounded pre-dispatch selector but does not invent a visual Match', () => {
    const listing = mercari(reportedTitle, { imageUrl: 'https://example.com/comic.jpg', price: 110, currency: 'USD' });
    const before = structuredClone(listing);
    const result = prepareVisualSourceReviewOpportunity({ listings: [listing], targetMetadata: target, sourceId: 'mercari_sold_comps' });
    expect(result.heldCandidates).toEqual([]);
    expect(result.eligibleCount).toBe(1);
    expect(result.preparedListings[0].metadataMatchScore).toBe(70);
    expect(result.preparedListings[0].visualReviewFinalDecision).not.toBe('match');
    expect(result.preparedListings[0].valuationEligible).not.toBe(true);
    expect(listing).toEqual(before);
  });

  it('retains independently conflicting issue, grader and grade facts', () => {
    for (const [field, value, rowKey] of [['issueNumber', '362', 'issueNumber'], ['gradingCompany', 'CGC', 'certificationCompany'], ['grade', '8.0', 'grade']]) {
      const listing = mercari(reportedTitle, { itemDetails: { [field]: value } });
      expect(comicsSingleVisualScore(listing, target).matched).not.toContain(field);
      expect(pipeline(listing).projected.metadataFieldComparisons.find(row => row.fieldKey === rowKey)?.status).toBe('different');
    }
  });

  it('retains Mercari title and fallback suffixes through the later general Comics visual contract refresh', () => {
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-v33-comics');
    expect(EBAY_VISUAL_REVIEW_VERSION).toBe('ebay-visual-final-v33-comics-sports-season-v4-bbce-box-v7');
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).toBe('sold-comps-visual-final-v33-comics-sports-season-v4-ba8-pokemon-find-v1');
    expect(MERCARI_VISUAL_REVIEW_VERSION).toContain('comics-q2-t1');
    expect(MERCARI_VISUAL_REVIEW_VERSION.length).toBeLessThanOrEqual(80);
  });
});
