import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildComicConnectSearchQueries, lookupComicConnectSold, parseComicConnectSoldHtml, resetComicConnectQueryLearningForTests } from './comicConnectMarketData';

const base = 'https://www.comicconnect.com';
const input = { title: 'Edge of the Spider-Verse #2', category: 'comics', grade: '9.8', itemDetails: JSON.stringify({ comicTitle: 'Edge of the Spider-Verse', issueNumber: '2', facsimile: 'No' }) };
const title = 'EDGE OF THE SPIDER-VERSE #2';
const card = (id: number, image = '<img src="/img/loader.svg">', name = title, grade = 'Marvel CGC NM/M: 9.8') => `<div class="itempreview details listingbox"><div class="mainimg"><a href="/item/${id}">${image}</a></div><div class="titleline">${name}</div><div class="grade">${grade}</div><div class="comments wrap">First appearance <b>original description</b></div><div class="endednotice">Sold on Tuesday, 01/02/2024 2:00 PM</div><span class="val prc">$125</span></div>`;
const detail = (id: number, image: string, extra = '') => `<html><head><link rel="canonical" href="${base}/item/${id}"></head><body><div class="itemgallery" data-lot-id="${id}">${image}</div>${extra}</body></html>`;
const rows = (result: ReturnType<typeof parseComicConnectSoldHtml>) => [...result.sales, ...result.context];
const htmlResponse = (html: string, init: ResponseInit = {}) => new Response(html, { ...init, headers: { 'content-type': 'text/html', ...init.headers } });
function mockHttp(browse: string, getDetail: (url: URL, init?: RequestInit) => Promise<Response> | Response) {
  const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/browse/') return htmlResponse(browse);
    return getDetail(parsed, init);
  });
  vi.stubGlobal('fetch', http);
  return http;
}

beforeEach(() => { resetComicConnectQueryLearningForTests(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('ComicConnect card-owned public photos', () => {
  it.each(['data-src', 'data-original', 'data-lazy-src'])('prefers actual %s over the loading SVG and preserves originals', (attribute) => {
    const result = parseComicConnectSoldHtml(card(100, `<img src="/img/loader.svg" ${attribute}="/coverimages/100-front.jpg?width=900&amp;quality=90">`), input);
    const row = rows(result)[0];
    expect(row.imageUrl).toBe(`${base}/coverimages/100-front.jpg?width=900&quality=90`);
    expect(row).toMatchObject({ lotId: '100', title, grade: 'Marvel CGC NM/M: 9.8', price: 125, date: 'Tuesday, 01/02/2024 2:00 PM', url: `${base}/item/100`, completed: true, identityMatched: true, valuationEligible: true });
    expect(row.rawMetadata?.description).toBe('First appearance <b>original description</b>');
    expect(row.description).toBe('First appearance original description');
  });

  it('reads picture/source and srcset URLs without guessing a CDN path', () => {
    const result = parseComicConnectSoldHtml(card(100, '<picture><source data-srcset="/img/loader.svg 1x, /coverimages/100-large.webp 2x"><img src="/img/loader.svg"></picture>') + card(101, '<img src="/img/loader.svg" srcset="/coverimages/101-small.jpg 200w, /coverimages/101-large.jpg 1200w">'), input);
    expect(rows(result).map(row => row.imageUrl)).toEqual([`${base}/coverimages/100-large.webp`, `${base}/coverimages/101-large.jpg`]);
  });

  it.each([
    '/img/loader.svg', '/images/loading.png', '/images/placeholder.jpg', '/images/no-photo.png', '/images/logo.jpg', '/images/banner.jpg', '/images/spacer.png', '/images/icon.png',
    'data:image/png;base64,AAAA', 'javascript:alert(1)', 'file:///tmp/cover.jpg', 'https://user:password@images.comicconnect.com/cover.jpg',
    'http://127.0.0.1/cover.jpg', 'http://2130706433/cover.jpg', 'http://[::1]/cover.jpg', 'http://169.254.169.254/cover.jpg', 'http://10.0.0.8/cover.jpg', 'http://localhost/cover.jpg', 'https://foo.local/cover.jpg',
    'https://images.comicconnect.com/cover.jpg?token=private', 'https://images.comicconnect.com/cover.jpg?redirect=https%3A%2F%2Flocalhost', 'https://images.comicconnect.com/auth/private/cover.jpg',
    'https://images.comicconnect.com/cover.jpg?api_key=private', 'https://images.comicconnect.com/cover.jpg?value=token%253Dprivate', 'https://images.comicconnect.com/cover.jpg?redirect=https%253A%252F%252Flocalhost',
    'https://images.comicconnect.com/secret=private/cover.jpg', 'https://images.comicconnect.com/cover.jpg#private', 'https://images.comicconnect.com/cover.jpg?access_key=private',
  ])('rejects nonphoto or unsafe image %s without manufacturing an identity decision', (url) => {
    const row = rows(parseComicConnectSoldHtml(card(100, `<img src="${url}">`), input))[0];
    expect(row.imageUrl).toBeNull();
    expect(row.identityMatched).toBe(true);
    expect(row.exclusionReason).toBeUndefined();
    expect(row).not.toHaveProperty('visualDecision');
    expect(row).not.toHaveProperty('visualApproval');
  });

  it('never leaks footer, recommended-lot, script, or another card photo into a missing card', () => {
    const result = parseComicConnectSoldHtml(card(100, '<img src="/img/loader.svg"><div class="recommended"><a href="/item/999"><img src="/coverimages/999.jpg"></a></div><script>const x = "<img src=\'/coverimages/script.jpg\'>";</script>') + card(101, '<img data-src="/coverimages/101.jpg" src="/img/loader.svg">') + '<footer><img src="/coverimages/footer.jpg"></footer>', input);
    expect(rows(result).map(row => row.imageUrl)).toEqual([null, `${base}/coverimages/101.jpg`]);
  });

  it.each(['footer', 'aside', 'header', 'nav'])('rejects semantic %s photos nested inside a genuine lot card', tag => {
    const result = parseComicConnectSoldHtml(card(100, `<${tag}><img src="/coverimages/unrelated.jpg"></${tag}>`), input);
    expect(rows(result)).toHaveLength(1);
    expect(rows(result)[0].imageUrl).toBeNull();
    expect(rows(result)[0].identityMatched).toBe(true);
  });

  it('excludes recommendation ancestry before applying the twenty-genuine-card ceiling', () => {
    const recommendations = `<section class="recommended">${Array.from({ length: 20 }, (_, index) => card(200 + index, '<img src="/coverimages/unrelated.jpg">')).join('')}</section>`;
    const result = parseComicConnectSoldHtml(recommendations + card(100, '<img src="/coverimages/100.jpg">'), input);
    expect(rows(result).map(row => row.lotId)).toEqual(['100']);
    expect(rows(result)[0].imageUrl).toBe(`${base}/coverimages/100.jpg`);
  });

  it('does not retain a nested itempreview or borrow its photo for the outer genuine lot', () => {
    const result = parseComicConnectSoldHtml(card(100, '<img src="/img/loader.svg">' + card(999, '<img src="/coverimages/999.jpg">')), input);
    expect(rows(result).map(row => row.lotId)).toEqual(['100']);
    expect(rows(result)[0].imageUrl).toBeNull();
  });

  it.each(['nested card', 'recommendations', 'semantic aside', 'script'])('preserves all outer lot facts despite earlier %s fields', kind => {
    const foreign = card(999, '<img src="/coverimages/999.jpg">')
      .replace('$125', '$99,999').replace('Tuesday, 01/02/2024 2:00 PM', 'September 15, 2026')
      .replace('First appearance <b>original description</b>', 'Signed by Stan Lee. Autographed single comic.');
    const subtree = kind === 'nested card' ? foreign : kind === 'recommendations'
      ? `<section class="recommended">${foreign}</section>` : kind === 'semantic aside'
        ? `<aside>${foreign}</aside>` : `<script>${foreign}</script>`;
    const original = card(100, '<img src="/coverimages/100.jpg">');
    const expected = rows(parseComicConnectSoldHtml(original, input))[0];
    const result = rows(parseComicConnectSoldHtml(card(100, '<img src="/coverimages/100.jpg">' + subtree), input));
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(expected);
    expect(result[0]).toMatchObject({ lotId: '100', price: 125, date: 'Tuesday, 01/02/2024 2:00 PM',
      imageUrl: `${base}/coverimages/100.jpg`, description: 'First appearance original description' });
  });

  it('retains different comic titles and existing independent identity/grade/price/date facts', () => {
    const result = parseComicConnectSoldHtml(card(100, '<img data-original="/coverimages/100.jpg">') + card(101, '<img data-src="/coverimages/101.jpg">', 'BATMAN BEYOND #1') + card(102, '<img data-src="/coverimages/102.jpg">', title, 'Marvel CGC NM/M: 9.4'), input);
    expect(result.sales).toHaveLength(1);
    expect(result.context).toHaveLength(2);
    expect(result.context[0]).toMatchObject({ lotId: '101', title: 'BATMAN BEYOND #1', price: 125, identityMatched: false, valuationEligible: false, imageUrl: `${base}/coverimages/101.jpg` });
    expect(result.context[0].exclusionReason).toContain('Series conflict');
    expect(result.context[1].exclusionReason).toContain('Grade conflict');
  });
});

describe('ComicConnect exact-lot missing-image detail recovery (HTTP only)', () => {
  it('recovers only the exact missing offered lot and leaves all original sale facts untouched', async () => {
    const browse = card(100) + card(101, '<img src="/coverimages/101-original.jpg">', 'BATMAN #1');
    const http = mockHttp(browse, (url, init) => {
      expect(url.href).toBe(`${base}/item/100`);
      expect(init?.redirect).toBe('manual');
      expect(init?.credentials).toBe('omit');
      return htmlResponse(detail(100, '<img src="/img/loader.svg" data-original="https://images.comicconnect.com/100-front.jpg">', '<div class="recommended"><img src="/coverimages/999.jpg"></div>'));
    });
    const before = rows(parseComicConnectSoldHtml(browse, input));
    const result = await lookupComicConnectSold(input);
    const recovered = rows(result).find(row => row.lotId === '100')!;
    expect(recovered.imageUrl).toBe('https://images.comicconnect.com/100-front.jpg');
    const { imageUrl: _oldImage, ...facts } = before[0];
    expect(recovered).toMatchObject(facts);
    expect(rows(result).find(row => row.lotId === '101')?.imageUrl).toBe(`${base}/coverimages/101-original.jpg`);
    expect(http.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith('/item/'))).toHaveLength(1);
    expect(result.messages.join(' ')).toMatch(/image recovery.*1.*recover/i);
    expect(recovered).not.toHaveProperty('visualDecision');
    expect(recovered).not.toHaveProperty('metadataScore');
  });

  it.each([
    ['HTTP failure', () => htmlResponse('failed', { status: 503 })],
    ['foreign redirect', () => htmlResponse('', { status: 302, headers: { location: 'https://foreign.invalid/item/100' } })],
    ['different-lot redirect', () => htmlResponse('', { status: 302, headers: { location: '/item/999' } })],
    ['credential redirect', () => htmlResponse('', { status: 302, headers: { location: `${base}/item/100?token=private` } })],
    ['wrong canonical', () => htmlResponse(detail(999, '<img src="/coverimages/999.jpg">'))],
    ['wrong gallery lot', () => htmlResponse(detail(100, '<div data-lot-id="999"><img src="/coverimages/999.jpg"></div>'))],
    ['recommendations only', () => htmlResponse(detail(100, '<div class="recommended"><a href="/item/999"><img src="/coverimages/999.jpg"></a></div>'))],
    ['catalog only', () => htmlResponse(detail(100, '<img class="catalog-image" src="/coverimages/catalog.jpg">'))],
    ['recommendation labelled image', () => htmlResponse(detail(100, '<img alt="Recommended lot" src="/coverimages/999.jpg">'))],
    ['wrong linked lot', () => htmlResponse(detail(100, '<a href="/item/999"><img src="/coverimages/999.jpg"></a>'))],
    ['unsafe detail photo', () => htmlResponse(detail(100, '<img data-src="http://127.0.0.1/photo.jpg">'))],
    ['script only', () => htmlResponse(detail(100, '<script>document.write("<img src=\'/coverimages/100.jpg\'>")</script>'))],
    ['non-HTML', () => new Response('/coverimages/100.jpg', { headers: { 'content-type': 'application/json' } })],
    ['oversized body', () => htmlResponse(' '.repeat(1_048_577) + detail(100, '<img src="/coverimages/100.jpg">'))],
  ])('keeps missing image null and visible diagnostics for %s', async (_name, response) => {
    const http = mockHttp(card(100), response);
    const result = await lookupComicConnectSold(input);
    expect(rows(result)[0].imageUrl).toBeNull();
    expect(rows(result)[0].identityMatched).toBe(true);
    expect(rows(result)[0].exclusionReason).toBeUndefined();
    expect(result.messages.join(' ')).toMatch(/image recovery/i);
    expect(result.messages.join(' ')).toMatch(/unavailable|failed|rejected|missing/i);
    expect(http.mock.calls.filter(([url]) => new URL(String(url)).hostname !== 'www.comicconnect.com')).toHaveLength(0);
  });

  it('allows only validated same-origin exact-lot redirects and bounds redirect loops', async () => {
    let detailCalls = 0;
    const http = mockHttp(card(100), url => {
      detailCalls++;
      if (detailCalls === 1) return htmlResponse('', { status: 302, headers: { location: '/item/100/edge' } });
      return htmlResponse(detail(100, '<img src="/coverimages/100.jpg">'));
    });
    expect(rows(await lookupComicConnectSold(input))[0].imageUrl).toBe(`${base}/coverimages/100.jpg`);
    expect(http.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith('/item/'))).toHaveLength(2);
    const looping = mockHttp(card(100), () => htmlResponse('', { status: 302, headers: { location: '/item/100' } }));
    expect(rows(await lookupComicConnectSold(input))[0].imageUrl).toBeNull();
    expect(looping.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith('/item/'))).toHaveLength(3);
  });

  it('keeps the first original occurrence facts but accepts its actual photo from a later overlapping query', async () => {
    let browses = 0;
    const http = vi.fn(async (url: string | URL | Request) => {
      expect(new URL(String(url)).pathname).toBe('/browse/');
      browses++;
      return htmlResponse(browses === 1 ? card(100) : card(100, '<img data-original="/coverimages/100.jpg">').replace('$125', '$999'));
    });
    vi.stubGlobal('fetch', http);
    const result = await lookupComicConnectSold(input);
    expect(rows(result)).toHaveLength(1);
    expect(rows(result)[0]).toMatchObject({ price: 125, imageUrl: `${base}/coverimages/100.jpg`, lotId: '100', title, grade: 'Marvel CGC NM/M: 9.8' });
    expect(http.mock.calls.length).toBe(buildComicConnectSearchQueries(input).length);
  });

  it('does not accept a bare unowned detail image even if its page URL is the requested lot', async () => {
    mockHttp(card(100), () => htmlResponse(`<link rel="canonical" href="${base}/item/100"><img src="/coverimages/999.jpg">`));
    expect(rows(await lookupComicConnectSold(input))[0].imageUrl).toBeNull();
  });

  it('caps results at 20, detail attempts at eight and concurrency at four', async () => {
    let active = 0;
    let peak = 0;
    const http = mockHttp(Array.from({ length: 25 }, (_, i) => card(100 + i)).join(''), async url => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      const id = Number(url.pathname.split('/')[2]);
      return htmlResponse(detail(id, `<img data-src="/coverimages/${id}.jpg">`));
    });
    const result = await lookupComicConnectSold(input);
    expect(rows(result)).toHaveLength(20);
    expect(rows(result).filter(row => row.imageUrl)).toHaveLength(8);
    expect(http.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith('/item/'))).toHaveLength(8);
    expect(peak).toBe(4);
    expect(result.messages.join(' ')).toMatch(/12.*(?:unavailable|missing|skip)/i);
  });

  it('starts no more than five browse queries and no detail work after the acquisition deadline', async () => {
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const http = mockHttp(card(100), () => { throw new Error('detail must not start after deadline'); });
    http.mockImplementation(async (url) => {
      now += 12_001;
      expect(new URL(String(url)).pathname).toBe('/browse/');
      return htmlResponse(card(100));
    });
    const result = await lookupComicConnectSold(input);
    expect(http.mock.calls.length).toBe(1);
    expect(rows(result)[0].imageUrl).toBeNull();
    expect(result.messages.join(' ')).toMatch(/deadline|budget/i);
    expect(buildComicConnectSearchQueries(input).length).toBeLessThanOrEqual(5);
  });

  it('aborts stalled detail acquisition within a short overall recovery budget', async () => {
    const http = mockHttp(Array.from({ length: 20 }, (_, i) => card(100 + i)).join(''), async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('synthetic aborted')), { once: true });
    }));
    const start = performance.now();
    const result = await lookupComicConnectSold(input);
    expect(performance.now() - start).toBeLessThan(6_000);
    expect(rows(result).every(row => row.imageUrl === null)).toBe(true);
    expect(http.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith('/item/')).length).toBeGreaterThan(0);
    expect(result.messages.join(' ')).toMatch(/image recovery.*(?:budget|failed|unavailable)/i);
  }, 8_000);
});
