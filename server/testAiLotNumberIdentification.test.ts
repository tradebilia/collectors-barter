import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'lot-number-synthetic-key', appId: 'synthetic' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { classifyMarketplaceProductRole } from '../shared/testAiTitleEvidence';
import { extractMarketplaceLotQuantity, isExplicitMultiItemListing, normalizeMarketplaceCandidate } from '../shared/testAiMarketplaceCandidate';
import { classifyDisneyPinForm } from '../shared/testAiDisneyPinForm';
import { classifyStampFormat, classifyStampListing, stampFormatsCompatible } from './stampFormat';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { stampScottNumberFromTitle } from '../shared/stampScottNumber';
import { assessSoldCompsPreVisionCandidates, annotateSoldComparableCandidate, sealSoldCompsFinalVisualListings, testAIRouter, finalizeMercariContextResult } from './testAIRouter';
import { annotatePreVisualComparableScores, buildMetadataFieldComparisons, buildDeclaredIdentityReviews, buildVisualTargetMetadata,
  filterVisualSourceCandidates, isMultiItemLot, prepareUniversalVisualCandidates, stampsSingleVisualScore } from './testAiVisualSourceFilter';
import { buildMarketProfile, type MarketSale } from './testAiComparableEngine';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { lookupMercariSoldComps } from './soldCompsAdditionalMarketData';

const key = 'lot-number-synthetic-key';
const image = 'https://example.test/582-target.jpg';
const baseTitle = 'US Scott #582 1925 1.5c Mint OG NH';
const reportedTitle = 'momen: US Stamps #582 Mint OG NH PSE Graded SUP-98 LOT #88436';
const details = { country: 'United States', scottNumber: '582', year: '1925', denomination: '1.5c',
  format: 'single_stamp', mintOrUsed: 'Unused', hinged: 'Never Hinged', gum: 'Original Gum', isGraded: 'No' };
const target = { title: baseTitle, category: 'stamps', itemType: 'single_stamp', condition: 'excellent',
  itemDetails: JSON.stringify(details), approvalTargetImageReference: image };
const metadata = buildVisualTargetMetadata(target);
const identifiers = ['LOT #88436', 'lot#88436', 'Lot # 88436', 'LoT\t#88436', 'Lot #4', 'Lot #2026',
  'Lot #A88436', 'Lot #88436A', 'Lot #AB-42', 'Lot #88436-2', 'Lot #88436 / Lot #77'];
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
function sale(overrides: Record<string, unknown> = {}) {
  return { title: `${baseTitle} LOT #88436`, price: 1249.99, currency: 'USD', date: new Date().toISOString(),
    saleId: '176582000001', url: 'https://www.ebay.com/itm/176582000001', sourceId: 'sold_comps',
    sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleStatus: 'completed', priceBasis: 'sold',
    completedStatusBasis: 'Sold-Comps completed-sale endpoint', isGraded: 'No',
    imageUrl: 'https://example.test/582-candidate.jpg', ...overrides };
}
function acceptVisual() {
  vi.mocked(invokeLLM).mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
    verdict: 'match', confidence: 'high', rationale: 'The Scott #582 stamp design and identifying marks match.',
    visualEvidence: { identityMatches: true, artworkMatches: true } }] }) } }] } as never);
}

describe('Lot # identification is not multi-item evidence', () => {
  it.each(identifiers)('ignores %s consistently in every shared and Stamp title lot gate', identifier => {
    const title = `${baseTitle} ${identifier}`;
    const listing = sale({ title });
    expect(isExplicitMultiItemListing(listing, metadata)).toBe(false);
    expect(extractMarketplaceLotQuantity(title)).toBeNull();
    expect(classifyMarketplaceProductRole(title).role).not.toBe('bundle_or_lot');
    expect(extractIdentityState({ title }).lot).toBe(false);
    expect(extractIdentityState({ title }).negativeSignals).not.toContain('lot/bundle');
    expect(stampFormatsCompatible(classifyStampFormat(target), classifyStampListing(listing))).toBe(true);
    expect(isMultiItemLot(listing, metadata)).toBe(false);
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata, targetIsGraded: false, listings: [listing] });
    expect(outer.excluded).toEqual([]);
    expect(outer.eligible).toHaveLength(1);
  });
  it('reproduces the exact reported title without an outer bundle exclusion or format veto', () => {
    const gradedTarget = { ...target, grade: '98', certificationCompany: 'PSE', itemDetails: JSON.stringify({ ...details, isGraded: 'Yes', grade: '98', gradingCompany: 'PSE' }) };
    const gradedMetadata = buildVisualTargetMetadata(gradedTarget);
    const listing = sale({ title: reportedTitle, isGraded: 'Yes', grade: '98', certificationCompany: 'PSE' });
    const result = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: gradedMetadata, targetIsGraded: true, listings: [listing] });
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([listing], gradedMetadata)).toEqual([]);
    expect(classifyStampListing(listing).key).not.toBe('lot');
  });
  it.each(['/50+50/', '+50/50+'])('keeps Sports Card %s notation in the active-route pre-vision population', (notation) => {
    const sportsTarget = buildVisualTargetMetadata({
      title: '1985 Topps Mark McGwire #401', category: 'sports_cards', itemType: 'single_card',
      grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ isGraded: 'Yes', grade: '10', gradingCompany: 'PSA' }),
    });
    const listing = {
      title: `PSA 10 CENTERED DEAD ${notation} 1985 TOPPS USA MARK McGWIRE ROOKIE SWEET CARD!`,
      quantity: 2, lotQuantity: 2, itemCount: 2, numberOfItems: 2,
      itemDetails: JSON.stringify({ lotQuantity: 2, itemCount: 2 }),
      sourceId: 'ebay_active', sourceAdapter: 'ebay_active',
    };
    expect(isMultiItemLot(listing, sportsTarget)).toBe(false);
    const variantTarget = buildVisualTargetMetadata({
      title: '1985 Topps Mark McGwire #401', category: 'sports_cards', itemType: 'sports_card',
    });
    expect(isMultiItemLot(listing, variantTarget)).toBe(false);
    const setTarget = buildVisualTargetMetadata({
      title: '1985 Topps Mark McGwire Card Set', category: 'sports_cards', itemType: 'card_set',
    });
    expect(isExplicitMultiItemListing(listing, setTarget)).toBe(true);
    const result = assessSoldCompsPreVisionCandidates({
      category: 'sports_cards', targetMetadata: sportsTarget, targetIsGraded: true, listings: [listing],
    });
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toHaveLength(1);
    expect(result.eligible[0].reasons?.join(' ') ?? '').not.toMatch(/explicit lot|bundle|multipack|collection/i);
  });
  it.each(['cards', 'comics', 'pins', 'games', 'records', 'items'])('does not turn Lot #4 %s into a quantity of four', noun => {
    const title = `Individual collectible Lot #4 ${noun}`;
    expect(extractMarketplaceLotQuantity(title)).toBeNull();
    expect(extractIdentityState({ title }).lot).toBe(false);
    expect(isExplicitMultiItemListing({ title }, metadata)).toBe(false);
  });
  it('does not turn year-shaped auction IDs into a multi-year bundle', () => {
    expect(isMultiItemLot(sale({ title: `${baseTitle} / Lot #2026` }), metadata)).toBe(false);
  });
  it.each(['Lot #4', 'Lot #2026', 'Lot #88436'])('does not mistake a leading %s for Scott or issue-year evidence', identifier => {
    const listing = sale({ title: `${identifier} ${baseTitle}` });
    expect(buildDeclaredIdentityReviews([listing], metadata)).toEqual([]);
    expect(stampsSingleVisualScore(listing, metadata).score).toBe(stampsSingleVisualScore(sale({ title: baseTitle }), metadata).score);
    expect(stampScottNumberFromTitle(listing.title)).toBe('582');
    const comparisons = buildMetadataFieldComparisons(metadata, listing);
    expect(comparisons.find(row => row.fieldKey === 'scottNumber')?.titleDerivedValue).toMatch(/^582(?:\s|$)/);
    expect(comparisons.find(row => row.fieldKey === 'year')?.titleDerivedValue).toMatch(/^1925(?:\s|$)/);
  });
  it.each(['-bundle', '/bundle', '.bundle', '_bundle', '-2_bundle', ' bundle', ' lot of 4 stamps', ' multipack'])('preserves independent %s wording immediately after the identifier', suffix => {
    const listing = sale({ title: `${baseTitle} Lot #4${suffix}` });
    expect(isExplicitMultiItemListing(listing, metadata)).toBe(true);
    expect(isMultiItemLot(listing, metadata)).toBe(true);
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata, targetIsGraded: false, listings: [listing] });
    expect(outer.excluded).toHaveLength(1);
    expect(outer.excluded[0].reasons.join(' ')).toMatch(/lot|bundle/i);
  });
  it.each(['title', 'itemTitle', 'listingTitle', 'productName', 'name', 'canonicalTitle', 'normalizedListingTitle', 'item_title'])('ignores an auction identifier in embedded presentation alias %s, not structured saleForm', alias => {
    const text = 'Scott #582 Lot #4 cards';
    const itemDetails = JSON.stringify({ [alias]: text });
    const state = extractIdentityState({ title: 'Scott #582 Lot #4', itemDetails });
    expect(state.lot).toBe(false);
    expect(state.negativeSignals).not.toContain('lot/bundle');
    expect(extractIdentityState({ title: 'Scott #582 Lot #4', itemDetails: JSON.stringify({ [alias]: text, saleForm: 'lot' }) }).lot).toBe(true);
  });
  it.each([
    ['music', 'vinyl_record', 'U2 Rattle and Hum Vinyl Record'],
    ['video_games', 'accessory', 'Nintendo Power Glove Controller'],
    ['pokemon', 'single_card', 'Pikachu Single Card'],
    ['movies', 'individual_movie', 'Hercules Blu-ray'],
    ['vintage_toys', 'action_figure_doll', 'He-Man Action Figure'],
    ['disney_pins', 'individual_pin', 'Disney Mickey Individual Pin'],
  ])('applies the shared exception for %s without modifying raw titles', (category, itemType, title) => {
    const targetMetadata = buildVisualTargetMetadata({ title, category, itemType });
    const listing = { title: `${title} LOT #88436` };
    const before = JSON.stringify(listing);
    expect(isExplicitMultiItemListing(listing, targetMetadata)).toBe(false);
    expect(isMultiItemLot(listing, targetMetadata)).toBe(false);
    expect(classifyMarketplaceProductRole(listing.title).role).not.toBe('bundle_or_lot');
    expect(buildDeclaredIdentityReviews([listing], targetMetadata).some(review => /lot|bundle/i.test(review.rationale))).toBe(false);
    expect(normalizeMarketplaceCandidate(listing).title).toBe(listing.title);
    expect(JSON.stringify(listing)).toBe(before);
  });
  it('keeps a Disney individual pin single, while preserving declared structured lots', () => {
    expect(classifyDisneyPinForm({ title: 'Mickey Individual Pin Lot #4', targetItemType: 'individual_pin' })).toBe('single');
    expect(classifyDisneyPinForm({ title: 'Mickey Individual Pin Lot #4', targetItemType: 'individual_pin', saleForm: 'lot' })).toBe('lot');
  });
  it('preserves the same Stamp score and 100-point model with or without an auction identifier', () => {
    expect(stampsSingleVisualScore(sale(), metadata)).toEqual(stampsSingleVisualScore(sale({ title: baseTitle }), metadata));
    expect(annotatePreVisualComparableScores([sale()], metadata)[0].metadataMatchScore)
      .toBe(annotatePreVisualComparableScores([sale({ title: baseTitle })], metadata)[0].metadataMatchScore);
  });
  it('does not let a Lot # on the target suppress the genuine candidate lot safeguard', () => {
    const targetMetadata = buildVisualTargetMetadata({ ...target, title: `${baseTitle} LOT #4` });
    expect(isMultiItemLot(sale({ title: `${baseTitle} lot of 4 stamps` }), targetMetadata)).toBe(true);
  });
  it.each([
    { title: `${baseTitle} lot of 4 stamps` }, { title: `${baseTitle} LOT #88436 bundle` },
    { title: `${baseTitle} LOT #88436 lot of 4 stamps` }, { title: `${baseTitle} LOT #88436 3 items` },
    { title: `${baseTitle} mixed lot` }, { title: `${baseTitle} LOT #88436`, lotQuantity: 2 },
    { title: `${baseTitle} LOT #88436`, quantity: 2 }, { title: `${baseTitle} LOT #88436`, saleForm: 'bundle' },
    { title: `${baseTitle} LOT #88436`, itemType: 'lot' },
    { title: `${baseTitle} LOT #88436`, itemDetails: JSON.stringify({ lotQuantity: 3 }) },
  ])('preserves genuine independent multi-item evidence: %j', input => {
    expect(isExplicitMultiItemListing(input, metadata)).toBe(true);
    expect(isMultiItemLot(input, metadata)).toBe(true);
    const result = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata, targetIsGraded: false, listings: [sale(input)] });
    expect(result.excluded).toHaveLength(1);
    expect(result.excluded[0].reasons.join(' ')).toMatch(/lot|bundle/i);
  });
  it('preserves structured identity lot states and Stamp product forms', () => {
    expect(extractIdentityState({ title: `${baseTitle} Lot #4`, itemDetails: JSON.stringify({ saleForm: 'lot' }) }).lot).toBe(true);
    expect(identityStateConflicts(extractIdentityState({ title: baseTitle }), extractIdentityState({ title: `${baseTitle} lot of 4` }))).toContain('single item versus lot/bundle differs');
    expect(classifyStampFormat({ title: `${baseTitle} Lot #4`, itemType: 'collection_lot' }).key).toBe('lot');
    expect(classifyStampFormat({ title: `${baseTitle} Lot #4`, itemDetails: JSON.stringify({ format: 'collection lot' }) }).key).toBe('lot');
    expect(classifyStampListing({ title: `${baseTitle} Lot #4`, quantity: 2 }).key).toBe('lot');
    expect(classifyMarketplaceProductRole(`${baseTitle} LOT #4 manual only`).role).toBe('manual_only');
    expect(classifyMarketplaceProductRole(`${baseTitle} LOT #4 replica`).role).toBe('reproduction');
  });
});

describe('Lot # actual visual execution → signed final admission → Item A valuation', () => {
  async function reviewed(overrides: Record<string, unknown> = {}, sourceRole: 'ebay' | 'sold_comps' = 'sold_comps') {
    const listing = sale(overrides);
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: metadata, targetIsGraded: false, listings: [listing] });
    expect(outer.excluded).toEqual([]);
    acceptVisual();
    const result = await filterVisualSourceCandidates({ sourceRole, sourceLabel: sourceRole === 'ebay' ? 'eBay Active' : 'Sold-Comps',
      targetMetadata: metadata, targetImageUrl: image, listings: outer.eligible });
    expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
    expect(result.listings[0]).toMatchObject({ visualReviewStatus: 'match', visualExecution: { state: 'completed', hardExclusion: false } });
    if (sourceRole === 'sold_comps') {
      result.listings = result.listings.map(row => annotateSoldComparableCandidate(row, { category: 'stamps', targetItemType: 'single_stamp',
        certificationCompany: '', targetGrade: null, targetNumber: '582', targetPlayer: null,
        targetMetadata: metadata, visualReviewRequired: true }));
      expect(result.listings[0].evidenceReasons).toEqual([]);
    }
    return result;
  }
  it('sends the exact reported #582 SUP-98 PSE title through the actual graded Stamp valuation path', async () => {
    const gradedTarget = { ...target, grade: '98', certificationCompany: 'PSE', itemDetails: JSON.stringify({ ...details, isGraded: 'Yes', grade: '98', gradingCompany: 'PSE' }) };
    const gradedMetadata = buildVisualTargetMetadata(gradedTarget);
    const input = sale({ title: reportedTitle, isGraded: 'Yes', grade: '98', certificationCompany: 'PSE' });
    const outer = assessSoldCompsPreVisionCandidates({ category: 'stamps', targetMetadata: gradedMetadata, targetIsGraded: true, listings: [input] });
    expect(outer.excluded).toEqual([]);
    acceptVisual();
    const visual = await filterVisualSourceCandidates({ sourceRole: 'ebay', reviewBudgetRole: 'sold_source', sourceLabel: 'eBay Sold-Comps',
      targetMetadata: gradedMetadata, targetImageUrl: image, listings: outer.eligible });
    expect(visual.listings[0].visualReviewStatus).toBe('match');
    const annotated = annotateSoldComparableCandidate(visual.listings[0], { category: 'stamps', targetItemType: 'single_stamp',
      certificationCompany: 'PSE', targetGrade: 98, targetNumber: '582', targetPlayer: null, targetMetadata: gradedMetadata, visualReviewRequired: true });
    const sealed = sealSoldCompsFinalVisualListings([annotated], { target: gradedTarget, reviewedTarget: gradedTarget, targetMetadata: gradedMetadata,
      targetImageReference: image, expectedImageReference: image, acquiredAt: new Date(), query: gradedTarget.title, signingKey: key });
    expect(sealed[0].identityApproval?.policyVersion).toBe('visual-acceptance-final-v2');
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: { listings: sealed } }]);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({ item: gradedTarget, sales: JSON.parse(JSON.stringify(intake.submitted)) });
      expect(audit.snapshot.profile.primaryValue).toBe(1250);
      expect(candidateFinalDecision({ ...sealed[0], valuationUse: audit.snapshot.profile.comparables[0].valuationUse }).label).toBe('USED IN VALUATION');
    }
    expect(sealed[0].title).toBe(reportedTitle);
    expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
  });
  it('uses the sold Stamp in actual signed normalization, profile, two repeated Item A audits, and decision card', async () => {
    const reviewedResult = await reviewed();
    const now = new Date();
    const sealed = sealSoldCompsFinalVisualListings(reviewedResult.listings as MarketSale[], { target, reviewedTarget: target,
      targetMetadata: metadata, targetImageReference: image, expectedImageReference: image, acquiredAt: now, query: target.title, signingKey: key });
    expect(sealed[0].identityApproval?.policyVersion).toBe('visual-acceptance-final-v2');
    expect(sealed[0].title).toBe(sale().title);
    expect(verifyCanonicalObservation(JSON.parse(JSON.stringify(sealed[0])), { now, signingKey: key }).verified).toBe(true);
    const normalized = normalizeAnalysisMarketSales(JSON.parse(JSON.stringify(sealed)), now, { target, signingKey: key });
    const profile = buildMarketProfile(target, normalized, null, now);
    expect(profile.primaryValue).toBe(1250);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.finalUseReport?.populations.find(row => row.population === 'primary_market_sales')?.count).toBe(1);
    expect(profile.comparables[0].valuationUse?.use.primaryMarketSales).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold', kind: 'market_completed', packet: { listings: sealed } }]);
    expect(intake.submitted).toHaveLength(1);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(intake.submitted)) });
      expect(audit.snapshot.profile.primaryValue).toBe(1250);
      const comp = audit.snapshot.profile.comparables[0];
      expect(comp.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
      expect(candidateFinalDecision({ ...sealed[0], valuationUse: comp.valuationUse }).label).toBe('USED IN VALUATION');
    }
    expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
    for (const [changedTarget, rows] of [
      [target, sealed.map(row => ({ ...row, provenanceToken: null }))],
      [{ ...target, approvalTargetImageReference: 'https://example.test/different.jpg' }, sealed],
    ] as const) {
      const audit = await caller().auditItemValuation({ item: changedTarget, sales: JSON.parse(JSON.stringify(rows)) });
      expect(audit.snapshot.profile.primaryValue).toBeNull();
    }
    const tamperedDisplay = await caller().auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(sealed.map(row => ({ ...row, price: 1 })))) });
    expect(tamperedDisplay.snapshot.profile.primaryValue).toBe(1250);
    expect(tamperedDisplay.snapshot.profile.comparables[0].price).toBe(1249.99);
  });
  it('reaches actual active visual dispatch and current-market asking-price summary, not sold valuation', async () => {
    const result = await reviewed({ sourceId: 'ebay_active', sourceAdapter: 'ebay_active', saleStatus: 'active', priceBasis: 'asking' }, 'ebay');
    expect(candidateFinalDecision(result.listings[0]).code).toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices(result.listings)).toEqual({ count: 1, low: 1249.99, high: 1249.99, average: 1249.99 });
  });
  it('passes real mocked Mercari adapter, visual executor, finalizer, and repeated final audit', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [{ title: `${baseTitle} Lot #4`,
      price: '12.50', currency: 'USD', marketplace: 'mercari', status: 'sold', imageUrl: 'https://example.test/582-mercari.jpg' }], hasNextPage: false })));
    vi.stubGlobal('fetch', fetchMock);
    const provider = await lookupMercariSoldComps(target, fetchMock, { apiKey: 'synthetic-not-real' });
    expect(provider.listings).toHaveLength(1);
    acceptVisual();
    const visual = await filterVisualSourceCandidates({ sourceRole: 'sold_comps', sourceLabel: 'Mercari Sold',
      targetMetadata: metadata, targetImageUrl: image, listings: provider.listings });
    expect(visual.listings[0].visualReviewStatus).toBe('match');
    const source = finalizeMercariContextResult({ listings: visual.listings, visualFilter: visual, audit: { ledger: visual.listings } }, provider.listings,
      { input: target, effectiveTarget: target, targetMetadata: metadata, targetImageReference: image, approvalImageReference: image });
    const row = source.audit.ledger[0];
    expect(row.valuationEligible, JSON.stringify(row.approvalFailure)).toBe(true);
    expect(row.title).toBe(`${baseTitle} Lot #4`);
    const intake = buildItemAuditSubmission([{ id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet: source }]);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(intake.submitted)) });
      expect(audit.snapshot.profile.primaryValue).toBe(13);
      expect(candidateFinalDecision({ ...row, valuationUse: audit.snapshot.profile.comparables[0].valuationUse }).label).toBe('USED IN VALUATION');
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
  });
  it('does not dispatch a real bundle even when it includes an auction identifier', async () => {
    acceptVisual();
    const input = sale({ title: `${baseTitle} Lot #88436 lot of 4 stamps`, lotQuantity: 4 });
    const prepared = prepareUniversalVisualCandidates([input], metadata);
    expect(isMultiItemLot(input, metadata)).toBe(true);
    const result = await filterVisualSourceCandidates({ sourceRole: 'sold_comps', sourceLabel: 'Sold-Comps', targetMetadata: metadata,
      targetImageUrl: image, listings: [input] });
    expect(vi.mocked(invokeLLM)).not.toHaveBeenCalled();
    expect(result.listings[0]?.visualReviewStatus).not.toBe('match');
    expect(prepared).toBeDefined();
  });
});
