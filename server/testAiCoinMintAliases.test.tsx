import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('No live model allowed'); }) }));
import { US_COIN_MINT_REFERENCES, compareCoinMintMarks } from '../shared/testAiCoinMint';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildVisualTargetMetadata, buildDeclaredIdentityReviews, coinsSingleVisualScore,
  buildMetadataFieldComparisons, withMetadataFieldComparisons, coinMintMarkVisualAssessment, coinVisualEvidenceIsExact } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';

const years: Record<string, string> = { philadelphia: '1979', denver: '1950', san_francisco: '1903', west_point: '2000',
  new_orleans: '1903', carson_city: '1878', charlotte: '1850', dahlonega: '1850', manila: '1925' };
function target(mint: string, year: string = '1903', country: string = 'United States') {
  return buildVisualTargetMetadata({ title: `${year} Example Coin`, category: 'coins', itemType: 'single_coin',
    fullItemDetails: { country, year, mintMark: mint } });
}
function project(metadata: string, listing: Record<string, any>) {
  const score = coinsSingleVisualScore(listing, metadata);
  return withMetadataFieldComparisons(metadata, { ...listing, metadataMatchScore: score.score,
    metadataMatchReasons: score.matched, metadataUnknownFields: score.unknown, metadataScoreAwards: score.awards,
    metadataFieldComparisons: buildMetadataFieldComparisons(metadata, listing) });
}

describe('User supplied U.S. letter/full/short mint reference', () => {
  for (const mint of US_COIN_MINT_REFERENCES) {
    const year = years[mint.id];
    it(`${mint.id}: every letter/name pair compares and awards the actual mint witness once`, () => {
      for (const targetValue of [mint.letter, mint.fullName, mint.shortName]) {
        const metadata = target(targetValue, year);
        for (const candidateValue of [mint.letter, mint.fullName, mint.shortName]) {
          const listing = { title: `${year} Example Coin`, itemDetails: { mintMark: candidateValue } };
          expect(findMaterialMetadataConflicts(metadata, listing).filter(field => /mint/i.test(field.field))).toEqual([]);
          expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
          const score = coinsSingleVisualScore(listing, metadata);
          expect(score.awards?.filter(award => award.field === 'mintMark')).toEqual([
            { field: 'mintMark', awardedPoints: 10, source: 'structured', evidence: [{ field: 'mintMark', source: 'structured', value: candidateValue }] },
          ]);
          const rows = project(metadata, listing).metadataFieldComparisons.filter(row => row.fieldKey === 'mintMark');
          expect(rows).toHaveLength(1);
          expect(rows[0]).toMatchObject({ targetValue, candidateValue, status: 'match', rankingContribution: { structured: true, awardedPoints: 10, potentialPoints: 10 } });
        }
      }
    });
    it(`${mint.id}: title letter and title mint name both match a named target and earn 10`, () => {
      const metadata = target(mint.fullName, year);
      for (const title of [`${year}-${mint.letter} Example Coin`, `${year} Example Coin ${mint.fullName}`]) {
        const listing = { title };
        expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
        const projected = project(metadata, listing);
        const rows = projected.metadataFieldComparisons.filter(row => row.fieldKey === 'mintMark');
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ candidateValue: 'Unknown', status: 'match', titleDerivedStatus: 'match',
          rankingContribution: { titleDerived: true, awardedPoints: 10, potentialPoints: 10 } });
        expect(rows[0].titleDerivedValue).not.toBe('Unknown');
      }
    });
  }
  it('renders New Orleans target versus O title with MATCH and the correct scored title column', () => {
    const listing = project(target('New Orleans Mint'), { title: '1903-O Example Coin' });
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
    expect(html).toContain('New Orleans Mint'); expect(html).toContain('O (detected in title)');
    const row = listing.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark');
    expect(row?.rankingContribution).toMatchObject({ awardedPoints: 10, titleDerived: true });
  });
  it('canonicalizes mint aliases into one scored Mint Mark row', () => {
    const metadata = buildVisualTargetMetadata({ title: '1903 Example Coin', category: 'coins', itemType: 'single_coin', fullItemDetails: { country: 'United States', year: '1903', mint: 'New Orleans' } });
    const listing = project(metadata, { title: '1903-O Example Coin', itemDetails: { mint: 'O' } });
    const rows = listing.metadataFieldComparisons.filter(row => /^(?:mint|mintMark)$/.test(row.fieldKey ?? ''));
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ targetValue: 'New Orleans', candidateValue: 'O', status: 'match', rankingContribution: { awardedPoints: 10 } });
  });
});
describe('Mint alias safeguards', () => {
  it.each(['1838', '1861'])('D identifies Dahlonega within historical year %s', year => {
    expect(compareCoinMintMarks('D', 'Dahlonega', { country: 'U.S.', year })).toBe('match');
    expect(compareCoinMintMarks('D', 'Denver', { country: 'United States', year })).toBe('different');
  });
  it.each(['1906', '2026'])('D identifies Denver in year %s', year => {
    expect(compareCoinMintMarks('D', 'Denver', { country: 'United States', year })).toBe('match');
    expect(compareCoinMintMarks('D', 'Dahlonega', { country: 'United States', year })).toBe('different');
  });
  it.each(['', '1880', 'unknown'])('unresolved D versus a named mint earns no points without usable year %s', year => {
    expect(compareCoinMintMarks('D', 'Denver', { country: 'United States', year })).toBe('unknown');
    expect(compareCoinMintMarks('D', 'Dahlonega', { country: 'United States', year })).toBe('unknown');
    expect(compareCoinMintMarks('Denver', 'Dahlonega', { country: 'United States', year })).toBe('different');
  });
  it('does not hard exclude unresolved D/name metadata or award its mint points', () => {
    const metadata = target('Denver Mint', '');
    const listing = { title: 'Example Coin', itemDetails: { mintMark: 'D' } };
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(coinsSingleVisualScore(listing, metadata).awards?.some(award => award.field === 'mintMark')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, listing).find(row => row.fieldKey === 'mintMark')?.status).toBe('unknown');
  });
  it('retains real O/S mismatch even when the title otherwise agrees', () => {
    const metadata = target('New Orleans'); const listing = { title: '1903-S Example Coin', itemDetails: { mint: 'San Francisco' } };
    expect(buildDeclaredIdentityReviews([listing], metadata)).toHaveLength(1);
    expect(coinsSingleVisualScore(listing, metadata).awards?.some(award => award.field === 'mintMark')).toBe(false);
  });
  it('does not infer Philadelphia from an absent or unmarked field', () => {
    for (const missing of ['', 'Unknown', 'none', 'no mint mark']) expect(compareCoinMintMarks('P', missing, { country: 'United States' })).toBe('unknown');
    expect(coinsSingleVisualScore({ title: '1979 Example Coin' }, target('Philadelphia', '1979')).awards?.some(award => award.field === 'mintMark')).toBe(false);
  });
  it('does not apply U.S. letter-to-city equivalence to foreign coins', () => {
    expect(compareCoinMintMarks('D', 'Denver', { country: 'Germany', year: '1950' })).toBe('different');
    expect(buildDeclaredIdentityReviews([{ title: '1903 Example Coin', mintMark: 'O' }], target('New Orleans', '1903', 'Mexico'))).toHaveLength(1);
  });
  it('normalizes an alias-only visual mint observation without weakening actual visible absence', () => {
    const metadata = target('New Orleans Mint');
    expect(coinMintMarkVisualAssessment(metadata, { title: '1903-O Example Coin' }, { mintMarkMatches: true }, [
      { field: 'Mint Mark', targetObservation: 'New Orleans Mint', candidateObservation: 'O', impact: 'hard material identity conflict' },
    ]).state).toBe('match');
    expect(coinMintMarkVisualAssessment(metadata, { title: '1903-O Example Coin' }, { mintMarkMatches: false }).state).toBe('conflict');
    expect(coinMintMarkVisualAssessment(metadata, { title: '1903-O Example Coin' }, { mintMarkMatches: true }, [
      { field: 'Mint Mark', targetObservation: 'No O mint mark, area clearly visible', candidateObservation: 'Visible O mint mark', impact: 'hard material identity conflict' },
    ]).state).toBe('conflict');
  });
});
describe('Mint alias pipeline consistency controls', () => {
  it.each([['P', 'West Point'], ['D', 'Philadelphia'], ['C', 'CC']])('rejects unrelated %s versus %s rather than substring matching', (mark, name) => {
    const metadata = target(name, '1950');
    const listing = { title: '1950 Example Coin', itemDetails: { mintMark: mark } };
    expect(compareCoinMintMarks(mark, name, { country: 'United States', year: '1950' })).toBe('different');
    expect(buildDeclaredIdentityReviews([listing], metadata)).toHaveLength(1);
    expect(coinsSingleVisualScore(listing, metadata).awards?.some(award => award.field === 'mintMark')).toBe(false);
  });
  it.each([
    { title: '1903 Example Coin', itemDetails: { mintMark: 'O', mint: 'S' } },
    { title: '1903-S Example Coin', itemDetails: { mintMark: 'New Orleans Mint' } },
    { title: '1903-O Example Coin', itemDetails: { mintMark: 'San Francisco' } },
    { title: '1903-O Example Coin San Francisco Mint' },
  ])('does not let matching evidence hide a contrary alias or title: %j', listing => {
    const metadata = target('New Orleans');
    expect(buildDeclaredIdentityReviews([listing], metadata)).toHaveLength(1);
    expect(coinsSingleVisualScore(listing, metadata).awards?.some(award => award.field === 'mintMark')).toBe(false);
    expect(buildMetadataFieldComparisons(metadata, listing).find(row => row.fieldKey === 'mintMark')?.status).toBe('different');
  });
  it('uses a meaningful target mint alias when the primary is Unknown', () => {
    const metadata = buildVisualTargetMetadata({ title: '1903 Example Coin', category: 'coins', itemType: 'single_coin',
      fullItemDetails: { country: 'United States', year: '1903', mintMark: 'Unknown', mint: 'New Orleans' } });
    expect(buildDeclaredIdentityReviews([{ title: '1903-O Example Coin' }], metadata)).toEqual([]);
    expect(coinsSingleVisualScore({ title: '1903-O Example Coin' }, metadata).awards?.find(award => award.field === 'mintMark')?.awardedPoints).toBe(10);
  });
  it('deduplicates pre-existing mint and mintMark rows before applying the one recorded award', () => {
    const metadata = target('New Orleans');
    const listing = project(metadata, { title: '1903-O Example Coin' });
    const mintRow = listing.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark')!;
    const refreshed = withMetadataFieldComparisons(metadata, { ...listing, metadataFieldComparisons: [
      { ...mintRow, fieldKey: 'mint', targetValue: 'Unknown', candidateValue: 'Unknown' }, mintRow,
    ] });
    expect(refreshed.metadataFieldComparisons.filter(row => /^(?:mint|mintMark)$/.test(row.fieldKey ?? ''))).toHaveLength(1);
    expect(refreshed.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark')?.rankingContribution?.awardedPoints).toBe(10);
  });
  it('never highlights P as the source witness for a recorded West Point value', () => {
    const metadata = target('West Point', '2000');
    const listing = withMetadataFieldComparisons(metadata, { title: '2000 Example Coin', itemDetails: { mintMark: 'P' }, metadataScoreAwards: [
      { field: 'mintMark', awardedPoints: 10, source: 'structured', evidence: [{ field: 'mintMark', source: 'structured', value: 'West Point' }] },
    ] });
    expect(listing.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark')?.rankingContribution?.structured).toBe(false);
  });
  it.each(['', '1880'])('an unresolved visual D/name pair stays manual, never a false hard exclusion (%s)', year => {
    const result = coinMintMarkVisualAssessment(target('Denver', year), { title: `${year} Example Coin`, mintMark: 'D' }, { mintMarkMatches: true }, [
      { field: 'Mint Mark', targetObservation: 'Denver Mint', candidateObservation: 'D', impact: 'hard material identity conflict' },
    ]);
    expect(result.state).toBe('unresolved');
  });
  it('uses the candidate issue year, not the target year, to disambiguate a candidate D observation', () => {
    expect(coinMintMarkVisualAssessment(target('Dahlonega', '1850'), { title: '1950-D Example Coin' }, { mintMarkMatches: true }, [
      { field: 'mintMark', targetObservation: 'Dahlonega', candidateObservation: 'D', impact: 'hard material identity conflict' },
    ]).state).toBe('conflict');
  });
  it('retains exact visual evidence for a proven alias-only observation', () => {
    const metadata = buildVisualTargetMetadata({ title: '1903 Example Coin', category: 'coins', itemType: 'single_coin',
      fullItemDetails: { country: 'United States', year: '1903', mintMark: 'New Orleans', isGraded: 'no' } });
    expect(coinVisualEvidenceIsExact({ candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Same raw coin.',
      visualEvidence: { identityMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, mintMarkMatches: true, rawOrLooseVisible: true },
      visualDifferences: [{ field: 'Mint Mark', targetObservation: 'New Orleans Mint', candidateObservation: 'O', impact: 'hard material identity conflict' }],
    }, metadata, '1903-O Example Coin')).toBe(true);
  });
  it('selects the actual named mint witness when another D alias lacks a year', () => {
    const metadata = target('Denver', '');
    const listing = project(metadata, { title: 'Example Coin', itemDetails: { mintMark: 'D', mint: 'Denver Mint' } });
    expect(listing.metadataScoreAwards?.find(award => award.field === 'mintMark')?.evidence).toEqual([{ field: 'mint', value: 'Denver Mint', source: 'structured' }]);
    expect(listing.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark')).toMatchObject({ candidateValue: 'Denver Mint', status: 'match', rankingContribution: { structured: true, awardedPoints: 10 } });
  });
  it('displays the scored named title witness instead of an earlier unresolved D', () => {
    const metadata = target('Denver Mint', '');
    const listing = project(metadata, { title: 'Example Coin mint mark D Denver Mint' });
    expect(listing.metadataScoreAwards?.find(award => award.field === 'mintMark')?.evidence).toEqual([{ field: 'mintMark', value: 'Denver Mint', source: 'title' }]);
    expect(listing.metadataFieldComparisons.find(row => row.fieldKey === 'mintMark')).toMatchObject({ titleDerivedValue: 'Denver Mint (detected in title)', status: 'match', titleDerivedStatus: 'match', rankingContribution: { titleDerived: true, awardedPoints: 10 } });
  });
});
