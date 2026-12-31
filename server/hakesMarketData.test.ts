import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildHakesSearchQueryForTest, lookupHakes } from './hakesMarketData';
import { getSandboxSpecialistSource, isSandboxSpecialistSourceApplicable } from '../shared/sandboxSpecialistSources';

const target = {
  title: 'Star Wars #1 CGC 9.8',
  category: 'comics',
  grade: '9.8',
  certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Star Wars', issueNumber: '1', publicationYear: '1977' }),
};
const videoGameTarget = {
  title: 'Super Mario Bros. 3 sealed game PSA 9',
  category: 'video_games',
  grade: '9',
  certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros. 3', platform: 'NES', releaseYear: '1990' }),
};

afterEach(() => vi.restoreAllMocks());

describe('Hake’s full public catalog adapter', () => {
  it('uses structured fields rather than the free-form title', () => {
    expect(buildHakesSearchQueryForTest(target)).toBe('Star Wars 1 1977');
    expect(buildHakesSearchQueryForTest(target)).not.toContain('CGC');
  });

  it('omits year from the shared Board Games query used by Hake’s', () => {
    const boardGame = {
      title: '1985 HeroQuest Milton Bradley Board Game',
      category: 'vintage_toys',
      itemType: 'board_game___puzzle',
      itemDetails: JSON.stringify({ year: '1985', gamePuzzleName: 'HeroQuest', brand: 'Milton Bradley' }),
    };
    expect(buildHakesSearchQueryForTest(boardGame)).toBe('HeroQuest Milton Bradley');
    expect(buildHakesSearchQueryForTest(boardGame)).not.toContain('1985');
  });

  it('maps every applicable pop-culture Tradebilia category and exposes the completed-sale valuation gate', () => {
    const source = getSandboxSpecialistSource('hakes');
    expect(source?.searchContract).toBe('automatic_title_search');
    for (const category of ['comics', 'sports cards', 'vintage toys', 'music', 'autographs', 'disney pins', 'pokemon']) {
      expect(isSandboxSpecialistSourceApplicable('hakes', category), category).toBe(true);
    }
    expect(isSandboxSpecialistSourceApplicable('hakes', 'movies')).toBe(false);
    expect(isSandboxSpecialistSourceApplicable('hakes', 'video games')).toBe(false);
    expect(isSandboxSpecialistSourceApplicable('hakes', 'coins')).toBe(false);
    expect(source?.evidenceMode).toBe('valuation_candidate');
  });

  it('parses bounded closed-catalog candidates and never marks them valuation-eligible', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/september-2026-pop-culture-auction-24709/catalog">View Catalog</a>`;
    const catalogHtml = `
      <html><head><title>September 2026 Pop Culture Auction</title></head><body>
        <div class="gtm-visible_item" id="stl-9830655">
          <a href="https://www.hakes.com/online-auctions/hakes-auctions/star-wars-1-cgc-98-9830655">STAR WARS #1 CGC 9.8</a>
          <img src="/images/star-wars.jpg" />
          Lot 4 Sold for $2,400 September 30, 2026
        </div>
      </body></html>`;
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(target);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/search/search?');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('filters=7');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/catalog?search=Star+Wars+1+1977');
    expect(result.status).toBe('success');
    expect(result.query).toBe('Star Wars 1 1977');
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ title: 'STAR WARS #1 CGC 9.8', price: 2400, completed: true, identityMatched: true, valuationEligible: false, priceBasis: 'closed' });
    expect(result.sales[0]?.buyerPremiumIncluded).toBeNull();
    expect(result.messages[0]).toMatch(/context-only/i);
  });

  it('keeps active/current-bid catalog records in context and does not treat asking prices as sales', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/current/catalog">View Catalog</a>`;
    const catalogHtml = `<div class="gtm-visible_item" id="stl-1234567"><a href="/online-auctions/hakes-auctions/star-wars-1-1234567">STAR WARS #1</a> Lot 1 Current Bid $500 Register to Bid</div>`;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(target);
    expect(result.sales).toHaveLength(0);
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ completed: false, price: null, valuationEligible: false });
  });

  it('does not display unrelated lots returned by a catalog search', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/september-2026-pop-culture-auction-24709/catalog">View Catalog</a>`;
    const catalogHtml = `<div class="gtm-visible_item" id="stl-1234567"><a href="/online-auctions/hakes-auctions/gi-joe-1234567">G.I. JOE COBRA VEHICLE</a> Lot 1 Sold for $500 September 30, 2026</div>`;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(target);
    expect(result.sales).toHaveLength(0);
    expect(result.context).toHaveLength(0);
    expect(result.messages[0]).toMatch(/0 passed completed-sale and identity checks/i);
  });

  it('retains a matching closed lot when Hake’s hides the realized price', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/september-2026-pop-culture-auction-24709/catalog">View Catalog</a>`;
    const catalogHtml = `<div class="gtm-visible_item" id="stl-1234567"><a href="/online-auctions/hakes-auctions/star-wars-1-1234567">STAR WARS #1 CGC 9.8</a> Lot 1 Login for Price September 30, 2026</div>`;
    const detailHtml = `<html><body><h1>STAR WARS #1 CGC 9.8</h1><a id="lot-image" href="https://s1.img.bidsquare.com/item/xl/3996/39966981.jpeg?t=1XjCLL">Hover to zoom</a><p>Auction ended. Bidding has ended for this item. Login for Price.</p></body></html>`;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(detailHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(target);
    expect(result.sales).toHaveLength(0);
    expect(result.context[0]).toMatchObject({ title: 'STAR WARS #1 CGC 9.8', imageUrl: 'https://s1.img.bidsquare.com/item/xl/3996/39966981.jpeg?t=1XjCLL', price: null, completed: false, valuationEligible: false });
    expect(result.context[0]?.exclusionReason).toMatch(/hidden behind Login for Price/i);
  });

  it('parses Hake’s structured hammer price and reports the 20% premium-inclusive amount', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/september-2026-pop-culture-auction-24709/catalog">View Catalog</a>`;
    const catalogHtml = `<div class="gtm-visible_item" id="stl-1234567"><a href="/online-auctions/hakes-auctions/star-wars-1-1234567">STAR WARS #1 CGC 9.8</a> Lot 1 Login for Price September 30, 2026</div>`;
    const detailHtml = `<html><head><script type="application/ld+json">{"@type":"Product","offers":{"price":625,"priceCurrency":"USD","availability":"SoldOut"}}</script></head><body><h1>STAR WARS #1 CGC 9.8</h1><p>Login for Price</p></body></html>`;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(detailHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(target);
    expect(result.sales[0]).toMatchObject({ completed: true, price: 750, currency: 'USD', winningBid: 625, buyerPremiumPercentage: 20, buyerPremiumIncluded: true, valuationEligible: false });
    expect(result.sales[0]?.exclusionReason).toMatch(/context-only/i);
  });

  it('accepts a WATA lot for a PSA video-game target', async () => {
    const pastHtml = `<a href="/auctions/hakes-auctions/september-2026-pop-culture-auction-24709/catalog">View Catalog</a>`;
    const catalogHtml = `<div class="gtm-visible_item" id="stl-7654321"><a href="/online-auctions/hakes-auctions/super-mario-bros-3-wata-9-7654321">1990 NES Super Mario Bros. 3 Sealed Video Game WATA 9</a> Lot 2 Sold for $900 September 30, 2026</div>`;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(pastHtml, { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(catalogHtml, { status: 200, headers: { 'content-type': 'text/html' } }));

    const result = await lookupHakes(videoGameTarget);
    expect(result.sales[0]).toMatchObject({ certificationCompany: 'WATA', identityMatched: true, valuationEligible: false });
  });
});
