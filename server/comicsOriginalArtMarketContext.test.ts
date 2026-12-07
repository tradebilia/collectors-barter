import { describe, expect, it } from 'vitest';
import { buildComicsOriginalArtQueries, isComicsOriginalArt } from '../shared/testAiCriteria';
import { buildVisualTargetMetadata, filterVisualSourceCandidates, originalArtMarketRelevanceBand, originalArtMarketRelevanceScore } from './testAiVisualSourceFilter';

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
});
