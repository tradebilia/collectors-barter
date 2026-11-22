// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Offline only. No project setupFiles, real secrets, DB, provider/model, or image fetches.
const offline = vi.hoisted(() => {
  vi.stubEnv('TRADEBILIA_HIPSTAMP_QUERY_LEARNING_PATH', '/proc/hipstamp-retirement-offline-learning.json');
  return {
    db: vi.fn(() => { throw new Error('Unexpected database call in retirement suite'); }),
    model: vi.fn(() => { throw new Error('Unexpected model call in retirement suite'); }),
    network: vi.fn(() => { throw new Error('Unexpected network/image call in retirement suite'); }),
    mutate: vi.fn(),
  };
});
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'hipstamp-retirement-synthetic-key', appId: 'offline' } }));
vi.mock('./db', () => ({ requireDb: offline.db, getDb: offline.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: {
  auditItemValuation: { useMutation: () => ({ mutate: offline.mutate, isPending: false }) },
} } }));

import * as hipstampAdapter from './hipstampMarketData';
import { testAIRouter, testAiEvidenceSummarySchema, sealSoldCompsFinalVisualListings } from './testAIRouter';
import { CANONICAL_ADAPTER_REGISTRY, sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { COMPLETED_SALE_SOURCE_DEFAULTS, normalizeAnalysisMarketSale, normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { auditItemValuation as serverAuditItemValuation } from './testAiItemAudit';
import { buildMarketProfile, type MarketSale } from './testAiComparableEngine';
import { buildVisualTargetMetadata, annotatePreVisualComparableScores, buildMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { TEST_AI_SOURCE_APPLICABILITY, getEligibleTestAiSources } from '../shared/testAiSourceApplicability';
import { SANDBOX_SPECIALIST_SOURCES } from '../shared/sandboxSpecialistSources';
import { PERMISSION_PENDING_MARKET_SOURCES } from '../shared/permissionPendingMarketSources';
import { isRetiredTestAiSource, isRetiredTestAiObservation, excludeRetiredTestAiIdentityGate } from '../shared/testAiRetiredSources';
import { isCurrentMarketContextSource } from '../shared/testAiMarketContext';
import { normalizeTestAiEvidence, excludeRetiredTestAiEvidence, formatTestAiEvidenceForAnalysis, type NormalizedEvidenceSummary, type EvidenceSourceObservation } from '../shared/testAiEvidenceNormalization';
import { TestAiItemAudit, buildItemAuditSubmission, isItemAuditSourcePending } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiEvidenceReview, evidenceReviewCandidates, summarizeUsedValuationPrices, summarizeCurrentMarketPrices, summarizeHistoricMarketContext } from '../client/src/components/test-ai/TestAiEvidenceReview';

const signingKey = 'hipstamp-retirement-synthetic-key';
const now = new Date();
const title = 'US Scott#392 1910 1c Franklin Coil Pair - VF/XF - Used - Nice Stamp!!';
const details = { country: 'United States', scottNumber: '392', year: '1910', denomination: '1c',
  format: 'single_stamp', quantity: 2, stampsAttached: 'yes', mintOrUsed: 'Used', isGraded: 'No' };
const target = { title: 'US Scott #392 1910 1c Franklin Coil Used', category: 'stamps', itemType: 'single_stamp',
  itemDetails: JSON.stringify(details), approvalTargetImageReference: 'https://example.test/retirement-target.jpg' };
const emptyPrices = { count: 0, low: null, high: null, average: null };
const pairPrices = { count: 1, low: 19.99, high: 19.99, average: 19.99 };
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const channels = ['sourceId', 'sourceAdapter', 'marketplace', 'sourceLabel'] as const;
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });

function sale(overrides: Record<string, unknown> = {}): MarketSale {
  return { title, price: 19.99, currency: 'USD', date: now.toISOString(), saleId: '176392000001',
    url: 'https://www.ebay.com/itm/176392000001', sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
    sourceLabel: 'eBay Sold-Comps', originMarketplace: 'ebay', saleStatus: 'completed', priceBasis: 'sold',
    completedStatusBasis: 'Sold-Comps completed-sale endpoint', ...overrides } as MarketSale;
}
function active(overrides: Record<string, unknown> = {}) {
  return sale({ sourceId: 'hipstamp', sourceAdapter: 'hipstamp', sourceLabel: 'HIPStamp Active Listings',
    originMarketplace: 'hipstamp', saleStatus: 'active', priceBasis: 'asking', sourceRole: 'asking_price_context', ...overrides });
}
function retired(overrides: Record<string, unknown> = {}) {
  return sale({ sourceId: 'hipstamp_sold', sourceAdapter: 'hipstamp_sold', marketplace: 'HIPStamp Sold / Closed',
    sourceLabel: 'HIPStamp Sold / Closed', price: 999999, title: 'Retired-only candidate must not appear', ...overrides });
}
function genericSigned(overrides: Record<string, unknown> = {}) {
  const row = sale({ sourceId: '130point', sourceAdapter: '130point', sourceLabel: '130point', ...overrides });
  const sealed = sealCanonicalObservation('130point', row, { acquiredAt: now, signingKey });
  expect(sealed.provenanceToken).toEqual(expect.any(String));
  const wire = { ...row, provenanceToken: sealed.provenanceToken };
  expect(verifyCanonicalObservation(wire, { now, signingKey }).verified).toBe(true);
  return wire;
}
// Build an actual final sealer receipt, as in the existing stamp-pair and approval
// diagnostics fixtures. The visual facts are synthetic, not a dispatched model call.
function approvedPair(overrides: Record<string, unknown> = {}) {
  const evidence = { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false };
  const rationale = 'Synthetic recorded review confirms the same Scott 392 attached used coil pair.';
  const row = sale({ visualRequirement: 'required', visualReviewStatus: 'match', visualReviewRationale: rationale,
    evidenceDisposition: 'valuation_eligible', evidenceReasons: [], visualEvidence: evidence,
    visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialRationale: rationale,
      initialEvidence: evidence, finalEvidence: evidence, retryStatus: 'not_needed', finalPass: 'initial' },
    visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
      hardExclusion: false, identity: { result: 'match', origin: 'visual', reviewVerdict: 'match' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] }, ...overrides });
  const [sealed] = sealSoldCompsFinalVisualListings([row], { target, reviewedTarget: target,
    targetMetadata: buildVisualTargetMetadata(target), targetImageReference: target.approvalTargetImageReference,
    expectedImageReference: target.approvalTargetImageReference, query: target.title, acquiredAt: now, signingKey });
  return sealed;
}
function supportedObservations(): EvidenceSourceObservation[] {
  return [{ id: 'hipstamp', label: 'HIPStamp Active Listings', kind: 'market_current', status: 'success',
    fields: { country: 'United States', scottNumber: '392' }, market: { currentListingCount: 1 } },
  { id: '130point', label: '130point', kind: 'market_completed', status: 'success',
    market: { completedSaleCount: 3, analyzerSubmittedSaleCount: 3, recentSaleCount: 3,
      analyzerSubmittedPrices: [19.99, 20, 21] } }];
}
function freshSummary() { return normalizeTestAiEvidence(target, supportedObservations()); }
function staleSummary(): NormalizedEvidenceSummary {
  const healthy = freshSummary();
  const retiredSource = { id: 'hipstamp_sold', label: 'HIPStamp Sold / Closed', kind: 'market_historical' as const,
    role: 'historical_context' as const, status: 'success' as const };
  const supportedFlag = { kind: 'context' as const, sourceId: 'hipstamp', sourceLabel: 'HIPStamp Active Listings',
    message: 'Supported active asking context remains available.' };
  return { ...healthy,
    evidenceSufficiency: { status: 'sufficient', completedSaleCount: 99, askingListingCount: 88,
      historicalRecordCount: 77, unavailableSourceCount: 66, message: 'HIPStamp Sold / Closed establishes sufficient legacy value.' },
    sources: [...healthy.sources, retiredSource],
    alignedSources: [...healthy.alignedSources, { id: retiredSource.id, label: retiredSource.label, fields: ['Catalog #'] }],
    reviewFlags: [supportedFlag, { kind: 'material', sourceId: retiredSource.id, sourceLabel: retiredSource.label,
      message: 'Retired-only material conflict must not gate the current item.' }],
    marketEvidence: [...healthy.marketEvidence, 'HIPStamp Sold / Closed: 99 completed sales at USD 999999.'],
    marketEvidencePriceSummaries: [...healthy.marketEvidencePriceSummaries!, 'HIPStamp Closed: legacy price USD 999999.'],
    selectedSourceSummaries: [...healthy.selectedSourceSummaries!, 'HIPStamp Sold: 99 historical records.'],
    guideAnchors: [{ sourceId: 'hipstamp_closed', sourceLabel: retiredSource.label, value: 999999, grade: '90',
      recordedSales: 99, lastSaleDate: now.toISOString(), totalRecordedSales: 99, currency: 'USD' }],
    sourceDecisions: [...healthy.sourceDecisions!, { ...healthy.sourceDecisions![1], id: retiredSource.id,
      label: retiredSource.label, acceptedPrices: [999999], completed: 99, accepted: 99 }],
  };
}
function expectUnavailableCoverage(summary: NormalizedEvidenceSummary) {
  expect(summary.evidenceSufficiency).toMatchObject({ status: 'unavailable', completedSaleCount: 0,
    askingListingCount: 0, historicalRecordCount: 0, unavailableSourceCount: 0 });
  expect(summary.evidenceSufficiency.message).not.toMatch(/HIPStamp[ _/-]+(?:Sold|Closed)|999999/i);
}
function expectNoRetiredSummaryFacts(summary: NormalizedEvidenceSummary) {
  expect(JSON.stringify({ sources: summary.sources, alignedSources: summary.alignedSources,
    reviewFlags: summary.reviewFlags, marketEvidence: summary.marketEvidence,
    marketEvidencePriceSummaries: summary.marketEvidencePriceSummaries,
    selectedSourceSummaries: summary.selectedSourceSummaries, guideAnchors: summary.guideAnchors,
    sourceDecisions: summary.sourceDecisions })).not.toMatch(/hipstamp[ _/-]+(?:sold|closed)|999999|Retired-only/i);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', offline.network);
});
afterEach(() => {
  expect(offline.db).not.toHaveBeenCalled();
  expect(offline.model).not.toHaveBeenCalled();
  expect(offline.network).not.toHaveBeenCalled();
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers();
});

describe('HIPStamp Sold/Closed retirement tombstones, not a source implementation', () => {
  it.each(['hipstamp_sold', 'hipstamp_closed', 'HIPStamp Sold / Closed', ' HIPStamp-Sold-Comps ',
    'hipstamp_closed_results', 'HIPSTAMP SOLD LISTINGS'])('recognizes retired source alias %s', value => {
    expect(isRetiredTestAiSource(value)).toBe(true);
  });
  it.each([undefined, null, 1, {}, [], 'hipstamp', 'HIPStamp Active Listings', 'mercari_sold_comps',
    'eBay Sold-Comps', 'rumsey', '130point', 'HIPStamp seller', 'closed', 'sold'])('does not retire unrelated source %j', value => {
    expect(isRetiredTestAiSource(value)).toBe(false);
  });
  it.each(channels)('checks the actual reported %s channel independently', channel => {
    expect(isRetiredTestAiObservation({ [channel]: 'HIPStamp Sold / Closed' })).toBe(true);
    expect(isRetiredTestAiObservation({ [channel]: 'HIPStamp Active Listings' })).toBe(false);
  });
  it('never interprets arbitrary listing ID, title, or nested diagnostics as a source', () => {
    expect(isRetiredTestAiObservation({ id: 'hipstamp_sold', saleId: 'hipstamp_closed', title: 'HIPStamp Sold / Closed',
      sourceId: 'hipstamp', sourceLabel: 'HIPStamp Active Listings', debug: { sourceId: 'hipstamp_sold' } })).toBe(false);
    expect(isRetiredTestAiObservation(null)).toBe(false);
    expect(isRetiredTestAiObservation([{ sourceId: 'hipstamp_sold' }])).toBe(false);
  });
  it.each(['hipstamp_sold', 'hipstamp_closed', 'HIPStamp Sold / Closed'])
  ('does not reclassify retired %s as Active through role, status, kind, or asking-price fallback', sourceId => {
    expect(isCurrentMarketContextSource({ sourceId, role: 'asking_price_context', kind: 'market_current',
      saleStatus: 'active', priceBasis: 'asking' })).toBe(false);
    expect(isCurrentMarketContextSource({ sourceId: 'hipstamp', role: 'asking_price_context',
      saleStatus: 'active', priceBasis: 'asking' })).toBe(true);
  });
  it('has no retired applicability/catalog/registry entry but keeps Active and other sold sources', () => {
    const entries = [...TEST_AI_SOURCE_APPLICABILITY.map(row => ({ id: row.sourceId, label: row.purpose })),
      ...SANDBOX_SPECIALIST_SOURCES, ...PERMISSION_PENDING_MARKET_SOURCES];
    expect(entries.filter(row => isRetiredTestAiSource(row.id) || isRetiredTestAiSource(row.label))).toEqual([]);
    expect(TEST_AI_SOURCE_APPLICABILITY.find(row => row.sourceId === 'hipstamp')).toBeDefined();
    expect(getEligibleTestAiSources({ category: 'stamps', itemType: 'single_stamp', hasTitle: true }).map(row => row.sourceId)).toContain('hipstamp');
    expect(Object.keys(CANONICAL_ADAPTER_REGISTRY).filter(isRetiredTestAiSource)).toEqual([]);
    expect(Object.keys(COMPLETED_SALE_SOURCE_DEFAULTS).filter(isRetiredTestAiSource)).toEqual([]);
    expect(CANONICAL_ADAPTER_REGISTRY.sold_comps).toBeDefined();
    expect(CANONICAL_ADAPTER_REGISTRY.mercari_sold_comps).toBeDefined();
    expect(COMPLETED_SALE_SOURCE_DEFAULTS['130point']).toBeDefined();
  });
  it('removes actual TestAI UI/hooks/props, server RPC, and closed adapter endpoint symbols', () => {
    const page = readFileSync(resolve(process.cwd(), 'client/src/pages/TestAI.tsx'), 'utf8');
    const router = readFileSync(resolve(process.cwd(), 'server/testAIRouter.ts'), 'utf8');
    const adapter = readFileSync(resolve(process.cwd(), 'server/hipstampMarketData.ts'), 'utf8');
    expect(page).not.toMatch(/hipstamp_sold|hipstamp_closed|HipstampSold|HipstampClosed|HIPStamp Sold\s*\/\s*Closed/i);
    expect(router).not.toMatch(/getHipstamp(?:Sold|Closed)Data|lookupHipstamp(?:Sold|Closed)|hipstamp_sold|hipstamp_closed/);
    expect(adapter).not.toMatch(/lookupHipstamp(?:Sold|Closed)|normalizeHipstamp(?:Sold|Closed)|\/api\/listings\/closed|\/api\/closed/);
    expect(Object.keys(hipstampAdapter).filter(key => /Hipstamp(?:Sold|Closed)/i.test(key))).toEqual([]);
    const procedures = Object.keys(testAIRouter._def.procedures);
    expect(procedures).toContain('getHipstampData');
    expect(procedures.filter(key => /hipstamp.*(?:sold|closed)/i.test(key))).toEqual([]);
    expect(page).toContain('trpc.testAI.getHipstampData.useQuery');
  });
  it('the admin API Health catalog advertises HIPStamp Active context only', () => {
    const source = readFileSync(resolve(process.cwd(), 'server/apiProviderHealth.ts'), 'utf8');
    const row = source.split('\n').find(line => line.includes('id: "hipstamp"'));
    expect(row).toContain('current asking-price and supply context only');
    expect(row).not.toMatch(/sold|closed/i);
  });
});

describe('Active actual adapter still executes exactly three bounded query tiers', () => {
  it.each(['adapter', 'RPC'] as const)('preserves three queries, first observation, pair tags and safeguards via %s', async mode => {
    vi.stubEnv('HIPSTAMP_API_KEY', 'synthetic-retirement-active-key');
    const row = (id: string, price: number, extras = {}) => ({ id, name: title, current_price: String(price), currency: 'USD',
      item_specifics_01_country: 'United States', item_specifics_02_catalog_number: '392', ...extras });
    const batches = [[row('first', 19.99)], [row('first', 999999), row('second', 20)],
      [row('third', 21), row('wrong-country', 99, { item_specifics_01_country: 'Canada' }),
        row('wrong-catalog', 99, { item_specifics_02_catalog_number: '393' }), row('cad', 25, { currency: 'CAD' })]];
    const seen: string[] = [];
    const mockedFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const parsed = new URL(String(url));
      expect(parsed.origin).toBe('https://www.hipstamp.com');
      expect(parsed.pathname).toBe('/api/listings');
      expect(Object.fromEntries(parsed.searchParams)).toMatchObject({ limit: '50', page: '1', sort: 'default' });
      expect(init?.headers).toEqual({ Accept: 'application/json', 'X-ApiKey': 'synthetic-retirement-active-key' });
      seen.push(parsed.searchParams.get('keywords')!);
      return new Response(JSON.stringify({ results: batches[seen.length - 1] }), { status: 200 });
    });
    vi.stubGlobal('fetch', mockedFetch);
    const result = mode === 'adapter' ? await hipstampAdapter.lookupHipstampListings(target) : await caller().getHipstampData(target);
    const queries = [hipstampAdapter.buildHipstampQuery(target), '1910 United States', '392'];
    expect(seen).toEqual(queries); expect(mockedFetch).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ error: null, query: queries[0], executedQueries: queries, plannedFallbackQueries: queries.slice(1) });
    const rows = mode === 'adapter' ? result.listings : (result as any).visualFilter.contextListings;
    expect(rows.map((value: any) => value.id).sort()).toEqual(['cad', 'first', 'second', 'third']);
    expect(rows.find((value: any) => value.id === 'first')).toMatchObject({ title, price: 19.99,
      sourceId: 'hipstamp', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking' });
    expect(rows.every((value: any) => !isRetiredTestAiObservation(value))).toBe(true);
    expect(buildItemAuditSubmission([{ id: 'hipstamp', label: 'HIPStamp Active Listings', kind: 'market_current', rows }]).submitted).toEqual([]);
    if (mode === 'adapter') expect(result.metrics).toMatchObject({ count: 3, min: 19.99, max: 21 });
    else expect((result as any).visualFilter.status).toBe('skipped_no_target_image');
  });
  it('preserves quantity/attachment/Format pair metadata and the unchanged 100-point model', () => {
    const metadata = buildVisualTargetMetadata(target);
    const scored = annotatePreVisualComparableScores([active()], metadata)[0];
    const comparisons = buildMetadataFieldComparisons(metadata, scored);
    for (const [key, points] of [['quantity', 0], ['stampsAttached', 0], ['format', 5]] as const) {
      expect(comparisons.find(row => row.fieldKey === key)).toMatchObject({ status: 'match',
        titleDerivedStatus: 'match', rankingContribution: { awardedPoints: points, potentialPoints: points } });
    }
    expect(comparisons.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(summarizeCurrentMarketPrices([active()])).toEqual(pairPrices);
    expect(summarizeUsedValuationPrices([active()])).toEqual(emptyPrices);
  });
});

const projectionPaths = ['audit.ledger', 'listings', 'retainedListings', 'preVisionExcludedListings',
  'visualFilter.contextListings', 'context', 'visualReviewListings', 'sales', 'data.items',
  'preVisionFilter.excludedListings', 'activeListings', 'data.auctions', 'records', 'data.records', 'data.sales'] as const;
function packetAt(path: string, rows: unknown[]) {
  const packet: any = {}; let part = packet;
  const keys = path.split('.');
  keys.slice(0, -1).forEach(key => { part[key] = {}; part = part[key]; });
  part[keys.at(-1)!] = rows; return packet;
}
describe('stale client projections and Item A pending/submission retirement boundary', () => {
  it.each(projectionPaths)('filters %s before merge so stale retired duplicates cannot contaminate Active', path => {
    const valid = active({ saleId: 'same-provider-id', id: 'same-provider-id' });
    const stale = retired({ saleId: 'same-provider-id', id: 'same-provider-id' });
    const source = { id: 'hipstamp', label: 'HIPStamp Active Listings', packet: packetAt(path, [stale]), rows: [valid] };
    const before = clone(source);
    const rows = evidenceReviewCandidates(source);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sourceId: 'hipstamp', title, price: 19.99, priceBasis: 'asking' });
    expect(summarizeCurrentMarketPrices(rows)).toEqual(pairPrices);
    expect(source).toEqual(before);
  });
  it.each(channels)('filters retired %s rows in source.rows and audit intake without retiring arbitrary listing IDs', channel => {
    const valid = sale({ saleId: 'hipstamp_sold', title: 'HIPStamp Sold / Closed is a provider listing title, not its source' });
    const source = { id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed',
      rows: [sale({ [channel]: 'hipstamp_closed', saleId: 'retired-row' }), valid] };
    const intake = buildItemAuditSubmission([source], 'retirement-run');
    expect(intake.submitted).toHaveLength(1);
    expect(intake.submitted[0]).toMatchObject({ saleId: 'hipstamp_sold', sourceId: 'sold_comps' });
    expect(intake.omitted).toBe(0);
  });
  it.each(['id', 'label'] as const)('removes a stale group by %s even if its rows claim eBay', channel => {
    const source = { id: 'sold_comps', label: 'eBay Sold-Comps', [channel]: 'HIPStamp Sold / Closed',
      kind: 'market_completed', status: 'loading', packet: { listings: [sale()] } };
    expect(evidenceReviewCandidates(source)).toEqual([]);
    expect(buildItemAuditSubmission([source])).toEqual({ sources: [], submitted: [], omitted: 0 });
    expect(isItemAuditSourcePending([source])).toBe(false);
  });
  const legacyOrigin = `${encodeURIComponent('HIPStamp sold / closed listings')}:legacy:id:occ:0`;
  const legacyBindings = [
    ['origin marketplace', { originMarketplace: 'hipstamp_sold' }],
    ['ranking source', { metadataRanking: { sourceId: 'HIPStamp sold / closed listings' } }],
    ['display source', { displayCorrelation: { sourceId: 'hipstamp_closed' } }],
    ['metadata origin namespace', { metadataOriginOccurrenceKey: legacyOrigin }],
    ['ranking occurrence namespace', { metadataRanking: { occurrenceKey: legacyOrigin } }],
    ['ranking origin occurrence namespace', { metadataRanking: { originOccurrenceKey: legacyOrigin } }],
    ['display occurrence namespace', { displayCorrelation: { occurrenceKey: legacyOrigin } }],
    ['retained occurrence namespace', { candidateDisplayOccurrenceKey: legacyOrigin }],
  ] as const;
  for (const sourceId of ['hipstamp', 'sold_comps', 'mercari_sold_comps']) {
    it.each(legacyBindings)(`drops legacy %s before merging into ${sourceId} even after top-level source loss`, (_label, binding) => {
      const legacy: any = { title: 'Retired projection', price: 999999, currency: 'USD', saleStatus: 'sold', ...binding };
      const valid = sourceId === 'hipstamp' ? active() : sale({ sourceId, sourceAdapter: sourceId, sourceLabel: sourceId });
      const source = { id: sourceId, label: sourceId, kind: 'market_completed',
        rows: [valid], packet: sourceId === 'mercari_sold_comps'
          ? { audit: { ledger: [legacy, valid] }, listings: [legacy] } : { listings: [legacy] } };
      expect(isRetiredTestAiObservation(legacy)).toBe(true);
      expect(evidenceReviewCandidates(source)).toEqual([expect.objectContaining({ title, price: 19.99, sourceId })]);
      const intake = buildItemAuditSubmission([source]);
      expect(intake.submitted).toHaveLength(sourceId === 'hipstamp' ? 0 : 1);
      expect(JSON.stringify(intake)).not.toContain('999999');
      expect(summarizeCurrentMarketPrices([legacy])).toEqual(emptyPrices);
      expect(normalizeAnalysisMarketSales([legacy], now, { signingKey, category: 'stamps', target })).toEqual([]);
      expect(legacy).not.toHaveProperty('sourceId');
    });
  }
  it('only reads an occurrence source namespace, never a provider ID or arbitrary debug namespace', () => {
    const supportedOrigin = 'hipstamp:legacy:hipstamp_sold:occ:0';
    expect(isRetiredTestAiObservation({ metadataOriginOccurrenceKey: supportedOrigin,
      metadataRanking: { sourceId: 'hipstamp', occurrenceKey: supportedOrigin },
      debug: { sourceId: 'hipstamp_sold', occurrenceKey: legacyOrigin } })).toBe(false);
    expect(isRetiredTestAiObservation({ metadataOriginOccurrenceKey: 'hipstamp_sold:provider-id-without-occurrence-shape' })).toBe(false);
    expect(isRetiredTestAiObservation({ metadataOriginOccurrenceKey: 'hipstamp%ZZ:legacy:id:occ:0' })).toBe(false);
  });
  it.each(['loading', 'pending', 'running', 'fetching'])('retired %s never stalls Item A but supported pending work does', status => {
    const old = { id: 'hipstamp_closed', label: 'HIPStamp Sold / Closed', status };
    expect(isItemAuditSourcePending([old, { id: 'hipstamp', label: 'HIPStamp Active Listings', status: 'success' }])).toBe(false);
    expect(isItemAuditSourcePending([old, { id: 'sold_comps', label: 'eBay Sold-Comps', status }])).toBe(true);
  });
  it('does not fall back to Mercari raw/visual rows when the authoritative final ledger is entirely retired', () => {
    const source = { id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet: {
      requestedMode: 'sold', audit: { ledger: [retired()] },
      listings: [sale({ sourceId: 'mercari_sold_comps', saleId: 'raw-copy' })],
      visualFilter: { contextListings: [sale({ sourceId: 'mercari_sold_comps', saleId: 'visual-copy' })] },
    } };
    expect(evidenceReviewCandidates(source)).toEqual([]);
    expect(buildItemAuditSubmission([source]).submitted).toEqual([]);
  });
  it('preserves a mixed Mercari final ledger row and its token, never replacing it with the raw projection', () => {
    const final = sale({ sourceId: 'mercari_sold_comps', sourceAdapter: 'mercari_sold_comps', sourceLabel: 'Mercari Sold',
      provenanceToken: 'synthetic-display-token-only', saleId: 'final-ledger', identityApproval: { status: 'approved' } });
    const source = { id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet: {
      audit: { ledger: [retired(), final] }, listings: [sale({ saleId: 'raw-copy', price: 1 })],
    } };
    expect(evidenceReviewCandidates(source)).toHaveLength(1);
    expect(buildItemAuditSubmission([source]).submitted).toEqual([expect.objectContaining(final)]);
  });
});

describe('retired rows cannot contribute any primary/current/historical price statistics', () => {
  it.each(channels)('ignores %s retirement even with forged final-use codes or Active role', channel => {
    const stale = sale({ [channel]: 'hipstamp_sold', price: 999999,
      valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } });
    const valid = sale({ valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } });
    expect(summarizeUsedValuationPrices([stale])).toEqual(emptyPrices);
    expect(summarizeUsedValuationPrices([stale, valid])).toEqual(pairPrices);
    const asking = active({ [channel]: 'hipstamp_closed', price: 999999 });
    expect(summarizeCurrentMarketPrices([asking])).toEqual(emptyPrices);
    expect(summarizeCurrentMarketPrices([asking, active()])).toEqual(pairPrices);
    const historicUse = { code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 19.99, historicCurrency: 'USD', historicSaleDate: '2024-01-02' };
    const old = sale({ [channel]: 'hipstamp_closed', valuationUse: { use: { ...historicUse, historicPrice: 999999 } } });
    expect(summarizeHistoricMarketContext([old])).toEqual({ ...emptyPrices, oldestSaleDate: null, latestSaleDate: null, unknownSaleDateCount: 0 });
    expect(summarizeHistoricMarketContext([old, sale({ valuationUse: { use: historicUse } })])).toEqual({
      ...pairPrices, oldestSaleDate: '2024-01-02', latestSaleDate: '2024-01-02', unknownSaleDateCount: 0 });
  });
});

describe('trusted source restoration and raw-source retirement at singular/plural/audit admission', () => {
  it.each(channels)('rejects raw reported %s retirement despite a valid supported signed observation', channel => {
    const signed = genericSigned();
    const input = { ...signed, [channel]: 'HIPStamp Sold / Closed' };
    expect(verifyCanonicalObservation(input, { now, signingKey }).verified).toBe(true);
    const decision = normalizeAnalysisMarketSale(input, now, { signingKey, category: 'stamps', target });
    expect(decision.valuationEligible).toBe(false);
    expect(decision.sale.analysisIntake?.sourceAdmission.historicMarketContextEligible).toBe(false);
    expect(decision.reasons.filter(reason => /retired marketplace source/i.test(reason))).toHaveLength(1);
    expect(normalizeAnalysisMarketSales([input], now, { signingKey, category: 'stamps', target })).toEqual([]);
    const audit = serverAuditItemValuation({ item: target, sales: [input] }, { now, signingKey });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.comparables).toEqual([]);
  });
  it.each([0, 500])('filters trusted restored retired marketplace at %s-day age even after browser source laundering', ageDays => {
    const signed = genericSigned({ originMarketplace: 'hipstamp_closed', date: new Date(now.getTime() - ageDays * 86400000).toISOString() });
    const laundered = { ...signed, originMarketplace: 'ebay', marketplace: 'ebay', sourceId: '130point',
      sourceAdapter: '130point', sourceLabel: '130point' };
    const before = clone(laundered);
    const verified = verifyCanonicalObservation(laundered, { now, signingKey });
    expect(verified.verified).toBe(true); expect(verified.sale.marketplace).toBe('hipstamp_closed');
    const decision = normalizeAnalysisMarketSale(laundered, now, { signingKey, category: 'stamps', target, allowIlliquidExtension: true });
    expect(decision.valuationEligible).toBe(false);
    expect(decision.sale.analysisIntake?.sourceAdmission.historicMarketContextEligible).toBe(false);
    expect(decision.reasons.filter(reason => /retired marketplace source/i.test(reason))).toHaveLength(1);
    expect(normalizeAnalysisMarketSales([laundered], now, { signingKey, category: 'stamps', target })).toEqual([]);
    expect(serverAuditItemValuation({ item: target, sales: [laundered] }, { now, signingKey }).snapshot.profile.comparables).toEqual([]);
    expect(laundered).toEqual(before);
  });
  it.each(['strict', 'illiquid'] as const)('keeps other signed sold sources in the %s path without retired influence', path => {
    const valid = genericSigned(path === 'illiquid'
      ? { date: new Date(now.getTime() - 500 * 86400000).toISOString() } : {});
    const restored = genericSigned({ saleId: 'retired-restored', originMarketplace: 'hipstamp_sold' });
    const rows = normalizeAnalysisMarketSales([retired(), restored, valid], now, { signingKey, category: 'stamps', target });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sourceId: '130point', price: 19.99, evidenceDisposition: 'valuation_eligible',
      recency: path === 'strict' ? 'recent' : 'extended' });
    const profile = buildMarketProfile(target, rows, null, now);
    expect(profile.authoritativeSaleCount).toBe(1);
    // Extended normalization is retained for diagnostics, not today's price pool.
    expect(profile.primaryValue).toBe(path === 'strict' ? 20 : null);
    expect(profile.currentWindowSaleCount).toBe(path === 'strict' ? 1 : 0);
    const supportedOnly = buildMarketProfile(target,
      normalizeAnalysisMarketSales([valid], now, { signingKey, category: 'stamps', target }), null, now);
    for (const key of ['primaryValue', 'saleMedianValue', 'minimum', 'maximum',
      'authoritativeSaleCount', 'currentWindowSaleCount'] as const) expect(profile[key]).toEqual(supportedOnly[key]);
    expect(profile.comparables).toHaveLength(1);
  });
  it('keeps eBay approved whole-pair admission, source restoration, and repeat actual Item A RPC audit', async () => {
    const signed = approvedPair();
    expect(signed.identityApproval?.policyVersion).toBe('visual-acceptance-final-v2');
    expect(verifyCanonicalObservation(signed, { now, signingKey }).verified).toBe(true);
    const tampered = { ...signed, title: 'Browser changed the title', price: 1, sourceId: 'hipstamp',
      sourceAdapter: 'hipstamp', marketplace: 'ebay', sourceLabel: 'HIPStamp Active Listings' };
    const normalized = normalizeAnalysisMarketSales([tampered], now, { signingKey, category: 'stamps', target });
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({ title, price: 19.99, sourceId: 'sold_comps', sourceAdapter: 'sold_comps' });
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed',
      packet: { listings: [signed, retired()] } }]);
    expect(intake.submitted).toHaveLength(1);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({ item: target, sales: clone(intake.submitted) });
      expect(audit.snapshot.profile.primaryValue).toBe(20);
      expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
      expect(audit.snapshot.profile.comparables[0]).toMatchObject({ title, price: 19.99,
        valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } });
    }
  });
  it('actual Item A RPC rejects signed-restored and raw retired rows without resurrecting either', async () => {
    const hidden = genericSigned({ originMarketplace: 'hipstamp_closed', saleId: 'retired-hidden' });
    const audit = await caller().auditItemValuation({ item: target, sales: [retired(), hidden] });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(audit.snapshot.profile.comparables).toEqual([]);
  });
  it.each(['signature', 'missing-token', 'wrong-target', 'wrong-image', 'currency', 'transaction-lot'] as const)
  ('preserves the independent %s security gate rather than globally admitting other sources', kind => {
    const sealed = approvedPair();
    expect(sealed.identityApproval).toBeDefined();
    let item = target; let row: any = sealed;
    if (kind === 'signature') {
      const token = sealed.provenanceToken!;
      row = { ...sealed, provenanceToken: `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}` };
    } else if (kind === 'missing-token') row = { ...sealed, provenanceToken: null };
    else if (kind === 'wrong-target') item = { ...target, itemDetails: JSON.stringify({ ...details, stampsAttached: 'no' }) };
    else if (kind === 'wrong-image') item = { ...target, approvalTargetImageReference: 'https://example.test/other-target.jpg' };
    else if (kind === 'currency') row = genericSigned({ currency: 'CAD' });
    else row = genericSigned({ lotQuantity: 2, saleForm: 'lot' });
    const audit = serverAuditItemValuation({ item, sales: [row] }, { now, signingKey });
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});

describe('summary normalization, legacy sanitation, and analysis transport', () => {
  it('normalizes retired observations out before deriving identity alignment, flags, coverage or prices', () => {
    const supported = supportedObservations();
    const old: EvidenceSourceObservation = { id: 'hipstamp_sold', label: 'HIPStamp Sold / Closed',
      kind: 'market_completed', status: 'success', fields: { country: 'Canada', scottNumber: '999' },
      market: { completedSaleCount: 99, analyzerSubmittedSaleCount: 99, recentSaleCount: 99, analyzerSubmittedPrices: [999999] } };
    const rows = [...supported, old]; const before = clone(rows);
    expect(normalizeTestAiEvidence(target, rows)).toEqual(normalizeTestAiEvidence(target, supported));
    expect(rows).toEqual(before);
  });
  it('returns the exact healthy summary object, retaining Active asking coverage and identity', () => {
    const healthy = freshSummary();
    expect(excludeRetiredTestAiEvidence(healthy)).toBe(healthy);
    expect(healthy.evidenceSufficiency.askingListingCount).toBe(1);
    expect(healthy.evidenceSufficiency.completedSaleCount).toBe(3);
    expect(healthy.sources.map(row => row.id)).toEqual(['hipstamp', '130point']);
  });
  it('removes retired facts from every attributed array and clears unreconstructable legacy aggregates conservatively', () => {
    const stale = staleSummary(); const before = clone(stale);
    const clean = excludeRetiredTestAiEvidence(stale);
    expect(clean).not.toBe(stale); expectNoRetiredSummaryFacts(clean); expectUnavailableCoverage(clean);
    expect(clean.identity).toBe(stale.identity); expect(clean.identityReadiness).toBe(stale.identityReadiness);
    expect(clean.sources).toEqual(freshSummary().sources);
    expect(clean.marketEvidence).toEqual(freshSummary().marketEvidence);
    expect(clean.sourceDecisions).toEqual(freshSummary().sourceDecisions);
    expect(clean.reviewFlags).toEqual([stale.reviewFlags[0]]);
    expect(clean.guideAnchors).toEqual([]);
    expect(excludeRetiredTestAiEvidence(clean)).toBe(clean);
    expect(stale).toEqual(before);
  });
  it.each(['marketEvidence', 'marketEvidencePriceSummaries', 'selectedSourceSummaries'] as const)
  ('sanitizes retired source references embedded in the %s narrative, not just leading labels', key => {
    const healthy = freshSummary();
    const stale = { ...healthy, [key]: [...healthy[key]!, 'Legacy evidence report: HIPStamp Sold / Closed estimated USD 999999.'] };
    const clean = excludeRetiredTestAiEvidence(stale);
    expect(clean[key]).toEqual(healthy[key]); expectUnavailableCoverage(clean);
  });
  it('removes an unattributed legacy retirement flag rather than passing its material conflict into valuation', () => {
    const healthy = freshSummary();
    const stale = { ...healthy, reviewFlags: [{ kind: 'material' as const, message: 'HIPStamp Sold / Closed reports a conflicting catalog number.' }] };
    const clean = excludeRetiredTestAiEvidence(stale);
    expect(clean.reviewFlags).toEqual([]); expectUnavailableCoverage(clean);
  });
  it('removes a retired-source aggregate message even when its attributed arrays were already cleared', () => {
    const healthy = freshSummary();
    const stale = { ...healthy, evidenceSufficiency: { ...healthy.evidenceSufficiency,
      message: 'Legacy coverage: HIPStamp Sold / Closed establishes sufficient support.' } };
    const clean = excludeRetiredTestAiEvidence(stale);
    expectUnavailableCoverage(clean);
    expect(clean.sources).toEqual(healthy.sources);
    expect(formatTestAiEvidenceForAnalysis(stale, 'ITEM A')).not.toContain('HIPStamp Sold');
  });
  it.each(['ITEM A', 'ITEM B'])('does not leak retired price, alignment, flags, guides or narratives into the %s prompt formatter', label => {
    const stale = staleSummary(); const before = clone(stale);
    const text = formatTestAiEvidenceForAnalysis(stale, label);
    expect(text).toContain(`${label} deterministic evidence review:`);
    expect(text).toContain('HIPStamp Active Listings'); expect(text).toContain('130point');
    expect(text).not.toMatch(/HIPStamp[ _/-]+(?:Sold|Closed)|999999|Retired-only/i);
    expect(text).toContain('Evidence sufficiency: unavailable');
    expect(stale).toEqual(before);
  });
  it('the shared RPC schema sanitizes both trade-side summaries and the Item A audit summary', () => {
    const stale = staleSummary();
    const parsed = testAiEvidenceSummarySchema.parse(stale);
    expectNoRetiredSummaryFacts(parsed); expectUnavailableCoverage(parsed);
    expect(parsed.identity).toEqual(stale.identity);
    expect(parsed.sources.map(row => row.id)).toEqual(['hipstamp', '130point']);
    const source = readFileSync(resolve(process.cwd(), 'server/testAIRouter.ts'), 'utf8');
    for (const field of ['leftEvidenceSummary', 'rightEvidenceSummary', 'evidenceSummary']) {
      expect(source).toMatch(new RegExp(`${field}:\\s*testAiEvidenceSummarySchema\\.optional\\(\\)`));
    }
  });
  it('server Item A audit ignores retired material flags but retains genuine supported material holds', () => {
    const signed = approvedPair(); expect(signed.identityApproval).toBeDefined();
    const stale = staleSummary();
    const cleanAudit = serverAuditItemValuation({ item: target, sales: [signed], evidenceSummary: stale }, { now, signingKey });
    expect(cleanAudit.snapshot.profile.primaryValue).toBe(20);
    const supportedConflict = { ...freshSummary(), reviewFlags: [{ kind: 'material' as const,
      sourceId: 'smithsonian', sourceLabel: 'Smithsonian', message: 'Supported catalog identity remains conflicted.' }] };
    const held = serverAuditItemValuation({ item: target, sales: [signed], evidenceSummary: supportedConflict }, { now, signingKey });
    expect(held.snapshot.profile.primaryValue).toBeNull();
  });
  it('actual Item A RPC sanitation removes retired material flags before deterministic pricing', async () => {
    const signed = approvedPair();
    const audit = await caller().auditItemValuation({ item: target, sales: [signed], evidenceSummary: staleSummary() });
    expect(audit.snapshot.profile.primaryValue).toBe(20);
    expect(audit.snapshot.profile.comparables).toHaveLength(1);
  });
});

describe('separately transported trade identity gates cannot revive retired material flags', () => {
  it.each(['HIPStamp Sold / Closed: catalog differs.', 'hipstamp_closed: old material conflict.',
    'Legacy material report: HIPStamp Sold / Closed catalog differs.'])
  ('removes retired-only gate flag %s and clears only its stale conflict state', flag => {
    const gate = { materialFlags: [flag], materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' as const };
    const before = clone(gate);
    expect(excludeRetiredTestAiIdentityGate(gate)).toEqual({ materialFlags: [], materialReviewRequired: false,
      sourceAlignmentStatus: 'unavailable' });
    expect(gate).toEqual(before);
  });
  it('keeps the identical supported healthy gate and all genuine material holds', () => {
    const gate = { materialFlags: ['Smithsonian catalog number differs.'], materialReviewRequired: true,
      sourceAlignmentStatus: 'conflicted' as const };
    expect(excludeRetiredTestAiIdentityGate(gate)).toBe(gate);
    expect(excludeRetiredTestAiIdentityGate({})).toEqual({});
    const empty = { materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' as const };
    expect(excludeRetiredTestAiIdentityGate(empty)).toBe(empty);
  });
  it('keeps supported flags, required review, and conflicted alignment in a mixed gate', () => {
    const gate = { materialFlags: ['HIPStamp Sold: stale identity conflict.', 'Smithsonian actual catalog conflict.'],
      materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' as const };
    expect(excludeRetiredTestAiIdentityGate(gate)).toEqual({ ...gate, materialFlags: [gate.materialFlags[1]] });
  });
  it('does not infer a new required-review policy from a supported flag when the original gate said false', () => {
    const gate = { materialFlags: ['hipstamp_closed: stale conflict.', 'Supported unresolved flag.'],
      materialReviewRequired: false, sourceAlignmentStatus: 'aligned' as const };
    expect(excludeRetiredTestAiIdentityGate(gate)).toEqual({ ...gate, materialFlags: [gate.materialFlags[1]] });
  });
  it.each(['left', 'right'] as const)('parses the actual trade RPC %s identity-gate and summary input with retirement sanitation', side => {
    // Parse only the real procedure's input, never invoke its resolver/model.
    const schema = testAIRouter._def.procedures.analyzeTrade._def.inputs[0] as any;
    expect(schema).toHaveProperty('parse');
    const identityGate = { materialFlags: ['Legacy material report: HIPStamp Sold / Closed catalog differs.'],
      materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' as const };
    const parsed = schema.parse({ leftItem: target, rightItem: target, useImageAnalyzer: false,
      [`${side}IdentityGate`]: identityGate, [`${side}EvidenceSummary`]: staleSummary() });
    expect(parsed[`${side}IdentityGate`]).toEqual({ materialFlags: [], materialReviewRequired: false,
      sourceAlignmentStatus: 'unavailable' });
    expectNoRetiredSummaryFacts(parsed[`${side}EvidenceSummary`]);
    expectUnavailableCoverage(parsed[`${side}EvidenceSummary`]);
    const mixed = schema.parse({ leftItem: target, rightItem: target, useImageAnalyzer: false,
      [`${side}IdentityGate`]: { ...identityGate, materialFlags: [...identityGate.materialFlags, 'Supported catalog conflict.'] } });
    expect(mixed[`${side}IdentityGate`]).toEqual({ ...identityGate, materialFlags: ['Supported catalog conflict.'] });
  });
});

describe('actual React review on both sides and automatic Item A audit', () => {
  it.each(['left', 'right'] as const)('renders %s without stale retired groups, labels, candidates, counts or summary diagnostics', side => {
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item: target, side, summary: staleSummary(), sources: [
      { id: 'hipstamp_sold', label: 'HIPStamp Sold / Closed', status: 'loading', packet: { listings: [retired()] } },
      { id: 'hipstamp', label: 'HIPStamp Active Listings', status: 'success', packet: { listings: [active(), retired()] } },
    ] }));
    const node = document.createElement('div'); node.innerHTML = html;
    expect(node.textContent).toContain(side === 'left' ? 'Item A' : 'Item B');
    expect(node.textContent).toContain('HIPStamp Active Listings');
    expect(node.textContent).toContain('Based on 1 active listing');
    expect(node.textContent).toContain('1 candidates displayed');
    expect(node.textContent).toContain('Based only on 0 candidates');
    expect(node.textContent).not.toMatch(/HIPStamp[ _/-]+(?:Sold|Closed)|999999|999,999|Retired-only|99 completed sales/i);
    const candidatesLabel = Array.from(node.querySelectorAll('p')).find(value => value.textContent === 'Candidates');
    expect(candidatesLabel?.previousElementSibling?.textContent).toBe('1');
  });
  it('automatically dispatches Item A after supported work settles despite a perpetually pending retired source', async () => {
    vi.useFakeTimers(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div'); document.body.appendChild(container);
    const root: Root = createRoot(container);
    try {
      await act(async () => root.render(createElement(TestAiItemAudit, { item: target, summary: freshSummary(), sources: [
        { id: 'hipstamp_closed', label: 'HIPStamp Sold / Closed', status: 'loading', packet: { listings: [retired()] } },
        { id: 'hipstamp', label: 'HIPStamp Active Listings', kind: 'market_current', status: 'success', packet: { listings: [active()] } },
      ] })));
      expect(container.textContent).not.toContain('Waiting for sources');
      await act(async () => { vi.advanceTimersByTime(350); });
      expect(offline.mutate).toHaveBeenCalledTimes(1);
      expect(offline.mutate.mock.calls[0][0].sales).toEqual([]);
      expect(offline.mutate.mock.calls[0][0].item).not.toHaveProperty('imageUrl');
      expect(container.textContent).not.toMatch(/HIPStamp[ _/-]+(?:Sold|Closed)|Retired-only/i);
    } finally {
      await act(async () => root.unmount()); container.remove();
    }
  });
});
