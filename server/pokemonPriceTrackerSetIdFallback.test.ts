import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPokemonPriceTrackerQuery, lookupPokemonPriceTracker, rankPokemonPriceTrackerCandidates } from './pokemonPriceTracker';

type Row = Record<string, any>;
const ORIGIN = 'https://www.pokemonpricetracker.com';
const KEY = 'offline-named-set-fallback-key';
const CARD: Row = { id: '1234567890abcdef12345678', tcgPlayerId: '765432', setId: 8765,
  name: 'Eevee VMAX', cardNumber: '055/090', setName: 'Twilight Vale', cardType: 'Pokemon',
  prices: { primaryPrinting: 'Holofoil' } };
const SET: Row = { id: 'abcdef1234567890abcdef12', tcgPlayerNumericId: 8765, tcgPlayerId: 'twilight-vale',
  name: 'Twilight Vale', series: 'Other', releaseDate: '2021-02-19T00:00:00.000Z' };
const SUMMARY = { count: 12, averagePrice: 110, medianPrice: 100, minPrice: 80, maxPrice: 140 };
const TARGET = { title: '2021 Eevee VMAX 055/090 Holofoil English PSA 10', category: 'pokemon',
  grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ cardName: 'Eevee',
    cardNumber: '055', cardType: 'VMAX', setName: 'Twilight Vale', finish: 'Holofoil',
    language: 'English', year: '2021', isGraded: 'yes' }) };
const clone = <T>(value: T): T => structuredClone(value);
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: unknown[], metadata: Row = {}): Row => ({ data, metadata: {
  count: data.length, total: data.length, limit: 3, offset: 0, hasMore: false, language: 'english', ...metadata } });
const flight = (query: string, cards: Row[] = [], totalPages = 0, language = 'english') =>
  `<html><script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify(['$', 'div', null, {
    pokemonCards: cards, searchName: query, language, currentPage: 1, totalPages }])}\n`])})</script></html>`;
const publicCard = (card: Row = CARD): Row => ({ id: String(card.tcgPlayerId), name: card.name,
  number: card.cardNumber, set: { id: String(card.setId), name: card.setName }, language: 'english' });
let target = clone(TARGET), primary: Row, nameFallback: Row, sets: Row, scoped: Row, detail: Row;
let publicHtml: string, setStatus: number, scopedStatus: number, detailStatus: number, publicStatus: number;
let requests: Array<{ path: string; params: Row; headers: Headers; init: RequestInit }>;
let external: ReturnType<typeof vi.fn>;

beforeEach(() => {
  target = clone(TARGET);
  primary = catalog([clone(CARD), { ...clone(CARD), tcgPlayerId: '765433', cardNumber: '056/090' },
    { ...clone(CARD), tcgPlayerId: '765434', cardNumber: '057/090' }], { total: 241, hasMore: true });
  nameFallback = catalog([]);
  sets = catalog([clone(SET)]);
  scoped = catalog([clone(CARD)]);
  detail = { data: { ...clone(CARD), ebay: { salesByGrade: { psa10: clone(SUMMARY) } } }, metadata: { language: 'english' } };
  publicHtml = flight('Eevee 055');
  setStatus = scopedStatus = detailStatus = publicStatus = 200;
  requests = [];
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', KEY);
  vi.stubEnv('NODE_ENV', 'test');
  // Mock external HTTP only: real transport validation, parsing, identity, detail,
  // receipts and sales projection all execute. No route/DB/model boundary exists here.
  external = vi.fn(async (href: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(href));
    expect(url.origin).toBe(ORIGIN);
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers), params = Object.fromEntries(url.searchParams);
    requests.push({ path: url.pathname, params, headers, init });
    if (url.pathname === '/pokemon-prices') {
      expect(headers.has('Authorization')).toBe(false);
      expect(init.redirect).toBe('error');
      return new Response(publicHtml, { status: publicStatus });
    }
    expect(headers.get('Authorization')).toBe(`Bearer ${KEY}`);
    if (url.pathname === '/api/v2/cards') {
      expect(params.limit).toBe('3');
      if (params.setId) return Response.json(scoped, { status: scopedStatus, headers: { 'x-api-calls-consumed': '3' } });
      return Response.json(params.set ? nameFallback : primary);
    }
    if (url.pathname === '/api/v2/sets') {
      expect(params.limit).toBe('3');
      return Response.json(sets, { status: setStatus, headers: { 'x-api-calls-consumed': '1' } });
    }
    if (url.pathname.startsWith('/api/v2/cards/')) return Response.json(detail, { status: detailStatus });
    if (url.pathname === '/api/v2/population') return Response.json({ message: 'Business plan required' }, { status: 403 });
    throw new Error(`Unconfigured offline HTTP request: ${url.pathname}`);
  });
  vi.stubGlobal('fetch', external);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const paths = () => requests.map(row => row.path);
const scopedRequests = () => requests.filter(row => row.path === '/api/v2/cards' && row.params.setId);
const setRequests = () => requests.filter(row => row.path === '/api/v2/sets');
async function lookup(): Promise<Row> {
  const originals = JSON.stringify({ target, primary, nameFallback, sets, scoped, detail });
  const result = await lookupPokemonPriceTracker(target);
  expect(JSON.stringify({ target, primary, nameFallback, sets, scoped, detail })).toBe(originals);
  expect(JSON.stringify(result)).not.toContain(KEY);
  expect(result.sales).toEqual([]);
  expect(result.context).toEqual([]);
  return result;
}
function unresolved(result: Row) {
  expect(result.status).not.toBe('success');
  expect(result.status).not.toBe('not_found');
  expect(result.selected).toBeNull();
  expect(result.detail).toBeNull();
  expect(result.gradeReference?.summary).toBeUndefined();
  expect(paths().some(path => path.startsWith('/api/v2/cards/'))).toBe(false);
}
function receipt(result: Row) {
  expect(result.discovery.namedSetFallback).toHaveLength(1);
  return result.discovery.namedSetFallback[0];
}

describe('bounded independently verified named-set-ID fallback', () => {
  it('resolves a truncated primary even though it already contains exactIdentity, without treating public zero pages as success', async () => {
    expect(rankPokemonPriceTrackerCandidates(target, primary.data)[0].exactIdentity).toBe(true);
    const result = await lookup();
    expect(result.status, result.messages.join(' ')).toBe('success');
    expect(result.selected.card).toEqual(CARD);
    expect(result.detail).toEqual(detail.data);
    expect(result.gradeReference).toMatchObject({ key: 'psa10', summary: SUMMARY });
    expect(result.discovery).toMatchObject({ complete: true, apiPopulationIncomplete: true,
      publicSearch: { complete: false, error: expect.any(String), raw: { totalPages: 0 } } });
    expect(receipt(result)).toMatchObject({ setId: '8765', setName: 'Twilight Vale', complete: true,
      set: { query: { search: 'Twilight Vale', language: 'english', limit: '3' }, status: 200, error: null, raw: sets,
        audit: { apiCallsConsumed: '1' } },
      cards: { query: { setId: '8765', search: 'Eevee', language: 'english', limit: '3' }, status: 200, error: null, raw: scoped,
        audit: { apiCallsConsumed: '3' } } });
    expect(result.raw.search).toEqual(primary);
    expect(result.candidates.map((row: Row) => row.card)).toEqual(expect.arrayContaining([...primary.data, ...scoped.data]));
    expect(paths()).toEqual(['/api/v2/cards', '/pokemon-prices', '/api/v2/sets', '/api/v2/cards', '/api/v2/cards/765432', '/api/v2/population']);
    expect(result.messages.join(' ')).toMatch(/named.set.ID/i);
    expect(result.messages.some((message: string) => /complete bounded public|public.+resolved/i.test(message))).toBe(false);
    expect(result.messages.join(' ')).toMatch(/public.*incomplete|Public catalog results are incomplete/i);
  });

  it('generalizes the captured Charizard SV107 diagnostic without embedding provider IDs in the algorithm', async () => {
    const card = { ...clone(CARD), tcgPlayerId: '232496', setId: 2781, name: 'Charizard VMAX',
      cardNumber: 'SV107/SV122', setName: 'Shining Fates: Shiny Vault' };
    target = { ...target, title: '2021 Charizard VMAX SV107/SV122 English PSA 10', itemDetails: JSON.stringify({
      cardName: 'Charizard', cardNumber: 'SV107', cardType: 'VMAX', setName: 'Shining Fates',
      finish: 'Holofoil', editionEra: 'Sword & Shield', language: 'English', year: '2021' }) };
    primary = catalog([card, { ...card, tcgPlayerId: '232497', cardNumber: 'SV108/SV122' },
      { ...card, tcgPlayerId: '232498', cardNumber: 'SV109/SV122' }], { total: 241, hasMore: true });
    sets = catalog([{ ...SET, tcgPlayerNumericId: 2781, name: card.setName }]);
    scoped = catalog([card]); detail = { data: card, metadata: { language: 'english' } };
    publicHtml = flight('Charizard SV107');
    const result = await lookup();
    expect(result.status).toBe('success');
    expect(result.selected.card.tcgPlayerId).toBe('232496');
    expect(scopedRequests()[0].params).toEqual({ setId: '2781', search: 'Charizard', language: 'english', limit: '3' });
    expect(receipt(result).set.raw.data[0].series).toBe('Other');
  });

  it('keeps a complete multiword first-paired discovery name and validates the full pair independently', async () => {
    const card = { ...clone(CARD), tcgPlayerId: '654321', name: 'Mr. Mime & Mime Jr. GX (Full Art)',
      cardNumber: '161/181', setId: 3333, setName: 'Team Up', prices: { primaryPrinting: 'Holofoil' } };
    target = { ...target, title: '2019 Mr. Mime & Mime Jr. GX Full Art 161/181 English PSA 10', itemDetails: JSON.stringify({
      cardName: 'Mr. Mime & Mime Jr.', cardNumber: '161', cardType: 'GX', finish: 'Full Art',
      setName: 'Team Up', language: 'English', year: '2019' }) };
    primary = catalog([card], { total: 9, hasMore: true }); scoped = catalog([card]);
    sets = catalog([{ ...SET, tcgPlayerNumericId: 3333, name: 'Team Up', releaseDate: '2019-02-01' }]);
    detail = { data: card, metadata: { language: 'english' } }; publicHtml = flight('Mr. Mime 161');
    const result = await lookup();
    expect(buildPokemonPriceTrackerQuery(target).identity).toMatchObject({ cardName: 'Mr. Mime & Mime Jr.', searchCardName: 'Mr. Mime' });
    expect(result.status, result.messages.join(' ')).toBe('success');
    expect(requests[0].params.search).toBe('Mr. Mime 161');
    expect(scopedRequests()[0].params.search).toBe('Mr. Mime');
    expect(result.selected.card.name).toBe(card.name);
  });

  it('uses total greater than count as explicit truncation even without hasMore', async () => {
    delete primary.metadata.hasMore;
    const result = await lookup();
    expect(result.status).toBe('success'); expect(receipt(result).complete).toBe(true);
  });
  it('does not perform named-set acquisition for a complete exact API population', async () => {
    primary = catalog([clone(CARD)]);
    expect((await lookup()).status).toBe('success');
    expect(setRequests()).toHaveLength(0); expect(scopedRequests()).toHaveLength(0);
  });
  it('does not infer explicit truncation solely from an unannotated cap-sized population', async () => {
    primary.metadata = {};
    unresolved(await lookup());
    expect(setRequests()).toHaveLength(0); expect(scopedRequests()).toHaveLength(0);
  });
  it('does not use name-and-set fallback failure as completed-empty or hide it with another discovery channel', async () => {
    primary.data = [{ ...clone(CARD), cardNumber: '056/090' }];
    external.mockImplementationOnce(async () => Response.json(primary))
      .mockImplementationOnce(async () => Response.json({ message: 'rate limited' }, { status: 429 }));
    const result = await lookup();
    unresolved(result); expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toContain('rate limited'); expect(setRequests()).toHaveLength(0);
  });
  it('preserves complete name-and-set fallback success and its original supplying population', async () => {
    primary = catalog([{ ...clone(CARD), tcgPlayerId: '765433', cardNumber: '056/090' }]); nameFallback = catalog([clone(CARD)]);
    const result = await lookup();
    expect(result.status).toBe('success'); expect(result.raw.search).toEqual({ primary, fallback: nameFallback });
    expect(requests[1].params).toEqual({ search: 'Eevee', language: 'english', limit: '3', set: 'Twilight Vale' });
    expect(setRequests()).toHaveLength(0);
  });
  it('preserves complete public fallback success and independent API detail without extra named-set card requests', async () => {
    primary = catalog([], { hasMore: true, total: 9 });
    publicHtml = flight('Eevee 055', [publicCard()], 1);
    // The existing public generic-series verification uses recognized set facts.
    sets = catalog([{ ...SET, series: 'Sword & Shield' }]);
    const result = await lookup();
    expect(result.status, result.messages.join(' ')).toBe('success');
    expect(result.discovery.publicSearch.complete).toBe(true);
    expect(scopedRequests()).toHaveLength(0); expect(setRequests()).toHaveLength(1);
    expect(result.messages.join(' ')).toMatch(/complete bounded public/i);
  });
  it('does not bypass a complete public population that omits an API-compatible ID', async () => {
    publicHtml = flight('Eevee 055', [], 1);
    unresolved(await lookup()); expect(scopedRequests()).toHaveLength(0);
  });

  it.each([
    ['missing rows', { data: undefined }], ['nonarray', { data: {} }], ['malformed member', { data: [null] }],
    ['empty', catalog([])], ['ambiguous IDs', catalog([SET, { ...SET, tcgPlayerNumericId: 9999 }])],
    ['duplicate rows', catalog([SET, SET])], ['truncated', catalog([SET], { hasMore: true, total: 2 })],
    ['over cap', catalog([SET, SET, SET, SET])], ['missing metadata', { data: [SET] }],
    ['missing language', { data: [SET], metadata: { count: 1, total: 1, hasMore: false } }],
    ['wrong response language', catalog([SET], { language: 'japanese' })],
    ['malformed response language', catalog([SET], { language: {} })],
    ['wrong count', catalog([SET], { count: 0 })], ['wrong total', catalog([SET], { total: 0 })],
    ['string count', catalog([SET], { count: '1' })], ['string total', catalog([SET], { total: '1' })],
    ['later offset', catalog([SET], { offset: 3 })], ['raised limit', catalog([SET], { limit: 10 })],
    ['string completion', catalog([SET], { hasMore: 'false' })],
    ['wrong ID', catalog([{ ...SET, tcgPlayerNumericId: 9999 }])],
    ['missing numeric ID', catalog([{ ...SET, tcgPlayerNumericId: undefined }])],
    ['malformed numeric ID', catalog([{ ...SET, tcgPlayerNumericId: {} }])],
    ['unsafe numeric ID', catalog([{ ...SET, tcgPlayerNumericId: '99999999999999999' }])],
    ['opposing ID alias', catalog([{ ...SET, setId: 9999 }])],
    ['wrong name', catalog([{ ...SET, name: 'Dawn Vale' }])],
    ['missing name', catalog([{ ...SET, name: undefined }])],
    ['malformed name', catalog([{ ...SET, name: {} }])],
    ['opposing name alias', catalog([{ ...SET, setName: 'Dawn Vale' }])],
    ['opposing row language', catalog([{ ...SET, language: 'japanese' }])],
    ['malformed row language', catalog([{ ...SET, language: {} }])],
  ])('holds %s independent sets and never requests scoped cards', async (_label, payload) => {
    sets = clone(payload);
    const result = await lookup(); unresolved(result);
    expect(setRequests()).toHaveLength(1); expect(scopedRequests()).toHaveLength(0);
    expect(receipt(result)).toMatchObject({ complete: false, set: { raw: wire(sets), error: expect.any(String) }, cards: null });
    expect(result.messages.join(' ')).toMatch(/named.set.ID/i);
  });
  it.each([403, 429, 500])('retains independent set HTTP %s as unresolved failure, not empty success', async status => {
    setStatus = status; sets = { message: 'Synthetic set failure' };
    const result = await lookup(); unresolved(result);
    expect(receipt(result).set).toMatchObject({ status, error: expect.stringContaining('Synthetic set failure'), raw: sets });
    expect(scopedRequests()).toHaveLength(0);
  });

  it.each([
    ['nonarray', { data: {} }], ['malformed member', { data: [null] }], ['missing metadata', { data: [CARD] }],
    ['missing language', { data: [CARD], metadata: { total: 1, count: 1, hasMore: false } }],
    ['truncated', catalog([CARD], { total: 20, hasMore: true })],
    ['over cap', catalog([CARD, CARD, CARD, CARD])], ['wrong response language', catalog([CARD], { language: 'japanese' })],
    ['wrong count', catalog([CARD], { count: 0 })], ['wrong total', catalog([CARD], { total: 0 })],
    ['string completion', catalog([CARD], { hasMore: 'false' })], ['later offset', catalog([CARD], { offset: 3 })],
    ['wrong member set ID', catalog([{ ...CARD, setId: 9999 }])],
    ['missing member set ID', catalog([{ ...CARD, setId: undefined }])],
    ['opposing member set ID alias', catalog([{ ...CARD, set: { id: 9999, name: CARD.setName } }])],
    ['wrong member set name', catalog([{ ...CARD, setName: 'Dawn Vale' }])],
    ['missing member set name', catalog([{ ...CARD, setName: undefined }])],
    ['opposing member set name alias', catalog([{ ...CARD, set: { id: CARD.setId, name: 'Dawn Vale' } }])],
    ['wrong member language', catalog([{ ...CARD, language: 'japanese' }])],
    ['malformed member language', catalog([{ ...CARD, language: {} }])],
  ])('holds %s supplying scoped population instead of inheriting primary authority', async (_label, payload) => {
    scoped = clone(payload); const result = await lookup(); unresolved(result);
    expect(scopedRequests()).toHaveLength(1);
    expect(receipt(result)).toMatchObject({ complete: false, cards: { raw: wire(scoped), error: expect.any(String) } });
  });
  it.each([403, 429, 500])('retains scoped card HTTP %s failure and all original provider bodies', async status => {
    scopedStatus = status; scoped = { message: 'Synthetic scoped failure' };
    const result = await lookup(); unresolved(result);
    expect(receipt(result).cards).toMatchObject({ status, error: expect.stringContaining('Synthetic scoped failure'), raw: scoped });
    expect(result.raw.search).toEqual(primary);
  });
  it.each([[], [{ ...CARD, tcgPlayerId: '765435' }], [{ ...CARD, tcgPlayerId: '765436', cardNumber: '056/090' }]].map(rows => ({ rows })))(
    'holds a complete supplying population absent the original compatible ID: $rows', async ({ rows }) => {
      scoped = catalog(clone(rows)); const result = await lookup(); unresolved(result);
      expect(receipt(result).complete).toBe(true);
      expect(result.messages.join(' ')).toMatch(/absent|membership remains unresolved/i);
    });
  it('holds multiple exact scoped IDs instead of selecting arbitrarily', async () => {
    scoped = catalog([clone(CARD), { ...clone(CARD), tcgPlayerId: '765435', id: 'abcdefabcdefabcdefabcdef' }]);
    const result = await lookup(); unresolved(result);
    expect(result.messages.join(' ')).toMatch(/Multiple exact catalog/i);
  });
  it('retains opposing same-ID primary and scoped representations', async () => {
    primary.data.push({ ...clone(CARD), cardNumber: '056/090' });
    primary.data = primary.data.slice(0, 1).concat(primary.data.slice(-1)); primary.metadata.count = 2;
    const result = await lookup(); unresolved(result);
    expect(result.candidates.filter((row: Row) => row.card.tcgPlayerId === '765432')).toHaveLength(3);
    expect(result.messages.join(' ')).toMatch(/Conflicting independent catalog claims/i);
  });
  it.each([
    { rawMetadata: { cardNo: '056/090' } }, { rawMetadata: { language: 'Japanese' } },
    { rawMetadata: { finish: 'Non-Holo' } }, { rawMetadata: { mechanic: 'GX' } },
    { rawMetadata: { setName: 'Dawn Vale' } }, { rawMetadata: { series: 'Sun & Moon' } },
  ])('does not discard contradictory scoped originals %j', async patch => {
    primary.data[0].series = 'Sword & Shield'; scoped.data = [{ ...clone(CARD), series: 'Sword & Shield', ...patch }];
    const result = await lookup(); unresolved(result);
    expect(result.candidates.some((row: Row) => JSON.stringify(row.card.rawMetadata) === JSON.stringify(patch.rawMetadata))).toBe(true);
  });
  it.each([
    ['number namespace', { cardNo: 'TG055' }], ['number denominator', { cardNo: '055/091' }],
    ['language', { rawMetadata: { language: 'Japanese' } }], ['printing', { printing: 'Non-Holo' }],
    ['mechanic', { mechanic: 'GX' }], ['named expansion', { expansion: 'Dawn Vale' }],
    ['series', { editionEra: 'Sword & Shield', series: 'Sun & Moon' }],
  ])('preserves original target %s conflicts despite an independently verified acquisition', async (_label, patch) => {
    target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch });
    unresolved(await lookup());
  });
  it('does not turn Other set metadata into generic Sword & Shield identity', async () => {
    target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), setName: 'Pokemon Sword & Shield', editionEra: 'Sword & Shield' });
    const result = await lookup(); unresolved(result);
    expect(result.candidates.some((row: Row) => row.failingDimensions.includes('setMetadata'))).toBe(true);
  });
  it('preserves grader/grade conflicts rather than substituting the available PSA10 reference', async () => {
    target.grade = '9'; const result = await lookup();
    expect(result.status).toBe('success');
    expect(result.gradeReference).toMatchObject({ key: null, status: 'target_grade_unavailable', summary: null });
  });
  it('retains a target series/card-series conflict when set series is only Other', async () => {
    target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), editionEra: 'Sword & Shield' });
    primary.data[0].series = 'Sun & Moon'; scoped.data[0].series = 'Sun & Moon';
    unresolved(await lookup());
  });
  it.each(['Pokemon Sword & Shield', 'Sword & Shield', 'Sun & Moon', 'Other'])('never uses generic %s as a candidate-owned named set', async setName => {
    primary.data[0].setName = setName;
    unresolved(await lookup()); expect(scopedRequests()).toHaveLength(0);
  });
  it.each([undefined, {}, 'javascript:8765', '08765', 0, -1, 8765.5, '99999999999999999'])('does not acquire a malformed/missing candidate-owned numeric set ID %j', async setId => {
    primary.data[0].setId = setId;
    unresolved(await lookup()); expect(scopedRequests()).toHaveLength(0);
  });
  it('does not use a conflicting candidate-owned set ID alias', async () => {
    primary.data[0].set = { id: 9999, name: CARD.setName };
    unresolved(await lookup()); expect(scopedRequests()).toHaveLength(0);
  });
  it('keeps all calls capped and refuses an ambiguous candidate-owned set binding', async () => {
    primary.data = [clone(CARD), { ...clone(CARD), tcgPlayerId: '765435', setId: 9999 }]; primary.metadata.count = 2;
    unresolved(await lookup()); expect(scopedRequests()).toHaveLength(0);
    expect(requests.filter(row => row.path.startsWith('/api/v2/') && !row.path.includes('/cards/')).every(row => row.params.limit === '3')).toBe(true);
  });
  it.each([
    ['malformed', {}], ['wrong card ID', { ...CARD, tcgPlayerId: '765499' }],
    ['partial name', { ...CARD, name: 'Eevee' }], ['wrong set', { ...CARD, setName: 'Dawn Vale' }],
    ['missing number', { ...CARD, cardNumber: undefined }], ['opposing language', { ...CARD, language: 'Japanese' }],
  ])('retains selected scoped context as partial for %s independent detail', async (_label, row) => {
    detail.data = clone(row); const result = await lookup();
    expect(result.status).toBe('partial'); expect(result.selected.card).toEqual(CARD); expect(result.detail).toBeNull();
    expect(result.raw.detail).toEqual(detail); expect(result.gradeReference.summary).toBeNull();
    expect(result.messages.join(' ')).toMatch(/detail.*incomplete|Detail-field request/i);
    expect(result.messages.some((message: string) => /public.+resolved/i.test(message))).toBe(false);
  });
  it('retains independent detail HTTP failure as partial, never completed zero-grade context', async () => {
    detailStatus = 500; detail = { message: 'Synthetic detail failure' };
    const result = await lookup(); expect(result.status).toBe('partial'); expect(result.detail).toBeNull();
    expect(result.selected.card).toEqual(CARD); expect(result.gradeReference.summary).toBeNull(); expect(result.raw.detail).toEqual(detail);
  });
  it('requires independently returned detail response language without inventing it from the target', async () => {
    scoped.data[0].language = 'English'; detail.metadata = {};
    const result = await lookup(); expect(result.status).toBe('partial'); expect(result.detail).toBeNull();
    expect(result.messages.join(' ')).toContain('language');
  });
  it('does not claim public success after HTTP failure when named-set acquisition independently succeeds', async () => {
    publicStatus = 500; publicHtml = 'Synthetic public failure';
    const result = await lookup(); expect(result.status).toBe('success');
    expect(result.discovery.publicSearch).toMatchObject({ complete: false, error: expect.stringContaining('500') });
    expect(result.messages.join(' ')).toContain('500');
    expect(result.messages.some((message: string) => /public.+resolved/i.test(message))).toBe(false);
  });
  it.each([
    { rawMetadata: { setId: 9999 } }, { rawMetadata: { setName: 'Dawn Vale' } },
    { rawMetadata: { language: 'japanese' } }, { rawMetadata: { metadata: { setId: 9999 } } },
    { rawMetadata: { set: { id: 9999, name: SET.name } } }, { rawMetadata: { setName: {} } },
  ])('does not independently verify opposing nested set originals %j', async patch => {
    sets.data = [{ ...clone(SET), ...patch }];
    const result = await lookup(); unresolved(result);
    expect(receipt(result).set.error).toEqual(expect.any(String)); expect(scopedRequests()).toHaveLength(0);
    expect(receipt(result).set.raw).toEqual(sets);
  });
  it('retains nested opposing scoped set IDs instead of accepting a convenient top-level binding', async () => {
    scoped.data[0].rawMetadata = { setId: 9999 };
    const result = await lookup(); unresolved(result);
    expect(receipt(result).cards.error).toEqual(expect.any(String));
    expect(result.candidates.some((row: Row) => row.card.rawMetadata?.setId === 9999)).toBe(true);
  });
  it('rejects an over-cap originating population without paging or discarding the extra representation', async () => {
    primary.data.push({ ...clone(CARD), tcgPlayerId: '765435', cardNumber: '058/090' });
    primary.metadata.count = 4;
    const result = await lookup(); unresolved(result);
    expect(setRequests()).toHaveLength(0); expect(scopedRequests()).toHaveLength(0);
    expect(result.candidates).toHaveLength(4);
  });
  it.each(['set', 'cards'])('retains malformed JSON from the independent %s HTTP boundary as incomplete', async boundary => {
    const implementation = external.getMockImplementation()!;
    external.mockImplementation(async (href: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(href));
      if (boundary === 'set' && url.pathname === '/api/v2/sets'
        || boundary === 'cards' && url.pathname === '/api/v2/cards' && url.searchParams.has('setId')) return new Response('{unreadable', { status: 200 });
      return implementation(href, init);
    });
    const result = await lookup(); unresolved(result);
    expect(boundary === 'set' ? receipt(result).set : receipt(result).cards).toMatchObject({ status: 200, raw: null, error: expect.any(String) });
  });
  it.each(['set', 'cards'])('retains failed %s HTTP transport as incomplete without browser or live retries', async boundary => {
    const implementation = external.getMockImplementation()!;
    let failedCalls = 0;
    external.mockImplementation(async (href: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(href));
      if (boundary === 'set' && url.pathname === '/api/v2/sets'
        || boundary === 'cards' && url.pathname === '/api/v2/cards' && url.searchParams.has('setId')) {
        failedCalls++; throw new Error('Synthetic offline transport failure');
      }
      return implementation(href, init);
    });
    const result = await lookup(); unresolved(result);
    expect(failedCalls).toBe(1);
    expect(boundary === 'set' ? receipt(result).set : receipt(result).cards).toMatchObject({ status: 0, raw: null, error: expect.stringContaining('offline transport failure') });
  });
  it('never makes more than one independently verified set/card attempt for duplicate compatible representations', async () => {
    primary.data = [clone(CARD), clone(CARD), clone(CARD)];
    const result = await lookup(); expect(result.status).toBe('success');
    expect(setRequests()).toHaveLength(1); expect(scopedRequests()).toHaveLength(1);
    expect(result.discovery.namedSetFallback).toHaveLength(1); expect(result.candidates).toHaveLength(4);
  });
  it.each([
    { name: 'Set Name', value: SET.name, values: ['Dawn Vale'] },
    { name: 'Language', value: 'english', propertyValue: 'japanese' },
  ])('keeps opposing named-carrier set originals restrictive: %j', async claim => {
    sets.data[0].rawMetadata = { itemSpecifics: [claim] };
    const result = await lookup(); unresolved(result);
    expect(receipt(result).set.error).toEqual(expect.any(String)); expect(scopedRequests()).toHaveLength(0);
  });
  it('accepts coherent independently repeated named-carrier facts without rewriting originals', async () => {
    sets.data[0].rawMetadata = { itemSpecifics: [{ name: 'Set Name', value: SET.name, values: [SET.name] },
      { name: 'Language', value: 'english', propertyValue: 'english' }] };
    const result = await lookup(); expect(result.status).toBe('success');
    expect(receipt(result).set.raw).toEqual(sets);
  });
});
