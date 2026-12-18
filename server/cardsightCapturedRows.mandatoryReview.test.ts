import { afterEach, describe, expect, it, vi } from 'vitest';
import { flattenCardsightCapturedPricing, flattenCardsightPricing, flattenCardsightMarketplace, lookupCardsightAi, splitCardsightMarketplacePartitions } from './cardsightAi';

const target = { title: '1985 Topps Mark McGwire #401 PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ year: '1985', player: 'Mark McGwire', setName: 'Topps', cardNumber: '401' }) };
const row = (id: string, extra = {}) => ({ id, title: target.title, listing_type: 'auction', price: 123, date: '2026-12-01',
  url: `https://synthetic.invalid/listing/${id}`, image_url: `https://synthetic.invalid/${id}.jpg`, ...extra });
const group = (records: any[], grade = '10') => ({ company_name: 'PSA', grades: [{ grade_value: grade, grade_id: `psa-${grade}`, records }] });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cardsight already-captured mandatory-review candidates', () => {
  it('retains captured other-grade/raw pricing with explicit holds without promoting them into sales', () => {
    const payload = { graded: [group([row('selected')]), group([row('other')], '9'),
      { company_name: 'BGS', grades: [{ grade_value: '10', records: [row('company')] }] }], raw: { records: [row('raw')] } };
    const captured = flattenCardsightCapturedPricing(payload, target);
    expect(captured).toHaveLength(4);
    expect(flattenCardsightPricing(payload, target).map(r => r.url?.split('/').pop())).toEqual(['selected']);
    for (const held of captured.filter(r => !r.url?.endsWith('/selected'))) {
      expect(held.completed).toBe(true);
      expect(held.valuationEligible).toBe(false);
      expect(held.marketUseHoldReasons).toEqual([held.contextOnlyReason]);
      expect(held.imageUrl).toContain('.jpg');
    }
    expect(captured.find(r => r.url?.endsWith('/raw'))?.cardsightGradePartition).toBe('raw');
    expect(captured.find(r => r.url?.endsWith('/other'))?.cardsightGradePartition).toBe('other_grade');
  });

  it('retains graded marketplace rows as secondary when the target is raw', () => {
    const rows = flattenCardsightMarketplace({ graded: [group([row('graded')])], raw: { records: [row('raw', { title: 'Ungraded card' })] } }, {});
    const partitions = splitCardsightMarketplacePartitions(rows, {});
    expect(partitions.primary.map(r => r.id)).toEqual(['raw']);
    expect(partitions.secondary.map(r => r.id)).toEqual(['graded']);
    expect(partitions.secondary[0].contextOnlyReason).toBeTruthy();
  });

  it('unions broad plus exact marketplace payloads with occurrence-aware dedupe and unchanged request bounds', async () => {
    vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-not-a-provider-key');
    const shared = row('shared');
    const broad = { graded: [group([shared]), group([row('other-grade')], '9')], raw: { records: [row('raw')] } };
    const exact = { graded: [group([shared, row('exact-only'), row('same-url-distinct', { url: shared.url }),
      row('shared', { image_url: 'https://synthetic.invalid/independent-observation.jpg' })])] };
    const fetchMock = vi.fn(async (value: any) => {
      const url = new URL(String(value));
      let payload: unknown = {};
      if (url.pathname === '/v1/catalog/cards') payload = { cards: [{ id: 'card-id', name: 'Mark McGwire', releaseName: 'Topps', number: '401', releaseYear: '1985' }] };
      else if (url.pathname === '/v1/catalog/cards/card-id') payload = {};
      else if (url.pathname === '/v1/marketplace/card-id') payload = url.searchParams.has('grade_id') ? exact : broad;
      else if (url.pathname === '/v1/pricing/card-id') payload = { graded: [group([row('sale')]), group([row('held-pricing')], '9')] };
      else if (!['/v1/pricing/card-id/timeseries', '/v1/population/card/card-id'].includes(url.pathname)) throw new Error('Unexpected external request');
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await lookupCardsightAi(target);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(result.activeListings).toHaveLength(6);
    expect(result.activeListings.filter(r => r.id === 'shared')).toHaveLength(2);
    expect(result.activeListings.some(r => r.id === 'exact-only')).toBe(true);
    expect(result.sales.map(r => r.url?.split('/').pop())).toEqual(['sale']);
    expect(('pricingContext' in result ? result.pricingContext : [])?.map(r => r.url?.split('/').pop())).toEqual(['held-pricing']);
    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    for (const url of urls.filter(url => /\/(pricing|marketplace)\/card-id$/.test(url.pathname))) expect(url.searchParams.get('limit')).toBe('500');
    expect(urls.find(url => url.pathname === '/v1/pricing/card-id')?.searchParams.get('grade_id')).toBe('psa-10');
    expect(urls.filter(url => url.pathname === '/v1/catalog/cards')).toHaveLength(1);
  });
});
