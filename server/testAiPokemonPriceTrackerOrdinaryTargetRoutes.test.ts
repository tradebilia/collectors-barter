// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { httpLink } from '@trpc/client';
import superjson from 'superjson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Identity, protected router, scoring, normalization, signing and React are real.
// Replace only external HTTP/model responses and the forbidden database boundary.
const offline = vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('JWT_SECRET', 'synthetic-ordinary-route-signing-key');
  for (const key of ['OPENAI_API_KEY', 'TRADEBILIA_OPENAI_API_KEY', 'BUILT_IN_FORGE_API_KEY', 'MANUS_API_KEY']) vi.stubEnv(key, '');
  return { fetch: vi.fn(), summary: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error('Shared database access forbidden'); }),
    model: vi.fn(async () => { throw new Error('Synthetic external narrative unavailable'); }) };
});
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
import { testAIRouter } from './testAIRouter';
import { DataColumn } from '../client/src/pages/TestAI';
import { trpc } from '../client/src/lib/trpc';
import { POKEMON_PRICE_TRACKER_QUERY_VERSION } from '../shared/testAiPokemonPriceTracker';
import type { NormalizedEvidenceSummary } from '../shared/testAiEvidenceNormalization';

type Row = Record<string, any>;
type Side = 'left' | 'right';
const KEY = 'synthetic-ordinary-api-key';
const TARGET: Row = {
  title: 'Pokemon Charizard', category: 'pokemon', itemType: 'single_card',
  grade: '9', certificationCompany: 'PSA', condition: 'mint',
  lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
  itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '4', setName: 'Shadowless',
    editionEra: 'Shadowless', finishVariant: 'Holo', year: '1999', language: 'English', isGraded: 'yes', quantity: '1' }),
};
// All identifiers, prices and counts below are synthetic, not captured inventory,
// private photos, certificate facts, provider packets or individual sale records.
const CARD: Row = { tcgPlayerId: 900004, setId: 9901, name: 'Charizard',
  cardNumber: '004/102', setName: 'Base Set (Shadowless)', cardType: 'Pokemon',
  edition: 'Shadowless', year: '1999', language: 'English',
  prices: { primaryPrinting: 'Holofoil', market: 41, low: 37 },
  printingsAvailable: ['Holofoil'], dataCompleteness: 'complete' };
const PSA9 = { count: 7, averagePrice: 123, medianPrice: 150, minPrice: 100, maxPrice: 175 };
const OTHER_GRADE = { count: 8, averagePrice: 999, medianPrice: 990, minPrice: 900, maxPrice: 1100 };
const PROMOS: Row[] = [
  { tcgPlayerId: 900101, setId: 9902, name: 'Charizard V', cardNumber: 'SWSH004', setName: 'SWSH Promos', cardType: 'Pokemon' },
  { tcgPlayerId: 900102, setId: 9903, name: 'Blastoise EX', cardNumber: 'XY04', setName: 'XY Promos', cardType: 'Pokemon' },
  { tcgPlayerId: 900103, setId: 9904, name: 'Pikachu', cardNumber: 'SM04', setName: 'SM Promos', cardType: 'Pokemon' },
];
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: Row[], metadata: Row = {}) => ({ data, metadata: {
  total: data.length, count: data.length, limit: 3, offset: 0, hasMore: false, language: 'english', ...metadata } });
const detailFor = (card: Row) => ({ data: { ...wire(card), ebay: {
  salesByGrade: { psa9: wire(PSA9), psa8: wire(OTHER_GRADE), psa10: wire(OTHER_GRADE), bgs9: wire(OTHER_GRADE) },
} }, metadata: { language: 'english' } });
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row, card: Row, primary: Row, fallback: Row, setRows: Row, scoped: Row, detail: Row, detailStatus: number;
let root: Root | undefined, container: HTMLDivElement | undefined, client: QueryClient | undefined;
let audits: Row[], auditInputs: Row[];
let fallbackStatus: number;
const urls = () => offline.fetch.mock.calls.map(([input]) => new URL(typeof input === 'object' && 'url' in input ? input.url : String(input)));
const paths = () => urls().map(url => url.pathname);
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status,
  headers: { 'Content-Type': 'application/json', 'x-daily-credits-remaining': '40' } }); }
function patchTarget(details: Row, top: Row = {}) { target = { ...target, ...top,
  itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), ...details }) }; }
function installCard(next: Row) { card = wire(next); fallback = catalog([wire(card)]); scoped = catalog([wire(card)]);
  setRows = catalog([{ tcgPlayerNumericId: card.setId, name: card.setName, series: 'Other', releaseDate: '1999-01-09T00:00:00.000Z' }]);
  detail = detailFor(card); }
// Independently explicit target control isolates negative dimensions from the
// two requested repairs. It never patches provider cardType or source identity.
function explicitTargetControl() { patchTarget({ cardType: 'Regular', setName: 'Base Set (Shadowless)' }); }

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('TRADEBILIA_STAGING_MODE', '0');
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', KEY); vi.stubEnv('DATABASE_URL', '');
  target = wire(TARGET); primary = catalog(wire(PROMOS), { total: 241, hasMore: true });
  installCard(CARD); detailStatus = 200; audits = []; auditInputs = [];
  fallbackStatus = 200;
  offline.fetch.mockImplementation(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    try {
      expect(url.origin).toBe('https://www.pokemonpricetracker.com');
      expect(url.username + url.password + url.hash).toBe('');
      expect(init.method ?? 'GET').toBe('GET'); expect(init.body ?? null).toBeNull();
      expect(new Headers(init.headers).get('Authorization')).toBe(url.pathname.startsWith('/api/') ? `Bearer ${KEY}` : null);
      const params = Object.fromEntries(url.searchParams), original = JSON.parse(target.itemDetails);
      if (url.pathname === '/api/v2/cards' && params.setId) {
        expect(params).toEqual({ search: original.cardName, setId: String(card.setId), language: 'english', limit: '3' });
        return json(scoped);
      }
      if (url.pathname === '/api/v2/cards') {
        if (params.set) {
          expect(params).toEqual({ search: original.cardName, set: original.setName, language: 'english', limit: '3' });
          return json(fallback, fallbackStatus);
        }
        expect(params).toEqual({ search: `${original.cardName} ${original.cardNumber}`, language: 'english', limit: '3' });
        return json(primary);
      }
      if (url.pathname === '/api/v2/sets') {
        expect(params).toEqual({ search: card.setName, language: 'english', limit: '3' }); return json(setRows);
      }
      if (url.pathname === `/api/v2/cards/${card.tcgPlayerId}`) {
        expect(params).toEqual({ language: 'english', includeHistory: 'true', includeEbay: 'true', includeCardmarket: 'true', days: '365' });
        return json(detail, detailStatus);
      }
      if (url.pathname === '/api/v2/population') {
        expect(params).toEqual({ tcgPlayerId: String(card.tcgPlayerId), language: 'english', limit: '1' });
        return json({ error: 'Synthetic plan-gated population' }, 403);
      }
      if (url.pathname === '/pokemon-prices') {
        expect(params).toEqual({ name: `${original.cardName} ${original.cardNumber}` });
        return json({ error: 'Synthetic unavailable public discovery' }, 503);
      }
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
async function lookup() {
  const before = JSON.stringify([target, card, primary, fallback, setRows, scoped, detail]);
  const result = await caller().getPokemonPriceTrackerData(target as any), packet: Row = wire(result);
  expect(packet).toEqual(result);
  expect(JSON.stringify([target, card, primary, fallback, setRows, scoped, detail])).toBe(before);
  expect(packet.request).toMatchObject({ query: `${JSON.parse(target.itemDetails).cardName} ${JSON.parse(target.itemDetails).cardNumber}`,
    candidateLimit: 3, lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION });
  expect(packet.raw.search).toEqual({ primary, fallback });
  expect(packet.sales).toEqual([]); expect(packet.context).toEqual([]); expect(packet.rawReference).toBeNull();
  expect(packet.valuationWindow).toMatchObject({ days: 365, returned: 0, recent: 0, historical: 0, held: 0 });
  expect(JSON.stringify(packet)).not.toContain(KEY);
  for (const forbidden of ['visualFilter', 'identityApproval', 'canonicalObservation', 'canonicalObservationToken', 'provenanceToken', 'visualEvidence', 'visualExecution'])
    expect(packet).not.toHaveProperty(forbidden);
  return packet;
}
function success(packet: Row) {
  expect(packet.status, packet.messages?.join(' ')).toBe('success');
  expect(packet.selected).toMatchObject({ exactIdentity: true, card });
  expect(packet.detail).toEqual(detail.data); expect(packet.raw.detail).toEqual(detail);
  expect(packet.selected.card.cardType).toBe('Pokemon'); expect(packet.detail.cardType).toBe('Pokemon');
  expect(packet.gradeReference).toMatchObject({ key: 'psa9', label: 'PSA 9', status: 'available', summary: PSA9,
    soldListings: [], individualListingsStatus: 'not_returned' });
  expect(packet.population).toMatchObject({ status: 'unavailable_for_plan', data: null });
  expect(packet.valuationWindow.status).toBe('individual_listings_not_returned');
  expect(packet.discovery).toMatchObject({ complete: true, apiPopulationIncomplete: true });
  expect(paths().filter(path => path === `/api/v2/cards/${card.tcgPlayerId}`)).toHaveLength(1);
  expect(urls().filter(url => url.searchParams.has('setId')).length).toBeLessThanOrEqual(1);
  expect(urls().filter(url => url.pathname === '/api/v2/sets').length).toBeLessThanOrEqual(1);
  // A complete exact name/set fallback can resolve immediately after the repair.
  // If another bounded tier runs, it must retain its actual complete supplying receipt.
  if (packet.discovery.namedSetFallback?.length) {
    expect(packet.discovery.namedSetFallback).toHaveLength(1);
    expect(packet.discovery.namedSetFallback[0]).toMatchObject({ complete: true, setId: String(card.setId), cards: { raw: scoped } });
  } else {
    expect(packet.discovery.publicSearch).toBeNull();
    expect(urls().filter(url => url.searchParams.has('setId'))).toHaveLength(0);
    expect(paths()).toEqual(['/api/v2/cards', '/api/v2/cards', `/api/v2/cards/${card.tcgPlayerId}`, '/api/v2/population']);
  }
}
function zeroSummary(summary: NormalizedEvidenceSummary) {
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency).toMatchObject({ completedSaleCount: 0, askingListingCount: 0, historicalRecordCount: 0 });
  expect(summary.sourceDecisions?.every(source => source.currentValue === 0 && source.historicalTrend === 0
    && source.acceptedPrices.length === 0 && source.analyzerRecords.length === 0 && source.treatment !== 'valuation_guide')).toBe(true);
}
async function render(packet: Row, side: Side) {
  if (!container) { container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); }
  const rpc = trpc.createClient({ links: [httpLink({ url: 'https://offline.example.test/api/trpc', transformer: superjson,
    fetch: async (input, init) => {
      try {
        const url = new URL(String(input)); expect(url.pathname).toBe('/api/trpc/testAI.auditItemValuation');
        expect(url.origin).toBe('https://offline.example.test'); expect(init?.method).toBe('POST');
        const auditInput = superjson.deserialize(JSON.parse(String(init?.body))) as Row;
        expect(auditInput.sales).toEqual([]); zeroSummary(auditInput.evidenceSummary);
        expect(auditInput.evidenceSummary.reviewFlags.every((flag: Row) => flag.message.length <= 600)).toBe(true);
        const audit = wire(await caller().auditItemValuation(auditInput as any)); auditInputs.push(wire(auditInput)); audits.push(audit);
        return json({ result: { data: superjson.serialize(audit) } });
      } catch (error) { offline.denied.push(error instanceof Error ? error.message : String(error)); throw error; }
    } })] });
  await act(async () => root!.render(createElement(trpc.Provider, { client: rpc, queryClient: client! } as any,
    createElement(QueryClientProvider, { client: client! }, createElement(DataColumn, {
      item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(['pokemon_price_tracker']),
      pokemonPriceTrackerData: packet, pokemonPriceTrackerLoading: false, onEvidenceSummary: offline.summary,
    } as any)))));
}
const guide = () => container?.querySelector('[aria-label="Guide Reference"]')
  ?.querySelector('[aria-label="Pokémon Price Tracker guide reference"]');
function metric(label: string) { return Array.from(guide()?.querySelectorAll('dt') ?? []).find(term => term.textContent === label)
  ?.nextElementSibling?.textContent; }
function zeroUi() {
  zeroSummary(offline.summary.mock.calls.at(-1)![0]);
  const prices = container?.querySelector('[aria-label="Prices from items used in valuation"]');
  expect(prices?.textContent).toContain('0 candidates');
  for (const amount of ['$123.00', '$150.00', '$100.00', '$175.00', '$999.00', '$41.00', '$37.00'])
    expect(prices?.textContent).not.toContain(amount);
  expect(container?.querySelector('[data-final-decision-code]')).toBeNull();
}
function lifetimeGuide() {
  expect(guide()).not.toBeNull(); expect(guide()?.textContent).toContain('PSA 9');
  expect(metric('Tracked sales (provider count) — lifetime')).toBe('7');
  expect(metric('Average USD')).toBe('$123.00'); expect(metric('Median USD')).toBe('$150.00');
  expect(metric('Range USD')).toBe('$100.00 – $175.00');
  for (const text of ['not a rolling 365-day summary', 'do not enter Tradebilia valuation', 'This does not mean zero sales'])
    expect(guide()?.textContent).toContain(text);
  for (const amount of ['$999.00', '$41.00', '$37.00']) expect(guide()?.textContent).not.toContain(amount);
  zeroUi();
}
async function cleanAudit() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); });
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({ side: 'item_a', snapshot: { profile: { primaryValue: null,
    authoritativeSaleCount: 0, valuationBasis: 'insufficient_evidence', comparables: [] } } });
  expect(container?.textContent).toContain('Final Item A audit completed'); zeroUi();
}
function held(packet: Row, dimension: string) {
  expect(packet.status).toBe('review_required'); expect(packet.selected).toBeNull(); expect(packet.detail).toBeNull();
  expect(packet.candidates.some((row: Row) => row.failingDimensions.includes(dimension))).toBe(true);
  expect(packet.gradeReference?.status).not.toBe('available');
  expect(paths()).not.toContain(`/api/v2/cards/${card.tcgPlayerId}`);
}
async function trade(left: Row, right: Row, leftSummary: Row, rightSummary: Row) {
  const input = wire({ leftItem: left, rightItem: right, leftHistoricalTrendSales: [], rightHistoricalTrendSales: [],
    leftEvidenceSummary: leftSummary, rightEvidenceSummary: rightSummary,
    useImageAnalyzer: false, useVisualFieldCompletion: false });
  const before = JSON.stringify(input), result: Row = wire(await caller().analyzeTrade(input as any));
  expect(JSON.stringify(input)).toBe(before);
  for (const profile of [result.leftMarketProfile, result.rightMarketProfile])
    expect(profile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0, valuationBasis: 'insufficient_evidence', comparables: [] });
  expect(result.tradeTerms).toMatchObject({ termsStatus: 'insufficient_evidence', evidenceStrength: 'unavailable', cashAdjustment: null,
    rawMidpointDifference: null, adjustedMidpointDifference: null, suggestedCashRange: null });
  for (const snapshot of [result.leftAnalysisSnapshot, result.rightAnalysisSnapshot])
    expect(snapshot.evidence.sourceStatuses.map((source: Row) => source.id)).toEqual(['pokemon_price_tracker', 'pokemon_price_tracker_sales']);
}

describe('ordinary affirmative Pokémon targets through protected lookup, real evidence and Item A/B', () => {
  it('uses the shared general identity query version at runtime', () => {
    expect(POKEMON_PRICE_TRACKER_QUERY_VERSION).toBe('ppt-general-identity-v9');
  });
  it.each(['left', 'right'] as const)('selects ordinary Shadowless Charizard and renders only PSA9 lifetime reference on %s', async side => {
    const packet = await lookup(); success(packet);
    expect(target.title).toBe('Pokemon Charizard'); expect(JSON.parse(target.itemDetails)).not.toHaveProperty('cardType');
    expect(packet.request.identity).toMatchObject({ cardName: 'Charizard', cardNumber: '4', setName: 'Shadowless' });
    expect(primary.data).toHaveLength(3); expect(primary.metadata.total).toBe(241);
    await render(packet, side); lifetimeGuide();
    expect(container?.querySelector(`[aria-label="Item ${side === 'left' ? 'A' : 'B'} evidence review"]`)).not.toBeNull();
    if (side === 'left') await cleanAudit(); expect(offline.model).not.toHaveBeenCalled();
  });
  it('accepts a second independent ordinary subject/number rather than special-casing Charizard', async () => {
    patchTarget({ cardName: 'Blastoise', cardNumber: '2' }, { title: 'Pokemon Blastoise' });
    installCard({ ...CARD, tcgPlayerId: 900002, name: 'Blastoise', cardNumber: '002/102' });
    const packet = await lookup(); success(packet); await render(packet, 'right'); lifetimeGuide();
    expect(packet.selected.card.name).toBe('Blastoise'); expect(offline.model).not.toHaveBeenCalled();
  });
  it('uses verified complete named-set-ID membership when the name/set supplying population remains truncated', async () => {
    fallback.metadata.total = 241; fallback.metadata.hasMore = true;
    const packet = await lookup(); success(packet);
    expect(packet.discovery.namedSetFallback).toHaveLength(1);
    expect(packet.discovery.namedSetFallback[0]).toMatchObject({ complete: true,
      set: { raw: setRows }, cards: { raw: scoped } });
    expect(packet.discovery.publicSearch).toMatchObject({ complete: false });
    expect(paths()).toEqual(['/api/v2/cards', '/api/v2/cards', '/pokemon-prices', '/api/v2/sets', '/api/v2/cards', `/api/v2/cards/${card.tcgPlayerId}`, '/api/v2/population']);
  });
  it('carries separately rendered real Item A/B summaries through trade without guide anchors, price or cash', async () => {
    const left = wire(target), packetA = await lookup(); success(packetA);
    await render(packetA, 'left'); lifetimeGuide(); await cleanAudit();
    const leftSummary = wire(auditInputs[0].evidenceSummary);
    patchTarget({ cardName: 'Blastoise', cardNumber: '2' }, { title: 'Pokemon Blastoise' });
    installCard({ ...CARD, tcgPlayerId: 900002, name: 'Blastoise', cardNumber: '002/102' });
    offline.fetch.mockClear(); const packetB = await lookup(); success(packetB);
    await render(packetB, 'right'); lifetimeGuide();
    await trade(left, target, leftSummary, wire(offline.summary.mock.calls.at(-1)![0]));
  });
  it('proves the real UI/audit/trade scaffold with an independently explicit Regular and exact-label positive control', async () => {
    explicitTargetControl(); const packet = await lookup(); success(packet);
    await render(packet, 'left'); lifetimeGuide(); await cleanAudit();
    const leftSummary = wire(auditInputs[0].evidenceSummary);
    await render(packet, 'right'); lifetimeGuide();
    await trade(target, target, leftSummary, wire(offline.summary.mock.calls.at(-1)![0]));
  });
  it.each(['Charizard', 'Maybe Pokemon Charizard', 'Pokemon Charizard reference'])('holds nonaffirmative target title %s with missing-target Card Type diagnostics in packet, bounded audit and technical candidates', async title => {
    patchTarget({ setName: 'Base Set (Shadowless)' }, { title });
    const packet = await lookup(); held(packet, 'mechanic');
    const best = packet.candidates.find((row: Row) => row.card.tcgPlayerId === card.tcgPlayerId);
    expect(Array.isArray(best.identityDiagnostics)).toBe(true);
    expect(best.identityDiagnostics.join(' ')).toMatch(/missing.*target.*card\s*type/i);
    expect(packet.messages.join(' ')).toMatch(/missing.*target.*card\s*type/i);
    await render(packet, 'left');
    const technical = Array.from(container!.querySelectorAll('details')).find(node => node.querySelector('summary')?.textContent?.startsWith('Catalog candidates'));
    expect(technical?.textContent).toMatch(/missing.*target.*card\s*type/i);
    expect(guide() ?? null).toBeNull(); zeroUi();
    expect(offline.summary.mock.calls.at(-1)![0].reviewFlags.some((flag: Row) => /missing.*target.*card\s*type/i.test(flag.message))).toBe(true);
    await cleanAudit();
  });
  it('preserves missing-target-type reasons ahead of a long failed fallback in the real bounded Item A audit', async () => {
    patchTarget({ setName: 'Base Set (Shadowless)' }, { title: 'Charizard' });
    primary = catalog([wire(card)], { total: 241, hasMore: true });
    const originalError = 'Synthetic fallback unavailable: ' + 'x'.repeat(800);
    fallback = { error: originalError }; fallbackStatus = 503;
    const packet = await lookup();
    expect(packet.status).toBe('error'); expect(packet.selected).toBeNull(); expect(packet.detail).toBeNull();
    expect(packet.messages[0]).toMatch(/missing target card\s*type/i);
    expect(packet.messages.join(' ')).toContain(originalError);
    expect(packet.raw.search.fallback.error).toBe(originalError);
    expect(paths()).toEqual(['/api/v2/cards', '/api/v2/cards']);
    await render(packet, 'left'); zeroUi();
    const flags = offline.summary.mock.calls.at(-1)![0].reviewFlags;
    expect(flags.some((flag: Row) => /missing target card\s*type/i.test(flag.message))).toBe(true);
    expect(flags.every((flag: Row) => flag.message.length <= 600)).toBe(true);
    await cleanAudit();
  });
  it('holds an explicit enhanced target against an ordinary generic-class catalog', async () => {
    explicitTargetControl(); patchTarget({ cardType: 'V' }, { title: 'Pokemon Charizard V' });
    held(await lookup(), 'mechanic');
  });
  it('holds an enhanced candidate against an explicitly ordinary target instead of treating Pokemon as universal', async () => {
    explicitTargetControl(); installCard({ ...CARD, name: 'Charizard GX' });
    held(await lookup(), 'mechanic');
  });
  it.each([
    ['setName', { setName: 'Base Set' }],
    ['cardNumber', { cardNumber: '005/102' }],
    ['language', { language: 'Japanese' }],
    ['finish', { prices: { primaryPrinting: 'Reverse Holofoil', market: 41, low: 37 }, printingsAvailable: ['Reverse Holofoil'] }],
    ['edition', { edition: '1st Edition' }],
  ] as [string, Row][])('retains independent catalog opposition in %s', async (dimension, patch) => {
    explicitTargetControl();
    // Shadowless is not itself an Unlimited declaration. Supply the independent
    // opposing edition explicitly; keep original provider/target claims intact.
    if (dimension === 'edition') patchTarget({ editionEra: 'Unlimited' });
    installCard({ ...CARD, ...patch });
    const packet = await lookup(); held(packet, dimension);
    expect(packet.raw.search.fallback.data[0]).toEqual(card);
  });
  it('does not invent Unlimited opposition from the Shadowless printing label', async () => {
    installCard({ ...CARD, edition: '1st Edition' });
    const packet = await lookup(); success(packet);
    expect(JSON.parse(target.itemDetails).editionEra).toBe('Shadowless');
    expect(packet.detail.edition).toBe('1st Edition');
  });
  it('retains conflicting same-ID original representations and renders each technical occurrence without selecting one', async () => {
    explicitTargetControl(); fallback = catalog([wire(card), { ...wire(card), name: 'Blastoise', cardNumber: '002/102' }]);
    const packet = await lookup(); expect(packet.status).toBe('review_required'); expect(packet.selected).toBeNull();
    expect(packet.messages.join(' ')).toMatch(/conflicting.*share an ID/i);
    expect(packet.candidates.filter((row: Row) => row.card.tcgPlayerId === card.tcgPlayerId)).toHaveLength(2);
    await render(packet, 'right');
    const technical = Array.from(container!.querySelectorAll('details')).find(node => node.querySelector('summary')?.textContent?.startsWith('Catalog candidates'));
    expect(technical?.textContent).toContain('Charizard'); expect(technical?.textContent).toContain('Blastoise');
    expect(guide() ?? null).toBeNull(); zeroUi();
  });
  it.each(['malformed', 'incomplete'])('does not expose grade or raw reference from %s independent detail', async shape => {
    explicitTargetControl(); detail = shape === 'malformed' ? { data: [], metadata: { language: 'english' } }
      : { data: { tcgPlayerId: card.tcgPlayerId, ebay: { salesByGrade: { psa9: wire(PSA9) } } }, metadata: { language: 'english' } };
    const packet = await lookup(); expect(packet.status).toBe('partial'); expect(packet.selected.exactIdentity).toBe(true);
    expect(packet.detail).toBeNull(); expect(packet.raw.detail).toEqual(detail);
    expect(packet.gradeReference).toMatchObject({ key: 'psa9', status: 'not_returned', summary: null, soldListings: [] });
    await render(packet, 'right'); expect(guide() ?? null).toBeNull(); zeroUi();
  });
  it('preserves missing PSA9 as unavailable despite other grades and positive raw prices', async () => {
    explicitTargetControl(); delete detail.data.ebay.salesByGrade.psa9;
    const packet = await lookup(); expect(packet.status).toBe('success'); expect(packet.detail).toEqual(detail.data);
    expect(packet.gradeReference).toMatchObject({ key: 'psa9', label: 'PSA 9', status: 'not_returned', summary: null, soldListings: [] });
    expect(packet.gradeReference.message).toContain('another grade was not substituted');
    for (const side of ['left', 'right'] as const) { await render(packet, side); expect(guide() ?? null).toBeNull(); zeroUi(); }
  });
  it('keeps failed exact-detail acquisition partial rather than completed-empty or raw fallback', async () => {
    explicitTargetControl(); detailStatus = 503; detail = { error: 'Synthetic detail unavailable' };
    const packet = await lookup(); expect(packet.status).toBe('partial'); expect(packet.detail).toBeNull();
    expect(packet.gradeReference).toMatchObject({ status: 'not_returned', summary: null });
    expect(packet.raw.detail).toEqual(detail); await render(packet, 'right'); expect(guide() ?? null).toBeNull(); zeroUi();
  });
  it('never selects an incomplete named-set-ID card population just because the exact card is visible', async () => {
    explicitTargetControl(); fallback.metadata.total = 241; fallback.metadata.hasMore = true;
    scoped.metadata.total = 50; scoped.metadata.hasMore = true;
    const packet = await lookup(); expect(packet.status).toBe('review_required'); expect(packet.selected).toBeNull();
    expect(packet.discovery.namedSetFallback[0]).toMatchObject({ complete: false, cards: { raw: scoped } });
    expect(paths()).not.toContain(`/api/v2/cards/${card.tcgPlayerId}`);
  });
});
