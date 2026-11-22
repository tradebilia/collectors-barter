import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('node:fs', () => ({ default: { readFileSync: vi.fn(() => { throw new Error('No saved query learning in this regression'); }),
  mkdirSync: vi.fn(), writeFileSync: vi.fn(), renameSync: vi.fn() } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model request'); }) }));
import { invokeLLM } from './_core/llm';
import { buildHipstampQuery, lookupHipstampListings } from './hipstampMarketData';
import { testAIRouter } from './testAIRouter';
const input = { title: 'Canada Scott #14 1c Mint NH', category: 'stamps', itemType: 'single_stamp',
  itemDetails: JSON.stringify({ country: 'Canada', year: '1895', scottNumber: '14', denomination: '1c', mintOrUsed: 'Unused', hinged: 'Never Hinged', isGraded: 'No' }) };
const primary = buildHipstampQuery(input);
const queries = [primary, '1895 Canada', '14'];
const row = (id: string, price = 10, extra: Record<string, unknown> = {}) => ({ id, name: 'Canada Scott #14 1895 1c Mint NH single stamp',
  current_price: price, currency: 'USD', item_specifics_01_country: 'Canada', item_specifics_02_catalog_number: '14', ...extra });
function mockProvider(batches: unknown[][]) {
  vi.stubEnv('HIPSTAMP_API_KEY', 'synthetic-three-query-key');
  const seen: string[] = [];
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/api/listings');
    expect(parsed.searchParams.get('limit')).toBe('50');
    expect(parsed.searchParams.get('page')).toBe('1');
    expect(init?.headers).toMatchObject({ Accept: 'application/json', 'X-ApiKey': 'synthetic-three-query-key' });
    seen.push(parsed.searchParams.get('keywords')!);
    return new Response(JSON.stringify({ results: batches[seen.length - 1] ?? [] }), { status: 200 });
  });
  vi.stubGlobal('fetch', mock);
  return { mock, seen };
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe('HIPStamp primary plus two fallback queries run together', () => {
  it.each([
    [[row('primary')], [], []],
    [[], [row('second')], []],
    [[row('primary')], [row('second', 20)], [row('third', 30)]],
  ])('executes all three query tiers despite earlier nonempty results: %j', async (first, second, third) => {
    const { seen, mock } = mockProvider([first, second, third]);
    const result = await lookupHipstampListings(input);
    expect(seen).toEqual(queries);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(result.error).toBeNull();
    expect(result.query).toBe(primary);
    expect(result.executedQueries).toEqual(queries);
    expect(result.plannedFallbackQueries).toEqual(queries.slice(1));
    expect(result.listings.map(item => item.id)).toEqual([...first, ...second, ...third].map(item => item.id));
  });
  it('merges unique records from every query without counting the same listing or asking price twice', async () => {
    const { seen } = mockProvider([[row('same', 10), row('first-only', 20)], [row('same', 99), row('second-only', 30)], [row('same', 100), row('third-only', 40)]]);
    const result = await lookupHipstampListings(input);
    expect(seen).toEqual(queries);
    expect(result.listings.map(item => item.id)).toEqual(['same', 'first-only', 'second-only', 'third-only']);
    expect(result.listings[0].price).toBe(10); // Never splice later query facts into the first source observation.
    expect(result.metrics).toMatchObject({ count: 4, avg: 25, min: 10, max: 40 });
    expect(result.debug.totalFetched).toBe(6);
    expect(result.debug.afterIdentityFilter).toBe(4);
    expect(result.listings.every(item => item.sourceId === 'hipstamp' && item.saleStatus === 'active' && item.priceBasis === 'asking')).toBe(true);
  });
  it('still runs all three when primary fills the existing 20-row presentation cap', async () => {
    const first = Array.from({ length: 25 }, (_, index) => row(`primary-${index}`, index + 1));
    const { mock } = mockProvider([first, [row('second', 30)], [row('third', 40)]]);
    const result = await lookupHipstampListings(input);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(result.executedQueries).toEqual(queries);
    expect(result.debug.totalFetched).toBe(27);
    expect(result.debug.afterIdentityFilter).toBe(27);
    expect(result.listings).toHaveLength(20);
  });
  it('preserves country/catalog/format exclusions and non-USD economic controls across combined results', async () => {
    mockProvider([[row('good')], [row('wrong-country', 100, { item_specifics_01_country: 'United States' }), row('wrong-catalog', 100, { item_specifics_02_catalog_number: '15' })],
      [row('block', 100, { item_specifics_05_format: 'block' }), row('cad', 50, { currency: 'CAD' })]]);
    const result = await lookupHipstampListings(input);
    expect(result.listings.map(item => item.id)).toEqual(['good', 'cad']);
    expect(result.metrics).toMatchObject({ count: 1, avg: 10 });
    expect(result.debug.nonUsdListings).toBe(1);
    expect(result.debug.formatExcluded).toBe(1);
  });
  it('exposes all three executed queries through the actual source router after merging candidates', async () => {
    const { seen, mock } = mockProvider([[row('first')], [row('second')], [row('third')]]);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
    const result = await caller.getHipstampData(input);
    expect(seen).toEqual(queries);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ query: primary, plannedFallbackQueries: queries.slice(1), executedQueries: queries, error: null });
    // No target image was supplied: keep the existing visual hold rather than
    // mistaking query success for a visual approval or valuation admission.
    expect(result.listings).toEqual([]);
    expect(result.visualFilter?.contextListings?.map((item: any) => item.id).sort()).toEqual(['first', 'second', 'third']);
    expect(result.visualFilter).toMatchObject({ status: 'skipped_no_target_image',
      visualExecutionCounts: { inputOccurrenceCount: 3, dispatchedCandidateCount: 0 } });
    expect(vi.mocked(invokeLLM)).not.toHaveBeenCalled();
  });
  it('does not fabricate missing fallback fields or repeat an identical query', async () => {
    const { seen } = mockProvider([[], [], []]);
    const result = await lookupHipstampListings({ title: '14', category: 'stamps', itemDetails: JSON.stringify({ scottNumber: '14' }) });
    expect(seen).toEqual(['14']);
    expect(result.executedQueries).toEqual(['14']);
    expect(result.plannedFallbackQueries).toEqual([]);
  });
  it('records no executed query when the API key is unavailable', async () => {
    vi.stubEnv('HIPSTAMP_API_KEY', '');
    const mock = vi.fn(() => { throw new Error('No unauthenticated request'); });
    vi.stubGlobal('fetch', mock);
    const result = await lookupHipstampListings(input);
    expect(mock).not.toHaveBeenCalled();
    expect(result.executedQueries).toEqual([]);
    expect(result.error).toMatch(/not configured/);
  });
  it('preserves fail-closed provider error handling and reports only requests actually attempted', async () => {
    vi.stubEnv('HIPSTAMP_API_KEY', 'synthetic-three-query-key');
    const mock = vi.fn(async () => new Response('Unauthorized', { status: 401 }));
    vi.stubGlobal('fetch', mock);
    const result = await lookupHipstampListings(input);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(result.executedQueries).toEqual([primary]);
    expect(result.error).toMatch(/HTTP 401/);
    expect(result.listings).toEqual([]);
  });
});
