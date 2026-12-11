import { describe, expect, it } from 'vitest';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import { buildMetadataFieldComparisons, buildVisualTargetMetadata } from './testAiVisualSourceFilter';

describe('eBay candidate description metadata', () => {
  it('fills an unknown structured field from explicit description wording', () => {
    const candidate = normalizeEbayMarketplaceCandidate({
      itemId: 'ebay-description-1',
      title: 'Vintage Barbie Doll',
      description: 'Vintage doll manufactured by Mattel in 1962. Complete with stand and original shoes.',
      itemSpecifics: { Brand: 'Unknown' },
      itemWebUrl: 'https://example.com/ebay-description-1',
    });
    const target = buildVisualTargetMetadata({
      title: '1962 Mattel Barbie Doll',
      category: 'vintage_toys',
      itemType: 'action_figure_doll',
      fullItemDetails: { brand: 'Mattel', year: '1962', complete: 'Yes' },
    });
    const brand = buildMetadataFieldComparisons(target, candidate).find((row) => row.fieldKey === 'brand');
    expect(candidate.structuredMetadata).toMatchObject({ itemDetails: { brand: 'Mattel', year: '1962', complete: 'yes' } });
    expect(candidate.descriptionMetadataFields).toEqual(expect.arrayContaining(['brand', 'year', 'complete']));
    expect(brand).toMatchObject({ candidateValue: 'Mattel', status: 'match' });
    expect(brand?.rankingContribution).toMatchObject({ descriptionDerived: true, structured: true });
  });

  it('keeps structured eBay specifics authoritative over conflicting description prose', () => {
    const candidate = normalizeEbayMarketplaceCandidate({
      itemId: 'ebay-description-2',
      title: 'Vintage Barbie Doll',
      description: 'Manufactured by Mattel in 1980.',
      itemDetails: { brand: 'Hasbro', year: '1979' },
      itemWebUrl: 'https://example.com/ebay-description-2',
    });
    expect(candidate.structuredMetadata).toMatchObject({ itemDetails: { brand: 'Hasbro', year: '1979' } });
    expect(candidate.descriptionMetadataFields).not.toEqual(expect.arrayContaining(['brand', 'year']));
  });

  it('recognizes display-case eBay item-specific keys as authoritative', () => {
    const candidate = normalizeEbayMarketplaceCandidate({
      itemId: 'ebay-description-3',
      title: 'Vintage Barbie Doll',
      description: 'Manufactured by Hasbro in 1980.',
      itemSpecifics: { Brand: 'Mattel', Year: '1979' },
      itemWebUrl: 'https://example.com/ebay-description-3',
    });
    expect(candidate.structuredMetadata).toMatchObject({ itemSpecifics: { Brand: 'Mattel', Year: '1979' } });
    expect(candidate.descriptionMetadataFields).not.toEqual(expect.arrayContaining(['brand', 'year']));
  });
});
