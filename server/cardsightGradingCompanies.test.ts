import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRADING_COMPANIES_BY_CATEGORY } from '../client/src/lib/formFieldDefinitions';
import { lookupCardsightAi, type CardsightLookupInput } from './cardsightAi';

type Row = Record<string, unknown>;
const CARD_ID = 'synthetic-grader-card';
const GRADE_ID = 'synthetic-selected-grade';
const CATEGORIES = ['sports_cards', 'pokemon'] as const;
const LABELS = ['PSA', 'BGS', 'SGC', 'CGC Cards', 'TAG Grading', 'HGA', 'Arena Club', 'Degree',
  'ACE', 'ISA', 'GMA', 'Rare Edition', 'FCG', 'MNT', 'KSA', 'PGA', 'RCG', 'OnlyGraded',
  'Diamond Service Grading', 'CGA Card Grading', 'TRCG', 'Pokegrade', 'Tree Frog', 'AP', 'PRO', 'GEM', 'GAI', 'PCI', 'WCG'];
const providerLabel = (label: string) => label === 'CGC Cards' ? 'CGC' : label === 'TAG Grading' ? 'TAG' : label;
const card = { id: CARD_ID, name: 'Synthetic Subject', number: '1', releaseName: 'Synthetic Release', releaseYear: '2024' };
const record = (id: string, patch: Row = {}): Row => ({ id, title: `Synthetic card ${id}`, price: 100,
  date: '2026-11-01', listing_type: 'auction', source: 'synthetic-market', currency: 'USD',
  url: `https://example.test/${id}`, image_url: `https://example.test/${id}.jpg`, ...patch });
const group = (company: unknown, grade: string, id = GRADE_ID, rows: Row[] = [record('selected')]): Row =>
  ({ company_name: company, grades: [{ grade_value: grade, grade_id: id, records: rows }] });
function input(category: string, company: unknown, grade = '10.00'): CardsightLookupInput {
  return { title: 'Synthetic card identity', category, certificationCompany: company as string, grade,
    itemDetails: JSON.stringify({ year: '2024', player: 'Synthetic Subject', cardName: 'Synthetic Subject',
      setName: 'Synthetic Release', cardNumber: '1', isGraded: 'yes' }) };
}
function provider(companies: Row[], options: { raw?: Row[]; populationCompanies?: unknown[] } = {}) {
  vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-offline-key');
  const market = { graded: companies, raw: { records: options.raw ?? [] } };
  const population = { total_population: 300, base: { total_population: 200,
    grading_companies: (options.populationCompanies ?? companies.map(g => g.company_name)).map(name =>
      ({ name, total_population: 17, last_synced_at: '2026-11-01', grading_types: [{ name: 'Card', grades: [] }] })) } };
  const originals = JSON.stringify({ market, population });
  const requests: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (value: string | URL | Request) => {
    const url = new URL(String(value));
    expect(url.origin).toBe('https://api.cardsight.ai'); requests.push(url);
    if (url.pathname === '/v1/catalog/cards') return Response.json({ cards: [card], total_count: 1, skip: 0 });
    if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json({ ...card, parallels: [] });
    if (url.pathname === `/v1/marketplace/${CARD_ID}` || url.pathname === `/v1/pricing/${CARD_ID}`) return Response.json(market);
    if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ records: [] });
    if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json(population);
    throw new Error('Unexpected synthetic fetch: ' + url.pathname);
  }));
  return { requests, unchanged: () => expect(JSON.stringify({ market, population })).toBe(originals) };
}
function expectSelected(result: Awaited<ReturnType<typeof lookupCardsightAi>>, requests: URL[], company: unknown, grade = '10') {
  expect(result.status).toBe('success');
  expect(result.sales).toHaveLength(1);
  expect(result.sales[0]).toMatchObject({ certificationCompany: company, grade, gradeId: GRADE_ID, cardsightGradePartition: 'exact' });
  expect(result.activeListings).toHaveLength(1);
  expect(result.activeListings[0]).toMatchObject({ certificationCompany: company, grade, cardsightGradePartition: 'exact', contextOnlyReason: null });
  expect(result.population?.data?.gradingCompany).toMatchObject({ name: company, totalPopulation: 17 });
  expect(result.messages.some(message => message.startsWith('Cardsight.ai grade partition:'))).toBe(false);
  for (const endpoint of [`/v1/pricing/${CARD_ID}`, `/v1/pricing/${CARD_ID}/timeseries`]) {
    expect(requests.find(url => url.pathname === endpoint)?.searchParams.get('grade_id')).toBe(GRADE_ID);
  }
  expect(requests.filter(url => url.pathname === `/v1/marketplace/${CARD_ID}`).map(url => url.searchParams.get('grade_id'))).toEqual([null, GRADE_ID]);
}
function expectUnselected(result: Awaited<ReturnType<typeof lookupCardsightAi>>, requests: URL[]) {
  expect(result.sales).toEqual([]);
  expect(result.activeListings.every(row => row.cardsightGradePartition !== 'exact')).toBe(true);
  expect(result.population?.data?.gradingCompany ?? null).toBeNull();
  expect(requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cardsight whole-company lookup regression (synthetic, no live company coverage claims)', () => {
  it('checks the exact 29 current sports and Pokémon dropdown labels without changing the Other/custom boundary', () => {
    for (const category of CATEGORIES) expect(GRADING_COMPANIES_BY_CATEGORY[category]).toEqual(LABELS);
    expect(LABELS).toHaveLength(29);
  });
  for (const category of CATEGORIES) describe(category, () => {
    it.each(LABELS)('selects the complete %s company consistently in UUID, pricing, marketplace and population', async label => {
      const company = providerLabel(label), fixture = provider([group(company, '10')]);
      const target = input(category, label), original = JSON.stringify(target);
      const result = await lookupCardsightAi(target);
      expectSelected(result, fixture.requests, company);
      expect(JSON.stringify(target)).toBe(original); fixture.unchanged();
    });
    it.each(LABELS)('keeps %s unavailable when the synthetic provider returns only a different company', async label => {
      const fixture = provider([group('Synthetic Unsupported Company', '10')]);
      const result = await lookupCardsightAi(input(category, label));
      expectUnselected(result, fixture.requests);
      expect(result.pricingContext).toHaveLength(1);
      expect(result.pricingContext?.[0]).toMatchObject({ cardsightGradePartition: 'other_grade', valuationEligible: false });
    });
    it.each([
      ['CGC Cards', 'CGC'], ['CGC', 'CGC Cards'], ['TAG Grading', 'TAG'], ['TAG', 'TAG Grading'],
      ['PSA', 'Professional Sports Authenticator'], ['Professional Sports Authenticator', 'PSA'],
      ['PSA', 'Professional Sports Authenticator (PSA)'], ['Professional Sports Authenticator (PSA)', 'PSA'],
      ['Professional Sports Authenticator( PSA )', 'PSA'], ['PSA', 'Professional Sports Authenticator( PSA )'],
      [' cgc   cards ', 'cGc'], [' tag   grading ', 'tAg'],
    ])('accepts only complete supported alias %s versus %s in both directions', async (targetCompany, returnedCompany) => {
      const fixture = provider([group(returnedCompany, '10')]);
      expectSelected(await lookupCardsightAi(input(category, targetCompany)), fixture.requests, returnedCompany);
    });
    it.each([
      ['BGS', 'BVG'], ['BVG', 'BGS'], ['BGS', 'BCCG'], ['BCCG', 'BGS'], ['BVG', 'BCCG'], ['BCCG', 'BVG'],
      ['PSA', 'PSA/DNA'], ['PSA/DNA', 'PSA'], ['PSA', 'PSA DNA'], ['PSA', 'Professional Sports Authenticator / DNA'],
      ['CGC', 'CSG'], ['CGC Cards', 'CGC Comics'], ['CGC Cards', 'CGC Video Games'], ['TAG Grading', 'TAG TEAM'],
      ['PSA', 'Synthetic PSA Grading'], ['CGC Cards', 'Synthetic CGC Cards Grading'], ['TAG Grading', 'Synthetic TAG Grading Company'],
      ['PSA', 'Professional Sports Authenticator (BGS)'], ['PSA', 'Foo (PSA)'],
    ])('does not merge distinct company/service %s with %s', async (targetCompany, returnedCompany) => {
      const fixture = provider([group(returnedCompany, '10')]);
      expectUnselected(await lookupCardsightAi(input(category, targetCompany)), fixture.requests);
    });
    it.each(['Synthetic Custom Grading', 'Arena Club', 'Smith & Sons Grading', 'Synthetic Grading, Ltd.'])('retains meaningful custom complete identity %s', async company => {
      const fixture = provider([group(company, '10')]);
      expectSelected(await lookupCardsightAi(input(category, company.toLowerCase())), fixture.requests, company);
      fixture.unchanged();
    });
    it('does not compact meaningful custom punctuation into another company', async () => {
      const fixture = provider([group('Synthetic Grading Ltd', '10')]);
      expectUnselected(await lookupCardsightAi(input(category, 'Synthetic Grading, Ltd.')), fixture.requests);
    });
    it.each([null, undefined, '', 'Other', 'Unknown', 'N/A', 'Not Applicable', 'None', 'Not Specified', 'Unavailable', '?',
      ['CGC'], { name: 'CGC' }, 10, true, 'CGC?', '[CGC]', '{CGC}', 'CGC/PSA', 'CGC;TAG', 'CGC (broken',
      'CGC\n', 'A'.repeat(4097)])('never establishes a company from identical absent/placeholder/malformed input %j', async company => {
      const fixture = provider([group(company, '10')]);
      expectUnselected(await lookupCardsightAi(input(category, company)), fixture.requests);
    });
    it.each(['graded by CGC', 'This card is TAG Grading', 'not PSA', 'PSA style', 'possibly CGC Cards'])('does not infer known grader from containing or uncertain prose %s', async company => {
      const fixture = provider([group(company, '10')]);
      const known = company.includes('CGC') ? 'CGC Cards' : company.includes('TAG') ? 'TAG Grading' : 'PSA';
      expectUnselected(await lookupCardsightAi(input(category, known)), fixture.requests);
    });
    it.each([
      ['CGC Cards', 'Gem Mint 10', 'Pristine 10'], ['CGC', 'Pristine 10', 'Gem Mint 10'],
      ['TAG Grading', '9.5', '10'], ['PSA', '10', '9'], ['BGS', '9.5', '9'],
      ['PSA', '9+', '10'], ['PSA', '10 OC', '10'],
    ])('keeps numeric/designation/qualifier restriction %s %s versus %s', async (company, targetGrade, returnedGrade) => {
      const fixture = provider([group(providerLabel(company), returnedGrade)]);
      const result = await lookupCardsightAi(input(category, company, targetGrade));
      expect(result.sales).toEqual([]);
      expect(result.activeListings.every(row => row.cardsightGradePartition === 'other_grade')).toBe(true);
      expect(fixture.requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
    });
    it('uses one comparison for mixed captured pricing, broad/exact marketplace and selected population', async () => {
      const fixture = provider([
        group('CGC', '10', GRADE_ID, [record('selected')]), group('CGC', '9', 'synthetic-off-grade', [record('off-grade')]),
        group('TAG', '10', 'synthetic-off-company', [record('off-company')]),
      ], { raw: [record('raw')], populationCompanies: ['TAG', 'CGC'] });
      const result = await lookupCardsightAi(input(category, 'CGC Cards'));
      expect(result.sales.map(row => (row as Row).id)).toEqual(['selected']);
      expect(result.pricingContext?.map(row => [(row as Row).id, row.cardsightGradePartition, row.valuationEligible])).toEqual([
        ['off-grade', 'other_grade', false], ['off-company', 'other_grade', false], ['raw', 'raw', false],
      ]);
      expect(result.activeListings).toHaveLength(4);
      expect(result.activeListings.filter(row => row.cardsightGradePartition === 'exact').map(row => row.id)).toEqual(['selected']);
      expect(result.population?.data?.gradingCompany?.name).toBe('CGC');
      expect(result.messages.some(message => message.startsWith('Cardsight.ai grade partition:'))).toBe(false);
      fixture.unchanged();
    });
    it.each([
      ['CGC Cards', 'CGC 10', 'CGC'], ['CGC', 'CGC 10', 'CGC'],
      ['TAG Grading', 'TAG 10', 'TAG'], ['TAG', 'TAG 10', 'TAG'],
      ['Professional Sports Authenticator (PSA)', 'PSA 10', 'PSA'],
    ])('uses the same identity for established raw title grader fallback %s / %s', async (company, title, returnedCompany) => {
      const fixture = provider([], { raw: [record('title-only', { title })] });
      const result = await lookupCardsightAi(input(category, company));
      expect(result.sales).toEqual([]); // A title witness never selects raw completed-sale pricing.
      expect(result.activeListings).toHaveLength(1);
      expect(result.activeListings[0]).toMatchObject({ certificationCompany: returnedCompany, grade: '10', cardsightGradePartition: 'exact', contextOnlyReason: null });
      expect(fixture.requests.every(url => !url.searchParams.has('grade_id'))).toBe(true); // UUID requires provider group.
    });
    it.each([['CGC Cards', 'CGC'], ['CGC', 'CGC Cards'], ['TAG Grading', 'TAG'], ['TAG', 'TAG Grading'],
      ['PSA', 'Professional Sports Authenticator (PSA)'], ['Synthetic Custom Grading', 'Synthetic Custom Grading']])(
      'uses same identity for original structured raw-listing company %s / %s', async (company, returnedCompany) => {
        const fixture = provider([], { raw: [record('structured-raw', { certification_company: returnedCompany, grade: '10' })] });
        const result = await lookupCardsightAi(input(category, company));
        expect(result.sales).toEqual([]);
        expect(result.activeListings[0]).toMatchObject({ certificationCompany: returnedCompany, grade: '10', cardsightGradePartition: 'exact', contextOnlyReason: null });
        expect(fixture.requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
      });
    it.each([['CGC'], { name: 'CGC' }, '[CGC]', '{CGC}', 'Other', 'CGC?', 'CGC (broken'])(
      'does not promote malformed/placeholder raw original company %j using a neighboring grade', async company => {
        const fixture = provider([], { raw: [record('malformed-raw', { certification_company: company, grade: '10' })] });
        const result = await lookupCardsightAi(input(category, 'CGC Cards'));
        expect(result.activeListings[0]).not.toMatchObject({ cardsightGradePartition: 'exact' });
        expect(result.sales).toEqual([]);
        expect(fixture.requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
      });
    it.each(['PSA/DNA 10', 'PSA DNA 10'])('keeps raw title service %s distinct from physical PSA despite explicit numeric grade', async title => {
      const fixture = provider([], { raw: [record('service-raw', { title, grade: '10' })] });
      const result = await lookupCardsightAi(input(category, 'PSA'));
      expect(result.activeListings[0]).toMatchObject({ cardsightGradePartition: 'other_grade' });
      expect(result.sales).toEqual([]);
      expect(fixture.requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
    });
    it.each(['[CGC]', '{CGC}', 'CGC (broken'])('retains malformed raw company %s without treating it as a dynamic regex', async company => {
      provider([], { raw: [record('malformed-regex', { certification_company: company })] });
      const result = await lookupCardsightAi(input(category, 'CGC Cards'));
      expect(result.activeListings).toHaveLength(1);
      expect(result.activeListings[0]).not.toMatchObject({ cardsightGradePartition: 'exact' });
    });
  });
});
