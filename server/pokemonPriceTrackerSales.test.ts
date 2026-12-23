import { describe, expect, it } from 'vitest';
import { projectPokemonPriceTrackerSales, pokemonPriceTrackerSaleDate } from './pokemonPriceTrackerSales';
const NOW = new Date('2026-12-23T03:00:00Z');
const DAY = 86_400_000;
const sale = (patch: Record<string, any> = {}) => ({ listingId: '176000000154',
  title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7 English',
  price: 1500, soldDate: '2026-11-16T04:41:07Z', url: 'https://www.ebay.com/itm/176000000154',
  listingType: 'auction', bestOfferAccepted: false, shippingCost: 12, source: 'ebay', ...patch });
const packet = (members: unknown = [sale()]) => ({ status: 'success', selected: { exactIdentity: true },
  gradeReference: { key: 'bgs7' }, detail: { name: 'Catalog title is not a listing', imageUrl: 'https://example.test/catalog.jpg',
    ebay: { salesByGrade: { bgs7: { count: 400, averagePrice: 1700, lastSaleDate: NOW.toISOString() } },
      soldListings: { bgs7: members, psa10: [sale({ price: 9999 })] } } } });
describe('Pokémon Price Tracker actual sale projection', () => {
  it('projects only real exact-grade members without synthetic summary sales or target/catalog identity', () => {
    const original = packet(), before = JSON.stringify(original);
    const result = projectPokemonPriceTrackerSales(original, NOW);
    expect(result.sales).toHaveLength(1); expect(result.context).toEqual([]);
    expect(result.sales[0]).toMatchObject({ sourceId: 'pokemon_price_tracker', sourceEndpoint: 'soldListings',
      saleId: '176000000154', price: 1500, currency: 'USD', shippingCost: 12, buyerPremium: 'included', recency: 'recent' });
    expect(result.sales[0].imageUrl).toBeNull(); expect(result.sales[0]).not.toHaveProperty('grade');
    expect(result.sales[0]).not.toHaveProperty('cardName'); expect(result.sales[0]).not.toHaveProperty('identityApproval');
    expect(result.sales[0].raw).toEqual(sale()); expect(JSON.stringify(original)).toBe(before);
  });
  it('includes exactly 365 elapsed days, but routes even one millisecond older to history', () => {
    for (const [age, recency] of [[365 * DAY, 'recent'], [365 * DAY + 1, 'historical'], [366 * DAY, 'historical']] as const) {
      const result = projectPokemonPriceTrackerSales(packet([sale({ soldDate: new Date(NOW.getTime() - age).toISOString() })]), NOW);
      expect(result.sales[0].recency).toBe(recency);
      expect(result.valuationWindow[recency === 'recent' ? 'recent' : 'historical']).toBe(1);
    }
  });
  it.each([undefined, null, '', 'not-a-date', '2026-02-30', '12/16/2026', '2026-12-24T00:00:00Z'])('holds invalid/missing/future date %j without borrowing aggregate dates', soldDate => {
    const result = projectPokemonPriceTrackerSales(packet([sale({ soldDate })]), NOW);
    expect(result.sales).toEqual([]); expect(result.context).toHaveLength(1);
    expect(result.context[0].date).toBeNull(); expect(result.context[0].recency).toBe('undated');
    expect(pokemonPriceTrackerSaleDate(soldDate, NOW).date).toBeNull();
  });
  it.each([0, -1, null, true, '1500', {}, Infinity, NaN])('never coerces unknown or malformed price %j into a sale', price => {
    const result = projectPokemonPriceTrackerSales(packet([sale({ price })]), NOW);
    expect(result.sales).toEqual([]); expect(result.context[0].price).toBeNull();
  });
  it.each([{ source: 'unknown' }, { currency: 'EUR' }, { currency: null }, { bestOfferAccepted: true },
    { bestOfferAccepted: undefined }, { completed: false }, { saleStatus: 'cancelled' }, { title: '' }])('holds unresolved source/economics/completion %j', patch => {
    const result = projectPokemonPriceTrackerSales(packet([sale(patch)]), NOW);
    expect(result.sales).toEqual([]); expect(result.context[0].evidenceDisposition).toBe('context_only');
  });
  it('keeps the already premium-inclusive Fanatics paid amount unchanged', () => {
    const result = projectPokemonPriceTrackerSales(packet([sale({ source: 'fanatics', listingId: 'fanatics:paid-1',
      url: 'https://sales-history.fanaticscollect.com/paid-1', price: 1800 })]), NOW);
    expect(result.sales[0]).toMatchObject({ price: 1800, priceBasis: 'realized', buyerPremium: 'included', originMarketplace: 'fanatics' });
  });
  it.each([{ confirmed: false }, { saleStatus: 'completed', status: 'cancelled' },
    { url: 'https://sales-history.fanaticscollect.com/paid-1' }, { url: 'https://www.ebay.com/itm/176000000999' },
    { source: 'fanatics', listingId: 'fanatics:paid-1', url: 'https://sales-history.fanaticscollect.com/paid-1',
      priceBasis: 'hammer', buyerPremium: 'excluded', buyerPremiumIncluded: false }])(
    'does not overwrite explicit original completion, transaction or financial contradictions: %j', patch => {
      const raw = sale(patch), result = projectPokemonPriceTrackerSales(packet([raw]), NOW);
      expect(result.sales).toEqual([]); expect(result.context).toHaveLength(1);
      expect(result.context[0].raw).toEqual(raw); expect(result.context[0].price).toBe(1500);
    });
  it('retains valid siblings when a JSON status object cannot be converted to a scalar', () => {
    const bad = sale({ saleStatus: { toString: 'cancelled' } });
    const result = projectPokemonPriceTrackerSales(packet([sale(), bad, sale({ listingId: '176000000155', url: null })]), NOW);
    expect(result.sales).toHaveLength(2); expect(result.context).toHaveLength(1);
    expect(result.context[0].raw).toEqual(bad);
    expect(result.valuationWindow).toMatchObject({ returned: 3, malformed: 1, held: 1, status: 'malformed_listings' });
  });
  it('allows an actual listingId without requiring or fabricating a URL', () => {
    const result = projectPokemonPriceTrackerSales(packet([sale({ url: null })]), NOW);
    expect(result.sales).toHaveLength(1); expect(result.sales[0].url).toBeNull();
  });
  it('does not create rows when a Free/API response contains lifetime aggregates without individual records', () => {
    const original: any = packet(); delete original.detail.ebay.soldListings;
    const result = projectPokemonPriceTrackerSales(original, NOW);
    expect(result.sales).toEqual([]); expect(result.context).toEqual([]);
    expect(result.valuationWindow).toMatchObject({ status: 'individual_listings_not_returned', returned: 0, recent: 0 });
  });
  it('distinguishes actual empty member arrays from plan-gated missing arrays and malformed arrays', () => {
    expect(projectPokemonPriceTrackerSales(packet([]), NOW).valuationWindow.status).toBe('ready');
    expect(projectPokemonPriceTrackerSales(packet({ count: 4 }), NOW).valuationWindow.status).toBe('malformed_listings');
    const mixed = projectPokemonPriceTrackerSales(packet([sale(), null, [], 'bad']), NOW);
    expect(mixed.sales).toHaveLength(1); expect(mixed.valuationWindow).toMatchObject({ returned: 4, malformed: 3, status: 'malformed_listings' });
  });
  it.each([{ selected: null }, { status: 'partial' }, { detail: null }, { gradeReference: { key: null } }])('does not consume members without independently established catalog and grade scope: %j', patch => {
    const result = projectPokemonPriceTrackerSales({ ...packet(), ...patch }, NOW);
    expect(result.sales).toEqual([]); expect(result.context).toEqual([]);
  });
});
