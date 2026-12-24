import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCardsightCatalogQuery, lookupCardsightAi } from './cardsightAi';

const CARD_ID = 'synthetic-rayquaza-sl10';
const GRADE_ID = 'synthetic-bgs-7';
const REVERSE_ID = 'synthetic-reverse-holo';
const details = { year: '2011', character: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends',
  manufacturer: 'Pokemon', cardType: 'Regular', editionEra: 'Other', finish: 'Holo' };
const target = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7',
  category: 'pokemon', grade: '7.00', certificationCompany: 'BGS', itemDetails: JSON.stringify(details) };
const card = { id: CARD_ID, name: 'Rayquaza', number: 'SL10', releaseName: 'Call of Legends', releaseYear: '2011' };
const detail = { ...card, attributes: ['pokemon-holo-rare'], fields: [{ key: 'RARITY', value: 'Rare Holo' }],
  parallels: [{ id: REVERSE_ID, name: 'Reverse Holo' }] };
const record = (id: string) => ({ id, title: target.title, price: 1500, date: '2026-11-16', listing_type: 'auction',
  source: 'ebay', url: `https://synthetic.invalid/${id}`, image_url: `https://synthetic.invalid/${id}.jpg` });
const pricing = { graded: [
  { company_name: 'BGS', grades: [{ grade_value: '7', grade_id: GRADE_ID, records: [record('exact')] },
    { grade_value: '8', grade_id: 'synthetic-bgs-8', records: [record('other-grade')] }] },
  { company_name: 'PSA', grades: [{ grade_value: '7', grade_id: 'synthetic-psa-7', records: [record('other-company')] }] },
], raw: { records: [record('raw')] } };
function input(patch: Record<string, unknown> = {}) { return { ...target, itemDetails: JSON.stringify({ ...details, ...patch }) }; }
function provider(catalog: unknown[] = [card], cardDetail: Record<string, unknown> = detail) {
  vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-key-not-a-real-credential');
  const requests: URL[] = [];
  const fetcher = vi.fn(async (value: string | URL | Request) => {
    const url = new URL(String(value));
    expect(url.origin).toBe('https://api.cardsight.ai');
    requests.push(url);
    if (url.pathname === '/v1/catalog/cards') return Response.json({ cards: catalog });
    if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json(cardDetail);
    if ([`/v1/marketplace/${CARD_ID}`, `/v1/pricing/${CARD_ID}`].includes(url.pathname)) return Response.json(pricing);
    if ([`/v1/pricing/${CARD_ID}/timeseries`, `/v1/population/card/${CARD_ID}`].includes(url.pathname)) return Response.json({});
    throw new Error('Unexpected request: ' + url.pathname);
  });
  vi.stubGlobal('fetch', fetcher);
  return { requests, fetcher };
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cardsight Pokémon source-local three-field discovery', () => {
  it('uses only year, character and card number plus the unchanged result cap', () => {
    const query = buildCardsightCatalogQuery(target);
    expect(Object.fromEntries(new URL(query.path, 'https://api.cardsight.ai').searchParams)).toEqual({
      take: '5', name: 'Rayquaza', number: 'SL10', year: '2011',
    });
    expect(query.identity.setName).toBe('Call of Legends');
    expect(query.identity.manufacturer).toBe('Pokemon');
  });
  it.each(['cardName', 'pokemonName', 'character', 'characterName'])('accepts the independently entered %s alias', key => {
    expect(buildCardsightCatalogQuery({ ...target, itemDetails: JSON.stringify({ year: '2011', [key]: 'Rayquaza', cardNumber: 'SL10' }) })
      .identity.subject).toBe('Rayquaza');
  });
  it.each(['year', 'releaseYear', 'cardYear', 'yearManufactured', 'yearOfManufacture', 'Year Manufactured'])('accepts the original %s year field', key => {
    expect(buildCardsightCatalogQuery({ ...target, itemDetails: JSON.stringify({ [key]: '2011', character: 'Rayquaza', cardNumber: 'SL10' }) })
      .identity.year).toBe('2011');
  });
  it('retains the existing Sports Cards query and its manufacturer/set filters exactly', () => {
    const query = buildCardsightCatalogQuery({ ...target, category: 'sports_cards', itemDetails: JSON.stringify({
      year: '1989', player: 'Ken Griffey Jr.', cardNumber: '1', setName: '1989 Upper Deck', manufacturer: 'Upper Deck', cardType: 'Gold',
    }) });
    expect(Object.fromEntries(new URL(query.path, 'https://api.cardsight.ai').searchParams)).toEqual({
      take: '5', name: 'Ken Griffey Jr.', number: '1', releaseName: 'Upper Deck', year: '1989', manufacturer: 'Upper Deck',
    });
    expect(query.identity.variant).toBe('Gold');
  });
  it('uses the selected catalog ID for pricing and the exact provider BGS 7 grade UUID', async () => {
    const { requests } = provider();
    const original = target.itemDetails;
    const result = await lookupCardsightAi(target);
    expect(result.status).toBe('success');
    expect(result.selected?.card.id).toBe(CARD_ID);
    expect(result.parallel).toEqual({ id: null, name: null, status: 'base' });
    expect(result.sales.map(row => row.url)).toEqual(['https://synthetic.invalid/exact']);
    expect(result.sales[0]).toMatchObject({ grade: '7', certificationCompany: 'BGS', gradeId: GRADE_ID, completed: true });
    expect(requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)?.searchParams.get('grade_id')).toBe(GRADE_ID);
    expect(requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)?.searchParams.get('parallel_id')).toBe('null');
    expect(requests.filter(url => url.pathname === '/v1/catalog/cards')).toHaveLength(1);
    expect(target.itemDetails).toBe(original);
  });
  it('selects raw rows for an ungraded target without substituting another grading partition', async () => {
    const { requests } = provider();
    const result = await lookupCardsightAi({ ...target, title: '2011 Pokemon Call of Legends Rayquaza Holo #SL10 Ungraded', grade: null, certificationCompany: null });
    expect(result.status).toBe('success');
    expect(result.sales.map(row => row.url)).toEqual(['https://synthetic.invalid/raw']);
    expect(requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)?.searchParams.has('grade_id')).toBe(false);
  });
  it.each(['Regular', 'Other', 'Unknown', 'N/A'])('does not let generic Card Type %s hide meaningful finish', async cardType => {
    provider();
    const result = await lookupCardsightAi(input({ cardType }));
    expect(result.status).toBe('success');
    expect(result.parallel?.status).toBe('base');
  });
  it('uses exact Reverse Holo only when independently declared, not from an ordinary Holo substring', async () => {
    const { requests } = provider();
    const result = await lookupCardsightAi(input({ finish: 'Reverse Holo' }));
    expect(result.parallel).toMatchObject({ id: REVERSE_ID, status: 'exact' });
    expect(requests.find(url => url.pathname === `/v1/pricing/${CARD_ID}`)?.searchParams.get('parallel_id')).toBe(REVERSE_ID);
  });
  it('holds conflicting ordinary Holo and Reverse Holo declarations rather than acquiring the wrong parallel', async () => {
    const { requests } = provider();
    const result = await lookupCardsightAi(input({ parallel: 'Reverse Holo', finish: 'Holo' }));
    expect(result.status).toBe('review_required');
    expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true);
  });
  it.each([{ grade: null }, { certificationCompany: null }, { grade: null, certificationCompany: null }])(
    'holds incomplete graded targets instead of treating them as raw: %j', async patch => {
      const { requests } = provider();
      const result = await lookupCardsightAi({ ...target, ...patch });
      expect(result.status).toBe('review_required');
      expect(result.sales).toEqual([]);
      expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true);
    });
  it('holds an unknown grading state even when no grader was supplied', async () => {
    const { requests } = provider();
    const result = await lookupCardsightAi({ ...target, title: '2011 Pokemon Call of Legends Rayquaza Holo #SL10', grade: null, certificationCompany: null });
    expect(result.status).toBe('review_required');
    expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true);
  });
  it('does not confuse a Pokémon mechanic with a provider parallel', async () => {
    provider([{ ...card, name: 'Rayquaza-V' }], { ...detail, name: 'Rayquaza-V' });
    expect((await lookupCardsightAi(input({ cardType: 'V', mechanic: 'V' }))).parallel?.status).toBe('base');
  });
  it('does not discard a real unresolved edition behind generic Card Type', async () => {
    const { requests } = provider();
    const result = await lookupCardsightAi(input({ edition: '1st Edition' }));
    expect(result.status).toBe('review_required');
    expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true);
  });
  it('does not infer a base Holo finish from missing catalog evidence', async () => {
    const { requests } = provider([card], { ...card, parallels: [] });
    const result = await lookupCardsightAi(target);
    expect(result.status).toBe('review_required');
    expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true);
  });
  it.each([{ number: '20' }, { name: 'Rayquaza V' }, { releaseYear: '2012' }, { releaseName: 'Dragon' }])(
    'keeps original catalog identity conflicts restrictive after broader discovery: %j', async patch => {
      const { requests } = provider([{ ...card, ...patch }]);
      const result = await lookupCardsightAi(target);
      expect(result.status).toBe('review_required');
      expect(result.selected).toBeNull();
      expect(requests).toHaveLength(1);
    });
  it('does not choose arbitrarily between two exact Pokémon catalog IDs', async () => {
    const { requests } = provider([card, { ...card, id: 'synthetic-second-catalog-id' }]);
    const result = await lookupCardsightAi(target);
    expect(result.status).toBe('review_required');
    expect(result.selected).toBeNull();
    expect(requests).toHaveLength(1);
  });
});

// Captured inventory/catalog facts; every HTTP response below is offline.
const MAGIKARP_ID = '1c158f31-4949-4b86-8ab8-f3ae5b648802';
const MAGIKARP_REVERSE = '929850ab-2a19-4d70-8287-d1655000341a';
const PSA10_ID = 'synthetic-exact-psa10-uuid';
const magikarpDetails = { cardName: 'Magikarp & Wailord', cardNumber: '161', cardType: 'GX', finish: 'Full Art',
  finishVariant: 'GX', editionEra: 'Sun & Moon', setName: 'Sun & Moon', year: '2019', isGraded: 'yes',
  language: 'English', rarity: 'Common', quantity: '1' };
const magikarpTarget = { title: '2019 Pokemon Magikarp & Wailord', category: 'pokemon', grade: '10', certificationCompany: 'PSA',
  itemDetails: JSON.stringify(magikarpDetails) };
const magikarpCard = { id: MAGIKARP_ID, name: 'Magikarp & Wailord-GX', number: '161', releaseName: 'Team Up',
  setName: 'Checklist', releaseYear: '2019', rarity: 'Rare Ultra',
  attributes: ['pokemon-gx', 'pokemon-tag-team', 'pokemon-ultra-rare'], fields: [
    { key: 'SERIES', value: 'Sun & Moon' }, { key: 'RELEASE_CODE', value: 'TEU' }, { key: 'LANGUAGE', value: 'en' },
    { key: 'PRINTED_TOTAL', value: '181' }, { key: 'ARTIST', value: 'OOYAMA' },
  ] };
const magikarpDetail = { ...magikarpCard, parallels: [{ id: MAGIKARP_REVERSE, name: 'Reverse Holo' }] };
const magikarpInput = (patch: Record<string, unknown> = {}) => ({ ...magikarpTarget,
  itemDetails: JSON.stringify({ ...magikarpDetails, ...patch }) });
function magikarpProvider(options: { cards?: unknown[]; detail?: Record<string, unknown>; total?: number; empty?: boolean; omitMetadata?: boolean } = {}) {
  vi.stubEnv('CARDSIGHT_API_KEY', 'offline-magikarp-key');
  const cards = options.cards ?? [magikarpCard];
  const payload = { cards, ...(options.omitMetadata ? {} : { total_count: options.total ?? cards.length, skip: 0, take: 5 }) };
  const cardDetail = options.detail ?? magikarpDetail;
  const exact = { company_name: 'PSA', grades: [{ grade_value: '10', grade_id: PSA10_ID,
    records: options.empty ? [] : [{ ...record('magikarp-psa10'), title: '2019 Team Up Magikarp & Wailord GX 161/181 PSA 10' }] }] };
  const market = { graded: [exact], raw: { records: [] } };
  const originals = JSON.stringify({ payload, cardDetail, market });
  const requests: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (value: string | URL | Request) => {
    const url = new URL(String(value));
    expect(url.origin).toBe('https://api.cardsight.ai'); requests.push(url);
    if (url.pathname === '/v1/catalog/cards') return Response.json(payload);
    if (url.pathname.startsWith('/v1/catalog/cards/')) return Response.json(cardDetail);
    if (url.pathname === `/v1/marketplace/${MAGIKARP_ID}` || url.pathname === `/v1/pricing/${MAGIKARP_ID}`) return Response.json(market);
    if (url.pathname === `/v1/pricing/${MAGIKARP_ID}/timeseries` || url.pathname === `/v1/population/card/${MAGIKARP_ID}`) return Response.json({});
    throw new Error('Unexpected offline request: ' + url.pathname);
  }));
  return { requests, unchanged: () => expect(JSON.stringify({ payload, cardDetail, market })).toBe(originals) };
}
function fieldPatch(key: string, value: unknown) { return { fields: magikarpCard.fields.map(f => f.key === key ? { ...f, value } : f) }; }
function expectNoMarket(requests: URL[]) { expect(requests.every(url => url.pathname.includes('/catalog/cards'))).toBe(true); }

describe('captured Team Up Magikarp & Wailord Pokémon adapter regression', () => {
  it('acquires the exact captured inventory through catalog, detail, PSA10 UUID marketplace and pricing without mutation', async () => {
    const fixture = magikarpProvider(); const original = JSON.stringify(magikarpTarget);
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('success');
    expect(result.selected?.card.id).toBe(MAGIKARP_ID);
    expect(result.parallel).toEqual({ id: null, name: null, status: 'base' });
    expect(Object.fromEntries(fixture.requests[0].searchParams)).toEqual({ take: '5', name: 'Magikarp & Wailord', number: '161', year: '2019' });
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ certificationCompany: 'PSA', grade: '10', gradeId: PSA10_ID, completed: true });
    expect(fixture.requests.some(url => url.pathname === `/v1/marketplace/${MAGIKARP_ID}` && url.searchParams.get('grade_id') === PSA10_ID)).toBe(true);
    expect(fixture.requests.find(url => url.pathname === `/v1/pricing/${MAGIKARP_ID}`)?.searchParams.get('grade_id')).toBe(PSA10_ID);
    expect(fixture.requests.find(url => url.pathname === `/v1/pricing/${MAGIKARP_ID}`)?.searchParams.get('parallel_id')).toBe('null');
    expect(result.raw.catalog?.cards).toEqual([magikarpCard]); expect(result.raw.detail).toEqual(magikarpDetail);
    expect(JSON.stringify(magikarpTarget)).toBe(original); fixture.unchanged();
  });
  it.each(['Magikarp and Wailord', 'Magikarp & Wailord-GX', 'Magikarp and Wailord GX'])(
    'canonicalizes exact subject and bounded terminal mechanic: %s', async cardName => {
      magikarpProvider(); expect((await lookupCardsightAi(magikarpInput({ cardName }))).status).toBe('success');
    });
  it('can use explicit Sword & Shield SERIES only for an independently exact unique identity', async () => {
    provider([{ ...card, fields: [{ key: 'SERIES', value: 'Sword & Shield' }] }],
      { ...detail, fields: [...detail.fields, { key: 'SERIES', value: 'Sword & Shield' }] });
    expect((await lookupCardsightAi(input({ setName: 'Sword & Shield' }))).status).toBe('success');
  });
  it.each([
    { name: 'Magikarp-GX' }, { name: 'Magikarp & Wailord-VMAX' }, { number: '160' }, { releaseYear: '2020' },
    { releaseName: 'Unbroken Bonds' }, fieldPatch('SERIES', 'Sword & Shield'), fieldPatch('LANGUAGE', 'ja'),
    fieldPatch('ARTIST', 'Other Artist'), fieldPatch('PRINTED_TOTAL', '180'), fieldPatch('RELEASE_CODE', 'UNB'),
  ])('retains conflicting provider identity/artwork facts: %j', async patch => {
    const fixture = magikarpProvider({ cards: [{ ...magikarpCard, ...patch }], detail: { ...magikarpDetail, ...patch } });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('review_required'); expect(result.sales).toEqual([]); expectNoMarket(fixture.requests);
  });
  it.each([
    { cardType: 'VMAX' }, { mechanic: 'V' }, { finishVariant: 'VMAX' }, { cardName: 'Magikarp & Wailord VMAX' },
    { pokemonName: 'Magikarp' }, { releaseYear: '2020' }, { cardNo: '160' }, { cardNumber: '161/180' },
    { language: 'Japanese' }, { setName: 'Unbroken Bonds' }, { series: 'Sword & Shield' },
    { finish: { value: 'Full Art' } }, { finishVariant: ['GX', 'Reverse Holo'] }, { editionEra: ['Sun & Moon', '1st Edition'] },
    { mechanic: { value: 'GX', values: ['VMAX'] } }, { cardType: 'GX Reverse Holo' },
    { finish: 'Full Art Reverse Holo' }, { finish: 'Rainbow' }, { finishVariant: 'mystery printing' },
    { edition: '1st Edition' }, { editionEra: 'Shadowless' }, { finish: 'Holo' },
  ])('does not erase contradictory, malformed or unresolved target originals: %j', async patch => {
    const fixture = magikarpProvider(); const result = await lookupCardsightAi(magikarpInput(patch));
    expect(result.status).toBe('review_required'); expect(result.sales).toEqual([]); expectNoMarket(fixture.requests);
  });
  it('holds a both-known denominator conflict even after an exact named expansion and suffix', async () => {
    const fixture = magikarpProvider(); const result = await lookupCardsightAi(magikarpInput({ setName: 'Team Up', cardName: 'Magikarp & Wailord-GX', cardNumber: '161/180' }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it('accepts a missing provider total only with independently established exact identity and affirmative artwork', async () => {
    const card = { ...magikarpCard, fields: magikarpCard.fields.filter(f => f.key !== 'PRINTED_TOTAL') };
    magikarpProvider({ cards: [card], detail: { ...card, artwork: 'Alternate Full Art', parallels: [] } });
    expect((await lookupCardsightAi(magikarpInput({ setName: 'Team Up', cardNumber: '161/181' }))).status).toBe('success');
  });
  it('does not make generic Full Art or Rare Ultra an affirmative base-artwork fact', async () => {
    const fixture = provider([card], { ...card, rarity: 'Rare Ultra', parallels: [] });
    const result = await lookupCardsightAi(input({ finish: 'Full Art' }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it('chooses a unique explicit Full Art provider parallel instead of the known artwork base', async () => {
    const fixture = magikarpProvider({ detail: { ...magikarpDetail, parallels: [{ id: 'explicit-full-art', name: 'Full Art' }] } });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('success'); expect(result.parallel).toEqual({ id: 'explicit-full-art', name: 'Full Art', status: 'exact' });
    expect(fixture.requests.find(url => url.pathname === `/v1/pricing/${MAGIKARP_ID}`)?.searchParams.get('parallel_id')).toBe('explicit-full-art');
  });
  it('does not arbitrarily choose among duplicate Full Art partition IDs', async () => {
    const fixture = magikarpProvider({ detail: { ...magikarpDetail, parallels: [{ id: 'one', name: 'Full Art' }, { id: 'two', name: 'Full Art' }] } });
    expect((await lookupCardsightAi(magikarpTarget)).status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it.each([
    { cards: [magikarpCard, { ...magikarpCard, id: 'another-exact' }] },
    { total: 6 },
    { cards: [magikarpCard, null] },
  ])('holds ambiguous or truncated catalog populations: %j', async options => {
    const fixture = magikarpProvider(options); const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull(); expect(fixture.requests).toHaveLength(1);
  });
  it.each([{ id: 'changed-id' }, { name: 'Magikarp-GX' }, { number: '160' }, { releaseYear: '2020' },
    { releaseName: 'Unbroken Bonds' }, fieldPatch('SERIES', 'Sword & Shield'), fieldPatch('PRINTED_TOTAL', '180'),
    fieldPatch('LANGUAGE', 'ja'), fieldPatch('ARTIST', 'Other Artist')])('revalidates selected detail before market acquisition: %j', async patch => {
      const fixture = magikarpProvider({ detail: { ...magikarpDetail, ...patch } });
      const result = await lookupCardsightAi(magikarpInput({ setName: 'Team Up', cardName: 'Magikarp & Wailord-GX' }));
      expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
    });
  it('distinguishes a partition hold from executed successful empty pricing', async () => {
    const heldFixture = magikarpProvider(); const held = await lookupCardsightAi(magikarpInput({ finish: 'Unknown meaningful foil' }));
    expect(held.status).toBe('review_required'); expectNoMarket(heldFixture.requests);
    expect(held.diagnostics).toMatchObject({ acquisitionStage: 'parallel', marketDataStatus: 'not_requested', failingDimensions: expect.arrayContaining(['printing/finish']) });
    magikarpProvider({ empty: true }); const empty = await lookupCardsightAi(magikarpTarget);
    expect(empty.status).toBe('success'); expect(empty.sales).toEqual([]);
    expect(empty.diagnostics).toMatchObject({ acquisitionStage: 'complete', marketDataStatus: 'requested', pricingStatus: 200 });
  });
});

describe('Pokémon original-fact compatibility guards', () => {
  it('preserves original Rayquaza named-expansion Edition/Era aliases and missing optional catalog language', async () => {
    provider();
    expect((await lookupCardsightAi(input({ customEditionEra: 'Call of Legends', language: 'English' }))).status).toBe('success');
  });
  it('does not treat an independently declared V mechanic as the mechanic-free original Rayquaza', async () => {
    const fixture = provider();
    const result = await lookupCardsightAi(input({ cardType: 'V', mechanic: 'V' }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it('retains independent opposing denominators even when the provider total is missing', async () => {
    const c = { ...magikarpCard, fields: magikarpCard.fields.filter(f => f.key !== 'PRINTED_TOTAL') };
    const fixture = magikarpProvider({ cards: [c], detail: { ...c, artwork: 'Full Art', parallels: [] } });
    const result = await lookupCardsightAi(magikarpInput({ cardNumber: '161/181', cardNo: '161/180' }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it.each(['Reverse Holo', 'Non Holo'])('does not let an opposed %s parallel override the known exact artwork', async finishVariant => {
    const fixture = magikarpProvider({ detail: { ...magikarpDetail, parallels: [{ id: 'opposed-foil', name: finishVariant }] } });
    const result = await lookupCardsightAi(magikarpInput({ finishVariant }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
  it('retains a direct conflicting alias beside a named aspect carrier', async () => {
    const fixture = magikarpProvider();
    const result = await lookupCardsightAi(magikarpInput({ itemSpecifics: [{ name: 'Mechanic', value: 'GX', mechanic: 'VMAX' }] }));
    expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
  });
});

describe('Cardsight Pokémon confirmed acquisition review regressions', () => {
  it.each(['NM/EX', 'EX condition', 'condition: EX'])(
    'does not read the bounded %s condition label as an ex mechanic', async condition => {
      provider();
      const result = await lookupCardsightAi({ ...target, title: `${target.title} ${condition}` });
      expect(result.status).toBe('success');
      expect(result.selected?.card.id).toBe(CARD_ID);
    });
  it('keeps a genuine GX mechanic with an independent condition EX label', async () => {
    magikarpProvider();
    const result = await lookupCardsightAi({ ...magikarpTarget, title: `${magikarpTarget.title} GX condition: EX` });
    expect(result.status).toBe('success');
    expect(result.selected?.card.id).toBe(MAGIKARP_ID);
  });
  it('still holds genuinely opposed EX and GX mechanics beside condition wording', async () => {
    const fixture = magikarpProvider();
    const result = await lookupCardsightAi({ ...magikarpTarget, title: `${magikarpTarget.title} GX EX NM/EX` });
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
    expect(fixture.requests).toHaveLength(1);
  });

  const unconstrainedOptionalTarget = () => magikarpInput({ setName: 'Team Up', editionEra: 'Other', language: undefined, finish: 'Other' });
  it.each([
    { name: 'Magikarp-GX' }, { number: '160' }, { name: 'Magikarp & Wailord-EX' },
    { releaseName: 'Unbroken Bonds' }, { releaseYear: '2020' },
    fieldPatch('SERIES', 'Sword & Shield'), fieldPatch('LANGUAGE', 'ja'),
    fieldPatch('ARTIST', 'Other Artist'), fieldPatch('RELEASE_CODE', 'UNB'),
  ])('holds all independent same-ID sibling conflicts before detail: %j', async patch => {
    const cards = [magikarpCard, { ...magikarpCard, ...patch }];
    const fixture = magikarpProvider({ cards });
    const result = await lookupCardsightAi(unconstrainedOptionalTarget());
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
    expect(result.raw.catalog?.cards).toEqual(cards);
    expect(fixture.requests).toHaveLength(1); fixture.unchanged();
  });
  it('accepts identical same-ID duplicate representations without dropping originals', async () => {
    const cards = [magikarpCard, JSON.parse(JSON.stringify(magikarpCard))];
    const fixture = magikarpProvider({ cards });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('success'); expect(result.selected?.card.id).toBe(MAGIKARP_ID);
    expect(result.candidates).toHaveLength(2); expect(result.raw.catalog?.cards).toEqual(cards);
    fixture.unchanged();
  });
  it('does not invent a sibling conflict from merely absent optional identity facts', async () => {
    const sparse = { ...magikarpCard, fields: magikarpCard.fields.filter(f => f.key === 'PRINTED_TOTAL') };
    magikarpProvider({ cards: [sparse, magikarpCard] });
    expect((await lookupCardsightAi(unconstrainedOptionalTarget())).status).toBe('success');
  });
  it('compares optional claims across every same-ID sibling even when the first row has none', async () => {
    const sparse = { ...magikarpCard, fields: magikarpCard.fields.filter(f => f.key === 'PRINTED_TOTAL') };
    const fixture = magikarpProvider({ cards: [sparse, magikarpCard, { ...magikarpCard, ...fieldPatch('ARTIST', 'Other Artist') }] });
    const result = await lookupCardsightAi(unconstrainedOptionalTarget());
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
    expect(fixture.requests).toHaveLength(1);
  });

  it.each([-2019, '-2019', '+2019', '2019-', '2019.0', '2019/01/01', '0000'])(
    'holds an invalid original target year before canonical identity: %j', async year => {
      const fixture = magikarpProvider();
      const result = await lookupCardsightAi(magikarpInput({ year, setName: 'Team Up', editionEra: 'Other' }));
      expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
      expect(result.diagnostics?.failingDimensions).toContain('year');
      expect(fixture.requests).toHaveLength(1);
    });
  it.each([-2019, '-2019', '+2019', '2019-', '2019.0', '2019/01/01', '0000'])(
    'holds an invalid provider year before canonical identity or artwork: %j', async releaseYear => {
      const fixture = magikarpProvider({ cards: [{ ...magikarpCard, releaseYear }] });
      const result = await lookupCardsightAi(magikarpTarget);
      expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
      expect(result.diagnostics?.failingDimensions).toContain('year');
      expect(fixture.requests).toHaveLength(1);
    });
  it.each([-2019, '-2019', '+2019', '2019-', '2019.0', '2019/01/01', '0000'])(
    'holds an invalid selected detail year before market acquisition: %j', async releaseYear => {
      const fixture = magikarpProvider({ detail: { ...magikarpDetail, releaseYear } });
      const result = await lookupCardsightAi(magikarpTarget);
      expect(result.status).toBe('review_required'); expectNoMarket(fixture.requests);
      expect(result.diagnostics).toMatchObject({ acquisitionStage: 'detail', failingDimensions: expect.arrayContaining(['year']) });
      expect(fixture.requests).toHaveLength(2);
    });
  it('accepts a positive numeric target year against a string provider year', async () => {
    magikarpProvider();
    expect((await lookupCardsightAi(magikarpInput({ year: 2019 }))).status).toBe('success');
  });

  it.each(['year', 'releaseYear', 'cardYear', 'yearManufactured', 'yearOfManufacture', 'Year Manufactured'])(
    'does not stringify a malformed array in the %s query-year alias', async alias => {
      for (const value of [['2019'], [2019]]) {
        const original = magikarpInput({ year: undefined, [alias]: value });
        const fixture = magikarpProvider();
        expect(new URL(buildCardsightCatalogQuery(original).path, 'https://api.cardsight.ai').searchParams.has('year')).toBe(false);
        const result = await lookupCardsightAi(original);
        expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
        expect(result.diagnostics?.failingDimensions).toContain('year');
        expect(fixture.requests).toHaveLength(1);
        expect(fixture.requests[0].searchParams.has('year')).toBe(false);
      }
    });
  it('does not replace a malformed first year with a later valid alias for the query', () => {
    const original = magikarpInput({ year: [], releaseYear: '2019' });
    expect(new URL(buildCardsightCatalogQuery(original).path, 'https://api.cardsight.ai').searchParams.has('year')).toBe(false);
  });

  const capFullCards = () => [magikarpCard, ...['157', '158', '159', '160'].map(number => ({ ...magikarpCard, id: `other-${number}`, number }))];
  it('holds a cap-full population without total/completion metadata', async () => {
    const fixture = magikarpProvider({ cards: capFullCards(), omitMetadata: true });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull();
    expect(result.diagnostics?.failingDimensions).toContain('incomplete catalog population');
    expect(fixture.requests).toHaveLength(1);
  });
  it('accepts a complete five-row population with explicit correct total and one exact identity', async () => {
    magikarpProvider({ cards: capFullCards(), total: 5 });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('success'); expect(result.selected?.card.id).toBe(MAGIKARP_ID);
  });
  it('preserves sub-cap response compatibility when completion metadata is absent', async () => {
    magikarpProvider({ cards: capFullCards().slice(0, 4), omitMetadata: true });
    const result = await lookupCardsightAi(magikarpTarget);
    expect(result.status).toBe('success'); expect(result.selected?.card.id).toBe(MAGIKARP_ID);
  });
});
