import { describe, expect, it } from 'vitest';
import { assessComparableCategoryIdentity, buildMarketProfile, deduplicateMarketSales, deterministicTradeComparison, getCategoryEvidenceThresholds, hasDefensibleCurrentSaleValue, normalizeCanonicalSaleUrl, scoreComparable, selectBalancedComparableSales, type MarketProfile, type MarketSale } from './testAiComparableEngine';
import { TEST_AI_VALUE_UNAVAILABLE_MESSAGE } from '../shared/testAiEvidenceNormalization';
import { retainServerNormalizationReport } from '../shared/testAiValuationUse';

const target = {
  title: '1996 Topps Kobe Bryant #138 PSA 10',
  category: 'sports_cards',
  grade: '10',
  certificationCompany: 'PSA',
  itemDetails: JSON.stringify({ year: '1996', manufacturer: 'Topps', player: 'Kobe Bryant', cardNumber: '138' }),
};

const sale = (title: string, price: number, date: string) => ({ title, price, currency: 'USD', date, saleStatus: 'completed' as const, priceBasis: 'sold' as const });
const originalArtTarget = {
  title: 'Spawn #300 Original Art by Todd McFarlane', category: 'comics', itemType: 'original_art',
  itemDetails: JSON.stringify({ artistName: 'Todd McFarlane', comicSeries: 'Spawn', series: 'Spawn', issueNumber: '300', publisher: 'Image' }),
};
function verifiedOriginalArtSale(title: string, price = 250, artistName = 'Todd McFarlane') {
  const candidate = {
    ...sale(title, price, '2026-09-01'), sourceId: 'sold_comps', sourceLabel: 'Sold-Comps',
    saleId: `oa-${price}`, observationId: `oa-observation-${price}`, canonicalTransactionId: `oa-transaction-${price}`,
    completedStatusBasis: 'provider_completed', evidenceDisposition: 'valuation_eligible',
    visualRequirement: 'not_required_original_art', visualReviewStatus: 'not_reviewed', metadataMatchScore: 90,
    normalizedStructuredMetadata: { artistName, comicSeries: 'Spawn', issueNumber: '300' },
  };
  retainServerNormalizationReport(candidate, {
    version: 'stage5-final-use-v1',
    auditRef: { side: null, analysisRunId: 'original-art-test', intakeOrdinal: 0, intakeRef: 'original-art-test', sourceCorrelation: { metadataRanking: null, metadataOriginOccurrenceKey: null }, displayCorrelation: null, verifiedObservationId: candidate.observationId, verifiedCanonicalTransactionId: candidate.canonicalTransactionId },
    sourceAdmission: { reportedDisposition: 'valuation_eligible', reportedVisualReviewStatus: 'not_reviewed', verifiedSourceId: 'sold_comps', verifiedSourceDisposition: 'valuation_eligible', verification: 'verified', normalizationEligible: true, blockerCodes: [], warningCodes: [] },
  });
  return candidate;
}

describe('Trade Analyzer 2.0 comparable engine', () => {
  it('admits verified Original Art Sold-Comps as a direct no-visual comparable', () => {
    const comparable = scoreComparable(originalArtTarget, verifiedOriginalArtSale('Todd McFarlane Spawn #300 Original Art Cover Image'));
    expect(comparable.accepted).toBe(true);
    expect(['near', 'exact']).toContain(comparable.classification);
    expect(comparable.valuationRelationship).toBe('direct_comparable');
    expect(comparable.identityAdmissionBasis).toBe('server_original_art_market_relevance');
  });

  it('keeps a material Original Art artist conflict rejected', () => {
    const comparable = scoreComparable(originalArtTarget, verifiedOriginalArtSale('Jim Lee Spawn #300 Original Art Cover Image', 300, 'Jim Lee'));
    expect(comparable.accepted).toBe(false);
    expect(comparable.identityAdmission?.blockerCodes.length).toBeGreaterThan(0);
  });

  it('uses the validated title-derived Disney Pin Name witness in final category admission', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'Disney Cinderella & Gus Glitter Portrait Pin',
        category: 'disney_pins',
        itemType: 'individual_pin',
        itemDetails: JSON.stringify({ pinName: 'Disney Cinderella & Gus Glitter Portrait Pin', character: 'Cinderella & Gus', year: '2025' }),
      },
      { pinName: 'Disney Cinderella & Gus Glitter Portrait Pin', character: 'Cinderella & Gus', year: '2025' },
      '2025 Open Edition Disney Princess Glitter Portraits Pin - Cinderella with Gus',
      null,
    );

    expect(identity.status).toBe('direct_confirmed');
    expect(identity.confirmedFields).toContain('Pin name');
    expect(identity.unconfirmedFields).not.toContain('Pin name');
  });

  it('does not use title-derived Pin Name evidence for an explicit conflicting title', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'Disney Cinderella & Gus Glitter Portrait Pin',
        category: 'disney_pins',
        itemType: 'individual_pin',
        itemDetails: JSON.stringify({ pinName: 'Disney Cinderella & Gus Glitter Portrait Pin', character: 'Cinderella & Gus' }),
      },
      { pinName: 'Disney Cinderella & Gus Glitter Portrait Pin', character: 'Cinderella & Gus' },
      '2025 Disney Princess Glitter Portraits Pin - Snow White',
      null,
    );

    expect(identity.confirmedFields).not.toContain('Pin name');
    expect(identity.unconfirmedFields).toContain('Pin name');
  });

  it('does not treat a Disney Pins series name containing Collection as a lot', () => {
    const princessTarget = {
      title: 'Disney Designer Ultimate Princess Collection',
      category: 'disney_pins',
      itemType: 'single_pin',
      itemDetails: JSON.stringify({
        pinName: 'Disney Designer Ultimate Princess Collection Aurora',
        character: 'Aurora',
        series: 'Disney Designer Ultimate Princess Collection',
      }),
    };
    const identity = assessComparableCategoryIdentity(
      princessTarget,
      { pinName: 'Disney Designer Ultimate Princess Collection Aurora', character: 'Aurora', series: 'Disney Designer Ultimate Princess Collection' },
      'Disney Designer Ultimate Princess Collection Aurora Hinged Pin Limited Edition',
      null,
    );

    expect(identity.conflicts).not.toContain('Pin form differs (lot)');
  });

  it.each([
    'Disney Designer Ultimate Princess Collection Aurora Collection Lot of 3',
    'Disney Designer Ultimate Princess Collection Aurora Lot of 5',
    'Disney Designer Ultimate Princess Collection Aurora 3 Pins',
  ])('still rejects an explicit Disney Pins multi-item title: %s', (title) => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'Disney Designer Ultimate Princess Collection',
        category: 'disney_pins',
        itemType: 'single_pin',
        itemDetails: JSON.stringify({ pinName: 'Disney Designer Ultimate Princess Collection Aurora', character: 'Aurora', series: 'Disney Designer Ultimate Princess Collection' }),
      },
      { pinName: 'Disney Designer Ultimate Princess Collection Aurora', character: 'Aurora', series: 'Disney Designer Ultimate Princess Collection' },
      title,
      null,
    );

    expect(identity.conflicts).toContain('Pin form differs (lot)');
  });

  it('does not hard-hold a Music match when the candidate title omits Country', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'Guns N Roses Lies',
        category: 'music',
        itemDetails: JSON.stringify({ artist: 'Guns N Roses', releaseTitle: 'Lies', country: 'United States' }),
      },
      { artist: 'Guns N Roses', releaseTitle: 'Lies', country: 'United States' },
      'Guns N Roses G N R Lies First Press Graded AMG 5 Unsold Cover',
      null,
    );

    expect(identity.status).toBe('direct_confirmed');
    expect(identity.confirmedFields).toContain('Artist');
    expect(identity.confirmedFields).toContain('Release title');
    expect(identity.unconfirmedFields).not.toContain('Country');
    expect(identity.conflicts).toHaveLength(0);
  });

  it('still rejects an explicitly different Music Country', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'Guns N Roses Lies',
        category: 'music',
        itemDetails: JSON.stringify({ artist: 'Guns N Roses', releaseTitle: 'Lies', country: 'United States' }),
      },
      { artist: 'Guns N Roses', releaseTitle: 'Lies', country: 'United States' },
      'Guns N Roses Lies UK Pressing',
      null,
    );

    expect(identity.status).toBe('objective_conflict');
    expect(identity.conflicts).toContain('Country differs (uk)');
  });

  it('uses the Music artist comparator at the final gate for region-qualified artist names', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'U2 Rattle And Hum',
        category: 'music',
        itemDetails: JSON.stringify({ artist: 'U2 (UK)', releaseTitle: 'Rattle And Hum', format: 'Vinyl Record' }),
      },
      { artist: 'U2 (UK)', releaseTitle: 'Rattle And Hum', format: 'Vinyl Record' },
      'U2 - Rattle And Hum 2xLP Vinyl 1988',
      null,
    );

    expect(identity.status).toBe('direct_confirmed');
    expect(identity.confirmedFields).toContain('Artist');
    expect(identity.conflicts).toHaveLength(0);
  });

  it('keeps a genuinely different Music artist as a final-gate conflict', () => {
    const identity = assessComparableCategoryIdentity(
      {
        title: 'U2 Rattle And Hum',
        category: 'music',
        itemDetails: JSON.stringify({ artist: 'U2', releaseTitle: 'Rattle And Hum', format: 'Vinyl Record' }),
      },
      { artist: 'U2', releaseTitle: 'Rattle And Hum', format: 'Vinyl Record' },
      'The Cure - Rattle And Hum 2xLP Vinyl 1988',
      null,
    );

    expect(identity.status).toBe('objective_conflict');
    expect(identity.conflicts).toContain('Artist differs (The Cure)');
  });

  it('scores exact identity and grade matches above weaker comparables', () => {
    const exact = scoreComparable(target, sale('1996 Topps Kobe Bryant #138 PSA 10', 1200, '2026-09-01'));
    const wrongGrade = scoreComparable(target, sale('1996 Topps Kobe Bryant #138 PSA 9', 450, '2026-09-01'));
    const parallel = scoreComparable(target, sale('1996 Topps Kobe Bryant Refractor #138 PSA 10', 3200, '2026-09-01'));
    expect(exact.score).toBeGreaterThan(wrongGrade.score);
    expect(exact.score).toBeGreaterThan(parallel.score);
    expect(exact.accepted).toBe(true);
    expect(wrongGrade.accepted).toBe(false);
    expect(wrongGrade.classification).toBe('contextual');
    expect(wrongGrade.identityRelationship).toBe('same_object_different_state');
    expect(wrongGrade.valuationRelationship).toBe('grade_adjacent_comparable');
    expect(wrongGrade.exclusionReason).toContain('secondary evidence');
    expect(wrongGrade.reasons).toContain('grade differs');
  });

  it.each([undefined, null, '', ' \t ', NaN, Infinity, -Infinity, 'not a price', 'Infinity'])
  ('retains an unavailable raw comparable amount as null (%s), never a zero value', (price) => {
    const match = scoreComparable(target, { ...sale(target.title, 1200, '2026-09-01'), price });
    expect(match.price).toBeNull();
    expect(match.accepted).toBe(false);
    expect(match.identityAdmission?.blockerCodes).toContain('INVALID_PRICE');
  });

  it('preserves observed zero and negative prices but never admits them to the selected financial population', () => {
    const now = new Date('2026-09-22T00:00:00Z');
    const observations: MarketSale[] = [0, -10, null, '', '  '].map((price, index) => ({
      ...sale(target.title, 1200, '2026-09-01'), price, saleId: `invalid-price-${index}`, sourceId: 'sold_comps',
    }));
    const profile = buildMarketProfile(target, observations, null, now);
    expect(profile.comparables.map((match) => match.price)).toEqual([0, -10, null, null, null]);
    expect(profile.comparables.every((match) => !match.accepted)).toBe(true);
    expect(profile.selectionDiagnostics.selectedForValuation).toBe(0);
    expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.weightedValue).toBeNull();
    expect(profile.saleMedianValue).toBeNull();
    expect(profile.primaryValue).toBeNull();
  });

  it('keeps historical-prompt reported-price groups nullable without losing a real observed zero', () => {
    const now = new Date('2026-09-22T00:00:00Z');
    const observations: MarketSale[] = [null, undefined, '', ' \t ', NaN, Infinity, 0, '1200'].map((price, index) => ({
      ...sale(target.title, 1200, '2026-09-01'), price, saleId: `reported-price-${index}`, sourceId: 'sold_comps',
    }));
    const profile = buildMarketProfile(target, observations, null, now, null, null, { historicalPromptSales: observations });
    const groups = profile.finalUseReport!.priceGroups.filter((group) => group.population === 'historical_prompt');
    expect(groups).toHaveLength(1);
    expect(groups[0].prices).toEqual([null, null, null, null, null, null, 0, 1200]);
    expect(groups[0].count).toBe(8);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.primaryValue).toBe(1200);
  });

  it('rejects a known sale from a different grading company even when title identity is strong', () => {
    const saleFromDifferentCompany = scoreComparable(target, sale('1996 Topps Kobe Bryant #138 BGS 10', 1500, '2026-09-01'));
    expect(saleFromDifferentCompany.accepted).toBe(false);
    expect(saleFromDifferentCompany.classification).toBe('contextual');
    expect(saleFromDifferentCompany.identityRelationship).toBe('same_object_different_state');
    expect(saleFromDifferentCompany.valuationRelationship).toBe('grade_adjacent_comparable');
    expect(saleFromDifferentCompany.exclusionReason).toContain('certification-adjacent');
    expect(saleFromDifferentCompany.admissionCode).toBe('SECONDARY_EVIDENCE');
  });

  it('labels comparable admission decisions with stable reason codes', () => {
    const exact = scoreComparable(target, sale(target.title, 1200, '2026-09-01'));
    const wrongNumber = scoreComparable(target, sale('1996 Topps Kobe Bryant #99 PSA 10', 1200, '2026-09-01'));
    const missingIdentity = scoreComparable({ ...target, itemDetails: JSON.stringify({}) }, sale(target.title, 1200, '2026-09-01'));
    expect(exact.admissionCode).toBe('USED_DIRECT');
    expect(wrongNumber.admissionCode).toBe('REJECTED_IDENTITY');
    expect(missingIdentity.admissionCode).toBe('CONTEXT_ONLY');
  });

  it('matches PCGS coin prefixes as part of the grade identity', () => {
    const coinTarget = {
      title: '1921 Peace Dollar PCGS MS65',
      category: 'coins',
      grade: 'MS65',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ year: '1921', denomination: '$1', mint: 'Philadelphia' }),
    };
    const exact = scoreComparable(coinTarget, sale('1921 Peace Dollar PCGS MS65 CAC', 1500, '2026-09-01'));
    const literalDollar = scoreComparable({
      ...coinTarget,
      title: '2025 $1 Silver Eagle First Strike PCGS MS70',
      grade: 'MS70',
      itemDetails: JSON.stringify({ year: '2025', denomination: '$1' }),
    }, sale('2025 $1 Silver Eagle First Strike PCGS MS70', 67, '2026-09-01'));
    const wrongClass = scoreComparable(coinTarget, sale('1921 Peace Dollar PCGS PR65', 2200, '2026-09-01'));
    const wrongNumber = scoreComparable(coinTarget, sale('1921 Peace Dollar PCGS MS64', 600, '2026-09-01'));

    expect(exact.accepted).toBe(true);
    expect(literalDollar.accepted).toBe(true);
    expect(literalDollar.categoryIdentity.confirmedFields).toContain('Denomination');
    expect(exact.reasons).toContain('PCGS coin grade matches');
    expect(wrongClass.accepted).toBe(false);
    expect(wrongClass.valuationRelationship).toBe('grade_adjacent_comparable');
    expect(wrongNumber.accepted).toBe(false);
  });

  it('weights recent exact sales more heavily than older accepted sales', () => {
    const profile = buildMarketProfile(target, [
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1000, '2026-09-15'),
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1100, '2026-08-20'),
      sale('1996 Topps Kobe Bryant #138 PSA 10', 2000, '2025-01-01'),
    ], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.weightedValue).not.toBeNull();
    expect(profile.weightedValue!).toBeLessThan(1400);
    expect(profile.recentSaleCount).toBe(2);
    expect(profile.salesVelocity.thirtyDay).toBe(1);
  });

  it('does not admit an unverified guide or blend it into limited sale evidence', () => {
    const profile = buildMarketProfile(target, [
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1000, '2026-09-15'),
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1100, '2026-08-20'),
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1200, '2026-08-01'),
    ], null, new Date('2026-09-22T00:00:00Z'), null, {
      sourceId: 'invented-guide', sourceLabel: 'Unverified guide', value: 2000, grade: '10', recordedSales: 140, lastSaleDate: null, totalRecordedSales: 140,
    });
    expect(profile.guideAnchorValue).toBeNull();
    expect(profile.guideAnchorWeightPct).toBe(0);
    expect(profile.guideAdjustedValue).toBe(1100);
    expect(profile.primaryValue).toBe(1100);
    expect(profile.guideProvisional).toBe(false);
    expect(profile.authoritativeSaleCount).toBe(3);
    expect(profile.saleMedianValue).toBe(1100);
    expect(profile.valuationWarnings.join(' ')).toContain('no valid target-bound server verification');
  });

  it('does not promote a browser-carried Numista coin label for a sports-card target', () => {
    const profile = buildMarketProfile(target, [
      sale('1996 Topps Kobe Bryant #138 PSA 10', 1000, '2026-09-15'),
    ], null, new Date('2026-09-22T00:00:00Z'), null, {
      sourceId: 'numista', sourceLabel: 'Numista Coin Catalog', value: 2000, grade: 'UNC', matchType: 'mapped', recordedSales: 0, lastSaleDate: null, totalRecordedSales: 0,
    });
    expect(profile.guideAnchorValue).toBeNull();
    expect(profile.guideAnchorWeightPct).toBe(0);
    expect(profile.guideAdjustedValue).toBeNull();
    expect(profile.primaryValue).toBeNull();
    expect(profile.guideProvisional).toBe(false);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.saleMedianValue).toBe(1000);
  });

  it('does not invent a guide-only value without trusted applicable guide evidence', () => {
    const profile = buildMarketProfile(target, [], null, new Date('2026-09-22'), null, {
      sourceId: 'numista', sourceLabel: 'Numista Coin Catalog', value: 2000, grade: 'UNC', matchType: 'mapped', recordedSales: 0, lastSaleDate: null, totalRecordedSales: 0,
    });
    expect(profile.guideAdjustedValue).toBeNull();
    expect(profile.guideAnchorWeightPct).toBe(0);
    expect(profile.guideProvisional).toBe(false);
    expect(profile.marketRange.supported).toBe(false);
    expect(profile.valuationBasis).toBe('insufficient_evidence');
  });

  it('does not manufacture a verified value from active-only aggregate context', () => {
    const profile = buildMarketProfile(target, [], { median: 800, count: 12, confidence: 'high' });
    expect(profile.marketRange.supported).toBe(false);
    expect(profile.weightedValue).toBeNull();
    expect(profile.evidenceState).toBe('no_market_evidence');
    expect(profile.valuationMethod).toContain('no verified valuation');
  });

  it('does not allow incomplete target identity to become a valuation comparable', () => {
    const incompleteTarget = {
      title: 'Charizard', category: 'pokemon', itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set' }),
    };
    const match = scoreComparable(incompleteTarget, sale('Pokemon Base Set Charizard #4 PSA 9', 2500, '2026-09-15'));
    expect(match.accepted).toBe(false);
    expect(match.classification).toBe('contextual');
    expect(match.exclusionReason).toContain('Card #');
  });

  it('keeps historical or non-completed records as context and suppresses duplicate sales', () => {
    const recent = { ...sale('1996 Topps Kobe Bryant #138 PSA 10', 1200, '2026-09-15'), sourceId: '130point', marketplace: 'eBay', originMarketplace: 'ebay', saleStatus: 'completed' as const, saleId: 'abc' };
    // The mirror label is display attribution, not a different sale origin.
    const duplicate = { ...recent, marketplace: 'duplicate mirror', originMarketplace: recent.originMarketplace };
    const historical = { ...sale('1996 Topps Kobe Bryant #138 PSA 10', 900, '2024-09-15'), sourceId: '130point', saleStatus: 'completed' as const, recency: 'historical' as const };
    const active = { ...sale('1996 Topps Kobe Bryant #138 PSA 10', 4000, '2026-09-15'), sourceId: 'active feed', saleStatus: 'active' as const };
    const profile = buildMarketProfile(target, [recent, duplicate, historical, active], null, new Date('2026-09-22T00:00:00Z'));

    expect(deduplicateMarketSales([recent, duplicate]).duplicates).toHaveLength(1);
    expect(profile.exactMatchCount).toBe(1);
    expect(profile.contextualComparableCount).toBe(2);
    expect(profile.duplicateSaleCount).toBe(1);
    expect(profile.weightedValue).toBe(1200);
  });

  it('does not prove cross-adapter transactions identical from matching adapter-local IDs alone', () => {
    const ebay = { ...sale(target.title, 1200, '2026-09-15'), sourceId: 'sold_comps', sourceLabel: 'eBay Sold-Comps', saleId: 'ebay-123' };
    const mirror = { ...sale(target.title, 1200, '2026-09-15'), sourceId: 'one_thirty_point', sourceLabel: '130point', saleId: 'ebay-123' };
    const result = deduplicateMarketSales([ebay, mirror]);
    expect(result.unique).toHaveLength(2);
    expect(result.duplicates).toHaveLength(0);
  });

  it('deduplicates equivalent marketplace URLs after removing tracking parameters', () => {
    // Both providers report the same retail origin and sale day; URL similarity
    // alone must not collapse reusable listing references across dates/origins.
    const first = { ...sale(target.title, 1200, '2026-09-15'), sourceId: 'sold_comps', originMarketplace: 'ebay', url: 'https://www.ebay.com/itm/123456789?utm_source=search&mkcid=1' };
    const mirror = { ...sale(target.title, 1200, '2026-09-15'), sourceId: '130point', originMarketplace: 'ebay', url: 'https://ebay.com/itm/123456789?mkcid=9&utm_campaign=mirror' };
    const result = deduplicateMarketSales([first, mirror]);
    expect(normalizeCanonicalSaleUrl(first.url)).toBe('ebay.com/itm/123456789');
    expect(result.unique).toHaveLength(1);
    expect(result.duplicates).toHaveLength(1);
    const reverse = deduplicateMarketSales([mirror, first]);
    expect(reverse.unique).toHaveLength(1);
    expect(reverse.duplicates).toHaveLength(1);
    for (const ambiguous of [{ ...mirror, date: '2026-09-16' }, { ...mirror, date: undefined },
      { ...mirror, originMarketplace: 'goldin' }]) {
      const retained = deduplicateMarketSales([first, ambiguous]);
      expect(retained.unique).toHaveLength(2);
      expect(retained.duplicates).toHaveLength(0);
    }
  });

  it('retains possible duplicates for review while suppressing only exact or probable transactions', () => {
    const first = { ...sale(target.title, 1200, '2026-09-15'), sourceId: 'sold_comps', originMarketplace: 'ebay', saleId: 'ebay-one' };
    const possible = { ...sale(target.title, 1250, '2026-09-15'), sourceId: 'mirror_feed', originMarketplace: 'ebay', saleId: 'mirror-two' };
    const result = deduplicateMarketSales([first, possible]);
    expect(result.unique).toHaveLength(2);
    expect(result.duplicates).toHaveLength(0);
    expect(result.possibleDuplicates).toHaveLength(2);
    expect(result.unique[0]?.duplicateStatus).toBe('possible_duplicate');
    expect(result.unique[1]?.duplicateStatus).toBe('possible_duplicate');
  });

  it('keeps bounded comparable selection invariant when only sale prices change', () => {
    const base = [
      { ...sale(target.title, 100, '2026-09-15'), sourceId: 'adapter_a', originMarketplace: 'ebay', saleId: 'a' },
      { ...sale(target.title, 200, '2026-09-15'), sourceId: 'adapter_b', originMarketplace: 'goldin', saleId: 'b' },
      { ...sale(target.title, 300, '2026-09-15'), sourceId: 'adapter_c', originMarketplace: 'heritage', saleId: 'c' },
    ];
    const original = selectBalancedComparableSales(target, base, new Date('2026-09-22T00:00:00Z'), 2);
    const repriced = selectBalancedComparableSales(target, base.map((record, index) => ({ ...record, price: [9999, 1, 500][index] })), new Date('2026-09-22T00:00:00Z'), 2);
    expect(original.selected.map(({ sale }) => sale.saleId)).toEqual(repriced.selected.map(({ sale }) => sale.saleId));
  });

  it('does not allow an undated sale record to enter the deterministic value', () => {
    const profile = buildMarketProfile(target, [{
      title: target.title, price: 1200, currency: 'USD', recency: 'undated', sourceId: '130point', saleStatus: 'completed',
    }], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.weightedValue).toBeNull();
    expect(profile.contextualComparableCount).toBe(1);
  });

  it('does not allow an explicitly unknown price basis to enter the deterministic value', () => {
    const profile = buildMarketProfile(target, [{
      ...sale(target.title, 1200, '2026-09-15'), sourceId: 'ambiguous-provider', saleStatus: 'completed', priceBasis: 'unknown' as const,
    }], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.weightedValue).toBeNull();
    expect(profile.contextualComparableCount).toBe(1);
  });

  it('does not allow records with omitted completion status or price basis to enter deterministic value', () => {
    const profile = buildMarketProfile(target, [
      { ...sale(target.title, 1200, '2026-09-15'), sourceId: 'missing-status', saleStatus: undefined, priceBasis: undefined },
      { ...sale(target.title, 1300, '2026-09-14'), sourceId: 'missing-basis', priceBasis: undefined },
    ], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.weightedValue).toBeNull();
    expect(profile.contextualComparableCount).toBe(2);
  });

  it('does not apply IQR exclusion to fewer than five selected completed sales', () => {
    const profile = buildMarketProfile(target, [1000, 1050, 5000].map((price, index) => ({
      ...sale(target.title, price, `2026-09-${String(10 + index).padStart(2, '0')}`),
      saleId: `small-sample-${index}`,
      sourceId: `fixture-${index}`,
      saleStatus: 'completed' as const,
      priceBasis: 'sold' as const,
    })), null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.outlierPolicy).toBe('not_applied_insufficient_sample');
    expect(profile.outlierExcludedCount).toBe(0);
    expect(profile.authoritativeSaleCount).toBe(3);
    expect(profile.valuationWarnings.join(' ')).toContain('fewer than five selected completed sales');
  });

  it('exposes sparse, volatile, and low-liquidity evidence instead of hiding it', () => {
    const profile = buildMarketProfile(target, [
      sale('1996 Topps Kobe Bryant #138 PSA 10', 100, '2026-09-20'),
      sale('1996 Topps Kobe Bryant #138 PSA 10', 3000, '2026-09-18'),
    ], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.marketStability).toBe('low');
    expect(profile.liquidity).toBe('low');
    expect(profile.evidenceState).toBe('sparse_market_evidence');
    expect(profile.marketRange.supported).toBe(true);
    // Unknown marketplace attribution remains a separate support check.
    expect(profile.primaryValue).toBeNull();
  });

  it('allows one valid sold comparable through the temporary sandbox valuation floor', () => {
    const profile = buildMarketProfile(target, [
      { ...sale(target.title, 1200, '2026-09-20'), sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleId: 'one-sale-floor' },
    ], null, new Date('2026-09-22T00:00:00Z'));

    expect(profile.categoryEvidenceThresholds.minimumSelectedSales).toBe(1);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.valuationBasis).toBe('market_sales');
    expect(profile.primaryValue).toBe(1200);
    expect(profile.marketRange.supported).toBe(true);
    expect(profile.evidenceState).toBe('sparse_market_evidence');
    expect(profile.valuationWarnings.join(' ')).toContain('IQR outlier filtering was not applied');
  });
  it.each(['comics', 'sports_cards', 'pokemon', 'coins', 'stamps', 'video_games', 'movies', 'music', 'vintage_toys', 'disney_pins', 'autographs'])
  ('does not veto otherwise valid %s sales because their price spread is 248 percent', category => {
    const support = {
      marketRange: { low: 300, mid: 2100, high: 4351, supported: true },
      categoryEvidenceThresholds: getCategoryEvidenceThresholds(category),
      currentWindowSaleCount: 2, currentWindowIndependentMarketplaceCount: 1,
      valuationEligibleSaleCount: 2, valuationEligibleIndependentMarketplaceCount: 1,
      evidenceQuality: 'low' as const, spreadPct: 248,
    };
    expect(hasDefensibleCurrentSaleValue(support)).toBe(true);
    expect(hasDefensibleCurrentSaleValue({ ...support, valuationEligibleSaleCount: 0, currentWindowSaleCount: 0 })).toBe(false);
    expect(hasDefensibleCurrentSaleValue({ ...support, marketRange: { ...support.marketRange, low: 0 } })).toBe(false);
  });

  it('explains when valuation evidence has weak source attribution', () => {
    const profile = buildMarketProfile(target, [
      { ...sale(target.title, 1000, '2026-09-20'), saleStatus: 'completed' as const, priceBasis: 'sold' as const },
      { ...sale(target.title, 1100, '2026-09-18'), saleStatus: 'completed' as const, priceBasis: 'sold' as const },
      { ...sale(target.title, 1050, '2026-09-16'), saleStatus: 'completed' as const, priceBasis: 'sold' as const },
    ], null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.sourceReliability).toBe('low');
    expect(profile.sourceReliabilityScore).toBe(0);
    expect(profile.sourceReliabilityReasons.join(' ')).toContain('attributable marketplace');
  });

  it('rewards recognized adapter provenance and independent marketplace breadth', () => {
    const records = [
      ['weiss', 'weiss', 1000], ['comicconnect', 'comicconnect', 1100], ['goldin', 'goldin', 1050],
      ['weiss', 'weiss', 1025], ['comicconnect', 'comicconnect', 1075], ['goldin', 'goldin', 1125],
    ].map(([marketplace, adapter, price], index) => ({
      ...sale(target.title, Number(price), `2026-09-${String(10 + index).padStart(2, '0')}`),
      sourceId: marketplace,
      sourceAdapter: adapter,
      originMarketplace: marketplace,
      saleId: `${marketplace}-${index}`,
      saleStatus: 'completed' as const,
      priceBasis: 'sold' as const,
    }));
    const profile = buildMarketProfile(target, records, null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.sourceReliability).toBe('high');
    expect(profile.sourceReliabilityScore).toBeGreaterThanOrEqual(80);
    expect(profile.evidenceCoverage.independentMarketplaceCount).toBe(3);
    expect(profile.evidenceCoverage.serverAttributedCount).toBe(6);
    expect(profile.categoryEvidenceThresholds.minimumSelectedSales).toBe(1);
    expect(profile.adapterReliabilityHistory).toHaveLength(3);
    expect(profile.adapterReliabilityHistory.every((adapter) => adapter.reliability === 'high')).toBe(true);
  });

  it('uses conservative defaults for unmapped categories and stricter comic thresholds', () => {
    expect(getCategoryEvidenceThresholds('comics').maximumSpreadPct).toBe(75);
    expect(getCategoryEvidenceThresholds('unknown category').minimumIndependentMarketplaces).toBe(1);
    expect(getCategoryEvidenceThresholds('unknown category').rationale).toContain('Temporary sandbox floor');
  });

  it('flags a small-sample IQR outlier for review without deleting it from the valuation population', () => {
    const profile = buildMarketProfile(target, [100, 102, 105, 110, 10_000].map((price, index) => ({
      ...sale(target.title, price, `2026-09-${String(10 + index).padStart(2, '0')}`),
      saleId: `iqr-${index}`,
      sourceId: `fixture-${index}`,
      saleStatus: 'completed' as const,
      priceBasis: 'sold' as const,
    })), null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.outlierExcludedCount).toBe(0);
    expect(profile.outlierFlaggedCount).toBe(1);
    expect(profile.outlierPolicy).toBe('flagged_small_sample');
    expect(profile.authoritativeSaleCount).toBe(5);
    expect(profile.comparables.find((record) => record.price === 10_000)?.accepted).toBe(true);
    expect(profile.confidenceReasons.join(' ')).toContain('suspicious price tail');
  });

  it('applies documented IQR exclusion only at a robust ten-sale sample', () => {
    const prices = [100, 102, 103, 105, 106, 108, 109, 110, 112, 10_000];
    const profile = buildMarketProfile(target, prices.map((price, index) => ({
      ...sale(target.title, price, `2026-09-${String(10 + index).padStart(2, '0')}`),
      saleId: `robust-iqr-${index}`,
      sourceId: `fixture-${index}`,
      originMarketplace: `market-${index}`,
      saleStatus: 'completed' as const,
      priceBasis: 'sold' as const,
    })), null, new Date('2026-09-22T00:00:00Z'));
    expect(profile.outlierPolicy).toBe('iqr_applied');
    expect(profile.outlierExcludedCount).toBe(1);
    expect(profile.authoritativeSaleCount).toBe(9);
    expect(profile.comparables.find((record) => record.price === 10_000)?.exclusionReason).toContain('IQR outlier rule');
  });

  it('uses deterministic profile values for the trade verdict', () => {
    const left = buildMarketProfile(target, [sale(target.title, 1000, '2026-09-15'), sale(target.title, 1100, '2026-09-10')], null, new Date('2026-09-22T00:00:00Z'));
    const right = buildMarketProfile(target, [sale(target.title, 1600, '2026-09-15'), sale(target.title, 1700, '2026-09-10')], null, new Date('2026-09-22T00:00:00Z'));
    const comparison = deterministicTradeComparison(left, right);
    expect(comparison.verdict).toBe('Insufficient Evidence');
    expect(comparison.leftValue).toBeNull();
    expect(comparison.rightValue).toBeNull();
    expect(comparison.difference).toBeNull();
    expect(comparison.differencePercentage).toBeNull();
    expect(left.saleMedianValue).not.toBeNull();
    expect(right.saleMedianValue).not.toBeNull();
    expect(comparison.rangeRelationship).toBe('unsupported');
    expect(comparison.rangeGap).toBeNull();
  });

  it('withholds a winner and invented primary estimates for under-floor overlapping samples', () => {
    const left = buildMarketProfile(target, [
      sale(target.title, 100, '2026-09-15'),
      sale(target.title, 220, '2026-09-10'),
    ], null, new Date('2026-09-22T00:00:00Z'));
    const right = buildMarketProfile(target, [
      sale(target.title, 180, '2026-09-15'),
      sale(target.title, 300, '2026-09-10'),
    ], null, new Date('2026-09-22T00:00:00Z'));
    const comparison = deterministicTradeComparison(left, right);
    expect(comparison.difference).toBeNull();
    expect(comparison.differencePercentage).toBeNull();
    expect(comparison.verdict).toBe('Insufficient Evidence');
    expect(comparison.rangeRelationship).toBe('unsupported');
    expect(comparison.overlapBand).toBeNull();
    expect(comparison.decisionBasis).toContain('lack sufficient current');
  });

  it('preserves a measured zero difference only when both primary values have definitive sale support', () => {
    const now = new Date('2026-09-22T00:00:00Z');
    const observations = [100, 101, 102, 103, 104].map((price, index) => ({
      ...sale(target.title, price, '2026-09-15'), sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: index % 2 === 0 ? 'ebay' : 'heritage', saleId: `supported-zero-${index}`,
    }));
    const left = buildMarketProfile(target, observations, null, now);
    const right = buildMarketProfile(target, observations, null, now);
    expect(hasDefensibleCurrentSaleValue(left)).toBe(true);
    expect(left.primaryValue).toBe(102);
    const comparison = deterministicTradeComparison(left, right);
    expect(comparison.leftValue).toBe(102);
    expect(comparison.rightValue).toBe(102);
    expect(comparison.difference).toBe(0);
    expect(comparison.differencePercentage).toBe(0);
    expect(comparison.midpointDifference).toBe(0);
    expect(comparison.rangeGap).toBe(0);
    expect(comparison.rangeRelationship).toBe('overlap');
    expect(comparison.verdict).toBe('Ranges Overlap — Evidence is Indeterminate');
    expect(comparison.decisionBasis).not.toContain(TEST_AI_VALUE_UNAVAILABLE_MESSAGE);
    expect(left.valuationBasisReason).not.toContain(TEST_AI_VALUE_UNAVAILABLE_MESSAGE);
  });

  it.each([null, undefined, NaN, Infinity, -Infinity, 0, -1, '', '102', false])
  ('fails closed for a malformed primary despite an otherwise supported sale range (%s)', (primaryValue) => {
    const now = new Date('2026-09-22T00:00:00Z');
    const supported = buildMarketProfile(target, [100, 101, 102, 103, 104].map((price, index) => ({
      ...sale(target.title, price, '2026-09-15'), sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: index % 2 === 0 ? 'ebay' : 'heritage', saleId: `malformed-primary-${index}`,
    })), null, now);
    const malformed = { ...supported, primaryValue } as MarketProfile;
    expect(hasDefensibleCurrentSaleValue(malformed)).toBe(true);
    for (const [left, right, unavailableSide] of [[malformed, supported, 'Item A'], [supported, malformed, 'Item B']] as const) {
      const comparison = deterministicTradeComparison(left, right, 50000, 1);
      expect(comparison.leftValue).toBe(left === malformed ? null : 102);
      expect(comparison.rightValue).toBe(right === malformed ? null : 102);
      expect(comparison.difference).toBeNull();
      expect(comparison.differencePercentage).toBeNull();
      expect(comparison.midpointDifference).toBeNull();
      expect(comparison.rangeGap).toBeNull();
      expect(comparison.overlapAmount).toBeNull();
      expect(comparison.overlapRatio).toBeNull();
      expect(comparison.overlapBand).toBeNull();
      expect(comparison.typicalBandOverlap).toBeNull();
      expect(comparison.rangeRelationship).toBe('unsupported');
      expect(comparison.verdict).toBe('Insufficient Evidence');
      expect(comparison.decisionBasis).toContain(`${unavailableSide}: ${TEST_AI_VALUE_UNAVAILABLE_MESSAGE}`);
    }
  });

  it('does not issue a definitive verdict from owner estimates alone', () => {
    const left = buildMarketProfile(target, []);
    const right = buildMarketProfile(target, []);
    expect(deterministicTradeComparison(left, right, 2000, 200).verdict).toBe('Insufficient Evidence');
  });

  it('does not issue a deterministic verdict from aggregate market context without accepted completed sales', () => {
    const left = buildMarketProfile(target, [], { median: 500, count: 20, confidence: 'high' });
    const right = buildMarketProfile(target, [], { median: 2000, count: 20, confidence: 'high' });
    expect(deterministicTradeComparison(left, right).verdict).toBe('Insufficient Evidence');
  });

  it('lets normalized completed Sold-Comps records affect the deterministic profile', () => {
    const withoutSoldComps = buildMarketProfile(target, [
      { ...sale(target.title, 1000, '2026-09-15'), sourceId: '130point', saleStatus: 'completed' },
      { ...sale(target.title, 1100, '2026-09-10'), sourceId: '130point', saleStatus: 'completed' },
    ]);
    const withSoldComps = buildMarketProfile(target, [
      { ...sale(target.title, 1000, '2026-09-15'), sourceId: '130point', saleStatus: 'completed' },
      { ...sale(target.title, 1100, '2026-09-10'), sourceId: '130point', saleStatus: 'completed' },
      { ...sale(target.title, 1800, '2026-09-12'), sourceId: 'sold_comps', saleId: 'ebay-1', saleStatus: 'completed' },
    ]);
    expect(withSoldComps.authoritativeSaleCount).toBe(3);
    expect(withSoldComps.weightedValue).toBeGreaterThan(withoutSoldComps.weightedValue!);
  });

  it('withholds deterministic valuation when normalized evidence reports a material conflict', () => {
    const profile = buildMarketProfile(target, [
      { ...sale(target.title, 1000, '2026-09-15'), sourceId: 'sold_comps', saleStatus: 'completed' },
      { ...sale(target.title, 1100, '2026-09-10'), sourceId: 'sold_comps', saleStatus: 'completed' },
    ], null, new Date('2026-09-22T00:00:00Z'), {
      materialReviewRequired: true,
      sourceAlignmentStatus: 'conflicted',
      materialFlags: ['Source reports a different card number.'],
    });
    expect(profile.marketRange.supported).toBe(false);
    expect(profile.valuationMethod).toContain('material identity evidence conflict');
    expect(profile.valuationBasisReason).toBe(`${TEST_AI_VALUE_UNAVAILABLE_MESSAGE}. An unresolved material identity conflict blocks pricing, including guide fallback.`);
    expect(profile.valuationWarnings).toContain('Identity review: Source reports a different card number.');
  });

  it('rejects an explicitly different card number but retains a missing number as review context', () => {
    const wrongNumber = scoreComparable(target, sale('1996 Topps Kobe Bryant #139 PSA 10', 900, '2026-09-15'));
    const missingNumber = scoreComparable(target, {
      ...sale('1996 Topps Kobe Bryant PSA 10', 900, '2026-09-15'),
      evidenceDisposition: 'warning_review',
    });

    expect(wrongNumber.accepted).toBe(false);
    expect(wrongNumber.categoryIdentity.status).toBe('objective_conflict');
    expect(wrongNumber.exclusionReason).toContain('Card # differs (139)');
    expect(missingNumber.classification).toBe('contextual');
    expect(missingNumber.categoryIdentity.status).toBe('needs_review');
    expect(missingNumber.exclusionReason).toContain('category-specific identity needs review');
  });

  it('does not reject a legitimate limited edition when the target does not declare a conflicting variant', () => {
    const pinTarget = {
      title: 'Disney Pin Mickey Mouse 2020',
      category: 'disney_pins',
      itemDetails: JSON.stringify({ character: 'Mickey Mouse', year: '2020' }),
    };
    const limitedEdition = scoreComparable(pinTarget, sale('Disney Pin Mickey Mouse 2020 Limited Edition 500', 85, '2026-09-15'));

    expect(limitedEdition.classification).not.toBe('rejected');
    expect(limitedEdition.reasons).not.toContain('explicit sale variant or release detail differs from the target');
  });

  it('uses the target limitedEdition field in final Disney Pins variant admission', () => {
    const pinTarget = {
      title: 'Disney Designer Ultimate Princess Collection Aurora',
      category: 'disney_pins',
      itemType: 'single_pin',
      itemDetails: JSON.stringify({
        pinName: 'Disney Designer Ultimate Princess Collection Aurora',
        character: 'Aurora',
        series: 'Disney Designer Ultimate Princess Collection',
        limitedEdition: 'yes',
      }),
    };
    const result = scoreComparable(pinTarget, sale(
      'Disney Designer Ultimate Princess Collection Aurora Hinged Pin Limited Edition',
      30,
      '2026-09-15',
    ));

    expect(result.reasons).toContain('Disney Pins edition status matches');
    expect(result.reasons).not.toContain('sale declares a variant or release detail that the target does not state');
    expect(result.identityAdmission?.blockerCodes).not.toContain('VARIANT_REVIEW_REQUIRED');
  });

  it('keeps explicit Disney Pins edition conflicts and missing edition evidence fail-closed', () => {
    const limitedTarget = {
      title: 'Disney Pin Aurora',
      category: 'disney_pins',
      itemType: 'single_pin',
      itemDetails: JSON.stringify({ pinName: 'Disney Pin Aurora', character: 'Aurora', limitedEdition: 'yes' }),
    };
    const openTarget = {
      ...limitedTarget,
      itemDetails: JSON.stringify({ pinName: 'Disney Pin Aurora', character: 'Aurora', openEdition: 'yes' }),
    };
    const openSale = scoreComparable(limitedTarget, sale('Disney Pin Aurora Open Edition', 20, '2026-09-15'));
    const limitedSaleAgainstOpen = scoreComparable(openTarget, sale('Disney Pin Aurora Limited Edition', 20, '2026-09-15'));
    const unknownTarget = scoreComparable(
      { ...limitedTarget, itemDetails: JSON.stringify({ pinName: 'Disney Pin Aurora', character: 'Aurora' }) },
      sale('Disney Pin Aurora Limited Edition', 20, '2026-09-15'),
    );

    expect(openSale.identityAdmission?.blockerCodes).toContain('VARIANT_CONFLICT');
    expect(limitedSaleAgainstOpen.identityAdmission?.blockerCodes).toContain('VARIANT_CONFLICT');
    expect(unknownTarget.identityAdmission?.blockerCodes).toContain('VARIANT_REVIEW_REQUIRED');
  });

  it('ignores stale grading and raw-versus-graded signals for Disney Pins', () => {
    const pinTarget = {
      title: 'Disney Pin Mickey Mouse D23 2020',
      category: 'disney_pins',
      grade: '9.8',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ character: 'Mickey Mouse', event: 'D23', year: '2020', grade: '9.8', gradingCompany: 'PSA', isGraded: 'Yes' }),
    };
    const result = scoreComparable(pinTarget, sale('Disney Pin Mickey Mouse D23 2020 PSA 10 Raw', 85, '2026-09-15'));

    expect(result.reasons).not.toContain('grade matches');
    expect(result.reasons).not.toContain('grade differs');
    expect(result.reasons).not.toContain('grading or authentication company matches');
    expect(result.reasons).not.toContain('grading or authentication company differs; retained as certification-adjacent evidence');
    expect(result.reasons.some((reason) => reason.includes('raw/graded state differs'))).toBe(false);
  });
});

export {};
