// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sourceRequestDisplayData } from '../shared/testAiSourceDisplay';
import { pokemonPriceTrackerGuideReference } from '../client/src/components/test-ai/TestAiPokemonPriceTrackerGuideReference';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), summary: vi.fn() }));
// Real DataColumn/normalization/audit/UI; only the external RPC hooks are mocked.
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: new Proxy({}, { get: () => ({
  useQuery: () => ({ data: undefined, error: null, isFetching: false, isLoading: false }),
  useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
}) }) } }));
import { DataColumn } from '../client/src/pages/TestAI';

const item = { title: 'Charizard VMAX (SV107) - Shining Fates Shiny Vault', category: 'pokemon',
  itemType: 'single_card', condition: 'mint', itemDetails: JSON.stringify({ cardName: 'Charizard',
    cardNumber: 'SV107', cardType: 'VMAX', editionEra: 'Sword & Shield', finish: 'Holo',
    isGraded: 'no', language: 'English', quantity: '1', rarity: 'Holo Rare',
    setName: 'Shining Fates Shiny Vault', year: '2021' }) };
function packet() {
  const detail = { name: 'Charizard VMAX', cardNumber: 'SV107', setName: 'Shining Fates Shiny Vault',
    prices: { market: 100.57, low: 58.88, primaryPrinting: 'Holofoil' } };
  return { status: 'success', selected: { exactIdentity: true, card: detail }, detail,
    rawReference: { status: 'available', eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference',
      currency: 'USD', marketPrice: 100.57, lowestListedPrice: 58.88, printing: 'Holofoil' },
    gradeReference: { status: 'target_grade_unavailable', label: 'Target grade unavailable', summary: null,
      soldListings: [], individualListingsStatus: 'not_returned', message: 'Target grade unavailable' },
    sales: [], context: [], valuationWindow: { days: 365, status: 'target_grade_unavailable',
      start: '2025-12-22T00:00:00.000Z', asOf: '2026-12-22T00:00:00.000Z',
      returned: 0, recent: 0, historical: 0, held: 0, malformed: 0 } };
}
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
  mocks.mutate.mockClear(); mocks.summary.mockClear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers(); });
async function render(side: 'left' | 'right', options: any = {}) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item, searchItem: item, side, visualProvider: 'openai', enabledSources: new Set(['pokemon_price_tracker']),
    pokemonPriceTrackerData: packet(), pokemonPriceTrackerLoading: false, onEvidenceSummary: mocks.summary,
    ...options,
  } as any))));
}
const guide = () => container.querySelector('[aria-label="Guide Reference"]');
const raw = () => guide()?.querySelector('[aria-label="Pokémon Price Tracker raw catalog reference"]') ?? null;
function metric(label: string) { return Array.from(raw()?.querySelectorAll('dt') ?? []).find(term => term.textContent === label)?.nextElementSibling?.textContent; }
function noAuthority() {
  for (const label of ['Prices from items used in valuation', 'Prices from current market context', 'Historic market context sold prices and sale dates']) {
    const panel = container.querySelector(`[aria-label="${label}"]`);
    expect(panel?.textContent).not.toContain('$100.57'); expect(panel?.textContent).not.toContain('$58.88');
  }
  expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('0 candidates');
  expect(container.querySelector('[aria-label="Evidence review candidate results"] [data-final-decision-code]')).toBeNull();
  const summary = mocks.summary.mock.calls.at(-1)![0];
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
  expect(summary.evidenceSufficiency.askingListingCount).toBe(0);
  expect(summary.sourceDecisions?.every((source: any) => source.accepted === 0 && source.currentValue === 0)).toBe(true);
  expect(JSON.stringify(summary)).not.toContain('100.57'); expect(JSON.stringify(summary)).not.toContain('58.88');
}
function freeze<T>(value: T): T { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }

describe.each(['left', 'right'] as const)('raw catalog guide in actual %s DataColumn', side => {
  it('renders original explicit-ungraded Charizard rawReference props in the main Guide Reference, not valuation', async () => {
    const data = freeze(packet()); const before = structuredClone(data);
    await render(side, { pokemonPriceTrackerData: data });
    expect(container.querySelector(`[aria-label="Item ${side === 'left' ? 'A' : 'B'} evidence review"]`)).not.toBeNull();
    expect(raw()).not.toBeNull();
    expect(metric('RAW CATALOG MARKET PRICE')).toBe('$100.57');
    expect(metric('LOWEST LISTED PRICE')).toBe('$58.88');
    expect(metric('Provider printing')).toBe('Holofoil');
    expect(raw()?.textContent).not.toContain('mint');
    expect(raw()?.textContent).toContain('not completed sales');
    expect(raw()?.textContent).toContain('cash terms');
    expect(raw()?.textContent).not.toMatch(/Average|Median|Tracked sales|365-day|lifetime/i);
    expect(guide()?.textContent).not.toContain('No guide-price fields were returned');
    noAuthority(); expect(data).toEqual(before);
  });
  it('retains reference-only display when other selected market APIs have no data', async () => {
    await render(side, { enabledSources: new Set(['pokemon_price_tracker', 'sold_comps', 'ebay_active']) });
    expect(raw()).not.toBeNull(); noAuthority();
  });
  it('shows only provider-known condition and a single available price, without filling the missing price', async () => {
    const data: any = packet();
    data.detail.prices.condition = 'Mint'; data.detail.prices.low = NaN;
    data.rawReference.condition = 'Mint'; delete data.rawReference.lowestListedPrice;
    freeze(data); const before = structuredClone(data);
    await render(side, { pokemonPriceTrackerData: data });
    expect(raw()).not.toBeNull(); expect(metric('RAW CATALOG MARKET PRICE')).toBe('$100.57');
    expect(metric('LOWEST LISTED PRICE')).toBeUndefined(); expect(metric('Provider condition')).toBe('Mint');
    expect(raw()?.textContent).not.toContain('$0.00'); expect(raw()?.textContent).not.toContain('NaN');
    expect(data).toEqual(before); noAuthority();
  });
  const invalid: Array<[string, () => any]> = [
    ['disabled', () => ({ enabledSources: new Set(['sold_comps']) })],
    ['pending stale success', () => ({ pokemonPriceTrackerLoading: true })],
    ['failed refresh', () => ({ pokemonPriceTrackerData: sourceRequestDisplayData(packet(), true, new Error('refresh failure')) })],
    ['wrong category', () => ({ item: { ...item, category: 'sports_cards' }, searchItem: { ...item, category: 'sports_cards' } })],
    ['absent packet', () => ({ pokemonPriceTrackerData: undefined })],
    ...['error', 'partial', 'review_required', 'not_found'].map(status => [status, () => ({ pokemonPriceTrackerData: { ...packet(), status } })] as [string, () => any]),
    ['error field', () => ({ pokemonPriceTrackerData: { ...packet(), error: 'failed' } })],
    ['partial flag', () => ({ pokemonPriceTrackerData: { ...packet(), partial: true } })],
    ['nonexact', () => ({ pokemonPriceTrackerData: { ...packet(), selected: { exactIdentity: false } } })],
    ['absent selection', () => ({ pokemonPriceTrackerData: { ...packet(), selected: null } })],
    ...[null, [], 'invalid'].map(detail => ['malformed detail ' + JSON.stringify(detail), () => ({ pokemonPriceTrackerData: { ...packet(), detail } })] as [string, () => any]),
    ['absent raw qualification', () => ({ pokemonPriceTrackerData: { ...packet(), rawReference: null } })],
    ...[{ status: 'not_returned' }, { eligibility: 'unknown' }, { eligibility: 'graded' }, { scope: 'lifetime' }, { currency: 'EUR' },
      { marketPrice: NaN, lowestListedPrice: -1 }, { marketPrice: '100.57', lowestListedPrice: '58.88' },
      { marketPrice: 99999, lowestListedPrice: 88888 }, { printing: 'Unknown' }, { printing: {} },
      { condition: 'Mint' }, { printing: 'Reverse Holofoil' }, { marketPrice: Infinity, lowestListedPrice: 0 }]
      .map(overrides => [JSON.stringify(overrides), () => ({ pokemonPriceTrackerData: { ...packet(), rawReference: { ...packet().rawReference, ...overrides } } })] as [string, () => any]),
  ];
  it.each(invalid)('suppresses stale/ineligible raw prices: %s', async (_label, options) => {
    await render(side); expect(raw()).not.toBeNull();
    await render(side, options()); expect(raw()).toBeNull();
    expect(guide()?.textContent).not.toContain('$100.57'); expect(guide()?.textContent).not.toContain('$58.88'); noAuthority();
  });
  it('does not treat a graded target with missing grade coverage and no raw qualification as raw', async () => {
    const target = { ...item, title: item.title + ' PSA 10', grade: '10', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ isGraded: 'yes' }) };
    await render(side, { item: target, searchItem: target, pokemonPriceTrackerData: { ...packet(), rawReference: null } });
    expect(raw()).toBeNull(); noAuthority();
  });
  it('leaves the existing graded helper return contract unchanged', () => {
    const data = packet();
    expect(pokemonPriceTrackerGuideReference(data as any)).toBeNull();
    const lifetime = { ...data, gradeReference: { ...data.gradeReference, status: 'available' as const,
      label: 'BGS 7', summary: { count: 4, averagePrice: 1744.3, medianPrice: 1652.5, minPrice: 1211, maxPrice: 2461.2 } } };
    expect(pokemonPriceTrackerGuideReference(lifetime as any)).toEqual(lifetime.gradeReference);
  });
});

it('keeps raw figures outside the actual Item A final audit sales, summary, and supported value', async () => {
  await render('left'); await act(async () => vi.advanceTimersByTime(350));
  expect(mocks.mutate).toHaveBeenCalledTimes(1);
  const [input, callbacks] = mocks.mutate.mock.calls[0];
  expect(input.sales).toEqual([]); expect(input.evidenceSummary.guideAnchors).toEqual([]);
  expect(JSON.stringify(input)).not.toContain('100.57'); expect(JSON.stringify(input)).not.toContain('58.88');
  await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: 'raw-guide-only', snapshot: { profile: {
    primaryValue: null, valuationBasis: 'unavailable', valuationBasisReason: 'No completed-sale evidence.', comparables: [],
  } } }));
  expect(container.textContent).toContain('Final Item A audit completed');
  expect(container.textContent).toContain('A defensible value cannot currently be established');
  expect(container.textContent).not.toContain('Supported estimate:'); expect(raw()).not.toBeNull(); noAuthority();
});
