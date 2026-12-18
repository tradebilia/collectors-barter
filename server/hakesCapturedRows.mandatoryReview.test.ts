import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupHakes } from './hakesMarketData';
const target = { sourceId: 'hakes' as const, title: 'Star Wars #1 CGC 9.8', category: 'comics', grade: '9.8', certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Star Wars', issueNumber: '1', publicationYear: '1977' }) };
const card = (index: number, title = 'STAR WARS #1 CGC 9.8', image = `<img src="/images/lot-${index}.jpg">`, status = 'Sold for $100 December 1, 2026') =>
  `<div class="gtm-visible_item" id="stl-${9000000 + index}"><a href="/online-auctions/hakes-auctions/public-lot-${9000000 + index}">${title}</a>${image}<p>Lot ${index} ${status}</p></div>`;
const ajax = (items: string) => new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('Hakes captured image retention and independent identity holds', () => {
  it('keeps all downloaded image cards after row 24 and title-mismatched cards as held context', async () => {
    const cards = Array.from({ length: 31 }, (_, index) => card(index, index === 29 ? 'G.I. JOE COBRA VEHICLE' : undefined));
    const fetchMock = vi.fn(async () => ajax(cards.join('')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupHakes(target);
    expect(result.sales).toHaveLength(30);
    expect(result.context).toHaveLength(1);
    expect(result.context[0]).toMatchObject({ identityMatched: false, valuationEligible: false, completed: true,
      price: 100, imageUrl: 'https://www.hakes.com/images/lot-29.jpg' });
    expect(result.context[0].marketUseHoldReasons).toEqual([result.context[0].exclusionReason]);
    expect(result.sales.some(row => row.imageUrl?.endsWith('lot-30.jpg'))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not exhaust captured parsing when its 12-detail acquisition budget is exhausted', async () => {
    const cards = Array.from({ length: 30 }, (_, index) => card(index, undefined,
      index < 15 ? '' : `<img data-src="/images/lazy-${index}.jpg">`, 'Login for Price December 1, 2026'));
    const fetchMock = vi.fn(async (url: any) => {
      if (String(url).includes('/search/search?')) return ajax(cards.join(''));
      if (String(url).includes('/online-auctions/')) return new Response('<a id="lot-image" href="https://s1.img.bidsquare.com/detail.jpg"></a><p>Login for Price</p>', { status: 200 });
      throw new Error('Unexpected fetch outside existing acquisition policy');
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupHakes(target);
    expect([...result.sales, ...result.context]).toHaveLength(30);
    expect(fetchMock).toHaveBeenCalledTimes(13);
    expect(result.context[29]).toMatchObject({ imageUrl: 'https://www.hakes.com/images/lazy-29.jpg', valuationEligible: false, price: null });
    expect(result.context[13].imageUrl).toBeNull();
  });

  it('does not spend detail requests on title-held cards, and reads lazy srcsets without retrieval', async () => {
    const fetchMock = vi.fn(async () => ajax(card(1, 'Unrelated item', '<img srcset="/images/one.jpg 1x, /images/two.jpg 2x">', 'Login for Price')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupHakes(target);
    expect(result.sales).toHaveLength(0);
    expect(result.context[0]).toMatchObject({ imageUrl: 'https://www.hakes.com/images/one.jpg', identityMatched: false, valuationEligible: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not create new detail retrieval after the original 24 matching-card window', async () => {
    const first = Array.from({ length: 24 }, (_, index) => card(index));
    const fetchMock = vi.fn(async () => ajax([...first, card(24, undefined, '<img src="/images/later.jpg">', 'Login for Price')].join('')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupHakes(target);
    expect([...result.sales, ...result.context]).toHaveLength(25);
    expect(result.context[0]).toMatchObject({ imageUrl: 'https://www.hakes.com/images/later.jpg', price: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
