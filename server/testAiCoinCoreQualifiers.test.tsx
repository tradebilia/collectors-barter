import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-qualifier-key', appId: 'offline-qualifiers' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn() }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('DB forbidden'); }, requireDb: () => { throw new Error('DB forbidden'); } }));

import {
  buildDeclaredIdentityReviews,
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  coinsSingleVisualScore,
  withMetadataFieldComparisons,
  type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';

const metadata = (
  title: string,
  details: Record<string, unknown> = {},
  itemType = 'single_coin',
) => buildVisualTargetMetadata({
  title,
  category: 'coins',
  itemType,
  fullItemDetails: { country: 'United States', ...details },
});

const target = (title: string, details: Record<string, unknown> = {}) => metadata(title, details);
const candidate = (title: string, itemDetails?: Record<string, unknown>): VisualSourceCandidate => ({
  title,
  ...(itemDetails ? { itemDetails } : {}),
});

const coreAwards = (listing: VisualSourceCandidate, targetMetadata: string) =>
  coinsSingleVisualScore(listing, targetMetadata).awards.filter(award => award.field === 'coinTitleSeriesType');

const coreRow = (listing: VisualSourceCandidate, targetMetadata: string) =>
  buildMetadataFieldComparisons(targetMetadata, listing).find(row => row.fieldKey === 'coinTitleSeriesType');

const projected = (listing: VisualSourceCandidate, targetMetadata: string) => {
  const score = coinsSingleVisualScore(listing, targetMetadata);
  const scored = {
    ...listing,
    metadataMatchScore: score.score,
    metadataScoreAwards: score.awards,
    metadataMatchReasons: score.matched,
    metadataUnknownFields: score.unknown,
  };
  const direct = buildMetadataFieldComparisons(targetMetadata, scored);
  return { score, direct, listing: withMetadataFieldComparisons(targetMetadata, { ...scored, metadataFieldComparisons: direct }) };
};

const sharedConflicts = (targetMetadata: string, listing: VisualSourceCandidate) =>
  findMaterialMetadataConflicts(targetMetadata, listing);

const declared = (targetMetadata: string, listing: VisualSourceCandidate) =>
  buildDeclaredIdentityReviews([listing], targetMetadata);

beforeEach(() => {
  vi.stubGlobal('fetch', () => { throw new Error('No network'); });
});

describe('Single Coin qualifier boundaries across scorer, builder, projector, shared gate, and declared gate', () => {
  it.each([
    ['Indian Head Cent Copper Nickel versus Bronze',
      target('1864 Indian Head Cent Copper Nickel', { series: 'Indian Head Cent Copper Nickel', denomination: 'Cent' }),
      candidate('1864 Indian Head Cent Bronze', { series: 'Indian Head Cent Bronze', denomination: 'Cent' })],
    ['Morgan Dollar VAM 1A versus VAM 2A',
      target('1886 Morgan Dollar VAM 1A', { series: 'Morgan Dollar VAM 1A', denomination: 'Dollar' }),
      candidate('1886 Morgan Dollar VAM 2A', { series: 'Morgan Dollar VAM 2A', denomination: 'Dollar' })],
  ] as const)('retains explicit %s as a hard identity conflict', (_name, targetMetadata, listing) => {
    const result = projected(listing, targetMetadata);
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(result.score.awards.some(award => award.field === 'coinTitleSeriesType')).toBe(false);
    expect(coreRow(listing, targetMetadata)).toMatchObject({
      status: 'different',
      rankingContribution: { potentialPoints: 0, awardedPoints: 0 },
    });
    for (const rows of [result.direct, result.listing.metadataFieldComparisons]) {
      expect(rows.find(row => row.fieldKey === 'coinTitleSeriesType')?.status).toBe('different');
    }
    expect(sharedConflicts(targetMetadata, listing).some(conflict => /series|coinTitleSeriesType/i.test(conflict.field))).toBe(true);
    expect(declared(targetMetadata, listing)).toHaveLength(1);
  });

  it('does not invent a Morgan 2 Dollar denomination when VAM 2 and Dollar are separately identical', () => {
    const targetMetadata = target('1886 Morgan Dollar VAM 2', { series: 'Morgan Dollar VAM 2', denomination: 'Dollar' });
    const listing = candidate('1886 Morgan Dollar VAM 2', { series: 'Morgan Dollar VAM 2', denomination: 'Dollar' });
    const result = projected(listing, targetMetadata);
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(coreAwards(listing, targetMetadata)[0]).toBeUndefined();
    expect(coreRow(listing, targetMetadata)).toMatchObject({ status: 'match' });
    expect(result.direct.find(row => row.fieldKey === 'coinTitleSeriesType'))
      .toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0 } });
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
    expect(declared(targetMetadata, listing)).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/Morgan 2 dollar/i);
  });

  it('treats an unknown VAM qualifier as neutral, while an explicit VAM difference remains blocking', () => {
    const targetMetadata = target('1886 Morgan Dollar VAM 1', { series: 'Morgan Dollar VAM 1', denomination: 'Dollar' });
    const unknown = candidate('1886 Morgan Dollar VAM', { denomination: 'Dollar' });
    expect(coreAwards(unknown, targetMetadata)).toHaveLength(0);
    expect(coreRow(unknown, targetMetadata)).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false } });
    expect(sharedConflicts(targetMetadata, unknown)).toEqual([]);
    expect(declared(targetMetadata, unknown)).toEqual([]);

    const explicit = candidate('1886 Morgan Dollar VAM 2', { denomination: 'Dollar' });
    expect(coreAwards(explicit, targetMetadata)).toHaveLength(0);
    expect(coreRow(explicit, targetMetadata)?.status).toBe('different');
    expect(sharedConflicts(targetMetadata, explicit).length).toBeGreaterThan(0);
    expect(declared(targetMetadata, explicit)).toHaveLength(1);
  });

  it('keeps an explicit contrary variety as a shared-gate conflict even when the family is recognized', () => {
    const targetMetadata = target('1886 Indian Head Cent', { variety: 'Indian Head', denomination: 'Cent' });
    const listing = candidate('1886 Indian Head Cent', { variety: 'Lincoln', denomination: 'Cent' });
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)?.status).toBe('different');
    expect(sharedConflicts(targetMetadata, listing).some(conflict => /variety/i.test(conflict.field))).toBe(true);
    expect(declared(targetMetadata, listing)).toHaveLength(1);
  });

  it('does not treat negated Type 1 as a contrary subtype, and leaves subtype UNKNOWN', () => {
    const targetMetadata = target('1886 Indian Head Cent Type 2', { denomination: 'Cent' });
    for (const title of ['1886 Indian Head Cent not a Type 1', '1886 Indian Head Cent not Type 1']) {
      const listing = candidate(title);
      const result = projected(listing, targetMetadata);
      expect(result.score.awards.some(award => award.field === 'coinTitleSeriesType')).toBe(false);
      expect(result.direct.find(row => row.fieldKey === 'coinTitleSeriesType')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false } });
      expect(result.direct.find(row => row.fieldKey === 'coinSubtype')).toMatchObject({ status: 'unknown' });
      expect(sharedConflicts(targetMetadata, listing).some(conflict => /subtype/i.test(conflict.field))).toBe(false);
      expect(declared(targetMetadata, listing)).toEqual([]);
    }
  });

  it('does not infer a contrary Lincoln family from an explicitly negated family', () => {
    const targetMetadata = target('1886 Indian Head Cent', { denomination: 'Cent' });
    const listing = candidate('1886 Indian Head Cent not Lincoln');
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(coreRow(listing, targetMetadata)?.status).toBe('match');
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
    expect(declared(targetMetadata, listing)).toEqual([]);
  });

  it('requires the target Indian Head variety to match and never treats a contrary Lincoln alias as harmless', () => {
    const targetMetadata = target('1886 Indian Head Cent', { denomination: 'Cent', variety: 'Indian Head' });
    const listing = candidate('1886 Indian Head Cent', { denomination: 'Cent', variety: 'Lincoln' });
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(sharedConflicts(targetMetadata, listing).some(conflict => conflict.field === 'variety')).toBe(true);
    expect(declared(targetMetadata, listing)).toHaveLength(1);
  });

  it('blocks multiple contradictory series aliases instead of allowing one preferred alias to win', () => {
    const targetMetadata = target('1886 Indian Head Cent', { denomination: 'Cent', series: 'Indian Head' });
    const listing = { title: '1886 Indian Head Cent', itemDetails: { series: 'Indian Head', coinSeries: 'Lincoln', denomination: 'Cent' } };
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)?.status).toBe('different');
    expect(sharedConflicts(targetMetadata, listing).length).toBeGreaterThan(0);
    expect(declared(targetMetadata, listing)).toHaveLength(1);
  });

  it.each([
    '1886 Indian Head Cent 0.5 dollar',
    '1886 Indian Head Cent 1.5 dollars',
    '1886 Indian Head Cent 2.5 cents',
    '1886 Indian Head Cent 99.99 pesos',
    '1886 Indian Head Cent 1..5 dollars',
  ])('does not fuzzy-match malformed or fractional coin amounts: %s', title => {
    const targetMetadata = target('1886 Indian Head Cent', { denomination: 'Cent' });
    const listing = candidate(title);
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)?.status).not.toBe('match');
  });

  it.each(['1886 Morgan coin asking $1', '1886 Morgan coin asking $1.50 USD', '1886 Morgan coin asking $1.99'])('does not use asking-price amounts as a coin denomination: %s', title => {
    const targetMetadata = target('1886 Morgan Dollar', { denomination: 'Dollar' });
    const listing = candidate(title);
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)?.status).not.toBe('match');
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
  });

  it('accepts a genuine Morgan Dollar title with an asking price that is not its denomination', () => {
    const targetMetadata = target('1886 Morgan Dollar', { denomination: 'Dollar' });
    const listing = candidate('1886 Morgan Dollar asking $50');
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(coreAwards(listing, targetMetadata)[0]).toBeUndefined();
    expect(coreRow(listing, targetMetadata)?.status).toBe('match');
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
    expect(declared(targetMetadata, listing)).toEqual([]);
  });

  it('does not infer subtype from date, Variety N, or VAM text', () => {
    const targetMetadata = target('1886 Type 2 Indian Head Cent', { denomination: 'Cent' });
    const listing = candidate('1886 Indian Head Cent Variety 3 VAM 1', { denomination: 'Cent' });
    const rows = projected(listing, targetMetadata).direct;
    expect(rows.find(row => row.fieldKey === 'coinSubtype')).toMatchObject({ status: 'unknown' });
    expect(sharedConflicts(targetMetadata, listing).some(conflict => /subtype/i.test(conflict.field))).toBe(false);
  });
});

describe('qualifier positive and scope boundaries', () => {
  it('preserves the approved screenshot positive with structured core evidence and UNKNOWN Type 2', () => {
    const targetMetadata = target('Antique 1886 Type 2 Indian Head Cent', {
      denomination: '1c', composition: 'Bronze', year: '1886', variety: 'Indian Head', mintMark: 'Philadelphia',
    });
    const listing = candidate('1886 Indian Head Small Cent 1C BN Bronze Business Strike Philadelphia', {
      series: 'Indian Head', denomination: 'Small Cent',
    });
    const result = projected(listing, targetMetadata);
    expect(result.score.awards.filter(award => award.field === 'coinTitleSeriesType')).toHaveLength(0);
    expect(result.score.awards.find(award => award.field === 'coinTitleSeriesType')).toBeUndefined();
    for (const rows of [result.direct, result.listing.metadataFieldComparisons]) expect(rows.find(row => row.fieldKey === 'coinTitleSeriesType')).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(result.direct.find(row => row.fieldKey === 'coinSubtype')?.status).toBe('unknown');
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
    expect(declared(targetMetadata, listing)).toEqual([]);
  });

  it.each(['coin_set', 'paper_money', 'collection_lot'])('does not apply Single Coin qualifier scoring to %s', itemType => {
    const targetMetadata = metadata('1886 Type 2 Indian Head Cent', { denomination: 'Cent' }, itemType);
    const listing = candidate('1886 Indian Head Cent Type 1', { denomination: 'Cent' });
    expect(buildMetadataFieldComparisons(targetMetadata, listing).some(row => row.fieldKey === 'coinSubtype')).toBe(false);
    expect(sharedConflicts(targetMetadata, listing).some(conflict => conflict.field === 'coinSubtype')).toBe(false);
  });
});

describe('unsupported structured names retain conservative authority', () => {
  it.each(['', ' Type 2'])('does not let matching title hide a different unsupported structured series%s', suffix => {
    const targetMetadata = target(`Festival Dragon${suffix}`, { series: `Festival Dragon${suffix}`, denomination: 'Dollar' });
    const listing = candidate(`Festival Dragon${suffix}`, { series: `Festival Phoenix${suffix}`, denomination: 'Dollar' });
    expect(sharedConflicts(targetMetadata, listing).some(conflict => conflict.field === 'series')).toBe(true);
    expect(declared(targetMetadata, listing)).toHaveLength(1);
    const result = projected(listing, targetMetadata);
    expect(result.score.awards.some(award => award.field === 'coinTitleSeriesType')).toBe(false);
    expect(result.direct.find(row => row.fieldKey === 'coinTitleSeriesType')?.status).toBe('different');
  });

  it('retains the conservative exact unsupported-name positive with an explicit matching Type', () => {
    const targetMetadata = target('Festival Dragon Type 2', { series: 'Festival Dragon Type 2', denomination: 'Dollar' });
    const listing = candidate('Festival Dragon Type II', { series: 'Festival Dragon Type 2', denomination: 'Dollar' });
    expect(coreAwards(listing, targetMetadata)).toHaveLength(0);
    expect(coreRow(listing, targetMetadata)).toMatchObject({ status: 'match', rankingContribution: { potentialPoints: 0, awardedPoints: 0, matched: false, structured: false, titleDerived: false, awards: [], sources: [], scoringEvidence: [] } });
    expect(sharedConflicts(targetMetadata, listing)).toEqual([]);
    expect(declared(targetMetadata, listing)).toEqual([]);
  });
});
