import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real search owner, acquisition, receipts and normalization run offline.
// Only external HTTP/model/database boundaries are replaced or forbidden.
const offline = vi.hoisted(() => ({ fetch: vi.fn(() => { throw new Error('Unexpected external HTTP'); }),
  model: vi.fn(() => { throw new Error('Unexpected model call'); }),
  db: vi.fn(() => { throw new Error('Comics discovery tests forbid database access'); }) }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => new Proxy({ getDb: offline.db, requireDb: offline.db }, {
  get: (object, property) => property === 'then' ? undefined : property === '__esModule' ? true
    : typeof property === 'symbol' ? undefined : Reflect.get(object, property) ?? offline.db,
}));

import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { EBAY_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION,
  VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { lookupMercariSoldComps, lookupTcgplayerSoldComps, type AdditionalSoldCompsInput } from './soldCompsAdditionalMarketData';

const key = { apiKey: 'synthetic-comics-not-a-real-provider-key' };
const response = (items: unknown[]) => new Response(JSON.stringify({ items }), { status: 200 });
// Independent synthetic provider declaration, never filled from the target.
const row = { itemId: 'synthetic-comic-candidate', title: 'Independent candidate original title',
  price: '37.50', currency: 'USD', status: 'sold', imageUrl: 'https://example.test/comics/candidate.jpg' };
const fixtures = [
  { comicTitle: 'New Mutnats', issueNumber: '#98', year: '1991', publisher: 'Marvel', variant: 'Direct Edition',
    company: 'CGC', grade: '9.80', normalizedGrade: '9.8',
    primary: 'New Mutnats 98 1991 Marvel Direct Edition CGC 9.8',
    legacyFirst: 'Mutnats #98 1991 Marvel Direct Edition CGC 9.8',
    firstFallback: 'New Mutnats 98 CGC 9.8', secondFallback: 'New Mutnats 98' },
  { comicTitle: 'The New Avengers', issueNumber: '#1', year: '2005', publisher: 'Marvel', variant: 'Newsstand',
    company: 'CGC Comics', grade: '9.60', normalizedGrade: '9.6',
    primary: 'The New Avengers 1 2005 Marvel Newsstand CGC Comics 9.6',
    legacyFirst: 'The Avengers #1 2005 Marvel Newsstand CGC Comics 9.6',
    firstFallback: 'The New Avengers 1 CGC Comics 9.6', secondFallback: 'The New Avengers 1' },
  { comicTitle: 'New Teen Titans', issueNumber: '#2', year: '1980', publisher: 'DC', variant: 'Direct',
    company: 'CBCS', grade: '9.20', normalizedGrade: '9.2',
    primary: 'New Teen Titans 2 1980 DC Direct CBCS 9.2',
    legacyFirst: 'Teen Titans #2 1980 DC Direct CBCS 9.2',
    firstFallback: 'New Teen Titans 2 CBCS 9.2', secondFallback: 'New Teen Titans 2' },
  { comicTitle: 'New X-Men', issueNumber: '#114', year: '2001', publisher: 'Marvel', variant: 'Variant Cover',
    company: 'PGX', grade: '8.50', normalizedGrade: '8.5',
    primary: 'New X-Men 114 2001 Marvel Variant Cover PGX 8.5',
    legacyFirst: 'X-Men #114 2001 Marvel Variant Cover PGX 8.5',
    firstFallback: 'New X-Men 114 PGX 8.5', secondFallback: 'New X-Men 114' },
];
function input(fixture = fixtures[0], patch: Partial<AdditionalSoldCompsInput> = {}): AdditionalSoldCompsInput {
  return { title: `${fixture.comicTitle} ${fixture.issueNumber} ${fixture.year} ${fixture.publisher} ${fixture.variant} ${fixture.company} ${fixture.normalizedGrade}`,
    category: 'comics', itemType: 'single_comic', certificationCompany: fixture.company, grade: fixture.grade,
    itemDetails: JSON.stringify({ comicTitle: fixture.comicTitle, issueNumber: fixture.issueNumber, year: fixture.year,
      publisher: fixture.publisher, variant: fixture.variant, distribution: 'Distributor original',
      gradingCompany: fixture.company, untouched: 'Preserve exact original inventory spelling' }), ...patch };
}
const calls = (fetcher: ReturnType<typeof vi.fn>) => fetcher.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('keyword'));
const legacyQueries = (target: AdditionalSoldCompsInput) => {
  const definition = buildMarketplaceSearchDefinition(target);
  return [definition.query, ...definition.fallbackQueries].slice(0, 4);
};
const opportunity = { reviewOpportunity: (rows: readonly unknown[]) => ({ supported: true, eligibleCount: rows.length }) };
async function empty(target: AdditionalSoldCompsInput) {
  const before = structuredClone(target), fetcher = vi.fn().mockImplementation(async () => response([]));
  const result = await lookupMercariSoldComps(target, fetcher as typeof fetch, key, opportunity);
  expect(target).toEqual(before);
  for (const [url, options] of fetcher.mock.calls) {
    const parsed = new URL(String(url));
    expect(parsed.origin).toBe('https://api.sold-comps.com'); expect(parsed.pathname).toBe('/v1/mercari');
    expect(parsed.searchParams.get('sold')).toBe('true'); expect(parsed.searchParams.get('count')).toBe('100');
    expect(parsed.searchParams.get('page')).toBe('1'); expect(parsed.searchParams.get('sortOrder')).toBe('newest');
    expect(parsed.searchParams.has('exactMatch')).toBe(false); expect(options.signal).toBeInstanceOf(AbortSignal);
  }
  expect(fetcher.mock.calls.length).toBeLessThanOrEqual(4);
  expect(result.executedQueries).toEqual(calls(fetcher));
  return { result, fetcher };
}
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', offline.fetch); });
afterEach(() => {
  try { expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

describe('Mercari-only Comics field fallback acquisition', () => {
  it.each(fixtures)('$comicTitle: genuine zero results execute primary and both ordered fallbacks', async fixture => {
    const target = input(fixture), neutral = buildMarketplaceSearchDefinition(target);
    expect(neutral.query).toBe(fixture.primary); expect(neutral.fallbackQueries).toEqual([fixture.legacyFirst]);
    const { result, fetcher } = await empty(target);
    expect(calls(fetcher)).toEqual([fixture.primary, fixture.firstFallback, fixture.secondFallback]);
    expect(result.plannedFallbackQueries).toEqual([fixture.firstFallback, fixture.secondFallback]);
    expect(result.retrievalCoverage).toMatchObject([fixture.primary, fixture.firstFallback, fixture.secondFallback].map((query, index) => ({
      query, attempt: index + 1, executed: true, status: 'success', outcome: 'not_found', received: 0, accepted: 0, rejected: 0,
      searchMode: index === 0 ? 'strict_primary' : 'existing_fallback', requestedMode: 'sold',
    })));
    expect(result).toMatchObject({ error: null, listings: [], partial: false, reviewOpportunity: { stopReason: 'queries_exhausted' } });
    // The source-neutral/eBay contract remains exactly as before, even though
    // New is absent from its legacy fallback but remains in Mercari field tiers.
    expect(buildMarketplaceSearchDefinition(target)).toEqual(neutral);
  });
  it.each([0, 1, 2])('stops at useful success on actual query index %i', async successIndex => {
    const fixture = fixtures[0], target = input(), before = structuredClone(target);
    const expected = [fixture.primary, fixture.firstFallback, fixture.secondFallback];
    let index = 0;
    const fetcher = vi.fn().mockImplementation(async () => response(index++ === successIndex ? [row] : []));
    const result = await lookupMercariSoldComps(target, fetcher as typeof fetch, key, opportunity);
    expect(calls(fetcher)).toEqual(expected.slice(0, successIndex + 1));
    expect(result.reviewOpportunity?.stopReason).toBe('eligible_review_opportunity');
    expect(result.listings[0]).toMatchObject({ title: row.title, price: 37.5, rawMetadata: row });
    expect(result.retrievalCoverage.at(-1)).toMatchObject({ outcome: 'success_records', accepted: 1, normalized: 1 });
    expect(target).toEqual(before);
  });
  it.each([false, true])('screenshot-shaped Uncanny X-Men uses the promoted fallback 1 before fallback 2; useful first fallback=%s', async useful => {
    const target: AdditionalSoldCompsInput = { title: 'UNCANNY X-MEN #266 AUGUST 1990 CGC 9.8 NM/MINT (FIRST FULL GAMBIT)',
      category: 'comics', itemType: 'single_comic', certificationCompany: 'CGC', grade: '9.8',
      itemDetails: JSON.stringify({ comicTitle: 'The Uncanny X-Men', issueNumber: '266', publicationYear: '1990', publisher: 'Marvel' }) };
    const before = structuredClone(target);
    const primary = 'The Uncanny X-Men 266 1990 Marvel CGC 9.8';
    const first = 'The Uncanny X-Men 266 CGC 9.8', second = 'The Uncanny X-Men 266';
    let index = 0;
    const fetcher = vi.fn().mockImplementation(async () => response(useful && index++ === 1 ? [row] : []));
    const result = await lookupMercariSoldComps(target, fetcher as typeof fetch, key, opportunity);
    expect(result.query).toBe(primary);
    expect(result.plannedFallbackQueries).toEqual([first, second]);
    expect(calls(fetcher)).toEqual(useful ? [primary, first] : [primary, first, second]);
    expect(result.executedQueries).toEqual(calls(fetcher));
    expect(result.metrics.fallbackQueriesUsed).toEqual(useful ? [first] : [first, second]);
    expect(result.reviewOpportunity?.stopReason).toBe(useful ? 'eligible_review_opportunity' : 'queries_exhausted');
    expect(result.plannedFallbackQueries).not.toContain('The Uncanny X-Men 266 1990 Marvel');
    expect(target).toEqual(before);
  });

  it('preserves the legacy non-callback first-valid-row stop', async () => {
    const fetcher = vi.fn().mockResolvedValue(response([row]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key);
    expect(calls(fetcher)).toEqual([fixtures[0].primary]); expect(result.reviewOpportunity).toBeNull();
  });
  it('retains nonempty unreviewable rows and continues the existing opportunity ladder', async () => {
    const fetcher = vi.fn().mockImplementation(async () => response([row]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, {
      reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }),
    });
    expect(calls(fetcher)).toEqual([fixtures[0].primary, fixtures[0].firstFallback, fixtures[0].secondFallback]);
    expect(result.listings).toHaveLength(1); expect(result.reviewOpportunity?.stopReason).toBe('queries_exhausted');
  });
  it.each([
    ['HTTP 429', () => new Response('{}', { status: 429 }), 'rate_limited'],
    ['HTTP 503', () => new Response('{}', { status: 503 }), 'http_error'],
    ['malformed provider JSON', () => new Response('{'), 'invalid_json'],
    ['wrong envelope', () => new Response('{"listings":[]}'), 'unexpected_shape'],
    ['rejected row', () => response([{ title: 'Invalid provider row', price: 0 }]), 'row_rejection'],
  ] as const)('%s remains an error through the existing bounded acquisition ladder', async (_label, create, outcome) => {
    const fetcher = vi.fn().mockImplementation(async () => create());
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, opportunity);
    expect(calls(fetcher)).toEqual([fixtures[0].primary, fixtures[0].firstFallback, fixtures[0].secondFallback]);
    expect(result.retrievalCoverage.every(receipt => receipt.status === 'error' && receipt.outcome === outcome)).toBe(true);
    expect(result.attemptIssues).toHaveLength(3); expect(result.error).not.toBeNull(); expect(result.listings).toEqual([]);
  });
  it('retains network errors rather than relabeling them successful zero results', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('Synthetic transport unavailable'));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, opportunity);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.retrievalCoverage).toMatchObject(Array.from({ length: 3 }, () => ({ status: 'error', outcome: 'network_error', received: null })));
    expect(result.error).not.toBeNull();
  });
  it('does not erase an earlier error when a later query returns successful empty results', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 })).mockImplementation(async () => response([]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, opportunity);
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.attemptIssues).toHaveLength(1); expect(result.error).not.toBeNull();
    expect(result.retrievalCoverage[0]).toMatchObject({ status: 'error', outcome: 'http_error' });
    expect(result.retrievalCoverage.at(-1)).toMatchObject({ status: 'success', outcome: 'not_found' });
  });
  it.each([
    { label: 'raw', grade: 'Raw', certificationCompany: '', firstFallback: 'New Mutnats 98' },
    { label: 'missing grade', grade: undefined, certificationCompany: 'CGC', firstFallback: 'New Mutnats 98 CGC' },
    { label: 'missing company', grade: '9.80', certificationCompany: '', firstFallback: 'New Mutnats 98 9.8' },
    { label: 'missing both', grade: undefined, certificationCompany: '', firstFallback: 'New Mutnats 98' },
    { label: 'nonnumeric grade', grade: 'Near Mint', certificationCompany: '', firstFallback: 'New Mutnats 98' },
    { label: 'placeholder company', grade: '9.80', certificationCompany: 'Unknown', firstFallback: 'New Mutnats 98 9.8' },
  ])('$label uses only supplied supported context and deduplicates identical field queries', async ({ grade, certificationCompany, firstFallback }) => {
    const target = input(fixtures[0], { grade, certificationCompany,
      itemDetails: JSON.stringify({ comicTitle: 'New Mutnats', issueNumber: '#98', year: '1991', publisher: 'Marvel', variant: 'Direct Edition' }) });
    const neutral = buildMarketplaceSearchDefinition(target);
    const { fetcher } = await empty(target);
    const expected = [...new Set([neutral.query, firstFallback, 'New Mutnats 98'].filter(Boolean))];
    expect(calls(fetcher)).toEqual(expected);
  });
  it.each(['gradingCompany', 'certificationCompany'])('uses original detail %s and the existing decimal normalization', async field => {
    const target = input(fixtures[0], { certificationCompany: undefined,
      itemDetails: JSON.stringify({ comicTitle: 'New Mutnats', issueNumber: '#98', year: '1991', [field]: 'CGC' }) });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual(['New Mutnats 98 CGC 9.8', 'New Mutnats 98']);
  });
  it('resolves a supplied custom grader without using listing-title promotion or correcting the comic spelling', async () => {
    const target = input(fixtures[0], { title: 'HOT RARE FREE SHIPPING New Mutnats Marvel 1991 #98', certificationCompany: 'Other',
      itemDetails: JSON.stringify({ comicTitle: 'New Mutnats', issueNumber: '#98', publisher: 'Marvel', year: '1991',
        customGradingCompany: 'CBCS', distribution: 'Newsstand', variant: 'Exclusive' }) });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual(['New Mutnats 98 CBCS 9.8', 'New Mutnats 98']);
    expect(result.plannedFallbackQueries.slice(-2).join(' ')).not.toMatch(/HOT|RARE|SHIPPING|Marvel|1991|Newsstand|Exclusive|Mutants/);
  });
  it('omits a missing issue, never borrowing a number from the promotional original title', async () => {
    const target = input(fixtures[0], { itemDetails: '{"comicTitle":"New Mutnats","year":"1991"}' });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual(['New Mutnats CGC 9.8', 'New Mutnats']);
  });
  it.each([
    { comicTitle: 'Amazing Spider-Man', issueNumber: '#001', expected: 'Amazing Spider-Man 001' },
    { comicTitle: 'New', issueNumber: '#7', expected: 'New 7' },
    { comicTitle: 'New Gods', issueNumber: '12.AU', expected: 'New Gods 12.AU' },
    { comicTitle: 'New 52', issueNumber: 0, expected: 'New 52 0' },
  ])('preserves supplied $comicTitle identity and original issue spelling except leading #', async ({ comicTitle, issueNumber, expected }) => {
    const target = input(fixtures[0], { title: 'PROMOTIONAL FREE SHIPPING listing',
      itemDetails: JSON.stringify({ comicTitle, issueNumber, year: '1991', publisher: 'Marvel', variant: 'Direct Edition' }) });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual([`${expected} CGC 9.8`, expected]);
  });
  it.each(['issueNo', 'issue'])('retains existing original %s field alias', async field => {
    const target = input(fixtures[0], { itemDetails: JSON.stringify({ comicTitle: 'New Mutnats', [field]: '#098', year: '1991' }) });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual(['New Mutnats 098 CGC 9.8', 'New Mutnats 098']);
  });
  it('does not synthesize grade from a title or a different metadata field', async () => {
    const target = input(fixtures[0], { grade: undefined,
      itemDetails: '{"comicTitle":"New Mutnats","issueNumber":"#98","grade":"9.8","year":"1991"}' });
    const { result } = await empty(target);
    expect(result.executedQueries.slice(-2)).toEqual(['New Mutnats 98 CGC', 'New Mutnats 98']);
  });
  it('keeps primary unchanged and removes the former first fallback even when it exceeds 240 characters', async () => {
    const target = input(fixtures[0], { title: `New Mutnats #98 ${'CGC '.repeat(90)}9.8` });
    const neutral = buildMarketplaceSearchDefinition(target);
    expect(neutral.fallbackQueries[0].length).toBeGreaterThan(240);
    const { fetcher } = await empty(target);
    expect(calls(fetcher)).toEqual([neutral.query, fixtures[0].firstFallback, fixtures[0].secondFallback]);
  });
  it.each(['{', 'null', '[]', '{}', '{"comicTitle":{},"issueNumber":"#98"}', '{"comicTitle":"Unknown","issueNumber":"#98"}'])
  ('does not rebuild later Comics tiers from a promotional title when original details are malformed/missing: %s', async itemDetails => {
    const target = input(fixtures[0], { title: 'HOT RARE NEW listing #98 CGC 9.8', itemDetails });
    const { result } = await empty(target);
    const neutral = buildMarketplaceSearchDefinition(target);
    expect(result.plannedFallbackQueries).toEqual([]);
    expect(result.executedQueries).toEqual([neutral.query]);
  });
  it.each(['original_art', 'Comic Original Art', 'collection_lot', 'Collection / Lot'])('%s preserves its entire existing broad workflow', async itemType => {
    const target = input(fixtures[0], { itemType, itemDetails: JSON.stringify({ comicTitle: 'New Mutnats', issueNumber: '#98',
      artistName: 'Independent Artist', comicSeries: 'New Mutnats', artworkTitleCharacter: 'Independent Character' }) });
    const { fetcher } = await empty(target); expect(calls(fetcher)).toEqual(legacyQueries(target));
  });
  it.each(['sports_cards', 'coins', 'movies', 'vintage_toys', 'unknown'])('%s keeps its existing source-neutral queries', async category => {
    const target = input(fixtures[0], { category });
    const { fetcher } = await empty(target); expect(calls(fetcher)).toEqual(legacyQueries(target));
  });
  it('normalizes Comics category spelling without altering any supplied original', async () => {
    const { fetcher } = await empty(input(fixtures[0], { category: '  Comics  ', itemType: 'Single Comic' }));
    expect(calls(fetcher)).toEqual([fixtures[0].primary, fixtures[0].firstFallback, fixtures[0].secondFallback]);
  });
  it('preserves unavailable-plan provenance without dispatch', async () => {
    const fetcher = vi.fn(); const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, { apiKey: null });
    expect(fetcher).not.toHaveBeenCalled(); expect(result.executedQueries).toEqual([]);
    expect(result.plannedFallbackQueries).toEqual([fixtures[0].firstFallback, fixtures[0].secondFallback]);
    expect(result.retrievalCoverage[0]).toMatchObject({ executed: false, outcome: 'config_unavailable' });
  });
  it('preserves the aggregate deadline before dispatching later tiers', async () => {
    const clock = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(40_001);
    const fetcher = vi.fn().mockResolvedValue(response([]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, { ...opportunity, now: clock });
    expect(calls(fetcher)).toEqual([fixtures[0].primary]); expect(result.reviewOpportunity?.stopReason).toBe('retrieval_deadline');
  });
  it('does not change TCGplayer or its non-Pokémon source applicability', async () => {
    const fetcher = vi.fn(); const result = await lookupTcgplayerSoldComps(input(), fetcher as typeof fetch, key);
    expect(fetcher).not.toHaveBeenCalled(); expect(result.retrievalCoverage[0]).toMatchObject({ executed: false, outcome: 'input_unsupported' });
  });
  it('refreshes only Mercari with a bounded Comics suffix while both TestAI sides retain the existing shared owner', () => {
    expect(MERCARI_VISUAL_REVIEW_VERSION).toBe(`mercari-v6-single-coin-mint-${VISUAL_DECISION_CONTRACT_VERSION}-pokemon-find-v1-comics-q2-t1`);
    expect(MERCARI_VISUAL_REVIEW_VERSION.length).toBeLessThanOrEqual(80);
    expect(EBAY_VISUAL_REVIEW_VERSION).toBe(`ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`);
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).toBe(`sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8-pokemon-find-v1`);
    const client = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
    expect(client).toContain('const mercariVisualReviewVersion = MERCARI_VISUAL_REVIEW_VERSION;');
    for (const side of ['left', 'right']) {
      const start = client.indexOf(`const ${side}MercariSoldCompsQuery =`);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(client.slice(start, client.indexOf('\n  );', start))).toContain('visualReviewVersion: mercariVisualReviewVersion');
    }
  });
});
