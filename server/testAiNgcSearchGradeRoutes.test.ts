import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keep the real router, normalizer, query builders and retrieval receipts.
// Only configured empty synthetic HTTP may execute. No DB, model, detail
// enrichment, browser or external provider operation is permitted. Use the
// external offline config, not the application's dotenv-loading test setup.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), denied: [] as string[],
  model: vi.fn(() => { throw new Error('Model execution forbidden in offline grade route tests'); }),
  db: vi.fn(() => { throw new Error('DB access forbidden in offline grade route tests'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'synthetic-ngc-grade-signing-key', appId: 'offline-ngc-grade',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter, buildSoldCompsQueryCandidates, EBAY_ACTIVE_QUERY_TIER_LIMIT, EBAY_ACTIVE_RESULTS_PER_TIER } from './testAIRouter';
import { buildMarketplaceSearchDefinition, type MarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';

type Target = {
  title: string; category: string; itemType: string; grade: string;
  certificationCompany: string; itemDetails: string;
};
type Row = Record<string, any>;
const CLIENT = 'synthetic-ngc-client';
const SECRET = 'synthetic-ngc-secret';
const TOKEN = 'synthetic-ngc-access-token';
const SOLD_KEY = 'synthetic-ngc-sold-key';
const OAUTH_BODY = 'grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope';
const COIN_TARGET: Target = {
  // Grader and grade deliberately absent from BOTH title and itemDetails:
  // otherwise an accidental title fallback could conceal the normalization bug.
  title: '1888 Morgan Silver Dollar', category: 'coins', itemType: 'single_coin',
  grade: 'MS66', certificationCompany: 'NGC',
  itemDetails: JSON.stringify({ year: '1888', denomination: '1', series: 'Morgan', country: 'United States', isGraded: 'Yes' }),
};
const PSA_TARGET: Target = {
  title: 'The Legend of Zelda', category: 'video_games', itemType: 'video_game',
  grade: '7.50', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ gameTitle: 'The Legend of Zelda', platform: 'NES', year: '1986', isGraded: 'Yes' }),
};
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
function requestUrl(input: string | URL | Request): URL {
  return new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
}
const callsTo = (path: string): URL[] => offline.fetch.mock.calls
  .map(call => requestUrl(call[0])).filter(url => url.pathname === path);

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT);
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('SOLD_COMPS_API_KEY', SOLD_KEY);
  vi.stubEnv('SOLID_COMPS_API_KEY', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = requestUrl(input);
    const headers = new Headers(init?.headers);
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token'
      && url.search === '' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`
      && headers.get('Content-Type') === 'application/x-www-form-urlencoded'
      && init.body === OAUTH_BODY) {
      return { ok: true, status: 200, json: async () => ({ access_token: TOKEN }) };
    }
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/buy/browse/v1/item_summary/search'
      && (init?.method === undefined || init.method === 'GET')
      && headers.get('Authorization') === `Bearer ${TOKEN}`
      && headers.get('X-EBAY-C-MARKETPLACE-ID') === 'EBAY_US'
      && url.searchParams.get('limit') === String(EBAY_ACTIVE_RESULTS_PER_TIER)
      && url.searchParams.get('offset') === '0'
      && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}'
      && Boolean(url.searchParams.get('q')?.trim())) {
      return { ok: true, status: 200, json: async () => ({ total: 0, itemSummaries: [] }) };
    }
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && (init?.method === undefined || init.method === 'GET')
      && headers.get('Authorization') === `Bearer ${SOLD_KEY}`
      && url.searchParams.get('count') === '100'
      && url.searchParams.get('sortOrder') === 'endedRecently'
      && url.searchParams.get('ebaySite') === 'ebay.com'
      && !url.searchParams.has('hydrateBoa')
      && Boolean(url.searchParams.get('keyword')?.trim())) {
      return { ok: true, status: 200, json: async () => ({ items: [] }), text: async () => 'Synthetic empty sold response' };
    }
    offline.denied.push(`${url.origin}${url.pathname}`);
    throw new Error('Unconfigured HTTP forbidden in offline grade route tests');
  });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  try {
    // Even a route catch that hides a forbidden operation must fail the test.
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});

function expectedDefinition(target: Target, expectedGrade: string | null): MarketplaceSearchDefinition {
  expect(target.title).not.toMatch(/\b(?:NGC|PCGS|PSA|MS\s*66|PF\s*69)\b/i);
  expect(target.itemDetails).not.toMatch(/"(?:grade|gradingCompany|certificationCompany)"\s*:/i);
  return buildMarketplaceSearchDefinition({ ...target, grade: expectedGrade });
}
function assertEmptyReceipts(receipts: Row[], queries: string[]) {
  expect(receipts).toHaveLength(queries.length);
  expect(receipts.map(receipt => receipt.query)).toEqual(queries);
  expect(receipts.map(receipt => receipt.attempt)).toEqual(queries.map((_, index) => index + 1));
  for (const receipt of receipts) {
    expect(receipt).toMatchObject({ executed: true, stage: 'search', status: 'success', outcome: 'not_found', received: 0, accepted: 0, rejected: 0 });
  }
}
async function assertActiveRoute(target: Target, expectedGrade: string | null) {
  const expected = expectedDefinition(target, expectedGrade);
  // The expected grade is an explicit fixture, not the normalizer under test.
  const expectedQueries = buildSoldCompsQueryCandidates(expected.query, {
    preserveGrade: true, fallbackQueries: expected.fallbackQueries, prioritizeFallbackQueries: false,
  }).slice(0, EBAY_ACTIVE_QUERY_TIER_LIMIT);
  const result = await caller().getEbayData({ ...target, includeVisualReview: false }) as Row;
  const browseCalls = callsTo('/buy/browse/v1/item_summary/search');
  expect(result.error).toBeFalsy(); expect(result.listings).toEqual([]);
  expect(result.query).toBe(expected.query);
  expect(browseCalls[0]?.searchParams.get('q')).toBe(expected.query);
  expect(result.retrievalCoverage[0]).toMatchObject({ query: expected.query, tier: 0, offset: 0 });
  expect(browseCalls.map(url => url.searchParams.get('q'))).toEqual(expectedQueries);
  assertEmptyReceipts(result.retrievalCoverage, expectedQueries);
  expect(result.retrievalCoverage.map((receipt: Row) => receipt.tier)).toEqual(expectedQueries.map((_, index) => index));
  expect(result.debug.executedQueries).toEqual(expectedQueries);
  expect(result.debug).toMatchObject({ totalFetched: 0, exactTierAttemptedOffsets: [0], failedQueryCount: 0 });
  expect(result.partialRetrieval).toBe(false);
  expect(callsTo('/identity/v1/oauth2/token')).toHaveLength(1);
  expect(callsTo('/v1/scrape')).toHaveLength(0);
  expect(offline.fetch).toHaveBeenCalledTimes(1 + browseCalls.length);
  return { result, expected };
}
async function assertSoldRoute(target: Target, expectedGrade: string | null) {
  const expected = expectedDefinition(target, expectedGrade);
  const expectedQueries = buildSoldCompsQueryCandidates(expected.query, {
    preserveGrade: false, fallbackQueries: expected.fallbackQueries, prioritizeFallbackQueries: false,
  });
  const result = await caller().getSoldCompsData(target) as Row;
  const soldCalls = callsTo('/v1/scrape');
  expect(result.error).toBeFalsy(); expect(result.listings).toEqual([]);
  expect(result.query).toBe(expected.query);
  expect(soldCalls.map(url => url.searchParams.get('keyword'))).toEqual(expectedQueries);
  assertEmptyReceipts(result.retrievalCoverage, expectedQueries);
  expect(result.audit.retrievalCoverage).toEqual(result.retrievalCoverage);
  expect(result.audit.rawReceived).toBe(0);
  expect(result.attemptIssues).toEqual([]); expect(result.partial).toBe(false);
  expect(callsTo('/identity/v1/oauth2/token')).toHaveLength(0);
  expect(callsTo('/buy/browse/v1/item_summary/search')).toHaveLength(0);
  expect(offline.fetch).toHaveBeenCalledTimes(soldCalls.length);
  // Query-only empty fixtures prove no hidden enrichment/visual calls.
  const preciseIndex = expectedQueries.indexOf(expected.query);
  expect(preciseIndex).toBeGreaterThanOrEqual(0);
  expect(soldCalls[preciseIndex].searchParams.get('keyword')).toBe(expected.query);
  expect(result.retrievalCoverage[preciseIndex].query).toBe(expected.query);
  return { result, expected, expectedQueries };
}

const POSITIVE_CASES: Array<{ name: string; target: Target; normalized: string }> = [
  { name: 'NGC MS66', target: COIN_TARGET, normalized: 'MS66' },
  { name: 'NGC numeric plus', target: { ...COIN_TARGET, grade: 'MS66+' }, normalized: 'MS66+' },
  { name: 'NGC proof strike and qualifier', target: { ...COIN_TARGET, grade: 'PF69 DCAM' }, normalized: 'PF69 DCAM' },
  { name: 'NGC multiple qualifiers without merged suffixes', target: { ...COIN_TARGET, grade: 'MS66+ RD PL' }, normalized: 'MS66+ RD PL' },
  { name: 'NGC presentation whitespace', target: { ...COIN_TARGET, grade: ' ms 66+  rd   pl ' }, normalized: 'MS66+ RD PL' },
  ...['ANACS', 'ICG', 'SEGS', 'SGS'].map(certificationCompany => ({
    name: `${certificationCompany} configured coin grader`, target: { ...COIN_TARGET, certificationCompany }, normalized: 'MS66',
  })),
  { name: 'PCGS legacy compact qualifier control', target: { ...COIN_TARGET, grade: 'MS66 PL', certificationCompany: 'PCGS' }, normalized: 'MS66PL' },
  { name: 'noncoin PSA video-game decimal control', target: PSA_TARGET, normalized: '7.5' },
];

describe('original structured grade survives actual Browse and Sold-Comps routes', () => {
  it.each(POSITIVE_CASES)('retains $name in active primary Browse request and matching receipts', async ({ target, normalized }) => {
    const { result, expected } = await assertActiveRoute(target, normalized);
    expect(expected.query).toContain(`${target.certificationCompany} ${normalized}`);
    if (target.certificationCompany === 'NGC' && target.grade === 'MS66') expect(result.debug.targetGrade).toBe('MS66');
  });

  it.each(POSITIVE_CASES)('retains $name in the existing Sold-Comps precise tier/request union and receipts', async ({ target, normalized }) => {
    const { expected, expectedQueries } = await assertSoldRoute(target, normalized);
    expect(expected.query).toContain(`${target.certificationCompany} ${normalized}`);
    // Lock the known historical stripped-first coin behavior independently of
    // the candidate helper. For additional graders, retain that helper's actual
    // legacy behavior without broadening the provider regex or changing tiers.
    if (target.certificationCompany === 'NGC') {
      const suffix = normalized.replace(/^(?:MS|PF)\d+(?:\+)?/, '').trim();
      const strippedFirst = `${expected.baseQuery} NGC${suffix ? ` ${suffix}` : ''}`;
      expect(expectedQueries[0]).toBe(strippedFirst);
      expect(expectedQueries[0]).not.toBe(expected.query);
      expect(expectedQueries.indexOf(expected.query)).toBeGreaterThan(0);
    }
  });
});

describe('invalid structured coin grades fail closed in actual queries', () => {
  it.each(['NGC MS66', 'Morgan NGC MS66', 'MS66 XYZ', '66 Unknown', '66++', 'MS66.5'])('does not salvage %j in actual active query or receipts', async grade => {
    const { expected } = await assertActiveRoute({ ...COIN_TARGET, grade }, null);
    expect(expected.query).toBe(expected.baseQuery);
    expect(expected.query).not.toContain('NGC');
  });

  it.each(['NGC MS66', 'Morgan NGC MS66', 'MS66 XYZ', '66 Unknown', '66++', 'MS66.5'])('does not salvage %j in any actual Sold-Comps tier or receipt', async grade => {
    const { expected, expectedQueries } = await assertSoldRoute({ ...COIN_TARGET, grade }, null);
    expect(expected.query).toBe(expected.baseQuery);
    expect(expectedQueries.every(query => !query.includes('NGC'))).toBe(true);
  });
});
