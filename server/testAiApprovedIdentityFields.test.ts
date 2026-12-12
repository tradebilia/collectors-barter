import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  COINS_SINGLE_COIN_FIELDS,
  COMICS_SINGLE_COMIC_FIELDS,
  POKEMON_SINGLE_CARD_FIELDS,
  SPORTS_CARDS_SINGLE_CARD_FIELDS,
  STAMPS_SINGLE_STAMP_FIELDS,
  VIDEO_GAMES_GAME_FIELDS,
} from '../client/src/lib/fieldDefinitionsGenerated';
import { buildStructuredItemQuery } from '../shared/testAiCriteria';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { buildMetadataFieldComparisons, explicitGradingStateConflict, filterVisualSourceCandidates, prepareUniversalVisualCandidates } from './testAiVisualSourceFilter';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

function field(fields: Array<{ name: string }>, name: string) {
  return fields.find((entry) => entry.name === name);
}

function metadata(category: string, details: Record<string, unknown>) {
  return `title=Target; category=${category}; fullItemDetails=${JSON.stringify(details)}`;
}

describe('approved Test AI identity fields', () => {
  it('exposes every approved new field in its relevant recommended or conditional form section', () => {
    expect(field(VIDEO_GAMES_GAME_FIELDS, 'upc')).toMatchObject({
      label: 'UPC / EAN (if printed on packaging)', requirement: 'recommended',
    });
    expect(field(COINS_SINGLE_COIN_FIELDS, 'designation')).toMatchObject({
      label: 'Strike / Designation (as printed on holder)', requirement: 'recommended',
    });
    expect(field(SPORTS_CARDS_SINGLE_CARD_FIELDS, 'gradeQualifier')).toMatchObject({
      requirement: 'recommended', conditionalLogic: 'Is Graded = yes',
    });
    expect(field(POKEMON_SINGLE_CARD_FIELDS, 'gradeQualifier')).toMatchObject({
      requirement: 'recommended', conditionalLogic: 'Is Graded = yes',
    });
    expect(field(COMICS_SINGLE_COMIC_FIELDS, 'certificationLabelStatus')).toMatchObject({
      requirement: 'recommended', conditionalLogic: 'Is Graded = yes',
    });
    expect(field(COMICS_SINGLE_COMIC_FIELDS, 'labelNotation')).toMatchObject({
      requirement: 'recommended', conditionalLogic: 'Certification Label Status = Restored|Conserved',
    });
    for (const name of ['perforation', 'watermark', 'overprintSurcharge']) {
      expect(field(STAMPS_SINGLE_STAMP_FIELDS, name)).toMatchObject({ requirement: 'recommended' });
    }
    expect(field(STAMPS_SINGLE_STAMP_FIELDS, 'hinged')).toMatchObject({
      label: 'Hinge Status',
      requirement: 'required',
      dropdownOptions: ['Never Hinged', 'Lightly Hinged', 'Hinged', 'Heavily Hinged', 'Hinge Remnant', 'Unknown', 'Not Applicable'],
      displayLabels: expect.objectContaining({ 'Never Hinged': 'Never Hinged (NH)', 'Heavily Hinged': 'Heavily Hinged (HH)', 'Not Applicable': 'Not Applicable (N/A)' }),
    });
    expect(field(STAMPS_SINGLE_STAMP_FIELDS, 'gum')).toMatchObject({
      label: 'Gum Type',
      requirement: 'required',
      dropdownOptions: ['Original Gum', 'Partial Original Gum', 'Disturbed Gum', 'Regummed', 'No Gum', 'Issued Without Gum', 'Unknown'],
      displayLabels: expect.objectContaining({ 'Original Gum': 'Original Gum (OG)', 'Partial Original Gum': 'Partial Original Gum (POG)', 'No Gum': 'No Gum (NG)', 'Issued Without Gum': 'Issued Without Gum (N/A)' }),
    });
    expect(field(SPORTS_CARDS_SINGLE_CARD_FIELDS, 'serialNumber')).toMatchObject({
      label: 'Serial Number / Print Run (example: 10/100)', maxLength: 14,
    });
  });

  it('places each new input in the relevant recommendation layout rather than showing it globally', () => {
    const layouts = [
      ['sports_cards_single_card.ts', 'serialNumber', 'gradeQualifier'],
      ['pokemon_single_card.ts', 'gradeQualifier'],
      ['coins_single_coin.ts', 'designation'],
      ['comics_single_comic.ts', 'certificationLabelStatus', 'labelNotation'],
      ['stamps_single_stamp.ts', 'gum', 'hinged', 'perforation', 'watermark', 'overprintSurcharge'],
      ['video_games_game.ts', 'upc'],
    ] as const;
    for (const [filename, ...keys] of layouts) {
      const source = readFileSync(resolve(import.meta.dirname, `../client/src/lib/layoutConfigs/layouts/${filename}`), 'utf8');
      for (const key of keys) expect(source).toContain(`${key}: {`);
    }
  });

  it('uses stored sports-card parallel data and cautious music matrix data in structured queries', () => {
    const sports = buildStructuredItemQuery('sports_cards', {
      year: '2024', manufacturer: 'Topps', player: 'Example Player', parallelVariation: 'Gold Wave', serialNumber: '10/100',
    });
    expect(sports).toContain('Gold Wave');

    const music = buildStructuredItemQuery('music', {
      artist: 'Example Artist', releaseTitle: 'Example Release', pressingDetails: 'Matrix ABC-123 / DEF-456',
    });
    expect(music).toContain('Matrix ABC-123 / DEF-456');
    expect(buildStructuredItemQuery('music', {
      artist: 'Example Artist', releaseTitle: 'Example Release', pressingDetails: 'Nice copy from my shelf',
    })).not.toContain('Nice copy from my shelf');
  });

  it('uses explicit new candidate metadata conflicts while preserving missing candidate data as unknown', () => {
    const cases = [
      ['coins', { designation: 'DCAM' }, { designation: 'CAM' }, 'designation'],
      ['comics', { certificationLabelStatus: 'Restored' }, { labelStatus: 'Universal' }, 'certificationLabelStatus'],
      ['video_games', { upc: '012345678905' }, { ean: '999999999999' }, 'upc'],
      ['stamps', { watermark: 'Multiple Crown CA' }, { watermarkType: 'Single Crown CA' }, 'watermark'],
      ['stamps', { overprintSurcharge: 'Specimen' }, { surcharge: 'Official' }, 'overprintSurcharge'],
      ['sports_cards', { parallelVariation: 'Gold Wave' }, { parallel: 'Base' }, 'parallel'],
      ['sports_cards', { serialNumber: '10/100' }, { serial: '2/99' }, 'serialNumber'],
      ['pokemon', { gradeQualifier: 'OC' }, { labelDesignation: 'MK' }, 'gradeQualifier'],
      ['music', { pressingDetails: 'Matrix ABC-123' }, { matrixRunout: 'Matrix XYZ-999' }, 'pressingDetails'],
    ] as const;

    for (const [category, target, candidate, expectedField] of cases) {
      expect(findMaterialMetadataConflicts(metadata(category, target), { title: 'Target candidate', itemDetails: JSON.stringify(candidate) }))
        .toEqual(expect.arrayContaining([expect.objectContaining({ field: expectedField })]));
    }
    expect(findMaterialMetadataConflicts(metadata('coins', { designation: 'DCAM' }), { title: 'Candidate with no provider designation' })).toEqual([]);
  });

  it('keeps Stamp perforation differences as diagnostics rather than explicit identity exclusions', () => {
    expect(findMaterialMetadataConflicts(metadata('stamps', { perforation: 'Perf 12' }), {
      title: 'Target candidate', itemDetails: JSON.stringify({ perf: 'Perf 11' }),
    })).toEqual([]);
  });

  it('keeps subjective Music condition differences for visual review instead of pre-filtering them', () => {
    expect(findMaterialMetadataConflicts(
      metadata('music', { condition: 'excellent', mediaCondition: 'excellent' }),
      { title: 'Prince Purple Rain Vinyl', itemDetails: JSON.stringify({ condition: 'Good', mediaCondition: 'Good' }) },
    )).toEqual([]);
    expect(findMaterialMetadataConflicts(
      metadata('music', { pressingDetails: 'Matrix ABC-123' }),
      { title: 'Prince Purple Rain Vinyl', itemDetails: JSON.stringify({ matrixRunout: 'Matrix XYZ-999' }) },
    )).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'pressingDetails' })]));
  });

  it('ignores marketplace condition for every graded target while retaining material identity fields', () => {
    const target = metadata('sports_cards', {
      isGraded: 'Yes',
      gradingCompany: 'PSA',
      grade: '10',
      condition: 'Mint',
      player: 'Ken Griffey Jr',
      cardNumber: '1',
    });
    expect(findMaterialMetadataConflicts(target, {
      title: '1989 Upper Deck Ken Griffey Jr #1 PSA 10',
      condition: 'New (Other)',
    })).toEqual([]);
    expect(findMaterialMetadataConflicts(target, {
      title: '1989 Upper Deck Ken Griffey Jr #1 PSA 10',
      itemDetails: JSON.stringify({ cardNumber: '2' }),
    })).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'cardNumber' })]));
  });

  it('treats a generic Set suffix and year prefix as equivalent for Sports Card set targets', () => {
    const target = metadata('sports_cards', { itemType: 'set', series: 'Topps Traded Set', setName: 'Topps Traded Set', year: '1985' });
    const candidate = {
      title: '1985 Topps Traded Baseball Complete Factory Set: Worn Box',
      category: 'sports_cards',
      itemType: 'set',
      series: '1985 Topps Traded',
      setName: '1985 Topps Traded',
    };
    expect(findMaterialMetadataConflicts(target, candidate)).toEqual([]);
    expect(findMaterialMetadataConflicts(target, { ...candidate, series: '1985 Fleer', setName: '1985 Fleer' })).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'series' }),
      expect.objectContaining({ field: 'setName' }),
    ]));
  });

  it('hard-excludes contextual BBCE evidence for an Unknown or explicitly ungraded target, shows BBCE in the candidate row, and preserves set/raw controls', async () => {
    const rawTarget = metadata('sports_cards', { itemType: 'set', isGraded: 'No', series: 'Topps Traded Set', year: '1985' });
    const unknownTarget = `title=1985 Topps Traded Factory Set; category=sports_cards; itemType=set; fullItemDetails=${JSON.stringify({ itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'Unknown' })}`;
    const bbceCandidate = { title: '1985 Topps Traded Factory Set BBCE Tape Intact', category: 'sports_cards', itemType: 'set' };
    expect(findMaterialMetadataConflicts(rawTarget, bbceCandidate)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'certificationCompany', candidateValue: 'BBCE' }),
    ]));
    expect(explicitGradingStateConflict(rawTarget, bbceCandidate)).toMatch(/Certification company differs/i);
    const certificationRow = buildMetadataFieldComparisons(unknownTarget, bbceCandidate)
      .find((row) => row.fieldKey === 'certificationCompany');
    expect(certificationRow).toMatchObject({
      targetValue: 'Unknown', candidateValue: 'BBCE', titleDerivedValue: 'BBCE', status: 'different',
    });
    expect(buildMetadataFieldComparisons(unknownTarget, bbceCandidate).find((row) => row.fieldKey === 'setType')).toMatchObject({
      candidateValue: 'Factory Set', titleDerivedValue: 'Factory Set (detected in title)',
    });
    expect(buildMetadataFieldComparisons(unknownTarget, bbceCandidate).find((row) => row.fieldKey === 'factorySealed')).toMatchObject({
      candidateValue: 'Yes', titleDerivedValue: 'Yes (inferred from title)',
    });
    expect(findMaterialMetadataConflicts(unknownTarget, bbceCandidate)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'certificationCompany', candidateValue: 'BBCE' }),
    ]));
    expect(explicitGradingStateConflict(unknownTarget, bbceCandidate)).toMatch(/certification company differs/i);
    const prepared = prepareUniversalVisualCandidates([bbceCandidate], unknownTarget);
    expect(prepared.contextReasons.get(0)).toMatch(/certification company differs/i);
    expect(prepared.listings).toHaveLength(1);
    const filtered = await filterVisualSourceCandidates({
      sourceRole: 'marketplace', sourceLabel: 'eBay Active', targetMetadata: unknownTarget,
      targetImageUrl: null, listings: [{ ...bbceCandidate, imageUrl: 'https://example.com/bbce.jpg' }],
    });
    const renderedRow = filtered.contextListings?.[0] as any;
    expect(renderedRow.visualExecution).toMatchObject({ reasonCode: 'universal_pre_visual_hold', hardExclusion: true });
    expect(candidateFinalDecision(renderedRow)).toMatchObject({
      label: 'NOT USED — HARD EXCLUSION', code: 'HARD_EXCLUDED',
    });
    expect(candidateFinalDecision(renderedRow).reason).toMatch(/Certification company differs/i);
    expect(findMaterialMetadataConflicts(metadata('sports_cards', { itemType: 'set', isGraded: 'Yes', gradingCompany: 'BBCE' }), bbceCandidate)).toEqual([]);
    expect(explicitGradingStateConflict(metadata('sports_cards', { itemType: 'set', isGraded: 'Yes', gradingCompany: 'BBCE' }), bbceCandidate)).toBeNull();
    expect(findMaterialMetadataConflicts(rawTarget, { title: '1985 Topps Traded Factory Set raw box', category: 'sports_cards', itemType: 'set' })).toEqual([]);
    expect(findMaterialMetadataConflicts(rawTarget, { title: '1985 Topps Traded Factory Set BBCE tape', category: 'sports_cards', itemType: 'set' })).toEqual([]);
  });
});
