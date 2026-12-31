import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupComicConnectSold, parseComicConnectSoldHtml, resetComicConnectQueryLearningForTests } from './comicConnectMarketData';

const target = { title: 'Uncanny X-Men #266 CGC 9.8', category: 'comics', grade: '9.8',
  itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '266', publicationYear: '1990' }) };
const card = (images: string) => `<div class="itempreview details listingbox"><div class="inner"><div class="loader"><img src="/img/loader.svg"></div><div class="mainimg hoverbox"><a href="/item/481953">${images}</a></div><div class="preview"><img src="/coverimages/gallery800/unc16.37a.jpg" alt="Front cover of UNCANNY X-MEN (2016-17) #266"></div><div class="titleline">UNCANNY X-MEN (2016-17) #266</div><div class="grade">Marvel CGC NM/M: 9.8</div><div class="comments wrap">White pages</div><div class="endednotice">Sold on December 27, 2012</div><span class="val prc">$225</span></div></div>`;
const row = (html: string) => {
  const packet = parseComicConnectSoldHtml(html, target);
  return [...packet.sales, ...packet.context][0] as typeof packet.sales[number] & { imageUrls?: string[] };
};

afterEach(() => { vi.unstubAllGlobals(); resetComicConnectQueryLearningForTests(); });

describe('ComicConnect source-owned thumbnail and review gallery', () => {
  it('retains the actual larger preview photo and original thumbnail as bounded same-lot alternatives', () => {
    const candidate = row(card('<img src="/coverimages/gallery425/unc16.37a.jpg" alt="Offered lot cover">'));
    expect(candidate.imageUrls).toContain('https://www.comicconnect.com/coverimages/gallery800/unc16.37a.jpg');
    expect(candidate.imageUrls).toContain('https://www.comicconnect.com/coverimages/gallery425/unc16.37a.jpg');
    expect(candidate.imageUrls!.length).toBeLessThanOrEqual(3);
    expect(candidate.imageUrl).toBe(candidate.imageUrls![0]);
    expect(candidate).toMatchObject({ lotId: '481953', price: 225, title: 'UNCANNY X-MEN (2016-17) #266' });
  });
  it('never keeps a recommended or different-lot photo as a browser or reviewer fallback', () => {
    const candidate = row(card('<img src="/coverimages/gallery425/unc16.37a.jpg"><section class="recommended"><img src="/coverimages/unrelated.jpg"></section><a href="/item/999"><img src="/coverimages/wrong-lot.jpg"></a>'));
    expect(candidate.imageUrls).toBeDefined();
    expect(candidate.imageUrls!.join(' ')).not.toMatch(/unrelated|wrong-lot|loader/);
  });
  it('deduplicates and retains no more than three source-provided photos', () => {
    const photos = '<img src="/coverimages/gallery425/unc16.37a.jpg" data-src="/coverimages/gallery425/unc16.37a.jpg">'
      + Array.from({ length: 8 }, (_, index) => `<img src="/coverimages/owned-${index}.jpg">`).join('');
    const candidate = row(card(photos));
    expect(candidate.imageUrls).toHaveLength(3);
    expect(new Set(candidate.imageUrls).size).toBe(3);
    expect(candidate.imageUrls![0]).toBe('https://www.comicconnect.com/coverimages/gallery800/unc16.37a.jpg');
  });
  it('does not generate an 800-path alternate when the source provides only the 425 photo', () => {
    const html = card('<img src="/coverimages/gallery425/unc16.37a.jpg">').replace(/<div class="preview">.*?<\/div>/, '');
    expect(row(html).imageUrls).toEqual(['https://www.comicconnect.com/coverimages/gallery425/unc16.37a.jpg']);
  });
  it('rejects unsafe fallbacks as well as unsafe primary photos', () => {
    const candidate = row(card('<img src="/coverimages/gallery425/unc16.37a.jpg"><img src="http://127.0.0.1/cover.jpg"><img src="https://images.comicconnect.com/cover.jpg?token=private">'));
    expect(candidate.imageUrls).toHaveLength(2);
    expect(candidate.imageUrls!.join(' ')).not.toMatch(/127\.0\.0\.1|token=/);
  });
  it('retains the bounded actual exact-lot detail gallery without fetching photo bytes', async () => {
    const missing = card('').replace(/<div class="preview">.*?<\/div>/, '');
    const http = vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      expect(['/browse/', '/item/481953']).toContain(path);
      const html = path === '/browse/' ? missing : '<link rel="canonical" href="https://www.comicconnect.com/item/481953"><div class="itemgallery" data-lot-id="481953"><img src="/coverimages/gallery425/unc16.37a.jpg"><img src="/coverimages/gallery800/unc16.37a.jpg"></div>';
      return new Response(html, { headers: { 'content-type': 'text/html' } });
    });
    vi.stubGlobal('fetch', http);
    const packet = await lookupComicConnectSold(target);
    const candidate = [...packet.sales, ...packet.context][0];
    expect(candidate.imageUrls).toEqual(['https://www.comicconnect.com/coverimages/gallery800/unc16.37a.jpg', 'https://www.comicconnect.com/coverimages/gallery425/unc16.37a.jpg']);
    expect(candidate.imageUrl).toBe(candidate.imageUrls![0]);
    expect(candidate).toMatchObject({ lotId: '481953', price: 225, date: 'December 27, 2012' });
    expect(http.mock.calls.filter(([url]) => new URL(url).pathname === '/item/481953')).toHaveLength(1);
  });
  it('enriches only photos across same-lot query rows and preserves original sale economics', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(new URL(url).pathname).toBe('/browse/');
      const html = ++calls === 1 ? card('<img src="/coverimages/gallery425/unc16.37a.jpg">').replace(/<div class="preview">.*?<\/div>/, '')
        : card('<img src="/coverimages/gallery800/unc16.37a.jpg">').replace('$225', '$999');
      return new Response(html, { headers: { 'content-type': 'text/html' } });
    }));
    const packet = await lookupComicConnectSold(target);
    const candidates = [...packet.sales, ...packet.context];
    expect(candidates).toHaveLength(1);
    expect(candidates[0].price).toBe(225);
    expect(candidates[0].imageUrls).toEqual(['https://www.comicconnect.com/coverimages/gallery800/unc16.37a.jpg', 'https://www.comicconnect.com/coverimages/gallery425/unc16.37a.jpg']);
  });
});
