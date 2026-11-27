// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ response: null as any, requested: [] as any[], mutate: vi.fn() }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-numista-good-ui-key', appId: 'synthetic-test-app' } }));
vi.mock('./db', () => ({ requireDb: () => { throw new Error('DB forbidden'); }, getDb: () => { throw new Error('DB forbidden'); } }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: new Proxy({}, { get: (_, name: string) => ({
  useQuery: (input: any) => {
    if (name === 'getNumistaCoinData') { mocks.requested.push(input); return mocks.response; }
    return { data: undefined, error: null, isFetching: false, isLoading: false };
  }, useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
}) }) } }));
import { DataColumn } from '../client/src/pages/TestAI';
import { numistaCoinGuideQuote } from './testAiGuideEvidence';
import type { NumistaLookup } from './numistaMetadata';
const target = { title: 'Antique 1886 Type 2 Indian Head Cent', category: 'coins', itemType: 'single_coin', grade: '0.00', condition: 'good',
  itemDetails: JSON.stringify({ year: '1886', country: 'United States', denomination: '1c', variety: 'Indian Head', mintMark: '', isGraded: 'No' }) };
const result: NumistaLookup = { status: 'success', data: {
  id: 100, title: '1 Cent Indian Head', sourceUrl: 'https://en.numista.com/catalogue/pieces100.html', imageUrl: null,
  query: 'United States 1 Cent Indian Head · year=1886', matchNote: 'Synthetic acquired issue prices',
  guideIssueId: 200, guideIssueYear: 1886, guideIssueMintMark: '',
  guideValue: 4.12, guideCurrency: 'USD', guideGrade: 'G', guideSelectedGrade: 'GOOD', guideMatchType: 'mapped',
  guidePrices: [['G', 4.12], ['VG', 4.27], ['F', 5.37], ['VF', 5.37], ['XF', 17.38]].map(([grade, value]) => ({ grade: String(grade), value: Number(value), currency: 'USD' })),
  facts: [{ label: 'Issuer', value: 'United States' }, { label: 'Value', value: '1 Cent' }, { label: 'Year', value: '1859–1909' }, { label: 'Object type', value: 'Coin' }],
} };
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.useFakeTimers(); mocks.requested.length = 0; mocks.mutate.mockClear();
  mocks.response = { data: { ...structuredClone(result), ...numistaCoinGuideQuote(result, target) }, error: null, isFetching: false, isLoading: false };
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers(); });
async function render(side: 'left' | 'right' = 'left', selected = true, item = target) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item, searchItem: item, side, visualProvider: 'openai', enabledSources: new Set(selected ? ['numista'] : []),
  } as any))));
}
const guide = () => container.querySelector('[aria-label="Guide Reference"]') as HTMLElement | null;
const numista = () => (guide()?.querySelector('[aria-label="Numista catalogue guide values"]') ?? null) as HTMLElement | null;
const selected = () => numista()?.querySelectorAll('[data-guide-selected="true"]') ?? [];
describe('actual DataColumn raw Good Numista guide reference', () => {
  it.each(['left', 'right'] as const)('selects G $4.12, not VG, and preserves all five raw prices on %s', async side => {
    expect(mocks.response.data.guideAnchor?.value).toBe(4.12);
    expect(mocks.response.data.guideWarnings).toEqual([]);
    await render(side);
    expect(mocks.requested.at(-1)).toMatchObject({ grade: '0.00', condition: 'good', itemDetails: target.itemDetails });
    expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(5);
    expect(selected()).toHaveLength(1);
    expect(selected()[0].getAttribute('data-guide-grade')).toBe('G');
    expect(selected()[0].textContent).toContain('$4.12');
    expect(selected()[0].textContent).toContain('Good');
    expect(selected()[0].className).toContain('bg-emerald-950');
    expect(numista()?.textContent).toContain('GOOD → G');
    expect(numista()?.textContent).toContain('Server-verified guide candidate');
    expect(numista()?.textContent).not.toContain('No exact or approved mapped reference');
    expect(guide()?.textContent).not.toContain('No provider-valid issue-scoped');
    for (const price of result.data!.guidePrices!) expect(numista()?.textContent).toContain(`$${price.value}`);
  });
  it('transports the actual Good guide proof into the audit without creating completed sales', async () => {
    await render(); await act(async () => { vi.advanceTimersByTime(350); });
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    const [input] = mocks.mutate.mock.calls[0];
    expect(input.sales).toEqual([]);
    expect(input.evidenceSummary.guideAnchors).toHaveLength(1);
    expect(input.evidenceSummary.guideAnchors[0]).toMatchObject({ sourceId: 'numista', value: 4.12, grade: 'G', selectedGrade: 'GOOD' });
    expect(input.evidenceSummary.guideAnchors[0].provenanceToken).toBeTruthy();
    expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('0 candidates');
  });
  it('still highlights only a context reference when issue mint is unknown, with no signed authority', async () => {
    const wrong = { ...result, data: { ...result.data!, guideIssueMintMark: null } };
    mocks.response.data = { ...wrong, ...numistaCoinGuideQuote(wrong, target) };
    await render();
    expect(selected()).toHaveLength(1); expect(selected()[0].getAttribute('data-guide-grade')).toBe('G');
    expect(selected()[0].className).toContain('bg-amber-950');
    expect(numista()?.textContent).toContain('selected issue does not independently confirm');
    expect(numista()?.textContent).toContain('Reference only — not verified for valuation');
    expect(mocks.response.data.guideAnchor).toBeNull();
  });
  it.each(['fetching', 'error', 'deselected', 'wrong-category', 'coin-set'])('suppresses stale selected prices for %s', async state => {
    await render(); expect(selected()).toHaveLength(1);
    if (state === 'fetching') mocks.response.isFetching = true;
    if (state === 'error') mocks.response.error = { message: 'Synthetic RPC failure' };
    await render('left', state !== 'deselected', state === 'wrong-category' ? { ...target, category: 'stamps' } : state === 'coin-set' ? { ...target, itemType: 'coin_set' } : target);
    expect(numista()).toBeNull();
  });
  it('does not highlight a neighboring band when no Good provider value was selected', async () => {
    mocks.response.data = { ...result, data: { ...result.data!, guideGrade: null, guideSelectedGrade: null, guideMatchType: null, guideValue: null, guideCurrency: null }, guideAnchor: null, guideWarnings: [] };
    await render(); expect(numista()?.querySelectorAll('[data-guide-grade]')).toHaveLength(5);
    expect(selected()).toHaveLength(0);
  });
});
