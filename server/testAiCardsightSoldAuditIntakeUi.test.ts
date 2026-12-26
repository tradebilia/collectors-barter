// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedEvidenceSummary } from '../shared/testAiEvidenceNormalization';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), summary: vi.fn() }));
// Only RPC hook boundaries are mocked. DataColumn, TestAiItemAudit, evidence
// collection, normalization, final-use reconciliation and rendering remain real.
vi.mock('../client/src/lib/trpc', () => ({
  trpc: { testAI: new Proxy({}, { get: () => ({
    useQuery: () => ({ data: undefined, error: null, isFetching: false, isLoading: false }),
    useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
  }) }) },
}));
import { DataColumn } from '../client/src/pages/TestAI';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { evidenceReviewCandidates } from '../client/src/components/test-ai/TestAiEvidenceReview';

// Entirely synthetic catalog/listing facts and public example.test images. No
// captured member packet, photograph, certificate, token or private ID is used.
const item = {
  title: '2011 Pokemon Eevee Synthetic Grove #T17 BGS 7',
  category: 'pokemon', itemType: 'single_card', grade: '7',
  gradingCompany: 'BGS', certificationCompany: 'BGS',
  primaryPhotoUrl: 'https://example.test/synthetic-target.jpg',
  itemDetails: JSON.stringify({ cardName: 'Eevee', cardNumber: 'T17',
    setName: 'Synthetic Grove', cardType: 'Regular', year: '2011', isGraded: 'Yes' }),
};
function row(channel: 'sale' | 'context', index: number, rank = index + 2): any {
  const sold = channel === 'sale';
  return {
    sourceId: 'cardsight_ai', sourceAdapter: 'cardsight_ai', sourceEndpoint: 'pricing',
    id: `synthetic-${channel}-${index}`, providerRecordId: `synthetic-${channel}-${index}`,
    title: `Synthetic ${channel} record ${index}`, url: `https://example.test/${channel}/${index}`,
    price: sold ? 1360 + index : 100 + index, currency: 'USD',
    date: sold ? '2026-12-20' : null, completed: true, saleStatus: 'sold', listingType: 'auction',
    certificationCompany: 'BGS', grade: sold ? '7' : '8', recency: sold ? 'recent' : 'undated',
    metadataMatchRank: rank, metadataMatchScore: 85,
    metadataOriginOccurrenceKey: `cardsight_ai:synthetic-source-run:occ:${channel}-${index}`,
    evidenceDisposition: sold ? 'valuation_eligible' : 'context_only',
    sourceEconomics: { policy: 'stage6-named-source-mapping-v1' },
    visualExecution: { version: 1, state: 'completed', selectedForReview: true,
      identity: { origin: 'visual', result: sold ? 'match' : 'inconclusive',
        reviewVerdict: sold ? 'match' : 'inconclusive' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] },
    visualReviewStatus: sold ? 'match' : 'inconclusive',
  };
}
function packet(contextCount = 270, saleRanks = [1]): any {
  const card = { id: 'synthetic-catalog-card', name: 'Eevee', number: 'T17',
    releaseYear: 2011, releaseName: 'Synthetic Grove', setName: 'Synthetic Grove' };
  return {
    status: 'success', selected: { exactIdentity: true, card }, detail: { ...card },
    parallel: { status: 'base', name: null },
    sales: saleRanks.map((rank, index) => row('sale', index, rank)),
    context: Array.from({ length: contextCount }, (_, index) => row('context', index)),
    activeListings: [], diagnostics: { pricingStatus: 200, marketplaceStatus: 200 },
  };
}
function source(data: any) {
  return { id: 'cardsight_ai', label: 'Cardsight.ai Market Data', kind: 'market_completed',
    status: 'success', packet: data };
}
const ids = (rows: any[]) => rows.map(candidate => candidate.id);
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}

let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-26T12:00:00.000Z'));
  mocks.mutate.mockClear(); mocks.summary.mockClear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => {
  await act(async () => root.unmount()); client.clear(); container.remove(); vi.useRealTimers();
});
type Side = 'left' | 'right';
async function render(data = packet(), target = item, side: Side = 'left') {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DataColumn, {
    item: target, searchItem: target, side, visualProvider: 'openai', enabledSources: new Set(['cardsight_ai']),
    cardsightAiData: data, cardsightAiLoading: false, onEvidenceSummary: mocks.summary,
  } as any))));
}
async function tick() { await act(async () => { vi.advanceTimersByTime(350); }); }
const summary = (): NormalizedEvidenceSummary => mocks.summary.mock.calls.at(-1)![0];
const materialVariantFlags = () => summary().reviewFlags.filter(flag =>
  flag.sourceId === 'cardsight_ai' && flag.kind === 'material' && flag.field === 'Variant');
function mainCard(title: string): Element | undefined {
  return [...container.querySelectorAll('[aria-label="Evidence review candidate results"] [data-candidate-card="true"]')]
    .find(card => card.querySelector('h4')?.textContent === title);
}
function technicalCard(title: string): Element | null {
  // The real specialist packet is rendered by CardsightAiSection's visual cards,
  // not a second list supplied with pre-reconciled or capped transport rows.
  const heading = [...container.querySelectorAll('[aria-label="Source and technical audit"] p')]
    .find(node => node.textContent === title);
  return heading?.parentElement?.parentElement ?? null;
}
function respond(call = 0) {
  const [input, callbacks] = mocks.mutate.mock.calls[call];
  const selected = input.sales.find((candidate: any) => candidate.id === 'synthetic-sale-0');
  const analysisRunId = `synthetic-ui-final-${call}`;
  // A synthetic UI response echoes ONLY actual submitted IDs and ordinals. It
  // tests receipt binding/display, NOT signed admission or server authority.
  callbacks.onSuccess({ side: 'item_a', analysisRunId, snapshot: { profile: {
    primaryValue: selected?.price ?? null,
    valuationBasis: selected ? 'current_sales_primary' : 'unavailable',
    valuationBasisReason: 'Synthetic final audit display receipt.',
    comparables: input.sales.map((candidate: any, intakeOrdinal: number) => ({ ...candidate,
      valuationUse: { auditRef: { side: 'item_a', analysisRunId, intakeOrdinal,
        displayCorrelation: candidate.displayCorrelation,
        sourceCorrelation: { metadataOriginOccurrenceKey: candidate.metadataOriginOccurrenceKey } },
      use: { code: candidate.id === selected?.id ? 'CURRENT_SALES_PRIMARY' : 'CONTEXT_ONLY', reasonCodes: [] } },
    })),
  } } });
}

describe('Cardsight mapped sold intake keeps the existing audit budget', () => {
  it('places one mapped sale before 270 distinct context rows without dropping the retained population', () => {
    const data = freeze(packet()); const before = structuredClone(data);
    const candidates = evidenceReviewCandidates(source(data));
    expect(ids(candidates)).toEqual(ids([...data.sales, ...data.context]));
    const intake = buildItemAuditSubmission([source(data)], 'synthetic-270-run');
    expect(intake.submitted).toHaveLength(120);
    expect(ids(intake.submitted)).toEqual(ids([...data.sales, ...data.context.slice(0, 119)]));
    expect(intake.sources[0].rows).toHaveLength(271); expect(intake.omitted).toBe(151);
    expect(intake.submitted[0].displayCorrelation.requestOccurrenceRef).toBe('synthetic-270-run:item_a:intake:0');
    expect(data).toEqual(before);
  });

  it('preserves producer order within sales/context and round-robin balancing instead of rank sorting', () => {
    const data = packet(270, [31, 1]);
    const other = Array.from({ length: 100 }, (_, index) => ({ id: `other-${index}`, title: `Other source ${index}`, sourceId: 'sold_comps' }));
    const intake = buildItemAuditSubmission([source(data), { id: 'sold_comps', label: 'eBay Sold-Comps',
      kind: 'market_completed', packet: { listings: other } }], 'synthetic-balanced-run');
    expect(intake.submitted).toHaveLength(120);
    expect(ids(intake.submitted.filter(candidate => candidate.sourceId === 'cardsight_ai')))
      .toEqual(ids([...data.sales, ...data.context.slice(0, 58)]));
    expect(ids(intake.submitted.filter(candidate => candidate.sourceId === 'sold_comps'))).toEqual(ids(other.slice(0, 60)));
    expect(intake.submitted.slice(0, 4).map(candidate => candidate.id))
      .toEqual([data.sales[0].id, other[0].id, data.sales[1].id, other[1].id]);
    expect(intake.omitted).toBe(252);
  });

  it.each([119, 120])('keeps the mixed sold/context boundary with %i context rows and a 120-row ceiling', contextCount => {
    const data = packet(contextCount);
    const intake = buildItemAuditSubmission([source(data)], `synthetic-boundary-${contextCount}`);
    expect(ids(intake.submitted)).toEqual(ids([...data.sales, ...data.context].slice(0, 120)));
    expect(intake.submitted).toHaveLength(120); expect(intake.omitted).toBe(contextCount - 119);
    expect(ids(intake.sources[0].rows.filter((candidate: any) => candidate.auditOmittedByCap)))
      .toEqual(contextCount === 120 ? [data.context[119].id] : []);
  });

  it('keeps context-only producer order and the unchanged cap even when display ranks run backwards', () => {
    const data = packet(121, []);
    data.context.forEach((candidate: any, index: number) => { candidate.metadataMatchRank = 121 - index; });
    const intake = buildItemAuditSubmission([source(data)], 'synthetic-context-only');
    expect(ids(evidenceReviewCandidates(source(data)))).toEqual(ids(data.context));
    expect(ids(intake.submitted)).toEqual(ids(data.context.slice(0, 120)));
    expect(intake.omitted).toBe(1); expect(intake.sources[0].rows).toHaveLength(121);
    expect(intake.sources[0].rows[120]).toMatchObject({ id: data.context[120].id, auditOmittedByCap: true });
    expect(intake.submitted.every((candidate: any) => candidate.evidenceDisposition === 'context_only')).toBe(true);
  });
});

describe('Cardsight original specialist packets across real DataColumn audit rendering', () => {
  it('renders submitted rank-one sold use and explicit omitted-context AUDIT CAP in main and technical cards', async () => {
    const data = freeze(packet()); const before = structuredClone(data);
    await render(data); await tick(); expect(mocks.mutate).toHaveBeenCalledTimes(1);
    const input = mocks.mutate.mock.calls[0][0];
    expect(input.sales).toHaveLength(120);
    expect.soft(input.sales[0]).toMatchObject({ id: data.sales[0].id, metadataMatchRank: 1 });
    await act(async () => respond());
    expect(container.textContent).toContain('Final Item A audit completed');
    expect(container.querySelectorAll('[aria-label="Evidence review candidate results"] [data-candidate-card="true"]')).toHaveLength(271);
    expect.soft(mainCard(data.sales[0].title)?.querySelector('[data-final-decision-code]')?.getAttribute('data-final-decision-code'))
      .toBe('CURRENT_SALES_PRIMARY');
    expect.soft(mainCard(data.sales[0].title)?.textContent).toContain('USED IN VALUATION');
    expect.soft(technicalCard(data.sales[0].title)?.querySelector('[data-status-code="CURRENT_SALES_PRIMARY"]')?.textContent)
      .toContain('Used to support primary sales valuation');
    const omitted = data.context[269];
    const mainDecision = mainCard(omitted.title)?.querySelector('[data-final-decision-code]');
    expect.soft(mainDecision?.getAttribute('data-final-decision-code')).toBe('AUDIT_TRANSPORT_CAP');
    expect.soft(mainDecision?.textContent).toContain('AUDIT CAP');
    expect.soft(mainDecision?.textContent).toContain('120');
    expect.soft(mainDecision?.textContent).not.toContain('NOT ASSESSED');
    const technicalDecision = technicalCard(omitted.title)?.querySelector('[data-status-code="AUDIT_TRANSPORT_CAP"]');
    expect.soft(technicalDecision).not.toBeNull();
    expect.soft(technicalDecision?.textContent ?? '').toMatch(/audit cap/i);
    expect.soft(technicalDecision?.textContent ?? '').toContain('120');
    expect.soft(technicalCard(omitted.title)?.querySelector('[data-status-code="NOT_SUBMITTED_NOT_ASSESSED"]')).toBeNull();
    expect(container.querySelector('[aria-label="Prices from items used in valuation"]')?.textContent).toContain('1 candidate');
    expect(data).toEqual(before);
  });

  it('does not retain final use or cap markers after a target/image change or a repeated stale callback', async () => {
    const data = freeze(packet(120));
    await render(data); await tick(); await act(async () => respond());
    expect(container.textContent).toContain('Final Item A audit completed');
    const changed = { ...item, title: 'Different synthetic target', primaryPhotoUrl: 'https://example.test/different-target.jpg' };
    await render(data, changed); await act(async () => respond(0));
    expect(container.textContent).not.toContain('Final Item A audit completed');
    expect(container.querySelector('[data-final-decision-code="CURRENT_SALES_PRIMARY"], [data-final-decision-code="AUDIT_TRANSPORT_CAP"], [data-status-code="CURRENT_SALES_PRIMARY"], [data-status-code="AUDIT_TRANSPORT_CAP"]')).toBeNull();
    expect(container.textContent).not.toContain('USED IN VALUATION');
    await tick(); expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(mocks.mutate.mock.calls[1][0].item.title).toBe(changed.title);
    await act(async () => respond(0));
    expect(container.textContent).not.toContain('Final Item A audit completed');
    expect(container.querySelector('[data-final-decision-code="CURRENT_SALES_PRIMARY"], [data-final-decision-code="AUDIT_TRANSPORT_CAP"], [data-status-code="CURRENT_SALES_PRIMARY"], [data-status-code="AUDIT_TRANSPORT_CAP"]')).toBeNull();
  });
});

describe.each(['left', 'right'] as const)('Cardsight Pokemon source summary on Item %s', side => {
  it.each(['base/null', 'absent'] as const)('does not invent a Base-versus-Regular material conflict for the %s partition', async partition => {
    const data = packet(0, []);
    if (partition === 'absent') data.parallel = null;
    freeze(data); const before = structuredClone(data);
    await render(data, item, side);
    expect(summary().identity).toContainEqual(expect.objectContaining({ key: 'cardType', value: 'Regular' }));
    expect(materialVariantFlags()).toEqual([]);
    expect(summary().reviewFlags.filter(flag => flag.sourceId === 'cardsight_ai' && flag.kind === 'material')).toEqual([]);
    expect(container.querySelector(`[aria-label="Item ${side === 'left' ? 'A' : 'B'} evidence review"]`)).not.toBeNull();
    expect(data).toEqual(before);
  });

  it('retains a genuinely named provider parallel and its restrictive material conflict', async () => {
    const data = packet(0, []); data.parallel = { status: 'selected', name: 'Reverse Holo' };
    freeze(data); const before = structuredClone(data);
    await render(data, item, side);
    expect(materialVariantFlags()).toContainEqual(expect.objectContaining({ field: 'Variant',
      message: expect.stringContaining('Reverse Holo') }));
    expect(materialVariantFlags()[0].message).toContain('Regular');
    expect(container.querySelector('[aria-label="Source and technical audit"]')?.textContent).toContain('Reverse Holo');
    expect(data).toEqual(before);
  });
});

describe('Cardsight Sports Cards source summary remains unchanged', () => {
  it('retains Base/named partition display and native Sports identity restrictions without Pokemon variant flags', async () => {
    const sports = { ...item, category: 'sports_cards', title: '2011 Synthetic Athlete #T17 BGS 7',
      itemDetails: JSON.stringify({ player: 'Synthetic Athlete', cardNumber: 'T17', variant: 'Refractor' }) };
    const data = packet(0, []);
    data.detail.number = 'T18';
    await render(data, sports, 'right');
    // Sports' existing material field owner does not assess Variant; do not
    // invent a new Sports rule just to test the Pokemon-only correction.
    expect(materialVariantFlags()).toEqual([]);
    const originalFlags = structuredClone(summary().reviewFlags);
    expect(originalFlags).toContainEqual(expect.objectContaining({ sourceId: 'cardsight_ai', kind: 'material',
      field: 'Card #', message: expect.stringContaining('T18') }));
    expect(container.querySelector('[aria-label="Source and technical audit"]')?.textContent).toContain('Base card only');
    const named = { ...data, parallel: { status: 'selected', name: 'Gold Refractor' } };
    await render(named, sports, 'right');
    expect(summary().reviewFlags).toEqual(originalFlags);
    expect(container.querySelector('[aria-label="Source and technical audit"]')?.textContent).toContain('Gold Refractor');
  });
});
