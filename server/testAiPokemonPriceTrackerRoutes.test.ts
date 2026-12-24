import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the actual protected router and provider adapter. Only external HTTP,
// database access, and model invocation are replaced; unexpected work must fail.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(),
  denied: [] as string[],
  db: vi.fn(() => { throw new Error('Pokémon tracker route fixtures forbid database access'); }),
  model: vi.fn(() => { throw new Error('Pokémon tracker route fixtures forbid model calls'); }),
}));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));

import { testAIRouter } from './testAIRouter';

type Row = Record<string, any>;
type Mode = 'success' | 'no_match' | 'unauthorized' | 'rate_limited';
const API_KEY = 'offline-pokemon-tracker-route-key';
const ORIGIN = 'https://www.pokemonpricetracker.com';
const TARGET = {
  title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7',
  category: 'pokemon', itemType: 'single_card', grade: '7.00', certificationCompany: 'BGS',
  itemDetails: JSON.stringify({ cardName: 'Rayquaza', setName: 'Call of Legends', cardNumber: 'SL10',
    editionEra: 'Other', finish: 'Holo', language: 'English' }),
};
// These are provider-owned catalog facts, independent of TARGET.
const CARD = { tcgPlayerId: 88629, name: 'Rayquaza (Shiny)', cardNumber: 'SL10',
  setName: 'Call of Legends', totalSetNumber: null, language: 'English' };
const ORDINARY = { tcgPlayerId: 88628, name: 'Rayquaza', cardNumber: '20/95',
  setName: 'Call of Legends', totalSetNumber: null, language: 'English' };
const BGS7 = { count: 4, averagePrice: 1744.3, medianPrice: 1652.5, minPrice: 1211, maxPrice: 2461.2 };
const DETAIL = {
  ...CARD,
  prices: { market: 485.25, primaryPrinting: 'Holofoil' },
  priceHistory: [{ date: '2026-12-18', market: 485.25 }],
  ebay: { salesByGrade: { bgs7: BGS7, psa7: { count: 9, averagePrice: 999 } } },
  cardmarket: { trendPrice: 450.1, averageSellPrice: 430.2 },
}; // Provider deliberately returns aggregates, not individual soldListings.
const METADATA = { planRestrictions: { message: 'Individual eBay sold listings are not returned on this plan.' } };
const POPULATION_DENIED = { error: 'Forbidden', message: 'Population requires a Business or Enterprise plan.' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = (role = 'admin') => testAIRouter.createCaller({
  user: { id: 1, role } as any, req: { headers: {} } as any, res: {} as any,
});
let mode: Mode;
let searches: number;

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json', 'x-api-calls-consumed': '1',
    'x-ratelimit-daily-remaining': '97', 'x-ratelimit-minute-remaining': '27',
  } });
}

// The provider source may retain original summaries/history but must not gain
// comparable rows, visual decisions, or signed approval authority in transport.
function sourceContextOnly(packet: Row) {
  expect(packet.sales).toEqual([]); expect(packet.context).toEqual([]);
  for (const key of ['listings', 'activeListings', 'broaderActiveListings',
    'marketContext', 'currentMarketContext']) expect(packet).not.toHaveProperty(key);
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      expect(['identityApproval', 'canonicalObservation', 'canonicalObservationToken',
        'provenanceToken', 'visualEvidence', 'visualAudit', 'visualExecution', 'visualFilter', 'visualDecision',
        'finalVisualDecision', 'currentMarketContextAdmission']).not.toContain(key);
      visit(child);
    }
  }
  visit(packet);
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; mode = 'success'; searches = 0;
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', API_KEY);
  vi.stubEnv('DATABASE_URL', '');
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === 'object' && 'url' in input ? input.url : String(input);
    try {
      const url = new URL(href);
      const request = typeof input === 'object' && 'url' in input ? input : undefined;
      const headers = new Headers(init?.headers ?? request?.headers);
      expect(init?.method ?? request?.method ?? 'GET').toBe('GET');
      expect(init?.body ?? request?.body ?? null).toBeNull();
      expect(headers.get('Authorization')).toBe(`Bearer ${API_KEY}`);
      expect(headers.get('Accept')).toBe('application/json');
      expect(url.origin).toBe(ORIGIN);
      expect(url.hash).toBe(''); expect(url.username).toBe(''); expect(url.password).toBe('');
      const params = Object.fromEntries(url.searchParams);
      if (url.pathname === '/api/v2/cards') {
        searches += 1;
        if (searches === 1) {
          expect(params).toEqual({ search: 'Rayquaza SL10', language: 'english', limit: '3' });
        } else if (mode === 'no_match' && searches === 2) {
          expect(params).toEqual({ search: 'Rayquaza', set: 'Call of Legends', language: 'english', limit: '3' });
        } else throw new Error('Unexpected additional catalog lookup');
        if (mode === 'unauthorized') return response({ error: 'Unauthorized', message: 'Invalid API key (controlled 401).' }, 401);
        if (mode === 'rate_limited') return response({ error: 'Too Many Requests', message: 'Provider rate limit exceeded (controlled 429).' }, 429);
        return response({ data: [mode === 'no_match' ? ORDINARY : CARD], metadata: { hasMore: false } });
      }
      if (mode === 'success' && url.pathname === '/api/v2/cards/88629') {
        expect(params).toEqual({ language: 'english', includeEbay: 'true', includeHistory: 'true', includeCardmarket: 'true', days: '365' });
        return response({ data: DETAIL, metadata: METADATA });
      }
      if (mode === 'success' && url.pathname === '/api/v2/population') {
        expect(params).toEqual({ tcgPlayerId: '88629', language: 'english', limit: '1' });
        return response(POPULATION_DENIED, 403);
      }
      throw new Error('Unconfigured HTTP request; no live network allowed');
    } catch (error) {
      // apiGet catches fetch errors, so independently fail even if a swallowed
      // contract violation would otherwise look like an ordinary provider error.
      offline.denied.push(`${href}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  });
  vi.stubGlobal('fetch', offline.fetch);
});

afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});

describe('Pokémon Price Tracker through actual protected route (offline)', () => {
  it('returns intact Rayquaza provider context and exact BGS 7 aggregates through JSON without manufacturing sales or approvals', async () => {
    const originalTarget = wire(TARGET), originalDetail = wire(DETAIL);
    const result: Row = await caller().getPokemonPriceTrackerData(TARGET);
    const transported: Row = wire(result);
    for (const packet of [result, transported]) {
      expect(packet.status).toBe('success');
      expect(packet.selected).toMatchObject({ exactIdentity: true, card: CARD });
      expect(packet.detail).toEqual(originalDetail);
      expect(packet.detail.ebay).not.toHaveProperty('soldListings');
      expect(packet.metadata).toEqual(METADATA);
      expect(packet.population).toMatchObject({ status: 'unavailable_for_plan', data: null });
      expect(packet.population.message).toMatch(/plan|Business|Enterprise/i);
      expect(packet.raw).toMatchObject({ search: { data: [CARD] },
        detail: { data: originalDetail, metadata: METADATA }, population: POPULATION_DENIED });
      expect(packet.gradeReference).toMatchObject({ key: 'bgs7', label: 'BGS 7', status: 'available',
        summary: BGS7, soldListings: [], individualListingsStatus: 'not_returned' });
      expect(packet.gradeReference.summary).not.toEqual(DETAIL.ebay.salesByGrade.psa7);
      expect(packet.messages.join(' ')).toMatch(/context only/i);
      sourceContextOnly(packet);
      expect(JSON.stringify(packet)).not.toContain(API_KEY);
    }
    expect(transported).toEqual(result);
    expect(DETAIL).toEqual(originalDetail); expect(TARGET).toEqual(originalTarget);
    expect(searches).toBe(1); expect(offline.fetch).toHaveBeenCalledTimes(3);
    const paths = offline.fetch.mock.calls.map(([input]) => new URL(typeof input === 'object' && 'url' in input ? input.url : String(input)).pathname);
    expect(paths).toEqual(['/api/v2/cards', '/api/v2/cards/88629', '/api/v2/population']);
  });

  it('denies a non-administrator before any provider request', async () => {
    await expect(caller('user').getPokemonPriceTrackerData(TARGET)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(offline.fetch).not.toHaveBeenCalled();
  });

  it('blocks a collection/lot before any provider request', async () => {
    const result = await caller().getPokemonPriceTrackerData({ ...TARGET, itemType: 'collection_lot' });
    expect(result).toMatchObject({ status: 'not_comparable', comparable: false });
    expect(offline.fetch).not.toHaveBeenCalled();
  });

  it('blocks a non-Pokémon category before any provider request', async () => {
    const result: Row = await caller().getPokemonPriceTrackerData({ ...TARGET, category: 'sports_cards' });
    expect(result.status).toBe('error');
    expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
    expect(result.population.status).toBe('not_checked');
    expect(result.messages.join(' ')).toMatch(/only.*Pokémon|Pokémon.*only/i);
    expect(offline.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['unauthorized', 401, /Invalid API key/],
    ['rate_limited', 429, /rate limit exceeded/],
  ] as const)('retains %s HTTP %s as a failure, not a completed empty lookup', async (failureMode, status, message) => {
    mode = failureMode;
    const result: Row = wire(await caller().getPokemonPriceTrackerData(TARGET));
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(message);
    expect(result.messages.join(' ')).toContain(String(status));
    expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
    expect(result.population.status).toBe('not_checked');
    expect(result.raw.search.message).toMatch(message);
    expect(result.raw.detail).toBeNull(); expect(result.raw.population).toBeNull();
    expect(searches).toBe(1); expect(offline.fetch).toHaveBeenCalledTimes(1);
    sourceContextOnly(result);
  });

  it('holds a wrong catalog identity for review without requesting detail or population', async () => {
    mode = 'no_match';
    const result: Row = wire(await caller().getPokemonPriceTrackerData(TARGET));
    expect(result.status).toBe('review_required');
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.every((candidate: Row) => !candidate.exactIdentity)).toBe(true);
    expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
    expect(result.population.status).toBe('not_checked');
    expect(result.raw.detail).toBeNull(); expect(result.raw.population).toBeNull();
    expect(result.messages.join(' ')).toMatch(/review|none matched/i);
    expect(searches).toBeGreaterThanOrEqual(1); expect(searches).toBeLessThanOrEqual(2);
    expect(offline.fetch.mock.calls.every(([input]) => new URL(typeof input === 'object' && 'url' in input ? input.url : String(input)).pathname === '/api/v2/cards')).toBe(true);
    sourceContextOnly(result);
  });
});
