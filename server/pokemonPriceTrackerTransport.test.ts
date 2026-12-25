import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const boundary = vi.hoisted(() => ({ exec: vi.fn(), fetch: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: boundary.exec }));
import { fetchPokemonPriceTracker, withPokemonPriceTrackerTransport } from './pokemonPriceTrackerTransport';

const URL = 'https://www.pokemonpricetracker.com/api/v2/cards?search=Charizard+154&language=english&limit=3';
const KEY = 'synthetic-transport-key';
const INIT = { headers: { Accept: 'application/json', Authorization: `Bearer ${KEY}` } };
const fail = (code = 'UND_ERR_CONNECT_TIMEOUT') => new TypeError('fetch failed', {
  cause: Object.assign(new Error('Controlled connection failure'), { code }),
});
let inputs: any[], packet: (request: any) => any, processError: Error | null;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NODE_ENV', 'development'); vi.stubEnv('TRADEBILIA_STAGING_MODE', '1');
  vi.stubGlobal('fetch', boundary.fetch);
  inputs = []; processError = null;
  packet = request => ({ url: request.url, status: 200, headers: { 'content-type': 'application/json' }, body: '{"data":[]}' });
  boundary.fetch.mockRejectedValue(fail());
  boundary.exec.mockImplementation((_command, _args, _options, callback) => ({
    stdin: { on: vi.fn(), end: (raw: string) => {
      const request = JSON.parse(raw); inputs.push(request);
      queueMicrotask(() => callback(processError, JSON.stringify(packet(request)), ''));
    } }, kill: vi.fn(),
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('isolated-development Price Tracker transport', () => {
  it('recovers one connection failure using private stdin, never arguments or child environment', async () => {
    const response = await fetchPokemonPriceTracker(URL, INIT);
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ data: [] });
    expect(boundary.fetch).toHaveBeenCalledTimes(1); expect(boundary.exec).toHaveBeenCalledTimes(1);
    const [command, args, options] = boundary.exec.mock.calls[0];
    expect(command).toBe('python3'); expect(args).toHaveLength(1);
    expect(args[0]).toMatch(/scripts\/pokemon-price-tracker-browser-fetch\.py$/);
    expect(JSON.stringify([args, options])).not.toContain(KEY);
    expect(options.env).not.toHaveProperty('POKEMON_PRICE_TRACKER_API_KEY');
    expect(inputs[0]).toMatchObject({ url: URL, maxBytes: 1_000_000 });
    expect(inputs[0].headers).toContainEqual(['authorization', `Bearer ${KEY}`]);
    expect(response.headers.get('x-tradebilia-provider-transport')).toBe('isolated-development-browser');
  });
  it.each([['production', '1'], ['test', '1'], ['development', '0'], ['development', '']])('does not use browser in mode %s / staging %s', async (mode, staging) => {
    vi.stubEnv('NODE_ENV', mode); vi.stubEnv('TRADEBILIA_STAGING_MODE', staging);
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow('fetch failed');
    expect(boundary.exec).not.toHaveBeenCalled();
  });
  it.each([200, 401, 403, 429, 503])('passes an actual HTTP %s through without a browser retry', async status => {
    boundary.fetch.mockResolvedValue(new Response('provider observation', { status }));
    const response = await fetchPokemonPriceTracker(URL, INIT);
    expect(response.status).toBe(status); expect(await response.text()).toBe('provider observation');
    expect(boundary.exec).not.toHaveBeenCalled();
  });
  it.each(['CERT_HAS_EXPIRED', 'ENOTFOUND', 'EACCES'])('does not conceal an ineligible connection error %s', async code => {
    boundary.fetch.mockRejectedValue(fail(code));
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow('fetch failed');
    expect(boundary.exec).not.toHaveBeenCalled();
  });
  it.each([
    ['different host', 'https://example.test/api/v2/cards', INIT],
    ['HTTP', URL.replace('https:', 'http:'), INIT],
    ['user credentials', URL.replace('https://', 'https://user:pass@'), INIT],
    ['fragment', URL + '#fragment', INIT],
    ['unsupported path', 'https://www.pokemonpricetracker.com/account', INIT],
    ['POST', URL, { ...INIT, method: 'POST' }],
    ['body', URL, { ...INIT, body: 'payload' }],
    ['cookie', URL, { headers: { Cookie: 'session=wrong' } }],
    ['public API credential', 'https://www.pokemonpricetracker.com/pokemon-prices?name=Charizard+154', INIT],
  ])('rejects unsafe %s before any request', async (_name, url, init) => {
    await expect(fetchPokemonPriceTracker(url as string, init as RequestInit)).rejects.toThrow(/Unsafe/);
    expect(boundary.fetch).not.toHaveBeenCalled(); expect(boundary.exec).not.toHaveBeenCalled();
  });
  it('keeps public discovery unauthenticated', async () => {
    const url = 'https://www.pokemonpricetracker.com/pokemon-prices?name=Charizard+154';
    await fetchPokemonPriceTracker(url, { headers: { Accept: 'text/html' }, redirect: 'error' });
    expect(inputs[0].headers).toEqual([['accept', 'text/html']]);
  });
  it('does not retry an already cancelled request', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(fetchPokemonPriceTracker(URL, { ...INIT, signal: controller.signal })).rejects.toThrow();
    expect(boundary.exec).not.toHaveBeenCalled();
  });
  it('does not exceed the original acquisition deadline', async () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(15_001);
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow('fetch failed');
    expect(boundary.exec).not.toHaveBeenCalled();
  });
  it.each([
    ['response URL changed', (r: any) => ({ url: r.url + '&changed=1', status: 200, headers: {}, body: '{}' })],
    ['invalid status', (r: any) => ({ url: r.url, status: 0, headers: {}, body: '{}' })],
    ['oversize body', (r: any) => ({ url: r.url, status: 200, headers: {}, body: 'x'.repeat(1_000_001) })],
    ['missing headers', (r: any) => ({ url: r.url, status: 200, headers: null, body: '{}' })],
    ['credential reflected', (r: any) => ({ url: r.url, status: 200, headers: {}, body: KEY })],
    ['invalid header value', (r: any) => ({ url: r.url, status: 200, headers: { 'x-ratelimit-cost': 5 }, body: '{}' })],
  ])('does not accept a browser packet with %s', async (_name, response) => {
    packet = response;
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow(/recovery was unavailable or failed/);
    expect(boundary.exec).toHaveBeenCalledTimes(1);
  });
  it('preserves plan-denial and quota headers returned by browser transport', async () => {
    packet = r => ({ url: r.url, status: 403, headers: { 'retry-after': '60', 'x-ratelimit-daily-remaining': '0', authorization: KEY, 'set-cookie': 'private' }, body: '{"message":"Plan required"}' });
    const response = await fetchPokemonPriceTracker(URL, INIT);
    expect(response.status).toBe(403); expect(await response.json()).toEqual({ message: 'Plan required' });
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('authorization')).toBeNull(); expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('does not leak subprocess errors or credentials in the displayed failure', async () => {
    processError = new Error(`controlled child stderr ${KEY}`);
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow('HTTPS connection failed (UND_ERR_CONNECT_TIMEOUT)');
    try { await fetchPokemonPriceTracker(URL, INIT); } catch (error) { expect(String(error)).not.toContain(KEY); }
  });
  it('rejects credentials reflected in a retained provider quota header', async () => {
    packet = r => ({ url: r.url, status: 200, headers: { 'x-ratelimit-daily-remaining': KEY }, body: '{"data":[]}' });
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow(/recovery was unavailable or failed/);
  });
  it('rejects escaped JSON credentials before any decoded provider payload is exposed', async () => {
    packet = r => ({ url: r.url, status: 200, headers: {}, body: '{"data":{"nested":{"message":"\\u0073' + KEY.slice(1) + '"}}}' });
    await expect(fetchPokemonPriceTracker(URL, INIT)).rejects.toThrow(/recovery was unavailable or failed/);
  });
  it('reuses only a verified transport within one lookup, with fresh data and reset for the next lookup', async () => {
    await withPokemonPriceTrackerTransport(async () => {
      await fetchPokemonPriceTracker(URL, INIT);
      await fetchPokemonPriceTracker(URL.replace('Charizard', 'Rayquaza'), INIT);
    });
    expect(boundary.fetch).toHaveBeenCalledTimes(1); expect(inputs).toHaveLength(2);
    expect(inputs[1].url).toContain('Rayquaza');
    await withPokemonPriceTrackerTransport(() => fetchPokemonPriceTracker(URL, INIT));
    expect(boundary.fetch).toHaveBeenCalledTimes(2); expect(inputs).toHaveLength(3);
  });
});
