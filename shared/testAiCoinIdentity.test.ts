import { describe, expect, it } from 'vitest';
import {
  assessSingleCoinIdentity,
  coinIdentityObservations,
  coinSubtypeValues,
  compareCoinCoreIdentities,
  isUsCoinEagleVarietyEquivalent,
  parseCoinCoreIdentities,
} from './testAiCoinIdentity';

const COUNTRY = 'United States';
const TARGET_TITLE = 'Antique 1886 Type 2 Indian Head Cent';
const TARGET = { series: 'Indian Head', denomination: 'Small Cent', coinSubtype: 'Type 2' };
const CANDIDATE_TITLE = '1886 Indian Head Small Cent 1C BN Bronze Business Strike Philadelphia';
const CANDIDATE = { series: 'Indian Head', denomination: 'Small Cent' };
const core = (name: string, denomination = '') => parseCoinCoreIdentities(name, denomination, COUNTRY)[0];
const assess = (listing: Record<string, unknown> = CANDIDATE, title: unknown = CANDIDATE_TITLE) =>
  assessSingleCoinIdentity(TARGET, TARGET_TITLE, listing, title, COUNTRY);

// These are finite, local identity-policy examples, not an external coin catalog.
describe('SingleCoin core identity parsing and comparison', () => {
  it('matches the reported Indian Head core without inventing the missing Type 2', () => {
    const target = core(TARGET_TITLE);
    const candidate = core(CANDIDATE_TITLE);
    expect(target).toMatchObject({ family: 'Indian Head', form: 'cent', label: 'Indian Head Cent' });
    expect(candidate).toMatchObject({ family: 'Indian Head', form: 'cent', label: 'Indian Head Cent' });
    expect(compareCoinCoreIdentities(target, candidate)).toBe('match');
    expect(coinSubtypeValues(CANDIDATE_TITLE)).toEqual([]);
  });

  it.each(['Small Cent', 'Cent', '1c', '1 cent', 'Penny'])(
    'combines an explicit Indian Head series with the U.S. denomination %s', denomination => {
      expect(core('Indian Head', denomination)).toMatchObject({ family: 'Indian Head', form: 'cent' });
      expect(compareCoinCoreIdentities(core('Indian Head', denomination), core('Indian Head Cent'))).toBe('match');
    },
  );

  it.each([
    ['Lincoln Cent', 'Indian Head Cent'],
    ['Morgan Dollar', 'Peace Dollar'],
    ['Standing Liberty Quarter', 'Washington Quarter'],
    ['Walking Liberty Half Dollar', 'Kennedy Half Dollar'],
    ['Barber Dime', 'Barber Quarter'],
    ['Barber Quarter', 'Barber Half Dollar'],
  ])('keeps explicitly different family or form separate: %s / %s', (left, right) => {
    expect(compareCoinCoreIdentities(core(left), core(right))).toBe('different');
    expect(compareCoinCoreIdentities(core(right), core(left))).toBe('different');
  });

  it('does not collapse the whole Walking Liberty family into bare Liberty', () => {
    expect(parseCoinCoreIdentities('Walking Liberty Half Dollar', '', COUNTRY)).toEqual([
      { family: 'Walking Liberty', form: 'half dollar', label: 'Walking Liberty Half Dollar' },
    ]);
  });

  it('treats Eagle, Silver Eagle, and Gold Eagle as one title identity family', () => {
    const eagle = core('American Eagle Dollar');
    const silverEagle = core('American Silver Eagle Dollar');
    const goldEagle = core('American Gold Eagle Dollar');
    expect(eagle).toMatchObject({ family: 'Eagle', form: 'dollar' });
    expect(silverEagle).toMatchObject({ family: 'Eagle', form: 'dollar' });
    expect(goldEagle).toMatchObject({ family: 'Eagle', form: 'dollar' });
    expect(compareCoinCoreIdentities(eagle, silverEagle)).toBe('match');
    expect(compareCoinCoreIdentities(eagle, goldEagle)).toBe('match');
  });

  it('treats U.S. Eagle variety qualifiers as equivalent without broadening foreign coins', () => {
    expect(isUsCoinEagleVarietyEquivalent('American Silver Eagle', 'American Eagle', COUNTRY)).toBe(true);
    expect(isUsCoinEagleVarietyEquivalent('American Gold Eagle', 'Eagle', COUNTRY)).toBe(true);
    expect(isUsCoinEagleVarietyEquivalent('American Silver Eagle', 'Mexican Eagle', COUNTRY)).toBe(false);
    expect(isUsCoinEagleVarietyEquivalent('American Silver Eagle', 'American Eagle', 'Canada')).toBe(false);
  });

  it('keeps a partial Morgan family unknown until a Dollar unit is explicit', () => {
    expect(core('Morgan')).toMatchObject({ family: 'Morgan', form: '' });
    expect(compareCoinCoreIdentities(core('Morgan'), core('Morgan Dollar'))).toBe('unknown');
    expect(compareCoinCoreIdentities(core('Morgan'), core('Morgan'))).toBe('unknown');
    expect(compareCoinCoreIdentities(core('Morgan', 'Dollar'), core('Morgan Dollar'))).toBe('match');
  });

  it('does not infer Morgan Dollar from a year, grade, composition, or price-like number', () => {
    for (const text of ['1886 Morgan', 'Morgan MS65', 'Morgan Silver', 'Morgan 125']) {
      expect(compareCoinCoreIdentities(core(text), core('Morgan Dollar'))).toBe('unknown');
    }
  });

  it('requires complete family tokens instead of fuzzy name overlap', () => {
    expect(compareCoinCoreIdentities(core('Morganite Dollar'), core('Morgan Dollar'))).toBe('unknown');
    expect(compareCoinCoreIdentities(core('Indian Headpiece Cent'), core('Indian Head Cent'))).toBe('unknown');
  });

  it('uses conservative exact cleaned names for an unsupported named series', () => {
    const named = core('Festival Dragon');
    expect(named).toMatchObject({ generic: true });
    expect(compareCoinCoreIdentities(named, core('Antique 1886 Festival Dragon'))).toBe('match');
    expect(compareCoinCoreIdentities(named, core('Festival Phoenix'))).toBe('unknown');
    expect(compareCoinCoreIdentities(named, core('Dragon'))).toBe('unknown');
    expect(compareCoinCoreIdentities(named, core('Morgan Dollar'))).toBe('unknown');
  });

  it.each([undefined, null, '', 'Unknown', 'N/A', {}, 'Coin', 'Silver'])(
    'does not manufacture identity from missing or generic input %j', value => {
      expect(parseCoinCoreIdentities(value, '', COUNTRY)).toEqual([]);
      expect(compareCoinCoreIdentities(undefined, core('Indian Head Cent'))).toBe('unknown');
    },
  );

  it('does not apply the U.S. Small Cent equivalence when country is unknown', () => {
    expect(parseCoinCoreIdentities('Indian Head', 'Small Cent', '')[0]).toMatchObject({ form: '' });
  });

  it('retains both explicit family claims for downstream conflict checking', () => {
    expect(parseCoinCoreIdentities('Indian Head Cent / Lincoln Cent', '', COUNTRY)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ family: 'Indian Head', form: 'cent' }),
        expect.objectContaining({ family: 'Lincoln', form: 'cent' }),
      ]),
    );
  });
});

describe('explicit coin subtypes only', () => {
  it.each(['Type 2', 'Type II', 'TYPE II', 'Type #2', 'Type-2', 'Type 02'])(
    'normalizes the explicit Type 2 spelling %s', value => {
      expect(coinSubtypeValues(value)).toEqual(['2']);
    },
  );

  it('retains distinct subtype claims but deduplicates equivalent Roman and Arabic claims', () => {
    expect(coinSubtypeValues('Type II / Type 2')).toEqual(['2']);
    expect(coinSubtypeValues('Type I / Type II')).toEqual(['1', '2']);
  });

  it.each([
    '1886 Indian Head Cent', 'Variety 2', 'VAM 2', '1886 Variety 2 Indian Head Cent',
    'MS65 BN', 'AU58 RB', 'Business Strike', 'Philadelphia', 'Bronze', 'Price 2',
    '2 coins', 'II', 'Prototype 2', 'Typewriter 2', 'Type 0', 'Type 1234',
    'not Type 2', 'no Type II', 'except Type 2', 'excluding Type II',
  ])('does not fabricate subtype evidence from %s', value => {
    expect(coinSubtypeValues(value)).toEqual([]);
  });

  it('rejects oversized subtype text rather than mining a fragment', () => {
    expect(coinSubtypeValues(`Type 2 ${'x'.repeat(4096)}`)).toEqual([]);
  });
});

describe('independent bounded raw coin identity observations', () => {
  it('preserves contrary flat aliases rather than selecting one preferred value', () => {
    expect(coinIdentityObservations({ series: 'Indian Head', coinType: 'Lincoln', denomination: 'Small Cent' })).toEqual(
      expect.arrayContaining([
        { field: 'series', value: 'Indian Head', source: 'structured' },
        { field: 'coinType', value: 'Lincoln', source: 'structured' },
        { field: 'denomination', value: 'Small Cent', source: 'structured' },
      ]),
    );
  });

  it('preserves both preferred normalized and contrary raw nested observations', () => {
    const listing = {
      normalizedStructuredMetadata: { series: 'Indian Head', denomination: 'Small Cent' },
      rawMetadata: JSON.stringify({ itemSpecifics: [{ name: 'Coin Series', value: 'Lincoln' }] }),
    };
    expect(coinIdentityObservations(listing)).toEqual(expect.arrayContaining([
      { field: 'series', value: 'Indian Head', source: 'structured' },
      { field: 'coinSeries', value: 'Lincoln', source: 'structured' },
    ]));
  });

  it('reads array and named aspect values without collapsing contradictory facts', () => {
    expect(coinIdentityObservations({
      series: ['Indian Head', 'Lincoln'],
      localizedAspects: [{ propertyName: 'Denomination', propertyValue: 'Small Cent' }],
    })).toEqual(expect.arrayContaining([
      { field: 'series', value: 'Indian Head', source: 'structured' },
      { field: 'series', value: 'Lincoln', source: 'structured' },
      { field: 'denomination', value: 'Small Cent', source: 'structured' },
    ]));
  });

  it('recovers an explicit Other/custom series without turning Other into an identity', () => {
    expect(coinIdentityObservations({ series: 'Other', customSeries: 'Indian Head' })).toContainEqual({
      field: 'series', value: 'Indian Head', source: 'structured',
    });
  });

  it('does not relabel transport titles, arbitrary nested objects, grades, prices, or images as structured identity', () => {
    expect(coinIdentityObservations({
      name: 'Indian Head Cent Type 2', title: 'Indian Head Cent Type 2', description: 'Indian Head Cent',
      unrelated: { series: 'Lincoln' }, price: 2, designation: 'Type 2', gradeDesignation: 'Type 2',
      grade: 'MS65 BN', images: [{ series: 'Lincoln' }],
    })).toEqual([]);
  });

  it('ignores malformed wrappers and placeholder values', () => {
    expect(coinIdentityObservations({ series: 'Unknown', coinType: 'N/A', metadata: '{broken', rawMetadata: null })).toEqual([]);
  });

  it('bounds strings, wrapper depth, and aspect-array traversal', () => {
    expect(coinIdentityObservations({ series: 'x'.repeat(4097) })).toEqual([]);
    expect(parseCoinCoreIdentities(`Indian Head Cent ${'x'.repeat(4096)}`, '', COUNTRY)).toEqual([]);
    expect(parseCoinCoreIdentities('Indian Head', 'x'.repeat(513), COUNTRY)).toEqual([]);
    let tooDeep: unknown = { series: 'Lincoln' };
    for (let index = 0; index < 10; index++) tooDeep = { metadata: tooDeep };
    expect(coinIdentityObservations(tooDeep)).toEqual([]);
    const aspects: unknown[] = Array.from({ length: 256 }, () => ({}));
    aspects.push({ name: 'series', value: 'Lincoln' });
    expect(coinIdentityObservations({ itemSpecifics: aspects })).toEqual([]);
  });

  it('terminates on cycles without losing the finite direct witness', () => {
    const record: Record<string, unknown> = { series: 'Indian Head' };
    record.metadata = record;
    record.itemSpecifics = [record];
    expect(coinIdentityObservations(record)).toEqual([{ field: 'series', value: 'Indian Head', source: 'structured' }]);
  });
});

describe('SingleCoin identity assessment policy', () => {
  it('matches the reported core, reports the missing subtype unknown, and leaves award evidence core-only', () => {
    const result = assess();
    expect(result).toMatchObject({
      status: 'match', structuredStatus: 'match', titleStatus: 'match',
      subtypeTarget: 'Type 2', subtypeCandidate: '', subtypeTitle: '', subtypeStatus: 'unknown',
    });
    expect(result.conflict).toBeUndefined();
    expect(result.evidence).toEqual(expect.arrayContaining([
      { field: 'series', value: 'Indian Head', source: 'structured' },
      { field: 'denomination', value: 'Small Cent', source: 'structured' },
    ]));
    expect(result.evidence.some(witness => /subtype/i.test(witness.field))).toBe(false);
  });

  it('can match an explicit title-only core without claiming structured facts or Type 2', () => {
    const result = assess({}, CANDIDATE_TITLE);
    expect(result).toMatchObject({ status: 'match', structuredStatus: 'unknown', titleStatus: 'match', subtypeStatus: 'unknown' });
    expect(result.evidence).toEqual([{ field: 'coinTitleSeriesType', value: 'Indian Head Cent', source: 'title' }]);
  });

  it.each(['Type II', 'Type 2'])(
    'matches the same explicit subtype from a candidate title: %s', type => {
      const result = assess(CANDIDATE, `${CANDIDATE_TITLE} ${type}`);
      expect(result).toMatchObject({ status: 'match', subtypeTarget: 'Type 2', subtypeTitle: 'Type 2', subtypeStatus: 'match' });
      expect(result.conflict).toBeUndefined();
    },
  );

  it('accepts an explicit numeric subtype alias as a claim, not a year-derived inference', () => {
    expect(assess({ ...CANDIDATE, typeNumber: 2 })).toMatchObject({ status: 'match', subtypeCandidate: 'Type 2', subtypeStatus: 'match' });
  });

  it.each([
    ['structured Type 1', { ...CANDIDATE, coinSubtype: 'Type 1' }, CANDIDATE_TITLE],
    ['title Type I', CANDIDATE, `${CANDIDATE_TITLE} Type I`],
    ['contradictory structured aliases', { ...CANDIDATE, coinSubtype: 'Type 2', subtype: 'Type 1' }, CANDIDATE_TITLE],
    ['matching structured subtype with contrary title', { ...CANDIDATE, coinSubtype: 'Type 2' }, `${CANDIDATE_TITLE} Type 1`],
    ['contrary raw subtype', { ...CANDIDATE, coinSubtype: 'Type 2', rawMetadata: { typeNumber: 1 } }, CANDIDATE_TITLE],
  ])('blocks explicit subtype conflict and awards no evidence: %s', (_case, listing, title) => {
    const result = assess(listing, title);
    expect(result.status).toBe('different');
    expect(result.subtypeStatus).toBe('different');
    expect(result.conflict).toMatchObject({ field: 'coinSubtype' });
    expect(result.evidence).toEqual([]);
  });

  it.each([
    ['same year', { ...CANDIDATE, year: 1886 }, CANDIDATE_TITLE],
    ['Variety 2', { ...CANDIDATE, variety: 'Variety 2' }, `${CANDIDATE_TITLE} Variety 2`],
    ['VAM 2', { ...CANDIDATE, varietyName: 'VAM 2' }, `${CANDIDATE_TITLE} VAM 2`],
    ['price and grade designation', { ...CANDIDATE, price: 2, grade: 'MS65BN', gradeDesignation: 'Type 2', designation: 'Type 2' }, CANDIDATE_TITLE],
  ])('keeps absent subtype unknown despite %s', (_case, listing, title) => {
    expect(assess(listing, title)).toMatchObject({ status: 'match', subtypeCandidate: '', subtypeTitle: '', subtypeStatus: 'unknown' });
  });

  it.each([
    ['matching title versus contrary structured family', { series: 'Lincoln', denomination: 'Small Cent' }, CANDIDATE_TITLE],
    ['matching structured family versus contrary title', CANDIDATE, '1886 Lincoln Cent'],
    ['contrary flat alias', { ...CANDIDATE, coinType: 'Lincoln' }, CANDIDATE_TITLE],
    ['contrary raw nested family', { ...CANDIDATE, rawMetadata: { coinSeries: 'Lincoln' } }, CANDIDATE_TITLE],
    ['contrary named aspect', { ...CANDIDATE, itemSpecifics: [{ name: 'Coin Type', value: 'Lincoln' }] }, CANDIDATE_TITLE],
    ['contrary family in same value', { ...CANDIDATE, series: 'Indian Head / Lincoln' }, CANDIDATE_TITLE],
    ['contrary family in array value', { ...CANDIDATE, series: ['Indian Head', 'Lincoln'] }, CANDIDATE_TITLE],
    ['contrary denomination form', { series: 'Indian Head', denomination: 'Dollar' }, CANDIDATE_TITLE],
    ['contrary form in title', CANDIDATE, '1886 Indian Head Dollar'],
  ])('does not overwrite a contrary explicit identity with a matching channel: %s', (_case, listing, title) => {
    const result = assess(listing, title);
    expect(result.status).toBe('different');
    expect(result.conflict).toBeDefined();
    expect(result.evidence).toEqual([]);
  });

  it.each([
    ['coinDenomination alias', { ...CANDIDATE, coinDenomination: 'Dollar' }],
    ['rawMetadata denomination', { ...CANDIDATE, rawMetadata: { denomination: 'Dollar' } }],
    ['array denomination', { ...CANDIDATE, denomination: ['Small Cent', 'Dollar'] }],
  ])('does not discard contrary explicit denomination when building the core: %s', (_case, listing) => {
    const result = assess(listing);
    expect(result.status).toBe('different');
    expect(result.conflict).toBeDefined();
    expect(result.evidence).toEqual([]);
  });

  it('blocks contradictory target identity aliases instead of selecting a convenient target', () => {
    const result = assessSingleCoinIdentity({ ...TARGET, coinSeries: 'Lincoln' }, TARGET_TITLE, CANDIDATE, CANDIDATE_TITLE, COUNTRY);
    expect(result.status).toBe('different');
    expect(result.evidence).toEqual([]);
  });

  it('does not allow a matching candidate to erase a contrary target title', () => {
    const result = assessSingleCoinIdentity(TARGET, '1886 Lincoln Cent Type 2', CANDIDATE, CANDIDATE_TITLE, COUNTRY);
    expect(result.status).toBe('different');
    expect(result.evidence).toEqual([]);
  });

  it('blocks contradictory target subtype facts', () => {
    const result = assessSingleCoinIdentity({ ...TARGET, subtype: 'Type 1' }, TARGET_TITLE, CANDIDATE, CANDIDATE_TITLE, COUNTRY);
    expect(result).toMatchObject({ status: 'different', subtypeStatus: 'different', evidence: [] });
  });

  it('keeps a candidate Morgan without an explicit Dollar unknown and non-awardable', () => {
    const result = assessSingleCoinIdentity({ series: 'Morgan', denomination: 'Dollar' }, '1886 Morgan Dollar', { series: 'Morgan' }, '1886 Morgan MS65', COUNTRY);
    expect(result).toMatchObject({ status: 'unknown', structuredStatus: 'unknown', titleStatus: 'unknown', evidence: [] });
    expect(result.conflict).toBeUndefined();
  });

  it('keeps wholly missing or unrelated candidate identity unknown and non-awardable', () => {
    for (const title of ['', 'Unknown', 'Festival Dragon']) {
      expect(assess({}, title)).toMatchObject({ status: 'unknown', evidence: [] });
    }
  });

  it('does not mutate deeply frozen target or candidate facts', () => {
    const target = Object.freeze({ ...TARGET });
    const listing = Object.freeze({
      normalizedStructuredMetadata: Object.freeze({ ...CANDIDATE }),
      itemSpecifics: Object.freeze([Object.freeze({ name: 'Coin Subtype', values: Object.freeze(['Type II']) })]),
    });
    const before = JSON.stringify({ target, listing });
    const first = assessSingleCoinIdentity(target, TARGET_TITLE, listing, CANDIDATE_TITLE, COUNTRY);
    const second = assessSingleCoinIdentity(target, TARGET_TITLE, listing, CANDIDATE_TITLE, COUNTRY);
    expect(first).toMatchObject({ status: 'match', subtypeStatus: 'match' });
    expect(second).toEqual(first);
    expect(JSON.stringify({ target, listing })).toBe(before);
  });

  it('handles cyclic frozen inputs without mutation or recursion failure', () => {
    const listing: Record<string, unknown> = { ...CANDIDATE };
    listing.rawMetadata = listing;
    Object.freeze(listing);
    expect(assess(listing)).toMatchObject({ status: 'match', subtypeStatus: 'unknown' });
    expect(listing.rawMetadata).toBe(listing);
  });
});

describe('corrective unit provenance and bounded observations', () => {
  it.each(['1', '1.00', '1d'])('retains the existing U.S. structured dollar convention %s', denomination => {
    const result = assessSingleCoinIdentity({ series: 'Morgan Dollar', denomination: 'Dollar' }, '1886 Morgan Dollar',
      { series: 'Morgan', denomination }, '1886 Morgan', COUNTRY);
    expect(result).toMatchObject({ status: 'match', structuredStatus: 'match', titleStatus: 'unknown' });
    expect(result.evidence).toEqual([{ field: 'series', value: 'Morgan', source: 'structured' },
      { field: 'denomination', value: denomination, source: 'structured' }]);
  });

  it('records the exact later denomination alias that completes the selected core', () => {
    const result = assess({ series: 'Indian Head', denomination: 'Unclassified', coinDenomination: 'Small Cent' });
    expect(result.status).toBe('match');
    expect(result.evidence).toEqual([{ field: 'series', value: 'Indian Head', source: 'structured' },
      { field: 'coinDenomination', value: 'Small Cent', source: 'structured' }]);
  });

  it('caps independently retained witnesses rather than multiplying aspect arrays without a bound', () => {
    const aspects = Array.from({ length: 256 }, (_, index) => ({ name: 'series',
      values: Array.from({ length: 256 }, (_, value) => `Unrecognized ${index}/${value}`) }));
    expect(coinIdentityObservations({ itemSpecifics: aspects }).length).toBeLessThanOrEqual(512);
  });
});
