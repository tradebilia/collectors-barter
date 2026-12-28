// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { httpLink } from '@trpc/client';
import superjson from 'superjson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keep source, identity, protected procedures, client hooks, normalization and
// final pricing real. Isolate only external HTTP/model and forbidden database.
const offline = vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('JWT_SECRET', 'offline-set-raw-route-signing-key');
  for (const key of ['OPENAI_API_KEY', 'TRADEBILIA_OPENAI_API_KEY', 'BUILT_IN_FORGE_API_KEY', 'MANUS_API_KEY']) vi.stubEnv(key, '');
  return { fetch: vi.fn(), summary: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('Shared database access forbidden'); }),
    model: vi.fn(async () => { throw new Error('Controlled external narrative unavailable'); }) };
});
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
import { testAIRouter } from './testAIRouter';
import { DataColumn } from '../client/src/pages/TestAI';
import { trpc } from '../client/src/lib/trpc';
import { POKEMON_PRICE_TRACKER_QUERY_VERSION } from '../shared/testAiPokemonPriceTracker';
import type { NormalizedEvidenceSummary } from '../shared/testAiEvidenceNormalization';

type Row = Record<string, any>;
const KEY = 'offline-set-raw-api-key';
const TARGET: Row = {
  title: 'Charizard VMAX (SV107) - Shining Fates Shiny Vault', category: 'pokemon',
  itemType: 'single_card', condition: 'mint', lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
  itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: 'SV107', cardType: 'VMAX',
    setName: 'Shining Fates Shiny Vault', editionEra: 'Sword & Shield', finish: 'Holo',
    year: '2021', language: 'English', isGraded: 'no', quantity: '1' }),
};
// Public card identity, synthetic reference amounts and compact provider facts.
// No member photo, certificate, inventory record or individual sale is copied.
const CARD: Row = { tcgPlayerId: 232496, setId: 2781, name: 'Charizard VMAX',
  setName: 'Shining Fates: Shiny Vault', cardNumber: 'SV107/SV122', cardType: 'Pokemon',
  prices: { primaryPrinting: 'Holofoil', market: 100.57, low: 58.88 } };
const OTHER: Row = { tcgPlayerId: 900001, setId: 1001, name: 'Blastoise EX',
  cardNumber: 'XY29', setName: 'XY Promos', cardType: 'Pokemon' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: Row[], metadata: Row = {}) => ({ data, metadata: {
  total: data.length, count: data.length, limit: 3, offset: 0, hasMore: false, language: 'english', ...metadata } });
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, primary: Row, setRows: Row, scoped: Row, detail: Row, detailStatus: number;
let root: Root | undefined, container: HTMLDivElement | undefined, client: QueryClient | undefined;
let audits: Row[];
const urls = () => offline.fetch.mock.calls.map(([input]) => new URL(typeof input === 'object' && 'url' in input ? input.url : String(input)));
const paths = () => urls().map(url => url.pathname);

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('TRADEBILIA_STAGING_MODE', '0');
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', KEY); vi.stubEnv('DATABASE_URL', '');
  target = wire(TARGET); primary = catalog([wire(CARD), wire(OTHER), { ...wire(OTHER), tcgPlayerId: 900002 }], { total: 241, hasMore: true });
  setRows = catalog([{ tcgPlayerNumericId: 2781, name: 'Shining Fates: Shiny Vault',
    series: 'Other', releaseDate: '2021-02-19T00:00:00.000Z' }]);
  scoped = catalog([wire(CARD)]); detail = { data: wire(CARD), metadata: { language: 'english' } }; detailStatus = 200; audits = [];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    try {
      expect(url.origin).toBe('https://www.pokemonpricetracker.com');
      expect(url.username + url.password + url.hash).toBe('');
      expect(init.method ?? 'GET').toBe('GET'); expect(init.body ?? null).toBeNull();
      expect(new Headers(init.headers).get('Authorization')).toBe(url.pathname.startsWith('/api/') ? `Bearer ${KEY}` : null);
      const params = Object.fromEntries(url.searchParams);
      if (url.pathname === '/api/v2/cards' && params.setId) {
        expect(params).toEqual({ search: 'Charizard', setId: '2781', language: 'english', limit: '3' }); return json(scoped);
      }
      if (url.pathname === '/api/v2/cards') {
        if (params.set) return json(catalog([]));
        expect(params).toEqual({ search: 'Charizard SV107', language: 'english', limit: '3' }); return json(primary);
      }
      if (url.pathname === '/api/v2/sets') {
        expect(params).toEqual({ search: 'Shining Fates: Shiny Vault', language: 'english', limit: '3' }); return json(setRows);
      }
      if (url.pathname === '/api/v2/cards/232496') return json(detail, detailStatus);
      if (url.pathname === '/api/v2/population') return json({ error: 'Synthetic plan-gated population' }, 403);
      // Preserve the existing public tier before the newly approved bounded
      // named-set attempt. Public failure supplies no selection authority.
      if (url.pathname === '/pokemon-prices') return json({ error: 'Synthetic public discovery unavailable' }, 503);
      throw new Error(`Unconfigured external request: ${url.pathname}`);
    } catch (error) { offline.denied.push(error instanceof Error ? error.message : String(error)); throw error; }
  });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(async () => {
  try {
    if (root) await act(async () => root!.unmount()); client?.clear(); container?.remove();
    expect(offline.denied, JSON.stringify(offline.denied)).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
  } finally { root = undefined; container = undefined; client = undefined;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status,
  headers: { 'Content-Type': 'application/json', 'x-daily-credits-remaining': '40' } }); }
function patchTarget(details: Row, top: Row = {}) { target = { ...target, ...top,
  itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), ...details }) }; }
async function lookup() {
  const before = wire([target, primary, setRows, scoped, detail]);
  const packet: Row = wire(await caller().getPokemonPriceTrackerData(target as any));
  expect([target, primary, setRows, scoped, detail]).toEqual(before);
  expect(packet.sales).toEqual([]); expect(packet.context).toEqual([]);
  expect(packet.valuationWindow).toMatchObject({ returned: 0, recent: 0, historical: 0 });
  expect(JSON.stringify(packet)).not.toContain(KEY); return packet;
}
function zeroSummary(summary: NormalizedEvidenceSummary) {
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency).toMatchObject({ completedSaleCount: 0, askingListingCount: 0, historicalRecordCount: 0 });
  expect(summary.sourceDecisions?.every(source => source.currentValue === 0 && source.historicalTrend === 0
    && source.acceptedPrices.length === 0 && source.analyzerRecords.length === 0)).toBe(true);
}
async function render(packet: Row, side: 'left' | 'right') {
  if (!container) { container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); }
  const rpc = trpc.createClient({ links: [httpLink({ url: 'https://offline.example.test/api/trpc', transformer: superjson,
    fetch: async (input, init) => {
      const url = new URL(String(input)); expect(url.pathname).toBe('/api/trpc/testAI.auditItemValuation');
      expect(init?.method).toBe('POST');
      const auditInput = superjson.deserialize(JSON.parse(String(init?.body))) as Row;
      expect(auditInput.sales).toEqual([]); expect(auditInput.evidenceSummary.guideAnchors).toEqual([]);
      expect(auditInput.evidenceSummary.reviewFlags.every((flag: Row) => flag.message.length <= 600)).toBe(true);
      const audit = wire(await caller().auditItemValuation(auditInput as any)); audits.push(audit);
      return json({ result: { data: superjson.serialize(audit) } });
    } })] });
  await act(async () => root!.render(createElement(trpc.Provider, { client: rpc, queryClient: client! } as any,
    createElement(QueryClientProvider, { client: client! }, createElement(DataColumn, {
      item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(['pokemon_price_tracker']),
      pokemonPriceTrackerData: packet, pokemonPriceTrackerLoading: false, onEvidenceSummary: offline.summary,
    } as any)))));
}
const guide = () => container?.querySelector('[aria-label="Guide Reference"]')
  ?.querySelector('[aria-label="Pokémon Price Tracker guide reference"]');
function noPriceAuthority() {
  zeroSummary(offline.summary.mock.calls.at(-1)![0]);
  const prices = container?.querySelector('[aria-label="Prices from items used in valuation"]');
  expect(prices?.textContent).toContain('0 candidates');
  expect(prices?.textContent).not.toContain('$100.57'); expect(prices?.textContent).not.toContain('$58.88');
  expect(container?.querySelector('[data-final-decision-code]')).toBeNull();
}

describe('verified set-ID raw references through actual protected source and final UI', () => {
  it.each(['left', 'right'] as const)('renders explicit raw prices on %s with no completed-sale or cash authority', async side => {
    const packet = await lookup(); expect(packet.status, packet.messages?.join(' ')).toBe('success');
    expect(packet.selected).toMatchObject({ exactIdentity: true, card: CARD });
    expect(packet.detail).toEqual(detail.data); expect(packet.rawReference).toBeTruthy();
    expect(packet.gradeReference.status).toBe('target_grade_unavailable');
    expect(paths()).toEqual(['/api/v2/cards', '/pokemon-prices', '/api/v2/sets', '/api/v2/cards', '/api/v2/cards/232496', '/api/v2/population']);
    expect(urls().filter(url => url.searchParams.has('setId'))).toHaveLength(1);
    await render(packet, side); expect(guide()).not.toBeNull();
    expect(guide()?.textContent).toContain('$100.57'); expect(guide()?.textContent).toContain('$58.88');
    expect(guide()?.textContent).toMatch(/raw/i); expect(guide()?.textContent).toMatch(/catalog/i);
    expect(guide()?.textContent).not.toMatch(/Average USD|Median USD|Tracked sales/); noPriceAuthority();
    if (side === 'left') {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); });
      expect(audits).toHaveLength(1);
      expect(audits[0].snapshot.profile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0, comparables: [] }); noPriceAuthority();
    }
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('keeps both trade profiles empty even when raw references are returned on both sides', async () => {
    const packet = await lookup(); expect(packet.rawReference).toBeTruthy();
    const result = await caller().analyzeTrade(wire({ leftItem: target, rightItem: target,
      leftHistoricalTrendSales: packet.sales, rightHistoricalTrendSales: packet.sales,
      useImageAnalyzer: false, useVisualFieldCompletion: false }) as any);
    expect(result).toMatchObject({ leftMarketProfile: { primaryValue: null, authoritativeSaleCount: 0 },
      rightMarketProfile: { primaryValue: null, authoritativeSaleCount: 0 } });
  });
  it.each([
    [{ isGraded: undefined }, {}], [{ isGraded: 'Unknown' }, {}],
    [{ isGraded: 'yes' }, { grade: '10', certificationCompany: 'PSA' }],
    [{ isGraded: 'no' }, { grade: '10', certificationCompany: 'PSA' }],
  ])('does not substitute raw prices for unknown, graded or conflicting original state %j', async (details, top) => {
    patchTarget(details, top); const packet = await lookup(); expect(packet.rawReference ?? null).toBeNull();
    await render(packet, 'right'); expect(guide() ?? null).toBeNull(); noPriceAuthority();
  });
  it.each([
    { name: 'Language', value: 'English', isGraded: 'yes' },
    { name: 'Language', value: 'English', gradingCompany: 'PSA' },
    { name: 'Language', value: 'English', grade: '10' },
    { name: 'Language', value: 'English', grade: 'Unknown' },
    { name: 'Language', value: 'English', metadata: { isGraded: 'yes' } },
    { name: 'Language', value: 'English', metadata: { isGraded: {} } },
    { name: 'Language', label: 'Grade', value: 'English' },
  ])('retains opposing or unresolved grading siblings beside a named carrier %j', async carrier => {
    patchTarget({ itemSpecifics: [carrier] }); const packet = await lookup();
    expect(packet.status).toBe('success'); expect(packet.detail).toEqual(detail.data);
    expect(packet.rawReference).toBeNull(); await render(packet, 'right');
    expect(guide() ?? null).toBeNull(); noPriceAuthority();
  });
  it('does not display raw prices from failed independent detail', async () => {
    detailStatus = 503; detail = { error: 'Synthetic unavailable detail' };
    const packet = await lookup(); expect(packet.status).toBe('partial'); expect(packet.detail).toBeNull();
    expect(packet.rawReference ?? null).toBeNull(); await render(packet, 'right'); expect(guide() ?? null).toBeNull(); noPriceAuthority();
  });
  it('does not accept truncated set-specific population even when the exact card is visible', async () => {
    scoped.metadata.hasMore = true; scoped.metadata.total = 50;
    const packet = await lookup(); expect(packet.status).toBe('review_required'); expect(packet.selected).toBeNull();
    expect(packet.rawReference ?? null).toBeNull(); expect(paths()).not.toContain('/api/v2/cards/232496');
  });
  it('retains a contradictory original same-ID representation rather than granting raw reference', async () => {
    primary.data[1] = { ...wire(OTHER), tcgPlayerId: 232496 };
    const packet = await lookup(); expect(packet.status).toBe('review_required'); expect(packet.selected).toBeNull();
    expect(packet.rawReference ?? null).toBeNull(); expect(packet.candidates.some((row: Row) => row.card.name === 'Blastoise EX')).toBe(true);
  });
});
