import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildCardsightCatalogQuery,
  buildCardsightMarketplaceParams,
  buildCardsightPricingParams,
  cardsightGradeIdForTarget,
  cardsightGradePartitionMessage,
  flattenCardsightMarketplace,
  flattenCardsightPricing,
  getCardsightApiKey,
  rankCardsightCatalogCandidates,
  selectCardsightParallel,
  splitCardsightMarketplacePartitions,
} from './cardsightAi';

const markMcgwirePsa10Pricing = JSON.parse(readFileSync(new URL('./fixtures/cardsight-mark-mcgwire-psa10-90d.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const markMcgwirePsa10 = {
  title: '1985 Topps Mark McGwire #401 PSA 10',
  category: 'sports_cards',
  grade: '10',
  certificationCompany: 'PSA',
};

const gradedSportsCard = {
  title: '1989 Upper Deck Ken Griffey Jr. #1 PSA 10',
  category: 'sports_cards',
  grade: '10',
  certificationCompany: 'PSA',
  itemDetails: JSON.stringify({
    year: '1989',
    manufacturer: 'Upper Deck',
    player: 'Ken Griffey Jr.',
    setName: '1989 Upper Deck',
    cardNumber: '1',
  }),
};

describe('Cardsight.ai Test AI adapter', () => {
  it('builds a bounded catalog lookup with the available stable card identity', () => {
    const query = buildCardsightCatalogQuery(gradedSportsCard);
    expect(query.categorySupported).toBe(true);
    expect(query.catalogLimit).toBe(5);
    expect(query.path).toContain('name=Ken+Griffey+Jr.');
    expect(query.path).toContain('number=1');
    expect(query.path).toContain('releaseName=Upper+Deck');
    expect(query.path).toContain('year=1989');
  });

  it('supports the bounded year-omitted retry used when Cardsight catalogs a season as 1986-87', () => {
    const target = {
      title: '1986 Fleer Michael Jordan Rookie PSA 10',
      category: 'sports_cards',
      grade: '10.00',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1986', manufacturer: 'Fleer', player: 'Michael Jordan', setName: 'Fleer', cardNumber: '57' }),
    };
    expect(buildCardsightCatalogQuery(target).path).toContain('year=1986');
    expect(buildCardsightCatalogQuery(target, { includeYear: false }).path).not.toContain('year=1986');
    expect(rankCardsightCatalogCandidates(target, [{ id: 'mj-1986', name: 'Michael Jordan', releaseName: 'Fleer', releaseYear: '1986-87', number: '57' }])[0]).toMatchObject({ exactIdentity: true, matched: expect.arrayContaining(['year']) });
  });

  it('does not treat a different release year as an exact catalog identity after the fallback', () => {
    const target = {
      title: '1986 Fleer Michael Jordan Rookie PSA 10',
      category: 'sports_cards',
      itemDetails: JSON.stringify({ year: '1986', player: 'Michael Jordan', setName: 'Fleer', cardNumber: '57' }),
    };
    const ranked = rankCardsightCatalogCandidates(target, [{ id: 'mj-2006', name: 'Michael Jordan', releaseName: 'Fleer', releaseYear: '2006-07', number: '57' }]);
    expect(ranked[0]).toMatchObject({ exactIdentity: false });
    expect(ranked[0]?.matched).not.toContain('year');
  });

  it('uses Cardsight release identity for a year-prefixed sports-card set so pricing can use the returned catalog UUID', () => {
    const query = buildCardsightCatalogQuery(gradedSportsCard);
    expect(query.identity.setName).toBe('Upper Deck');
    const ranked = rankCardsightCatalogCandidates(gradedSportsCard, [{
      id: 'd77ec206-d5e5-4f86-95c7-60a1b1cdc3ae',
      name: 'Ken Griffey Jr.',
      setName: 'Base Set',
      releaseName: 'Upper Deck',
      releaseYear: '1989',
      number: '1',
    }]);
    expect(ranked[0]).toMatchObject({ card: { id: 'd77ec206-d5e5-4f86-95c7-60a1b1cdc3ae' }, exactIdentity: true });
  });

  it('requires strict subject, set, and card-number alignment before selecting a catalog card', () => {
    const ranked = rankCardsightCatalogCandidates(gradedSportsCard, [
      { id: 'exact', name: 'Ken Griffey Jr.', setName: '1989 Upper Deck', number: '1', releaseYear: '1989' },
      { id: 'wrong-number', name: 'Ken Griffey Jr.', setName: '1989 Upper Deck', number: '2', releaseYear: '1989' },
      { id: 'wrong-player', name: 'Ken Griffey Sr.', setName: '1989 Upper Deck', number: '1', releaseYear: '1989' },
    ]);
    expect(ranked[0]).toMatchObject({ card: { id: 'exact' }, exactIdentity: true });
    expect(ranked.find((entry) => entry.card.id === 'wrong-number')?.exactIdentity).toBe(false);
    expect(ranked.find((entry) => entry.card.id === 'wrong-player')?.exactIdentity).toBe(false);
  });

  it('maps a Shadowless Pokémon listing to the Base release while retaining Shadowless as the required parallel', () => {
    const input = {
      title: 'Pokemon Charizard Shadowless #4 PSA 9',
      category: 'pokemon',
      grade: '9',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Shadowless', cardNumber: '4/102', editionEra: 'Shadowless', year: '1999' }),
    };
    const query = buildCardsightCatalogQuery(input);
    expect(query.path).not.toContain('releaseName=');
    expect(query.identity.setName).toBe('Base');
    expect(query.identity.variant).toBe('Shadowless');
    const ranked = rankCardsightCatalogCandidates(input, [{ id: 'base-charizard', name: 'Charizard', releaseName: 'Base', number: '4', releaseYear: '1999' }]);
    expect(ranked[0]?.exactIdentity).toBe(true);
    expect(selectCardsightParallel({ parallels: [{ id: 'shadowless', name: 'Shadowless' }] }, query.identity.variant)).toMatchObject({ id: 'shadowless', status: 'exact' });
  });

  it('requires an exact declared parallel before price, market, or population evidence is used', () => {
    expect(selectCardsightParallel({ parallels: [{ id: 'gold', name: 'Gold Refractor' }] }, 'Gold')).toEqual({ id: 'gold', name: 'Gold Refractor', status: 'exact' });
    expect(selectCardsightParallel({ parallels: [{ id: 'gold', name: 'Gold Refractor' }] }, 'Black')).toEqual({ id: null, name: null, status: 'review_required' });
    expect(selectCardsightParallel({ parallels: [{ id: 'gold', name: 'Gold Refractor' }] }, '')).toEqual({ id: null, name: null, status: 'base' });
  });

  it('keeps only the exact grading-company and grade partition for a graded item', () => {
    const sales = flattenCardsightPricing({
      graded: [
        { company_name: 'PSA', grades: [
          { grade_value: '10', grade_id: 'psa-10', records: [{ title: 'PSA 10 auction', price: 100, date: '2026-09-01', source: 'ebay', listing_type: 'auction' }] },
          { grade_value: '9', grade_id: 'psa-9', records: [{ title: 'PSA 9 auction', price: 50, date: '2026-09-01', source: 'ebay', listing_type: 'auction' }] },
        ] },
        { company_name: 'BGS', grades: [
          { grade_value: '10', grade_id: 'bgs-10', records: [{ title: 'BGS 10 auction', price: 200, date: '2026-09-01', source: 'ebay', listing_type: 'auction' }] },
        ] },
      ],
    }, gradedSportsCard);

    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ title: 'PSA 10 auction', certificationCompany: 'PSA', grade: '10', completed: true, saleStatus: 'completed', currency: 'USD', currencyBasis: 'provider_usd_default' });
  });

  it('resolves the provider grade UUID instead of inferring the grade from listing titles', () => {
    expect(cardsightGradeIdForTarget(markMcgwirePsa10Pricing, markMcgwirePsa10)).toBe('4c004b81-2c7d-4d29-b69a-dc8d2f477aeb');
  });

  it('builds bounded exact-grade pricing and marketplace requests without silently broadening a graded lookup', () => {
    const gradeId = '4c004b81-2c7d-4d29-b69a-dc8d2f477aeb';
    const pricing = buildCardsightPricingParams(null, gradeId);
    expect(Object.fromEntries(pricing)).toMatchObject({ period: '90d', listing_type: 'both', limit: '500', parallel_id: 'null', grade_id: gradeId });
    const marketplace = buildCardsightMarketplaceParams(null, gradeId);
    expect(Object.fromEntries(marketplace)).toMatchObject({ listing_type: 'both', limit: '500', parallel_id: 'null', grade_id: gradeId });
    expect(buildCardsightPricingParams(null).has('grade_id')).toBe(false);
  });

  it('reproduces the Cardsight website PSA 10 90-day result set as 15 exact, deduplicated records', () => {
    const sales = flattenCardsightPricing(markMcgwirePsa10Pricing, markMcgwirePsa10);
    expect(sales).toHaveLength(15);
    expect(new Set(sales.map((sale) => sale.url)).size).toBe(15);
    expect(sales.every((sale) => sale.certificationCompany === 'PSA' && sale.grade === '10' && sale.gradeId === '4c004b81-2c7d-4d29-b69a-dc8d2f477aeb')).toBe(true);
    expect(sales.filter((sale) => sale.completed)).toHaveLength(6);
    expect(sales.filter((sale) => !sale.completed)).toHaveLength(9);
    expect(sales.filter((sale) => sale.completed).every((sale) => sale.listingType === 'auction' && sale.priceBasis === 'realized')).toBe(true);
    expect(sales.filter((sale) => !sale.completed).every((sale) => sale.listingType === 'fixed' && sale.priceSemantics.includes('never a deterministic valuation input'))).toBe(true);
    expect(sales.some((sale) => sale.title.includes('PSA 9') || sale.title.includes('BGS'))).toBe(false);
  });

  it('treats numeric grade formatting such as 10.00 and 10 as equivalent', () => {
    const sales = flattenCardsightPricing({
      graded: [{ company_name: 'PSA', grades: [{ grade_value: '10', grade_id: 'psa-10', records: [{ title: 'PSA 10 auction', listing_type: 'auction' }] }] }],
    }, { grade: '10.00', certificationCompany: 'PSA' });
    expect(sales).toHaveLength(1);
    expect(sales[0]?.grade).toBe('10');
  });

  it('preserves explicitly reported Cardsight currency while defaulting omitted currency to USD', () => {
    const records = flattenCardsightPricing({
      raw: { records: [
        { title: 'Implicit USD sale', price: 100, listing_type: 'auction' },
        { title: 'Explicit USD sale', price: 101, currency: 'USD', listing_type: 'auction' },
        { title: 'Explicit EUR sale', price: 102, currency: 'EUR', listing_type: 'auction' },
      ] },
    }, {});
    expect(records).toMatchObject([
      { title: 'Implicit USD sale', currency: 'USD', currencyBasis: 'provider_usd_default' },
      { title: 'Explicit USD sale', currency: 'USD', currencyBasis: 'provider_reported' },
      { title: 'Explicit EUR sale', currency: 'EUR', currencyBasis: 'provider_reported' },
    ]);
  });

  it('labels fixed-price records as non-valuation asking-price context', () => {
    const sales = flattenCardsightPricing({
      raw: { records: [{ title: 'Buy it now', price: 100, date: '2026-09-01', source: 'ebay', listing_type: 'fixed' }] },
    }, {});
    expect(sales[0]).toMatchObject({ completed: false, saleStatus: 'active' });
    expect(sales[0]?.priceSemantics).toContain('context only');
  });

  it('retains raw and other-grade live listings as visible context without confusing them with the exact target grade', () => {
    const listings = flattenCardsightMarketplace({
      raw: { records: [
        { title: 'Raw live listing', price: 40, currency: 'USD', listing_type: 'fixed' },
        { title: '1985 Topps Mark McGwire PSA 10 live listing', price: 6500, currency: 'USD', listing_type: 'fixed' },
        { title: '1985 Topps Mark McGwire PSA 9 live listing', price: 1200, currency: 'USD', listing_type: 'fixed' },
      ] },
      graded: [{ company_name: 'PSA', grades: [
        { grade_value: '10', grade_id: 'psa-10', records: [{ title: 'PSA 10 live listing', price: 6500, currency: null, listing_type: 'fixed' }] },
        { grade_value: '9', grade_id: 'psa-9', records: [{ title: 'PSA 9 live listing', price: 1200, currency: 'USD', listing_type: 'auction' }] },
      ] }],
    }, gradedSportsCard);

    expect(listings).toHaveLength(5);
    expect(listings.find((listing) => listing.title === 'PSA 10 live listing')).toMatchObject({ cardsightGradePartition: 'exact', contextOnlyReason: null, currency: 'USD', currencyBasis: 'provider_usd_default' });
    expect(listings.find((listing) => listing.title.includes('PSA 10 live listing') && listing.title.startsWith('1985'))).toMatchObject({ cardsightGradePartition: 'exact', certificationCompany: 'PSA', grade: '10' });
    expect(listings.find((listing) => listing.title.includes('PSA 9 live listing') && listing.title.startsWith('1985'))).toMatchObject({ cardsightGradePartition: 'other_grade', certificationCompany: 'PSA', grade: '9' });
    expect(listings.filter((listing) => listing.cardsightGradePartition !== 'exact')).toHaveLength(3);
    expect(listings.filter((listing) => listing.cardsightGradePartition !== 'exact').every((listing) => listing.contextOnlyReason)).toBe(true);
  });

  it('uses only the exact grading-company and grade for the primary marketplace display', () => {
    const listings = [
      { title: 'PSA 10 live listing', cardsightGradePartition: 'exact' },
      { title: 'PSA 9 live listing', cardsightGradePartition: 'other_grade' },
      { title: 'BGS 10 live listing', cardsightGradePartition: 'other_grade' },
      { title: 'Raw live listing', cardsightGradePartition: 'raw' },
    ];
    const partitions = splitCardsightMarketplacePartitions(listings, gradedSportsCard);
    expect(partitions.primary.map((listing) => listing.title)).toEqual(['PSA 10 live listing']);
    expect(partitions.secondary.map((listing) => listing.title)).toEqual(['PSA 9 live listing', 'BGS 10 live listing', 'Raw live listing']);
  });

  it('explains when the exact card has pricing data but no records in the requested grade partition', () => {
    const message = cardsightGradePartitionMessage({
      raw: { records: [{ title: 'Raw fixed-price record' }] },
      graded: [{ company_name: 'PSA', grades: [
        { grade_value: '6', records: [{}] },
        { grade_value: '8', records: [{}] },
        { grade_value: '9', records: [{}] },
      ] }],
    }, { grade: '10.00', certificationCompany: 'PSA' });
    expect(message).toContain('exact catalog card was found');
    expect(message).toContain('none matched PSA 10.00');
    expect(message).toContain('Available PSA grades');
    expect(cardsightGradePartitionMessage({ graded: [{ company_name: 'PSA', grades: [{ grade_value: '10', records: [{ title: 'PSA 10 sale' }] }] }] }, { grade: '10.00', certificationCompany: 'PSA' })).toBeNull();
  });

  it('only reads the configured Cardsight.ai key from server-side environment', () => {
    expect(getCardsightApiKey({ CARDSIGHT_API_KEY: ' cardsight_example ' } as NodeJS.ProcessEnv)).toBe('cardsight_example');
    expect(getCardsightApiKey({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it('keeps full pricing, time-series, marketplace, and population payloads distinct', async () => {
    const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('./cardsightAi.ts', import.meta.url), 'utf8'));
    expect(source).toContain('/pricing/${encodeURIComponent(cardId)}?');
    expect(source).toContain('/pricing/${encodeURIComponent(cardId)}/timeseries?');
    expect(source).toContain("const PRICING_TIMESERIES_INTERVAL = 'monthly'");
    expect(source).toContain('interval: PRICING_TIMESERIES_INTERVAL');
    expect(source).toContain('/marketplace/${encodeURIComponent(cardId)}?');
    expect(source).toContain('/population/card/${encodeURIComponent(cardId)}');
    expect(source).toContain('pricingDetails: pricing.payload');
    expect(source).toContain('pricingTimeseriesDetails: pricingTimeseries.payload');
    expect(source).toContain('marketplaceDetails: marketplace.payload');
    expect(source).toContain('populationDetails: population.payload');
    expect(source).toContain("const PRICING_PERIOD = '90d'");
    expect(source).toContain("parallelParams.set('grade_id', providerGradeId)");
    expect(source).toContain("timeseriesParams.set('grade_id', providerGradeId)");
    expect(source).toContain('const providerGradeId = cardsightGradeIdForTarget(marketplace.payload, input)');
  });
});
