// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ response: null as any, mutate: vi.fn(), requested: [] as any[] }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: new Proxy({}, { get: (_, name: string) => ({
  useQuery: (input: any) => {
    if (name === 'getNumistaCoinData') {
      mocks.requested.push(input);
      return input?.title === '1903 Morgan Silver PCGS MS65' ? mocks.response : { data: undefined, error: null, isFetching: false, isLoading: false };
    }
    return { data: undefined, error: null, isFetching: false, isLoading: false };
  },
  useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
}) }) } }));
import { DataColumn } from '../client/src/pages/TestAI';
const item = { title: '1903 Morgan Silver PCGS MS65', category: 'coins', itemType: 'single_coin', grade: 'MS65', gradingCompany: 'PCGS', certificationCompany: 'PCGS',
  itemDetails: JSON.stringify({ year: '1903', country: 'United States', denomination: '$1', variety: 'Morgan', isGraded: 'Yes' }) };
const prices = [ ['F', 49.19], ['VF', 56.99], ['XF', 60.69], ['AU', 61.75], ['UNC', 102.39] ].map(([grade, value]) => ({ grade, value, currency: 'USD' }));
const packet = { status: 'success', data: { id: 100, title: '1 Dollar Morgan Dollar', sourceUrl: 'https://en.numista.com/catalogue/pieces100.html', imageUrl: null,
  query: 'United States 1 Dollar Morgan silver · year=1903', facts: [], guidePrices: prices, guideGrade: 'UNC', guideSelectedGrade: 'MS65', guideMatchType: 'mapped', guideValue: 102.39, guideCurrency: 'USD' },
  guideAnchor: null, guideWarnings: ['Numista selected issue does not independently confirm the target year and mint.'] };
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.useFakeTimers(); mocks.mutate.mockClear(); mocks.requested.length = 0;
  mocks.response = { data: structuredClone(packet), error: null, isFetching: false, isLoading: false };
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers(); });
async function render(side: 'left' | 'right' = 'left', selected = true, target = item) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(selected ? ['numista'] : []),
  } as any))));
}
const guide = () => container.querySelector('[aria-label="Guide Reference"]') as HTMLElement;
const numista = () => (guide()?.querySelector('[aria-label="Numista catalogue guide values"]') ?? null) as HTMLElement | null;
const highlighted = () => numista()?.querySelectorAll('[data-guide-selected="true"]') ?? [];
describe('Numista actual DataColumn -> Run Summary grade references', () => {
  it.each(['left', 'right'] as const)('shows every returned grade and highlights only UNC for target MS65 on Item %s', async side => {
    await render(side);
    expect(numista()).not.toBeNull();
    for (const p of prices) expect(numista()?.textContent).toContain(`$${p.value}`);
    expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(5);
    expect(highlighted()).toHaveLength(1);
    expect(highlighted()[0].getAttribute('data-guide-grade')).toBe('UNC');
    expect(highlighted()[0].className).toContain('bg-amber-950');
    expect(numista()?.textContent).toContain('MS65 → UNC');
    expect(numista()?.textContent).toContain('not an exact certified-grade price');
    expect(numista()?.textContent).toContain('raw / ungraded');
    expect(numista()?.textContent).toContain('not certified-grade prices');
    expect(numista()?.textContent).toContain('No certification premium is added');
    expect(highlighted()[0].textContent).toContain('Uncirculated');
    expect(highlighted()[0].textContent).toContain('Approx. US condition: MS-60 or better');
    expect(highlighted()[0].textContent).toContain('Selected raw-condition reference');
    expect(numista()?.querySelector('[data-guide-grade="F"]')?.textContent).toContain('Approx. US condition: F-12');
    expect(numista()?.textContent).not.toContain('Target-grade reference');
    expect(guide()?.textContent).not.toContain('No guide-price fields were returned');
  });
  it('uses the same raw condition correspondence in the technical provider panel', async () => {
    await render();
    const heading = Array.from(container.querySelectorAll('p')).find(p => p.textContent === 'Raw catalogue reference · guide fallback candidate');
    expect(heading).toBeTruthy();
    expect(heading?.parentElement?.textContent).toContain('Target MS65 → raw Numista condition UNC');
    expect(heading?.parentElement?.textContent).toContain('Raw/ungraded estimate, not an exact certified-grade value');
    const catalogue = Array.from(container.querySelectorAll('details')).find(details => details.querySelector('summary')?.textContent === 'All returned raw / ungraded conditions (5)');
    expect(catalogue?.textContent).toContain('Fine · Approx. US condition: F-12');
    expect(catalogue?.textContent).toContain('Uncirculated · Approx. US condition: MS-60 or better');
    expect(catalogue?.textContent).toContain('UNC: USD 102.39');
  });
  it('preserves the year/mint warning and never describes an unverified estimate as used for valuation', async () => {
    await render();
    expect(numista()?.textContent).toContain('Reference only — not verified for valuation');
    expect(numista()?.textContent).toContain(packet.guideWarnings[0]);
    await act(async () => { vi.advanceTimersByTime(350); });
    const [input, callbacks] = mocks.mutate.mock.calls[0];
    expect(input.sales).toEqual([]);
    expect(input.evidenceSummary.guideAnchors.every((anchor: any) => !anchor.provenanceToken)).toBe(true);
    await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: 'numista-only', snapshot: { profile: { primaryValue: null, valuationBasisReason: 'No verified guide or sales', comparables: [] } } }));
    expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(5);
    expect(highlighted()).toHaveLength(1);
    expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('0 candidates');
  });
  it('suppresses cached Numista grades on refetch, RPC failure, deselection and wrong-category targets', async () => {
    await render(); expect(numista()).not.toBeNull();
    mocks.response = { ...mocks.response, isFetching: true }; await render(); expect(numista()).toBeNull();
    mocks.response = { ...mocks.response, isFetching: false, error: { message: 'Synthetic RPC failure' } }; await render(); expect(numista()).toBeNull();
    mocks.response = { ...mocks.response, error: null }; await render('left', false); expect(numista()).toBeNull();
    await render('left', true, { ...item, category: 'stamps' }); expect(numista()).toBeNull();
  });
  it.each(['error', 'not_found', 'idle'])('does not display grade values from a %s packet even if stale data is attached', async status => {
    mocks.response.data = { ...packet, status }; await render(); expect(numista()).toBeNull();
  });
  it('does not keep another target\'s guide when the current query has no result', async () => {
    await render(); expect(numista()).not.toBeNull();
    await render('left', true, { ...item, title: '1921 Peace Dollar MS65' }); expect(numista()).toBeNull();
  });
  it('does not invent a selected row for an unsupported grade mapping', async () => {
    mocks.response.data = { ...packet, data: { ...packet.data, guideGrade: null, guideValue: null, guideMatchType: null, guideSelectedGrade: null } };
    await render(); expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(5);
    expect(highlighted()).toHaveLength(0);
    expect(numista()?.textContent).toContain('No exact or approved mapped reference');
  });
  it('keeps all returned valid grades without the old twelve-value display ceiling', async () => {
    mocks.response.data = { ...packet, data: { ...packet.data, guidePrices: Array.from({ length: 15 }, (_, i) => ({ grade: `BAND${i}`, value: i + 1, currency: 'USD' })) } };
    await render(); expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(15);
    expect(highlighted()).toHaveLength(0);
  });
  it('omits malformed/non-USD/zero grades and does not highlight another grade with the same price', async () => {
    mocks.response.data = { ...packet, data: { ...packet.data, guidePrices: [
      { grade: 'AU', value: 102.39, currency: 'USD' }, { grade: 'UNC', value: 102.39, currency: 'USD' },
      { grade: 'EUR-GRADE', value: 999, currency: 'EUR' }, { grade: 'BAD', value: NaN, currency: 'USD' },
      { grade: '', value: 55, currency: 'USD' }, { grade: 'ZERO', value: 0, currency: 'USD' },
    ] } };
    await render(); expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(2);
    expect(highlighted()).toHaveLength(1); expect(highlighted()[0].getAttribute('data-guide-grade')).toBe('UNC');
    expect(numista()?.textContent).not.toContain('$999');
  });
});
