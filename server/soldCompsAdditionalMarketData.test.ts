import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupMercariSoldComps, lookupTcgplayerSoldComps, normalizeMercariSoldCandidate, SOLD_COMPS_ADDITIONAL_LIMITS } from './soldCompsAdditionalMarketData';

const originalKey = process.env.SOLD_COMPS_API_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.SOLD_COMPS_API_KEY;
  else process.env.SOLD_COMPS_API_KEY = originalKey;
  vi.restoreAllMocks();
});

describe('SoldComps additional marketplace adapters', () => {
  it('returns no provider request when the API key is not configured', async () => {
    delete process.env.SOLD_COMPS_API_KEY;
    delete process.env.SOLID_COMPS_API_KEY;
    const fetchMock = vi.fn();
    const result = await lookupMercariSoldComps({ title: 'Charizard', category: 'pokemon' }, fetchMock as unknown as typeof fetch);
    expect(result.error).toBe('Sold-Comps API key not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('normalizes bounded Mercari sold results as context-only records', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{ itemId: 'm1', title: 'Charizard PSA 10', price: '185.00', currency: 'USD', status: 'sold', condition: 'Like New', soldAt: '2026-09-01', imageUrl: 'https://img.test/1.jpg', url: 'https://www.mercari.com/us/item/m1/' }],
      hasNextPage: true,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const result = await lookupMercariSoldComps({ title: 'Charizard', category: 'pokemon' }, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toContain('/v1/mercari?');
    expect(requestedUrl).toContain('sold=true');
    expect(requestedUrl).toContain(`count=${SOLD_COMPS_ADDITIONAL_LIMITS.maxMercariItems}`);
    expect(result.listings).toMatchObject([{ sourceId: 'mercari_sold_comps', price: 185, evidenceDisposition: 'warning_review', endedAt: null }]);
  });

  it('runs the clean-title fallback when the primary Mercari query returns zero records', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ itemId: 'm-fallback', title: 'Disney Hercules Blu-ray', price: '15', soldAt: '2026-09-01' }] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: 'Disney Hercules (1997) (Blu-ray) NEW',
      category: 'movies',
      condition: 'mint',
      itemDetails: JSON.stringify({ title: '1997', format: 'Blu-ray' }),
    }, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.listings).toHaveLength(1);
    expect(result.metrics).toMatchObject({ fallbackQueriesUsed: [expect.any(String)], retrievalCoverage: [{ received: 0, status: 'success' }, { received: 1, status: 'success' }] });
  });

  it('uses broader structured-identity fallbacks for Vintage Toys before the generic title fallback', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ itemId: 'm-toy', title: 'Hot Wheels Plymouth AAR Cuda', price: '12', soldAt: '2026-09-01' }] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: '70 Plymouth AAR Cuda Hot Wheels Treasure Hunt',
      category: 'vintage_toys',
      itemDetails: JSON.stringify({ year: '1970', vehicleName: 'Plymouth AAR Cuda', franchise: 'Hot Wheels', variant: 'Treasure Hunt' }),
    }, fetchMock as unknown as typeof fetch);
    const requestedKeywords = fetchMock.mock.calls.map(([request]) => new URL(String(request)).searchParams.get('keyword'));
    expect(requestedKeywords).toEqual([
      '1970 Plymouth AAR Cuda Hot Wheels Treasure Hunt',
      'Plymouth AAR Cuda Hot Wheels',
      'Plymouth AAR Cuda',
    ]);
    expect(result.listings).toHaveLength(1);
    expect(result.metrics?.fallbackQueriesUsed).toEqual([
      'Plymouth AAR Cuda Hot Wheels',
      'Plymouth AAR Cuda',
    ]);
  });

  it('normalizes Mercari through the shared candidate contract without collapsing provider evidence', () => {
    const listing = normalizeMercariSoldCandidate({
      itemId: 'm-moonlighting',
      title: 'Moonlighting Seasons 1 & 2 DVD Collection',
      listingTitle: 'Moonlighting Seasons 1 & 2 DVD Collection',
      price: '15',
      currency: 'usd',
      soldAt: '2026-09-01',
      condition: 'Pre-Owned',
      url: 'https://www.mercari.com/us/item/m-moonlighting/',
      images: [{ url: 'https://img.test/front.jpg' }, { url: 'https://img.test/back.jpg' }],
      categoryName: 'Movies & TV',
    });
    expect(listing).not.toBeNull();
    expect(listing).toMatchObject({
      title: 'Moonlighting Seasons 1 & 2 DVD Collection',
      titleCandidates: ['Moonlighting Seasons 1 & 2 DVD Collection'],
      imageUrl: 'https://img.test/front.jpg',
      imageUrls: ['https://img.test/front.jpg', 'https://img.test/back.jpg'],
      marketplaceCondition: 'Pre-Owned',
      conditionEvidence: { usable: true, reasons: [] },
    });
    expect(listing?.canonicalCandidate).toMatchObject({
      sourceId: 'mercari_sold_comps',
      marketplace: 'Mercari',
      saleStatus: 'unknown',
      priceBasis: 'unknown',
      imageUrls: ['https://img.test/front.jpg', 'https://img.test/back.jpg'],
    });
    expect(listing?.providerMetadata).toMatchObject({ categoryName: 'Movies & TV', providerCondition: 'Pre-Owned' });
  });

  it('parses an available Mercari comic description and exposes its provenance', () => {
    const listing = normalizeMercariSoldCandidate({
      itemId: 'm68084207893', title: 'Avengers #200 - Milestone Issue', price: '6.42', currency: 'USD', status: 'sold',
      condition: 'Good', brand: 'Marvel',
      description: '09/1980 - Avengers #200 - Milestone Issue. Marvel Comics Group. Good Condition - 100% Intact.',
      url: 'https://www.mercari.com/us/item/m68084207893/',
    });
    expect(listing).toMatchObject({
      description: '09/1980 - Avengers #200 - Milestone Issue. Marvel Comics Group. Good Condition - 100% Intact.',
      itemDetails: { year: '1980', publisher: 'Marvel Comics Group', complete: 'yes' },
      descriptionMetadataFields: expect.arrayContaining(['year', 'publisher', 'complete']),
    });
    expect(listing?.canonicalCandidate).toMatchObject({
      structuredMetadata: { itemDetails: { year: '1980', publisher: 'Marvel Comics Group', complete: 'yes' } },
    });
  });

  it('preserves itemWebUrl as the canonical provider identity when url is absent', () => {
    const listing = normalizeMercariSoldCandidate({ itemId: 'm-web-url', title: 'Batman Laserdisc', price: '11', currency: 'USD', itemWebUrl: 'https://www.mercari.com/us/item/m-web-url/' });
    expect(listing).toMatchObject({ saleId: 'mercari:m-web-url', itemUrl: 'https://www.mercari.com/us/item/m-web-url/' });
    expect(listing?.canonicalCandidate).toMatchObject({ url: 'https://www.mercari.com/us/item/m-web-url/' });
  });

  it('builds Disney Pins Mercari criteria from character, pin name, and category', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: 'Eeyore Around the World Pin Limited Edition',
      category: 'disney_pins',
      itemDetails: JSON.stringify({ character: 'Eeyore', pinName: 'Around the World', series: 'Around the World' }),
    }, fetchMock as unknown as typeof fetch);
    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(result.query).toBe('Disney Pins Eeyore Around the World');
    expect(new URL(requestedUrl).searchParams.get('keyword')).toBe('Disney Pins Eeyore Around the World');
  });

  it('keeps the movie identity in the Mercari query instead of searching only year, condition, and format', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: 'Disney Hercules (1997) (Blu-ray) NEW',
      category: 'movies',
      condition: 'mint',
      itemDetails: JSON.stringify({ title: '1997', format: 'Blu-ray' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toMatch(/^Disney Hercules/);
    expect(result.query).not.toBe('1997 mint Blu-ray');
  });

  it('builds coin Mercari criteria in year, variety, grader, grade order without denomination or country', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: '1896 $1 United States PCGS MS63',
      category: 'coins',
      grade: 'MS63',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ year: 1896, country: 'United States', denomination: '$1', variety: 'Morgan' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toBe('1896 $1 United States Morgan PCGS MS63');
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('keyword')).toBe(result.query);
  });

  it('uses series as the coin variety fallback and does not duplicate repeated fields', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: '1896 Morgan PCGS MS63',
      category: 'coins',
      grade: 'MS63',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ year: '1896', denomination: '$1', series: 'Morgan', variety: 'Morgan', country: 'United States' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toBe('1896 $1 Morgan United States PCGS MS63');
  });

  it('builds Video Game Mercari criteria from the same fields as eBay Sold', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: 'Super Mario Bros. 3 sealed game PSA 9.5',
      category: 'video_games',
      grade: '9.5',
      certificationCompany: 'PSA',
      condition: 'mint',
      itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros. 3', platform: 'Other', customPlatform: 'NES', releaseYear: '1990', upc: '012345678905', sealed: 'yes' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toBe('1990 Super Mario Bros. 3 NES PSA 9.5');
    expect(result.query).not.toContain('012345678905');
    expect(result.query).not.toContain('sealed');
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('keyword')).toBe('1990 Super Mario Bros. 3 NES PSA 9.5');
  });

  it('omits Video Game condition from ungraded Mercari criteria', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: 'Sonic the Hedgehog cartridge',
      category: 'video_games',
      condition: 'good',
      itemDetails: JSON.stringify({ gameTitle: 'Sonic the Hedgehog', platform: 'Genesis', releaseYear: '1991' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toBe('1991 Sonic the Hedgehog Genesis');
    expect(result.query).not.toContain('good');
  });

  it('omits a zero placeholder grade for an ungraded coin', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const result = await lookupMercariSoldComps({
      title: '1982 Mexican coin',
      category: 'coins',
      grade: '0.00',
      itemDetails: JSON.stringify({ year: '1982', country: 'Mexico', denomination: '1', mintMark: 'Mexican Mint', condition: 'near_mint' }),
    }, fetchMock as unknown as typeof fetch);
    expect(result.query).toBe('1982 1 Mexican Mint Mexico');
    expect(result.query).not.toContain('0.00');
  });

  it('does not call TCGplayer for non-Pokémon categories', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn();
    const result = await lookupTcgplayerSoldComps({ title: 'Charizard', category: 'sports_cards' }, fetchMock as unknown as typeof fetch);
    expect(result.error).toBe('Sold-Comps TCGplayer is available for Pokémon only');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches Pokémon products then retrieves only dated positive-price sales', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ productId: 123, name: 'Charizard', setName: 'Base Set', number: '4/102', productLine: 'Pokemon', url: 'https://www.tcgplayer.com/product/123', imageUrl: 'https://img.test/card.jpg' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [
        { price: 42, shippingPrice: 1.49, condition: 'Near Mint', variant: 'Holofoil', language: 'English', quantity: 1, soldDate: '2026-09-07T18:32:25Z' },
        { price: 0, shippingPrice: 1.49, soldDate: '2026-09-07T18:32:26Z' },
        { price: 20, shippingPrice: 1.49, soldDate: null },
      ] }), { status: 200 }));
    const result = await lookupTcgplayerSoldComps({ title: 'Charizard Base Set', category: 'pokemon' }, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/tcgplayer/search?');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/v1/tcgplayer/sales?productId=123');
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({ sourceId: 'tcgplayer_sold_comps', price: 42, endedAt: '2026-09-07T18:32:25Z', evidenceDisposition: 'warning_review' });
  });

  it('runs the Pokémon title fallback when the primary TCGplayer product search is empty', async () => {
    process.env.SOLD_COMPS_API_KEY = 'test-key';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ productId: 456, name: 'Charizard', productLine: 'Pokemon', imageUrl: 'https://img.test/card.jpg' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ price: 42, soldDate: '2026-09-07T18:32:25Z' }] }), { status: 200 }));
    const result = await lookupTcgplayerSoldComps({
      title: 'Charizard Base Set #4',
      category: 'pokemon',
      itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '4', editionEra: 'Base Set' }),
    }, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.listings).toHaveLength(1);
    expect(result.metrics).toMatchObject({ fallbackQueriesUsed: [expect.any(String)], retrievalCoverage: [{ received: 0, status: 'success' }, { received: 1, status: 'success' }, { received: 1, status: 'success' }] });
  });
});
