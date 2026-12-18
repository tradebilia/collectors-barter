import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only external boundaries are mocked. Recovery, ranked population overlay,
// visual selection, request-bound parsing and execution receipts are real.
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
import { invokeLLM } from './_core/llm';
import { bindMetadataRankingPopulation, freezeMetadataRankingPopulation } from '../shared/testAiRankingPopulation';
import { filterVisualSourceCandidates, type VisualSourceCandidate } from './testAiVisualSourceFilter';

const model = vi.mocked(invokeLLM);
const modelMatch = (): Awaited<ReturnType<typeof invokeLLM>> => ({
  id: 'offline-captured-recovery', created: 0, model: 'offline',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({
    reviews: [{ candidateIndex: 999, verdict: 'match', finalDecision: 'match', confidence: 'high',
      rationale: 'The inspected item features correspond.' }],
  }) } }],
});

beforeEach(() => {
  model.mockReset();
  model.mockResolvedValue(modelMatch());
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    // The real fixture must fetch only these captured listing pages. No image,
    // database, external provider or non-fixture network access is permitted.
    if (!/^https:\/\/market\.example\/captured\/\d+$/.test(url)) throw new Error('Unexpected offline request');
    const index = url.split('/').at(-1);
    return new Response(`<meta property="og:image" content="https://cdn.example/recovered-${index}.jpg">`, {
      headers: { 'content-type': 'text/html' },
    });
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('captured listing page recovery through the actual visual filter', () => {
  it('recovers and compares all 45 frozen ranked occurrences without losing their source/ordinal/rank bindings', async () => {
    const captured: VisualSourceCandidate[] = Array.from({ length: 45 }, (_, index) => ({
      saleId: `captured-sale-${index}`, title: 'Example collectible', url: `https://market.example/captured/${index}`,
    }));
    const frozen = freezeMetadataRankingPopulation(captured, {
      populationId: 'offline-captured-population', sourceId: 'mercari_sold_comps', scorerRole: 'exact_comparable',
    });
    const population = bindMetadataRankingPopulation(frozen, frozen.listings.map((listing, index) => ({
      ...listing, metadataMatchScore: index % 2 ? 0 : 100, metadataMatchReasons: [`frozen-${index}`],
      metadataScoreAwards: [{ field: `captured-field-${index}`, awardedPoints: index % 2 ? 0 : 100 }],
    })));
    const originalBindings = [...population.bindings];
    const snapshots = new Map(population.entries);

    const result = await filterVisualSourceCandidates({
      sourceRole: 'marketplace', sourceLabel: 'Offline captured marketplace', visualProvider: 'openai',
      targetMetadata: 'title=Example collectible; category=other', targetImageUrl: 'https://cdn.example/target.jpg',
      listings: population.listings, rankingPopulation: population,
    });

    expect(fetch).toHaveBeenCalledTimes(45);
    expect(model).toHaveBeenCalledTimes(45);
    expect(result.reviewedCount).toBe(45);
    expect(result.visualExecutionCounts).toMatchObject({ inputOccurrenceCount: 45, emittedOccurrenceCount: 45,
      selectedCandidateCount: 45, dispatchedCandidateCount: 45, responseReviewedCandidateCount: 45 });
    const emitted = [...result.listings, ...(result.contextListings ?? [])];
    expect(emitted).toHaveLength(45);
    const bySale = new Map(emitted.map((listing) => [listing.saleId, listing]));
    population.listings.forEach((original, index) => {
      const row = bySale.get(original.saleId)!;
      expect(row.imageUrl).toBe(`https://cdn.example/recovered-${index}.jpg`);
      expect(row.imageRetrieval).toMatchObject({ method: 'listing_page_fallback', listingUrl: original.url });
      expect(row.metadataRanking).toEqual(originalBindings[index]);
      expect(row.metadataMatchScore).toBe(original.metadataMatchScore);
      expect(row.metadataMatchRank).toBe(original.metadataMatchRank);
      expect(row.metadataScoreAwards).toEqual(original.metadataScoreAwards);
      expect(row.visualExecution).toMatchObject({ state: 'completed',
        identity: { result: 'match', origin: 'visual' }, attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
      expect(original).not.toHaveProperty('imageUrl');
      expect(original).not.toHaveProperty('imageRetrieval');
    });
    expect(population.bindings).toEqual(originalBindings);
    expect(population.entries).toEqual(snapshots);
  });

  it.each([
    'title=Example original art; category=comics; itemType=original_art',
    'title=Example lot; category=other; itemType=lot',
  ])('does not recover listing pages for intentional nonvisual workflow: %s', async (targetMetadata) => {
    await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Offline context only',
      targetMetadata, targetImageUrl: 'https://cdn.example/target.jpg',
      listings: [{ title: 'Example context listing', url: 'https://market.example/captured/0' }],
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
});
