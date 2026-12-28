// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvidenceSourceObservation, NormalizedEvidenceSummary } from '../shared/testAiEvidenceNormalization';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { sourceRequestDisplayData } from '../shared/testAiSourceDisplay';

const offline = vi.hoisted(() => ({
  mutate: vi.fn(), summary: vi.fn(),
  fetch: vi.fn(() => { throw new Error('Audit bounds fixtures forbid HTTP'); }),
  db: vi.fn(() => { throw new Error('Audit bounds fixtures forbid database access'); }),
  model: vi.fn(() => { throw new Error('Audit bounds fixtures isolate the external model boundary'); }),
}));
// Keep the actual client, normalization, scorer, signers, audit and protected
// procedures. Only external RPC hooks, HTTP, model and forbidden DB are isolated.
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('../client/src/lib/trpc', () => ({
  trpc: { testAI: new Proxy({}, { get: () => ({
    useQuery: () => ({ data: undefined, error: null, isFetching: false, isLoading: false }),
    useMutation: () => ({ mutate: offline.mutate, isPending: false }),
  }) }) },
}));
import { DataColumn } from '../client/src/pages/TestAI';
import { testAIRouter, testAiEvidenceSummarySchema } from './testAIRouter';

const target = {
  title: '2022 Charizard V Full Art #154 PSA 10', category: 'pokemon', itemType: 'single_card',
  grade: '10', condition: 'mint', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '154', cardType: 'V',
    setName: 'Pokemon Sword & Shield', finish: 'Full Art', language: 'English', isGraded: 'yes', year: '2022' }),
};
const diagnostic = 'Independent catalog/detail identity remains unresolved; retained originals and plan diagnostics require review. '.repeat(12);
const unresolvedPhrase = 'Unresolved review or selection; this is not a completed empty lookup.';
function packet() {
  return { status: 'review_required', selected: null, detail: null, sales: [], context: [],
    messages: [diagnostic], raw: { search: { metadata: { hasMore: true }, diagnostic }, detail: null },
    valuationWindow: { days: 365, returned: 0, recent: 0, historical: 0, held: 0, malformed: 0, status: 'catalog_unavailable' } };
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = (role = 'admin') => testAIRouter.createCaller({
  user: { id: 1, role } as any, req: { headers: {} } as any, res: {} as any,
});
function artifact(name: string, value: unknown) {
  if (!process.env.PPT_AUDIT_ARTIFACT_PREFIX) return;
  const prefix = process.env.PPT_AUDIT_ARTIFACT_PREFIX;
  if (!prefix.startsWith('/tmp/ppt-approved-repair/audit')) throw new Error('Audit artifacts must stay outside Git');
  mkdirSync('/tmp/ppt-approved-repair', { recursive: true });
  writeFileSync(`${prefix}-${name}.json`, JSON.stringify(value, null, 2) + '\n');
}
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));
  vi.stubEnv('DATABASE_URL', ''); vi.stubGlobal('fetch', offline.fetch);
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => {
  try {
    await act(async () => root.unmount()); client.clear(); container.remove();
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled();
    // Trade has one isolated narrative attempt; standalone audit has none.
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(1);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});
async function render(data?: any, side: 'left' | 'right' = 'left', loading = false) {
  if (arguments.length === 0) data = packet();
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(['pokemon_price_tracker']),
    pokemonPriceTrackerData: data, pokemonPriceTrackerLoading: loading, onEvidenceSummary: offline.summary,
  } as any))));
}
const summary = (): NormalizedEvidenceSummary => offline.summary.mock.calls.at(-1)![0];
async function tick() { await act(async () => { vi.advanceTimersByTime(350); }); }
function noPromotion(current: NormalizedEvidenceSummary) {
  expect(current.guideAnchors).toEqual([]);
  expect(current.evidenceSufficiency).toMatchObject({ completedSaleCount: 0, askingListingCount: 0, historicalRecordCount: 0 });
  expect(current.sourceDecisions?.every(source => source.completed === 0 && source.accepted === 0
    && source.currentValue === 0 && source.historicalTrend === 0 && source.acceptedPrices.length === 0
    && source.analyzerRecords.length === 0 && source.treatment !== 'valuation_guide')).toBe(true);
}
function coverage(current: NormalizedEvidenceSummary) { return current.reviewFlags.filter(flag => flag.kind === 'coverage'); }

// Discover the actual private component mounted by DataColumn for arbitrary
// source-label boundary controls, without exporting production internals,
// copying its code, mocking normalization or fabricating its output.
function actualSummaryComponent() {
  function find(fiber: any): any {
    if (!fiber) return undefined;
    if (fiber.type?.name === 'EvidenceNormalizationSummary') return fiber.type;
    return find(fiber.child) ?? find(fiber.sibling);
  }
  const component = find((root as any)._internalRoot.current);
  expect(component, 'DataColumn must mount its real EvidenceNormalizationSummary').toBeTypeOf('function');
  return component;
}
async function renderObservations(observations: EvidenceSourceObservation[], side: 'left' | 'right' = 'right') {
  await render(); const component = actualSummaryComponent(); offline.mutate.mockClear();
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(component, {
    item: target, marketItem: target, side, enabledSources: new Set(), specialistObservations: observations,
    extraReviewPackets: {}, onSummaryChange: offline.summary,
  }))));
}

describe('PPT unresolved diagnostics through actual DataColumn and protected audit', () => {
  it.each(['left', 'right'] as const)('bounds both coverage flags after labels on %s, preserving full packets and source semantics', async side => {
    const data = freeze(packet()), before = wire(data);
    await render(data, side);
    const current = summary(), flags = coverage(current);
    artifact(`${side}-client`, { originalPacket: data, summary: current, flagLengths: flags.map(flag => flag.message.length) });
    expect(current.sources).toEqual([
      expect.objectContaining({ id: 'pokemon_price_tracker', kind: 'reference', role: 'reference_context', status: 'not_found' }),
      expect.objectContaining({ id: 'pokemon_price_tracker_sales', kind: 'market_completed', role: 'historical_context', status: 'not_found' }),
    ]);
    expect(flags.map(flag => flag.sourceId)).toEqual(['pokemon_price_tracker', 'pokemon_price_tracker_sales']);
    expect(flags).toHaveLength(2);
    for (const flag of flags) {
      const source = current.sources.find(source => source.id === flag.sourceId)!;
      expect(source.message).toContain(unresolvedPhrase);
      expect(flag.sourceLabel).toBe(source.label);
      expect(flag.message).toBe(`${source.label}: ${source.message}`.slice(0, 600));
      expect(flag.message.length).toBeLessThanOrEqual(600);
      expect(flag.message).not.toContain('returned no record for the selected lookup');
      expect(current.selectedSourceSummaries?.[current.sources.indexOf(source)]).toBe(`${source.label}: ${source.message}`);
    }
    noPromotion(current);
    expect(data).toEqual(before); expect(data.messages[0].length).toBeGreaterThan(600);
    if (side === 'right') { await tick(); expect(offline.mutate).not.toHaveBeenCalled(); }
  });

  it('JSON submitted by the real standalone Item A audit is accepted by the real protected caller without HTTP/model/DB', async () => {
    const data = freeze(packet()), before = wire(data);
    await render(data); await tick(); expect(offline.mutate).toHaveBeenCalledTimes(1);
    const [input, callbacks] = offline.mutate.mock.calls[0], submitted = wire(input), unchanged = wire(submitted);
    let receipt: any, failure: any;
    try { receipt = wire(await caller().auditItemValuation(submitted)); }
    catch (error: any) { failure = { code: error.code, message: error.message }; }
    artifact('standalone', { input: submitted, flagLengths: coverage(input.evidenceSummary).map(flag => flag.message.length), receipt, failure });
    expect(failure, 'Actual DataColumn audit JSON must satisfy unchanged protected max(600)').toBeUndefined();
    expect(testAiEvidenceSummarySchema.safeParse(submitted.evidenceSummary).success).toBe(true);
    expect(submitted.sales).toEqual([]); noPromotion(submitted.evidenceSummary);
    expect(receipt).toMatchObject({ side: 'item_a', snapshot: { profile: {
      primaryValue: null, authoritativeSaleCount: 0, valuationBasis: 'insufficient_evidence', comparables: [],
    } } });
    await act(async () => callbacks.onSuccess(receipt));
    expect(container.textContent).toContain('Final Item A audit completed');
    expect(container.textContent).toContain('A defensible value cannot currently be established');
    expect(container.textContent).not.toContain('Supported estimate:');
    expect(data).toEqual(before); expect(submitted).toEqual(unchanged);
    await tick(); expect(offline.mutate).toHaveBeenCalledTimes(1);
    expect(offline.model).not.toHaveBeenCalled();
  });

  it('carries actual Item B summary and Item A JSON through protected trade with only the external narrative isolated', async () => {
    await render(packet(), 'left'); await tick();
    const itemA = wire(offline.mutate.mock.calls[0][0]);
    await render(packet(), 'right'); const itemB = wire(summary());
    const input = { leftItem: target, rightItem: target, useImageAnalyzer: false, useVisualFieldCompletion: false,
      leftHistoricalTrendSales: itemA.sales, rightHistoricalTrendSales: [],
      leftEvidenceSummary: itemA.evidenceSummary, rightEvidenceSummary: itemB };
    let receipt: any, failure: any;
    try { receipt = wire(await caller().analyzeTrade(wire(input))); }
    catch (error: any) { failure = { code: error.code, message: error.message }; }
    artifact('trade', { input, receipt, failure, modelBoundaryAttempts: offline.model.mock.calls.length });
    expect(failure).toBeUndefined();
    expect(receipt.leftMarketProfile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0 });
    expect(receipt.rightMarketProfile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0 });
    expect(receipt.leftAnalysisSnapshot.evidence.sourceStatuses.map((source: any) => source.id))
      .toEqual(['pokemon_price_tracker', 'pokemon_price_tracker_sales']);
    expect(receipt.rightAnalysisSnapshot.evidence.sourceStatuses.map((source: any) => source.id))
      .toEqual(['pokemon_price_tracker', 'pokemon_price_tracker_sales']);
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
});

describe('actual summary prefix boundaries and retrieval controls', () => {
  it.each([
    ['prefix adds the 601st character', 'Boundary', 'Unresolved review or selection '.padEnd(601 - 'Boundary: '.length, 'x')],
    ['exactly 600 constructed characters', 'Boundary', 'Unresolved review or selection '.padEnd(600 - 'Boundary: '.length, 'x')],
    ['short diagnostic unchanged', 'Boundary', unresolvedPhrase],
    ['Unicode label at valid 120-character maximum', '龍é'.repeat(60), unresolvedPhrase + '診断'.repeat(300)],
    ['long ASCII label at valid 120-character maximum', 'L'.repeat(120), unresolvedPhrase + 'x'.repeat(600)],
  ])('%s retains coverage IDs/kinds and exact slice semantics', async (_name, label, message) => {
    const observations = freeze([{ id: 'boundary_reference', label, kind: 'reference' as const,
      role: 'reference_context' as const, status: 'not_found' as const, message: message.slice(0, 600) }]);
    const before = wire(observations), normalized = normalizeTestAiEvidence(target, observations);
    await renderObservations(observations, 'left');
    const current = summary(), flag = coverage(current)[0];
    if (_name === 'prefix adds the 601st character') expect(`${label}: ${observations[0].message}`).toHaveLength(601);
    if (_name === 'exactly 600 constructed characters') expect(`${label}: ${observations[0].message}`).toHaveLength(600);
    artifact(`boundary-${_name.replace(/[^a-z0-9]+/gi, '-')}`, { observations, summary: current });
    expect(flag).toEqual({ ...normalized.reviewFlags[0], message: `${label}: ${observations[0].message}`.slice(0, 600) });
    expect(flag.message.length).toBeLessThanOrEqual(600);
    expect(current.sources).toEqual(normalized.sources);
    expect(current.sourceDecisions).toEqual(normalized.sourceDecisions);
    expect(current.selectedSourceSummaries).toEqual([`${label}: ${observations[0].message}`]);
    expect(testAiEvidenceSummarySchema.safeParse(wire(current)).success).toBe(true);
    expect(observations).toEqual(before); noPromotion(current);
    await tick(); expect(offline.mutate).toHaveBeenCalledTimes(1);
    const input = wire(offline.mutate.mock.calls[0][0]);
    expect(input.evidenceSummary).toEqual(wire(current));
    const receipt = await caller().auditItemValuation(input);
    expect(receipt.snapshot.profile.primaryValue).toBeNull();
    expect(offline.model).not.toHaveBeenCalled();
  });

  it.each([
    ['failed', (): any => ({ ...packet(), status: 'error', error: diagnostic }), 'error'],
    ['partial', (): any => ({ ...packet(), status: 'partial', data: { retainedDiagnostic: diagnostic }, partial: true }), 'partial'],
    ['stale failed refresh', (): any => sourceRequestDisplayData({ ...packet(), status: 'success' }, true, new Error('Controlled failure')), 'error'],
    ['completed empty lookup', (): any => ({ ...packet(), status: 'not_found', messages: ['Complete successful lookup returned no exact record.'] }), 'not_found'],
    ['idle', (): any => undefined, 'idle'],
  ] as const)('%s is not promoted into completed retrieval or valuation', async (_name, build, expectedStatus) => {
    const data = freeze(build()), before = wire(data ?? null);
    await render(data); const current = summary();
    expect(current.sources.every(source => source.status === expectedStatus)).toBe(true);
    for (const flag of coverage(current)) expect(flag.message.length).toBeLessThanOrEqual(600);
    if (expectedStatus === 'error' || expectedStatus === 'partial') {
      expect(coverage(current)).toHaveLength(2);
      expect(coverage(current).every(flag => !flag.message.includes('returned no record for the selected lookup'))).toBe(true);
    }
    if (_name === 'completed empty lookup') expect(coverage(current).every(flag => flag.message.includes('returned no record for the selected lookup'))).toBe(true);
    noPromotion(current); expect(data ?? null).toEqual(before);
    await tick(); const input = wire(offline.mutate.mock.calls[0][0]);
    const receipt = await caller().auditItemValuation(input);
    expect(receipt.snapshot.profile.primaryValue).toBeNull(); expect(offline.model).not.toHaveBeenCalled();
  });

  it('pending stale data does not dispatch Item A and drops the pending guide', async () => {
    const data = freeze({ ...packet(), status: 'success' });
    await render(data, 'left', true); await tick();
    expect(offline.mutate).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Pokémon Price Tracker guide reference"]')).toBeNull();
    noPromotion(summary());
  });

  it('keeps server max600 and protected authorization restrictive', async () => {
    await render(); await tick(); const input = wire(offline.mutate.mock.calls[0][0]);
    input.evidenceSummary.reviewFlags = input.evidenceSummary.reviewFlags.map((flag: any) => ({ ...flag, message: flag.message.slice(0, 600) }));
    const overflow = wire(input); overflow.evidenceSummary.reviewFlags[0].message = 'x'.repeat(601);
    await expect(caller().auditItemValuation(overflow)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(caller('user').auditItemValuation(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(offline.model).not.toHaveBeenCalled();
  });
});
