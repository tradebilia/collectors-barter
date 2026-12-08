import { describe, expect, it } from 'vitest';
import { buildComicsOriginalArtQueries, isComicsOriginalArt } from '../shared/testAiCriteria';
import { annotateOriginalArtMarketCandidates, buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata, filterVisualSourceCandidates, originalArtMarketRelevanceBand, originalArtMarketRelevanceScore } from './testAiVisualSourceFilter';

describe('Comics Original Art market-context workflow', () => {
  it('builds the requested three-tier Original Art query hierarchy', () => {
    const queries = buildComicsOriginalArtQueries({
      artistName: 'Todd McFarlane',
      artworkTitleCharacter: 'Spider-Man',
      artType: 'Comic Book Cover Sketch / Remark',
      comicSeries: 'Spawn',
      issueNumber: '300',
    }, 'fallback');
    expect(queries).toEqual([
      'Todd McFarlane Original Art Spawn 300',
      'Todd McFarlane Original Art Spawn',
      'Todd McFarlane Original Art Spider-Man',
    ]);
    expect(queries[0]).toContain('Original Art');
    expect(queries[0]).toContain('300');
    expect(queries[1]).not.toContain('300');
    expect(queries[2]).not.toContain('300');
    expect(queries[0]).not.toContain('Comic Book Cover Sketch');
    expect(isComicsOriginalArt('original_art')).toBe(true);
    expect(isComicsOriginalArt('Original Art')).toBe(true);
    expect(isComicsOriginalArt('single_comic')).toBe(false);
  });

  it('uses Character as the second fallback identity and handles missing optional fields safely', () => {
    expect(buildComicsOriginalArtQueries({
      artistName: 'Todd McFarlane', comicSeries: 'Spawn', issueNumber: '300', artworkTitleCharacter: 'Spider-Man',
    }, 'fallback')).toEqual([
      'Todd McFarlane Original Art Spawn 300',
      'Todd McFarlane Original Art Spawn',
      'Todd McFarlane Original Art Spider-Man',
    ]);
    expect(buildComicsOriginalArtQueries({ artistName: 'Todd McFarlane', artworkTitleCharacter: 'Spider-Man' }, 'fallback'))
      .toEqual(['Todd McFarlane Original Art', 'Todd McFarlane Original Art Spider-Man']);
    expect(buildComicsOriginalArtQueries({}, 'fallback')).toEqual(['Original Art']);
  });

  it('keeps Original Art candidates as context and makes no visual-review call', async () => {
    const target = buildVisualTargetMetadata({
      title: 'Spawn original art',
      category: 'comics',
      itemType: 'original_art',
      fullItemDetails: {
        artistName: 'Todd McFarlane',
        artworkTitle: 'Spawn',
        artType: 'Comic Book Cover Sketch / Remark',
        coverSketchComicTitle: 'Spawn',
        coverSketchIssueNumber: '300',
        publisher: 'Image',
      },
    });
    const score = originalArtMarketRelevanceScore({
      title: 'Todd McFarlane Spawn Comic Book Cover Sketch Remark Spawn #300 Image',
      imageUrl: 'https://example.com/candidate.jpg',
    }, target);
    expect(score.score).toBe(100);
    expect(originalArtMarketRelevanceBand(score.score)).toBe('highly relevant');
    const result = await filterVisualSourceCandidates({
      sourceRole: 'ebay',
      sourceLabel: 'eBay Sold-Comps',
      targetImageUrl: 'https://example.com/target.jpg',
      targetMetadata: target,
      listings: [{ title: 'Todd McFarlane Spawn Comic Book Cover Sketch Remark Spawn #300 Image', imageUrl: 'https://example.com/candidate.jpg', price: 1000 }],
    });
    expect(result.listings).toHaveLength(0);
    expect(result.contextListings).toHaveLength(1);
    expect(result.contextListings?.[0]).toMatchObject({ metadataMatchRank: 1, metadataMatchScore: 100 });
    expect(result.reviewedCount).toBe(0);
    expect(result.reviews).toHaveLength(0);
    expect(result.note).toContain('not sent to visual analysis');
  });

  it('treats issue number as a soft difference and ranks a matching issue above broader candidates', () => {
    const target = buildVisualTargetMetadata({
      title: 'Todd McFarlane Spawn original art',
      category: 'comics',
      itemType: 'original_art',
      fullItemDetails: {
        artistName: 'Todd McFarlane', artworkTitle: 'Spawn', artType: 'Cover', comicSeries: 'Spawn', issueNumber: '300', publisher: 'Image',
      },
    });
    const issueMismatch = {
      title: 'Todd McFarlane Spawn Cover Original Art #301 Image',
      itemDetails: JSON.stringify({ artistName: 'Todd McFarlane', artworkTitle: 'Spawn', artType: 'Cover', comicSeries: 'Spawn', issueNumber: '301', publisher: 'Image' }),
    };
    const issueMatch = {
      title: 'Todd McFarlane Spawn Cover Original Art #300 Image',
      itemDetails: JSON.stringify({ artistName: 'Todd McFarlane', artworkTitle: 'Spawn', artType: 'Cover', comicSeries: 'Spawn', issueNumber: '300', publisher: 'Image' }),
    };
    const mismatchRows = buildMetadataFieldComparisons(target, issueMismatch);
    expect(mismatchRows.find((row) => row.fieldKey === 'issueNumber')).toMatchObject({ status: 'soft_difference' });
    expect(buildDeclaredIdentityReviews([issueMismatch], target)).toEqual([]);
    const ranked = annotateOriginalArtMarketCandidates([issueMismatch, issueMatch], target);
    expect(ranked.map((candidate) => candidate.title)).toEqual([issueMatch.title, issueMismatch.title]);
  });

  it('treats mint-versus-Used as a soft Original Art condition difference', async () => {
    const target = buildVisualTargetMetadata({
      title: 'The Spectacular Spider-Man #57 Original Art signed Sal Buscema',
      category: 'comics',
      itemType: 'original_art',
      condition: 'mint',
      fullItemDetails: {
        artistName: 'Sal Buscema',
        comicSeries: 'The Spectacular Spider-Man',
        issueNumber: '57',
      },
    });
    const candidate = {
      title: 'Spectacular Spider-Man #57 PG #8 Interior Page Original Art signed Sal Buscema',
      condition: 'Used',
      imageUrl: 'https://example.com/spectacular-spider-man-57-original-art.jpg',
      price: 1100,
    };

    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const result = await filterVisualSourceCandidates({
      sourceRole: 'ebay',
      sourceLabel: 'eBay Active',
      targetImageUrl: 'https://example.com/target.jpg',
      targetMetadata: target,
      listings: [candidate],
    });
    expect(result.listings).toHaveLength(0);
    expect(result.contextListings).toHaveLength(1);
    expect(result.contextListings?.[0]).toMatchObject({
      visualRequirement: 'not_required_original_art',
      evidenceDisposition: 'context_only',
    });
  });
});
