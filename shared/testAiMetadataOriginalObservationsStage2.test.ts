import { describe, expect, it } from 'vitest';
import {
  collectOriginalMetadataObservations, extractCandidateStructuredMetadata, meaningfulMetadataText,
} from './testAiMetadataValues';

describe('Stage2 pure bounded original observation ledger', () => {
  it('retains physical wrappers, normalized duplicate labels and typed array originals without mutating input or projection', () => {
    const input = { year: 1989, normalizedStructuredMetadata: { Year: '1990', year: '1989' },
      fullItemDetails: JSON.stringify({ issueYear: 1991 }),
      localizedAspects: [{ name: 'Year', values: [1989, '1989', false, 0, null, 'Unknown'] }] };
    const before = JSON.stringify(input);
    const projection = extractCandidateStructuredMetadata(input);
    const ledger = collectOriginalMetadataObservations(input);
    expect(ledger.truncated).toBe(false);
    expect(ledger.observations.map(o => o.physicalPath)).toEqual([
      'year', 'normalizedStructuredMetadata.Year', 'normalizedStructuredMetadata.year',
      'fullItemDetails.issueYear', ...Array.from({ length: 6 }, (_, i) => `localizedAspects[0].values[${i}]`),
    ]);
    expect(ledger.observations.slice(-6).map(o => o.rawScalar)).toEqual([1989, '1989', false, 0, null, 'Unknown']);
    expect(ledger.observations.slice(-6).map(o => o.arrayIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ledger.observations.slice(-6).every(o => o.arrayPath === 'localizedAspects[0].values')).toBe(true);
    expect(ledger.observations.every(o => o.inputSide === 'candidate' && o.sourceChannel === 'structured')).toBe(true);
    expect(ledger.observations[1].originalField).toBe('Year');
    expect(ledger.observations[1].normalizedLookupLabel).toBe('year');
    expect(extractCandidateStructuredMetadata(input)).toEqual(projection);
    expect(JSON.stringify(input)).toBe(before);
  });
  it('retains Other/custom raw scalars without turning the selector into another identity claim', () => {
    const input = { details: { gradingCompany: 'Other', customGradingCompany: 'CGC' } };
    expect(collectOriginalMetadataObservations(input).observations.map(o => o.rawScalar)).toEqual(['Other', 'CGC']);
    expect(extractCandidateStructuredMetadata(input)).toEqual({ gradingCompany: 'CGC', customGradingCompany: 'CGC' });
    expect(meaningfulMetadataText('Other')).toBe('');
  });
  it('does not synthesize a grade convenience original or admit new root aliases, wrappers, arbitrary objects or transported flags', () => {
    const input = { numericGrade: 8, artistName: 'not an accepted root', playerName: 'not an accepted root',
      title: '1989', name: 'identity', productName: 'identity', providerMetadata: { year: 1989 },
      raw: { year: 1989 }, arbitrary: { year: 1989 }, details: {
        title: '1989', score: 100, awards: [{ year: 1989 }], metadataFieldComparisons: [{ year: 1989 }],
        titleEvidence: { year: 1989 }, signedPayload: { year: 1989 }, year: 1990,
        metadataScoreAwards: 'MATCH', metadataOwnerStatus: 'MATCH', rankingContribution: 100,
        scoringEvidence: '1989', scoreExplanation: '1989', reasons: '1989', providerReceipt: '1989',
      } };
    const ledger = collectOriginalMetadataObservations(input);
    expect(ledger.observations.map(o => [o.originalField, o.rawScalar])).toEqual([['numericGrade', 8], ['year', 1990]]);
    expect(extractCandidateStructuredMetadata(input).grade).toBe(8);
    expect(ledger.observations.some(o => o.originalField === 'grade')).toBe(false);
  });
  it('retains repeated singleton aspects, Unicode normalized labels and propertyValue spelling', () => {
    const input = { aspects: [{ label: 'Ｙｅａｒ', propertyValue: 1989 }, { key: 'Year', value: '1990' }] };
    expect(collectOriginalMetadataObservations(input, 'target').observations).toEqual([
      { inputSide: 'target', originalField: 'Ｙｅａｒ', normalizedLookupLabel: 'year', rawScalar: 1989,
        physicalPath: 'aspects[0].propertyValue', sourceChannel: 'structured', wrapperPriority: 12 },
      { inputSide: 'target', originalField: 'Year', normalizedLookupLabel: 'year', rawScalar: '1990',
        physicalPath: 'aspects[1].value', sourceChannel: 'structured', wrapperPriority: 12 },
    ]);
  });
  it('retains repeated physical wrapper paths even for a shared object reference and safely stops cycles', () => {
    const shared = { year: 1989 };
    const input: Record<string, unknown> = { structuredMetadata: shared, fullItemDetails: shared };
    input.details = input;
    expect(collectOriginalMetadataObservations(input).observations.map(o => o.physicalPath))
      .toEqual(['structuredMetadata.year', 'fullItemDetails.year']);
  });
  it('caps scalar arrays at 256 while retaining the encountered contrary fact and records truncation', () => {
    const values = Array.from({ length: 300 }, (_, i) => i === 1 ? 1990 : 1989);
    const ledger = collectOriginalMetadataObservations({ aspects: [{ name: 'Year', values }] });
    expect(ledger.truncated).toBe(true);
    expect(ledger.observations).toHaveLength(256);
    expect(ledger.observations[1].rawScalar).toBe(1990);
    expect(ledger.observations.at(-1)?.arrayIndex).toBe(255);
  });
  it('caps object entries, wrapper depth and JSON size and ignores malformed JSON and nonscalar members', () => {
    const large = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`fact${i}`, i]));
    expect(collectOriginalMetadataObservations({ details: large }).observations).toHaveLength(512);
    expect(collectOriginalMetadataObservations({ details: large }).truncated).toBe(true);
    let deep: unknown = { year: 1989 };
    for (let i = 0; i < 8; i++) deep = { details: deep };
    expect(collectOriginalMetadataObservations(deep)).toEqual({ observations: [], truncated: true });
    expect(collectOriginalMetadataObservations({ details: '{"year":1989' }).observations).toEqual([]);
    expect(collectOriginalMetadataObservations({ details: '{' + ' '.repeat(200001) }).truncated).toBe(true);
    expect(collectOriginalMetadataObservations({ details: { year: [1989, {}, ['1990'], Infinity] } })
      .observations.map(o => meaningfulMetadataText(o.rawScalar))).toEqual(['1989', '']);
  });
  it('caps visits and does not leak a previous input into a later read', () => {
    const wrappers: unknown[] = Array.from({ length: 256 }, () => ({ aspects: Array.from({ length: 256 }, () => ({ name: 'Year', value: 1989 })) }));
    const ledger = collectOriginalMetadataObservations({ details: wrappers });
    expect(ledger.truncated).toBe(true);
    expect(ledger.observations.length).toBeLessThan(2048);
    expect(collectOriginalMetadataObservations({ year: 1990 }).observations.map(o => o.rawScalar)).toEqual([1990]);
  });
});
