import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupPokemonPriceTrackerPublicSearch, readPokemonPriceTrackerPublicSearch } from './pokemonPriceTrackerPublicSearch';

const card = { id: '263873', name: 'Charizard V (Alternate Full Art)', number: '154/172',
  set: { id: '2948', name: 'SWSH09: Brilliant Stars' }, language: 'english' };
const props = () => ({ pokemonCards: [card], searchName: 'Charizard 154', language: 'english', currentPage: 1, totalPages: 1 });
const page = (value: unknown) => `<html><body><script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify(['$', 'div', null, value])}\n`])})</script></body></html>`;
afterEach(() => vi.unstubAllGlobals());

describe('bounded provider public name/number discovery', () => {
  it('reads original provider facts without executing any script', () => {
    const before = JSON.stringify(card);
    const html = page(props()).replace('</body>', '<script>globalThis.PPT_SCRIPT_EXECUTED=true;fetch("https://example.test/")</script></body>');
    const fetcher = vi.fn(() => { throw new Error('No network permitted during parsing'); });
    vi.stubGlobal('fetch', fetcher);
    const result = readPokemonPriceTrackerPublicSearch(html, 'Charizard 154', 'english');
    expect(result).toMatchObject({ complete: true, error: null, cards: [{ ...card, tcgPlayerId: '263873',
      cardNumber: '154/172', setId: '2948', setName: 'SWSH09: Brilliant Stars' }] });
    expect(result.raw?.pokemonCards).toEqual([card]);
    expect(JSON.stringify(card)).toBe(before);
    expect((globalThis as any).PPT_SCRIPT_EXECUTED).toBeUndefined(); expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserves an independently equivalent named expansion alias', () => {
    const original = { ...card, setName: 'Brilliant Stars' };
    const result = readPokemonPriceTrackerPublicSearch(page({ ...props(), pokemonCards: [original] }), 'Charizard 154', 'english');
    expect(result).toMatchObject({ complete: true, error: null, cards: [{ ...original, tcgPlayerId: '263873', cardNumber: '154/172', setId: '2948' }] });
    expect(result.raw?.pokemonCards).toEqual([original]);
  });
  it.each([
    ['wrong query', { searchName: 'Charizard 153' }], ['wrong language', { language: 'japanese' }],
    ['more pages', { totalPages: 2 }], ['later page', { currentPage: 2 }],
    ['missing completion', { totalPages: undefined }], ['string completion', { totalPages: '1' }],
    ['nonarray population', { pokemonCards: {} }], ['over cap', { pokemonCards: [card, card, card, card] }],
    ['malformed row', { pokemonCards: [null] }], ['missing set', { pokemonCards: [{ ...card, set: null }] }],
    ['invalid ID', { pokemonCards: [{ ...card, id: '../263873' }] }],
    ['invalid set ID', { pokemonCards: [{ ...card, set: { ...card.set, id: 'javascript:1' } }] }],
    ['wrong member language', { pokemonCards: [{ ...card, language: 'japanese' }] }],
    ['missing name', { pokemonCards: [{ ...card, name: '' }] }], ['missing number', { pokemonCards: [{ ...card, number: '' }] }],
  ])('holds %s rather than inventing a complete exact catalog', (_label, changes) => {
    expect(readPokemonPriceTrackerPublicSearch(page({ ...props(), ...changes }), 'Charizard 154', 'english'))
      .toMatchObject({ complete: false, cards: [], error: expect.any(String) });
  });
  it('does not accept unrelated JSON or arbitrary executable expressions', () => {
    const html = '<script>self.__next_f.push(eval("not JSON"))</script><script type="application/ld+json">{"pokemonCards":[]}</script>';
    expect(readPokemonPriceTrackerPublicSearch(html, 'Charizard 154', 'english').complete).toBe(false);
  });
  it('holds conflicting result populations', () => {
    expect(readPokemonPriceTrackerPublicSearch(page(props()) + page({ ...props(), searchName: 'Charizard 153' }), 'Charizard 154', 'english').complete).toBe(false);
  });
  it.each([
    { tcgPlayerId: '999999' }, { cardNumber: '155/172' }, { setName: 'Base Set' }, { setId: '1' },
  ])('does not overwrite an opposing original public acquisition alias %j', alias => {
    expect(readPokemonPriceTrackerPublicSearch(page({ ...props(), pokemonCards: [{ ...card, ...alias }] }), 'Charizard 154', 'english'))
      .toMatchObject({ complete: false, cards: [], error: expect.any(String) });
  });
  it('keeps a complete empty population distinct from an unreadable page', () => {
    expect(readPokemonPriceTrackerPublicSearch(page({ ...props(), pokemonCards: [] }), 'Charizard 154', 'english'))
      .toMatchObject({ complete: true, cards: [], error: null });
    expect(readPokemonPriceTrackerPublicSearch('<html>Unavailable</html>', 'Charizard 154', 'english').complete).toBe(false);
  });
  it('rejects oversize HTML', () => {
    expect(readPokemonPriceTrackerPublicSearch('x'.repeat(1_000_001), 'Charizard 154', 'english').complete).toBe(false);
  });
  it('requests only the fixed provider origin without credentials or redirect following', async () => {
    const fetcher = vi.fn(async () => new Response(page(props()), { status: 200 })); vi.stubGlobal('fetch', fetcher);
    const result = await lookupPokemonPriceTrackerPublicSearch('Charizard 154', 'english');
    expect(result.complete).toBe(true);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://www.pokemonpricetracker.com/pokemon-prices?name=Charizard+154');
    expect(options.redirect).toBe('error'); expect(options.headers).toEqual({ Accept: 'text/html' });
  });
  it.each([403, 429, 500])('retains public HTTP %s as a failed incomplete lookup', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Unavailable', { status })));
    expect(await lookupPokemonPriceTrackerPublicSearch('Charizard 154', 'english'))
      .toMatchObject({ complete: false, cards: [], error: expect.stringContaining(String(status)) });
  });
  it('rejects an oversized streamed response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x'.repeat(1_000_001))));
    expect(await lookupPokemonPriceTrackerPublicSearch('Charizard 154', 'english')).toMatchObject({ complete: false, error: expect.stringContaining('bounded body limit') });
  });
});
