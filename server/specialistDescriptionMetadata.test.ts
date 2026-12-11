import { describe, expect, it } from 'vitest';
import { extractComicDescriptionMetadata, extractDescriptionMetadata, extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';

describe('description-derived specialist metadata', () => {
  it('keeps provider fields structured and marks description-only fields separately', () => {
    const result = extractDescriptionMetadataWithSources({
      title: 'Barbie Doll',
      description: 'Condition: excellent. Complete with original box.',
      provider: { brand: 'Mattel' },
    });
    expect(result.metadata).toMatchObject({ brand: 'Mattel', condition: 'excellent', complete: 'yes', packagingType: 'boxed' });
    expect(result.descriptionMetadataFields).toEqual(expect.arrayContaining(['condition', 'complete', 'packagingType']));
    expect(result.descriptionMetadataFields).not.toContain('brand');
  });

  it('uses provider values before title and description evidence', () => {
    const result = extractDescriptionMetadata({
      title: '1979 Hasbro Figure in Original Box',
      description: 'Manufactured by Mattel. Made in 1980. Complete with accessories.',
      provider: { brand: 'Hasbro', year: '1979', packaging_type: 'carded' },
    });
    expect(result).toMatchObject({ brand: 'Hasbro', year: '1979', packagingType: 'carded' });
  });

  it('uses explicit title evidence before description fallback', () => {
    const result = extractDescriptionMetadata({
      title: '1985 Mattel Barbie Carded',
      description: 'The item is in the original box and was made in 1984.',
    });
    expect(result.year).toBe('1985');
    expect(result.packagingType).toBe('carded');
  });

  it('fills blank fields from explicit description evidence', () => {
    const result = extractDescriptionMetadata({
      title: 'Vintage doll',
      description: 'Manufactured by Mattel in 1962. Complete with stand and original shoes. Condition: very good.',
    });
    expect(result).toMatchObject({ brand: 'Mattel', year: '1962', complete: 'yes', condition: 'very good' });
    expect(result.accessoriesIncluded).toContain('stand');
  });

  it('recognizes the Theriault’s catalog pattern “Brand, Year” in description prose', () => {
    const result = extractDescriptionMetadata({
      title: '1959 Blonde #3 Ponytail Barbie Doll in Original Box with Pedestal Stand',
      description: 'Pedestal posing stand in original box with open toe heels and booklet. Mattel, 1959. Condition: excellent, minor wear to packaging.',
    });
    expect(result).toMatchObject({ brand: 'Mattel', year: '1959', packagingType: 'boxed', condition: 'excellent, minor wear to packaging' });
  });

  it('does not let placeholders block description fallback', () => {
    const result = extractDescriptionMetadata({
      title: '1985 Toy',
      description: 'Manufactured by Hasbro. Complete with all parts.',
      provider: { brand: 'Unknown', year: 'N/A', complete: 'Unknown' },
    });
    expect(result).toMatchObject({ brand: 'Hasbro', year: '1985', complete: 'yes' });
  });

  it('preserves meaningful existing values instead of overwriting them', () => {
    const result = extractDescriptionMetadata({
      title: '1985 Mattel Toy',
      description: 'Manufactured by Hasbro. Condition: poor.',
      existing: { brand: 'Mattel', condition: 'good' },
    });
    expect(result).toMatchObject({ brand: 'Mattel', condition: 'good', year: '1985' });
  });

  it('keeps ComicConnect extraction restricted to comic-safe fields', () => {
    const result = extractComicDescriptionMetadata(
      'Amazing Spider-Man #129 (1974)',
      'Publisher: Marvel. Condition: restored. Includes display stand. Manufactured by Hasbro.',
    );
    expect(result).toMatchObject({ publisher: 'Marvel', condition: 'restored', year: '1974' });
    expect(result.brand).toBeUndefined();
    expect(result.accessoriesIncluded).toBeUndefined();
  });

  it('recognizes Mercari-style comic description wording', () => {
    const result = extractDescriptionMetadataWithSources({
      title: 'Avengers #200 - Milestone Issue',
      description: '09/1980 - Avengers #200 - Milestone Issue. Marvel Comics Group. Good Condition - 100% Intact.',
    });
    expect(result.metadata).toMatchObject({ year: '1980', publisher: 'Marvel Comics Group', complete: 'yes' });
    expect(result.descriptionMetadataFields).toEqual(expect.arrayContaining(['year', 'publisher', 'complete']));
  });

  it('extracts Rookie Card from a Goldin-style sports-card description', () => {
    const result = extractDescriptionMetadataWithSources({
      title: '1985 Topps Mark McGwire #401 PSA GEM MT 10',
      description: '1985 Topps #401 Mark McGwire Rookie Card. PSA GEM MT 10.',
    });
    expect(result.metadata.rookieCard).toBe('yes');
    expect(result.descriptionMetadataFields).toContain('rookieCard');
  });

  it('keeps authoritative Rookie Card values ahead of description wording', () => {
    const result = extractDescriptionMetadataWithSources({
      title: '1985 Topps Mark McGwire #401 PSA GEM MT 10',
      description: 'Rookie Card.',
      provider: { rookieStatus: 'no' },
      existing: { rookieCard: 'no' },
    });
    expect(result.metadata.rookieCard).toBe('no');
    expect(result.descriptionMetadataFields).not.toContain('rookieCard');
  });
});
