// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeTestAiSelectedItem } from '../shared/testAiSelectedItem';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
const mocks = vi.hoisted(() => ({ calls: [] as any[], responses: new Map<string, any>(), mutate: vi.fn() }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: new Proxy({}, {
  get: (_, name: string) => ({
    useQuery: (input: any, options: any = {}) => {
      mocks.calls.push({ name, input, options });
      return mocks.responses.get(name + ':' + (input?.certNumber ?? '')) ?? { data: undefined, error: null, isLoading: false, isFetching: false };
    },
    useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
  }),
}) } }));
import { DataColumn } from '../client/src/pages/TestAI';
const target = { title: '1888 Morgan $1 Silver - MS66', category: 'coins', itemType: 'single_coin', grade: 'MS66',
  gradingCompany: 'NGC', certificationCompany: 'NGC', certId: '1234567-001', itemDetails: '{"year":"1888","country":"United States","denomination":"1"}' };
const success = { certNumber: target.certId, gradeInput: 'MS66', numericGrade: '66', status: 'success', message: 'NGC certification lookup completed.',
  data: { title: '1888 MORGAN S$1', grade: 'MS 66', certificationNumber: target.certId, images: ['https://example.test/ngc-front.jpg'] } };
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.calls.length = 0; mocks.responses.clear(); mocks.mutate.mockClear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); });
async function render(item: any = target, selected = ['ngc'], side: 'left' | 'right' = 'left', extra: any = {}) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item, searchItem: item, side, visualProvider: 'openai', enabledSources: new Set(selected), ...extra,
  } as any))));
}
function response(data: any, cert = target.certId) {
  mocks.responses.set('getNgcData:' + cert, { data, error: null, isLoading: false, isFetching: false });
}
function card() { return container.querySelector('[aria-label="NGC certification details"]'); }
function sourceResults() { return [...container.querySelectorAll('h3')].find(node => node.textContent === 'Source results')?.parentElement; }
function enabledNgcCalls() { return mocks.calls.filter(call => call.name === 'getNgcData' && call.options.enabled); }
describe('NGC certificate selection through the actual DataColumn and Evidence Review', () => {
  it('renders certification data outside collapsed technical details and never mounts the auction panel', async () => {
    response(success); await render();
    expect(card()).not.toBeNull(); expect(card()?.closest('details')).toBeNull();
    expect(card()?.textContent).toContain('1888 MORGAN S$1'); expect(card()?.textContent).toContain('MS 66');
    expect(card()?.querySelector('img')?.getAttribute('src')).toBe('https://example.test/ngc-front.jpg');
    expect(container.textContent).not.toContain('NGC Auction Central');
    expect(container.textContent).not.toContain('A complete public HTTPS locator');
    expect(mocks.calls.some(call => call.name === 'getSpecialistMarketplaceData' && call.input?.sourceId === 'ngc')).toBe(false);
    expect(sourceResults()?.textContent).toContain('NGC Cert Lookup');
    expect(sourceResults()?.textContent).toContain('Certification details returned');
    expect(container.querySelector('[aria-label="Marketplace search queries used"]')?.textContent).not.toContain('NGC Cert Lookup');
  });
  it('uses one query observer with certificate and raw MS66, leaving numeric 66 normalization on the server', async () => {
    response(success); await render();
    expect(enabledNgcCalls()).toHaveLength(1);
    expect(enabledNgcCalls().every(call => JSON.stringify(call.input) === JSON.stringify({ certNumber: target.certId, grade: 'MS66' }))).toBe(true);
    expect(enabledNgcCalls().every(call => call.options.retry === false)).toBe(true);
    expect(card()?.textContent).toContain('66');
  });
  it.each(['left', 'right'] as const)('displays correct certification-only status on Item %s without sold-price authority', async side => {
    response(success); let summary: any; await render(target, ['ngc'], side, { onEvidenceSummary: (value: any) => { summary = value; } });
    expect(summary.sources).toHaveLength(1); expect(summary.sources[0]).toMatchObject({ id: 'ngc', kind: 'certification', role: 'certification_context', status: 'success' });
    expect(summary.sourceDecisions[0]).toMatchObject({ completed: 0, accepted: 0, currentValue: 0, historicalTrend: 0, treatment: 'certification_context' });
    expect(summary.guideAnchors).toHaveLength(0);
    expect(buildItemAuditSubmission([{ ...summary.sources[0], packet: success }]).submitted).toHaveLength(0);
    expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('0 candidate');
  });
  it.each([
    [{ certId: undefined }, 'certification number'],
    [{ grade: undefined }, 'grade'],
    [{ grade: 'Raw' }, 'grade'],
    [{ gradingCompany: undefined, certificationCompany: undefined }, 'NGC'],
    [{ gradingCompany: 'PCGS', certificationCompany: 'PCGS' }, 'NGC'],
    [{ certId: '12' }, '5–20'],
  ])('shows the missing/invalid prerequisite %j without sending a lookup', async (patch, reason) => {
    await render({ ...target, ...patch }); expect(enabledNgcCalls()).toHaveLength(0);
    expect(card()?.textContent).toContain(reason); expect(sourceResults()?.textContent).toContain(reason);
    expect(sourceResults()?.textContent).toContain('Not searched');
  });
  it.each(['certId', 'certNumber', 'certificationNumber', 'certificateNumber'])('accepts the actual selected-inventory %s alias and certificationCompany fallback', async alias => {
    const inventory: any = { ...target, certId: undefined, gradingCompany: undefined, [alias]: target.certId };
    response(success); await render(normalizeTestAiSelectedItem(inventory)); expect(enabledNgcCalls().length).toBeGreaterThan(0);
    expect(card()?.textContent).toContain(target.certId);
  });
  it('accepts an NGC company supplied through existing details without changing global normalization', async () => {
    response(success); await render({ ...target, gradingCompany: undefined, certificationCompany: undefined, itemDetails: '{"gradingCompany":"NGC"}' });
    expect(enabledNgcCalls().length).toBeGreaterThan(0);
  });
  it('shows loading in the visible card and Source results, not an empty completed search', async () => {
    mocks.responses.set('getNgcData:' + target.certId, { data: undefined, error: null, isLoading: true, isFetching: true });
    await render(); expect(card()?.textContent).toContain('Looking up'); expect(sourceResults()?.textContent).toContain('Looking up');
    expect(sourceResults()?.textContent).not.toContain('No candidate records returned');
  });
  it.each([
    ['not_found', 'NGC did not find a certification matching that number and grade.'],
    ['error', 'NGC returned a CAPTCHA/403 security block. No bypass was attempted.'],
    ['error', 'NGC lookup returned HTTP 503.'],
    ['error', 'NGC lookup could not be reached. Try again shortly.'],
  ])('surfaces adapter %s explicitly in both visible outputs', async (status, message) => {
    response({ ...success, status, message, data: null }); await render();
    expect(card()?.textContent).toContain(message); expect(sourceResults()?.textContent).toContain(message);
    expect(card()?.textContent).not.toContain('1888 MORGAN S$1');
  });
  it.each(['UNAUTHORIZED', 'FORBIDDEN', 'INTERNAL_SERVER_ERROR'])('surfaces %s RPC error instead of silently showing nothing', async code => {
    mocks.responses.set('getNgcData:' + target.certId, { data: undefined, error: { message: 'synthetic RPC rejection', data: { code } }, isLoading: false, isFetching: false });
    await render(); expect(sourceResults()?.textContent).toContain('Request failed'); expect(card()?.textContent).toMatch(/sign in|administrator|synthetic RPC rejection/i);
  });
  it('does not display old certificate details after changing the target, or old success during a fresh lookup', async () => {
    response(success); await render(); expect(card()?.textContent).toContain('1888 MORGAN S$1');
    await render({ ...target, certId: '7654321-001', title: 'Other coin' }); expect(card()?.textContent).not.toContain('1888 MORGAN S$1');
    mocks.responses.set('getNgcData:' + target.certId, { data: success, error: null, isLoading: false, isFetching: true });
    await render(); expect(card()?.textContent).toContain('Looking up'); expect(card()?.textContent).not.toContain('1888 MORGAN S$1');
  });
  it('does not issue any enabled NGC requests or retain the card when no source is selected', async () => {
    response(success); await render(target, []); expect(enabledNgcCalls()).toHaveLength(0); expect(card()).toBeNull();
    await render(); mocks.calls.length = 0; await render(target, []); expect(enabledNgcCalls()).toHaveLength(0); expect(card()).toBeNull();
  });
});
