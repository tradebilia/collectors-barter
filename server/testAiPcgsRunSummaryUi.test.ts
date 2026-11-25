// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ responses: new Map<string, any>(), mutate: vi.fn() }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: new Proxy({}, { get: (_, name: string) => ({
  useQuery: (input: any) => mocks.responses.get(name + ':' + (input?.certNumber ?? '')) ?? { data: undefined, error: null, isLoading: false, isFetching: false },
  useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
}) }) } }));
import { DataColumn } from '../client/src/pages/TestAI';
const item = { title: '1903 Morgan Silver PCGS MS65', category: 'coins', itemType: 'single_coin', grade: 'MS65', gradingCompany: 'PCGS', certificationCompany: 'PCGS', certId: '26778474',
  itemDetails: JSON.stringify({ year: '1903', country: 'United States', denomination: '$1', variety: 'Morgan', isGraded: 'Yes' }) };
const facts = { certNumber: item.certId, status: 'success', data: { name: '1903 $1', grade: 'MS65', year: '1903', denomination: '$1', priceGuideValue: 300, images: [] } };
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.useFakeTimers();
  mocks.responses.clear(); mocks.mutate.mockClear();
  mocks.responses.set('getPcgsData:' + item.certId, { data: facts, error: null, isFetching: false, isLoading: false });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers(); });
async function render(side: 'left' | 'right' = 'left', selected = true, target = item) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(selected ? ['pcgs'] : []),
  } as any))));
}
const guide = () => container.querySelector('[aria-label="Guide Reference"]')?.textContent ?? '';
describe('PCGS guide actual DataColumn handoff', () => {
  it.each(['left', 'right'] as const)('shows $300 in Item %s Run Summary, not only the technical provider panel', async side => {
    await render(side); expect(guide()).toContain('$300'); expect(guide()).toContain('PCGS CoinFacts');
    expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('0 candidates');
  });
  it('retains $300 when the Item A final receipt replaces the source projection', async () => {
    await render(); await act(async () => { vi.advanceTimersByTime(350); });
    const [input, callbacks] = mocks.mutate.mock.calls[0];
    expect(input.sales).toEqual([]);
    await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: 'pcgs-guide-only', snapshot: { profile: { primaryValue: null, valuationBasisReason: 'No sales', comparables: [] } } }));
    expect(guide()).toContain('$300'); expect(container.textContent).toContain('Final Item A audit completed');
  });
  it('hides cached guide values during refetch and after deselecting PCGS', async () => {
    await render(); expect(guide()).toContain('$300');
    mocks.responses.set('getPcgsData:' + item.certId, { data: facts, error: null, isFetching: true, isLoading: false });
    await render(); expect(guide()).not.toContain('$300');
    mocks.responses.set('getPcgsData:' + item.certId, { data: facts, error: null, isFetching: false, isLoading: false });
    await render('left', false); expect(guide()).not.toContain('$300');
  });
  it('hides cached guide values after an RPC error or target change', async () => {
    mocks.responses.set('getPcgsData:' + item.certId, { data: facts, error: { message: 'Synthetic RPC failure' }, isFetching: false, isLoading: false });
    await render(); expect(guide()).not.toContain('$300');
    await render('left', true, { ...item, certId: '12345678' }); expect(guide()).not.toContain('$300');
  });
  it('hides a cached same-cert PCGS guide when the current target becomes NGC', async () => {
    await render(); expect(guide()).toContain('$300');
    await render('left', true, { ...item, gradingCompany: 'NGC', certificationCompany: 'NGC' });
    expect(guide()).not.toContain('$300');
  });
  it('requires the guide packet certificate to match the current target', async () => {
    mocks.responses.set('getPcgsData:' + item.certId, { data: { ...facts, certNumber: '12345678' }, error: null, isFetching: false, isLoading: false });
    await render(); expect(guide()).not.toContain('$300');
  });
});
