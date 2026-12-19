import { describe, expect, it } from 'vitest';
import { collectOriginalMetadataObservations, type OriginalMetadataObservation } from './testAiMetadataValues';
import { collectSportsCardNamedOriginals } from './testAiSportsCardNamedOriginals';

// Exercise the intended integration: keep the generic ledger and deduplicate
// only identical field/path/value observations, never independent occurrences.
function originals(input: unknown): OriginalMetadataObservation[] {
  const result = new Map<string, OriginalMetadataObservation>();
  for (const observation of [
    ...collectOriginalMetadataObservations(input).observations,
    ...collectSportsCardNamedOriginals(input).observations,
  ]) {
    result.set(JSON.stringify([observation.originalField, observation.physicalPath, typeof observation.rawScalar, observation.rawScalar]), observation);
  }
  return [...result.values()];
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

const named = (name: string, value: unknown, values: unknown, propertyValue?: unknown) => ({ name, value, values, ...(propertyValue === undefined ? {} : { propertyValue }) });

describe('supplemental Sports Card named originals', () => {
  it.each(['Unknown', 'Topps'])('retains Manufacturer value=%s and every values claim in the real collector union', value => {
    const input = { localizedAspects: [named('Manufacturer', value, ['Fleer'])] };
    const generic = collectOriginalMetadataObservations(input).observations;
    expect(generic.map(observation => observation.rawScalar)).toEqual([value]);
    expect(originals(input)).toEqual([
      expect.objectContaining({ originalField: 'Manufacturer', normalizedLookupLabel: 'manufacturer', rawScalar: value, physicalPath: 'localizedAspects[0].value' }),
      expect.objectContaining({ originalField: 'Manufacturer', rawScalar: 'Fleer', physicalPath: 'localizedAspects[0].values[0]', arrayIndex: 0, arrayPath: 'localizedAspects[0].values' }),
    ]);
    expect(collectSportsCardNamedOriginals(input)).toMatchObject({ truncated: false, malformed: false });
  });

  it('retains independently opposing Year value and values', () => {
    expect(originals({ aspects: [named('Year', 1980, [1982])] })).toEqual([
      expect.objectContaining({ originalField: 'Year', rawScalar: 1980, physicalPath: 'aspects[0].value' }),
      expect.objectContaining({ originalField: 'Year', rawScalar: 1982, physicalPath: 'aspects[0].values[0]' }),
    ]);
  });

  it.each(['name', 'key', 'label', 'propertyName'])('supports %s labels with all three value keys and physical spelling', nameKey => {
    const input = { itemSpecifics: [{ [nameKey]: 'Manufacturer', Value: 'Topps', VALUES: ['Fleer', 'Donruss'], 'Property Value': 'Upper Deck' }] };
    const actual = collectSportsCardNamedOriginals(input);
    expect(actual).toMatchObject({ malformed: false, truncated: false });
    expect(actual.observations.map(({ rawScalar, physicalPath }) => [rawScalar, physicalPath])).toEqual([
      ['Topps', 'itemSpecifics[0].Value'],
      ['Fleer', 'itemSpecifics[0].VALUES[0]'],
      ['Donruss', 'itemSpecifics[0].VALUES[1]'],
      ['Upper Deck', 'itemSpecifics[0].Property Value'],
    ]);
    expect(actual.observations.every(observation => observation.originalField === 'Manufacturer' && observation.normalizedLookupLabel === 'manufacturer')).toBe(true);
  });

  it('keeps all original paths across nested raw wrappers, arrays, and JSON', () => {
    const input = {
      raw: [{ rawMetadata: JSON.stringify({ localizedAspects: [named('Manufacturer', 'Topps', ['Fleer'], 'Donruss')] }) }],
      details: JSON.stringify([{ key: 'Year', value: 1980, propertyValue: [1982, 1983] }]),
    };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ truncated: false, malformed: false });
    expect(result.observations.map(({ rawScalar, physicalPath }) => [rawScalar, physicalPath])).toEqual([
      ['Topps', 'raw[0].rawMetadata.localizedAspects[0].value'],
      ['Fleer', 'raw[0].rawMetadata.localizedAspects[0].values[0]'],
      ['Donruss', 'raw[0].rawMetadata.localizedAspects[0].propertyValue'],
      [1980, 'details[0].value'],
      [1982, 'details[0].propertyValue[0]'],
      [1983, 'details[0].propertyValue[1]'],
    ]);
  });

  it.each([
    'normalizedStructuredMetadata', 'structuredMetadata', 'soldCompsMetadata',
    'fullItemDetails', 'itemDetails', 'item_details', 'details', 'itemSpecifics',
    'item_specifics', 'localizedAspects', 'specifics', 'aspects', 'metadata', 'rawMetadata', 'raw',
  ])('accepts only original wrapper %s without changing its spelling', wrapper => {
    const result = collectSportsCardNamedOriginals({ [wrapper]: { propertyName: 'Year', propertyValue: [1980, 1982] } });
    expect(result).toMatchObject({ malformed: false, truncated: false });
    expect(result.observations.map(observation => observation.physicalPath)).toEqual([`${wrapper}.propertyValue[0]`, `${wrapper}.propertyValue[1]`]);
  });

  it('retains the full generic observation type and wrapper priority', () => {
    const input = { details: { localizedAspects: [{ name: 'Year', values: [1980, 1982] }] } };
    const generic = collectOriginalMetadataObservations(input).observations;
    expect(collectSportsCardNamedOriginals(input).observations).toEqual(generic);
    expect(generic[1]).toEqual({ inputSide: 'candidate', originalField: 'Year', normalizedLookupLabel: 'year', rawScalar: 1982,
      physicalPath: 'details.localizedAspects[0].values[1]', arrayIndex: 1, arrayPath: 'details.localizedAspects[0].values', sourceChannel: 'structured', wrapperPriority: 17 });
  });

  it('preserves meaningful false, No, zero, placeholders, and missing scalar originals', () => {
    const input = { metadata: [{ label: 'Rookie Card', value: false, values: ['No', 0, 'Unknown', null, undefined] }] };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ truncated: false, malformed: false });
    expect(result.observations.map(observation => observation.rawScalar)).toEqual([false, 'No', 0, 'Unknown', null, undefined]);
    expect(result.observations.map(observation => observation.physicalPath)).toEqual([
      'metadata[0].value', 'metadata[0].values[0]', 'metadata[0].values[1]', 'metadata[0].values[2]', 'metadata[0].values[3]', 'metadata[0].values[4]',
    ]);
  });

  it('preserves shared-object occurrences rather than globally suppressing them', () => {
    const occurrence = named('Manufacturer', 'Topps', ['Fleer']);
    const result = collectSportsCardNamedOriginals({ details: [occurrence, occurrence], rawMetadata: occurrence });
    expect(result.observations.map(observation => observation.physicalPath)).toEqual([
      'details[0].value', 'details[0].values[0]', 'details[1].value', 'details[1].values[0]', 'rawMetadata.value', 'rawMetadata.values[0]',
    ]);
    expect(result).toMatchObject({ truncated: false, malformed: false });
  });

  it('does not replicate direct fields, including nested direct fields', () => {
    const input = { manufacturer: 'Topps', year: 1980, raw: { manufacturer: 'Fleer', itemDetails: { year: 1982 } } };
    expect(collectSportsCardNamedOriginals(input)).toEqual({ observations: [], truncated: false, malformed: false });
    expect(collectOriginalMetadataObservations(input).observations.length).toBeGreaterThan(0);
  });

  it('does not stringify objects, recurse into named values, or hide readable siblings', () => {
    const input = { localizedAspects: [{ name: 'Manufacturer', value: { value: 'Topps', metadata: { name: 'Year', value: 1980 } },
      values: ['Fleer', ['Topps'], { name: 'Manufacturer', value: 'Donruss' }], propertyValue: 'Upper Deck' }] };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ malformed: true, truncated: false });
    expect(result.observations.map(({ rawScalar, physicalPath }) => [rawScalar, physicalPath])).toEqual([
      ['Fleer', 'localizedAspects[0].values[0]'], ['Upper Deck', 'localizedAspects[0].propertyValue'],
    ]);
    expect(result.observations.some(observation => String(observation.rawScalar).includes('[object Object]'))).toBe(false);
  });

  it.each([Symbol('unknown'), 1n, () => 'Topps', NaN, Infinity])('reports unsupported deciding scalar %s as malformed', value => {
    const result = collectSportsCardNamedOriginals({ aspects: [{ name: 'Manufacturer', value, values: ['Fleer'] }] });
    expect(result).toMatchObject({ malformed: true, truncated: false });
    expect(result.observations.map(observation => observation.rawScalar)).toEqual(['Fleer']);
  });

  it('flags an overlong deciding scalar without erasing its original', () => {
    const result = collectSportsCardNamedOriginals({ metadata: { name: 'Manufacturer', value: 'x'.repeat(4097) } });
    expect(result).toMatchObject({ malformed: true, truncated: false });
    expect(result.observations[0].rawScalar).toHaveLength(4097);
  });

  it.each(['{malformed', 'not JSON metadata', 42, true])('reports unreadable accepted wrapper %s as malformed', raw => {
    expect(collectSportsCardNamedOriginals({ raw })).toEqual({ observations: [], malformed: true, truncated: false });
  });

  it('does not let excluded comparison, score, approval, title or arbitrary DTOs supply originals', () => {
    const malicious = { metadata: named('Manufacturer', 'Fleer', ['Donruss']) };
    const input = {
      comparisons: malicious, metadataFieldComparisons: malicious, comparisonResolution: malicious,
      score: malicious, scoringEvidence: malicious, approval: malicious, signedPayload: malicious,
      title: malicious, description: malicious, providerReceipts: malicious, arbitrary: malicious,
      raw: { score: malicious, approval: malicious, arbitrary: malicious },
      localizedAspects: [{ name: 'Score', value: { unsupported: true }, values: ['Fleer'] },
        { name: 'Approval', value: 'Topps' }, { name: 'Title', value: 'Fleer' }, { name: 'Manufacturer', value: 'Topps' }],
    };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ truncated: false, malformed: false });
    expect(result.observations).toEqual([expect.objectContaining({ originalField: 'Manufacturer', rawScalar: 'Topps', physicalPath: 'localizedAspects[3].value' })]);
  });

  it('does not evaluate unrelated or deciding accessors', () => {
    const input = { metadata: { name: 'Manufacturer', values: ['Fleer'] } };
    Object.defineProperty(input, 'approval', { enumerable: true, get() { throw new Error('must not read derived DTO'); } });
    Object.defineProperty(input.metadata, 'value', { enumerable: true, get() { throw new Error('unreadable original'); } });
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ malformed: true, truncated: false });
    expect(result.observations.map(observation => observation.rawScalar)).toEqual(['Fleer']);
  });

  it('is pure with frozen original arrays, records, and JSON wrappers', () => {
    const input = freeze({ raw: { localizedAspects: [named('Manufacturer', 'Topps', ['Fleer'])] }, metadata: JSON.stringify(named('Year', 1980, [1982])) });
    const before = JSON.stringify(input);
    const first = collectSportsCardNamedOriginals(input);
    expect(collectSportsCardNamedOriginals(input)).toEqual(first);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('Sports Card named-original bounds', () => {
  it('caps named scalar arrays at 256 while keeping actual indexes', () => {
    const values = Array.from({ length: 257 }, (_, index) => index);
    const result = collectSportsCardNamedOriginals({ aspects: [{ name: 'Year', values }] });
    expect(result).toMatchObject({ malformed: false, truncated: true });
    expect(result.observations).toHaveLength(256);
    expect(result.observations[255]).toMatchObject({ rawScalar: 255, physicalPath: 'aspects[0].values[255]', arrayIndex: 255, arrayPath: 'aspects[0].values' });
  });

  it('caps wrapper arrays at 256', () => {
    const input = { aspects: Array.from({ length: 257 }, (_, value) => ({ name: 'Year', value })) };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ malformed: false, truncated: true });
    expect(result.observations).toHaveLength(256);
    expect(result.observations.at(-1)?.physicalPath).toBe('aspects[255].value');
  });

  it('does not shift sparse original scalar indexes', () => {
    const values: unknown[] = []; values[5] = false;
    expect(collectSportsCardNamedOriginals({ aspects: [{ name: 'Rookie Card', values }] }).observations).toEqual([
      expect.objectContaining({ rawScalar: false, physicalPath: 'aspects[0].values[5]', arrayIndex: 5, arrayPath: 'aspects[0].values' }),
    ]);
  });

  it('caps each object at 512 entries, including named value keys', () => {
    const details = { ...Object.fromEntries(Array.from({ length: 512 }, (_, index) => [`ignored${index}`, index])), aspects: [named('Year', 1980, [1982])] };
    expect(collectSportsCardNamedOriginals({ details })).toEqual({ observations: [], malformed: false, truncated: true });
    const namedRecord = { name: 'Year', value: 1980, ...Object.fromEntries(Array.from({ length: 510 }, (_, index) => [`ignored${index}`, index])), values: [1982] };
    expect(collectSportsCardNamedOriginals({ details: namedRecord })).toMatchObject({ malformed: false, truncated: true,
      observations: [expect.objectContaining({ rawScalar: 1980, physicalPath: 'details.value' })] });
  });

  it('accepts depth six but reports deeper wrapper evidence as bounded out', () => {
    const atDepth = (depth: number) => {
      let input: unknown = named('Year', 1980, [1982]);
      for (let index = 0; index < depth; index++) input = { raw: input };
      return input;
    };
    expect(collectSportsCardNamedOriginals(atDepth(6))).toMatchObject({ truncated: false, malformed: false,
      observations: [expect.objectContaining({ physicalPath: 'raw.raw.raw.raw.raw.raw.value' }), expect.objectContaining({ physicalPath: 'raw.raw.raw.raw.raw.raw.values[0]' })] });
    expect(collectSportsCardNamedOriginals(atDepth(7))).toEqual({ observations: [], truncated: true, malformed: false });
  });

  it('charges JSON decoding against the depth budget', () => {
    let input: unknown = JSON.stringify(named('Year', 1980, [1982]));
    for (let index = 0; index < 6; index++) input = { raw: input };
    expect(collectSportsCardNamedOriginals(input)).toEqual({ observations: [], truncated: true, malformed: false });
  });

  it('caps global work at 2048 nodes even with many individually bounded records', () => {
    const input = { aspects: Array.from({ length: 256 }, () => named('Year', 1980, Array.from({ length: 256 }, () => 1982))) };
    const result = collectSportsCardNamedOriginals(input);
    expect(result).toMatchObject({ truncated: true, malformed: false });
    expect(result.observations.length).toBeGreaterThan(0);
    expect(result.observations.length).toBeLessThanOrEqual(2048);
    expect(collectSportsCardNamedOriginals(input)).toEqual(result);
  });

  it('marks a cyclic original wrapper incomplete without losing readable named facts', () => {
    const raw: Record<string, unknown> = named('Manufacturer', 'Topps', ['Fleer']); raw.raw = raw;
    const result = collectSportsCardNamedOriginals({ raw });
    expect(result).toMatchObject({ truncated: true, malformed: false });
    expect(result.observations.map(observation => observation.physicalPath)).toEqual(['raw.value', 'raw.values[0]']);
  });

  it('terminates a cyclic wrapper array and unsupported cyclic named value', () => {
    const raw: unknown[] = []; raw.push(raw);
    expect(collectSportsCardNamedOriginals({ raw })).toEqual({ observations: [], truncated: true, malformed: false });
    const values: unknown[] = ['Fleer']; values.push(values);
    expect(collectSportsCardNamedOriginals({ metadata: { name: 'Manufacturer', values } })).toMatchObject({ truncated: false, malformed: true,
      observations: [expect.objectContaining({ rawScalar: 'Fleer', physicalPath: 'metadata.values[0]' })] });
  });

  it('reports overlong JSON wrappers as truncated without parsing them', () => {
    expect(collectSportsCardNamedOriginals({ details: `{${' '.repeat(200000)}}` })).toEqual({ observations: [], malformed: false, truncated: true });
  });
});
