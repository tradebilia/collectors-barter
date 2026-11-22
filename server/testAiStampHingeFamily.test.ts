import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'stamp-hinge-offline-key', appId: 'synthetic' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { normalizeStampHingeStatus } from '../shared/testAiStampStatus';
import { classifyStampFormat, stampFormatsCompatible } from './stampFormat';
import { assessComparableCategoryIdentity, type MarketSale } from './testAiComparableEngine';
import { filterHipstampListings } from './hipstampMarketData';
import { assessSoldCompsPreVisionCandidates, annotateSoldComparableCandidate, sealSoldCompsFinalVisualListings } from './testAIRouter';
import { annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons,
  buildVisualTargetMetadata, filterVisualSourceCandidates, stampsSingleVisualScore } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';

const variants = ['Hinged', 'H', 'MH', 'Lightly Hinged', 'LH', 'Heavily Hinged', 'HH', 'Hinge Remnant', 'HR', 'Previously Hinged'];
const unhinged = ['Never Hinged', 'NH', 'MNH', 'Mint Never Hinged', 'Unhinged'];
const baseDetails = { country: 'United States', scottNumber: '582', year: '1925', denomination: '1.5c',
  format: 'single_stamp', mintOrUsed: 'Unused', isGraded: 'No', hinged: 'Hinged' };
const targetImage = 'https://example.test/scott582-target.jpg';
const candidateImage = 'https://example.test/scott582-candidate.jpg';
function target(hinged = 'Hinged', extra = {}) {
  return { title: 'US Scott #582 1925 1.5c Unused', category: 'stamps', itemType: 'single_stamp',
    itemDetails: JSON.stringify({ ...baseDetails, hinged, ...extra }), approvalTargetImageReference: targetImage };
}
function metadata(hinged = 'Hinged', extra = {}) { return buildVisualTargetMetadata(target(hinged, extra)); }
function candidate(hinged = 'Lightly Hinged', extra: Record<string, any> = {}) {
  return { title: `US Scott #582 1925 1.5c Mint ${hinged}`, price: 19.99, currency: 'USD',
    sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', isGraded: 'No', imageUrl: candidateImage, ...extra };
}
const hingeReasons = (reviews: ReturnType<typeof buildDeclaredIdentityReviews>) => reviews.map(row => row.rationale).join(' ');
afterEach(() => { vi.clearAllMocks(); });

describe('Stamp hard-exclusion hinge families', () => {
  it.each(variants)('does not hard-exclude Hinged versus title %s', variant => {
    const listing = candidate(variant);
    expect(buildDeclaredIdentityReviews([listing], metadata())).toEqual([]);
    expect(assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata(), targetIsGraded: false, listings: [listing] }).excluded).toEqual([]);
  });
  it.each(variants)('does not hard-exclude structured %s through either hinge alias', variant => {
    for (const alias of ['hinged', 'hingeStatus']) {
      const listing = candidate('', { itemDetails: JSON.stringify({ [alias]: variant }) });
      expect(findMaterialMetadataConflicts(metadata(), listing)).toEqual([]);
      expect(buildDeclaredIdentityReviews([listing], metadata())).toEqual([]);
    }
  });
  it.each(variants)('supports reverse target %s versus candidate Hinged', variant => {
    expect(buildDeclaredIdentityReviews([candidate('Hinged')], metadata(variant))).toEqual([]);
    expect(findMaterialMetadataConflicts(metadata(variant), candidate('', { hingeStatus: 'Hinged' }))).toEqual([]);
  });
  it.each(unhinged)('keeps known Hinged versus %s excluded in both directions', variant => {
    expect(hingeReasons(buildDeclaredIdentityReviews([candidate(variant)], metadata()))).toMatch(/hinge|unhinged/i);
    expect(hingeReasons(buildDeclaredIdentityReviews([candidate('Hinge Remnant')], metadata(variant)))).toMatch(/hinge|unhinged/i);
    expect(findMaterialMetadataConflicts(metadata(), candidate('', { hingeStatus: variant }))).toHaveLength(1);
  });
  it.each(['Unknown', 'Not Applicable', 'N/A', 'Mint', '', 'Unspecified'])('does not invent a hinge conflict from %s', unknown => {
    expect(buildDeclaredIdentityReviews([candidate(unknown)], metadata())).toEqual([]);
    expect(findMaterialMetadataConflicts(metadata(), candidate('', { hingeStatus: unknown }))).toEqual([]);
    expect(buildDeclaredIdentityReviews([candidate('Lightly Hinged')], metadata(unknown))).toEqual([]);
  });
  it.each(['lightly hinged', 'LIGHTLY HINGED', 'lH', 'hH', 'hR'])('supports case variants %s', variant => {
    expect(buildDeclaredIdentityReviews([candidate(variant)], metadata())).toEqual([]);
    expect(findMaterialMetadataConflicts(metadata(), candidate('', { hinged: variant }))).toEqual([]);
  });
  it.each([
    { hinged: 'Hinged', hingeStatus: 'Never Hinged' },
    { hinged: 'Lightly Hinged', hingeStatus: 'NH' },
    { aspects: [{ name: 'Hinged', value: 'Hinged' }, { name: 'Hinge Status', values: ['NH'] }] },
    { itemDetails: JSON.stringify({ hinged: 'Lightly Hinged', hingeStatus: 'MNH' }) },
  ])('keeps contradictory opposite-family structured observations authoritative: %j', raw => {
    // Keep the existing primary `hinged` alias authoritative, including when a
    // secondary alias happens to agree with this never-hinged target.
    expect(findMaterialMetadataConflicts(metadata('Never Hinged'), candidate('', raw)).some(row => /hinge/i.test(row.field))).toBe(true);
    // The actual sold adapter projects its parsed details onto the candidate;
    // the router replaces itemDetails with that provider-specific projection.
    const projectedRaw = typeof raw.itemDetails === 'string' ? { ...raw, ...JSON.parse(raw.itemDetails) } : raw;
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata('Never Hinged'), targetIsGraded: false, listings: [candidate('', projectedRaw)] });
    expect(outer.excluded).toHaveLength(1);
  });
  it.each(['Lightly Hinged', 'Heavily Hinged', 'Hinge Remnant'])('preserves detailed label and exact 3-point score for %s', variant => {
    expect(normalizeStampHingeStatus(variant)).not.toBe('hinged');
    const listing = candidate(variant, { hinged: variant });
    const annotated = annotatePreVisualComparableScores([listing], metadata())[0];
    const rows = buildMetadataFieldComparisons(metadata(), annotated);
    const hinge = rows.filter(row => /^(hinged|hingeStatus)$/.test(row.fieldKey ?? ''));
    expect(hinge).toHaveLength(1);
    expect(hinge[0]).toMatchObject({ targetValue: 'Hinged', candidateValue: variant, status: 'different',
      rankingContribution: { awardedPoints: 0, potentialPoints: 3 } });
    expect(rows.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    expect(stampsSingleVisualScore(listing, metadata()).matched).not.toContain('hingeStatus');
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: { ...annotated, metadataFieldComparisons: rows } }));
    expect(html).toContain(variant);
    expect(html).toContain('Hinged');
    expect(stampsSingleVisualScore(candidate('Hinged'), metadata()).score - stampsSingleVisualScore(listing, metadata()).score).toBe(3);
  });
  it('still awards exactly 3 hinge points for a precise detailed match', () => {
    const scored = stampsSingleVisualScore(candidate('Lightly Hinged'), metadata('Lightly Hinged'));
    expect(scored.awards.find(row => row.field === 'hingeStatus')?.awardedPoints).toBe(3);
  });
  it.each(['Hinged', 'Lightly Hinged', 'Heavily Hinged', 'Hinge Remnant', 'LH', 'HH', 'HR'])('keeps a same-form block with %s compatible with a hinged block', variant => {
    const hard = { hardExclusion: true };
    const a = classifyStampFormat({ title: 'US Hinged Block' }, hard);
    const b = classifyStampFormat({ title: `US ${variant} Block` }, hard);
    expect(stampFormatsCompatible(a, b, hard)).toBe(true);
    expect(stampFormatsCompatible(b, a, hard)).toBe(true);
    expect(stampFormatsCompatible(classifyStampFormat({ title: 'US Never Hinged Block' }, hard), b, hard)).toBe(false);
  });
  it('unknown hinge evidence on the same block is not a known hinge-family contradiction', () => {
    const hard = { hardExclusion: true };
    const generic = classifyStampFormat({ title: 'US Block' }, hard);
    for (const title of ['US Hinged Block', 'US Never Hinged Block']) {
      const specific = classifyStampFormat({ title }, hard);
      expect(stampFormatsCompatible(specific, generic, hard)).toBe(true);
      expect(stampFormatsCompatible(generic, specific, hard)).toBe(true);
    }
  });
  it.each(['LH', 'HH', 'HR', 'Previously Hinged'])('does not create comparable hard conflicts for the hinged family %s', variant => {
    const t = target();
    expect(assessComparableCategoryIdentity(t, baseDetails, candidate(variant).title, null).conflicts).toEqual([]);
  });
  it.each([{ country: 'Canada' }, { denomination: '2c' }, { mintOrUsed: 'Used' }, { scottNumber: '583' }])('preserves unrelated explicit conflicts %j', different => {
    expect(buildDeclaredIdentityReviews([candidate('Lightly Hinged', different)], metadata())).toHaveLength(1);
  });
  it('does not relax non-Stamp explicit hinge metadata differences', () => {
    const nonStamp = 'title=Example; category=coins; itemType=coin; fullItemDetails={"hinged":"Hinged"}';
    expect(findMaterialMetadataConflicts(nonStamp, { title: 'Example', hinged: 'Lightly Hinged' })).toHaveLength(1);
  });
  it.each(['NH', 'Never Hinged', 'MNH'])('honors primary %s over a secondary Hinged alias with no hinge-bearing title', primary => {
    const listing = candidate('', { itemDetails: JSON.stringify({ hinged: primary, hingeStatus: 'Hinged' }) });
    expect(findMaterialMetadataConflicts(metadata(primary), listing)).toEqual([]);
    expect(buildDeclaredIdentityReviews([listing], metadata(primary))).toEqual([]);
  });
  it('does not leak hard-mode alias recognition or missing-hinge acceptance into default format scoring/query behavior', () => {
    expect(classifyStampFormat({ title: 'US LH Block' })).toMatchObject({ key: 'block', queryTerms: ['stamp block'] });
    expect(classifyStampFormat({ title: 'US LH Block' }, { hardExclusion: true }).key).toBe('hinged_block');
    const hinged = classifyStampFormat({ title: 'US Hinged Block' });
    const unknown = classifyStampFormat({ title: 'US Block' });
    expect(stampFormatsCompatible(hinged, unknown)).toBe(false);
    expect(stampFormatsCompatible(hinged, unknown, { hardExclusion: true })).toBe(true);
  });
  it.each(['LH', 'HH', 'HR', 'Lightly Hinged', 'Hinge Remnant', ''])('applies the hinge-only policy to the independent HIPStamp block prefilter: %s', variant => {
    const block = { ...target('Hinged', { format: 'block' }), title: 'US Scott #582 1925 1.5c Mint Block', itemType: 'stamp_set' };
    const listing = { id: 'synthetic', title: `US Scott #582 1925 1.5c Mint ${variant} Block`, price: 19.99, currency: 'USD', country: 'United States', catalogNumber: '582' };
    expect(filterHipstampListings([listing], block)).toHaveLength(1);
    expect(filterHipstampListings([{ ...listing, title: 'US Scott #582 1925 1.5c Mint NH Block' }], block)).toHaveLength(0);
    expect(filterHipstampListings([{ ...listing, country: 'Canada' }], block)).toHaveLength(0);
    expect(filterHipstampListings([{ ...listing, catalogNumber: '583' }], block)).toHaveLength(0);
    const identity = assessComparableCategoryIdentity(block, { ...baseDetails, format: 'block' }, listing.title, null);
    expect(identity.conflicts).toEqual([]);
  });
});

describe('Actual outer gate to one deciding visual and signed handoff', () => {
  function acceptVisual() {
    vi.mocked(invokeLLM).mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Scott582 design matches the target.',
      visualEvidence: { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false },
    }] }) } }] } as never);
  }
  it.each(['ebay_active', 'hipstamp', 'mercari'])('allows Hinged versus Lightly Hinged to actual %s current-context cards without a second visual', async sourceId => {
    const t = metadata();
    const listing = candidate('Lightly Hinged', { sourceId, hingeStatus: 'Lightly Hinged' });
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: t, targetIsGraded: false, listings: [listing] });
    expect(outer.excluded).toEqual([]);
    expect(outer.eligible).toHaveLength(1);
    acceptVisual();
    const visual = await filterVisualSourceCandidates({ sourceRole: sourceId === 'ebay_active' ? 'ebay' : 'marketplace',
      sourceLabel: sourceId, targetMetadata: t, reviewBudgetRole: 'context', targetImageUrl: targetImage, listings: outer.eligible });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(visual.listings).toHaveLength(1);
    expect(visual.listings[0].visualExecution).toMatchObject({ state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } });
    const row = visual.listings[0];
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 19.99, high: 19.99, average: 19.99 });
    expect(summarizeUsedValuationPrices([row]).count).toBe(0);
    expect(buildMetadataFieldComparisons(t, row).find(r => r.fieldKey === 'hingeStatus')?.status).toBe('different');
  });
  it('issues the actual signed final-v2 approval after the single visual, preserving raw detail and target binding', async () => {
    const a = target();
    const t = metadata();
    const listing = candidate('Lightly Hinged', { sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay',
      saleId: '176582000001', url: 'https://www.ebay.com/itm/176582000001', saleStatus: 'completed', priceBasis: 'sold',
      completedStatusBasis: 'Sold-Comps completed-sale endpoint', date: new Date().toISOString(), hingeStatus: 'Lightly Hinged' });
    const original = JSON.stringify(listing);
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: t, targetIsGraded: false, listings: [listing] });
    expect(outer.excluded).toEqual([]);
    acceptVisual();
    const visual = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Sold-Comps', targetMetadata: t,
      reviewBudgetRole: 'sold_source', targetImageUrl: targetImage, listings: outer.eligible });
    const annotated = visual.listings.map(row => annotateSoldComparableCandidate(row, { category: 'stamps', targetItemType: 'single_stamp',
      certificationCompany: '', targetGrade: null, targetNumber: '582', targetPlayer: null, targetMetadata: t, visualReviewRequired: true }));
    const sealed = sealSoldCompsFinalVisualListings(annotated as MarketSale[], { target: a, reviewedTarget: a, targetMetadata: t,
      targetImageReference: targetImage, expectedImageReference: targetImage, acquiredAt: new Date(), query: a.title, signingKey: 'stamp-hinge-offline-key' });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(sealed[0].identityApproval?.policyVersion).toBe('visual-acceptance-final-v2');
    const verified = verifyCanonicalObservation(sealed[0], { signingKey: 'stamp-hinge-offline-key' });
    expect(verified.verified).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, a)).not.toBeNull();
    expect(JSON.stringify(listing)).toBe(original);
    expect(sealed[0].title).toBe(listing.title);
    expect(verifyCanonicalObservation({ ...sealed[0], provenanceToken: sealed[0].provenanceToken + 'tampered' }, { signingKey: 'stamp-hinge-offline-key' }).verified).toBe(false);
    expect(getVerifiedIdentityApproval(verified.sale, target('Never Hinged'))).toBeNull();
    expect(getVerifiedIdentityApproval(verified.sale, target('Lightly Hinged'))).toBeNull();
    expect(getVerifiedIdentityApproval(verified.sale, a, 'https://example.test/wrong-target.jpg')).toBeNull();
  });
  it('stops a genuine opposite-family conflict before any visual invocation', async () => {
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active', targetMetadata: metadata(),
      reviewBudgetRole: 'context', targetImageUrl: targetImage, listings: [candidate('Never Hinged')] });
    expect(result.listings).toEqual([]);
    expect(invokeLLM).not.toHaveBeenCalled();
  });
});
