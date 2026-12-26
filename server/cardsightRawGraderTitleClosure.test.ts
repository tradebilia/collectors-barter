import { afterEach, describe, expect, it, vi } from 'vitest';
import { flattenCardsightMarketplace, flattenCardsightPricing, lookupCardsightAi, splitCardsightMarketplacePartitions, type CardsightLookupInput } from './cardsightAi';

type Row = Record<string, unknown>;
const CARD_ID = 'synthetic-mew-title-grader';
const CARD_TITLE = '2024 Paldean Fates Mew ex 232/091';
const card = { id: CARD_ID, name: 'Mew ex', number: '232', releaseName: 'Paldean Fates', releaseYear: '2024' };
const input = (company: string, grade = '10'): CardsightLookupInput => ({
  title: CARD_TITLE, category: 'pokemon', certificationCompany: company, grade,
  itemDetails: JSON.stringify({ cardName: 'Mew ex', setName: 'Paldean Fates', cardNumber: '232/091', year: '2024', isGraded: 'yes' }),
});
const record = (claim: string, patch: Row = {}): Row => ({
  id: 'synthetic-title-only', title: `${CARD_TITLE} ${claim}`.trim(), price: '123.45', currency: 'USD',
  date: '2026-12-01', end_date: '2026-12-30', listing_type: 'fixed', source: 'synthetic-market',
  url: 'https://example.test/mew-title', image_url: 'https://example.test/mew-title.jpg',
  bid_count: 2, parallel_id: 'synthetic-parallel', parallel_name: 'Synthetic independently returned printing', ...patch,
});
function flatten(claim: string, company: string, patch: Row = {}, grade = '10') {
  const original = record(claim, patch);
  const payload = { raw: { records: [original] } };
  const serialized = JSON.stringify(payload);
  const rows = flattenCardsightMarketplace(payload, input(company, grade));
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(payload)).toBe(serialized);
  expect(rows[0]).toMatchObject({
    title: original.title, price: 123.45, currency: 'USD', currencyBasis: 'provider_reported',
    date: original.date, endDate: original.end_date, listingType: 'fixed', marketplace: 'synthetic-market',
    url: original.url, imageUrl: original.image_url, bidCount: 2, parallelId: original.parallel_id,
    parallelName: original.parallel_name, gradeId: null, sourceId: 'cardsight_ai', sourceEndpoint: 'marketplace',
    provider: 'Cardsight.ai', completed: false, saleStatus: 'active', priceBasis: 'unknown', buyerPremium: 'unknown',
  });
  expect(rows[0].priceSemantics).toBe('Live Cardsight.ai marketplace listing asking price; current-market context only and never completed-sale valuation evidence.');
  expect(flattenCardsightPricing(payload, input(company, grade))).toEqual([]);
  return rows[0];
}
const aliases = [
  ['CGC Cards', 'CGC Cards'], ['CGC Cards', 'CGC'], ['CGC', 'CGC Cards'], ['CGC', 'CGC'],
  ['TAG Grading', 'TAG Grading'], ['TAG Grading', 'TAG'], ['TAG', 'TAG Grading'], ['TAG', 'TAG'],
  ['PSA', 'PSA'], ['PSA', 'Professional Sports Authenticator'], ['Professional Sports Authenticator', 'PSA'],
  ['PSA', 'Professional Sports Authenticator (PSA)'], ['Professional Sports Authenticator (PSA)', 'PSA'],
  ['PSA', 'Professional Sports Authenticator( PSA )'], ['Professional Sports Authenticator( PSA )', 'PSA'],
  ['PSA', 'Professional Sports Authenticator(PSA)'], ['Professional Sports Authenticator(PSA)', 'PSA'],
  ['BGS', 'BGS'], ['BVG', 'BVG'], ['BCCG', 'BCCG'], ['SGC', 'SGC'], ['ISA', 'ISA'],
  [' cgc   cards ', 'cGc   Cards'], [' tag   grading ', 'tAg   Grading'],
] as const;

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cardsight raw marketplace complete grader title closure (synthetic Mew ex, no live coverage claims)', () => {
  it.each(aliases)('selects %s against the full original title company %s', (target, returned) => {
    const row = flatten(`${returned} 10`, target);
    expect(row).toMatchObject({ certificationCompany: returned, grade: '10', cardsightGradePartition: 'exact', contextOnlyReason: null });
    expect(splitCardsightMarketplacePartitions([row], input(target))).toEqual({ primary: [row], secondary: [] });
  });

  it.each([
    ['CGC Cards', 'CGC Cards GEM MINT 10', '10'], ['TAG Grading', 'TAG Grading GEM MT 10', '10'],
    ['PSA', 'Professional Sports Authenticator (PSA) MINT 10', '10'],
    ['BVG', 'BVG NM-MT 9.5', '9.5'], ['BCCG', 'BCCG EX-MT 9', '9'],
  ])('retains the established numeric title grammar %s / %s', (target, claim, grade) => {
    expect(flatten(claim, target, {}, grade)).toMatchObject({ grade, cardsightGradePartition: 'exact', contextOnlyReason: null });
  });

  it.each([
    ['BGS', 'BVG'], ['BVG', 'BGS'], ['BGS', 'BCCG'], ['BCCG', 'BGS'], ['BVG', 'BCCG'], ['BCCG', 'BVG'],
    ['CGC Cards', 'TAG Grading'], ['TAG Grading', 'CGC Cards'], ['PSA', 'SGC'],
  ])('keeps distinct physical service %s versus %s held', (target, returned) => {
    expect(flatten(`${returned} 10`, target)).toMatchObject({ certificationCompany: returned, grade: '10', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });

  it.each(['CGC Cards', 'TAG Grading', 'Professional Sports Authenticator (PSA)', 'BVG', 'BCCG'])('keeps different numeric grade for %s held', company => {
    expect(flatten(`${company} 9`, company)).toMatchObject({ certificationCompany: company, grade: '9', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });

  it.each([
    ['CGC Cards', 'not CGC 10'], ['CGC Cards', 'no CGC Cards 10'], ['CGC Cards', 'without CGC Cards 10'],
    ['TAG Grading', 'fake TAG Grading 10'], ['PSA', 'maybe PSA 10'], ['PSA', 'possibly PSA 10'],
    ['PSA', 'not graded by PSA 10'], ['PSA', 'PSA? 10'], ['PSA', 'PSA-style 10'],
    ['PSA', 'like PSA 10'], ['PSA', 'reference to PSA 10'], ['PSA', 'similar to PSA 10'],
    ['PSA', 'compared with PSA 10'], ['PSA', 'inspired by PSA 10'], ['PSA', 'PSA 10 maybe'],
    ['PSA', 'Professional Sports Authenticator (BGS) 10'], ['PSA', 'Professional Sports Authenticator (PSA 10'],
    ['PSA', 'Foo (PSA) 10'], ['CGC Cards', '[CGC] 10'], ['CGC Cards', 'CGC Comics 10'], ['TAG Grading', 'TAG TEAM 10'],
    ['PSA', 'Synthetic Unsupported Company 10'], ['PSA', 'SyntheticPSA 10'], ['PSA', 'PSAish 10'],
  ])('does not invent an exact grader from unsafe/reference/unsupported title %s / %s', (target, claim) => {
    const row = flatten(claim, target);
    expect(row).toMatchObject({ certificationCompany: null, grade: null, cardsightGradePartition: 'raw', contextOnlyReason: expect.any(String) });
    expect(splitCardsightMarketplacePartitions([row], input(target))).toEqual({ primary: [], secondary: [row] });
  });

  it.each(['not CGC Cards 10', 'CGC Comics 10', 'Synthetic CGC Cards Grading 10'])('does not let an explicit grade promote unsafe title company %s', claim => {
    const row = flatten(claim, 'CGC Cards', { grade: '10' });
    expect(row).toMatchObject({ certificationCompany: null, grade: '10', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });

  it.each(['PSA/DNA', 'PSA DNA'])('preserves distinct autograph service %s and explicit numeric grade', service => {
    expect(flatten(`${service} 10`, 'PSA', { grade: '10' })).toMatchObject({ certificationCompany: service, grade: '10', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('does not recover an autograph-only title grade as a physical PSA grade', () => {
    expect(flatten('PSA autograph 10', 'PSA')).toMatchObject({ certificationCompany: 'PSA', grade: null, cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('leaves the specific Pristine grade owner unchanged', () => {
    expect(flatten('CGC Cards Pristine 10', 'CGC Cards')).toMatchObject({ certificationCompany: 'CGC Cards', grade: null, cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
    expect(flatten('CGC Cards 10', 'CGC Cards', { grade: 'Pristine 10' }, 'Gem Mint 10')).toMatchObject({ grade: 'Pristine 10', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('does not synthesize missing company or numeric grade fields', () => {
    expect(flatten('', 'CGC Cards')).toMatchObject({ certificationCompany: null, grade: null, cardsightGradePartition: 'raw', contextOnlyReason: expect.any(String) });
    expect(flatten('CGC Cards', 'CGC Cards')).toMatchObject({ certificationCompany: 'CGC Cards', grade: null, cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('bounds title extraction rather than parsing a truncated title', () => {
    expect(flatten(`${'x'.repeat(4097)} PSA 10`, 'PSA')).toMatchObject({ certificationCompany: null, grade: null, cardsightGradePartition: 'raw', contextOnlyReason: expect.any(String) });
  });

  it.each([['CGC'], { name: 'CGC' }, '[CGC]', '{CGC}', 'CGC?', 'CGC (broken', 'CGC\n', 'Other', 'CGC/PSA', 10, true])(
    'retains malformed meaningful original company %j without replacing it from a good title', company => {
      const row = flatten('CGC Cards 10', 'CGC Cards', { certification_company: company, grading_company: 'CGC Cards', grade: '10' });
      expect(row.certificationCompany).toBe(String(company).trim());
      expect(row).toMatchObject({ grade: '10', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
    });
  it('preserves company and grade field precedence rather than rewriting the provider', () => {
    expect(flatten('CGC Cards 10', 'CGC Cards', { certification_company: 'TAG Grading', grading_company: 'CGC Cards', grade: '9', grade_value: '10' }))
      .toMatchObject({ certificationCompany: 'TAG Grading', grade: '9', cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('keeps the original structured company literal escaped in the numeric title regex', () => {
    expect(flatten('Synthetic GradingX LtdY 10', 'Synthetic Grading, Ltd.', { certification_company: 'Synthetic Grading, Ltd.' }))
      .toMatchObject({ certificationCompany: 'Synthetic Grading, Ltd.', grade: null, cardsightGradePartition: 'other_grade', contextOnlyReason: expect.any(String) });
  });
  it('retains a valid structured company over opposed title company and explicit original grade', () => {
    expect(flatten('TAG Grading 9', 'CGC Cards', { certification_company: 'CGC Cards', grade: '10' }))
      .toMatchObject({ certificationCompany: 'CGC Cards', grade: '10', cardsightGradePartition: 'exact', contextOnlyReason: null });
  });

  it.each([['CGC Cards', 'CGC Cards'], ['TAG', 'TAG Grading'], ['PSA', 'Professional Sports Authenticator (PSA)'], ['BVG', 'BVG'], ['BCCG', 'BCCG']])(
    'uses actual lookup for title-only %s / %s without selecting a grade UUID or raw pricing sale', async (targetCompany, returnedCompany) => {
      vi.stubEnv('CARDSIGHT_API_KEY', 'synthetic-offline-key');
      const market = { raw: { records: [record(`${returnedCompany} 10`)] }, graded: [] };
      const original = JSON.stringify(market), requests: URL[] = [];
      vi.stubGlobal('fetch', vi.fn(async (value: string | URL | Request) => {
        const url = new URL(String(value)); requests.push(url);
        expect(url.origin).toBe('https://api.cardsight.ai');
        if (url.pathname === '/v1/catalog/cards') return Response.json({ cards: [card], total_count: 1, skip: 0 });
        if (url.pathname === `/v1/catalog/cards/${CARD_ID}`) return Response.json({ ...card, parallels: [] });
        if (url.pathname === `/v1/marketplace/${CARD_ID}` || url.pathname === `/v1/pricing/${CARD_ID}`) return Response.json(market);
        if (url.pathname === `/v1/pricing/${CARD_ID}/timeseries`) return Response.json({ records: [] });
        if (url.pathname === `/v1/population/card/${CARD_ID}`) return Response.json({});
        throw new Error('Unexpected synthetic fetch: ' + url.pathname);
      }));
      const target = input(targetCompany), originalTarget = JSON.stringify(target);
      const result = await lookupCardsightAi(target);
      expect(result.status).toBe('success');
      expect(result.sales).toEqual([]);
      expect(result.activeListings).toHaveLength(1);
      expect(result.activeListings[0]).toMatchObject({ title: `${CARD_TITLE} ${returnedCompany} 10`, certificationCompany: returnedCompany, grade: '10', gradeId: null, cardsightGradePartition: 'exact', contextOnlyReason: null });
      expect(requests.every(url => !url.searchParams.has('grade_id'))).toBe(true);
      for (const url of requests.filter(url => /\/(pricing|marketplace)\//.test(url.pathname) && !url.pathname.endsWith('/timeseries'))) expect(url.searchParams.get('limit')).toBe('500');
      expect(JSON.stringify(market)).toBe(original); expect(JSON.stringify(target)).toBe(originalTarget);
    });
});
