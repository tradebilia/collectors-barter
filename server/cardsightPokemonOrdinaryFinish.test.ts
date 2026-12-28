import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupCardsightAi } from './cardsightAi';
import { selectCardsightPokemonPartition } from './cardsightPokemonIdentity';

const FIRST = { id: 'synthetic-first-edition', name: '1st Edition', description: 'First Edition stamp; no drop shadow' };
const fixtures = [
  { name: 'Nidoran', number: '55', release: 'Base', year: '1999' },
  { name: 'Oddish', number: '58', release: 'Jungle', year: '1999' },
  { name: 'Ekans', number: '46', release: 'Fossil', year: '1999' },
];
const card = (f = fixtures[0]) => ({ id: `synthetic-${f.name}`, name: f.name, number: f.number,
  releaseName: f.release, releaseYear: f.year, language: 'en' });
const details = (f = fixtures[0], finish: unknown = 'Normal', patch = {}) => ({ cardName: f.name,
  cardNumber: f.number, setName: f.release, year: f.year, language: 'English', isGraded: 'no',
  cardType: 'Regular', finish, editionEra: '1st Edition', ...patch });
const input = (f = fixtures[0], finish: unknown = 'Normal', patch = {}) => ({ title: `${f.name} ${f.release} (1st Edition)`,
  category: 'pokemon', itemType: 'single_card', itemDetails: JSON.stringify(details(f, finish, patch)) });
const detail = (patch = {}) => ({ ...card(), parallels: [FIRST, { id: 'synthetic-shadowless', name: 'Shadowless' }], ...patch });
const held = { id: null, name: null, status: 'review_required' };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cardsight ordinary Finish retains independent exact printing', () => {
  it.each(fixtures.flatMap(f => ['Normal', 'Regular', ' normal ', 'REGULAR', 'Ｎｏｒｍａｌ'].map(finish => ({ f, finish }))))(
    'selects unique 1st Edition for $f.name / $finish without rewriting originals', ({ f, finish }) => {
      const target = input(f, finish), provider = { ...card(f), parallels: [FIRST] };
      const before = JSON.stringify({ target, provider });
      expect(selectCardsightPokemonPartition(provider, target)).toEqual({ id: FIRST.id, name: FIRST.name, status: 'exact' });
      expect(JSON.stringify({ target, provider })).toBe(before);
    });
  it.each(['Normal', 'Regular'])('does not require a named %s parallel for an ordinary base', finish => {
    expect(selectCardsightPokemonPartition({ ...card(), parallels: [] }, input(fixtures[0], finish, { editionEra: 'Other' })))
      .toEqual({ id: null, name: null, status: 'base' });
  });
  it.each(['Normal', 'Regular'])('preserves duplicate exact edition ambiguity for %s', finish => {
    expect(selectCardsightPokemonPartition(detail({ parallels: [FIRST, { ...FIRST, id: 'another-id' }] }), input(fixtures[0], finish))).toEqual(held);
    expect(selectCardsightPokemonPartition(detail({ parallels: [] }), input(fixtures[0], finish))).toEqual(held);
    expect(selectCardsightPokemonPartition(detail({ parallels: [{ ...FIRST, id: '' }] }), input(fixtures[0], finish))).toEqual(held);
  });
  it.each(['Holo', 'Reverse Holo', 'Full Art Holo', 'Holofoil'])('retains ordinary versus independent target %s opposition', foil => {
    const provider = detail({ parallels: [FIRST, { id: 'synthetic-foil', name: foil }] });
    for (const finish of ['Normal', 'Regular']) {
      expect(selectCardsightPokemonPartition(provider, input(fixtures[0], finish, { finishVariant: foil }))).toEqual(held);
      expect(selectCardsightPokemonPartition(provider, input(fixtures[0], foil, { finishVariant: finish }))).toEqual(held);
    }
  });
  it.each(['Holo', 'Reverse Holo', 'Full Art Holo', 'Holofoil'])('retains ordinary versus independent provider %s opposition', foil => {
    for (const finish of ['Normal', 'Regular']) {
      expect(selectCardsightPokemonPartition(detail({ finish: foil }), input(fixtures[0], finish))).toEqual(held);
      expect(selectCardsightPokemonPartition(detail({ fields: [{ key: 'FINISH', value: foil }] }), input(fixtures[0], finish))).toEqual(held);
      expect(selectCardsightPokemonPartition(detail({ parallels: [{ ...FIRST, finish: foil }] }), input(fixtures[0], finish))).toEqual(held);
    }
  });
  it.each(['Normal Holo', 'Regular / Reverse Holo', 'Normal-ish', 'Normal\u0000', ['Normal'], { value: 'Normal' }, 'x'.repeat(4097)])(
    'does not broaden mixed, malformed or unresolved ordinary finish: %j', finish => {
      expect(selectCardsightPokemonPartition(detail(), input(fixtures[0], finish))).toEqual(held);
    });
  it.each(['edition', 'editionEra', 'printing'])('Normal is not a global placeholder for %s', key => {
    expect(selectCardsightPokemonPartition(detail(), input(fixtures[0], 'Normal', { [key]: 'Normal' }))).toEqual(held);
  });
  it('retains named carrier and wrapper opposition', () => {
    expect(selectCardsightPokemonPartition(detail(), input(fixtures[0], 'Normal', {
      aspects: [{ name: 'Finish', value: 'Regular', propertyValue: 'Reverse Holo' }],
    }))).toEqual(held);
  });
  it('does not infer Holo or ignore an unresolved edition', () => {
    expect(selectCardsightPokemonPartition(detail(), input(fixtures[0], 'Holo'))).toEqual(held);
    expect(selectCardsightPokemonPartition(detail(), input(fixtures[0], 'Normal', { edition: 'Unlimited' }))).toEqual(held);
  });
  it('keeps opposing provider ordinary aliases restrictive', () => {
    expect(selectCardsightPokemonPartition(detail({ finish: 'Normal', finishVariant: 'Reverse Holo' }), input())).toEqual(held);
  });
});

function provider(f = fixtures[0], patch = {}, catalogPatch = {}) {
  vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-ordinary-finish-key');
  const c = { ...card(f), ...catalogPatch }, d = { ...card(f), parallels: [FIRST], ...patch };
  const requests: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (value: string | URL | Request) => {
    const u = new URL(String(value)); requests.push(u);
    if (u.pathname === '/v1/catalog/cards') return Response.json({ cards: [c], total_count: 1, take: 5, skip: 0 });
    if (u.pathname === `/v1/catalog/cards/${c.id}`) return Response.json(d);
    if ([`/v1/pricing/${c.id}`, `/v1/marketplace/${c.id}`].includes(u.pathname)) return Response.json({ raw: { records: [] }, graded: [] });
    if (u.pathname.endsWith('/timeseries') || u.pathname.startsWith('/v1/population/card/')) return Response.json({});
    throw new Error('Unexpected synthetic HTTP ' + u.pathname);
  }));
  return requests;
}
describe('Actual Cardsight adapter ordinary finish acquisition boundary', () => {
  it.each(fixtures.flatMap(f => ['Normal', 'Regular'].map(finish => ({ f, finish }))))(
    'executes exact parallel market requests for $f.name / $finish and reports successful empty coverage', async ({ f, finish }) => {
      const requests = provider(f), target = input(f, finish), original = target.itemDetails;
      const result = await lookupCardsightAi(target);
      expect(result.parallel).toEqual({ id: FIRST.id, name: FIRST.name, status: 'exact' });
      expect(result.status).toBe('success');
      expect(result.diagnostics).toMatchObject({ acquisitionStage: 'complete', marketDataStatus: 'requested', pricingStatus: 200 });
      for (const endpoint of ['pricing', 'marketplace']) {
        expect(requests.find(u => u.pathname === `/v1/${endpoint}/${card(f).id}`)?.searchParams.get('parallel_id')).toBe(FIRST.id);
      }
      expect(result.sales).toEqual([]); expect(target.itemDetails).toBe(original);
    });
  it.each(['Holo', 'Reverse Holo'])('stops market requests for genuine target %s conflict', async finish => {
    const requests = provider(fixtures[0], { parallels: [FIRST, { id: 'foil-id', name: finish }] });
    const result = await lookupCardsightAi(input(fixtures[0], 'Normal', { finishVariant: finish }));
    expect(result.status).toBe('review_required'); expect(result.sales).toEqual([]);
    expect(requests.every(u => u.pathname.includes('/catalog/cards'))).toBe(true);
  });
  it.each([{ number: '56' }, { releaseName: 'Jungle' }, { name: 'Nidorina' }, { releaseYear: '2000' }])(
    'does not weaken independent catalog/detail identity: %j', async patch => {
      const requests = provider(fixtures[0], patch, patch);
      expect((await lookupCardsightAi(input())).status).toBe('review_required');
      expect(requests.every(u => u.pathname.includes('/catalog/cards'))).toBe(true);
    });
});
