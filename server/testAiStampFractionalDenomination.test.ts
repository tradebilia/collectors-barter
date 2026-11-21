import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { normalizeStampDenomination, stampDenominationFromTitle, stampDenominationsEquivalent } from '../shared/testAiStampDenomination';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { assessSoldCompsPreVisionCandidates } from './testAIRouter';
import { assessComparableCategoryIdentity } from './testAiComparableEngine';
import { annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons,
  buildVisualTargetMetadata, filterVisualSourceCandidates, stampsSingleVisualScore } from './testAiVisualSourceFilter';

const details = { country: 'United States', scottNumber: '582', year: '1925', denomination: '1.5c',
  mintOrUsed: 'Unused', hinged: 'Never Hinged', gum: 'Original Gum', isGraded: 'No' };
function targetFor(denomination = '1.5c') {
  return buildVisualTargetMetadata({ title: 'US Scott #582 1925 1.5c', category: 'stamps', itemType: 'single_stamp',
    fullItemDetails: { ...details, denomination } });
}
const target = targetFor();
const candidate = { title: 'US 1925 Scott #582 Mint Never Hinged 1 1/2 Cents', sourceId: 'ebay_active',
  price: 17, currency: 'USD', saleStatus: 'active', priceBasis: 'asking', isGraded: 'No' };
function projected(listing: Record<string, any> = candidate, metadata = target) {
  const row = annotatePreVisualComparableScores([listing], metadata)[0];
  return { ...row, metadataFieldComparisons: buildMetadataFieldComparisons(metadata, row) };
}
function denominationRow(listing = projected()) {
  return listing.metadataFieldComparisons.find(row => row.fieldKey === 'denomination')!;
}

describe('Fractional Stamp denomination normalization', () => {
  it.each(['1 1/2 cents', '1 1/2 Cents', '1 1/2c', '1-1/2 cents', '1 1 / 2 ¢', '1½c', '1 ½ cents',
    '3/2 cents', '1 1⁄2 cents', '1.50c'])('normalizes %s to the same 1.5-cent value', value => {
    expect(normalizeStampDenomination(value)).toBe('cent:1.5');
    expect(stampDenominationsEquivalent('1.5c', value)).toBe(true);
    expect(stampDenominationsEquivalent(value, '1.5c')).toBe(true);
    expect(stampDenominationFromTitle(`US Scott #582 ${value}`)).toBe('cent:1.5');
  });
  it.each([
    ['½ cent', 'cent:0.5'], ['1/2 cents', 'cent:0.5'], ['2 1/2c', 'cent:2.5'],
    ['1¼c', 'cent:1.25'], ['¾c', 'cent:0.75'], ['1⅛c', 'cent:1.125'],
    ['1 1/2 dollars', 'dollar:1.5'], ['$1 1/2', 'dollar:1.5'], ['1½ USD', 'dollar:1.5'],
    ['1 1/2 pence', 'pence:1.5'], ['£1½', 'pound:1.5'],
  ])('preserves the unit and complete value of %s', (value, normalized) => {
    expect(normalizeStampDenomination(value)).toBe(normalized);
    expect(stampDenominationFromTitle(`Stamp ${value}`)).toBe(normalized);
  });
  it.each(['1 1/2 dollars', '1 1/2 pence', '2 1/2 cents', '1/2 cents'])('does not equate 1.5c with %s', value => {
    expect(stampDenominationsEquivalent('1.5c', value)).toBe(false);
  });
  it.each(['1 1/0c', '1/0c', '1 2/2c', '1 3/2c', '1 / / 2c', '1/2.5c', '1.5 1/2c', '1 1/-2c', '1 1/2/3c',
    '1,000 1/2c', '11000 1/2c', '1 ½ ½c', '1 ¼ ½ cents', '1 1/2 1/2c', '1 ½ 1/2 cents',
    '½ ½c'])('does not parse malformed/implausible %s or its numeric tail', value => {
    expect(normalizeStampDenomination(value)).toBe('');
    expect(stampDenominationFromTitle(`US Scott #582 ${value}`)).toBe('');
  });
  it.each(['1 ½ ½c', '1 ¼ ½ cents', '1 1/2 1/2c', '1 ½ 1/2 cents'])('preserves independent real face evidence after malformed %s', value => {
    const title = `US 1925 Scott #582 Mint Never Hinged ${value} 1.5c`;
    expect(stampDenominationFromTitle(title)).toBe('cent:1.5');
    expect(buildDeclaredIdentityReviews([{ ...candidate, title }], target)).toEqual([]);
    expect(denominationRow(projected({ ...candidate, title }))).toMatchObject({ status: 'match',
      rankingContribution: { awardedPoints: 10 } });
  });
  it.each(['1 1/2', '09/13', 'PSE (09/13)', '1/2', 'Scott #582'])('does not treat unitless %s as fractional denomination evidence', value => {
    expect(normalizeStampDenomination(value)).toBe('');
    expect(stampDenominationFromTitle(`US ${value}`)).toBe('');
  });
  it.each(['CV 1 1/2 cents', 'SCV 1½c', 'Catalogue Value 1 1/2 cents', '1 1/2 cents SCV', 'SCV $10 1/2'])('keeps catalog-price rejection for %s', annotation => {
    expect(stampDenominationFromTitle(`US Scott #582 ${annotation}`)).toBe('');
    expect(stampDenominationFromTitle(`US Scott #582 ${annotation} 1.5c`)).toBe('cent:1.5');
  });
  it('retains the U.S. dollar-title ceiling and international policy for fractional values', () => {
    expect(stampDenominationFromTitle('US Scott #582 $10 1/2')).toBe('');
    expect(stampDenominationFromTitle('Canada Scott #582 $10 1/2')).toBe('dollar:10.5');
    expect(normalizeStampDenomination('$10 1/2')).toBe('dollar:10.5');
  });
  it('keeps PSE certificate date noise separate from actual fractional face evidence', () => {
    const listing = { ...candidate, title: 'US 1925 Scott #582 Mint Never Hinged PSE (09/13) 1 1/2 cents' };
    expect(stampDenominationFromTitle(listing.title)).toBe('cent:1.5');
    expect(buildDeclaredIdentityReviews([listing], target).some(value => /denomination differs/i.test(value.rationale))).toBe(false);
    expect(denominationRow(projected(listing)).titleDerivedValue).toBe('1 1/2 cents (detected in title)');
  });
  it.each([25, 50])('rejects %s repeated malformed fractions without exponential parsing', count => {
    const noise = `1 ${'½ '.repeat(count)}x`;
    const start = performance.now();
    expect(normalizeStampDenomination(noise)).toBe('');
    expect(stampDenominationFromTitle(`US Scott #582 ${noise}`)).toBe('');
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it.each([25, 50])('rejects %s tight multi-digit slash repetitions without backtracking or tail evidence', count => {
    const noise = `1/${'222/'.repeat(count)}2x`;
    const start = performance.now();
    expect(normalizeStampDenomination(noise)).toBe('');
    expect(stampDenominationFromTitle(`US Scott #582 ${noise}`)).toBe('');
    expect(stampDenominationFromTitle(`US Scott #582 ${noise} 1.5c`)).toBe('cent:1.5');
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it('does not expose a fractional tail attached to a Scott identifier', () => {
    const title = 'US Scott #582½c';
    expect(stampDenominationFromTitle(title)).toBe('');
    expect(stampDenominationFromTitle(`${title} 1.5c`)).toBe('cent:1.5');
    const row = { ...candidate, title: `${title} 1.5c Mint Never Hinged` };
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
    expect(denominationRow(projected(row))).toMatchObject({ status: 'match', titleDerivedValue: '1.5c (detected in title)' });
  });
  it('preserves existing decimal face evidence directly after the word Scott', () => {
    expect(stampDenominationFromTitle('US Scott 1.5c')).toBe('cent:1.5');
  });
  it.each([
    ['Scott 1c', 'cent:1'], ['Scott 2c', 'cent:2'], ['Scott 10c', 'cent:10'], ['Scott 1 cent', 'cent:1'],
    ['Scott 1 pence', 'pence:1'], ['Scott 1 dollar', 'dollar:1'],
  ])('preserves whole denomination evidence directly after %s', (wording, normalized) => {
    expect(stampDenominationFromTitle(`US ${wording} Mint`)).toBe(normalized);
  });
  it('preserves the existing bare-catalog price guard instead of treating its amount as face evidence', () => {
    expect(stampDenominationFromTitle('US catalog 1c Mint')).toBe('');
    expect(stampDenominationFromTitle('US catalog 1c Mint 1.5c')).toBe('cent:1.5');
  });
  it.each(['1 1/2c', '1 ½c'])('does not lose the whole-number part of Scott %s', value => {
    const title = `US Scott ${value} Mint Never Hinged`;
    const metadata = buildVisualTargetMetadata({ title: 'US Stamp', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { country: 'United States', denomination: '1.5c', mintOrUsed: 'Unused', hinged: 'Never Hinged' } });
    expect(stampDenominationFromTitle(title)).toBe('cent:1.5');
    expect(buildDeclaredIdentityReviews([{ title }], metadata)).toEqual([]);
    expect(denominationRow(projected({ title }, metadata))).toMatchObject({ status: 'match',
      rankingContribution: { awardedPoints: 10 } });
  });
});

describe('Fractional Stamp denomination pipeline', () => {
  it('removes only the reported structured denomination disagreement from the exact block-listing fixture', () => {
    const listing = { ...candidate, title: 'US 1925 Scott 582 Mint Never Hinged Block of 4 President Harding perf 10 SCV $52',
      denomination: '1 1/2 Cents' };
    expect(findMaterialMetadataConflicts(target, listing).filter(value => /denomination/i.test(value.field))).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], target).some(value => /denomination differs/i.test(value.rationale))).toBe(false);
    expect(denominationRow(projected(listing))).toMatchObject({ candidateValue: '1 1/2 Cents', status: 'match',
      rankingContribution: { awardedPoints: 10, potentialPoints: 10 } });
  });
  it('awards the existing 10 points without changing the 100-point model or raw title evidence', () => {
    const row = projected();
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(denominationRow(row)).toMatchObject({ targetValue: '1.5c', status: 'match', titleDerivedStatus: 'match',
      titleDerivedValue: '1 1/2 Cents (detected in title)', rankingContribution: { awardedPoints: 10, potentialPoints: 10, titleDerived: true } });
    expect(stampsSingleVisualScore(candidate, target).score).toBe(stampsSingleVisualScore({ ...candidate,
      title: candidate.title.replace('1 1/2 Cents', '1.5c') }, target).score);
    expect(row.metadataFieldComparisons.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: row }));
    const rendered = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(value => value[1]).find(value => value.includes('Denomination'))!;
    expect(rendered).toContain('1 1/2 Cents');
    expect(rendered).toContain('match');
    expect(rendered).not.toContain('different');
  });
  it.each(['direct', 'details', 'aspects', 'faceValue'])('recognizes fractional cents through %s structured evidence', wrapper => {
    const fields = { denomination: '1 1/2 Cents' };
    const listing = { ...candidate, title: 'US 1925 Scott #582 Mint Never Hinged SCV $52',
      ...(wrapper === 'direct' ? fields : wrapper === 'details' ? { itemDetails: JSON.stringify(fields) }
        : wrapper === 'aspects' ? { rawMetadata: { aspects: { Denomination: ['1 1/2 Cents'] } } }
          : { faceValue: '1 1/2 Cents' }) };
    expect(findMaterialMetadataConflicts(target, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
    expect(stampsSingleVisualScore(listing, target).awards.find(value => value.field === 'denomination')?.awardedPoints).toBe(10);
  });
  it.each(['1 1/2 Cents', '1½c', '1.50 cents'])('does not reintroduce a generic hard exclusion for legacy faceValue %s', value => {
    const metadata = buildVisualTargetMetadata({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { faceValue: '1.5c' } });
    const listing = { title: 'US Scott #582', faceValue: value };
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(stampsSingleVisualScore(listing, metadata).awards.find(award => award.field === 'denomination')?.awardedPoints).toBe(10);
  });
  it.each(['2 1/2 Cents', '1 1/2 dollars'])('keeps a true legacy faceValue conflict against %s', value => {
    const metadata = buildVisualTargetMetadata({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { faceValue: '1.5c' } });
    expect(findMaterialMetadataConflicts(metadata, { title: 'US Scott #582', faceValue: value }))
      .toEqual(expect.arrayContaining([expect.objectContaining({ field: 'faceValue' })]));
  });
  it('supports a fractional target against a decimal candidate', () => {
    const metadata = targetFor('1 1/2 cents');
    const listing = { ...candidate, denomination: '1.5c' };
    expect(findMaterialMetadataConflicts(metadata, listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(denominationRow(projected(listing, metadata)).status).toBe('match');
  });
  it('passes the real outer sold-comps gate without a fractional denomination hold', () => {
    const result = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: target,
      targetIsGraded: false, listings: [{ ...candidate, denomination: '1 1/2 Cents' }] });
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toHaveLength(1);
    expect(denominationRow(result.eligible[0]).rankingContribution?.awardedPoints).toBe(10);
  });
  it('recognizes the same fraction in final category identity diagnostics', () => {
    const identity = assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      details, candidate.title, null);
    expect(identity.conflicts).toEqual([]);
    expect(identity.confirmedFields).toContain('Denomination');
  });
  it.each(['2 1/2 cents', '1 1/2 dollars'])('retains genuine %s denomination disagreements in the actual outer gate', denomination => {
    const listing = { ...candidate, denomination };
    expect(findMaterialMetadataConflicts(target, listing).some(value => /denomination/i.test(value.field))).toBe(true);
    expect(buildDeclaredIdentityReviews([listing], target)[0]?.rationale).toMatch(/denomination differs/i);
    expect(denominationRow(projected(listing)).status).toBe('different');
    const result = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: target,
      targetIsGraded: false, listings: [listing] });
    expect(result.eligible).toEqual([]);
    expect(result.excluded).toHaveLength(1);
  });
  it('does not alter non-Stamp explicit denomination comparison', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Coin', category: 'coins', itemType: 'single_coin',
      fullItemDetails: { denomination: '1.5c' } });
    expect(findMaterialMetadataConflicts(metadata, { title: 'Coin', denomination: '1 1/2 cents' }).length).toBeGreaterThan(0);
  });
  it('runs the actual mocked visual executor and includes a compatible fractional-cent match in current context', async () => {
    const mock = vi.mocked(invokeLLM);
    mock.mockClear();
    mock.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      verdict: 'match', confidence: 'high', rationale: 'The Scott #582 stamp design and identifying features match.',
      visualEvidence: { identityMatches: true, artworkMatches: true } }] }) } }] } as never);
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active', targetMetadata: target,
      targetImageUrl: 'https://example.test/fraction-target.jpg', listings: [{ ...candidate, denomination: '1 1/2 Cents',
        imageUrl: 'https://example.test/fraction-candidate.jpg' }] });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(result.listings[0]).toMatchObject({ metadataMatchScore: stampsSingleVisualScore(candidate, target).score,
      visualReviewStatus: 'match', visualExecution: { state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } } });
    expect(candidateFinalDecision(result.listings[0]).code).toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices(result.listings)).toEqual({ count: 1, low: 17, high: 17, average: 17 });
  });
});

describe('Fractional Stamp source-evidence alignment', () => {
  function evidence(targetValue: string, sourceValue: string, category = 'stamps') {
    return normalizeTestAiEvidence({ title: 'Scott #582', category, itemDetails: { denomination: targetValue } }, [
      { id: 'stamp_reference', label: 'Stamp Reference', kind: 'reference', status: 'success', fields: { denomination: sourceValue } },
    ]);
  }
  it.each(['1 1/2 Cents', '1½c', '1.50 cents'])('aligns %s without manufacturing a material hold or sale authority', value => {
    const summary = evidence('1.5c', value);
    expect(summary.reviewFlags.filter(flag => flag.kind === 'material' && flag.field === 'Denomination')).toEqual([]);
    expect(summary.alignedSources[0]?.fields).toContain('Denomination');
    expect(summary.marketEvidence).toEqual([]);
  });
  it.each(['2 1/2 cents', '1 1/2 dollars', '1 1/2 pence'])('retains a real source-evidence denomination conflict for %s', value => {
    expect(evidence('1.5c', value).reviewFlags).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'material', field: 'Denomination' }),
    ]));
  });
  it('does not erase a different currency-symbol conflict through punctuation stripping', () => {
    expect(evidence('$1 1/2', '£1 1/2').reviewFlags).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'material', field: 'Denomination' }),
    ]));
  });
  it('retains non-Stamp source comparison behavior', () => {
    expect(evidence('1.5c', '1 1/2 cents', 'coins').reviewFlags).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'material', field: 'Denomination' }),
    ]));
  });
  it('does not manufacture a denomination observation when the source value is absent', () => {
    const summary = evidence('1.5c', '');
    expect(summary.reviewFlags.filter(flag => flag.field === 'Denomination')).toEqual([]);
    expect(summary.alignedSources).toEqual([]);
  });
});
