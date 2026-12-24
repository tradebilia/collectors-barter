import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPokemonPriceTrackerQuery,
  getPokemonPriceTrackerApiKey,
  lookupPokemonPriceTracker,
  rankPokemonPriceTrackerCandidates,
} from './pokemonPriceTracker';

const pokemonListing = {
  title: 'Pokémon Charizard Base Set 4/102 Holo PSA 9',
  category: 'pokemon', grade: '9', certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', variant: 'Holofoil', language: 'English' }),
};
const rayquaza = {
  title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7',
  category: 'pokemon', grade: '7.00', certificationCompany: 'BGS',
  itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', editionEra: 'Other', finish: 'Holo', language: 'English' }),
};
// Independently declared provider language, never copied from the requested target.
const shiny = { tcgPlayerId: '88629', name: 'Rayquaza (Shiny)', setName: 'Call of Legends', cardNumber: 'SL10', totalSetNumber: null, language: 'English' };
const ordinary = { tcgPlayerId: '88628', name: 'Rayquaza', setName: 'Call of Legends', cardNumber: '20/95', totalSetNumber: null, language: 'English' };
const bgs7 = { count: 4, averagePrice: 1744.3, medianPrice: 1652.5, minPrice: 1211, maxPrice: 2461.2 };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function mockProvider(primary: unknown[], fallback: unknown[] = []) {
  let searches = 0;
  const fetcher = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v2/cards') return response({ data: ++searches === 1 ? primary : fallback, metadata: { hasMore: false } });
    if (url.pathname === '/api/v2/cards/88629') return response({ data: { ...shiny, ebay: { salesByGrade: { bgs7, psa7: { count: 8, averagePrice: 900 } } } }, metadata: { planRestrictions: { limitedTo: '3 days' } } });
    if (url.pathname === '/api/v2/population') return response({ message: 'Business plan required' }, 403);
    throw new Error(`Unexpected request: ${url.pathname}`);
  });
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', 'offline-provider-key');
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Pokémon Price Tracker sandbox adapter', () => {
  it('discovers using only name and number while retaining set/printing separately', () => {
    expect(buildPokemonPriceTrackerQuery(pokemonListing)).toEqual(expect.objectContaining({
      query: 'Charizard 4/102', language: 'english', candidateLimit: 3,
      identity: expect.objectContaining({ cardName: 'Charizard', cardNumber: '4/102', setName: 'Base Set', variant: 'Holofoil' }),
    }));
    expect(buildPokemonPriceTrackerQuery(rayquaza).query).toBe('Rayquaza SL10');
    expect(buildPokemonPriceTrackerQuery(rayquaza).identity.variant).toBe('Holo');
  });

  it.each([
    ['Magikarp & Wailord', 'Magikarp'], ['Magikarp and Wailord', 'Magikarp'],
    ['Magikarp + Wailord', 'Magikarp'], ['Magikarp/Wailord', 'Magikarp'],
    ['Mr. Mime & Mime Jr.', 'Mr. Mime'], ['Tapu Koko AND Tapu Lele', 'Tapu Koko'],
  ])('uses the first complete character only for source discovery: %s', (cardName, first) => {
    const input = { ...pokemonListing, itemDetails: JSON.stringify({ cardName, cardNumber: '161', setName: 'Team Up', language: 'English' }) };
    const before = JSON.stringify(input), query = buildPokemonPriceTrackerQuery(input);
    expect(query.query).toBe(`${first} 161`);
    expect(query.identity.cardName).toBe(cardName);
    expect(JSON.stringify(input)).toBe(before);
    expect(query.candidateLimit).toBe(3);
  });
  it.each(['Charizard', 'Mr. Mime', 'Sandshrew', 'Ho-Oh', 'Magikarp &', '& Wailord', 'Magikarp & Wailord & Pikachu'])('does not shorten a single or malformed character name: %s', cardName => {
    const query = buildPokemonPriceTrackerQuery({ ...pokemonListing, itemDetails: JSON.stringify({ cardName, cardNumber: '161', setName: 'Team Up' }) });
    expect(query.query).toBe(`${cardName} 161`);
    expect(query.identity.cardName).toBe(cardName);
  });

  it('admits a provider candidate only after exact name, set, and card-number alignment', () => {
    const ranked = rankPokemonPriceTrackerCandidates(pokemonListing, [
      { tcgPlayerId: '100001', name: 'Charizard', setName: 'Base Set', cardNumber: '004/102', totalSetNumber: null, language: 'English', prices: { primaryPrinting: 'Holofoil' }, printingsAvailable: ['Holofoil'] },
      { tcgPlayerId: '100002', name: 'Charizard', setName: 'Base Set 2', cardNumber: '4', totalSetNumber: '130', language: 'English' },
      { tcgPlayerId: '100003', name: 'Charizard', setName: 'Base Set', cardNumber: '3', totalSetNumber: '102', language: 'English' },
    ]);
    expect(ranked[0]).toEqual(expect.objectContaining({ card: expect.objectContaining({ tcgPlayerId: '100001' }), exactIdentity: true }));
    expect(ranked.find(candidate => candidate.card.tcgPlayerId === '100002')?.exactIdentity).toBe(false);
    expect(ranked.find(candidate => candidate.card.tcgPlayerId === '100003')?.exactIdentity).toBe(false);
  });

  it('does not treat name-only results as exact identity matches', () => {
    expect(rankPokemonPriceTrackerCandidates(pokemonListing, [{ tcgPlayerId: 'name-only', name: 'Charizard', setName: 'Unknown Set', cardNumber: '4', totalSetNumber: '102' }])[0]?.exactIdentity).toBe(false);
  });

  it('reads the provider key only from the server-side environment', () => {
    expect(getPokemonPriceTrackerApiKey({ POKEMON_PRICE_TRACKER_API_KEY: ' test-token ' } as NodeJS.ProcessEnv)).toBe('test-token');
    expect(getPokemonPriceTrackerApiKey({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it('accepts the exact source catalog Shiny suffix only with independent target evidence', () => {
    const original = JSON.stringify(shiny);
    expect(rankPokemonPriceTrackerCandidates(rayquaza, [shiny])[0].exactIdentity).toBe(true);
    expect(JSON.stringify(shiny)).toBe(original);
    expect(rankPokemonPriceTrackerCandidates({ ...rayquaza, title: 'Rayquaza #SL10 BGS7' }, [shiny])[0].exactIdentity).toBe(false);
  });

  it.each(['Not Shiny Rayquaza', 'Non-Shiny Rayquaza', 'Maybe Shiny Rayquaza', 'Rayquaza Shiny style', 'Rayquaza without Shiny'])('does not infer Shiny evidence from %s', title => {
    expect(rankPokemonPriceTrackerCandidates({ ...rayquaza, title }, [shiny])[0].exactIdentity).toBe(false);
  });

  it.each([
    { ...shiny, name: 'Rayquaza GX' }, { ...shiny, name: 'Rayquaza ex' },
    { ...shiny, name: 'Mega Rayquaza (Shiny)' }, { ...shiny, cardNumber: 'SL1' },
    { ...shiny, cardNumber: '10' }, { ...shiny, setName: 'Call of Legends 2' },
    { ...shiny, setName: 'Call of Legends Promo' }, ordinary,
  ])('retains distinct catalog identity restrictions: %j', candidate => {
    expect(rankPokemonPriceTrackerCandidates(rayquaza, [candidate])[0].exactIdentity).toBe(false);
  });

  it('does not ignore an explicitly supplied card-number denominator', () => {
    const target = { ...pokemonListing, itemDetails: JSON.stringify({ cardName: 'Charizard', cardNumber: '4/102', setName: 'Base Set' }) };
    expect(rankPokemonPriceTrackerCandidates(target, [{ name: 'Charizard', cardNumber: '4/130', setName: 'Base Set' }])[0].exactIdentity).toBe(false);
    expect(rankPokemonPriceTrackerCandidates(target, [{ name: 'Charizard', cardNumber: '4', totalSetNumber: null, setName: 'Base Set' }])[0].exactIdentity).toBe(false);
  });

  it('selects the exact Rayquaza and returns BGS7 context without manufacturing listings', async () => {
    const fetcher = mockProvider([ordinary, shiny]);
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('success');
    expect(result.selected?.card.tcgPlayerId).toBe('88629');
    expect((result as any).gradeReference).toMatchObject({ key: 'bgs7', label: 'BGS 7', status: 'available', summary: bgs7, soldListings: [], individualListingsStatus: 'not_returned' });
    expect(result.population.status).toBe('unavailable_for_plan');
    expect(result.sales).toEqual([]);
    expect(result.context).toEqual([]);
    expect(result.valuationWindow.status).toBe('individual_listings_not_returned');
    expect(result).not.toHaveProperty('listings');
    const urls = fetcher.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls[0].searchParams.get('search')).toBe('Rayquaza SL10');
    expect(urls[0].searchParams.has('set')).toBe(false);
    expect(urls.filter(url => url.pathname === '/api/v2/cards')).toHaveLength(1);
  });

  it('tries the bounded fallback after nonempty primary results fail exact identity', async () => {
    const fetcher = mockProvider([ordinary], [shiny]);
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('success');
    expect(result.candidates).toHaveLength(2);
    const searches = fetcher.mock.calls.map(([url]) => new URL(String(url))).filter(url => url.pathname === '/api/v2/cards');
    expect(searches).toHaveLength(2);
    expect(searches[1].searchParams.get('search')).toBe('Rayquaza');
    expect(searches[1].searchParams.get('set')).toBe('Call of Legends');
    expect(searches.every(url => url.searchParams.get('limit') === '3')).toBe(true);
  });

  it('does not arbitrarily select between distinct exact catalog IDs', async () => {
    const fetcher = mockProvider([shiny, { ...shiny, tcgPlayerId: '100004' }]);
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('review_required');
    expect(result.selected).toBeNull();
    expect(fetcher.mock.calls.every(([url]) => new URL(String(url)).pathname === '/api/v2/cards')).toBe(true);
  });

  it('keeps fallback HTTP failure distinct from a completed empty search', async () => {
    const fetcher = mockProvider([]);
    fetcher.mockImplementationOnce(async () => response({ data: [] })).mockImplementationOnce(async () => response({ error: 'rate limited' }, 429));
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toContain('rate limited');
    expect(result.detail).toBeNull();
  });

  it('does not replace a missing BGS7 summary with PSA7', async () => {
    mockProvider([shiny]);
    const result = await lookupPokemonPriceTracker({ ...rayquaza, title: rayquaza.title.replace('BGS 7', 'BGS 6'), grade: '6' });
    expect((result as any).gradeReference).toMatchObject({ key: 'bgs6', status: 'not_returned', summary: null });
  });

  it('does not substitute a title grade when supplied target grade conflicts', async () => {
    mockProvider([shiny]);
    const result = await lookupPokemonPriceTracker({ ...rayquaza, grade: '6' });
    expect((result as any).gradeReference).toMatchObject({ key: null, status: 'target_grade_unavailable', summary: null });
  });

  it('uses an unambiguous grader-bound title grade only for labeled reference context when metadata grade is absent', async () => {
    mockProvider([shiny]);
    const result = await lookupPokemonPriceTracker({ ...rayquaza, grade: undefined });
    expect((result as any).gradeReference).toMatchObject({ key: 'bgs7', gradeSource: 'title', summary: bgs7 });
  });

  it.each([null, '{malformed', '{}', JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10' })])('does not send broad empty or incomplete identity requests for %s', async itemDetails => {
    const fetcher = mockProvider([]);
    const result = await lookupPokemonPriceTracker({ ...rayquaza, itemDetails });
    expect(result.status).toBe('review_required');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps unreadable successful provider responses distinct from no catalog results', async () => {
    const fetcher = mockProvider([]);
    fetcher.mockImplementationOnce(async () => new Response('not JSON', { status: 200 }));
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/unreadable|incomplete/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('never considers different EX expansions equal merely because they share an EX mechanic', () => {
    const input = { ...rayquaza, title: 'Rayquaza #3', itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: '3', setName: 'EX Dragon' }) };
    expect(rankPokemonPriceTrackerCandidates(input, [{ name: 'Rayquaza', cardNumber: '3', setName: 'EX Deoxys' }])[0].exactIdentity).toBe(false);
  });

  it('retains independently labeled conflicting title grades without a grader token', async () => {
    mockProvider([shiny]);
    const result = await lookupPokemonPriceTracker({ ...rayquaza, title: rayquaza.title + ' Grade 6' });
    expect((result as any).gradeReference).toMatchObject({ key: null, status: 'target_grade_unavailable', summary: null });
  });

  it.each([null, 'garbage', {}, [null], ['garbage'], [[]]].map(data => ({ data })))('does not classify malformed catalog data $data as an empty successful search', async ({ data }) => {
    const fetcher = mockProvider([]);
    fetcher.mockImplementationOnce(async () => response({ data }));
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/unreadable|incomplete/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'garbage', {}, [], { unexpected: true }, { ...ordinary, ebay: { salesByGrade: { bgs7 } } }].map(data => ({ data })))('retains selected catalog context as partial when detail data is malformed: $data', async ({ data }) => {
    const fetcher = mockProvider([shiny]);
    fetcher.mockImplementationOnce(async () => response({ data: [shiny] })).mockImplementationOnce(async () => response({ data }));
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('partial');
    expect(result.selected?.card.tcgPlayerId).toBe('88629');
    expect(result.detail).toBeNull();
    expect((result as any).gradeReference.summary).toBeNull();
    expect(result.raw.detail).toEqual({ data });
    expect(result.messages.join(' ')).toMatch(/unreadable|incomplete|identity/i);
  });

  it('still recognizes an actual empty search array as a completed bounded empty lookup', async () => {
    const fetcher = mockProvider([]);
    const result = await lookupPokemonPriceTracker(rayquaza);
    expect(result.status).toBe('not_found');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['Base', 'Base Set'], ['Scarlet & Violet', 'Scarlet and Violet Base Set'],
    ['Stellar Crown', 'Scarlet & Violet Stellar Crown'], ['Shining Fates', 'Shining Fates Shiny Vault'],
  ])('preserves the bounded documented expansion alias %s / %s', (targetSet, catalogSet) => {
    const input = { ...rayquaza, itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10', setName: targetSet, language: 'English' }) };
    expect(rankPokemonPriceTrackerCandidates(input, [{ ...shiny, setName: catalogSet }])[0].exactIdentity).toBe(true);
  });
});
