import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { assessSoldCompsPreVisionCandidates } from './testAIRouter';
import { annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons,
  buildVisualTargetMetadata, filterVisualSourceCandidates, prepareUniversalVisualCandidates,
  stampsSingleVisualScore } from './testAiVisualSourceFilter';

const reportedTitle = 'US Scott 582 Fine - Very Fine Mint Never Hinged, Perforated 10, SCV $13.00';
const core = { country: 'United States', scottNumber: '582', year: '1925', denomination: '1.5c',
  mintOrUsed: 'Unused', hinged: 'Never Hinged', gum: 'Original Gum', watermark: 'no' };
function targetFor(perforation: string = 'yes', state = 'Yes', itemType = 'single_stamp', alias = 'perforation') {
  return buildVisualTargetMetadata({ title: 'US Scott #582 1925 1.5c', category: 'stamps', itemType, isGraded: state,
    certificationCompany: state === 'Yes' ? 'PSE' : undefined,
    fullItemDetails: { ...core, isGraded: state, [alias]: perforation } });
}
const target = targetFor();
const candidate = { title: reportedTitle, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking',
  price: 8.99, currency: 'USD' };
function projection(listing: Record<string, any>, metadata = target) {
  const scored = annotatePreVisualComparableScores([listing], metadata)[0];
  return { ...scored, metadataFieldComparisons: buildMetadataFieldComparisons(metadata, scored) };
}

describe('Stamp perforation is scored diagnostic evidence, never a hard exclusion', () => {
  it('removes the reported yes-versus-Perforated title-only exclusion without changing score 63', () => {
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(findMaterialMetadataConflicts(target, candidate).some(conflict => /perf/i.test(conflict.field))).toBe(false);
    const row = projection(candidate);
    expect(row.metadataMatchScore).toBe(63);
    expect(row.metadataFieldComparisons.find(field => field.fieldKey === 'perforation')?.rankingContribution)
      .toMatchObject({ awardedPoints: 0, potentialPoints: 5 });
    expect(row.metadataFieldComparisons.reduce((sum, field) => sum + (field.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
  });
  it('passes the actual sold-comps outer metadata gate with a structured perforation-only difference', () => {
    const result = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: targetFor('12'),
      targetIsGraded: true, listings: [{ ...candidate, perforation: '13' }] });
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toHaveLength(1);
    expect(result.eligible[0].metadataFieldComparisons.find((field: any) => field.fieldKey === 'perforation'))
      .toMatchObject({ status: 'different', rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
  });
  it.each(['Perforated', '10', '12.5', '12 x 12.5', 'Imperforate', 'Imperf', 'Unknown'])('allows structured candidate perforation %s to proceed', value => {
    const listing = { ...candidate, perforation: value };
    expect(findMaterialMetadataConflicts(target, listing).some(conflict => /perf/i.test(conflict.field))).toBe(false);
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
    expect([...prepareUniversalVisualCandidates([listing], target).contextReasons.values()].join(' ')).not.toMatch(/perforation/i);
  });
  it.each(['direct', 'details', 'aspects'])('does not resurrect a perforation blocker through %s metadata', wrapper => {
    const fields = { perforation: '13' };
    const listing = { ...candidate, ...(wrapper === 'direct' ? fields : wrapper === 'details'
      ? { itemDetails: JSON.stringify(fields) } : { rawMetadata: { aspects: { Perforation: ['13'] } } }) };
    expect(findMaterialMetadataConflicts(targetFor('12'), listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], targetFor('12'))).toEqual([]);
  });
  it.each(['perforation', 'perf'])('ignores %s as a target or candidate hard-conflict alias', alias => {
    const listing = { ...candidate, [alias]: '13' };
    const metadata = targetFor('12', 'Yes', 'single_stamp', alias);
    expect(findMaterialMetadataConflicts(metadata, listing).some(conflict => /perf/i.test(conflict.field))).toBe(false);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
  });
  it('preserves all 5 perforation points for matching evidence and 0 for mismatching evidence', () => {
    const metadata = targetFor('12');
    const matching = stampsSingleVisualScore({ ...candidate, perforation: '12' }, metadata);
    const different = stampsSingleVisualScore({ ...candidate, perforation: '13' }, metadata);
    expect(matching.awards.find(award => award.field === 'perforation')?.awardedPoints).toBe(5);
    expect(different.awards.some(award => award.field === 'perforation')).toBe(false);
    expect(matching.score - different.score).toBe(5);
    expect(buildDeclaredIdentityReviews([{ ...candidate, perforation: '13' }], metadata)).toEqual([]);
  });
  it('retains DIFFERENT in the actual comparison table without treating it as an identity veto', () => {
    const row = projection({ ...candidate, perforation: '13' }, targetFor('12'));
    expect(row.metadataFieldComparisons.find(field => field.fieldKey === 'perforation'))
      .toMatchObject({ targetValue: '12', candidateValue: '13', status: 'different', rankingContribution: { awardedPoints: 0, potentialPoints: 5 } });
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
    const rendered = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(match => match[1]).find(value => value.includes('Perforation'))!;
    expect(rendered).toContain('different');
    expect(buildDeclaredIdentityReviews([row], targetFor('12'))).toEqual([]);
  });
  it.each(['ebay_active', 'hipstamp', 'mercari_active'])('does not let a perforation difference block compatible %s current context', sourceId => {
    const metadata = targetFor('12', 'No');
    const row = projection({ ...candidate, sourceId, perforation: '13', isGraded: 'No' }, metadata);
    const active: any = { ...row, visualReviewStatus: 'match', evidenceDisposition: 'context_only',
      visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
        identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] } };
    expect(buildDeclaredIdentityReviews([row], metadata)).toEqual([]);
    expect(candidateFinalDecision(active).code).toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices([active])).toEqual({ count: 1, low: 8.99, high: 8.99, average: 8.99 });
  });
  it('does not exempt Stamp sets from other checks but treats their perforation as non-blocking too', () => {
    const metadata = buildVisualTargetMetadata({ title: 'US Stamp Set', category: 'stamps', itemType: 'stamp_set___sheet',
      fullItemDetails: { country: 'United States', perforation: '12', mintOrUsed: 'Unused' } });
    const listing = { title: 'US Stamp Set Mint', perforation: '13' };
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
  });
  it('does not change generic conflicts for other categories', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Example', category: 'coins', itemType: 'single_coin',
      fullItemDetails: { perforation: '12' } });
    expect(findMaterialMetadataConflicts(metadata, { title: 'Example', perforation: '13' })).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'perforation' }),
    ]));
  });
  it.each([
    { title: 'US Scott #583 1.5c Mint Never Hinged Perforated 13' },
    { title: 'US Scott #582 1.5c Used Never Hinged Perforated 13' },
    { title: 'US Scott #582 1.5c Mint Hinged Perforated 13' },
    { title: 'US Scott #582 2c Mint Never Hinged Perforated 13' },
    { title: reportedTitle, country: 'Canada' },
    { title: reportedTitle, isGraded: 'No' },
  ])('retains the genuine non-perforation exclusion for %j', listing => {
    const reviews = buildDeclaredIdentityReviews([{ ...listing, perforation: '13' }], target);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).not.toMatch(/perforation differs/i);
  });
  it('still requires appropriate grading and visual evidence for the reported graded target', () => {
    const row = projection({ ...candidate, perforation: '13' });
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    const decision = candidateFinalDecision({ ...row, visualReviewStatus: 'not_reviewed' });
    expect(decision.code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(decision.reason).toMatch(/grad/i);
    expect(decision.reason).not.toMatch(/perforation/i);
  });
  it('actually reaches visual dispatch with the reported perforation disagreement and preserves a match receipt', async () => {
    const metadata = targetFor('yes', 'No');
    const mock = vi.mocked(invokeLLM);
    mock.mockClear();
    mock.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      verdict: 'match', confidence: 'high', rationale: 'The Scott #582 stamp design and identifying features match.',
      visualEvidence: { identityMatches: true, artworkMatches: true } }] }) } }] } as never);
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active',
      targetMetadata: metadata, targetImageUrl: 'https://example.test/582-target.jpg',
      listings: [{ ...candidate, isGraded: 'No', imageUrl: 'https://example.test/582-candidate.jpg' }] });
    expect(mock).toHaveBeenCalledTimes(1);
    const authoritativeScore = stampsSingleVisualScore({ ...candidate, isGraded: 'No' }, metadata).score;
    expect(result.listings[0]).toMatchObject({ metadataMatchScore: authoritativeScore, visualReviewStatus: 'match',
      visualExecution: { state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } } });
    expect(result.listings[0].metadataScoreAwards?.some(award => award.field === 'perforation')).toBe(false);
    expect(candidateFinalDecision(result.listings[0]).code).toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices(result.listings)).toEqual({ count: 1, low: 8.99, high: 8.99, average: 8.99 });
  });
});
