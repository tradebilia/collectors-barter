import { describe, expect, it, vi } from 'vitest';

vi.mock('./_core/llm', () => ({
  invokeLLM: vi.fn(() => { throw new Error('Resolved metadata fixtures forbid model calls'); }),
}));

import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import {
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  sportsCardSingleVisualScore,
  withMetadataFieldComparisons,
} from './testAiVisualSourceFilter';

type Row = Record<string, any>;
const TITLE = '1980 Topps Rickey Henderson #482 RC PSA 7 AUTO 10';
const DETAILS = {
  manufacturer: 'Topps', sport: 'Baseball', year: '1980', player: 'Rickey Henderson',
  cardNumber: '482', rookieCard: 'Yes', isGraded: 'Yes',
};

function target(details: Row = {}, grade = '7.00'): string {
  return buildVisualTargetMetadata({
    title: 'Rickey Henderson card', category: 'sports_cards', itemType: 'single_card',
    grade, certificationCompany: 'PSA', fullItemDetails: { ...DETAILS, ...details },
  });
}

function candidate(patch: Row = {}): Row {
  return {
    title: TITLE,
    itemDetails: { manufacturer: null, year: 'Unknown', cardNumber: null, rookieCard: 'Unknown', isGraded: 'Unknown', grade: 'Unknown' },
    sourceId: 'ebay_active', price: 175, currency: 'USD', date: '2026-11-30',
    visualReviewStatus: 'not_reviewed', visualRequirement: 'required', valuationEligible: false,
    sourceEvidence: { sentinel: 'original source facts' },
    ...patch,
  };
}

function field(output: Row, key: string): Row {
  const found = output.metadataFieldComparisons.filter((row: Row) => row.fieldKey === key);
  expect(found, `one comparison owner for ${key}`).toHaveLength(1);
  return found[0];
}

function resolution(output: Row, key: string): Row {
  const row = field(output, key);
  expect(row.candidateResolution, `${key} resolution DTO`).toEqual(expect.objectContaining({
    state: expect.any(String), originalValue: expect.any(String), value: expect.any(String),
    observations: expect.any(Array), reason: expect.any(String),
  }));
  expect(row.candidateResolution.reason.trim().length, `${key} reason`).toBeGreaterThan(0);
  return row.candidateResolution;
}

function titleResolved(output: Row, key: string, value: string): void {
  expect(field(output, key).candidateValue).toBe(value);
  expect(resolution(output, key)).toMatchObject({ state: 'resolved', source: 'title', value });
  expect(resolution(output, key).observations).toEqual(expect.arrayContaining([
    expect.objectContaining({ source: 'title', path: expect.any(String), raw: expect.anything() }),
  ]));
}

function hasObservation(output: Row, key: string, source: string, text: string): void {
  const observations = resolution(output, key).observations;
  expect(observations.some((observation: Row) => observation.source === source
    && `${observation.value} ${String(observation.raw)}`.toLowerCase().includes(text.toLowerCase())),
  `${key} retains ${source} witness ${text}`).toBe(true);
}

describe('Sports Cards resolved Candidate value integration', () => {
  it('fills independently resolved title fields while leaving original provider placeholders and autograph subjects intact', () => {
    const raw = candidate(), before = structuredClone(raw);
    const output = withMetadataFieldComparisons(target(), raw);
    for (const [key, value] of Object.entries({ manufacturer: 'Topps', grade: '7', isGraded: 'Yes', cardNumber: '482', year: '1980', rookieCard: 'Yes' })) {
      titleResolved(output, key, value);
      expect(resolution(output, key).originalValue).toBe('Unknown');
    }
    titleResolved(output, 'manufacturerOrSet', 'Topps');
    expect(field(output, 'grade').titleDerivedValue).toContain('7');
    expect(field(output, 'grade').rankingContribution.awardedPoints).toBe(10);
    expect(output.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toHaveLength(1);
    expect(output).not.toHaveProperty('autographGrade');
    expect(raw).toEqual(before);
    expect(output.itemDetails).toEqual(before.itemDetails);
  });

  it.each([
    ['Manufacturer', 'manufacturer', 'Unknown', ['Fleer']],
    ['Manufacturer', 'manufacturer', 'Topps', ['Fleer']],
    ['Year', 'year', '1980', ['1982']],
    ['Grade', 'grade', '7', ['8']],
  ])('retains all named %s value and values observations', (name, key, value, values) => {
    const raw = candidate({ localizedAspects: [{ name, value, values }] });
    const before = structuredClone(raw), output = withMetadataFieldComparisons(target(), raw);
    const resolved = resolution(output, String(key));
    expect(resolved.state).toBe('conflicted');
    expect(resolved.source).toBeNull();
    expect(resolved.observations.some((o: Row) => o.path.includes('localizedAspects[0]') && o.path.includes('values[0]') && String(o.raw).includes(String(values[0])))).toBe(true);
    expect(raw).toEqual(before);
  });

  it('does not hide a named propertyValue behind an earlier matching value', () => {
    const raw = candidate({ itemSpecifics: [{ name: 'Year', value: '1980', propertyValue: '1982' }] });
    const output = withMetadataFieldComparisons(target(), raw);
    expect(resolution(output, 'year')).toMatchObject({ state: 'conflicted', source: null });
    expect(resolution(output, 'year').observations.some((o: Row) => o.path.includes('propertyValue') && o.raw === '1982')).toBe(true);
  });

  it.each([
    ['Is Graded', 'isGraded'], ['Autograph', 'autograph'], ['Factory Sealed', 'factorySealed'],
  ])('keeps the physical named %s path through the actual comparison builder', (name, key) => {
    const metadata = key === 'factorySealed'
      ? buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product', fullItemDetails: { productFormat: 'Box', factorySealed: 'Yes' } })
      : target();
    const raw = candidate({ ...(key === 'factorySealed' ? { title: '1987 Topps Baseball Box' } : {}), localizedAspects: [{ name, value: 'Unknown', values: ['Yes'] }] });
    const before = structuredClone(raw), output = withMetadataFieldComparisons(metadata, raw);
    const resolved = resolution(output, key);
    expect(resolved).toMatchObject({ state: 'resolved', source: 'metadata' });
    expect(resolved.observations.filter((o: Row) => o.source === 'metadata').every((o: Row) =>
      o.raw === 'Unknown' ? o.path === 'localizedAspects[0].value' : o.raw === 'Yes' && o.path === 'localizedAspects[0].values[0]')).toBe(true);
    expect(resolved.observations.some((o: Row) => o.path === 'localizedAspects[0].values[0]' && o.raw === 'Yes')).toBe(true);
    expect(raw).toEqual(before);
  });

  it.each([
    ['printRun', '50', 'resolved'], ['printRun', '0', 'ambiguous'], ['serialNumber', '1', 'ambiguous'],
  ])('retains original array %s=%s semantics through the actual comparison builder', (key, value, state) => {
    const raw = candidate({ structuredMetadata: [{ [key]: value }] });
    const before = structuredClone(raw), output = withMetadataFieldComparisons(target(), raw);
    const resolved = resolution(output, 'serialNumbered');
    expect(resolved).toMatchObject({ state, source: state === 'resolved' ? 'metadata' : null, originalValue: value });
    expect(resolved.observations.filter((o: Row) => o.source === 'metadata').map((o: Row) => o.path)).toEqual([`structuredMetadata[0].${key}`]);
    expect(raw).toEqual(before);
  });

  it('retains the first original Product Name array index through the native unopened builder', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { productFormat: 'Box', productName: 'Topps Traded' } });
    const raw = { title: '1987 Topps Baseball Box', structuredMetadata: [{ productName: 'Topps Traded' }] };
    const before = structuredClone(raw), output = withMetadataFieldComparisons(metadata, raw);
    const resolved = resolution(output, 'productName');
    expect(resolved).toMatchObject({ state: 'resolved', source: 'metadata', value: 'Topps Traded' });
    expect(resolved.observations.filter((o: Row) => o.source === 'metadata').map((o: Row) => o.path)).toEqual(['structuredMetadata[0].productName']);
    expect(raw).toEqual(before);
  });

  it('resolves the same actual title values when the target differs and the corresponding components earn zero points', () => {
    const metadata = target({ manufacturer: 'Fleer', year: '1981', cardNumber: '483', rookieCard: 'No', isGraded: 'No' }, '8');
    const output = withMetadataFieldComparisons(metadata, candidate());
    for (const [key, value] of Object.entries({ manufacturer: 'Topps', grade: '7', isGraded: 'Yes', cardNumber: '482', year: '1980', rookieCard: 'Yes' })) {
      titleResolved(output, key, value);
    }
    for (const key of ['manufacturerOrSet', 'grade', 'cardNumber', 'year', 'rookieCard']) {
      expect(field(output, key).rankingContribution?.awardedPoints ?? 0, key).toBe(0);
    }
  });

  it('recomputes idempotently without rewriting source, price/date, score awards or visual/admission facts', () => {
    const raw = candidate(), metadata = target(), before = structuredClone(raw);
    const native = sportsCardSingleVisualScore(raw, metadata);
    const first = withMetadataFieldComparisons(metadata, raw);
    const second = withMetadataFieldComparisons(metadata, first);
    expect(second.metadataFieldComparisons).toEqual(first.metadataFieldComparisons);
    expect(buildMetadataFieldComparisons(metadata, first)).toEqual(first.metadataFieldComparisons);
    expect(first.metadataScoreAwards).toEqual(native.awards);
    expect(second.metadataScoreAwards).toEqual(native.awards);
    for (const key of ['price', 'currency', 'date', 'sourceId', 'sourceEvidence', 'visualReviewStatus', 'visualRequirement', 'valuationEligible', 'itemDetails']) {
      expect(second[key], key).toEqual(before[key]);
    }
    expect(second.identityApproval).toBeUndefined();
    expect(second.visualReviewFinalDecision).toBeUndefined();
    expect(raw).toEqual(before);
  });

  it('retains a meaningful provider manufacturer and contrary title evidence instead of replacing the provider value', () => {
    const raw = candidate({ itemDetails: { manufacturer: 'Fleer' } });
    const output = withMetadataFieldComparisons(target(), raw);
    expect(field(output, 'manufacturer')).toMatchObject({ candidateValue: 'Fleer', status: 'different' });
    expect(resolution(output, 'manufacturer')).toMatchObject({ state: 'conflicted', source: null, originalValue: 'Fleer' });
    hasObservation(output, 'manufacturer', 'metadata', 'Fleer');
    hasObservation(output, 'manufacturer', 'title', 'Topps');
    expect(raw.itemDetails.manufacturer).toBe('Fleer');
    expect(field(output, 'manufacturerOrSet').rankingContribution.awardedPoints).toBe(0);
  });

  it('does not let a matching primary grade conceal an opposing original grade alias', () => {
    const raw = candidate({ grade: '7', itemDetails: { numericGrade: '8', gradingCompany: 'PSA' } });
    const before = structuredClone(raw), output = withMetadataFieldComparisons(target(), raw);
    // Existing conclusion projection is independent of the resolution DTO;
    // the display repair must not add new status/scoring rules here.
    expect(field(output, 'grade').candidateValue).toBe('7');
    expect(resolution(output, 'grade')).toMatchObject({ state: 'conflicted', originalValue: '7', source: null });
    hasObservation(output, 'grade', 'metadata', '7');
    hasObservation(output, 'grade', 'metadata', '8');
    expect(field(output, 'grade').rankingContribution.awardedPoints).toBe(0);
    expect(raw).toEqual(before);
  });

  it('keeps every original year array observation restrictive rather than resolving from the matching first entry', () => {
    const raw = candidate({ year: ['1980', '1982'] });
    const output = withMetadataFieldComparisons(target(), raw);
    expect(field(output, 'year').status).toBe('different');
    expect(resolution(output, 'year').state).toBe('conflicted');
    hasObservation(output, 'year', 'metadata', '1980');
    hasObservation(output, 'year', 'metadata', '1982');
    expect(field(output, 'year').rankingContribution.awardedPoints).toBe(0);
    expect(raw.year).toEqual(['1980', '1982']);
  });

  it('distinguishes an invalid supplied physical grade from a missing field and retains its readable neighboring title', () => {
    const output = withMetadataFieldComparisons(target(), candidate({ grade: 'banana' }));
    expect(field(output, 'grade').candidateValue).toBe('banana');
    expect(resolution(output, 'grade')).toMatchObject({ state: 'ambiguous', originalValue: 'banana' });
    hasObservation(output, 'grade', 'metadata', 'banana');
    hasObservation(output, 'grade', 'title', '7');
    expect(field(output, 'grade').rankingContribution.awardedPoints).toBe(0);
  });

  it('retains ambiguous manufacturer title evidence without picking the target or the first recognized company', () => {
    const output = withMetadataFieldComparisons(target(), candidate({ title: '1980 Topps Fleer Rickey Henderson #482' }));
    expect(field(output, 'manufacturer').candidateValue).toBe('Unknown');
    expect(['ambiguous', 'conflicted']).toContain(resolution(output, 'manufacturer').state);
    expect(resolution(output, 'manufacturer')).toMatchObject({ source: null, value: 'Unknown' });
    hasObservation(output, 'manufacturer', 'title', 'Topps');
    hasObservation(output, 'manufacturer', 'title', 'Fleer');
  });

  it('keeps a physical grade with an unresolved qualifier ambiguous rather than selecting its numeric prefix', () => {
    const output = withMetadataFieldComparisons(target(), candidate({ title: '1980 Topps Rickey Henderson #482 PSA 7 (f5)' }));
    expect(field(output, 'grade').candidateValue).toBe('Unknown');
    expect(resolution(output, 'grade').state).toBe('ambiguous');
    hasObservation(output, 'grade', 'title', 'PSA');
    expect(field(output, 'grade').rankingContribution.awardedPoints).toBe(0);
  });

  it('reports genuine null/Unknown absence as missing, without borrowing any target value', () => {
    const raw = candidate({ title: 'Rickey Henderson card' });
    const output = withMetadataFieldComparisons(target(), raw);
    for (const key of ['manufacturer', 'grade', 'isGraded', 'cardNumber', 'year', 'rookieCard']) {
      expect(field(output, key).candidateValue, key).toBe('Unknown');
      expect(resolution(output, key)).toMatchObject({ state: 'missing', source: null, value: 'Unknown', originalValue: 'Unknown' });
    }
    expect(raw.itemDetails).toEqual(candidate().itemDetails);
  });

  it('preserves meaningful false and No rather than treating them as empty comparison values', () => {
    const raw = candidate({ title: 'Rickey Henderson card', itemDetails: { isGraded: false, rookieCard: 'No' } });
    const output = withMetadataFieldComparisons(target({ isGraded: 'No', rookieCard: 'No' }), raw);
    for (const [key, original] of [['isGraded', 'false'], ['rookieCard', 'No']]) {
      expect(['false', 'No']).toContain(field(output, key).candidateValue);
      expect(resolution(output, key)).toMatchObject({ state: 'resolved', source: 'metadata', originalValue: original });
      expect(['false', 'No']).toContain(resolution(output, key).value);
      hasObservation(output, key, 'metadata', original);
    }
    expect(raw.itemDetails).toEqual({ isGraded: false, rookieCard: 'No' });
  });

  it('reads meaningful nested aliases past Unknown root values and records their physical paths', () => {
    const raw = candidate({ title: 'Rickey Henderson card', manufacturer: 'Unknown', itemDetails: { brand: 'Fleer' } });
    const output = withMetadataFieldComparisons(target({ manufacturer: 'Fleer' }), raw);
    expect(field(output, 'manufacturer').candidateValue).toBe('Fleer');
    expect(resolution(output, 'manufacturer')).toMatchObject({ state: 'resolved', source: 'metadata', value: 'Fleer' });
    expect(resolution(output, 'manufacturer').observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'metadata', value: 'Fleer', path: expect.stringContaining('brand') }),
    ]));
    expect(raw.manufacturer).toBe('Unknown');
  });

  it('uses explicit description labels as description provenance without inventing provider fields', () => {
    const raw = candidate({ title: 'Rickey Henderson card', itemDetails: {}, grader: 'PSA',
      description: 'Manufacturer: Fleer. Year: 1981. Grade: 8.' });
    const before = structuredClone(raw), output = withMetadataFieldComparisons(target(), raw);
    for (const [key, value] of [['manufacturer', 'Fleer'], ['year', '1981'], ['grade', '8']]) {
      expect(field(output, key).candidateValue).toBe(value);
      expect(resolution(output, key)).toMatchObject({ state: 'resolved', source: 'description', originalValue: 'Unknown', value });
      hasObservation(output, key, 'description', value);
    }
    expect(output.itemDetails).toEqual({});
    expect(raw).toEqual(before);
  });

  it('preserves description-derived provenance after the existing provider normalizer, including contrary title evidence', () => {
    const raw = candidate({ description: 'Manufacturer: Fleer.', itemDetails: { manufacturer: 'Unknown' } });
    const normalized = normalizeEbayMarketplaceCandidate(raw, { saleStatus: 'active' });
    expect(normalized.descriptionMetadataFields).toContain('manufacturer');
    const output = withMetadataFieldComparisons(target(), normalized);
    expect(field(output, 'manufacturer')).toMatchObject({ candidateValue: 'Fleer', status: 'different' });
    expect(resolution(output, 'manufacturer')).toMatchObject({ source: null, state: 'conflicted' });
    hasObservation(output, 'manufacturer', 'description', 'Fleer');
    hasObservation(output, 'manufacturer', 'title', 'Topps');
    expect(raw.itemDetails.manufacturer).toBe('Unknown');
  });

  it('does not mistake an ambiguous explicit description year for missing evidence and fall through to a title year', () => {
    const raw = candidate({ description: 'Year: maybe 1980.' });
    const output = withMetadataFieldComparisons(target(), raw);
    expect(field(output, 'year').candidateValue).toBe('Unknown');
    expect(resolution(output, 'year').state).toBe('ambiguous');
    hasObservation(output, 'year', 'description', 'maybe 1980');
    hasObservation(output, 'year', 'title', '1980');
    expect(raw.itemDetails.year).toBe('Unknown');
  });

  it('displays the full title-only Hockey season and retains the existing soft comparison and single year award', () => {
    const metadata = target({ year: '1987', sport: 'Hockey', manufacturer: 'O-Pee-Chee' });
    const raw = candidate({ title: '1986-87 O-Pee-Chee Hockey Rickey Henderson #482 PSA 7', itemDetails: { year: 'Unknown', sport: 'Hockey' } });
    const output = withMetadataFieldComparisons(metadata, raw);
    titleResolved(output, 'year', '1986-87');
    expect(field(output, 'year')).toMatchObject({ status: 'soft_difference', titleDerivedStatus: 'soft_difference' });
    expect(resolution(output, 'year').originalValue).toBe('Unknown');
    expect(output.metadataScoreAwards.filter((award: Row) => award.field === 'year')).toMatchObject([
      { source: 'title', awardedPoints: 15 },
    ]);
    expect(raw.itemDetails.year).toBe('Unknown');
  });

  it('does not promote a PSA/DNA autograph-only number to physical Grade or physical Is Graded', () => {
    const raw = candidate({ title: '1980 Topps Rickey Henderson #482 PSA/DNA GEM MT 10', itemDetails: { autographGrade: '10' } });
    const output = withMetadataFieldComparisons(target(), raw);
    expect(field(output, 'grade').candidateValue).toBe('Unknown');
    expect(resolution(output, 'grade').state).not.toBe('resolved');
    expect(field(output, 'isGraded').candidateValue).toBe('Unknown');
    expect(output.metadataScoreAwards.filter((award: Row) => award.field === 'grade')).toEqual([]);
    expect(output.itemDetails.autographGrade).toBe('10');
  });

  it('resolves bare BBCE authentication on a box without manufacturing a numerical grade or raw/graded state', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1987', manufacturer: 'Topps', sport: 'Baseball', productFormat: 'Box', authenticationCompany: 'BBCE', isGraded: 'Unknown' } });
    const raw = { title: '1987 Topps Baseball Wax Box BBCE', itemDetails: { grade: 'Unknown', isGraded: 'Unknown' } };
    const output = withMetadataFieldComparisons(metadata, raw);
    titleResolved(output, 'authenticationCompany', 'BBCE');
    expect(field(output, 'grade').candidateValue).toBe('Unknown');
    expect(field(output, 'isGraded').candidateValue).toBe('Unknown');
    expect(resolution(output, 'grade').state).toBe('missing');
    expect(resolution(output, 'isGraded').state).toBe('missing');
    expect(raw.itemDetails).toEqual({ grade: 'Unknown', isGraded: 'Unknown' });
  });

  it.each(['certificationCompany', 'gradingCompany', 'grader'])('preserves native unopened %s authentication metadata without a title token', alias => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1987', productFormat: 'Box', authenticationCompany: 'BBCE' } });
    const raw = { title: '1987 Topps Baseball Wax Box', itemDetails: { [alias]: 'BBCE' } };
    const before = structuredClone(raw), output = withMetadataFieldComparisons(metadata, raw);
    expect(field(output, 'authenticationCompany').candidateValue).toBe('BBCE');
    expect(resolution(output, 'authenticationCompany')).toMatchObject({ state: 'resolved', source: 'metadata', originalValue: 'BBCE' });
    expect(resolution(output, 'authenticationCompany').observations.some((o: Row) => o.path.includes(alias))).toBe(true);
    expect(raw).toEqual(before);
  });

  it('retains a valid opposing original authenticator instead of replacing it with title BBCE', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { productFormat: 'Box', authenticationCompany: 'BBCE' } });
    const output = withMetadataFieldComparisons(metadata, { title: '1987 Topps Baseball Wax Box BBCE', itemDetails: { certificationCompany: 'PSA' } });
    expect(field(output, 'authenticationCompany')).toMatchObject({ candidateValue: 'PSA', status: 'different' });
    expect(resolution(output, 'authenticationCompany')).toMatchObject({ state: 'conflicted', source: null, originalValue: 'PSA' });
    hasObservation(output, 'authenticationCompany', 'metadata', 'PSA');
    hasObservation(output, 'authenticationCompany', 'title', 'BBCE');
  });

  it('retains a rejected manufacturer original while displaying the independently supported BBCE authenticator', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { productFormat: 'Box', authenticationCompany: 'BBCE' } });
    const raw = { title: '1987 Topps Baseball Wax Box BBCE', itemDetails: { authenticationCompany: 'Topps' } };
    const output = withMetadataFieldComparisons(metadata, raw);
    expect(resolution(output, 'authenticationCompany')).toMatchObject({ state: 'resolved', source: 'title', originalValue: 'Topps', value: 'BBCE' });
    expect(resolution(output, 'authenticationCompany').reason).toContain('manufacturer');
    expect(raw.itemDetails.authenticationCompany).toBe('Topps');
  });

  it('retains established FASC title evidence and a typed nested Product Name without adding score awards', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1987', productFormat: 'Box', productName: '1987 Topps Baseball', fromASealedCase: 'Yes', authenticationCompany: 'BBCE' } });
    const raw: Row = { title: '1987 Topps Baseball Wax Box BBCE FASC', itemDetails: { productName: '1987 Topps Baseball' } };
    const output = withMetadataFieldComparisons(metadata, raw);
    titleResolved(output, 'fromASealedCase', 'Yes');
    expect(resolution(output, 'productName')).toMatchObject({ state: 'resolved', source: 'metadata', originalValue: '1987 Topps Baseball', value: '1987 Topps Baseball' });
    expect(output.metadataScoreAwards.filter((award: Row) => award.field === 'fromASealedCase')).toMatchObject([{ awardedPoints: 5 }]);
    expect(raw.itemDetails).toEqual({ productName: '1987 Topps Baseball' });
  });

  it('labels the existing paired certification seal as policy-derived, preserving original No and awarding seal points once', () => {
    const metadata = buildVisualTargetMetadata({ title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
      fullItemDetails: { year: '1987', sport: 'Baseball', productFormat: 'Box', authenticationCompany: 'BBCE', factorySealed: 'No' } });
    const raw: Row = { title: '1987 Topps Baseball Box BBCE', itemDetails: { authenticationCompany: 'BBCE', factorySealed: 'No' } };
    const output = withMetadataFieldComparisons(metadata, raw);
    expect(field(output, 'factorySealed')).toMatchObject({ candidateValue: 'Yes', targetValue: 'Yes', status: 'match' });
    expect(resolution(output, 'factorySealed')).toMatchObject({ state: 'resolved', source: 'policy', originalValue: 'No', value: 'Yes' });
    expect(output.metadataScoreAwards.filter((award: Row) => award.field === 'factorySealed')).toMatchObject([{ awardedPoints: 5 }]);
    expect(raw.itemDetails.factorySealed).toBe('No');
    expect(metadata).toContain('"factorySealed":"No"');
  });

  it('leaves non-Sports-Card Candidate values and resolution DTOs unchanged', () => {
    const metadata = buildVisualTargetMetadata({ title: 'The Legend of Zelda NES', category: 'video_games', itemType: 'game',
      grade: '7.00', certificationCompany: 'PSA', fullItemDetails: { gameTitle: 'The Legend of Zelda', platform: 'NES', isGraded: 'Yes' } });
    const raw = { title: 'The Legend of Zelda NES PSA 7', grade: 'Unknown', isGraded: 'Unknown' };
    const output = withMetadataFieldComparisons(metadata, raw);
    expect(field(output, 'grade')).toMatchObject({ candidateValue: 'Unknown', titleDerivedStatus: 'match' });
    expect(output.metadataFieldComparisons.every((row: Row) => row.candidateResolution === undefined)).toBe(true);
    expect(raw).toEqual({ title: 'The Legend of Zelda NES PSA 7', grade: 'Unknown', isGraded: 'Unknown' });
  });
});
