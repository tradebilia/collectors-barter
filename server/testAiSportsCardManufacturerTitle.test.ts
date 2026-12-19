import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Manufacturer fixtures forbid model calls'); }) }));
import { assessSportsCardMetadataField } from '../shared/testAiSportsCardMetadata';
import { findMaterialMetadataConflicts, metadataConflictReviewReason } from '../shared/testAiMetadataConflict';
import { buildVisualTargetMetadata, withMetadataFieldComparisons, sportsCardSingleVisualScore } from './testAiVisualSourceFilter';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';

type Row = Record<string, any>;
const TITLE = '1979 TOPPS #18 WAYNE GRETZKY ROOKIE RC PSA 9';
const DETAILS = { player: 'Wayne Gretzky', year: '1979', manufacturer: 'O-Pee-Chee',
  cardNumber: '18', sport: 'Hockey', rookieCard: 'yes', autograph: 'no', isGraded: 'yes' };
const target = (manufacturer = 'O-Pee-Chee', itemType = 'single_card') => buildVisualTargetMetadata({
  title: `1979 ${manufacturer} Wayne Gretzky #18 PSA 9`, category: 'sports_cards', itemType,
  grade: '9.00', certificationCompany: 'PSA', fullItemDetails: { ...DETAILS, manufacturer },
});
const candidate = (overrides: Row = {}): Row => ({ title: TITLE, price: 55000, currency: 'USD',
  sourceId: 'ebay_active', listingStatus: 'active', metadataMatchRank: 28,
  itemDetails: { player: 'WAYNE GRETZKY', manufacturer: 'Unknown', cardNumber: '18',
    sport: 'Hockey', gradingCompany: 'PSA', grade: '9', rookieCard: 'yes' }, ...overrides });
const field = (row: Row, key: string): Row => {
  const matches = row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === key);
  expect(matches, key).toHaveLength(1); return matches[0];
};
const cells = (row: Row) => {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: {
    ...row, metadataFieldComparisons: [field(row, 'manufacturer')],
  } }));
  return [...(html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '').matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
    .map(match => match[1].replace(/<[^>]+>/g, ''));
};

describe('independent Sports Card manufacturer title completion', () => {
  it.each(['O-Pee-Chee', 'Topps', 'Fleer'])('fills missing manufacturer independently of target %s', manufacturer => {
    const original = candidate(); const before = JSON.stringify(original);
    const row = withMetadataFieldComparisons(target(manufacturer), original);
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: 'Topps',
      titleDerivedValue: 'Topps (detected in title)', titleDerivedStatus: manufacturer === 'Topps' ? 'match' : 'different',
      status: manufacturer === 'Topps' ? 'match' : 'different' });
    expect(JSON.stringify(original)).toBe(before);
    expect(row.itemDetails.manufacturer).toBe('Unknown');
    expect(field(row, 'manufacturerOrSet').candidateValue).toBe('Topps');
    expect(field(row, 'manufacturerOrSet').titleDerivedValue).toBe('Topps (detected in title)');
    expect(field(row, 'manufacturerOrSet').status).toBe(manufacturer === 'Topps' ? 'match' : 'different');
    expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'manufacturerOrSet'))
      .toHaveLength(manufacturer === 'Topps' ? 1 : 0);
    const rendered = cells(row);
    expect(rendered).toHaveLength(8); expect(rendered[3]).toBe('ToppsSource: title');
    expect(rendered[4]).toContain('Topps (detected in title)');
    expect(rendered[7]).toBe(manufacturer === 'Topps' ? 'match' : 'different');
  });

  it('retains the real O-Pee-Chee versus Topps exclusion with a nonblank title-backed reason', () => {
    const raw = candidate(), metadata = target();
    const conflicts = findMaterialMetadataConflicts(metadata, raw);
    expect(conflicts).toContainEqual(expect.objectContaining({ field: 'manufacturer', targetValue: 'O-Pee-Chee', candidateValue: 'Topps' }));
    const reason = metadataConflictReviewReason(conflicts);
    const row = withMetadataFieldComparisons(metadata, { ...raw, preVisionExclusionReasons: [reason],
      visualReviewStatus: 'not_reviewed', visualReviewRationale: reason, hardException: true, valuationEligible: false,
      visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'outer_metadata_hold',
        selectedForReview: false, hardExclusion: true, identity: { result: 'not_established', origin: 'none' }, attempts: [] } });
    expect(candidateFinalDecision(row).reason).toBe('Hard exclusion: Manufacturer differs — target “O-Pee-Chee”; candidate “Topps”.');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(sportsCardSingleVisualScore(raw, metadata).awards.some(award => award.field === 'manufacturerOrSet')).toBe(false);
  });

  it.each(['Unknown', 'N/A', '', null, undefined])('completes only absent/placeholder provider manufacturer %s', manufacturer => {
    const raw = candidate({ itemDetails: { manufacturer } });
    const row = withMetadataFieldComparisons(target(), raw);
    expect(field(row, 'manufacturer').candidateValue).toBe('Topps');
    expect(raw.itemDetails.manufacturer).toBe(manufacturer);
  });

  it.each(['Fleer', 'Mystery Maker'])('preserves meaningful structured or description-projected manufacturer %s', manufacturer => {
    const raw = candidate({ itemDetails: { manufacturer }, normalizedStructuredMetadata: { manufacturer } });
    const row = withMetadataFieldComparisons(target(), raw);
    expect(field(row, 'manufacturer').candidateValue).toBe(manufacturer);
    expect(field(row, 'manufacturer').titleDerivedValue).toBe('Topps (detected in title)');
    expect(raw.itemDetails.manufacturer).toBe(manufacturer);
    expect(row.metadataScoreAwards.some((award: Row) => award.field === 'manufacturerOrSet')).toBe(false);
  });

  it.each(['O-Pee-Chee', 'Fleer'])('preserves actual description-recovered manufacturer %s against a contrary title', manufacturer => {
    const raw = candidate({ description: `Manufacturer: ${manufacturer}.`,
      itemDetails: { manufacturer: 'Unknown' } });
    const before = JSON.stringify(raw);
    const normalized = normalizeEbayMarketplaceCandidate(raw, { saleStatus: 'active' });
    expect(normalized.descriptionMetadataFields).toContain('manufacturer');
    const row: Row = withMetadataFieldComparisons(target('Topps'), normalized);
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: manufacturer,
      titleDerivedValue: 'Topps (detected in title)', status: 'different' });
    expect(row.metadataScoreAwards.some((award: Row) => award.field === 'manufacturerOrSet')).toBe(false);
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('keeps original opposing manufacturer aliases independent of a matching Topps title', () => {
    const raw = candidate({ itemDetails: { manufacturer: 'Unknown', brand: 'Fleer' } });
    const row = withMetadataFieldComparisons(target('Topps'), raw);
    expect(field(row, 'manufacturer').candidateValue).toBe('Fleer');
    expect(field(row, 'manufacturer').status).toBe('different');
    expect(row.metadataScoreAwards.some((award: Row) => award.field === 'manufacturerOrSet')).toBe(false);
    expect(findMaterialMetadataConflicts(target('Topps'), raw).some(conflict => conflict.field === 'manufacturer')).toBe(true);
  });

  it.each(['1979 Wayne Gretzky #18 PSA 9', '1979 not Topps Wayne Gretzky #18 PSA 9',
    '1979 maybe Topps Wayne Gretzky #18 PSA 9', '1979 Topps-style Wayne Gretzky #18 PSA 9',
    '1979 Topps? Wayne Gretzky #18 PSA 9', '1979 Topps Fleer Wayne Gretzky #18 PSA 9',
    '1979 similar to Topps Wayne Gretzky #18 PSA 9', '1979 like Topps Wayne Gretzky #18 PSA 9',
    '1979 inspired by Topps Wayne Gretzky #18 PSA 9', '1979 card compared with Topps Wayne Gretzky #18 PSA 9'])
    ('does not invent a single completed manufacturer for unsafe/absent title %s', title => {
      const row = withMetadataFieldComparisons(target(), candidate({ title }));
      expect(field(row, 'manufacturer').candidateValue).toBe('Unknown');
      expect(field(row, 'manufacturer').titleDerivedValue).toBe('Unknown');
    });

  it.each(['LIKE NEW 1979 TOPPS #18 WAYNE GRETZKY ROOKIE RC PSA 9',
    'Grade unknown 1979 TOPPS #18 WAYNE GRETZKY ROOKIE RC', '1979 Topps Unknown Player #18'])
    ('does not confuse unrelated condition/unknown wording with manufacturer uncertainty: %s', title => {
      const raw = candidate({ title });
      expect(field(withMetadataFieldComparisons(target(), raw), 'manufacturer')).toMatchObject({ candidateValue: 'Topps', status: 'different' });
      expect(findMaterialMetadataConflicts(target(), raw)).toContainEqual(expect.objectContaining({ field: 'manufacturer', candidateValue: 'Topps' }));
      const match = withMetadataFieldComparisons(target('Topps'), raw);
      expect(field(match, 'manufacturer').candidateValue).toBe('Topps');
      expect(match.metadataScoreAwards.filter((award: Row) => award.field === 'manufacturerOrSet'))
        .toMatchObject([{ awardedPoints: 15, source: 'title' }]);
    });

  it.each(['1979 not Topps Wayne Gretzky #18', '1979 Topps? Wayne Gretzky #18',
    '1979 Topps-style Wayne Gretzky #18', '1979 similar to Topps Wayne Gretzky #18'])
    ('does not recover manufacturer points from unsafe target-token overlap: %s', title => {
      expect(sportsCardSingleVisualScore(candidate({ title }), target('Topps')).awards
        .some(award => award.field === 'manufacturerOrSet')).toBe(false);
    });

  it.each(['OPC', 'O-Pee-Chee', 'o pee chee'])('preserves OPC equivalence and the existing single fifteen-point award for %s', manufacturer => {
    const row = withMetadataFieldComparisons(target(), candidate({ title: TITLE.replace('TOPPS', manufacturer) }));
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: 'O-Pee-Chee', status: 'match' });
    expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'manufacturerOrSet'))
      .toMatchObject([{ awardedPoints: 15, source: 'title' }]);
    expect(findMaterialMetadataConflicts(target(), row).some(conflict => conflict.field === 'manufacturer')).toBe(false);
  });

  it.each(['single_card', 'set', 'unopened_product'])('shares title provenance across Sports Card type %s without fabricating structured facts', itemType => {
    const row = withMetadataFieldComparisons(target('O-Pee-Chee', itemType), candidate());
    expect(field(row, 'manufacturer')).toMatchObject({ candidateValue: 'Topps', titleDerivedValue: 'Topps (detected in title)', status: 'different' });
    expect(row.itemDetails.manufacturer).toBe('Unknown');
  });

  it('preserves a known Set value instead of overwriting it with a manufacturer in the composite display', () => {
    const row = withMetadataFieldComparisons(target(), candidate({ itemDetails: { manufacturer: 'Unknown', setName: '1979 TOPPS' } }));
    expect(field(row, 'manufacturer').candidateValue).toBe('Topps');
    expect(field(row, 'manufacturerOrSet').candidateValue).toBe('1979 TOPPS');
    expect(field(row, 'manufacturerOrSet')).toMatchObject({ status: 'different', titleDerivedValue: 'Topps (detected in title)' });
  });

  it('does not extend Sports Card manufacturer completion to another category', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Acme Toy', category: 'vintage_toys',
      itemType: 'action_figure', fullItemDetails: { manufacturer: 'Acme' } });
    const row = withMetadataFieldComparisons(metadata, candidate());
    expect(row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === 'manufacturer')
      .every((entry: Row) => entry.candidateValue !== 'Topps')).toBe(true);
    expect(assessSportsCardMetadataField({ field: 'manufacturer', target: { manufacturer: 'Topps' },
      candidate: { title: TITLE }, category: 'vintage_toys' }).status).toBe('unknown');
  });
});
