import { describe, expect, it } from 'vitest';
import { selectExactPriceChartingCoinGuide } from '../shared/priceChartingCoinGuide';

describe('selectExactPriceChartingCoinGuide', () => {
  it('selects only the exact declared certified grade after harmless formatting normalization', () => {
    expect(selectExactPriceChartingCoinGuide({
      category: 'coins',
      grade: 'MS-65',
      prices: { ungraded: 150, ms64: 900, ms_65: 1_250, ms66: 2_900 },
    })).toEqual({ grade: 'MS65', selectedGrade: 'MS65', matchType: 'exact', value: 1_250 });
  });

  it('rejects numeric-only, mismatched, invalid, and non-coin inputs', () => {
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: '65', prices: { ms65: 1_250 } })).toBeNull();
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: 'MS65', prices: { ms64: 900 } })).toBeNull();
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: 'MS65', prices: { ms65: -1 } })).toBeNull();
    expect(selectExactPriceChartingCoinGuide({ category: 'pokemon', grade: 'MS65', prices: { ms65: 1_250 } })).toBeNull();
  });

  it('selects the ungraded tier only for an explicitly ungraded target', () => {
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: 'ungraded', prices: { ungraded: 51.71, ms66: 599.25 } })).toEqual({
      grade: 'UNGRADED', selectedGrade: 'UNGRADED', matchType: 'exact', value: 51.71,
    });
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: 'MS66', prices: { ungraded: 51.71, ms66: 599.25 } })).toEqual({
      grade: 'MS66', selectedGrade: 'MS66', matchType: 'exact', value: 599.25,
    });
    expect(selectExactPriceChartingCoinGuide({ category: 'coins', grade: 'ungraded', prices: { ms66: 599.25 } })).toBeNull();
  });
});
