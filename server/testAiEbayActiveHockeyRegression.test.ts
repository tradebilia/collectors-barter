import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Hockey regression forbids DB'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'hockey-regression-unused-key', appId: 'offline-hockey-regression' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { testAIRouter } from './testAIRouter';
import { buildMetadataFieldComparisons, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import captured from './fixtures/ebay-hockey-54-observations.json';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
const HOCKEY = {
  title: '1987 O-Pee-Chee Hockey Box BBCE', category: 'sports_cards', itemType: 'unopened_product',
  certificationCompany: 'BBCE', includeVisualReview: false,
  itemDetails: JSON.stringify({ year: '1987', manufacturer: 'O-Pee-Chee', sport: 'Hockey',
    productFormat: 'Box', authentication: 'Yes', authenticationCompany: 'BBCE' }),
};
const metadata = (itemType = 'unopened_product') => `title=${HOCKEY.title};category=sports_cards;itemType=${itemType};fullItemDetails=${HOCKEY.itemDetails}`;
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
function syntheticRows(): Row[] {
  return Array.from({ length: 54 }, (_, index) => ({
    itemId: `v1|19991000${String(index).padStart(4, '0')}|0`,
    title: `1986-87 O-Pee-Chee Hockey Wax Box BBCE Authentic ${index}`,
    itemWebUrl: `https://www.ebay.com/itm/19991000${String(index).padStart(4, '0')}`,
    price: { value: String(600 + index), currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
    image: { imageUrl: `https://example.test/hockey/box-${index}.jpg` },
    localizedAspects: [{ name: 'Year Manufactured', value: '1986' }, { name: 'Manufacturer', value: 'O-Pee-Chee' },
      { name: 'Sport', value: 'Ice Hockey' }, { name: 'Authentication Company', value: 'BBCE' }],
    description: '<p>1986-87 O-Pee-Chee Hockey wax box, BBCE authenticated.</p>',
  }));
}
function useSynthetic(rows: Row[]) {
  offline.fetch.mockImplementation(async (url: URL) => {
    if (url.pathname === '/buy/browse/v1/item_summary/search') {
      const offset = Number(url.searchParams.get('offset') ?? '0');
      return new Response(JSON.stringify({ total: rows.length, itemSummaries: structuredClone(rows.slice(offset, offset + 40)) }));
    }
    const row = rows.find(row => url.pathname === `/buy/browse/v1/item/${encodeURIComponent(row.itemId)}`);
    if (row) return new Response(JSON.stringify(row));
    offline.denied.push('uncaptured synthetic HTTP'); throw new Error('Uncaptured synthetic HTTP');
  });
}
function display(result: Row) {
  return mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(result)]);
}
function expectRenderedPopulation(result: Row, count: number) {
  const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet: result }]);
  expect(intake.submitted).toEqual([]); // Active asking prices are not completed-sale valuation.
  expect(intake.sources[0].rows).toHaveLength(count);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: 'item_a', children: createElement(TestAiCandidateMasterList, {
      listings: intake.sources[0].rows, sourceLabel: 'eBay Active',
    }),
  }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(count);
  expect(html).not.toContain('USED IN VALUATION');
}
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'hockey-regression-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'hockey-regression-secret');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'hockey-regression-token' }));
      }
      if (new Headers(init?.headers).get('Authorization') === 'Bearer hockey-regression-token') return offline.fetch(url);
    }
    offline.denied.push('unconfigured network'); throw new Error('Only captured eBay HTTP allowed');
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe('eBay Active Hockey all-row regression', () => {
  it('replays the captured 54 observations into 47 unique retained and displayed listings without a Browse error', async () => {
    const original = structuredClone(captured);
    const providerRows: Row[] = captured.captures.flatMap(c => 'itemSummaries' in c.body ? c.body.itemSummaries ?? [] : []);
    expect(providerRows).toHaveLength(54);
    expect(new Set(providerRows.map(row => row.itemId)).size).toBe(47);
    offline.fetch.mockImplementation(async (url: URL) => {
      const capture = captured.captures.find(c => c.url === url.toString());
      if (!capture) { offline.denied.push('uncaptured replay HTTP'); throw new Error('Uncaptured replay HTTP'); }
      return new Response(JSON.stringify(capture.body), { status: capture.status });
    });
    const result = await caller().getEbayData(captured.input) as Row;
    expect(result.error).toBeNull();
    expect(result.sourcePopulation.queryReturnedObservationCount).toBe(54);
    expect(result.sourcePopulation.retainedIngressCount).toBe(47);
    expect(display(result)).toHaveLength(47);
    expectRenderedPopulation(result, 47);
    expect(captured).toEqual(original);
  });
  it.each(['ordinary', 'manufacturer fallback', 'unusual provider object'])('displays all 54 distinct synthetic listings: %s', async mode => {
    const rows = syntheticRows();
    if (mode === 'manufacturer fallback') {
      rows[17].title = '1986-87 Hockey Wax Box BBCE Authentic';
      rows[17].localizedAspects[1].value = 'Upper Deck';
      rows[17].description = '<p>Hockey box with a genuinely different manufacturer.</p>';
    }
    if (mode === 'unusual provider object') rows[17].itemSpecifics = { ProviderObservation: { toString: null } };
    const original = structuredClone(rows); useSynthetic(rows);
    const result = await caller().getEbayData(HOCKEY) as Row;
    expect(result.error).toBeNull();
    expect(result.sourcePopulation.queryReturnedObservationCount).toBe(54);
    expect(result.sourcePopulation.retainedIngressCount).toBe(54);
    const displayed = display(result);
    expect(displayed).toHaveLength(54);
    expect(new Set(displayed.map(row => row.itemUrl ?? row.itemWebUrl)).size).toBe(54);
    expectRenderedPopulation(result, 54);
    if (mode === 'manufacturer fallback') {
      const wrong = displayed.find(row => row.title === rows[17].title)!;
      expect(wrong.metadataFieldComparisons).toEqual(expect.arrayContaining([
        expect.objectContaining({ fieldKey: 'manufacturer', status: 'different' }),
      ]));
      expect(findMaterialMetadataConflicts(metadata(), rows[17])).toEqual(expect.arrayContaining([
        expect.objectContaining({ field: 'manufacturer' }),
      ]));
    }
    expect(rows).toEqual(original);
  });
});

describe('Sports Card manufacturer normalized-candidate contract', () => {
  it.each(['single_card', 'set', 'unopened_product'])('keeps missing or conflicting raw manufacturer evidence honest for %s', itemType => {
    for (const itemDetails of [undefined, null, {}, { manufacturer: 'Upper Deck' }] as Array<{ manufacturer?: string } | null | undefined>) {
      const raw = Object.freeze({ title: '1987 Hockey collectible', itemDetails });
      expect(raw).not.toHaveProperty('details');
      const comparisons = buildMetadataFieldComparisons(metadata(itemType), raw);
      const manufacturer = comparisons.find(row => row.fieldKey === 'manufacturer');
      expect(manufacturer?.status).toBe(itemDetails?.manufacturer ? 'different' : 'unknown');
      expect(withMetadataFieldComparisons(metadata(itemType), raw).metadataFieldComparisons).toEqual(expect.arrayContaining([
        expect.objectContaining({ fieldKey: 'manufacturer', status: manufacturer?.status }),
      ]));
    }
  });
  it('preserves OPC title equivalence with stale transport metadata and a genuine contrary manufacturer without OPC title evidence', () => {
    const alias = { title: '1986-87 OPC Hockey Wax Box BBCE', itemDetails: { manufacturer: 'Upper Deck' } };
    expect(buildMetadataFieldComparisons(metadata(), alias)).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'manufacturer', status: 'match' }),
    ]));
    const conflict = { title: '1987 Upper Deck Hockey Box BBCE', itemDetails: { manufacturer: 'Upper Deck' } };
    expect(buildMetadataFieldComparisons(metadata(), conflict)).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'manufacturer', status: 'different' }),
    ]));
    expect(findMaterialMetadataConflicts(metadata(), conflict)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'manufacturer' }),
    ]));
  });
});
