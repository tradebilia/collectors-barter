import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('No model calls permitted'); }) }));
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { buildVisualTargetMetadata, buildMetadataFieldComparisons, vintageToyVisualScore, withMetadataFieldComparisons, vintageToyVisualCap, type VisualSourceCandidate } from './testAiVisualSourceFilter';

const toyTarget = (type = 'action_figure', values: Record<string, unknown> = {}) => buildVisualTargetMetadata({
  title: 'Bumblebee', category: 'vintage_toys', itemType: type,
  fullItemDetails: { toyName: 'Bumblebee', brand: 'Hasbro', franchise: 'Transformers', year: '1985', packagingType: 'Carded', complete: 'Yes', accessoriesIncluded: 'Yes', isGraded: 'Yes', certificationCompany: 'AFA', grade: '80', ...values },
});
const title = '1985 Hasbro Transformers Bumblebee (Yellow) Series 2 Minicar Carded Action Figure - AFA NM 80';
function pipeline(metadata: string, candidate: Record<string, any>) {
  const scoring = vintageToyVisualScore(candidate, metadata);
  const scored = { ...candidate, metadataMatchScore: scoring.score, metadataMatchReasons: scoring.matched, metadataUnknownFields: scoring.unknown, metadataScoreAwards: scoring.awards };
  const projected = withMetadataFieldComparisons(metadata, scored);
  return { scoring, scored, projected, rows: projected.metadataFieldComparisons, html: renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: projected })) };
}
function field(result: ReturnType<typeof pipeline>, key: string) { return result.rows.find(row => row.fieldKey === key)!; }
function accounting(result: ReturnType<typeof pipeline>) {
  expect(result.rows.reduce((sum, row) => sum + Number(row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(result.rows.reduce((sum, row) => sum + Number(row.rankingContribution?.awardedPoints ?? 0), 0)).toBe(result.scoring.score);
  expect(result.scoring.awards?.reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(result.scoring.score);
  for (const row of result.rows) expect(Number(row.rankingContribution?.awardedPoints ?? 0)).toBeLessThanOrEqual(Number(row.rankingContribution?.potentialPoints ?? 0));
}

describe('Vintage Toy genuine comparison match scoring', () => {
  it('awards the screenshot title Year1985 five actual points and Carded completeness10, with truthful title evidence and a 90 total', () => {
    const result = pipeline(toyTarget(), { title, itemDetails: { grade: '80', certificationCompany: 'AFA' } });
    expect(result.scoring.score).toBe(90);
    expect(result.scoring.matched).toContain('year');
    expect(result.scoring.unknown).not.toContain('year');
    expect(result.scoring.awards?.filter(award => award.field === 'year')).toEqual([expect.objectContaining({ field: 'year', awardedPoints: 5, source: 'title', evidence: [expect.objectContaining({ field: 'year', source: 'title', value: '1985' })] })]);
    expect(field(result, 'year')).toMatchObject({ targetValue: '1985', candidateValue: 'Unknown', titleDerivedValue: '1985', status: 'match', rankingContribution: { awardedPoints: 5, potentialPoints: 5, titleDerived: true, structured: false } });
    expect(result.html).toContain('data-ranking-score-total="true">90<');
    expect(field(result, 'complete')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Yes (inferred from title)', status: 'match', rankingContribution: { awardedPoints: 10, titleDerived: true } });
    expect(field(result, 'accessoriesIncluded').rankingContribution?.awardedPoints).toBe(0);
    expect(vintageToyVisualCap(result.scoring.score)).toBe(8); // Existing cap policy, not a new cap.
    accounting(result);
  });

  it.each([
    ['action_figure', 'year'], ['board_game', 'year'], ['electronic_toy', 'year'], ['lego_set', 'releaseYear'],
    ['model_kit', 'year'], ['playset', 'year'], ['plush', 'year'], ['vehicle', 'year'],
  ])('uses title Year evidence for the active %s component', (type, key) => {
    const result = pipeline(toyTarget(type, { releaseYear: '1985' }), { title: '1985 collectible' });
    expect(result.scoring.awards?.filter(award => award.field === key)).toEqual([expect.objectContaining({ awardedPoints: 5, source: 'title' })]);
    expect(field(result, key)).toMatchObject({ titleDerivedValue: '1985', status: 'match', rankingContribution: { awardedPoints: 5 } });
    accounting(result);
  });

  it.each(['year', 'releaseYear'])('awards structured %s once when the title also matches', key => {
    const result = pipeline(toyTarget(), { title, itemDetails: { [key]: '1985', grade: '80', certificationCompany: 'AFA' } });
    expect(result.scoring.awards?.filter(award => award.field === 'year')).toEqual([expect.objectContaining({ awardedPoints: 5, source: 'structured' })]);
    expect(field(result, 'year').rankingContribution).toMatchObject({ awardedPoints: 5, structured: true });
    accounting(result);
  });

  it.each(['1984 collectible', 'Collectible without date', 'Series 2 AFA80'])('does not award absent or different title Year: %s', candidateTitle => {
    const result = pipeline(toyTarget(), { title: candidateTitle });
    expect(result.scoring.awards?.some(award => award.field === 'year')).toBe(false);
    expect(field(result, 'year').rankingContribution?.awardedPoints).toBe(0);
    accounting(result);
  });

  it.each([{ year: '1984' }, { year: '1984', releaseYear: '1985' }])('cannot use a matching title to overwrite contrary structured Year %j', details => {
    const result = pipeline(toyTarget(), { title, itemDetails: details });
    expect(field(result, 'year').status).toBe('different');
    expect(result.scoring.awards?.some(award => award.field === 'year')).toBe(false);
    accounting(result);
  });

  it('awards an existing packaging-form MATCH from title MOC instead of leaving MATCH0', () => {
    const result = pipeline(toyTarget(), { title: 'Bumblebee MOC AFA80' });
    expect(field(result, 'packagingType')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 10, potentialPoints: 10, titleDerived: true } });
    expect(result.scoring.awards?.filter(award => award.field === 'packagingType')).toEqual([expect.objectContaining({ awardedPoints: 10, source: 'title' })]);
    accounting(result);
  });

  it('awards an existing packaging-form MATCH from structured Sealed/Carded without a title claim', () => {
    const result = pipeline(toyTarget(), { title: 'Bumblebee', itemDetails: { packagingType: 'Sealed/Carded' } });
    expect(field(result, 'packagingType')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 10, structured: true } });
    expect(result.scoring.awards?.filter(award => award.field === 'packagingType')).toHaveLength(1);
    accounting(result);
  });

  it('does not let a matching packaging title erase a contrary structured Loose observation', () => {
    const result = pipeline(toyTarget(), { title: 'Bumblebee MOC AFA80', itemDetails: { packagingType: 'Loose' } });
    expect(field(result, 'packagingType').status).toBe('different');
    expect(result.scoring.awards?.some(award => award.field === 'packagingType')).toBe(false);
  });

  it('awards the existing semantic Complete boolean MATCH from structured true', () => {
    const result = pipeline(toyTarget(), { title: 'Bumblebee', itemDetails: { complete: true } });
    expect(field(result, 'complete')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 10, structured: true } });
    accounting(result);
  });

  it.each(['Speak and Spell', 'Spell and Speak'])('awards a normalized toy name MATCH using the actual title witness: %s', candidateTitle => {
    const metadata = toyTarget('electronic_toy', { toyName: 'Speak & Spell' });
    const result = pipeline(metadata, { title: candidateTitle });
    expect(field(result, 'toyName')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 25, titleDerived: true } });
    expect(result.scoring.awards?.filter(award => award.field === 'toyName')).toEqual([expect.objectContaining({ source: 'title', awardedPoints: 25, evidence: [{ field: 'toyName', source: 'title', value: candidateTitle }] })]);
    accounting(result);
  });

  it('never awards informational Quantity or Certification Number, or graded IsGraded0', () => {
    const result = pipeline(toyTarget('action_figure', { quantity: 1, certificationNumber: '16209038' }), { title, itemDetails: { quantity: 1, certificationNumber: '16209038', isGraded: 'Yes' } });
    for (const key of ['quantity', 'certificationNumber', 'isGraded']) expect(field(result, key).rankingContribution).toMatchObject({ potentialPoints: 0, awardedPoints: 0 });
    accounting(result);
  });

  it('refreshes stale toy scoring from raw evidence without altering rank, review, proof or valuation decisions', () => {
    const metadata = toyTarget();
    const stale = { title, itemDetails: { grade: '80', certificationCompany: 'AFA' }, metadataMatchScore: 75, metadataMatchReasons: ['toyNameCharacter'], metadataUnknownFields: ['year'], metadataScoreAwards: [], metadataFieldComparisons: [{ fieldKey: 'year', status: 'match', rankingContribution: { awardedPoints: 0 } }], metadataMatchRank: 3, visualReviewStatus: 'not_reviewed', evidenceDisposition: 'context_only', sourceEvidence: { sentinel: 'unchanged' }, valuationUse: { use: { code: 'REVIEW_REQUIRED' } } };
    const before = JSON.stringify(stale);
    const result = withMetadataFieldComparisons(metadata, stale as unknown as VisualSourceCandidate); // Controlled legacy incomplete comparison shape.
    expect(result.metadataMatchScore).toBe(90);
    expect(result.metadataScoreAwards?.filter(award => award.field === 'year')).toHaveLength(1);
    for (const key of ['metadataMatchRank', 'visualReviewStatus', 'evidenceDisposition', 'sourceEvidence', 'valuationUse'] as const) expect(result[key]).toEqual(stale[key]);
    expect(JSON.stringify(stale)).toBe(before);
    expect(withMetadataFieldComparisons(metadata, result)).toEqual(result);
  });

  it('ignores a fabricated transported match or award when raw evidence does not support it', () => {
    const metadata = toyTarget();
    const fabricated = { title: 'Unrelated collectible', metadataMatchScore: 100, metadataScoreAwards: [{ field: 'year', awardedPoints: 5, source: 'title', evidence: [{ field: 'year', source: 'title', value: '1985' }] }], metadataFieldComparisons: [{ fieldKey: 'year', targetValue: '1985', titleDerivedValue: '1985', status: 'match' }] };
    const result = withMetadataFieldComparisons(metadata, fabricated as unknown as VisualSourceCandidate); // Controlled fabricated legacy packet.
    expect(result.metadataMatchScore).toBe(0);
    expect(result.metadataScoreAwards).toEqual([]);
    expect(result.metadataFieldComparisons.find(row => row.fieldKey === 'year')?.rankingContribution?.awardedPoints).toBe(0);
  });

  it('keeps direct comparison building non-authoritative rather than manufacturing scores', () => {
    const candidate = { title };
    const rows = buildMetadataFieldComparisons(toyTarget(), candidate);
    expect(rows.find(row => row.fieldKey === 'year')?.rankingContribution?.awardedPoints).toBe(0);
    expect(candidate).not.toHaveProperty('metadataScoreAwards');
  });
});
