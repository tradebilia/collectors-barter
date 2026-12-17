import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTheCardApiQuery, lookupTheCardApi } from './theCardApi';

const root = '/home/ubuntu/sports-card-audit-fixes-2026-12-16';
const plan = JSON.parse(readFileSync(`${root}/analysis/M/plan.json`, 'utf8'));
const requests: Record<string, any>[] = plan.affected_requests;
const supported = new Set<string>(plan.catalog_supported_query_keys_from_original_failure);
const input = requests.find(row => row.target_id === '810001')!.original_input;
const syntheticSale = { id: 'synthetic-offline-sale', title: 'Synthetic retained sale', price: 100, price_confirmed: true, sold_at: '2026-12-01', currency: 'USD', platform: 'eBay' };
const response = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

beforeEach(() => {
  vi.stubEnv('THE_CARD_API_KEY', 'synthetic-catalog-only-key');
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Denied unconfigured HTTP'); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function strictTransport(actualInput: typeof input, sales: unknown[], catalogStatus = 200, catalogBody: unknown = { data: [] }, catalogThrow = false) {
  const request = buildTheCardApiQuery(actualInput);
  const calls: string[] = [];
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    calls.push(url);
    const headers = init?.headers as Record<string, string>;
    expect(init?.signal).toBeDefined();
    if (url === `https://thecardapi.com/api/v1/market${request.salesPath}` || url === `https://thecardapi.com/api/v1/market${request.identityFallbackSalesPath}`) {
      expect(headers).toEqual({ Accept: 'application/json', 'x-market-api-key': 'synthetic-catalog-only-key' });
      return Promise.resolve(response({ data: sales, pagination: { page: 1, limit: 20, total: 173, pages: 9 } }, 200, { 'x-ratelimit-limit': '1000', 'x-ratelimit-remaining': '900', 'x-ratelimit-reset': 'sales-reset' }));
    }
    if (url === `https://www.thecardapi.com/api/v1/catalog${request.catalogPath}`) {
      expect(headers).toEqual({ Accept: 'application/json', 'x-api-key': 'synthetic-catalog-only-key' });
      const params = new URL(url).searchParams;
      expect(params.has('category')).toBe(false);
      expect(params.get('limit')).toBe('5');
      expect([...params.keys()].every(key => supported.has(key))).toBe(true);
      if (catalogThrow) throw new Error('Synthetic catalog transport failure');
      return Promise.resolve(response(catalogBody, catalogStatus, { 'x-ratelimit-limit': '100', 'x-ratelimit-remaining': '90', 'x-ratelimit-reset': 'catalog-reset' }));
    }
    throw new Error(`Denied HTTP ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, request };
}

describe('audit adapters catalog external boundary', () => {
  it.each(requests)('actual adapter uses supported keys for exact target $target_id with native bounds', async row => {
    // Synthetic empty catalog and sale records test endpoint acceptance, not live inventory.
    const sales = row.original_sales_count ? [syntheticSale] : [];
    const { calls, request } = strictTransport(row.original_input, sales);
    const result = await lookupTheCardApi(row.original_input);
    expect(result.catalog.status).toBe('available');
    expect(result.status).toBe(sales.length ? 'success' : 'not_found');
    expect(result.request).toEqual(request);
    expect(result.request).toMatchObject({ category: 'sports', saleLimit: 20, catalogLimit: 5 });
    expect(result.sales).toHaveLength(sales.length);
    expect(calls).toHaveLength(sales.length ? 2 : 3);
    expect(calls.filter(url => url.includes('/catalog?'))).toHaveLength(1);
    expect(calls.every(url => !url.includes('page=2'))).toBe(true);
  });

  it('TCG retains supported identity and sales parameters without category/sport', async () => {
    const tcg = { title: 'Charizard', category: 'pokemon', grade: '9', certificationCompany: 'PSA', itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', year: '1999', sport: 'Baseball' }) };
    const { calls } = strictTransport(tcg, [syntheticSale]);
    const result = await lookupTheCardApi(tcg);
    expect(result.status).toBe('success');
    expect(result.request.category).toBe('tcg');
    const params = new URL(calls[1]).searchParams;
    expect(Object.fromEntries(params)).toEqual({ limit: '5', set_name: 'Base Set', card_number: '4/102', q: 'Charizard', year: '1999' });
  });

  it.each([
    [200, 'available', 'success'], [400, 'error', 'partial'], [403, 'unavailable_for_plan', 'partial'],
    [404, 'not_found', 'success'], [422, 'not_requested', 'partial'], [429, 'error', 'partial'], [500, 'error', 'partial'],
  ] as const)('catalog HTTP %s preserves its nested status %s and retained sales', async (httpStatus, expectedCatalog, expectedStatus) => {
    const raw = httpStatus === 400 ? requests[0].original_raw_catalog : { message: `Synthetic catalog HTTP ${httpStatus}`, data: [] };
    const before = JSON.parse(JSON.stringify(raw));
    const { calls } = strictTransport(input, [syntheticSale], httpStatus, raw);
    const result = await lookupTheCardApi(input);
    expect(result.catalog.status).toBe(expectedCatalog);
    expect(result.status).toBe(expectedStatus);
    expect(result.sales[0]).toMatchObject(syntheticSale);
    expect(result.raw.catalog).toEqual(raw);
    expect(result.audit.sales).toEqual({ dailyLimit: '1000', dailyRemaining: '900', resetAt: 'sales-reset' });
    expect(result.audit.catalog).toEqual({ dailyLimit: '100', dailyRemaining: '90', resetAt: 'catalog-reset' });
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain('synthetic-catalog-only-key');
    if (httpStatus !== 200) expect(result.catalog.message).toBeTruthy();
    if (httpStatus === 400) {
      expect(result.catalog.candidates).toEqual([]);
      expect('selected' in result.catalog && result.catalog.selected).toBeNull();
      expect(result.catalog.message).toContain('Unknown query parameter');
      expect(result.messages).toContain(result.catalog.message);
    }
    expect(raw).toEqual(before);
  });

  it('catalog transport failure stays partial with raw null and null rate-limit diagnostics', async () => {
    const { calls } = strictTransport(input, [syntheticSale], 200, {}, true);
    const result = await lookupTheCardApi(input);
    expect(result.status).toBe('partial');
    expect(result.catalog.status).toBe('error');
    expect(result.catalog.message).toBe('Synthetic catalog transport failure');
    expect(result.raw.catalog).toBeNull();
    expect(result.audit.catalog).toEqual({ dailyLimit: null, dailyRemaining: null, resetAt: null });
    expect(calls).toHaveLength(2);
  });

  it('empty primary/fallback sales plus genuine catalog 400 retains nested failure despite not_found envelope', async () => {
    const raw = requests[0].original_raw_catalog;
    const { calls } = strictTransport(input, [], 400, raw);
    const result = await lookupTheCardApi(input);
    expect(result.status).toBe('not_found');
    expect(result.catalog.status).toBe('error');
    expect(result.raw.catalog).toEqual(raw);
    expect(result.messages).toContain(result.catalog.message);
    expect(calls).toHaveLength(3);
    expect(calls.filter(url => url.includes('/catalog?'))).toHaveLength(1);
  });

  it.each(['HTTP', 'transport'])('sales %s failure never fetches catalog', async mode => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      calls.push(url);
      if (!url.startsWith('https://thecardapi.com/api/v1/market/sales?')) throw new Error(`Denied ${url}`);
      if (mode === 'transport') throw new Error('Synthetic sales transport failure');
      return Promise.resolve(response({ message: 'Synthetic sales HTTP failure' }, 500));
    }));
    const result = await lookupTheCardApi(input);
    expect(result.status).toBe('error');
    expect(result.catalog.status).toBe('not_requested');
    expect(result.raw.catalog).toBeNull();
    expect(result.sales).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each(['category', 'identity', 'key'])('missing/unsupported %s sends no HTTP', async mode => {
    const denied = vi.fn(() => { throw new Error('Denied HTTP'); });
    vi.stubGlobal('fetch', denied);
    if (mode === 'key') vi.stubEnv('THE_CARD_API_KEY', '');
    const result = await lookupTheCardApi(mode === 'category' ? { ...input, category: 'coins' } : mode === 'identity' ? { title: 'Title only', category: 'sports_cards' } : input);
    expect(result.catalog.status).toBe('not_requested');
    expect(result.sales).toEqual([]);
    expect(denied).not.toHaveBeenCalled();
  });

  it.each([173, 166])('keeps native page-one 20/%s and catalog=5 rather than exhaustive retrieval', async total => {
    const request = buildTheCardApiQuery(input);
    const sales = Array.from({ length: 20 }, (_, index) => ({ ...syntheticSale, id: `synthetic-${index}` }));
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      calls.push(url);
      if (url === `https://thecardapi.com/api/v1/market${request.salesPath}`) return Promise.resolve(response({ data: sales, pagination: { page: 1, limit: 20, total, pages: 9 } }));
      if (url === `https://www.thecardapi.com/api/v1/catalog${request.catalogPath}`) return Promise.resolve(response({ data: [] }));
      throw new Error(`Denied ${url}`);
    }));
    const result = await lookupTheCardApi(input);
    expect(result.sales).toHaveLength(20);
    expect(result.pagination).toEqual({ page: 1, limit: 20, total, pages: 9 });
    expect(result.request.catalogLimit).toBe(5);
    expect(calls).toHaveLength(2);
  });
});
