import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindMetadataRankingPopulation, freezeMetadataRankingPopulation, overlayMetadataRankingPopulation } from '../shared/testAiRankingPopulation';
import { enrichListingPageImages, listingPageImageFallbackLimits } from './listingPageImageFallback';

type Row = Record<string, unknown>;
const capturedRows = (count = 45): Row[] => Array.from({ length: count }, (_, index) => ({
  id: `captured-${index}`,
  title: 'Same captured title',
  url: `https://market.example/item/${index}`,
  metadataMatchScore: index % 2 ? 0 : 100,
}));
const htmlResponse = (html: string) => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const recoveredPage = (index: number) => {
  switch (index % 5) {
    case 0: return `<meta property="og:image" content="/photos/${index}.jpg?size=large&amp;side=front"><img src="/wrong.jpg">`;
    case 1: return `<meta content="/photos/${index}.jpg?size=large&amp;side=front" name="twitter:image">`;
    case 2: return `<script type="application/ld+json">{"@type":"Product","image":{"contentUrl":"/photos/${index}.jpg?size=large&side=front"}}</script>`;
    case 3: return `<img data-src="/photos/${index}.jpg?size=large&amp;side=front">`;
    default: return `<source srcset="/photos/${index}.jpg?size=large&amp;side=front 1x, /wrong.jpg 2x">`;
  }
};
const recoveredUrl = (index: number) => `https://market.example/photos/${index}.jpg?size=large&side=front`;

beforeEach(() => {
  // Every test owns fetch: an unconfigured request fails locally, never hits a
  // marketplace, database, model provider or any other live service.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unconfigured offline fetch')));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('captured-candidate bounded image recovery', () => {
  it('recovers only the first 32 of 45 image-less occurrences without changing their native scores', async () => {
    const listings = capturedRows();
    const fetchMock = vi.mocked(fetch).mockImplementation(async (input) => {
      const index = Number(String(input).split('/').at(-1));
      return htmlResponse(recoveredPage(index));
    });

    const result = await enrichListingPageImages(listings);

    expect(fetchMock).toHaveBeenCalledTimes(32);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(listings.slice(0, 32).map((row) => row.url));
    expect(result).toHaveLength(listings.length);
    result.forEach((row, index) => {
      if (index >= 32) {
        expect(row).toEqual(listings[index]);
        expect(row).not.toHaveProperty('imageRetrieval');
        return;
      }
      expect(row).toMatchObject({
        id: listings[index].id,
        metadataMatchScore: listings[index].metadataMatchScore,
        imageUrl: recoveredUrl(index),
        imageUrls: [recoveredUrl(index)],
        imageAvailability: 'available',
        imageRetrieval: { method: 'listing_page_fallback', listingUrl: listings[index].url, imageUrl: recoveredUrl(index) },
      });
      expect(listings[index]).not.toHaveProperty('imageUrl');
      expect(listings[index]).not.toHaveProperty('imageRetrieval');
      expect(row).not.toBe(listings[index]);
    });
  });

  it('keeps the default recovery ceiling and per-request limits', async () => {
    vi.mocked(fetch).mockImplementation(async () => htmlResponse('<img src="/legacy.jpg">'));
    const result = await enrichListingPageImages(capturedRows());
    expect(fetch).toHaveBeenCalledTimes(32);
    expect(result[31]).toHaveProperty('imageUrl');
    expect(result[32]).not.toHaveProperty('imageRetrieval');
    expect(listingPageImageFallbackLimits).toEqual({ timeoutMs: 5000, maxBytes: 1_000_000, maxCandidates: 32, concurrency: 4 });
  });

  it('keeps frozen ranking snapshots and distinct duplicate occurrences bound when enriched rows are overlaid', async () => {
    const duplicate = { id: 'same-provider-id', title: 'Same title', url: 'https://market.example/item/repeated' };
    const frozen = freezeMetadataRankingPopulation(Array.from({ length: 45 }, () => ({ ...duplicate })), {
      populationId: 'captured-invocation', sourceId: 'ebay_sold_comps', scorerRole: 'exact_comparable',
    });
    const population = bindMetadataRankingPopulation(frozen, frozen.listings.map((row, index) => ({
      ...row,
      metadataMatchScore: index % 2 ? 0 : 100,
      metadataMatchReasons: [`reason-${index}`],
      metadataScoreAwards: [{ field: `field-${index}`, awardedPoints: index % 2 ? 0 : 100 }],
      metadataFieldComparisons: [{ field: `field-${index}`, candidateValue: `observed-${index}` }],
    })));
    const snapshots = new Map(population.entries);
    vi.mocked(fetch).mockImplementation(async () => htmlResponse('<meta property="og:image" content="/recovered.jpg">'));

    const enrichedListings = await enrichListingPageImages(population.listings);
    const projected = overlayMetadataRankingPopulation(enrichedListings, population);

    expect(fetch).toHaveBeenCalledTimes(32);
    expect(new Set(projected.map((row) => (row.metadataRanking as { occurrenceKey: string }).occurrenceKey)).size).toBe(45);
    projected.forEach((row, index) => {
      const original = population.listings[index];
      expect(row.imageUrl).toBe(index < 32 ? 'https://market.example/recovered.jpg' : undefined);
      for (const field of ['metadataRanking', 'metadataMatchScore', 'metadataMatchRank', 'metadataMatchReasons', 'metadataScoreAwards', 'metadataFieldComparisons']) {
        expect(row[field]).toBe(original[field]);
      }
      expect(original).not.toHaveProperty('imageUrl');
      expect(original).not.toHaveProperty('imageRetrieval');
    });
    expect(population.entries).toEqual(snapshots);
    for (const [key, snapshot] of population.entries) expect(snapshot).toBe(snapshots.get(key));
  });

  it('retains four-request concurrency and the five-second abort signal within the restored cap', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    let active = 0;
    let peak = 0;
    const fetchMock = vi.mocked(fetch).mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
      active--;
      return htmlResponse('<meta property="og:image" content="/bounded.jpg">');
    });

    const result = await enrichListingPageImages(capturedRows());

    expect(result.filter((row) => Boolean(row.imageUrl))).toHaveLength(32);
    expect(fetchMock).toHaveBeenCalledTimes(32);
    expect(peak).toBe(4);
    expect(active).toBe(0);
    expect(timeout).toHaveBeenCalledTimes(32);
    expect(timeout.mock.calls.every(([duration]) => duration === 5000)).toBe(true);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.redirect).toBe('manual');
      expect(init?.credentials).toBe('omit');
      expect(init?.headers).toMatchObject({ Accept: 'text/html,application/xhtml+xml' });
    }
  });

  it('still excludes page image markup beyond the existing per-request content bound', async () => {
    const oversizedPage = ' '.repeat(listingPageImageFallbackLimits.maxBytes)
      + '<meta property="og:image" content="/beyond-bound.jpg">';
    vi.mocked(fetch).mockImplementation(async () => htmlResponse(oversizedPage));
    const result = await enrichListingPageImages<Row>([{ url: 'https://market.example/item/large' }]);
    expect(result[0]).not.toHaveProperty('imageUrl');
    expect(result[0]).toMatchObject({ imageRetrieval: { method: 'unavailable', directReason: 'listing page contained no supported image metadata' } });
    expect(result[0].imageRetrieval).toMatchObject({ reason: expect.stringContaining('reader did not return supported text') });
  });

  it('preserves provider images, rejects unsafe page URLs, and supports the existing listing URL fields', async () => {
    const providerRows: Row[] = [
      { imageUrl: 'https://cdn.example/direct.jpg' },
      { thumbnailUrl: 'https://cdn.example/thumb.jpg' },
      { image_url: 'https://cdn.example/snake.jpg' },
      { thumbnail_url: 'https://cdn.example/snake-thumb.jpg' },
      { imageUrls: [{ url: 'https://cdn.example/object.jpg' }] },
      { imageUrls: [{ src: 'https://cdn.example/source.jpg' }] },
    ].map((row) => ({ ...row, url: 'https://market.example/provider' }));
    const rejectedRows = [
      'http://market.example/item', 'https://localhost/item', 'https://127.0.0.1/item',
      'https://10.0.0.1/item', 'https://192.168.0.1/item', 'https://169.254.169.254/item',
      'https://host.local/item', 'https://user:private-token@market.example/item', 'javascript:alert(1)', 'data:text/html,secret',
    ].map((url) => ({ url }));
    const urlFields = ['url', 'itemUrl', 'itemWebUrl', 'permalink', 'link'];
    const recoverableRows = urlFields.map((field, index) => ({ [field]: `https://market.example/alias/${index}` }));
    vi.mocked(fetch).mockImplementation(async () => htmlResponse('<meta property="og:image" content="https://127.0.0.1/unsafe.jpg"><img src="/safe.jpg">'));

    const result = await enrichListingPageImages<Row>([...providerRows, ...rejectedRows, ...recoverableRows]);

    expect(fetch).toHaveBeenCalledTimes(recoverableRows.length);
    expect(result.slice(0, providerRows.length)).toEqual(providerRows);
    expect(result.slice(providerRows.length, providerRows.length + rejectedRows.length)).toEqual(rejectedRows);
    for (const row of result.slice(-recoverableRows.length)) expect(row.imageUrl).toBe('https://market.example/safe.jpg');
  });

  it('attempts later occurrences after HTTP, content-type, extraction and fetch failures without logging secrets', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    vi.mocked(fetch).mockImplementation(async (input) => {
      const index = Number(String(input).split('/').at(-1));
      switch (index) {
        case 0: return new Response('unavailable', { status: 503 });
        case 1: return new Response('binary', { headers: { 'content-type': 'image/jpeg' } });
        case 2: return htmlResponse('<p>No image available.</p>');
        case 13: throw new Error('private-provider-token must not be logged or returned');
        default: return htmlResponse(recoveredPage(index));
      }
    });

    const result = await enrichListingPageImages(capturedRows());

    expect(vi.mocked(fetch).mock.calls.filter(([url]) => !String(url).startsWith('https://r.jina.ai/'))).toHaveLength(32);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('https://r.jina.ai/'))).toHaveLength(4);
    for (const index of [0, 1, 2, 13]) {
      expect(result[index]).not.toHaveProperty('imageUrl');
      expect(result[index]).toMatchObject({ imageRetrieval: { method: 'unavailable' } });
    }
    expect(result[13]).toMatchObject({ imageRetrieval: { directReason: 'listing page request failed', reason: expect.stringContaining('reader request failed') } });
    expect(result[31].imageUrl).toBe(recoveredUrl(31));
    expect(result[32]).not.toHaveProperty('imageRetrieval');
    expect(result[44]).not.toHaveProperty('imageUrl');
    expect(JSON.stringify(result)).not.toContain('private-provider-token');
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});
