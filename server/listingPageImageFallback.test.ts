import { afterEach, describe, expect, it, vi } from 'vitest';
import { enrichListingPageImages, extractListingPageImageUrl, listingPageImageFallbackLimits } from './listingPageImageFallback';

afterEach(() => vi.restoreAllMocks());

describe('listing-page image fallback', () => {
  it('prefers og:image metadata and resolves relative URLs', () => {
    const html = '<meta property="og:image" content="/media/card.jpg?x=1"><img src="/wrong.jpg">';
    expect(extractListingPageImageUrl(html, 'https://market.example/item/1')).toBe('https://market.example/media/card.jpg?x=1');
  });

  it('falls back to JSON-LD and then image markup', () => {
    const jsonLd = '<script type="application/ld+json">{"@type":"Product","image":["https://cdn.example/card.webp"]}</script>';
    expect(extractListingPageImageUrl(jsonLd, 'https://market.example/item/1')).toBe('https://cdn.example/card.webp');
    expect(extractListingPageImageUrl('<img src="https://cdn.example/card.png">', 'https://market.example/item/1')).toBe('https://cdn.example/card.png');
  });

  it('enriches only image-less candidates and preserves listing-page provenance', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<meta property="og:image" content="https://cdn.example/recovered.jpg">', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })));
    const result = await enrichListingPageImages([
      { title: 'has provider image', imageUrl: 'https://cdn.example/provider.jpg', url: 'https://market.example/provider' },
      { title: 'needs fallback', url: 'https://market.example/fallback' },
    ]);
    expect(result[0]).toMatchObject({ imageUrl: 'https://cdn.example/provider.jpg' });
    expect(result[1]).toMatchObject({
      imageUrl: 'https://cdn.example/recovered.jpg',
      imageUrls: ['https://cdn.example/recovered.jpg'],
      imageAvailability: 'available',
      imageRetrieval: {
        method: 'listing_page_fallback',
        listingUrl: 'https://market.example/fallback',
        imageUrl: 'https://cdn.example/recovered.jpg',
      },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('fails closed for non-HTML pages and never treats a listing URL as an image', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('binary', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));
    const result = await enrichListingPageImages([{ title: 'no image', url: 'https://market.example/item' }]);
    expect(result[0]).toMatchObject({ imageRetrieval: { method: 'unavailable', listingUrl: 'https://market.example/item' } });
    expect(result[0]).not.toHaveProperty('imageUrl');
    expect(result[0]).not.toHaveProperty('imageUrls');
  });

  it('keeps fallback retrieval bounded', () => {
    expect(listingPageImageFallbackLimits).toEqual({ timeoutMs: 5000, maxBytes: 1_000_000, maxCandidates: 32, concurrency: 4 });
  });
});
