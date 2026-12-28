import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupCardsightAi, type CardsightLookupInput } from './cardsightAi';

// Only provider HTTP and the provider key are replaced. Catalog selection,
// detail/edition/grading validation, flattening and lookup orchestration are real.
// All IDs, links, images and credentials below are synthetic, not live fixtures.
type Row = Record<string, unknown>;
type Fixture = { name: string; number: string; release: string; year: string; key: string };
const fixtures: Fixture[] = [
  { name: 'Nidoran', number: '55', release: 'Base', year: '1999', key: 'base-nidoran' },
  { name: 'Oddish', number: '58', release: 'Jungle', year: '1999', key: 'jungle-oddish' },
];
const EMPTY = { raw: { records: [] }, graded: [], meta: { total_records: 0 } };
const first = (f: Fixture) => ({ id: `synthetic-first-${f.key}`, name: '1st Edition' });
const shadowless = (f: Fixture) => ({ id: `synthetic-shadowless-${f.key}`, name: 'Shadowless' });
const card = (f: Fixture) => ({ id: `synthetic-card-${f.key}`, name: f.name,
  number: f.number, releaseName: f.release, releaseYear: f.year, language: 'en' });
function target(f = fixtures[0], patch: Row = {}, top: Partial<CardsightLookupInput> = {}): CardsightLookupInput {
  return { title: `${f.year} Pokemon ${f.name} ${f.release} 1st Edition Ungraded`, category: 'pokemon',
    itemDetails: JSON.stringify({ cardName: f.name, cardNumber: f.number, setName: f.release,
      year: f.year, language: 'English', cardType: 'Regular', finish: 'Normal',
      editionEra: '1st Edition', isGraded: 'no', ...patch }), ...top };
}
function record(f: Fixture, key: string, patch: Row = {}): Row {
  return { title: `${f.year} Pokemon ${f.name} ${f.release} #${f.number} Ungraded`,
    price: 12.5, currency: 'USD', date: '2026-11-16', listing_type: 'fixed', source: 'synthetic-market',
    url: `https://synthetic.invalid/listings/${f.key}/${key}`,
    image_url: `https://synthetic.invalid/images/${f.key}/${key}.jpg`, ...patch };
}
function askingRows(f: Fixture): Row[] {
  return [record(f, 'base-a'), record(f, 'base-b', { date: '2026-11-17' }),
    record(f, 'base-c', { date: '2026-11-18' }), record(f, 'shadowless', {
      title: `${f.year} Pokemon ${f.name} ${f.release} #${f.number} Shadowless Ungraded`,
      parallel_id: shadowless(f).id, parallel_name: shadowless(f).name, date: '2026-11-19',
    })];
}
const pricingBody = (records: Row[]) => ({ raw: { records }, graded: [], meta: { total_records: records.length } });
type Reply = { body?: unknown; status?: number; text?: string; error?: string };
type ProviderOptions = {
  f?: Fixture; catalog?: Reply; detail?: Reply; primary?: Reply; discovery?: Reply;
  marketplace?: Reply; marketplaceExact?: Reply; gradeId?: string;
};
function response(reply: Reply): Response {
  if (reply.error) throw new Error(reply.error);
  if (reply.text !== undefined) return new Response(reply.text, { status: reply.status ?? 200 });
  return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
}
function provider(options: ProviderOptions = {}) {
  const f = options.f ?? fixtures[0];
  const c = card(f), d = { ...c, parallels: [first(f), shadowless(f)] };
  const captured = options.discovery ?? { body: pricingBody(askingRows(f)) };
  const market = options.marketplace ?? { body: options.gradeId ? {
    raw: { records: [] }, graded: [{ company_name: 'PSA', grades: [
      { grade_value: '9', grade_id: options.gradeId, count: 0, records: [] },
    ] }], meta: { total_records: 0 },
  } : EMPTY };
  const requests: URL[] = [], unexpected: string[] = [];
  vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-printing-discovery-key');
  const fetcher = vi.fn(async (value: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(value)); requests.push(u);
    if (u.origin !== 'https://api.cardsight.ai' || (init?.method ?? 'GET') !== 'GET'
      || new Headers(init?.headers).get('X-API-Key') !== 'synthetic-printing-discovery-key') {
      unexpected.push(`Unexpected HTTP contract: ${u}`);
    }
    if (u.pathname === '/v1/catalog/cards') return response(options.catalog ?? {
      body: { cards: [c], total_count: 1, take: 5, skip: 0 },
    });
    if (u.pathname === `/v1/catalog/cards/${c.id}`) return response(options.detail ?? { body: d });
    if (u.pathname === `/v1/marketplace/${c.id}`) return response(
      u.searchParams.has('grade_id') ? options.marketplaceExact ?? market : market);
    if (u.pathname === `/v1/pricing/${c.id}`) return response(
      u.searchParams.has('parallel_id') ? options.primary ?? { body: EMPTY } : captured);
    if (u.pathname === `/v1/pricing/${c.id}/timeseries`) return Response.json({ points: [] });
    if (u.pathname === `/v1/population/card/${c.id}`) return Response.json({ total_population: 0, parallels: [] });
    unexpected.push(`Unexpected endpoint: ${u}`);
    return Response.json({ message: 'Unexpected synthetic endpoint' }, { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);
  return { f, requests, unexpected, fetcher, discoveryBody: captured.body, primaryBody: options.primary?.body ?? EMPTY };
}
type Harness = ReturnType<typeof provider>;
type Result = Awaited<ReturnType<typeof lookupCardsightAi>>;
const pricingRequests = (h: Harness) => h.requests.filter(u => u.pathname === `/v1/pricing/${card(h.f).id}`);
const discoveryRequests = (h: Harness) => pricingRequests(h).filter(u => !u.searchParams.has('parallel_id'));
function expectAcquisition(h: Harness, discoveries: number, graded = false) {
  expect(h.unexpected).toEqual([]);
  expect(h.requests.filter(u => u.pathname === '/v1/catalog/cards')).toHaveLength(1);
  expect(h.requests.filter(u => u.pathname.startsWith('/v1/catalog/cards/'))).toHaveLength(1);
  expect(h.requests.filter(u => u.pathname === `/v1/marketplace/${card(h.f).id}`)).toHaveLength(graded ? 2 : 1);
  expect(pricingRequests(h)).toHaveLength(1 + discoveries);
  expect(discoveryRequests(h)).toHaveLength(discoveries);
  expect(h.requests.filter(u => u.pathname.endsWith('/timeseries'))).toHaveLength(1);
  expect(h.requests.filter(u => u.pathname.startsWith('/v1/population/card/'))).toHaveLength(1);
  expect(h.requests).toHaveLength((graded ? 7 : 6) + discoveries);
  const exact = pricingRequests(h).find(u => u.searchParams.has('parallel_id'))!;
  expect(exact.searchParams.get('parallel_id')).toBe(first(h.f).id);
  for (const u of h.requests.filter(u => u.pathname.includes('/marketplace/') || u.pathname.endsWith('/timeseries'))) {
    expect(u.searchParams.get('parallel_id')).toBe(first(h.f).id);
  }
  if (discoveries) {
    const broadened = discoveryRequests(h)[0];
    const retained = Object.fromEntries(exact.searchParams); delete retained.parallel_id;
    expect(Object.fromEntries(broadened.searchParams)).toEqual(retained);
    expect(Object.fromEntries(broadened.searchParams)).toMatchObject({ period: '90d', listing_type: 'both', limit: '500' });
    expect(broadened.pathname).toBe(exact.pathname);
  }
}
function expectReceipt(result: Result, h: Harness, status: number, body: unknown) {
  // Persist primary and discovery observations separately; never merge bodies.
  expect((result.raw as Row).pricing).toEqual(h.primaryBody);
  expect((result.raw as Row).pricingDiscovery).toEqual(body);
  const diagnostics = result.diagnostics as Row | undefined;
  expect(diagnostics?.pricingDiscoveryStatus).toBe(status);
  const query = diagnostics?.pricingDiscoveryQuery;
  expect(typeof query).toBe('string');
  const sent = discoveryRequests(h)[0];
  const receipt = new URL(String(query), 'https://api.cardsight.ai/v1/');
  expect(receipt.pathname.replace(/^\/v1/, '')).toBe(sent.pathname.replace(/^\/v1/, ''));
  expect(Object.fromEntries(receipt.searchParams)).toEqual(Object.fromEntries(sent.searchParams));
}
function expectNoDiscovery(h: Harness) {
  expect(h.unexpected).toEqual([]);
  expect(discoveryRequests(h)).toEqual([]);
  expect(h.requests.every(u => u.pathname.startsWith('/v1/catalog/') || u.searchParams.has('parallel_id')
    || u.pathname.startsWith('/v1/population/card/'))).toBe(true);
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Actual Cardsight Pokémon bounded printing discovery', () => {
  it.each(fixtures)('discovers four distinct original asks for $release / $name using the returned card ID', async f => {
    const rows = askingRows(f), body = pricingBody(rows), h = provider({ f, discovery: { body } });
    const input = target(f), before = JSON.stringify({ input, body });
    const result = await lookupCardsightAi(input);
    expectAcquisition(h, 1);
    expectReceipt(result, h, 200, body);
    expect(result.selected?.card.id).toBe(card(f).id);
    expect(result.parallel).toEqual({ ...first(f), status: 'exact' });
    expect(result.sales).toHaveLength(4);
    expect(new Set(result.sales.map(row => row.url)).size).toBe(4);
    expect(result.sales.map(row => row.price)).toEqual([12.5, 12.5, 12.5, 12.5]);
    for (const original of rows) {
      const retained = result.sales.find(row => row.url === original.url);
      expect(retained).toMatchObject({ ...original, imageUrl: original.image_url,
        date: original.date, title: original.title, price: original.price, cardsightGradePartition: 'raw' });
      expect((retained as Row).edition).toBeUndefined();
      expect((retained as Row).editionEra).toBeUndefined();
      expect((retained as Row).printing).toBeUndefined();
      expect((retained as Row).finish).toBeUndefined();
    }
    expect(result.sales.filter(row => row.parallelName === null)).toHaveLength(3);
    expect(result.sales.find(row => row.parallelName === 'Shadowless')).toMatchObject({
      parallelId: shadowless(f).id, parallel_id: shadowless(f).id, parallel_name: 'Shadowless',
    });
    expect(JSON.stringify({ input, body })).toBe(before);
    expect(result.activeListings).toEqual([]);
  });
  it('permits genuinely empty explicit raw/graded arrays when optional meta is absent', async () => {
    const h = provider({ primary: { body: { raw: { records: [] }, graded: [] } } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expectReceipt(result, h, 200, h.discoveryBody);
    expect(result.sales).toHaveLength(4);
  });
  it('permits a search-link-only exact marketplace without treating its link as a priced comparable', async () => {
    const link = { title: 'Search synthetic marketplace', url: 'https://synthetic.invalid/search/base-nidoran', listing_type: 'search' };
    const h = provider({ marketplace: { body: { raw: { records: [link] }, graded: [] } } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expect(result.sales).toHaveLength(4);
    expect(result.sales.some(row => row.url === link.url)).toBe(false);
    expect((result.raw as Row).marketplace).toEqual({ raw: { records: [link] }, graded: [] });
  });
  it('keeps discovered fixed-price records as unapproved asking context, not completed valuations', async () => {
    const h = provider(), result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expect(result.sales).toHaveLength(4);
    for (const row of result.sales) {
      expect(row).toMatchObject({ completed: false, saleStatus: 'active', listingType: 'fixed',
        priceBasis: 'unknown', buyerPremium: 'unknown' });
      expect(row.priceSemantics).toMatch(/ask|context/i);
      expect((row as Row).valuationEligible).not.toBe(true);
      expect((row as Row).identityApproved).not.toBe(true);
      expect((row as Row).currentMarketContextApproved).not.toBe(true);
    }
  });
  it('retains missing/opposing printing auction originals with independent market-use holds', async () => {
    const f = fixtures[0], rows = [record(f, 'auction-base', { listing_type: 'auction' }),
      record(f, 'auction-shadowless', { listing_type: 'auction', parallel_id: shadowless(f).id,
        parallel_name: 'Shadowless', title: `${f.name} Shadowless #${f.number} Ungraded` })];
    const h = provider({ discovery: { body: pricingBody(rows) } }), result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expect(result.sales).toHaveLength(2);
    for (const original of rows) {
      const row = result.sales.find(value => value.url === original.url)!;
      expect(row).toMatchObject({ ...original, completed: true, saleStatus: 'completed', valuationEligible: false });
      expect(row.marketUseHoldReasons.length).toBeGreaterThan(0);
      expect(row.marketUseHoldReasons.join(' ')).toMatch(/print|parallel|edition/i);
      expect((row as Row).editionEra).toBeUndefined();
    }
    expect(result.parallel).toEqual({ ...first(f), status: 'exact' });
  });
  it('uses the ordinary selected-grade pipeline and retains a resolved grade_id on the extra request', async () => {
    const f = fixtures[1], gradeId = `synthetic-psa-nine-${f.key}`;
    const exact = record(f, 'psa-nine', { title: `${f.name} #${f.number} PSA 9`, parallel_id: first(f).id, parallel_name: '1st Edition' });
    const body = { raw: { records: [record(f, 'raw-context')] }, graded: [
      { company_name: 'PSA', grades: [{ grade_value: '9', grade_id: gradeId, count: 1, records: [exact] },
        { grade_value: '8', grade_id: 'synthetic-psa-eight', count: 1, records: [record(f, 'other-grade')] }] },
      { company_name: 'BGS', grades: [{ grade_value: '9', grade_id: 'synthetic-bgs-nine', count: 1, records: [record(f, 'other-company')] }] },
    ], meta: { total_records: 4 } };
    const h = provider({ f, gradeId, discovery: { body } });
    const result = await lookupCardsightAi(target(f, { isGraded: 'yes' }, {
      title: `${f.year} Pokemon ${f.name} ${f.release} 1st Edition PSA 9`, grade: '9.00', certificationCompany: 'PSA',
    }));
    expectAcquisition(h, 1, true); expectReceipt(result, h, 200, body);
    expect(discoveryRequests(h)[0].searchParams.get('grade_id')).toBe(gradeId);
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ ...exact, certificationCompany: 'PSA', grade: '9', gradeId,
      cardsightGradePartition: 'exact' });
    const context = 'pricingContext' in result ? result.pricingContext : [];
    expect(context).toHaveLength(3);
    for (const row of context ?? []) {
      expect(row).toMatchObject({ valuationEligible: false });
      expect(row.marketUseHoldReasons.length).toBeGreaterThan(0);
    }
  });
});

describe('No printing discovery for nonempty, failed or invalid primary acquisition', () => {
  const f = fixtures[0];
  it.each([
    { name: 'a priced primary record', reply: { body: pricingBody([record(f, 'primary')]) } },
    { name: 'an unpriced primary record', reply: { body: { raw: { records: [{ title: 'Rejected unpriced original' }] }, graded: [] } } },
    { name: 'a rejected empty-object primary record', reply: { body: { raw: { records: [{}] }, graded: [] } } },
    { name: 'a rejected null primary record', reply: { body: { raw: { records: [null] }, graded: [] } } },
    { name: 'missing raw group', reply: { body: { graded: [] } } },
    { name: 'missing graded group', reply: { body: { raw: { records: [] } } } },
    { name: 'malformed raw records', reply: { body: { raw: { records: {} }, graded: [] } } },
    { name: 'malformed graded groups', reply: { body: { raw: { records: [] }, graded: {} } } },
    { name: 'an incomplete grade group', reply: { body: { raw: { records: [] }, graded: [{ company_name: 'PSA', grades: [{ grade_value: '9', count: 0 }] }] } } },
    { name: 'a mismatching group count', reply: { body: { raw: { records: [], count: 1 }, graded: [], meta: { total_records: 0 } } } },
    { name: 'a mismatching aggregate total', reply: { body: { raw: { records: [] }, graded: [], meta: { total_records: 1 } } } },
    { name: 'HTTP failure', reply: { status: 503, body: { message: 'Synthetic pricing unavailable' } } },
    { name: 'malformed successful JSON', reply: { text: '{synthetic-invalid-json' } },
  ] satisfies Array<{ name: string; reply: Reply }>)('does not reinterpret $name as successful empty', async ({ reply }) => {
    const h = provider({ primary: reply });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 0); expectNoDiscovery(h);
    expect((result.raw as Row).pricingDiscovery ?? null).toBeNull();
    expect(result.sales.some(row => String(row.url).includes('/base-a'))).toBe(false);
    if (reply.body !== undefined) expect((result.raw as Row).pricing).toEqual(reply.body);
  });
  it('does not broaden when an exact marketplace listing is priced', async () => {
    const body = pricingBody([record(f, 'exact-live', { parallel_id: first(f).id, parallel_name: '1st Edition' })]);
    const h = provider({ marketplace: { body } }), result = await lookupCardsightAi(target());
    expectAcquisition(h, 0); expectNoDiscovery(h); expect(result.sales).toEqual([]);
    expect(result.activeListings).toHaveLength(1);
  });
  it('does not treat failed exact marketplace acquisition as confirmed absence', async () => {
    const h = provider({ marketplace: { status: 503, body: { message: 'Synthetic marketplace unavailable' } } });
    await lookupCardsightAi(target()); expectAcquisition(h, 0); expectNoDiscovery(h);
  });
});

describe('Identity, detail, parallel and grading gates still own acquisition', () => {
  const f = fixtures[0], c = card(f);
  it.each([
    { name: 'ambiguous catalog IDs', options: { catalog: { body: { cards: [c, { ...c, id: 'synthetic-other-catalog-id' }], total_count: 2, skip: 0 } } }, calls: 1 },
    { name: 'incomplete catalog population', options: { catalog: { body: { cards: [c], total_count: 2, skip: 0 } } }, calls: 1 },
    { name: 'opposing detail identity', options: { detail: { body: { ...c, number: '56', parallels: [first(f)] } } }, calls: 2 },
    { name: 'failed detail', options: { detail: { status: 503, body: { message: 'Synthetic detail unavailable' } } }, calls: 2 },
    { name: 'ambiguous exact printing', options: { detail: { body: { ...c, parallels: [first(f), { ...first(f), id: 'synthetic-ambiguous-first' }] } } }, calls: 2 },
    { name: 'unresolved edition', options: {}, patch: { editionEra: 'Unlimited' }, calls: 2 },
    { name: 'incomplete grading', options: {}, patch: { isGraded: 'yes' }, top: { grade: '9', certificationCompany: null }, calls: 2 },
    { name: 'conflicting grading', options: {}, patch: { isGraded: 'no' }, top: { grade: '9', certificationCompany: 'PSA' }, calls: 2 },
  ] satisfies Array<{ name: string; options: ProviderOptions; patch?: Row; top?: Partial<CardsightLookupInput>; calls: number }>) (
    'never discovers through $name', async ({ options, patch, top, calls }) => {
      const h = provider(options), result = await lookupCardsightAi(target(f, patch, top));
      expectNoDiscovery(h); expect(h.requests).toHaveLength(calls);
      expect(h.requests.every(u => u.pathname.startsWith('/v1/catalog/cards'))).toBe(true);
      expect(result.sales).toEqual([]); expect(result.status).not.toBe('success');
    });
});

describe('Bounded discovery response controls and category isolation', () => {
  it.each([
    { name: 'successful empty', reply: { body: EMPTY }, status: 200, retained: EMPTY },
    { name: 'HTTP failure', reply: { status: 503, body: { message: 'Synthetic discovery unavailable' } }, status: 503, retained: { message: 'Synthetic discovery unavailable' } },
    { name: 'malformed JSON', reply: { text: '{synthetic-invalid-json' }, status: 200, retained: null },
    { name: 'malformed records', reply: { body: { raw: { records: {} }, graded: [] } }, status: 200, retained: { raw: { records: {} }, graded: [] } },
    { name: 'incomplete count', reply: { body: { raw: { records: [] }, graded: [], meta: { total_records: 1 } } }, status: 200, retained: { raw: { records: [] }, graded: [], meta: { total_records: 1 } } },
  ] satisfies Array<{ name: string; reply: Reply; status: number; retained: unknown }>) (
    'records $name once without retrying or fabricating records', async ({ reply, status, retained }) => {
      const h = provider({ discovery: reply }), result = await lookupCardsightAi(target());
      expectAcquisition(h, 1); expectReceipt(result, h, status, retained);
      expect(result.sales).toEqual([]); expect(result.parallel).toEqual({ ...first(h.f), status: 'exact' });
    });
  it('rejects an over-cap discovery body without raising the existing 500-record acquisition bound', async () => {
    const f = fixtures[0], rows = Array.from({ length: 501 }, (_, i) => record(f, `overcap-${i}`));
    const body = pricingBody(rows), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expectReceipt(result, h, 200, body);
    expect(discoveryRequests(h)[0].searchParams.get('limit')).toBe('500');
    expect(result.sales).toEqual([]);
  });
  it('leaves successful-empty Sports Cards acquisition exact without Pokémon printing discovery', async () => {
    const f: Fixture = { name: 'Synthetic Batter', number: '7', release: 'Synthetic Sports Set', year: '1989', key: 'sports-batter' };
    const h = provider({ f });
    const result = await lookupCardsightAi({ title: '1989 Synthetic Batter 1st Edition Ungraded', category: 'sports_cards',
      itemDetails: JSON.stringify({ player: f.name, setName: f.release, cardNumber: f.number, year: f.year,
        variant: '1st Edition' }) });
    expectAcquisition(h, 0); expectNoDiscovery(h);
    expect(result.sales).toEqual([]); expect(result.parallel).toEqual({ ...first(f), status: 'exact' });
    expect((result.raw as Row).pricingDiscovery ?? null).toBeNull();
  });
});

// Review regressions below intentionally retain all original adapter assertions.
describe('Review-confirmed Pokémon printing discovery adapter regressions', () => {
  const f = fixtures[0], c = card(f);
  const matchingContext = () => ({
    id: c.id, card_id: c.id, name: c.name, number: c.number,
    release_name: f.release, releaseName: f.release,
    release_year: f.year, releaseYear: f.year, language: 'en',
    set: { release: f.release, year: f.year },
  });
  const opposingContexts: Array<{ field: string; patch: Row }> = [
    { field: 'id', patch: { id: 'synthetic-opposing-card-id' } },
    { field: 'card_id', patch: { card_id: 'synthetic-opposing-card-id' } },
    { field: 'name', patch: { name: 'Synthetic Opposing Pokémon' } },
    { field: 'number', patch: { number: '56' } },
    { field: 'release_name', patch: { release_name: 'Synthetic Opposing Release' } },
    { field: 'releaseName', patch: { releaseName: 'Synthetic Opposing Release' } },
    { field: 'set.release', patch: { set: { release: 'Synthetic Opposing Release', year: f.year } } },
    { field: 'set.year', patch: { set: { release: f.release, year: '2001' } } },
    { field: 'release_year', patch: { release_year: '2001' } },
    { field: 'releaseYear', patch: { releaseYear: '2001' } },
    { field: 'language', patch: { language: 'Japanese' } },
  ];
  function expectValidation(result: Result, status: 'valid' | 'invalid' | 'unavailable') {
    const diagnostics = result.diagnostics as Row | undefined;
    // Soft checks expose suppression, outcome and receipt regressions together.
    expect.soft(diagnostics?.pricingDiscoveryValidationStatus).toBe(status);
    const failures = diagnostics?.pricingDiscoveryValidationFailures;
    expect.soft(Array.isArray(failures)).toBe(true);
    if (Array.isArray(failures)) {
      if (status === 'valid') expect.soft(failures).toEqual([]);
      else expect.soft(failures.length).toBeGreaterThan(0);
    }
    expect.soft(result.status).toBe(status === 'valid' ? 'success' : 'partial');
  }
  function expectRejectedDiscovery(result: Result, h: Harness, body: unknown,
    status: number, validation: 'invalid' | 'unavailable') {
    expectAcquisition(h, 1);
    expectReceipt(result, h, status, body);
    expect.soft(result.sales).toEqual([]);
    expect.soft('pricingContext' in result ? result.pricingContext : []).toEqual([]);
    expect.soft((result.diagnostics as Row | undefined)?.pricingDiscoveryRecords).toBe(0);
    expect.soft(result.parallel).toEqual({ ...first(f), status: 'exact' });
    expectValidation(result, validation);
  }
  it.each([
    { shape: 'card_id with nested set.release/year', context: { card_id: c.id, set: { release: f.release, year: f.year } } },
    { shape: 'id/name/number/release_name/release_year', context: {
      id: c.id, name: c.name, number: c.number, release_name: f.release, release_year: f.year,
    } },
  ])('accepts matching discovery payload.card using $shape', async ({ context }) => {
    const rows = askingRows(f), body = { ...pricingBody(rows), card: context };
    const before = JSON.stringify(body), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expectReceipt(result, h, 200, body);
    expect.soft(result.sales).toHaveLength(4);
    expect.soft(result.sales.map(row => row.url)).toEqual(rows.map(row => row.url));
    expect.soft((result.diagnostics as Row | undefined)?.pricingDiscoveryRecords).toBe(4);
    expectValidation(result, 'valid');
    expect(JSON.stringify(body)).toBe(before);
  });
  it('supports missing discovery payload.card with a valid successful receipt', async () => {
    const body = pricingBody(askingRows(f)), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expectReceipt(result, h, 200, body);
    expect.soft(result.sales).toHaveLength(4); expectValidation(result, 'valid');
  });
  it.each(opposingContexts)('rejects every present opposing discovery payload.card.$field even when other aliases match', async ({ patch }) => {
    const body = { ...pricingBody(askingRows(f)), card: { ...matchingContext(), ...patch } };
    const before = JSON.stringify(body), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectRejectedDiscovery(result, h, body, 200, 'invalid');
    expect(JSON.stringify(body)).toBe(before);
  });
  it.each(opposingContexts)('does not send the extra GET for opposing primary payload.card.$field', async ({ patch }) => {
    const body = { ...EMPTY, card: { ...matchingContext(), ...patch } };
    const h = provider({ primary: { body } }), result = await lookupCardsightAi(target());
    expect.soft(discoveryRequests(h)).toHaveLength(0);
    expect.soft(pricingRequests(h)).toHaveLength(1);
    expect.soft((result.raw as Row).pricing).toEqual(body);
    expect.soft((result.raw as Row).pricingDiscovery ?? null).toBeNull();
    expect.soft((result.diagnostics as Row | undefined)?.pricingDiscoveryQuery ?? null).toBeNull();
    expect.soft(result.sales).toEqual([]);
    expectAcquisition(h, 0); expectNoDiscovery(h);
  });
  it.each([
    { shape: 'null', context: null },
    { shape: 'array', context: [matchingContext()] },
    { shape: 'scalar string', context: c.id },
    { shape: 'empty object', context: {} },
  ])('rejects malformed discovery payload.card $shape without discarding its raw receipt', async ({ context }) => {
    const body = { ...pricingBody(askingRows(f)), card: context };
    const h = provider({ discovery: { body } }), result = await lookupCardsightAi(target());
    expectRejectedDiscovery(result, h, body, 200, 'invalid');
  });

  const malformedDeclarations: Array<{ field: 'company_name' | 'grade_value'; shape: string; value: unknown; omitted?: boolean }> = [
    { field: 'company_name', shape: 'object', value: { name: 'PSA' } },
    { field: 'company_name', shape: 'nonempty array', value: ['PSA'] },
    { field: 'company_name', shape: 'empty array', value: [] },
    { field: 'company_name', shape: 'null', value: null },
    { field: 'company_name', shape: 'missing', value: undefined, omitted: true },
    { field: 'company_name', shape: 'empty string', value: '' },
    { field: 'company_name', shape: 'whitespace', value: '   ' },
    { field: 'grade_value', shape: 'object', value: { grade: '9' } },
    { field: 'grade_value', shape: 'nonempty array', value: ['9'] },
    { field: 'grade_value', shape: 'empty array', value: [] },
    { field: 'grade_value', shape: 'null', value: null },
    { field: 'grade_value', shape: 'missing', value: undefined, omitted: true },
    { field: 'grade_value', shape: 'empty string', value: '' },
    { field: 'grade_value', shape: 'whitespace', value: '   ' },
  ];
  function malformedGradeBody(declaration: typeof malformedDeclarations[number], populated = false) {
    const group: Row = { company_name: 'PSA' };
    const grade: Row = { grade_value: '9', count: populated ? 1 : 0,
      records: populated ? [record(f, 'malformed-grade')] : [] };
    const owner = declaration.field === 'company_name' ? group : grade;
    if (declaration.omitted) delete owner[declaration.field];
    else owner[declaration.field] = declaration.value;
    return { raw: { records: [] }, graded: [{ ...group, grades: [grade] }],
      meta: { total_records: populated ? 1 : 0 } };
  }
  it.each(malformedDeclarations)('does not broaden an empty primary grade partition with $field supplied as $shape', async declaration => {
    const body = malformedGradeBody(declaration), h = provider({ primary: { body } });
    const result = await lookupCardsightAi(target());
    expect.soft(discoveryRequests(h)).toHaveLength(0);
    expect.soft((result.raw as Row).pricing).toEqual(body);
    expect.soft((result.raw as Row).pricingDiscovery ?? null).toBeNull();
    expect.soft(result.sales).toEqual([]);
    expectAcquisition(h, 0); expectNoDiscovery(h);
  });
  it.each(malformedDeclarations)('rejects an empty discovery grade partition with $field supplied as $shape', async declaration => {
    const body = malformedGradeBody(declaration), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectRejectedDiscovery(result, h, body, 200, 'invalid');
  });
  it.each(malformedDeclarations)('rejects a populated discovery grade partition with $field supplied as $shape independently of records count', async declaration => {
    const body = malformedGradeBody(declaration, true), h = provider({ discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectRejectedDiscovery(result, h, body, 200, 'invalid');
  });
  it.each(['9', 9])('permits a genuine scalar PSA %s empty grade group as primary and valid-empty discovery', async grade => {
    const body = { raw: { records: [] }, graded: [{ company_name: 'PSA', grades: [
      { grade_value: grade, count: 0, records: [] },
    ] }], meta: { total_records: 0 } };
    const h = provider({ primary: { body }, discovery: { body } });
    const result = await lookupCardsightAi(target());
    expectAcquisition(h, 1); expectReceipt(result, h, 200, body);
    expect.soft(result.sales).toEqual([]);
    expect.soft((result.diagnostics as Row | undefined)?.pricingDiscoveryRecords).toBe(0);
    expectValidation(result, 'valid');
  });
  it.each([
    { name: 'valid empty response', reply: { body: EMPTY }, status: 200, body: EMPTY, validation: 'valid' },
    { name: 'HTTP failure retaining its provider body', reply: { status: 503, body: { message: 'Synthetic review discovery unavailable' } },
      status: 503, body: { message: 'Synthetic review discovery unavailable' }, validation: 'unavailable' },
    { name: 'transport failure', reply: { error: 'Synthetic review discovery transport failure' },
      status: 0, body: null, validation: 'unavailable' },
    { name: 'malformed successful JSON', reply: { text: '{synthetic-review-invalid-json' },
      status: 200, body: null, validation: 'invalid' },
    { name: 'malformed record population', reply: { body: { raw: { records: {} }, graded: [] } },
      status: 200, body: { raw: { records: {} }, graded: [] }, validation: 'invalid' },
    { name: 'contradictory record total', reply: { body: { raw: { records: [] }, graded: [], meta: { total_records: 1 } } },
      status: 200, body: { raw: { records: [] }, graded: [], meta: { total_records: 1 } }, validation: 'invalid' },
  ] satisfies Array<{ name: string; reply: Reply; status: number; body: unknown; validation: 'valid' | 'invalid' | 'unavailable' }>) (
    'distinguishes $name with actual raw/body/query/status and validation diagnostics', async ({ reply, status, body, validation }) => {
      const h = provider({ discovery: reply }), result = await lookupCardsightAi(target());
      expectAcquisition(h, 1); expectReceipt(result, h, status, body);
      expect.soft(result.sales).toEqual([]);
      expect.soft((result.diagnostics as Row | undefined)?.pricingDiscoveryRecords).toBe(0);
      expectValidation(result, validation);
      if (reply.error) expect.soft(result.messages.join(' ')).toContain(reply.error);
    });
});
