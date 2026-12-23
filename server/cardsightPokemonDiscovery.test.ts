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
  it.each(['year', 'releaseYear', 'cardYear', 'yearManufactured', 'yearOfManufacture'])('accepts the original %s year field', key => {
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
    provider();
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
