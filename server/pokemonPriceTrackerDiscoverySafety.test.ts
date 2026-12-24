import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupPokemonPriceTracker } from './pokemonPriceTracker';
const target = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon',
  grade: '7', certificationCompany: 'BGS', itemDetails: JSON.stringify({ cardName: 'Rayquaza', cardNumber: 'SL10',
    setName: 'Call of Legends', finish: 'Holo', language: 'English' }) };
const shiny = { tcgPlayerId: '88629', name: 'Rayquaza (Shiny)', setName: 'Call of Legends', cardNumber: 'SL10' };
const ordinary = { tcgPlayerId: '88628', name: 'Rayquaza', setName: 'Call of Legends', cardNumber: '20/95' };
const emptyPublic = `<script>self.__next_f.push(${JSON.stringify([1, '1:' + JSON.stringify(['$', 'div', null, {
  pokemonCards: [], searchName: 'Rayquaza SL10', language: 'english', currentPage: 1, totalPages: 1 }]) + '\n'])})</script>`;
function provider(primary: unknown, fallback: unknown = { data: [], metadata: { hasMore: false } }) {
  vi.stubEnv('POKEMON_PRICE_TRACKER_API_KEY', 'offline-discovery-safety');
  let searches = 0;
  const fetcher = vi.fn(async (href: any) => {
    const url = new URL(String(href));
    if (url.pathname === '/api/v2/cards') return Response.json(++searches === 1 ? primary : fallback);
    if (url.pathname === '/pokemon-prices') return new Response(emptyPublic);
    if (url.pathname.startsWith('/api/v2/cards/')) return Response.json({ data: { ...shiny, prices: { primaryPrinting: 'Holofoil' }, ebay: { salesByGrade: { bgs7: { count: 4, averagePrice: 1500 } } } } });
    if (url.pathname === '/api/v2/population') return Response.json({ message: 'Business required' }, { status: 403 });
    throw new Error('Unexpected offline request');
  });
  vi.stubGlobal('fetch', fetcher); return fetcher;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('catalog completeness and original identity claims', () => {
  it('does not inherit complete-empty primary authority for a truncated exact fallback', async () => {
    provider({ data: [], metadata: { hasMore: false } }, { data: [shiny], metadata: { hasMore: true, total: 313 } });
    const result = await lookupPokemonPriceTracker(target);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
  });
  it('does not authorize an API-only identity absent from the complete public population', async () => {
    provider({ data: [shiny], metadata: { hasMore: true, total: 313 } });
    const result = await lookupPokemonPriceTracker(target);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
    expect(result.candidates.some(candidate => candidate.card.tcgPlayerId === '88629')).toBe(true);
  });
  it('holds an exact-compatible conflicting ID group instead of silently selecting the other exact ID', async () => {
    provider({ data: [shiny, { ...shiny, tcgPlayerId: '88630' }, { ...ordinary, tcgPlayerId: '88630' }], metadata: { hasMore: false } });
    const result = await lookupPokemonPriceTracker(target);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull(); expect(result.detail).toBeNull();
  });
  it('preserves same-ID fallback contradictions rather than dropping the later representation', async () => {
    provider({ data: [{ ...ordinary, tcgPlayerId: '88629' }], metadata: { hasMore: false } }, { data: [shiny], metadata: { hasMore: false } });
    const result = await lookupPokemonPriceTracker(target);
    expect(result.status).toBe('review_required'); expect(result.selected).toBeNull(); expect(result.candidates).toHaveLength(2);
  });
});
