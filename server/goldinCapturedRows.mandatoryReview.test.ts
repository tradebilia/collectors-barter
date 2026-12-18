import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./db', () => ({ getDb: vi.fn(() => { throw new Error('Database access forbidden'); }) }));
vi.mock('./pcgsMarketData', () => ({ lookupPcgsCertification: vi.fn(() => { throw new Error('Certificate retrieval forbidden in these fixtures'); }) }));
import { lookupSpecialistMarketplace } from './specialistMarketplaceMarketData';
const target = { sourceId: 'goldin' as const, title: 'Super Mario Bros. 3 NES 1990 WATA 9.6', category: 'video_games', grade: '9.6', certificationCompany: 'WATA',
  itemDetails: JSON.stringify({ title: 'Super Mario Bros. 3', platform: 'NES', year: '1990' }) };
const lot = (index: number) => ({ lot_id: `goldin-lot-${index}`, meta_slug: `public-goldin-mario-${index}`, title: target.title, status: 'Completed_Sold',
  current_price: 100 + index, final_price: 100 + index, buyer_premium: 20, end_timestamp: '2026-12-01T12:00:00Z', image_url: `https://synthetic.invalid/goldin-${index}.jpg` });
const json = (payload: unknown) => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('Goldin all captured image-bearing lots, unchanged acquisition', () => {
  it('maps payload rows beyond 50 but never adds detail requests or fallback queries', async () => {
    const lots = Array.from({ length: 54 }, (_, index) => lot(index));
    lots[53] = { ...lot(53), title: 'Unrelated Zelda NES game WATA 9.6' };
    const fetchMock = vi.fn(async (url: any, options?: RequestInit) => {
      if (String(url).includes('api/lots_v2')) {
        expect(JSON.parse(String(options?.body)).search).toMatchObject({ size: 50, from: 0, show_only: 'Sold' });
        return json({ searchalgolia: { lots, total: 54 } });
      }
      if (String(url).includes('api/meta_slug/public-goldin-mario-')) return json({ lot: { title: target.title, description: 'Public captured description' } });
      throw new Error('Unexpected provider request');
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace(target);
    const rows = [...result.sales, ...result.context];
    expect(rows).toHaveLength(54);
    expect(result.recordCap).toBe(50);
    expect(fetchMock).toHaveBeenCalledTimes(51);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('api/lots_v2'))).toHaveLength(1);
    expect(result.context.find(row => row.lotId === 'goldin-lot-53')).toMatchObject({ imageUrl: lots[53].image_url, identityMatched: false, valuationEligible: false });
    expect(rows.find(row => row.lotId === 'goldin-lot-52')).toMatchObject({ imageUrl: lots[52].image_url, price: 182.4, completed: true });
  });

  for (const image of [ { primary_image_name: 'primary-image-name-123456', image_url: undefined },
    { primary_image_name: undefined, image_url: undefined, images: [{ url: 'https://synthetic.invalid/supplied-image.jpg' }] } ]) {
    it(`resolves the actual supplied-lot ${image.primary_image_name ? 'CDN name' : 'nested public image'} without another fetch`, async () => {
      const captured = { ...lot(1), ...image };
      const fetchMock = vi.fn(async () => json({ lot: captured }));
      vi.stubGlobal('fetch', fetchMock);
      const result = await lookupSpecialistMarketplace({ ...target, sourceUrl: 'https://goldin.co/item/public-supplied-mario-lot' });
      const rows = [...result.sales, ...result.context];
      expect(rows).toHaveLength(1);
      expect(rows[0].imageUrl).toBe(image.primary_image_name
        ? 'https://d2tt46f3mh26nl.cloudfront.net/public/Lots/goldin-lot-1/primary-image-name-123456@1x'
        : 'https://synthetic.invalid/supplied-image.jpg');
      expect(rows[0]).toMatchObject({ completed: true, price: 121.2 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  }
});
