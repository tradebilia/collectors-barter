// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedEvidenceSummary } from '../shared/testAiEvidenceNormalization';
import { sourceRequestDisplayData } from '../shared/testAiSourceDisplay';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), summary: vi.fn() }));
// Keep the actual normalization, audit lifecycle, candidate reconciliation and UI.
// Only the external RPC hook boundary is replaced; PPT packets are DataColumn props.
vi.mock('../client/src/lib/trpc', () => ({
  trpc: { testAI: new Proxy({}, { get: () => ({
    useQuery: () => ({ data: undefined, error: null, isFetching: false, isLoading: false }),
    useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
  }) }) },
}));
import { DataColumn } from '../client/src/pages/TestAI';

const item = {
  title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7',
  category: 'pokemon', itemType: 'single_card', grade: '7',
  gradingCompany: 'BGS', certificationCompany: 'BGS',
  itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10',
    setName: 'Call of Legends', finish: 'Holo', language: 'English', isGraded: 'Yes' }),
};
const lifetime = { count: 4, averagePrice: 1744.3, medianPrice: 1652.5, minPrice: 1211, maxPrice: 2461.2 };
const guidePrices = ['$1,744.30', '$1,652.50', '$1,211.00', '$2,461.20'];
function packet() {
  const detail = {
    name: 'Rayquaza (Shiny)', cardNumber: 'SL10', setName: 'Call of Legends',
    prices: { primaryPrinting: 'Holofoil', market: 98765 },
    ebay: { salesByGrade: { bgs7: { ...lifetime }, psa7: { count: 9, averagePrice: 99999 } } },
  };
  return {
    status: 'success', selected: { exactIdentity: true, card: detail }, detail,
    gradeReference: { key: 'bgs7', label: 'BGS 7', status: 'available', summary: { ...lifetime },
      individualListingsStatus: 'not_returned', soldListings: [], message: 'Provider grade summary only.' },
    sales: [], context: [],
    valuationWindow: { days: 365, start: '2025-12-22T00:00:00.000Z', asOf: '2026-12-22T00:00:00.000Z',
      status: 'individual_listings_not_returned', returned: 0, recent: 0, historical: 0, held: 0, malformed: 0 },
  };
}
type Side = 'left' | 'right';
type RenderOptions = { side?: Side; packet?: any; sources?: string[]; loading?: boolean;
  target?: typeof item; soldCompsData?: any };
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
  mocks.mutate.mockClear(); mocks.summary.mockClear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => {
  await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers();
});
async function render(options: RenderOptions = {}) {
  const current = { side: 'left' as Side, packet: packet(), sources: ['pokemon_price_tracker'],
    loading: false, target: item, ...options };
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item: current.target, searchItem: current.target, side: current.side, visualProvider: 'openai',
    enabledSources: new Set(current.sources), pokemonPriceTrackerData: current.packet,
    pokemonPriceTrackerLoading: current.loading, soldCompsData: current.soldCompsData,
    onEvidenceSummary: mocks.summary,
  } as any))));
}
const guide = () => container.querySelector('[aria-label="Guide Reference"]') as HTMLElement | null;
const pptGuide = () => guide()?.querySelector('[aria-label="Pokémon Price Tracker guide reference"]') ?? null;
const salePrices = () => container.querySelector('[aria-label="Prices from items used in valuation"]');
const latestSummary = (): NormalizedEvidenceSummary => mocks.summary.mock.calls.at(-1)![0];
async function tick() { await act(async () => { vi.advanceTimersByTime(350); }); }
function guideMetric(label: string) {
  return Array.from(pptGuide()?.querySelectorAll('dt') ?? [])
    .find(term => term.textContent === label)?.nextElementSibling?.textContent;
}
function expectExactGuide() {
  expect(pptGuide()).not.toBeNull();
  expect(pptGuide()?.textContent).toContain('BGS 7');
  expect(guideMetric('Tracked sales (provider count) — lifetime')).toBe('4');
  expect(guideMetric('Average USD')).toBe('$1,744.30');
  expect(guideMetric('Median USD')).toBe('$1,652.50');
  expect(guideMetric('Range USD')).toBe('$1,211.00 – $2,461.20');
  expect(pptGuide()?.textContent).toContain('not a rolling 365-day summary');
  expect(pptGuide()?.textContent).toContain('do not enter Tradebilia valuation');
  expect(pptGuide()?.textContent).toContain('Business-plan-only');
  expect(pptGuide()?.textContent).toContain('This does not mean zero sales');
  expect(guide()?.textContent).not.toContain('No guide-price fields were returned');
  expect(pptGuide()?.textContent).not.toContain('PSA 7');
  expect(guide()?.textContent).not.toContain('$98,765');
  expect(guide()?.textContent).not.toContain('$99,999');
}
function expectNoSalePrices() {
  expect(salePrices()).not.toBeNull();
  expect(salePrices()?.textContent).toContain('0 candidates');
  expect(salePrices()?.textContent?.match(/Not available/g)).toHaveLength(3);
  for (const price of guidePrices) expect(salePrices()?.textContent).not.toContain(price);
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}

describe.each(['left', 'right'] as const)('PPT guide in the real DataColumn on %s', side => {
  it('shows the exact BGS7 lifetime summary inside Guide Reference without creating candidates or guide authority', async () => {
    const data = freeze(packet()); const before = structuredClone(data);
    await render({ side, packet: data });
    expect(container.querySelector(`[aria-label="Item ${side === 'left' ? 'A' : 'B'} evidence review"]`)).not.toBeNull();
    expectExactGuide(); expectNoSalePrices();
    expect(container.querySelector('[aria-label="Evidence review candidate results"]')?.textContent)
      .toContain('No candidate records are available yet');
    expect(container.querySelector('[aria-label="Evidence review candidate results"] [data-final-decision-code]')).toBeNull();
    const summary = latestSummary();
    expect(summary.sources).toContainEqual(expect.objectContaining({
      id: 'pokemon_price_tracker', kind: 'reference', role: 'reference_context', status: 'success',
    }));
    expect(summary.sourceDecisions?.find(source => source.id === 'pokemon_price_tracker')).toMatchObject({
      kind: 'reference', completed: 0, accepted: 0, currentValue: 0, historicalTrend: 0, acceptedPrices: [], analyzerRecords: [],
    });
    expect(summary.guideAnchors).toEqual([]);
    expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
    expect(summary.evidenceSufficiency.askingListingCount).toBe(0);
    expect(summary.sourceDecisions?.every(source => source.accepted === 0 && source.currentValue === 0)).toBe(true);
    // Diagnostics are intentionally retained; only the new run-summary block is gated.
    expect(container.querySelector('[aria-label="Source and technical audit"]')?.textContent).toContain('Pokémon Price Tracker');
    expect(data).toEqual(before);
  });

  it('still shows the guide when selected market sources return no data', async () => {
    await render({ side, sources: ['pokemon_price_tracker', 'sold_comps', 'ebay_active'] });
    expectExactGuide(); expectNoSalePrices();
    expect(latestSummary().guideAnchors).toEqual([]);
    expect(latestSummary().sources.find(source => source.id === 'sold_comps')?.status).not.toBe('success');
  });

  const invalidStates: Array<[string, () => RenderOptions]> = [
    ['source disabled with other sources enabled', () => ({ sources: ['sold_comps'] })],
    ['loading while a stale successful packet is attached', () => ({ loading: true })],
    ['wrapped failed refresh retaining success status', () => ({ packet: sourceRequestDisplayData(packet(), true, new Error('Synthetic refresh failure')) })],
    ['success packet marked partial', () => ({ packet: { ...packet(), partial: true } })],
    ['success packet with an error', () => ({ packet: { ...packet(), error: 'Synthetic request failure' } })],
    ['category switched away from Pokemon', () => ({ target: { ...item, category: 'sports_cards' } })],
    ['packet absent', () => ({ packet: undefined })],
    ...['error', 'partial', 'review_required', 'not_found'].map(status =>
      [status + ' with stale detail and grade summary', () => ({ packet: { ...packet(), status } })] as [string, () => RenderOptions]),
    ['nonexact selection', () => ({ packet: { ...packet(), selected: { ...packet().selected, exactIdentity: false } } })],
    ['missing selection', () => ({ packet: { ...packet(), selected: null } })],
    ['missing detail despite a selected catalog card', () => ({ packet: { ...packet(), detail: null } })],
    ['nonobject detail', () => ({ packet: { ...packet(), detail: 'stale detail' } })],
    ['array detail', () => ({ packet: { ...packet(), detail: [] } })],
    ['missing grade reference', () => ({ packet: { ...packet(), gradeReference: undefined } })],
    ...['not_returned', 'target_grade_unavailable'].map(status =>
      [status + ' grade with stale prices', () => ({ packet: { ...packet(), gradeReference: { ...packet().gradeReference, status } } })] as [string, () => RenderOptions]),
  ];
  it.each(invalidStates)('removes the run-summary guide for %s', async (_label, options) => {
    await render({ side }); expect(pptGuide()).not.toBeNull();
    await render({ side, ...options() });
    expect(pptGuide()).toBeNull();
    for (const price of guidePrices) expect(guide()?.textContent).not.toContain(price);
    expectNoSalePrices();
  });

  it.each([
    ['missing', null], ['array', []], ['malformed', 'not a summary'], ['count only', { count: 4 }],
    ['zero', { count: 4, averagePrice: 0, medianPrice: 0, minPrice: 0, maxPrice: 0 }],
    ['negative', { count: 4, averagePrice: -1744.3, medianPrice: -1652.5, minPrice: -1211, maxPrice: -2461.2 }],
    ['nonfinite', { count: 4, averagePrice: NaN, medianPrice: Infinity, minPrice: -Infinity, maxPrice: NaN }],
    ['nonnumeric', { count: 4, averagePrice: '1744.30', medianPrice: true, minPrice: {}, maxPrice: null }],
  ])('does not expose a %s summary as guide prices', async (_label, summary) => {
    await render({ side }); expect(pptGuide()).not.toBeNull();
    await render({ side, packet: { ...packet(), gradeReference: { ...packet().gradeReference, summary } } });
    expect(pptGuide()).toBeNull(); expectNoSalePrices();
    expect(guide()?.textContent).not.toContain('$0.00');
    expect(latestSummary().guideAnchors).toEqual([]);
  });

  it('retains a valid positive USD metric but renders invalid companion metrics unavailable without mutating the packet', async () => {
    const data = packet();
    data.gradeReference.summary = { count: -1, averagePrice: 1744.3, medianPrice: 0, minPrice: -1211, maxPrice: NaN };
    freeze(data); const before = structuredClone(data);
    await render({ side, packet: data });
    expect(pptGuide()).not.toBeNull();
    expect(guideMetric('Average USD')).toBe('$1,744.30');
    expect(guideMetric('Tracked sales (provider count) — lifetime')).toBe('Not returned');
    expect(guideMetric('Median USD')).toBe('Not returned');
    expect(guideMetric('Range USD')).toBe('Not returned – Not returned');
    expect(pptGuide()?.textContent).not.toContain('$0.00');
    expect(pptGuide()?.textContent).not.toContain('NaN');
    expect(data).toEqual(before); expectNoSalePrices();
  });
});

describe('PPT guide across the actual Item A audit callback', () => {
  it('preserves reference-only visibility when the final audit has no sales, no guide anchors and no primary value', async () => {
    const data = freeze(packet()); const before = structuredClone(data);
    await render({ packet: data }); await tick();
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    const [input, callbacks] = mocks.mutate.mock.calls[0];
    expect(input.sales).toEqual([]);
    expect(input.evidenceSummary.guideAnchors).toEqual([]);
    expect(input.evidenceSummary.sources).toContainEqual(expect.objectContaining({ id: 'pokemon_price_tracker', kind: 'reference' }));
    await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: 'ppt-guide-only', snapshot: {
      profile: { primaryValue: null, valuationBasis: 'unavailable',
        valuationBasisReason: 'No completed-sale evidence supports a primary value.', comparables: [] },
    } }));
    expect(container.textContent).toContain('Final Item A audit completed');
    expect(container.textContent).toContain('A defensible value cannot currently be established');
    expect(container.textContent).not.toContain('Supported estimate:');
    expectExactGuide(); expectNoSalePrices();
    expect(latestSummary().guideAnchors).toEqual([]);
    expect(data).toEqual(before);
    await tick(); expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps the lifetime guide separate from another source sale selected by the mocked final server receipt', async () => {
    // This is a UI receipt fixture, not source admission: no browser approval or
    // signing token is invented. Only the mocked external audit supplies final use.
    const sale = { title: item.title, price: 1500, currency: 'USD', sourceId: 'sold_comps',
      saleId: 'independent-sale', endedAt: '2026-12-18T00:00:00.000Z',
      metadataOriginOccurrenceKey: 'sold_comps:ppt-guide-ui:occ:0' };
    await render({ sources: ['pokemon_price_tracker', 'sold_comps'], soldCompsData: { status: 'success', listings: [sale] } });
    expectExactGuide(); expectNoSalePrices(); await tick();
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    const [input, callbacks] = mocks.mutate.mock.calls[0];
    expect(input.sales).toHaveLength(1);
    expect(input.sales[0]).toMatchObject({ sourceId: 'sold_comps', saleId: 'independent-sale', price: 1500 });
    expect(input.evidenceSummary.guideAnchors).toEqual([]);
    await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: 'ppt-guide-with-sale', snapshot: { profile: {
      primaryValue: 1500, valuationBasis: 'current_sales_primary', valuationBasisReason: 'Completed sale selected by final audit.',
      comparables: input.sales.map((row: any, intakeOrdinal: number) => ({ ...row, valuationUse: {
        auditRef: { side: 'item_a', analysisRunId: 'ppt-guide-with-sale', intakeOrdinal, displayCorrelation: row.displayCorrelation },
        use: { code: 'CURRENT_SALES_PRIMARY', reasonCodes: [] },
      } })),
    } } }));
    expect(container.textContent).toContain('Final Item A audit completed');
    expect(container.textContent).toContain('Supported estimate:');
    expect(salePrices()?.textContent).toContain('1 candidate');
    expect(salePrices()?.textContent?.match(/\$1,500/g)).toHaveLength(3);
    for (const price of guidePrices) expect(salePrices()?.textContent).not.toContain(price);
    expect(container.querySelector('[aria-label="Evidence review candidate results"] [data-final-decision-code]')
      ?.getAttribute('data-final-decision-code')).toBe('CURRENT_SALES_PRIMARY');
    expectExactGuide();
    expect(latestSummary().guideAnchors).toEqual([]);
  });
});
