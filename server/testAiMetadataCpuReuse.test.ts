import { afterEach, describe, expect, it, vi } from 'vitest';

// Import the real deterministic implementation without loading the model boundary.
vi.mock('./_core/llm', () => ({
  invokeLLM: vi.fn(() => { throw new Error('Model calls are forbidden in metadata CPU reuse tests'); }),
}));
import { invokeLLM } from './_core/llm';
import { extractCandidateStructuredMetadata, readMetadataValue } from '../shared/testAiMetadataValues';
import {
  buildVisualTargetMetadata, coinsSingleVisualScore, moviesIndividualVisualScore,
  videoGameGameVisualScore, withMetadataFieldComparisons,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';

afterEach(() => expect(invokeLLM).not.toHaveBeenCalled());

type NormalizationCall = { value: string; form: string | undefined };

/** No private exports, cache reset, timers, or assertions about wall-clock speed. */
function observeNormalization(run: (calls: NormalizationCall[]) => void): void {
  const original = String.prototype.normalize;
  const calls: NormalizationCall[] = [];
  const spy = vi.spyOn(String.prototype, 'normalize').mockImplementation(function (this: string, form?: string) {
    calls.push({ value: String(this), form });
    return original.call(this, form);
  });
  try {
    run(calls);
  } finally {
    // Restore even when the intentionally red untouched-baseline assertion fails.
    spy.mockRestore();
  }
}

function callsFor(calls: NormalizationCall[], label: string): NormalizationCall[] {
  return calls.filter(call => call.value === label);
}

function comparison(rows: MetadataFieldComparison[], key: string): MetadataFieldComparison {
  const row = rows.find(entry => entry.fieldKey === key);
  expect(row, `missing comparison ${key}`).toBeDefined();
  return row!;
}

function mintRows(rows: MetadataFieldComparison[]): MetadataFieldComparison[] {
  return rows.filter(row => /^(?:mint|mintmark)$/.test(
    String(row.fieldKey ?? row.targetField).toLowerCase().replace(/[^a-z]/g, ''),
  ));
}

function transportRow(fieldKey: string, candidateValue = 'stale'): MetadataFieldComparison {
  return {
    fieldKey, targetField: fieldKey, targetValue: 'stale', candidateField: fieldKey,
    candidateValue, status: 'unknown', titleDerivedField: `${fieldKey} (from title)`,
    titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown',
    rankingContribution: { matched: false, structured: false, titleDerived: false, reasons: ['stale'] },
  };
}

describe('bounded exact-string metadata field-key reuse', () => {
  it('warms each exact label once and reuses it across reads and fresh candidate extraction', () => {
    const label = 'CPU-Reuse / Exact Label 01';
    const record = { [label]: 'first value' };
    observeNormalization(calls => {
      expect(readMetadataValue(record, [label])).toBe('first value');
      expect(callsFor(calls, label)).toEqual([{ value: label, form: 'NFKC' }]);
      calls.length = 0;
      for (let index = 0; index < 8; index++) {
        record[label] = `fresh value ${index}`;
        expect(readMetadataValue(record, [label])).toBe(`fresh value ${index}`);
        const projected = extractCandidateStructuredMetadata({ itemDetails: record });
        expect(readMetadataValue(projected, [label])).toBe(`fresh value ${index}`);
      }
      expect(callsFor(calls, label)).toEqual([]);
    });
  });

  it('keys reuse by exact original spelling, not by the already-normalized label', () => {
    const first = 'CPU-Reuse-Spelling-02';
    const second = 'cpu reuse spelling 02';
    observeNormalization(calls => {
      expect(readMetadataValue({ [first]: 'one' }, [first])).toBe('one');
      calls.length = 0;
      expect(readMetadataValue({ [second]: 'two' }, [second])).toBe('two');
      expect(callsFor(calls, second)).toEqual([{ value: second, form: 'NFKC' }]);
      calls.length = 0;
      expect(readMetadataValue({ [first]: 'changed one' }, [first])).toBe('changed one');
      expect(readMetadataValue({ [second]: 'changed two' }, [second])).toBe('changed two');
      expect(callsFor(calls, first)).toEqual([]);
      expect(callsFor(calls, second)).toEqual([]);
    });
  });

  it('reuses an empty normalized result rather than treating it as a cache miss', () => {
    const label = '🪙…！？---';
    observeNormalization(calls => {
      expect(readMetadataValue({ [label]: 'literal empty-key fact' }, [label])).toBe('literal empty-key fact');
      expect(callsFor(calls, label)).toEqual([{ value: label, form: 'NFKC' }]);
      calls.length = 0;
      expect(readMetadataValue({ [label]: false }, [label])).toBe('false');
      expect(readMetadataValue({ [label]: 0 }, [label])).toBe('0');
      // The extractor still omits an empty canonical identity; caching must not change that.
      expect(extractCandidateStructuredMetadata({ itemDetails: { [label]: 'not identity' } })).toEqual({});
      expect(callsFor(calls, label)).toEqual([]);
    });
  });

  it.each([
    { label: 'x'.repeat(256), retained: true },
    { label: 'x'.repeat(257), retained: false },
    // Supplementary characters count as two UTF-16 units, not one code point.
    { label: `cpu${'🪙'.repeat(126)}-`, retained: true },
    { label: `cpu${'🪙'.repeat(126)}--`, retained: false },
  ])('preserves values and the raw UTF-16 retention bound (retained=$retained)', ({ label, retained }) => {
    expect(label.length).toBe(retained ? 256 : 257);
    observeNormalization(calls => {
      expect(readMetadataValue({ [label]: 'first' }, [label])).toBe('first');
      expect(callsFor(calls, label).length).toBeGreaterThan(0);
      calls.length = 0;
      expect(readMetadataValue({ [label]: 'second' }, [label])).toBe('second');
      if (retained) expect(callsFor(calls, label)).toEqual([]);
      else expect(callsFor(calls, label).length).toBeGreaterThan(0);
    });
  });

  it.each([
    { label: `${'ﬃ'.repeat(85)}x`, alias: `${'ffi'.repeat(85)}x`, retained: true },
    { label: `${'ﬃ'.repeat(85)}xy`, alias: `${'ffi'.repeat(85)}xy`, retained: false },
  ])('bounds normalized-result expansion independently of the short raw key (retained=$retained)', ({ label, alias, retained }) => {
    expect(label.length).toBeLessThan(256);
    expect(alias.length).toBe(retained ? 256 : 257);
    observeNormalization(calls => {
      expect(readMetadataValue({ [label]: 'compatibility fact' }, [alias])).toBe('compatibility fact');
      expect(callsFor(calls, label).length).toBeGreaterThan(0);
      calls.length = 0;
      expect(readMetadataValue({ [label]: 'fresh compatibility fact' }, [alias])).toBe('fresh compatibility fact');
      if (retained) expect(callsFor(calls, label)).toEqual([]);
      else expect(callsFor(calls, label).length).toBeGreaterThan(0);
    });
  });

  it('evicts an old exact label after more than 2,048 distinct keys while retaining correct values through repeated churn', () => {
    const old = 'customCPU-Reuse / Old Eviction Label 03';
    const last = 'customCPU-Reuse / Churn Label 03 / 4099';
    observeNormalization(calls => {
      expect(readMetadataValue({ [old]: 'old fact' }, [old])).toBe('old fact');
      calls.length = 0;
      expect(readMetadataValue({ [old]: 'warm fact' }, [old])).toBe('warm fact');
      expect(callsFor(calls, old)).toEqual([]);
      // One distinct raw string per read; this crosses the limit at least twice.
      for (let index = 0; index < 4100; index++) {
        const label = `customCPU-Reuse / Churn Label 03 / ${index}`;
        expect(readMetadataValue({ [label]: `fact ${index}` }, [label])).toBe(`fact ${index}`);
      }
      calls.length = 0;
      expect(readMetadataValue({ [last]: 'latest changed fact' }, [last])).toBe('latest changed fact');
      expect(callsFor(calls, last)).toEqual([]);
      expect(readMetadataValue({ [old]: 'old changed fact' }, [old])).toBe('old changed fact');
      expect(callsFor(calls, old)).toEqual([{ value: old, form: 'NFKC' }]);
      calls.length = 0;
      expect(readMetadataValue({ [old]: 'warm again' }, [old])).toBe('warm again');
      expect(callsFor(calls, old)).toEqual([]);
    });
  });

  it('clears all old keys exactly when a 2,049th retained key would be inserted', () => {
    // A custom-prefixed exact alias needs no separate custom companion key.
    const anchor = 'customCPU-Reuse / Exact Capacity Anchor 04';
    const read = (label: string) => expect(readMetadataValue({ [label]: label }, [label])).toBe(label);
    observeNormalization(calls => {
      read(anchor);
      let firstAfterClear = '';
      // Discover a clear through the public reader; never reset/export private state.
      for (let index = 0; index < 2049; index++) {
        const label = `customCPU-Reuse / Capacity Synchronize 04 / ${index}`;
        read(label);
        calls.length = 0;
        read(anchor);
        if (callsFor(calls, anchor).length) {
          firstAfterClear = label;
          break;
        }
      }
      expect(firstAfterClear).not.toBe('');
      // The just-cleared Map has exactly the new label and reinserted anchor.
      for (let index = 0; index < 2046; index++) read(`customCPU-Reuse / Capacity Fill 04 / ${index}`);
      const middle = 'customCPU-Reuse / Capacity Fill 04 / 1023';
      calls.length = 0;
      for (const label of [firstAfterClear, anchor, middle]) read(label);
      expect(calls).toEqual([]); // 2,048 entries remain retained before insertion.
      read('customCPU-Reuse / Capacity Overflow 04');
      calls.length = 0;
      for (const label of [firstAfterClear, anchor, middle]) {
        read(label);
        expect(callsFor(calls, label)).toEqual([{ value: label, form: 'NFKC' }]);
      }
      calls.length = 0;
      for (const label of [firstAfterClear, anchor, middle]) read(label);
      expect(calls).toEqual([]);
    });
  });
});

describe('metadata semantics and input ownership remain fresh', () => {
  it('preserves Unicode, punctuation, custom recovery, literal values and exact-spelling precedence in both insertion orders', () => {
    const cases: Array<{ record: Record<string, unknown>; aliases: string[]; expected: string }> = [
      { record: { 'Ｍｉｎｔ Ｍａｒｋ': 'New Orleans Mint' }, aliases: ['mintMark'], expected: 'New Orleans Mint' },
      { record: { 'ⓎⒺⒶⓇ': '2025' }, aliases: ['year'], expected: '2025' },
      { record: { 'oﬃce-code': 'Literal ﬃ value' }, aliases: ['officeCode'], expected: 'Literal ﬃ value' },
      { record: { 'PLAT-FORM': 'Other', 'CUSTOM platform': ' NES ' }, aliases: ['platform'], expected: 'NES' },
      { record: { 'Grading Company': 'Other', 'custom certification_company': 'WATA' }, aliases: ['gradingCompany', 'certificationCompany'], expected: 'WATA' },
      { record: { platform: 'SNES', Platform: 'NES', customPlatform: 'Game Boy Color' }, aliases: ['platform'], expected: 'SNES' },
      { record: { Platform: 'NES', platform: 'SNES', customPlatform: 'Game Boy Color' }, aliases: ['platform'], expected: 'SNES' },
      { record: { 'Ｇｒａｄｅ': '7.50', grade: '8.50' }, aliases: ['grade'], expected: '8.50' },
      { record: { grade: '8.50', 'Ｇｒａｄｅ': '7.50' }, aliases: ['grade'], expected: '8.50' },
      { record: { platform: 'Unknown', Console: 'NES' }, aliases: ['platform', 'console'], expected: 'NES' },
      { record: { 'custom-key': 'Direct punctuation' }, aliases: ['customkey'], expected: 'Direct punctuation' },
      { record: { '1field': 'Digit fact' }, aliases: ['1field'], expected: 'Digit fact' },
      { record: { sealed: false, factorySealed: true }, aliases: ['sealed', 'factorySealed'], expected: 'false' },
      { record: { quantity: 0 }, aliases: ['quantity'], expected: '0' },
      { record: { Platform: ['Unknown', 'NES', false, 0, null, { value: 'SNES' }] }, aliases: ['platform'], expected: 'NES, false, 0' },
    ];
    for (let pass = 0; pass < 3; pass++) {
      for (const { record, aliases, expected } of cases) expect(readMetadataValue(record, aliases)).toBe(expected);
    }
  });

  it('extracts current nested facts after mutating the same candidate root and shared raw wrapper', () => {
    const rawMetadata = { aspects: { 'Mint Mark': 'O', denomination: 'Dollar' } };
    const candidate = { itemDetails: { year: '2025', country: 'United States' }, rawMetadata };
    const first = extractCandidateStructuredMetadata(candidate);
    expect(first).toMatchObject({ year: '2025', mintMark: 'O', denomination: 'Dollar' });
    candidate.itemDetails.year = '2024';
    rawMetadata.aspects['Mint Mark'] = 'S';
    const second = extractCandidateStructuredMetadata(candidate);
    expect(second).toMatchObject({ year: '2024', mintMark: 'S', denomination: 'Dollar' });
    expect(first).toMatchObject({ year: '2025', mintMark: 'O' });
    expect(second).not.toBe(first);
  });

  it('does not combine direct overrides on two roots that share one detail object', () => {
    const itemDetails = { year: '2025', platform: 'NES' };
    const left = { year: '2024', itemDetails };
    const right = { year: '2026', itemDetails };
    expect(extractCandidateStructuredMetadata(left)).toMatchObject({ year: '2024', platform: 'NES' });
    expect(extractCandidateStructuredMetadata(right)).toMatchObject({ year: '2026', platform: 'NES' });
    itemDetails.platform = 'SNES';
    expect(extractCandidateStructuredMetadata(left)).toMatchObject({ year: '2024', platform: 'SNES' });
    expect(extractCandidateStructuredMetadata(right)).toMatchObject({ year: '2026', platform: 'SNES' });
  });

  it('copies primitive source arrays on every extraction without retaining source or output mutations', () => {
    const sourceValues: unknown[] = ['Unknown', 'NES', false, 0, null, { value: 'not a primitive' }];
    const candidate = { rawMetadata: { itemSpecifics: [{ name: 'Platform', value: sourceValues }] } };
    const first = extractCandidateStructuredMetadata(candidate);
    expect(first.platform).toEqual(['Unknown', 'NES', false, 0, null]);
    expect(first.platform).not.toBe(sourceValues);
    (first.platform as unknown[]).push('output-only');
    expect(sourceValues).not.toContain('output-only');
    sourceValues[1] = 'SNES';
    const second = extractCandidateStructuredMetadata(candidate);
    expect(second.platform).toEqual(['Unknown', 'SNES', false, 0, null]);
    expect(second.platform).not.toBe(first.platform);
    expect(second.platform).not.toBe(sourceValues);
    expect(first.platform).toEqual(['Unknown', 'NES', false, 0, null, 'output-only']);
    (second.platform as unknown[])[1] = 'second-output-only';
    expect(sourceValues[1]).toBe('SNES');
  });
});

describe('real public comparison and scorer CPU-reuse safeguards', () => {
  it('refreshes year comparisons and scores after nested mutation without caching the candidate object or its old table', () => {
    const target = buildVisualTargetMetadata({ title: '2025 Silver Eagle', category: 'coins', itemType: 'single_coin',
      itemDetails: { year: '2025', country: 'United States', denomination: '$1', variety: 'Silver Eagle', isGraded: 'No' } });
    const candidate = { title: 'Silver Eagle', itemDetails: { year: '2025', country: 'United States', denomination: '$1', variety: 'Silver Eagle', isGraded: 'No' } };
    const firstScore = coinsSingleVisualScore(candidate, target);
    const first = withMetadataFieldComparisons(target, candidate);
    expect(comparison(first.metadataFieldComparisons, 'year')).toMatchObject({ candidateValue: '2025', status: 'match' });
    candidate.itemDetails.year = '2024';
    const changedScore = coinsSingleVisualScore(candidate, target);
    const changed = withMetadataFieldComparisons(target, { ...candidate, metadataFieldComparisons: first.metadataFieldComparisons });
    expect(comparison(changed.metadataFieldComparisons, 'year')).toMatchObject({ candidateValue: '2024', status: 'different' });
    expect(comparison(first.metadataFieldComparisons, 'year')).toMatchObject({ candidateValue: '2025', status: 'match' });
    expect(changedScore.score).toBe(firstScore.score - 15);
    expect(firstScore.awards).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'yearDate', awardedPoints: 15 })]));
    expect(changedScore.awards.some(award => award.field === 'yearDate')).toBe(false);
  });

  it.each([
    { label: 'historical Dahlonega D', year: '1854', country: 'United States', mint: 'Dahlonega Mint', mark: 'D', status: 'match', points: 10 },
    { label: 'modern Denver D', year: '1921', country: 'United States', mint: 'Denver Mint', mark: 'D', status: 'match', points: 10 },
    { label: 'wrong D era', year: '1854', country: 'United States', mint: 'Denver Mint', mark: 'D', status: 'different', points: 0 },
    { label: 'ambiguous undated D', year: '', country: 'United States', mint: 'Dahlonega Mint', mark: 'D', status: 'unknown', points: 0 },
    // The foreign scorer's existing generic substring match earns 10 for D in
    // Denver. Its comparison remains different with two rows: do not fix policy
    // or merge it with the U.S.-specific identity reader in this CPU patch.
    { label: 'foreign country keeps generic scoring and separate mint rows', year: '1921', country: 'Canada', mint: 'Denver Mint', mark: 'D', status: 'different', points: 10 },
  ])('preserves $label scoring and comparison identity', fixture => {
    const target = buildVisualTargetMetadata({ title: 'Fixture Coin', category: 'coins', itemType: 'single_coin',
      itemDetails: { year: fixture.year, country: fixture.country, mintMark: fixture.mint, mint: fixture.mint } });
    const candidate: VisualSourceCandidate = { title: 'Fixture Coin', itemDetails: { year: fixture.year, country: fixture.country, mintMark: fixture.mark, mint: fixture.mark } };
    const scoring = coinsSingleVisualScore(candidate, target);
    expect(scoring.awards.filter(award => award.field === 'mintMark').reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(fixture.points);
    const projected = withMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: scoring.awards });
    const rows = mintRows(projected.metadataFieldComparisons);
    expect(rows.length).toBe(fixture.country === 'United States' ? 1 : 2);
    expect(rows.every(row => row.status === fixture.status)).toBe(true);
  });

  it('does not leak the invocation-local U.S. predicate between interleaved targets or retain a candidate-dependent result', () => {
    const target = (country: string, itemType = 'single_coin') => buildVisualTargetMetadata({ title: 'Fixture Coin', category: 'coins', itemType,
      itemDetails: { country, year: '1921', mintMark: 'Denver Mint', mint: 'Denver Mint' } });
    const us = target('United States'), foreign = target('Canada'), set = target('United States', 'coin_set');
    const candidate = { title: 'Fixture Coin', itemDetails: { year: '1921', mintMark: 'D', mint: 'D' } };
    const before = { us: withMetadataFieldComparisons(us, candidate), foreign: withMetadataFieldComparisons(foreign, candidate), set: withMetadataFieldComparisons(set, candidate) };
    expect(mintRows(before.us.metadataFieldComparisons)).toHaveLength(1);
    expect(mintRows(before.foreign.metadataFieldComparisons)).toHaveLength(2);
    for (const metadata of [foreign, us, set, foreign, set, us]) {
      const expected = metadata === us ? before.us : metadata === foreign ? before.foreign : before.set;
      expect(withMetadataFieldComparisons(metadata, candidate)).toEqual(expected);
    }
    candidate.itemDetails.mintMark = 'S';
    candidate.itemDetails.mint = 'S';
    expect(mintRows(withMetadataFieldComparisons(us, candidate).metadataFieldComparisons)[0].status).toBe('different');
    expect(mintRows(before.us.metadataFieldComparisons)[0].status).toBe('match');
  });

  it('refreshes missing Movie awards and stale comparison contributions without rewriting existing award policy', () => {
    const target = buildVisualTargetMetadata({ title: 'Fixture Film', category: 'movies', itemType: 'individual_movie',
      fullItemDetails: { movieTitle: 'Fixture Film', format: 'DVD', releaseYear: '2000', edition: 'Special Edition', sealed: 'No' } });
    const facts = { title: 'Fixture Film Special Edition DVD 2000', itemDetails: { movieTitle: 'Fixture Film', format: 'DVD', releaseYear: '2000', edition: 'Special Edition', sealed: false } };
    const direct = moviesIndividualVisualScore(facts, target);
    const retained = direct.awards.find(award => award.field === 'format')!;
    expect(retained).toMatchObject({ awardedPoints: 25 });
    const stale = { ...facts, metadataMatchScore: retained.awardedPoints, metadataScoreAwards: [retained],
      metadataFieldComparisons: [transportRow('format'), transportRow('movieTitle')] };
    const before = structuredClone(stale);
    const projected = withMetadataFieldComparisons(target, stale);
    expect(projected.metadataMatchScore).toBe(direct.score);
    expect(projected.metadataScoreAwards).toEqual(expect.arrayContaining(direct.awards));
    expect(projected.metadataScoreAwards.filter(award => award.field === 'format')).toHaveLength(1);
    expect(comparison(projected.metadataFieldComparisons, 'format')).toMatchObject({ candidateValue: 'DVD', status: 'match',
      rankingContribution: { matched: true, awardedPoints: 25 } });
    expect(stale).toEqual(before);
    const again = withMetadataFieldComparisons(target, projected);
    expect(again.metadataScoreAwards).toEqual(projected.metadataScoreAwards);
    expect(again.metadataMatchScore).toBe(projected.metadataMatchScore);
  });

  it('refreshes legacy Video Game Product Form awards and rows using current authoritative scoring', () => {
    const target = buildVisualTargetMetadata({ title: 'The Legend of Zelda NES', category: 'video_games', itemType: 'game',
      fullItemDetails: { gameTitle: 'The Legend of Zelda', platform: 'NES', sealed: 'No', completeInBox: 'Yes' } });
    const candidate = { title: 'The Legend of Zelda NES Complete CIB', metadataMatchScore: 999,
      metadataScoreAwards: [{ field: 'productForm', source: 'title' as const, awardedPoints: 5 }],
      metadataFieldComparisons: [transportRow('productForm')] };
    const before = structuredClone(candidate);
    const direct = videoGameGameVisualScore(candidate, target);
    const projected = withMetadataFieldComparisons(target, candidate);
    expect(projected.metadataMatchScore).toBe(direct.score);
    expect(projected.metadataScoreAwards).toEqual(direct.awards);
    expect(projected.metadataScoreAwards.some(award => award.field === 'productForm')).toBe(false);
    expect(projected.metadataFieldComparisons.some(row => row.fieldKey === 'productForm')).toBe(false);
    expect(comparison(projected.metadataFieldComparisons, 'completeInBox')).toMatchObject({
      targetValue: 'Yes', titleDerivedStatus: 'match', rankingContribution: { matched: true, awardedPoints: 5 },
    });
    expect(candidate).toEqual(before);
  });
});
