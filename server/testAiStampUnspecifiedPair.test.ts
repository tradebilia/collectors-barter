import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'stamp-unspecified-offline-key', appId: 'synthetic' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { attachedStampPairAssessment } from '../shared/testAiStampPair';
import { isExplicitMultiItemListing } from '../shared/testAiMarketplaceCandidate';
import { classifyStampFormat, stampFormatsCompatible } from './stampFormat';
import { filterHipstampListings } from './hipstampMarketData';
import { assessComparableCategoryIdentity, type MarketSale } from './testAiComparableEngine';
import { assessSoldCompsPreVisionCandidates, annotateSoldComparableCandidate, sealSoldCompsFinalVisualListings } from './testAIRouter';
import { annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons, buildVisualTargetMetadata,
  filterVisualSourceCandidates, isMultiItemLot, stampsSingleVisualScore } from './testAiVisualSourceFilter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';

const title = 'US Scott#392 1910 1c Franklin Coil VF/XF Used';
const details = { country: 'United States', scottNumber: '392', year: '1910', denomination: '1c', format: 'single_stamp',
  quantity: 2, stampsAttached: 'yes', mintOrUsed: 'Used', isGraded: 'No' };
const targetImage = 'https://example.test/scott392-target-pair.jpg';
const candidateImage = 'https://example.test/scott392-unspecified.jpg';
const target = (extra = {}) => ({ title, category: 'stamps', itemType: 'single_stamp', itemDetails: JSON.stringify({ ...details, ...extra }), approvalTargetImageReference: targetImage });
const metadata = (extra = {}) => buildVisualTargetMetadata(target(extra));
const listing = (extra: Record<string, any> = {}) => ({ title, price: 19.99, currency: 'USD', sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking',
  isGraded: 'No', imageUrl: candidateImage, ...extra });
function outer(item: Record<string, any>, extra = {}) {
  return assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata(extra), targetIsGraded: false, listings: [item] });
}
afterEach(() => vi.clearAllMocks());

describe('Unspecified candidate unit for an attached-two-stamp target', () => {
  it.each([
    {}, { itemType: 'single_stamp' }, { format: 'single_stamp' }, { itemDetails: { format: 'single_stamp' } },
    { title: `${title} Single Stamp` }, { title: `${title} NH` }, { quantity: 0 }, { quantity: 1 },
    { lotQuantity: 1 }, { itemCount: 2 }, { quantity: 2 }, { itemDetails: { quantity: 2 } },
    { itemDetails: { stampsAttached: 'yes' } }, { itemDetails: { quantity: 'Unknown', stampsAttached: 'Unknown' } },
    { itemDetails: { quantity: 'N/A', stampsAttached: 'N/A' } }, { itemDetails: { quantity: 'not specified' } },
    { itemDetails: { format: 'single' } }, { itemDetails: { format: 'single stamp' } },
    { title: `${title} 2 stamps` }, { title: `${title} 2 stamps attached` },
    { aspects: { 'Number of Stamps': ['2'] } }, { itemDetails: { quantity: 2, stampsAttached: 'Unknown' } },
    { itemDetails: { quantity: 'Unknown', stampsAttached: 'yes' } },
  ])('does not hard-exclude missing/partial candidate evidence %j', extra => {
    const item = listing(extra);
    expect(attachedStampPairAssessment(metadata(), item).conflict).toBeNull();
    expect(attachedStampPairAssessment(metadata(), item).compatible).toBe(false);
    expect(attachedStampPairAssessment(metadata(), item).eligibleForVisual).toBe(true);
    expect(isExplicitMultiItemListing(item, metadata())).toBe(false);
    expect(isMultiItemLot(item, metadata())).toBe(false);
    expect(buildDeclaredIdentityReviews([item], metadata())).toEqual([]);
    expect(outer(item).excluded).toEqual([]);
    expect(outer(item).eligible).toHaveLength(1);
  });
  it.each(['single', 'single_hinged', 'single_unhinged'])('only the hard format check allows unknown physical count for generic %s', key => {
    const profile = { key, label: 'Generic single-stamp category', queryTerms: [] } as any;
    const pair = classifyStampFormat(target());
    expect(pair.key).toBe('attached_pair');
    expect(stampFormatsCompatible(pair, profile, { hardExclusion: true })).toBe(true);
    expect(stampFormatsCompatible(pair, profile)).toBe(false);
    expect(stampFormatsCompatible(profile, pair, { hardExclusion: true })).toBe(false);
  });
  it.each([
    { title: `${title} 1 stamp` }, { title: `${title} one stamp` }, { title: `${title} 3 stamps` },
    { title: `${title} 2 stamps loose` }, { title: `${title} detached` }, { title: `${title} 2 pairs` },
    { title: `${title} Pair and one stamp` }, { title: `${title} lot of 2 stamps` }, { title: `${title} block of 4` },
    { title: `${title} strip of 3` }, { title: `${title} half pair` }, { itemDetails: { quantity: 1 } },
    { itemDetails: { quantity: 3 } }, { itemDetails: { stampsAttached: 'no' } }, { numberOfStamps: 1 },
    { lotQuantity: 2 }, { isPartial: true }, { saleForm: 'lot' }, { itemDetails: { quantity: '2.5' } },
  ])('keeps explicit contradiction blocked even without a normal Pair title: %j', extra => {
    const item = listing(extra);
    expect(attachedStampPairAssessment(metadata(), item).conflict).not.toBeNull();
    expect(attachedStampPairAssessment(metadata(), item).eligibleForVisual).toBe(false);
    expect(outer(item).excluded).toHaveLength(1);
  });
  it.each(['Pair', 'Coil Pair', 'Attached Pair'])('hard-excludes explicit candidate %s against target quantity one', word => {
    const item = listing({ title: `${title} ${word}` });
    expect(isExplicitMultiItemListing(item, metadata({ quantity: 1 }))).toBe(true);
    expect(buildDeclaredIdentityReviews([item], metadata({ quantity: 1 }))).toHaveLength(1);
    expect(outer(item, { quantity: 1 }).excluded).toHaveLength(1);
  });
  it('retains the supported Pair match rather than relaxing it into unknown evidence', () => {
    const item = listing({ title: `${title} Pair` });
    expect(attachedStampPairAssessment(metadata(), item).compatible).toBe(true);
    expect(stampsSingleVisualScore(item, metadata()).awards.find(a => a.field === 'format')?.awardedPoints).toBe(5);
    expect(outer(item).eligible).toHaveLength(1);
  });
  it('does not fabricate Pair/quantity/attachment matches or format points when candidate details are absent', () => {
    const item = listing();
    const scored = annotatePreVisualComparableScores([item], metadata())[0];
    const rows = buildMetadataFieldComparisons(metadata(), scored);
    for (const key of ['quantity', 'stampsAttached', 'format']) {
      expect(rows.find(r => r.fieldKey === key)).toMatchObject({ status: 'unknown', titleDerivedValue: 'Unknown', rankingContribution: { awardedPoints: 0 } });
    }
    expect(stampsSingleVisualScore(item, metadata()).awards.some(a => a.field === 'format')).toBe(false);
    expect(rows.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: { ...scored, metadataFieldComparisons: rows } }));
    expect(html).toContain('Unknown');
    expect(html).not.toContain('Pair (detected in title)');
  });
  it('keeps known hinge conflicts and other category identity conflicts independent', () => {
    expect(buildDeclaredIdentityReviews([listing({ title: `${title} NH` })], metadata({ hinged: 'Hinged' }))).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([listing({ country: 'Canada' })], metadata())).toHaveLength(1);
  });
  it.each([
    { stampsAttached: 'loose' }, { itemDetails: { quantity: 2, stampsAttached: 'detached' } },
    { rawMetadata: { quantity: 2, stampsAttached: 'separate' } },
    { aspects: { 'Stamps Attached?': ['not attached'] } },
  ])('preserves explicit non-Boolean unattached evidence %j', extra => {
    const item = listing(extra);
    expect(attachedStampPairAssessment(metadata(), item).conflict).toMatch(/Attached/i);
    expect(buildDeclaredIdentityReviews([item], metadata())).toHaveLength(1);
    expect(outer(item).excluded).toHaveLength(1);
  });
  it.each([
    ['Hinged', 'single_unhinged'], ['Never Hinged', 'single_hinged'], ['Hinged', 'single_stamp_MNH'],
    ['Never Hinged', 'single_lightly_hinged'], ['Never Hinged', 'single_heavily_hinged'], ['Never Hinged', 'single_stamp_HR'],
  ])('keeps explicit format-only opposite hinge evidence %s versus %s blocked', (hinged, format) => {
    const item = listing({ itemDetails: { format } });
    expect(buildDeclaredIdentityReviews([item], metadata({ hinged }))).toHaveLength(1);
    expect(outer(item, { hinged }).excluded).toHaveLength(1);
    const hip = { id: 'synthetic', title, format, price: 19.99, currency: 'USD' };
    expect(filterHipstampListings([hip], target({ hinged }))).toHaveLength(0);
  });
  it.each([
    { format: 'single_unhinged' },
    { stampFormat: 'single_unhinged' },
    { itemFormat: 'single_unhinged' },
    { itemDetails: JSON.stringify({ format: 'single_unhinged' }) },
    { fullItemDetails: { format: 'single_unhinged' } },
    { details: { stampFormat: 'single_unhinged' } },
    { structuredMetadata: { itemFormat: 'single_unhinged' } },
    { rawMetadata: { 'Stamp Format': 'single_unhinged' } },
    { aspects: { 'Item Format': ['single_unhinged'] } },
    { localizedAspects: [{ name: 'Format', values: ['single_unhinged'] }] },
  ])('preserves original format-only hinge evidence through the actual outer projection %j', extra => {
    const item = listing(extra);
    const original = JSON.stringify(item);
    expect(buildDeclaredIdentityReviews([item], metadata({ hinged: 'Hinged' }))).toHaveLength(1);
    expect(outer(item, { hinged: 'Hinged' }).excluded).toHaveLength(1);
    expect(JSON.stringify(item)).toBe(original);
  });
  it.each([
    { itemDetails: JSON.stringify({ format: 'single_hinged' }) },
    { rawMetadata: { stampFormat: 'single_hinged' } },
    { localizedAspects: [{ name: 'Item Format', values: ['single_hinged'] }] },
  ])('does not invent a hold from same-family original format evidence %j', extra => {
    expect(outer(listing(extra), { hinged: 'Lightly Hinged' }).excluded).toEqual([]);
  });
  it.each([
    ['Hinged', 'single_hinged'], ['Never Hinged', 'single_unhinged'], ['Unknown', 'single_unhinged'],
    ['Hinged', 'single_lightly_hinged'], ['Lightly Hinged', 'single_heavily_hinged'],
    ['Hinged', 'single_stamp_HR'], ['Hinged', 'raw_single_stamp_previously_hinged'], ['Unknown', 'single_lightly_hinged'],
  ])('keeps same-family or unknown-target format hinge evidence %s versus %s eligible', (hinged, format) => {
    const item = listing({ itemDetails: { format } });
    expect(buildDeclaredIdentityReviews([item], metadata({ hinged }))).toEqual([]);
    expect(outer(item, { hinged }).excluded).toEqual([]);
  });
  it.each(['postcard', 'cover', 'booklet', 'single_lightly_hinged_postcard', 'single_heavily_hinged_cover', 'single_stamp_strange_hinged_label'])('does not ignore explicitly unrelated provider format %s', format => {
    const item = listing({ itemDetails: { format } });
    expect(buildDeclaredIdentityReviews([item], metadata())).toHaveLength(1);
    expect(outer(item).excluded).toHaveLength(1);
  });
  it('does not relax generic Pair exclusion for unrelated categories', () => {
    expect(isExplicitMultiItemListing({ title: 'Example Pair' }, 'category=coins; itemType=coin')).toBe(true);
  });
  it('does not restore nested format fields into the existing non-Stamp outer projection', () => {
    const result = assessSoldCompsPreVisionCandidates({ category: 'music', targetIsGraded: false,
      targetMetadata: 'category=music; itemType=vinyl_record; fullItemDetails={"format":"Vinyl Record"}',
      listings: [{ title: 'Example', itemDetails: { format: 'CD' } }] });
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toHaveLength(1);
  });
  it('allows the independent HIPStamp prefilter to retain an unspecified stamp, but still rejects Pair against one', () => {
    const row = { id: 'synthetic', title, price: 19.99, currency: 'USD', country: 'United States', catalogNumber: '392' };
    expect(filterHipstampListings([row], target())).toHaveLength(1);
    expect(filterHipstampListings([{ ...row, title: `${title} Pair` }], target({ quantity: 1 }))).toHaveLength(0);
    expect(filterHipstampListings([{ ...row, country: 'Canada' }], target())).toHaveLength(0);
  });
  it('does not mistake HIPStamp quantity two without attachment evidence for a lot or proven Pair', () => {
    const row = { id: 'synthetic', title: `${title} Single Stamp`, quantity: 2, price: 19.99, currency: 'USD' };
    expect(filterHipstampListings([row], target())).toHaveLength(1);
    expect(attachedStampPairAssessment(target(), row)).toMatchObject({ compatible: false, eligibleForVisual: true });
  });
  it.each(['1 stamp', '4 stamps', 'loose stamps', 'detached stamps', 'sheet', 'strip of 3', 'partial pair'])('keeps HIPStamp explicit unit conflict %s excluded', suffix => {
    const row = { id: 'synthetic', title: `${title} ${suffix}`, price: 19.99, currency: 'USD' };
    expect(filterHipstampListings([row], target())).toHaveLength(0);
  });
  it('keeps comparable form metadata unconfirmed rather than a hard conflict', () => {
    const generic = listing({ title: `${title} Single Stamp` });
    const identity = assessComparableCategoryIdentity(target(), details, generic.title, null);
    expect(identity.conflicts).toEqual([]);
    expect(identity.unconfirmedFields).toContain('Stamp form');
  });
});

describe('Actual unspecified-pair visual and signed handoff', () => {
  function acceptVisual() {
    vi.mocked(invokeLLM).mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      verdict: 'match', confidence: 'high', rationale: 'The image shows the matching attached two-stamp coil unit.',
      visualEvidence: { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false },
    }] }) } }] } as never);
  }
  it.each(['ebay_active', 'hipstamp', 'mercari'])('routes unspecified %s evidence to exactly one deciding visual and current-context summary', async sourceId => {
    const item = listing({ sourceId, itemType: 'single_stamp' });
    const before = JSON.stringify(item);
    const gate = outer(item);
    expect(gate.excluded).toEqual([]);
    acceptVisual();
    const result = await filterVisualSourceCandidates({ sourceRole: sourceId === 'ebay_active' ? 'ebay' : 'marketplace', sourceLabel: sourceId,
      targetMetadata: metadata(), targetImageUrl: targetImage, reviewBudgetRole: 'context', listings: gate.eligible });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(result.listings).toHaveLength(1);
    const row = result.listings[0];
    expect(row.visualExecution).toMatchObject({ state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } });
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 19.99, high: 19.99, average: 19.99 });
    expect(summarizeUsedValuationPrices([row]).count).toBe(0);
    expect(buildMetadataFieldComparisons(metadata(), row).find(r => r.fieldKey === 'stampsAttached')?.status).toBe('unknown');
    expect(JSON.stringify(item)).toBe(before);
  });
  it('accepts a visual-confirmed unspecified pair into the actual signed sold handoff without invented sale quantity', async () => {
    const item = listing({ itemType: 'single_stamp', sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleId: '176392000002',
      url: 'https://www.ebay.com/itm/176392000002', saleStatus: 'completed', priceBasis: 'sold', completedStatusBasis: 'Sold-Comps completed-sale endpoint',
      date: new Date().toISOString(), lotQuantity: 1 });
    const before = JSON.stringify(item);
    const gate = outer(item);
    expect(gate.excluded).toEqual([]);
    acceptVisual();
    const visual = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Sold-Comps', targetMetadata: metadata(), targetImageUrl: targetImage,
      reviewBudgetRole: 'sold_source', listings: gate.eligible });
    const annotated = visual.listings.map(row => annotateSoldComparableCandidate(row, { category: 'stamps', targetItemType: 'single_stamp', certificationCompany: '',
      targetGrade: null, targetNumber: '392', targetPlayer: null, targetMetadata: metadata(), visualReviewRequired: true }));
    const a = target();
    const sealed = sealSoldCompsFinalVisualListings(annotated as MarketSale[], { target: a, reviewedTarget: a, targetMetadata: metadata(), acquiredAt: new Date(),
      targetImageReference: targetImage, expectedImageReference: targetImage, query: title, signingKey: 'stamp-unspecified-offline-key' });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(sealed[0].identityApproval?.policyVersion).toBe('visual-acceptance-final-v2');
    const verified = verifyCanonicalObservation(sealed[0], { signingKey: 'stamp-unspecified-offline-key' });
    expect(verified.verified).toBe(true);
    expect(verified.sale.lotQuantity).toBe(1);
    expect(getVerifiedIdentityApproval(verified.sale, a)).not.toBeNull();
    expect(getVerifiedIdentityApproval(verified.sale, target({ quantity: 1 }))).toBeNull();
    expect(getVerifiedIdentityApproval(verified.sale, target({ stampsAttached: 'no' }))).toBeNull();
    expect(getVerifiedIdentityApproval(verified.sale, a, 'https://example.test/wrong-image.jpg')).toBeNull();
    expect(verifyCanonicalObservation({ ...sealed[0], provenanceToken: sealed[0].provenanceToken + 'bad' }, { signingKey: 'stamp-unspecified-offline-key' }).verified).toBe(false);
    expect(JSON.stringify(item)).toBe(before);
    expect(sealed[0].title).toBe(title);
  });
  it('does not turn missing unit metadata into visual acceptance when the image rejects the candidate', async () => {
    vi.mocked(invokeLLM).mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      verdict: 'mismatch', confidence: 'high', rationale: 'Image shows one stamp rather than the target attached pair.' }] }) } }] } as never);
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active', targetMetadata: metadata(), targetImageUrl: targetImage,
      reviewBudgetRole: 'context', listings: [listing({ itemType: 'single_stamp' })] });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].visualReviewStatus).toBe('mismatch');
    expect(candidateFinalDecision(result.listings[0]).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(result.listings).count).toBe(0);
    expect(summarizeUsedValuationPrices(result.listings).count).toBe(0);
  });
  it('stops an explicit Pair-versus-one conflict before any visual call', async () => {
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active', targetMetadata: metadata({ quantity: 1 }),
      targetImageUrl: targetImage, reviewBudgetRole: 'context', listings: [listing({ title: `${title} Pair` })] });
    expect(result.listings).toEqual([]);
    expect(invokeLLM).not.toHaveBeenCalled();
  });
});
