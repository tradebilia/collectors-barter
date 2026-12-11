import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGoldinSearchQueries, buildGoldinSearchQuery, buildSpecialistMarketplaceRequest, identityReview, lookupSpecialistMarketplace, parseSpecialistMarketplaceHtml, resolveComicBookRealmAnalyzerUrl, resolveSpecialistCandidateGrade } from './specialistMarketplaceMarketData';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';

const goldinMarioLotUrl = 'https://goldin.co/item/1990-nes-nintendo-usa-super-mario-bros-3-right-variation-late-producti9parx';
const videoGame = {
  sourceId: 'goldin' as const,
  title: '1990 Super Mario Bros. 3 Sealed Video Game WATA 9.60',
  category: 'video_games',
  grade: '9.60',
  certificationCompany: 'WATA',
  itemDetails: JSON.stringify({ year: '1990', platform: 'NES', title: 'Super Mario Bros. 3' }),
};


const weissComic = {
  sourceId: 'weiss' as const,
  title: 'Marvel Incredible Hulk #2 (1962) CGC 5.5',
  category: 'comics',
  grade: '5.5',
  certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ year: '1962', issueNumber: '2', title: 'Incredible Hulk' }),
};

const nateAutograph = {
  sourceId: 'nate_sanders' as const,
  title: 'Donald Trump Signed Photograph',
  category: 'autographs',
  itemDetails: JSON.stringify({ signer: 'Donald Trump', signedItemType: 'Photograph', autographCategory: 'Sports & Entertainment' }),
};


afterEach(() => vi.unstubAllGlobals());

describe('bounded specialist marketplace adapters', () => {
  it('uses a valid title grade instead of malformed structured 198 for every specialist source', () => {
    const input = {
      sourceId: 'goldin' as const,
      title: '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure',
      category: 'vintage_toys',
      grade: '90',
      certificationCompany: 'AFA',
    };
    expect(resolveSpecialistCandidateGrade(input, '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure (34-Back) - AFA NM+/MT 90', '', '198')).toBe('90');
    expect(resolveSpecialistCandidateGrade(input, '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure (34-Back)', '', '198')).toBeNull();
    expect(resolveSpecialistCandidateGrade({ ...input, sourceId: 'weiss', category: 'comics' }, 'Snake Eyes AFA NM+/MT 90', '', '80')).toBe('80');
    expect(identityReview(input, '1989 Hasbro G.I. Joe Snake Eyes Carded Action Figure (34-Back) - AFA NM+/MT 90', '', '90', 'AFA').matched).toBe(true);
  });

  it('builds Goldin queries from structured fields and includes comic year without publisher', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin',
      title: 'X-Men #137 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publicationYear: '1980', publisher: 'Marvel' }),
    })).toBe('X-Men 137 1980 CGC 9.8');
    expect(buildGoldinSearchQueries({
      sourceId: 'goldin',
      title: 'X-Men #137 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publicationYear: '1980' }),
    })).toEqual([
      'X-Men 137 1980 CGC 9.8',
      'X-Men 137 1980',
      'X-Men 137',
      'X-Men #137 CGC 9.8',
    ]);
  });

  it('canonicalizes numeric grades in Goldin queries instead of sending two decimal places', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin',
      title: 'X-Men #137 CGC 9.80',
      category: 'comics',
      grade: '9.80',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publicationYear: '1980' }),
    })).toBe('X-Men 137 1980 CGC 9.8');
  });

  it('uses the custom grading company when the selected company is Other', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin', title: 'Wayne Gretzky card', category: 'sports_cards', grade: '9', certificationCompany: 'Other',
      itemDetails: JSON.stringify({ player: 'Wayne Gretzky', year: '1979', cardNumber: '18', gradingCompany: 'Other', customGradingCompany: 'KSA' }),
    })).toBe('Wayne Gretzky 1979 18 KSA 9');
  });

  it('uses a whole-number PSA grade in specialist queries', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin', title: 'Ken Griffey Jr. card', category: 'sports_cards', grade: '9.0', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ player: 'Ken Griffey Jr.', year: '1989', cardNumber: '1' }),
    })).toBe('Ken Griffey Jr. 1989 1 PSA 9');
  });

  it('uses the shared Autographs designation and identity fields in Goldin queries', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin',
      title: 'Donald Trump signed photo',
      category: 'autographs',
      itemDetails: JSON.stringify({ signer: 'Donald Trump', signedItemType: 'Photo', autographCategory: 'Presidential', authenticationCompany: 'JSA' }),
    })).toBe('autograph Donald Trump Photo JSA');
  });

  it('omits grading company and grade from every Goldin video-game search query', () => {
    const queries = buildGoldinSearchQueries({
      sourceId: 'goldin',
      title: 'Super Mario Bros. 3 sealed game',
      category: 'video_games',
      grade: '9',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros. 3', platform: 'NES', year: '1990' }),
    });
    expect(queries[0]).toBe('Super Mario Bros. 3 NES 1990');
    expect(queries).toEqual(['Super Mario Bros. 3 NES 1990', 'Super Mario Bros. 3 sealed game']);
    expect(queries.join(' ')).not.toMatch(/\b(?:PSA|WATA)\s*9(?:\.\d+)?\b/i);
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin', title: 'Super Mario Bros. 3 sealed game', category: 'video game', grade: '9', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros. 3', platform: 'NES', year: '1990' }),
    })).toBe('Super Mario Bros. 3 NES 1990');
  });

  it('uses only brand, line, and toy name for Goldin Vintage Toys queries', () => {
    const input = {
      sourceId: 'goldin' as const,
      title: '1985 Transformers G1 Optimus Prime Hasbro MISB',
      category: 'vintage_toys',
      grade: '9.0',
      certificationCompany: 'AFA',
      itemDetails: JSON.stringify({
        year: '1985',
        brand: 'Hasbro',
        line: 'Transformers G1',
        toyName: 'Optimus Prime',
        condition: 'Mint',
        gradingCompany: 'AFA',
      }),
    };
    expect(buildGoldinSearchQuery(input)).toBe('Hasbro Transformers G1 Optimus Prime');
    expect(buildGoldinSearchQueries(input)).toEqual(['Hasbro Transformers G1 Optimus Prime']);
    expect(buildGoldinSearchQuery(input)).not.toMatch(/1985|AFA|9\.0|MISB|Mint/i);
  });
  it('omits year from Goldin Board Games queries across all bounded variants', () => {
    const input = {
      sourceId: 'goldin' as const,
      title: '1985 HeroQuest Milton Bradley Board Game',
      category: 'vintage_toys',
      itemType: 'board_game___puzzle',
      itemDetails: JSON.stringify({ year: '1985', gamePuzzleName: 'HeroQuest', brand: 'Milton Bradley' }),
    };
    expect(buildGoldinSearchQuery(input)).toBe('Milton Bradley Hero Quest');
    expect(buildGoldinSearchQueries(input).every((query) => !/\b1985\b/.test(query))).toBe(true);
  });

  it('accepts PSA and WATA as equivalent only for video-game identity', () => {
    const psaTarget = { ...videoGame, title: '1990 Super Mario Bros. 3 Sealed Video Game PSA 9', grade: '9', certificationCompany: 'PSA' as const };
    const wataCandidate = identityReview(
      psaTarget,
      '1990 NES Super Mario Bros. 3 sealed video game WATA 9',
      'Encapsulated game graded by WATA.',
      '9',
      'WATA',
    );
    expect(wataCandidate.matched).toBe(true);

    const cardCandidate = identityReview(
      { ...weissComic, sourceId: 'goldin', title: 'Super Mario card', category: 'sports_cards', certificationCompany: 'PSA', grade: '9' },
      'Super Mario card WATA 9',
      '',
      '9',
      'WATA',
    );
    expect(cardCandidate.matched).toBe(false);
  });

  it('ignores condition words between the grading company and numeric grade', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ searchalgolia: { lots: [{
      lot_id: 'goldin-gretzky-mint-9', meta_slug: 'gretzky-psa-mint-9', title: '1979-80 O-Pee-Chee #18 Wayne Gretzky Rookie Card – PSA MINT 9', status: 'Completed_Sold', current_price: 202000, buyer_premium: 20, end_timestamp: '2024-04-24T00:00:00Z',
    }] } }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: 'Wayne Gretzky 1979 O-Pee-Chee 18 PSA 9', category: 'sports_cards', grade: '9.00', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ player: 'Wayne Gretzky', year: '1979', cardNumber: '18' }),
    });
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ grade: '9', certificationCompany: 'PSA', identityMatched: true });
  });

  it('preserves camel-case comic series names such as DareDevil in Goldin queries', () => {
    expect(buildGoldinSearchQuery({
      sourceId: 'goldin',
      title: 'DareDevil #168 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'DareDevil', issueNumber: '168', publicationYear: '1981' }),
    })).toBe('DareDevil 168 1981 CGC 9.8');
  });

  it('falls back to a vaguer Goldin query only after the stricter query returns zero lots', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ searchalgolia: { lots: [] } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ searchalgolia: { lots: [{
        lot_id: 'goldin-xmen-fallback',
        meta_slug: 'x-men-137-cgc-98-fallback',
        title: 'X-Men #137 CGC 9.8',
        status: 'Completed_Sold',
        current_price: 300,
        buyer_premium: 20,
        end_timestamp: '2025-05-08T00:00:00Z',
      }] } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin',
      title: 'X-Men #137 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publicationYear: '1980' }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string).search.keyword).toBe('X-Men 137 1980');
    expect(result.sales).toHaveLength(1);
    expect(result.query).toBe('X-Men 137 1980 CGC 9.8 → X-Men 137 1980');
    expect(result.messages.join(' ')).toMatch(/checked 2 bounded query variants/i);
  });

  it('opens Goldin lot details and extracts a PCGS certificate number from the description', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ searchalgolia: { lots: [{
        lot_id: 'goldin-morgan-cert', meta_slug: '1896-morgan-dollar-pcgs-ms63-detail',
        title: 'U.S. 1896 Morgan $1 Silver Coin', status: 'Completed_Sold', current_price: 80,
        buyer_premium: 22, end_timestamp: '2026-04-01T00:00:00Z',
      }] } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ lot: {
        title: 'U.S. 1896 Morgan $1 Silver Coin',
        description: 'PCGS-certified coin, certification number 12345678, grade MS63.',
      } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ CertNo: '12345678', Name: '1896 Morgan Dollar', Grade: 'MS63' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: 'U.S. 1896 Morgan $1 Silver', category: 'coins', grade: 'MS63', certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ country: 'United States', denomination: '1', year: '1896', variety: 'Morgan' }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const enrichedRecord = [...result.sales, ...result.context].find((record) => record.certificateNumber === '12345678');
    expect(enrichedRecord).toMatchObject({ grade: 'MS63', certificationCompany: 'PCGS', description: expect.stringContaining('certification number') });
    expect(result.messages.join(' ')).toMatch(/opened 1 public lot-detail page/i);
  });

  it('preserves a dashed NGC certificate number and does not treat its suffix as the grade', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ searchalgolia: { lots: [{
        lot_id: 'goldin-ngc-dashed-cert', meta_slug: '1888-morgan-ngc-ms66-dashed-cert',
        title: 'U.S. 1888 Morgan $1 Silver - MS66 NGC', status: 'Completed_Sold', current_price: 500,
        buyer_premium: 22, end_timestamp: '2026-04-01T00:00:00Z',
      }] } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ lot: {
        title: 'U.S. 1888 Morgan $1 Silver - MS66 NGC',
        description: 'NGC certification number 8698198-098; graded MS66.',
      } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: '1888 Morgan $1 Silver', category: 'coins', grade: 'MS66', certificationCompany: 'NGC',
      itemDetails: JSON.stringify({ country: 'United States', denomination: '1', year: '1888', variety: 'Morgan' }),
    });

    const enrichedRecord = [...result.sales, ...result.context].find((record) => record.certificateNumber === '8698198-098');
    expect(enrichedRecord).toMatchObject({ grade: 'MS66', certificationCompany: 'NGC', description: expect.stringContaining('8698198-098') });
    expect(enrichedRecord?.exclusionReason ?? '').not.toMatch(/001|098/);
  });

  it('rejects a different coin year even when Morgan, denomination, grader, and grade match', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ searchalgolia: { lots: [{
        lot_id: 'goldin-wrong-year', meta_slug: '1881-cc-morgan-ngc-ms66',
        title: 'U.S. 1881-CC Morgan $1 Silver - MS66 NGC', status: 'Completed_Sold', current_price: 2500,
        buyer_premium: 22, end_timestamp: '2026-04-01T00:00:00Z',
      }] } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ lot: {
        title: 'U.S. 1881-CC Morgan $1 Silver - MS66 NGC',
        description: 'NGC certification number 8698198-098; graded MS66.',
      } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: '1888 Morgan $1 Silver', category: 'coins', grade: 'MS66', certificationCompany: 'NGC',
      itemDetails: JSON.stringify({ country: 'United States', denomination: '1', year: '1888', variety: 'Morgan' }),
    });

    const candidate = [...result.sales, ...result.context][0];
    expect(candidate).toMatchObject({ identityMatched: false, valuationEligible: false });
    expect(candidate?.exclusionReason).toMatch(/year conflicts/i);
  });

  it('adds all recorded comic signers to the strict Goldin query before signer-free fallbacks', () => {
    const input = {
      sourceId: 'goldin' as const,
      title: 'Amazing Spider-Man #300 CGC 9.8 Signed',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'Amazing Spider-Man', issueNumber: '300', publicationYear: '1990', signed: 'Yes', signers: ['Stan Lee', 'John Romita'] }),
    };
    expect(buildGoldinSearchQueries(input)[0]).toBe('Amazing Spider-Man 300 1990 stan lee john romita CGC 9.8');
    expect(buildGoldinSearchQueries(input)).toContain('Amazing Spider-Man 300 1990 CGC 9.8');
  });

  it('uses the verified Goldin public sold-search endpoint automatically and preserves direct-lot support', () => {
    const automatic = buildSpecialistMarketplaceRequest(videoGame);
    expect(automatic).toEqual({ url: 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2', error: null });

    const accepted = buildSpecialistMarketplaceRequest({ ...videoGame, sourceUrl: goldinMarioLotUrl });
    expect(accepted).toEqual({ url: goldinMarioLotUrl, error: null });

    for (const category of ['comics', 'sports_cards', 'vintage_toys', 'video_games', 'coins', 'pokemon', 'movies', 'autographs']) {
      expect(buildSpecialistMarketplaceRequest({ ...videoGame, category }), `Goldin should automatically search ${category}`).toEqual({ url: 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2', error: null });
    }
  });

  it('uses the verified Weiss public completed-lot endpoint automatically across all mapped categories', () => {
    expect(buildSpecialistMarketplaceRequest(weissComic)).toEqual({
      url: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots',
      error: null,
    });

    for (const category of ['comics', 'sports_cards', 'vintage_toys', 'stamps', 'coins', 'pokemon', 'movies', 'music', 'autographs', 'disney_pins']) {
      expect(buildSpecialistMarketplaceRequest({ ...weissComic, category }), `Weiss should automatically search ${category}`).toEqual({
        url: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots',
        error: null,
      });
    }
  });

  it('uses the shared Autographs identity definition for Nate Sanders keyword search', () => {
    const request = buildSpecialistMarketplaceRequest(nateAutograph);
    expect(request.error).toBeNull();
    expect(request.url).toContain('searchvalue=autograph%20Donald%20Trump%20Photograph');
  });

  it('rejects replica wording in specialist autograph identity review before any source can admit valuation', () => {
    const target = {
      sourceId: 'goldin' as const,
      title: 'Babe Ruth Signed Baseball',
      category: 'autographs',
      itemDetails: JSON.stringify({ signer: 'Babe Ruth', signedItemType: 'Baseball' }),
    };
    for (const wording of ['Fascimile Autographed Baseball', 'Facsimile Autographed Baseball', 'Replica Babe Ruth Signed Baseball', 'Babe Ruth Autopen Signed Baseball']) {
      const review = identityReview(target, wording, '', null, null);
      expect(review.matched, wording).toBe(false);
      expect(review.reason, wording).toMatch(/excluded|facsimile|replica|autopen/i);
    }
  });

  it('blocks Goldin Stamps, Music, and Disney Pins plus Weiss and Hake’s Video Games lookups as not applicable', async () => {
    for (const category of ['stamps', 'music', 'disney_pins']) {
      const goldinResult = await lookupSpecialistMarketplace({ ...videoGame, category });
      expect(goldinResult.status, `Goldin should not run for ${category}`).toBe('not_applicable');
      expect(goldinResult.sales).toEqual([]);
      expect(goldinResult.context).toEqual([]);
    }

    const weissResult = await lookupSpecialistMarketplace({ ...weissComic, category: 'video_games' });
    expect(weissResult.status).toBe('not_applicable');
    expect(weissResult.sales).toEqual([]);
    expect(weissResult.context).toEqual([]);

    const hakesResult = await lookupSpecialistMarketplace({
      sourceId: 'hakes',
      title: videoGame.title,
      category: 'video_games',
      grade: videoGame.grade,
      certificationCompany: videoGame.certificationCompany,
      itemDetails: videoGame.itemDetails,
    });
    expect(hakesResult.status).toBe('not_applicable');
    expect(hakesResult.sales).toEqual([]);
    expect(hakesResult.context).toEqual([]);
  });

  it('runs one capped public Weiss completed-lot search, admits matched hammer bids, and retains non-completed rows as context-only', async () => {
    const response = new Response(JSON.stringify({
      total_count: 2,
      data: [{
        id: 48137391,
        auction_id: 1803422,
        number: '59',
        name: 'Marvel Incredible Hulk #2 (1962) CGC 5.5',
        description_html: 'Marvel Comics. Certified CGC 5.5.',
        focal_media_file_url_thumb_image: 'https://nlnx-media-files-production.s3.amazonaws.com/weiss/hulk.jpg',
        is_completed: true,
        leading_bid_amount_cents: 280000,
        auction: { id: 1803422, name: 'February Comics, Comic Art, & Animation', is_completed: true, completes_at: 1772061960, currency_code: 'USD' },
      }, {
        id: 48137392,
        auction_id: 1803422,
        number: '60',
        name: 'Marvel Avengers #1 CGC 5.5',
        is_completed: false,
        leading_bid_amount_cents: 500000,
        auction: { id: 1803422, name: 'February Comics, Comic Art, & Animation', is_completed: true, completes_at: 1772061960, currency_code: 'USD' },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots' });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace(weissComic);

    expect(result.status).toBe('success');
    expect(result.recordCap).toBe(12);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({
      sourceId: 'weiss',
      completed: true,
      price: 2800,
      winningBid: 2800,
      buyerPremiumIncluded: false,
      buyerPremiumPercentage: null,
      currency: 'USD',
      priceBasis: 'closed',
      url: 'https://weiss.auction/auctions/1803422/lots/48137391',
      valuationEligible: true,
      itemDetails: { publisher: 'Marvel Comics' },
      descriptionMetadataFields: expect.arrayContaining(['publisher']),
    });
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ completed: false, price: null, valuationEligible: false });
    expect(result.query).toBe(buildMarketplaceSearchDefinition(weissComic).query);
    expect(result.query).not.toBe(weissComic.title);
    expect(result.messages.join(' ')).toMatch(/passed deterministic completed-sale and identity checks and are valuation candidates/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestUrl).toContain('page_number=1');
    expect(requestUrl).toContain('page_size=12');
    expect(requestUrl).toContain('filters=text_search%3A');
    expect(requestUrl).toContain('%7Cauction_completes_at%3A-1');
  });

  it('preserves an alphanumeric coin grade so an identical Weiss PCGS MS65 lot matches', async () => {
    const response = new Response(JSON.stringify({
      total_count: 1,
      data: [{
        id: 48137400,
        auction_id: 1803422,
        number: '174',
        name: '1903 Morgan Dollar PCGS MS65',
        description_html: '1903 United States Morgan Dollar, PCGS MS65.',
        is_completed: true,
        leading_bid_amount_cents: 21000,
        auction: { id: 1803422, name: 'September Coins', is_completed: true, completes_at: 1788998400, currency_code: 'USD' },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots' });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    const result = await lookupSpecialistMarketplace({
      sourceId: 'weiss',
      title: '1903 Morgan Dollar PCGS MS65',
      category: 'coins',
      grade: 'MS65',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ year: '1903', denomination: '1' }),
    });
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ grade: 'MS65', certificationCompany: 'PCGS', identityMatched: true, valuationEligible: true });
    expect(result.context).toHaveLength(0);
  });

  it('holds out explicit Weiss title-year conflicts while retaining candidates with no title year for review', async () => {
    const response = new Response(JSON.stringify({
      total_count: 2,
      data: [{
        id: 48137410,
        auction_id: 1803423,
        number: '88',
        name: 'Star Wars (1982) VHS CGC 9.4 A+ Sealed',
        is_completed: true,
        leading_bid_amount_cents: 1_000_000,
        auction: { id: 1803423, name: 'Media Auction', is_completed: true, completes_at: 1788998400, currency_code: 'USD' },
      }, {
        id: 48137411,
        auction_id: 1803423,
        number: '89',
        name: 'Star Wars VHS CGC 9.4 A+ Sealed',
        is_completed: true,
        leading_bid_amount_cents: 900_000,
        auction: { id: 1803423, name: 'Media Auction', is_completed: true, completes_at: 1788998400, currency_code: 'USD' },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots' });
    vi.stubGlobal('fetch', vi.fn(async () => response));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'weiss',
      title: 'Star Wars Graded CGC 9.4',
      category: 'movies',
      grade: '9.4',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ year: '1990' }),
    });

    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ title: 'Star Wars VHS CGC 9.4 A+ Sealed', identityMatched: true, valuationEligible: true });
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ title: 'Star Wars (1982) VHS CGC 9.4 A+ Sealed', identityMatched: false, valuationEligible: false });
    expect(result.context[0]?.exclusionReason).toMatch(/Year conflicts with the selected item \(1982 vs 1990\)/i);
  });

  it('keeps a Weiss signed photo out of a signed-baseball valuation', async () => {
    const response = new Response(JSON.stringify({
      total_count: 1,
      data: [{
        id: 48137393,
        auction_id: 1803424,
        number: '42',
        name: 'Barry Bonds Autographed Baseball Photos',
        description_html: 'Barry Bonds signed photograph lot, authenticated.',
        is_completed: true,
        leading_bid_amount_cents: 125000,
        auction: { id: 1803424, name: 'Sports Memorabilia Auction', is_completed: true, completes_at: 1788998400, currency_code: 'USD' },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots' });
    vi.stubGlobal('fetch', vi.fn(async () => response));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'weiss',
      title: 'Barry Bonds signed baseball',
      category: 'autographs',
      itemDetails: JSON.stringify({ signer: 'Barry Bonds', signedItemType: 'Baseball', authenticationCompany: 'BAS' }),
    });

    expect(result.sales).toHaveLength(0);
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ identityMatched: false, valuationEligible: false, completed: true });
    expect(result.context[0]?.exclusionReason).toMatch(/signed photo|signed photograph|target is a signed baseball/i);
  });

  it('keeps a Weiss multi-baseball lot out of a single signed-baseball valuation', async () => {
    const response = new Response(JSON.stringify({
      total_count: 1,
      data: [{
        id: 48137394,
        auction_id: 1803425,
        number: '482',
        name: '(36) Signed Baseballs',
        description_html: 'Thirty-six signed baseballs from a private collection.',
        is_completed: true,
        leading_bid_amount_cents: 32000,
        auction: { id: 1803425, name: 'Sports Memorabilia Auction', is_completed: true, completes_at: 1788998400, currency_code: 'USD' },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots' });
    vi.stubGlobal('fetch', vi.fn(async () => response));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'weiss',
      title: 'Barry Bonds signed baseball',
      category: 'autographs',
      itemDetails: JSON.stringify({ signer: 'Barry Bonds', signedItemType: 'Baseball', authenticationCompany: 'BAS' }),
    });

    expect(result.sales).toHaveLength(0);
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ identityMatched: false, valuationEligible: false, completed: true });
    expect(result.context[0]?.exclusionReason).toMatch(/multi-item|lot filter|single item/i);
  });

  it('reports Weiss HTTP 403 without retrying or displaying a synthetic result', async () => {
    const fetchMock = vi.fn(async () => new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/plain' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace(weissComic);

    expect(result.status).toBe('error');
    expect(result.sales).toEqual([]);
    expect(result.context).toEqual([]);
    expect(result.messages.join(' ')).toMatch(/HTTP 403/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('runs one capped public Goldin title search, preserves dollar-denominated bids, and retains mismatches as context-only', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      searchalgolia: {
        total: 33,
        lots: [
          {
            lot_id: 'goldin-mario-1',
            lot_number: 611,
            meta_slug: '1990-nes-nintendo-usa-super-mario-bros-3-right-bros-sealed-video-gamegemqt',
            title: '1990 NES Nintendo Super Mario Bros. 3 (USA) Sealed Video Game - WATA 9.6/A++',
            status: 'Completed_Sold',
            current_price: 28000,
            buyer_premium: 20,
            end_timestamp: '2021-05-22T02:30:00Z',
            image_url: 'https://images.example.test/goldin-mario.jpg',
          },
          {
            lot_id: 'goldin-mario-2',
            lot_number: 638,
            meta_slug: '1996-n64-nintendo-64-usa-super-mario-64-sealed-video-game-wata-9-2-ah4ckb',
            title: '1996 N64 Nintendo 64 Super Mario 64 (USA) Sealed Video Game - WATA 9.2/A+',
            status: 'Completed_Sold',
            current_price: 14170,
            buyer_premium: 20,
            end_timestamp: '2022-05-22T02:30:00Z',
            primary_image_name: 'e6b1232d-8b3f-46a3-830d-3ae82823036f',
          },
        ],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace(videoGame);
    expect(result.status).toBe('success');
    expect(result.recordCap).toBe(50);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({
      completed: true,
      price: 33600,
      winningBid: 28000,
      buyerPremiumPercentage: 20,
      buyerPremiumIncluded: true,
      url: 'https://goldin.co/item/1990-nes-nintendo-usa-super-mario-bros-3-right-bros-sealed-video-gamegemqt',
      valuationEligible: true,
      imageUrl: 'https://images.example.test/goldin-mario.jpg',
    });
    expect(result.context).toHaveLength(1);
    expect(result.context[0]?.imageUrl).toBe('https://d2tt46f3mh26nl.cloudfront.net/public/Lots/goldin-mario-2/e6b1232d-8b3f-46a3-830d-3ae82823036f@1x');
    expect(result.context[0]?.exclusionReason).toMatch(/identity-token threshold|grade conflicts/i);
    expect(fetchMock).toHaveBeenCalledWith('https://d1wu47wucybvr3.cloudfront.net/api/lots_v2', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ search: { queryType: 'Highest_Bids', keyword: 'Super Mario Bros. 3 NES 1990', size: 50, from: 0, show_only: 'Sold', hasAnalyticsConsent: false } }),
    }));
  });

  it('matches a DareDevil target against a Daredevil Goldin title without splitting the series name', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      searchalgolia: {
        total: 1,
        lots: [{
          lot_id: 'goldin-daredevil-168',
          lot_number: 168,
          meta_slug: 'daredevil-168-1981-cgc-98',
          title: 'Daredevil #168 (1981 Marvel) - CGC 9.8 - Origin/1st Appearance of Elektra - White pages',
          status: 'Completed_Sold',
          current_price: 125500,
          buyer_premium: 22,
          end_timestamp: '2024-04-13T02:30:00Z',
        }],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin',
      title: 'DareDevil #168',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'DareDevil', issueNumber: '168', publicationYear: '1981', publisher: 'Marvel' }),
    });
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]?.matchedTokens).toContain('daredevil');
  });

  it('matches Goldin sports-card titles when player spacing differs from structured fields', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ searchalgolia: { lots: [{
      lot_id: 'goldin-mcgwire-1985-401',
      meta_slug: '1985-topps-1984-usa-baseball-team-401-mark-mc-gwire-rookie-card-psa-gem-mt-10',
      title: '1985 Topps (1984 USA Baseball Team) #401 Mark Mc Gwire Rookie Card - PSA GEM MT 10',
      status: 'Completed_Sold',
      current_price: 2150,
      buyer_premium: 20,
      end_timestamp: '2022-10-09T00:00:00Z',
    }] } }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: '1985 Topps #401 Mark McGwire Rookie Card PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1985', manufacturer: 'Topps', setName: 'Topps', cardNumber: '401', player: 'Mark McGwire' }),
    });
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ identityMatched: true, valuationEligible: true, price: 2580 });
  });

  it('rejects a Goldin Tiffany parallel when the selected sports card is regular Topps', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ searchalgolia: { lots: [{
      lot_id: 'goldin-mcgwire-tiffany',
      meta_slug: '1985-topps-tiffany-401-mark-mcgwire-psa-10',
      title: "1985 Topps Tiffany #401 Mark McGwire Rookie Card - PSA GEM MT 10",
      status: 'Completed_Sold',
      current_price: 12000,
      buyer_premium: 20,
      end_timestamp: '2026-09-26T00:00:00Z',
    }] } }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin', title: '1985 Topps #401 Mark McGwire Rookie Card PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1985', manufacturer: 'Topps', setName: 'Topps', cardNumber: '401', player: 'Mark McGwire' }),
    });
    expect(result.sales).toHaveLength(0);
    expect(result.context[0]).toMatchObject({ identityMatched: false, valuationEligible: false });
    expect(result.context[0]?.exclusionReason).toMatch(/card variation conflicts.*tiffany/i);
  });

  it('rejects a Goldin CGC Signature Series 9.6 when the selected comic is CGC 9.8', async () => {
    const comic = {
      sourceId: 'goldin' as const,
      title: 'X-Men #137 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publisher: 'Marvel' }),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      searchalgolia: {
        lots: [{
          lot_id: 'goldin-xmen-98',
          meta_slug: 'x-men-137-cgc-98-example',
          title: 'X-Men #137 (1980 Marvel) - CGC 9.8 - Death of Phoenix',
          status: 'Completed_Sold',
          current_price: 400,
          buyer_premium: 20,
          end_timestamp: '2025-05-08T00:00:00Z',
        }, {
          lot_id: 'goldin-xmen-96',
          meta_slug: 'x-men-137-cgc-signature-series-96-example',
          title: 'X-Men #137 (1980 Marvel) - CGC Signature Series 9.6 - Death of Phoenix',
          status: 'Completed_Sold',
          current_price: 250,
          buyer_premium: 20,
          end_timestamp: '2025-05-09T00:00:00Z',
        }],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace(comic);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]?.grade).toBe('9.8');
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ grade: '9.6', identityMatched: false });
    expect(result.context[0]?.exclusionReason).toMatch(/grade conflicts/i);
  });

  it('rejects a same-grade CGC Signature Series lot when the selected comic is not signed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ searchalgolia: { lots: [{
      lot_id: 'goldin-edge-signed',
      meta_slug: 'edge-spider-verse-2-cgc-signature-series-98',
      title: 'Edge of Spider-Verse #2 (2014 Marvel) Variant Edition - CGC Signature Series 9.8 - Signed by Stan Lee',
      status: 'Completed_Sold',
      current_price: 4500,
      buyer_premium: 20,
      end_timestamp: '2025-05-08T00:00:00Z',
    }] } }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin',
      title: 'Edge of Spider-Verse #2 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'Edge of Spider-Verse', issueNumber: '2', year: '2014', signed: 'No' }),
    });

    expect(result.sales).toHaveLength(0);
    expect(result.context[0]).toMatchObject({ grade: '9.8', identityMatched: false });
    expect(result.context[0]?.exclusionReason).toMatch(/autograph|signature not declared/i);
  });

  it('rejects a Goldin signed lot with an additional signer not on the target item', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ searchalgolia: { lots: [{
      lot_id: 'goldin-asm-extra-signer',
      meta_slug: 'amazing-spider-man-300-extra-signer',
      title: 'Amazing Spider-Man #300 (1988 Marvel) - CGC Signature Series 9.6 - Signed by Stan Lee, David Michelinie, Todd McFarlane - Origin and 1st Full Appearance',
      status: 'Completed_Sold',
      current_price: 1900,
      buyer_premium: 22,
      end_timestamp: '2026-02-25T00:00:00Z',
    }] } }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin',
      title: 'The Amazing Spider-Man #300 CGC 9.6 Signed',
      category: 'comics',
      grade: '9.6',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'The Amazing Spider-Man', issueNumber: '300', year: '1988', signed: 'Yes', signers: ['Stan Lee'] }),
    });

    expect(result.sales).toHaveLength(0);
    expect(result.context[0]?.identityMatched).toBe(false);
    expect(result.context[0]?.exclusionReason).toMatch(/signature name/i);
  });

  it('keeps Goldin’s $425,000 Jordan winning bid in dollars before calculating the $510,000 all-in amount', async () => {
    const jordanRookie = {
      sourceId: 'goldin' as const,
      title: '1986-87 Fleer #57 Michael Jordan Rookie Card PSA GEM MT 10',
      category: 'sports_cards',
      grade: '10',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1986-87', cardNumber: '57', player: 'Michael Jordan' }),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      searchalgolia: {
        lots: [{
          lot_id: 'goldin-jordan-1',
          lot_number: 57,
          meta_slug: '1986-87-fleer-57-michael-jordan-rookie-card-psa-gem-mt-10eim16',
          title: '1986-87 Fleer #57 Michael Jordan Rookie Card – PSA GEM MT 10',
          status: 'Completed_Sold',
          current_price: 425000,
          buyer_premium: 20,
          end_timestamp: '2021-04-07T01:14:42Z',
        }, {
          lot_id: 'goldin-jordan-complete-set',
          lot_number: 58,
          meta_slug: '1986-87-fleer-basketball-psa-graded-high-grade-complete-set-132-includzfnwa',
          title: '1986-87 Fleer Basketball PSA-Graded Near Complete Set (131/132) – Includes #57 Michael Jordan Rookie Card PSA GEM MT 10',
          status: 'Completed_Sold',
          current_price: 425000,
          buyer_premium: 20,
          end_timestamp: '2022-03-13T03:30:11Z',
        }],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace(jordanRookie);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({
      winningBid: 425000,
      buyerPremiumPercentage: 20,
      price: 510000,
      buyerPremiumIncluded: true,
    });
    expect(result.context).toHaveLength(1);
    expect(result.context[0]?.exclusionReason).toMatch(/single item versus lot\/bundle differs/i);
  });

  it('reads a public Goldin direct-lot response, calculates all-in context, and preserves buyer-premium transparency', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      auction_title: 'Goldin September 2021 Auction',
      lot: {
        lot_id: '109637',
        lot_number: 48,
        title: '1990 NES Nintendo (USA) "Super Mario Bros. 3" Right Variation Sealed Video Game - WATA 9.6/A++',
        description: 'Encapsulated and graded 9.6 by WATA Games. Manufactured by Nintendo in 1990. Complete with original box.',
        status: 'Completed_Sold',
        final_price: 28000,
        buyer_premium: '20',
        end_timestamp: '2021-09-19T00:40:00Z',
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace({ ...videoGame, sourceUrl: goldinMarioLotUrl });
    expect(result.status).toBe('success');
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({
      sourceId: 'goldin',
      completed: true,
      price: 33600,
      winningBid: 28000,
      buyerPremiumPercentage: 20,
      buyerPremiumIncluded: true,
      priceBasis: 'closed',
      currency: 'USD',
      valuationEligible: true,
      itemDetails: { brand: 'Nintendo', year: '1990', complete: 'yes' },
      descriptionMetadataFields: expect.arrayContaining(['brand', 'complete']),
    });
    expect(result.messages.join(' ')).toMatch(/Winning bid \$28,000 plus 20% buyer premium equals displayed all-in analyzer price \$33,600/i);
  });

  it('uses Goldin direct-lot description text to fill an unknown Sports Card Rookie Card field', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      auction_title: 'Goldin Sports Card Auction',
      lot: {
        lot_id: 'goldin-mcgwire-description',
        lot_number: 401,
        title: '1985 Topps #401 Mark McGwire PSA GEM MT 10',
        description: '1985 Topps #401 Mark McGwire Rookie Card. PSA GEM MT 10.',
        status: 'Completed_Sold',
        final_price: 2150,
        buyer_premium: '20',
        end_timestamp: '2022-10-09T00:00:00Z',
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const result = await lookupSpecialistMarketplace({
      sourceId: 'goldin',
      sourceUrl: 'https://goldin.co/item/1985-topps-mark-mcgwire-401',
      title: '1985 Topps #401 Mark McGwire PSA 10',
      category: 'sports_cards',
      grade: '10',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1985', manufacturer: 'Topps', cardNumber: '401', player: 'Mark McGwire', rookieCard: 'unknown' }),
    });
    expect(result.sales[0]).toMatchObject({
      itemDetails: expect.objectContaining({ rookieCard: 'yes' }),
      descriptionMetadataFields: expect.arrayContaining(['rookieCard']),
    });
  });

  it('hard-stops a source without a verified public completed-sale request contract', () => {
    const request = buildSpecialistMarketplaceRequest({ ...videoGame, sourceId: 'heritage' });
    expect(request.url).toBeNull();
    expect(request.error).toMatch(/source is not registered/i);
  });

  it('does not attempt the removed Alexander past-results query', () => {
    const request = buildSpecialistMarketplaceRequest({
      sourceId: 'alexander_historical',
      title: 'Donald Trump Signed Photograph',
      category: 'autographs',
    });
    expect(request.url).toBeNull();
    expect(request.error).toMatch(/source is not registered/i);
  });

  it('parses Theriault’s structured sold lot payload instead of requiring rendered lot anchors', () => {
    const input = {
      sourceId: 'theriaults' as const,
      title: '1960 Blonde #4 Ponytail Barbie Doll',
      category: 'vintage_toys',
      itemType: 'action_figure___doll',
      itemDetails: JSON.stringify({ year: '1960', toyName: 'Barbie' }),
    };
    const requestUrl = 'https://www.theriaults.com/events/event/298/marquis-barbie-returns-again-sunday-december-7-2025';
    const html = `<div data-page='${JSON.stringify({
      component: '@clientUi::Event/Event',
      props: {
        event: { title: 'Marquis: Barbie Returns Again' },
        listings: { data: [
          {
            id: 79951,
            lot_number: '1',
            title: '1960 Blonde #4 Ponytail Barbie Doll in Plantation Belle Costume',
            description: 'Manufactured by Mattel in 1960. Condition: excellent. Includes original stand and shoes.',
            status: 'sold',
            is_sold: true,
            sold_price: 400,
            highest_bid_amount: '400.00',
            end_time: '2025-12-07T16:03:38.000000Z',
            url: '/events/listing/79951/1960-blonde-4-ponytail-barbie-doll-in-plantation-belle-costume',
            hero: 'https://vapor-theriaults-production.s3.amazonaws.com/95656/conversions/001-xl.jpg',
          },
          { id: 79952, lot_number: '2', title: 'Passed Barbie accessory lot', status: 'passed', is_sold: false, end_time: '2025-12-07T16:04:00.000000Z' },
        ] },
      },
    }).replace(/'/g, '&apos;')}'></div>`;
    const result = parseSpecialistMarketplaceHtml('theriaults', html, input, requestUrl);
    expect(result.status).toBe('success');
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({
      lotId: '1', price: 400, winningBid: 400, currency: 'USD', completed: true,
      date: '2025-12-07T16:03:38.000Z',
      url: 'https://www.theriaults.com/events/listing/79951/1960-blonde-4-ponytail-barbie-doll-in-plantation-belle-costume',
      imageUrl: 'https://vapor-theriaults-production.s3.amazonaws.com/95656/conversions/001-xl.jpg',
      valuationEligible: true,
    });
    expect(result.sales[0]?.auctionName).toBe('Marquis: Barbie Returns Again');
    expect(result.sales[0]?.itemDetails).toMatchObject({
      brand: 'Mattel', year: '1960', condition: 'excellent', accessoriesIncluded: 'original stand and shoes',
    });
    expect(result.context).toHaveLength(1);
  });

  it('keeps explicit Theriault’s structured metadata over conflicting title or description evidence', () => {
    const input = {
      sourceId: 'theriaults' as const,
      title: '1960 Blonde #4 Ponytail Barbie Doll',
      category: 'vintage_toys',
      itemType: 'action_figure___doll',
    };
    const requestUrl = 'https://www.theriaults.com/events/event/298/barbie';
    const html = `<div data-page='${JSON.stringify({ props: { event: { title: 'Barbie' }, listings: { data: [{
      id: 1, lot_number: '1', title: '1960 Barbie Doll', brand: 'Hasbro', year: '1979',
      description: 'Manufactured by Mattel in 1960. Condition: good. Includes original stand.',
      status: 'sold', is_sold: true, sold_price: 100,
    }] } } }).replace(/'/g, '&apos;')}'></div>`;
    const result = parseSpecialistMarketplaceHtml('theriaults', html, input, requestUrl);
    const record = result.sales[0] ?? result.context[0];
    expect(record?.itemDetails).toMatchObject({ brand: 'Hasbro', year: '1979' });
    expect(record?.itemDetails?.condition).toBe('good');
  });

  it('automatically searches bounded Theriault’s archives and matching event pages', async () => {
    const input = {
      sourceId: 'theriaults' as const,
      title: '1960 Blonde #4 Ponytail Barbie Doll',
      category: 'vintage_toys',
      itemType: 'action_figure___doll',
      itemDetails: JSON.stringify({ year: '1960', toyName: 'Barbie' }),
    };
    expect(buildSpecialistMarketplaceRequest(input).url).toMatch(/https:\/\/www\.theriaults\.com\/events\/archive\/20\d{2}/);
    const archiveHtml = `<div data-page='${JSON.stringify({ props: { events: [{ id: 297, title: 'Marquis: The Art Doll Collection of Richard Simmons', description: 'Contemporary art dolls and figural art.', slug: 'marquis-the-art-doll-collection-of-richard-simmons-cataloged-auction' }, { id: 298, title: 'Marquis: Barbie Returns Again', description: 'Fine examples from the Barbie golden years.', slug: 'marquis-barbie-returns-again-sunday-december-7-2025' }] } }).replace(/'/g, '&apos;')}'></div>`;
    const eventHtml = `<div data-page='${JSON.stringify({ props: { event: { title: 'Marquis: Barbie Returns Again' }, listings: { data: [{ id: 79951, lot_number: '1', title: '1960 Blonde #4 Ponytail Barbie Doll in Plantation Belle Costume', description: 'Mattel, 1960.', status: 'sold', is_sold: true, sold_price: 400, end_time: '2025-12-07T16:03:38.000000Z', url: '/events/listing/79951/barbie', hero: 'https://vapor-theriaults-production.s3.amazonaws.com/95656/conversions/001-xl.jpg' }] } } }).replace(/'/g, '&apos;')}'></div>`;
    const fetchMock = vi.fn(async (url: string) => {
      const response = new Response(/\/events\/archive\//.test(url) ? archiveHtml : eventHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      Object.defineProperty(response, 'url', { value: url });
      return response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace(input);
    expect(result.status).toBe('success');
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]?.price).toBe(400);
    expect(result.sales[0]?.valuationEligible).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls.filter(([url]) => /\/events\/archive\//.test(url as string))).toHaveLength(5);
    expect(fetchMock.mock.calls.some(([url]) => /marquis-barbie-returns-again/i.test(url as string))).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => /richard-simmons/i.test(url as string))).toBe(false);
  });

  it('does not query Theriault’s for non-Action Figure/Doll Vintage Toys item types', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace({
      sourceId: 'theriaults',
      title: '1985 LEGO Castle Set',
      category: 'vintage_toys',
      itemType: 'lego',
      itemDetails: JSON.stringify({ setNumber: '6080' }),
    });
    expect(result.status).toBe('not_applicable');
    expect(result.sales).toEqual([]);
    expect(result.messages.join(' ')).toMatch(/Action Figure \/ Doll item type/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

});

describe("Comic Book Realm CGC guide context adapter", () => {
  const comic = {
    sourceId: "comic_book_realm" as const,
    title: "X-Men #137",
    category: "comics",
    grade: "9.8",
    certificationCompany: "CGC",
    itemDetails: JSON.stringify({
      issueNumber: "137",
      year: "1980",
      title: "X-Men",
    }),
  };
  const cbrUrl =
    "https://comicbookrealm.com/cgc-analyzer/comic/id/535/marvel-comics-x-men-137";
  it("builds an automatic public CGC Analyzer search and preserves direct issue support", () => {
    expect(buildSpecialistMarketplaceRequest(comic)).toMatchObject({
      url: "https://comicbookrealm.com/cgc-analyzer/search-results/X-Men%20137",
      error: null,
    });
    expect(
      buildSpecialistMarketplaceRequest({ ...comic, sourceUrl: cbrUrl })
    ).toEqual({ url: cbrUrl, error: null });
    expect(
      buildSpecialistMarketplaceRequest({
        ...comic,
        sourceUrl: "https://comicbookrealm.com/series/113/535/x-men-137",
      }).url
    ).toBeNull();
  });
  it("includes issue number when the inventory uses issueNo and comicTitle aliases", () => {
    expect(buildSpecialistMarketplaceRequest({
      ...comic,
      title: "DareDevil 1st Electra",
      itemDetails: JSON.stringify({ comicTitle: "DareDevil", issueNo: "168", publisher: "Marvel" }),
    })).toMatchObject({
      url: "https://comicbookrealm.com/cgc-analyzer/search-results/Dare%20Devil%20168",
      error: null,
    });
  });
  it("selects the exact non-facsimile issue from public search results", () => {
    const searchHtml = `<a href="/cgc-analyzer/comic/id/209295/marvel-comics-x-men-facsimile-edition-137">The X-Men #137 Marvel Comics</a><a href="/cgc-analyzer/comic/id/535/marvel-comics-x-men-137">The X-Men #137 Marvel Comics</a><a href="/cgc-analyzer/comic/id/344706/editions-heritage-x-men-137-french-canadian-edition">X-Men #137 Editions Heritage</a>`;
    expect(resolveComicBookRealmAnalyzerUrl(searchHtml, comic, "https://comicbookrealm.com/cgc-analyzer/search-results/X-Men%20137")).toBe(cbrUrl);
  });
  it("does not confuse the base Star Wars series with Return of the Jedi", () => {
    const starWars = {
      sourceId: "comic_book_realm" as const,
      title: "Star Wars #1",
      category: "comics",
      grade: "9.8",
      itemDetails: JSON.stringify({ issueNumber: "1", title: "Star Wars" }),
    };
    const searchHtml = `<a href="/cgc-analyzer/comic/id/1080/marvel-comics-star-wars-return-of-the-jedi-1">Star Wars: Return of the Jedi #1 Marvel Comics</a><a href="/cgc-analyzer/comic/id/570/marvel-comics-star-wars-1">Star Wars #1 Marvel Comics</a>`;
    expect(resolveComicBookRealmAnalyzerUrl(searchHtml, starWars, "https://comicbookrealm.com/cgc-analyzer/search-results/Star%20Wars%201")).toBe("https://comicbookrealm.com/cgc-analyzer/comic/id/570/marvel-comics-star-wars-1");
  });
  it("parses guide estimates and recorded-sale context without creating sold comps", () => {
    const html = `<html><head><title>X-Men #137 9/80 Marvel Comics (CGC Analyzer)</title></head><body><h1>X-Men #137 9/80 Marvel Comics (CGC Analyzer)</h1><table><tr><td>Certified Category:</td><td>Universal/Modern</td></tr><tr><td>Recorded Sales:</td><td>1,142</td></tr></table><table><tr><th>Grade</th><th>Population</th><th>Last Sale</th><th>Recorded Sales</th><th>Estimated Value</th><th>Raw Value</th></tr><tr><td>9.8</td><td>0</td><td>Sep 15, 2026</td><td>156</td><td>$455.00</td><td>*</td></tr><tr><td>9.6</td><td>0</td><td>Sep 8, 2026</td><td>295</td><td>$165.00</td><td>*</td></tr><tr><td>9.4</td><td>0</td><td>Sep 13, 2026</td><td>212</td><td>$120.00</td><td>*</td></tr></table></body></html>`;
    const result = parseSpecialistMarketplaceHtml(
      "comic_book_realm",
      html,
      comic,
      cbrUrl
    );
    expect(result.status).toBe("success");
    expect(result.sales).toEqual([]);
    expect(result.context).toHaveLength(3);
    expect(result.guideSummary).toMatchObject({
      totalRecordedSales: 1142,
      certifiedCategory: "Universal/Modern",
    });
    expect(result.guideRows?.[0]).toMatchObject({
      grade: "9.8",
      recordedSales: 156,
      estimatedValue: 455,
    });
    expect(result.context[0]).toMatchObject({
      price: 455,
      currency: "USD",
      valuationEligible: false,
      completed: false,
    });
    expect(result.context[0]?.exclusionReason).toMatch(
      /aggregated guide estimate/i
    );
  });

});
