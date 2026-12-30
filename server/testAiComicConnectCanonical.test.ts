import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
const forbidden = vi.hoisted(() => ({
  db: vi.fn(() => { throw new Error('Database access is forbidden'); }),
  model: vi.fn(() => { throw new Error('Model access is forbidden'); }),
  network: vi.fn(() => { throw new Error('Network access is forbidden'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'comicconnect-canonical-test-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: forbidden.model }));
vi.mock('./db', () => ({ requireDb: forbidden.db, getDb: forbidden.db }));
import { CANONICAL_OBSERVATION_VERSION, IDENTITY_APPROVAL_VERSION, FINAL_VISUAL_ACCEPTANCE_POLICY,
  createServerFinalIdentityApproval, getVerifiedIdentityApproval, sealCanonicalObservation,
  transferVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualSourceReview } from './testAiVisualSourceFilter';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { mapNamedSourceEconomics } from './testAiSourceEconomics';
import { evaluateAdapterEconomicPolicy } from './testAiEconomicIntegrity';
import { hasVerifiedHistoricSaleEconomics } from './testAiHistoricMarketContext';
import type { ComparableTarget, MarketSale } from './testAiComparableEngine';
import type { VisualExecution } from '../shared/testAiVisualExecution';

const NOW = new Date('2026-12-30T12:00:00.000Z');
const KEY = 'comicconnect-canonical-test-key';
const IMAGE = 'https://synthetic.invalid/target/asm300.jpg';
const PHOTO = 'https://www.comicconnect.com/coverimages/100-front.jpg';
const TARGET: ComparableTarget = { title: '1988 Amazing Spider-Man #300 CGC 9.8', category: 'comics',
  itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC', imageUrl: IMAGE,
  itemDetails: JSON.stringify({ comicTitle: 'Amazing Spider-Man', issueNumber: '300', year: '1988', publisher: 'Marvel', distributionType: 'Direct' }) };
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true };
const RATIONALE = 'The deciding offered-lot photos confirm the same comic issue, edition and CGC 9.8.';
function review(patch: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return { candidateIndex: 0, verdict: 'match', finalDecision: 'match', confidence: 'high', rationale: RATIONALE,
    visualEvidence: { ...EVIDENCE }, visualDifferences: [], visualAudit: { imageCount: 1,
      initialVerdict: 'match', initialConfidence: 'high', initialRationale: RATIONALE,
      initialEvidence: { ...EVIDENCE }, finalEvidence: { ...EVIDENCE }, retryStatus: 'not_needed', finalPass: 'initial' }, ...patch };
}
function sale(patch: Record<string, unknown> = {}): MarketSale & Record<string, any> & { visualExecution: VisualExecution } {
  return { title: TARGET.title, price: 1250, currency: 'USD', date: '2026-12-20T00:00:00.000Z',
    sourceId: 'comicconnect', sourceAdapter: 'comicconnect', originMarketplace: 'comicconnect', marketplace: 'comicconnect',
    saleId: '100', lotId: '100', url: 'https://www.comicconnect.com/item/100', imageUrl: PHOTO,
    completed: true, identityMatched: true, valuationEligible: true, saleStatus: 'completed',
    completedStatusBasis: 'ComicConnect sold archive record with explicit sold amount and date', priceBasis: 'sold',
    buyerPremium: 'unknown', buyerPremiumIncluded: null, shipping: 'unknown', tax: 'unknown', lotQuantity: 1,
    visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
    visualReviewRationale: RATIONALE, evidenceDisposition: 'valuation_eligible', evidenceReasons: [],
    visualEvidence: { ...EVIDENCE }, visualAudit: review().visualAudit,
    visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
      hardExclusion: false, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] }, ...patch };
}
function mint(row: MarketSale, target = TARGET, deciding = review(), patch: Record<string, unknown> = {}) {
  return createServerFinalIdentityApproval({ sale: row, target, reviewedTarget: target, review: deciding,
    targetImageReference: IMAGE, expectedImageReference: IMAGE, targetMetadata: buildVisualTargetMetadata(target),
    acquiredAt: NOW, visualAcceptanceIsFinal: true, ...patch });
}
function chain(row = sale(), target = TARGET, withApproval = true) {
  const handle = withApproval ? mint(row, target) : null;
  const sealed = { ...row, ...sealCanonicalObservation('comicconnect', row, { acquiredAt: NOW, signingKey: KEY, identityApproval: handle }) };
  const wire = JSON.parse(JSON.stringify(sealed));
  const verified = verifyCanonicalObservation(wire, { now: NOW, signingKey: KEY });
  const normalized = normalizeAnalysisMarketSale(wire, NOW, { target, category: target.category, signingKey: KEY });
  return { handle, sealed, wire, verified, normalized };
}
function requireApproved(row = sale()) {
  const result = chain(row); expect(result.handle).not.toBeNull(); expect(result.sealed.identityApproval).toBeDefined();
  expect(result.verified.verified).toBe(true); return result;
}
function rewriteToken(token: string, mutate: (payload: Record<string, any>) => void) {
  const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  mutate(payload);
  payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
    facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
}
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', forbidden.network); });
afterEach(() => { expect(forbidden.db).not.toHaveBeenCalled(); expect(forbidden.model).not.toHaveBeenCalled();
  expect(forbidden.network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('ComicConnect canonical server-final approval', () => {
  it('issues real target/source/image-bound approval with the actual ComicConnect origin and unknown premium', () => {
    const result = requireApproved();
    expect(result.sealed.identityApproval).toMatchObject({ adapterId: 'comicconnect', originMarketplace: 'comicconnect',
      version: IDENTITY_APPROVAL_VERSION, policyVersion: FINAL_VISUAL_ACCEPTANCE_POLICY, sourceRecordId: '100' });
    expect(result.sealed.provenance?.version).toBe(CANONICAL_OBSERVATION_VERSION);
    expect(result.verified.sale).toMatchObject({ price: 1250, currency: 'USD', buyerPremium: 'unknown', originMarketplace: 'comicconnect' });
    expect(result.normalized.valuationEligible).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized.sale, TARGET, IMAGE)).not.toBeNull();
    expect(evaluateAdapterEconomicPolicy(result.normalized.sale).eligible).toBe(true);
  });
  it('maps original archive economics without inventing premium before real approval issuance', () => {
    // Mapping is not an issuer. Parent route must separately preserve its actual final visual decision
    // and independent holds rather than treating the mapping-only approval caveat as authority.
    const raw = sale({ visualRequirement: 'not_required', visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined, visualExecution: undefined });
    const mapped = mapNamedSourceEconomics('comicconnect', raw, { partition: 'sales' });
    expect(mapped).toMatchObject({ price: 1250, buyerPremium: 'unknown', saleStatus: 'completed', priceBasis: 'sold', saleId: '100' });
    const decided = { ...mapped, visualRequirement: 'required' as const, visualReviewStatus: 'match' as const,
      visualReviewFinalDecision: 'match' as const, visualExecution: sale().visualExecution };
    expect(requireApproved(decided).normalized.valuationEligible).toBe(true);
  });
  it.each([-1, 0, 1, 86_399_999, 800 * 86_400_000])('retains current/historic-only destination at exact 365-day offset %s', offset => {
    const result = requireApproved(sale({ date: new Date(NOW.getTime() - 365 * 86_400_000 - offset).toISOString() }));
    expect(result.normalized.valuationEligible).toBe(offset <= 0);
    expect(result.normalized.sale.recency).toBe(offset <= 0 ? 'recent' : 'historical');
    expect(hasVerifiedHistoricSaleEconomics(result.normalized.sale)).toBe(offset > 0);
    expect(getVerifiedIdentityApproval(result.normalized.sale, TARGET, IMAGE)).not.toBeNull();
  });
  it('uses signed facts rather than browser overlays and public approval flags', () => {
    const result = requireApproved();
    const normalized = normalizeAnalysisMarketSale({ ...result.wire, price: 999999, date: '2026-12-29', currency: 'EUR',
      sourceId: 'goldin', sourceAdapter: 'goldin', originMarketplace: 'ebay', saleId: '999', url: 'https://ebay.com/itm/999' }, NOW, { target: TARGET, signingKey: KEY });
    expect(normalized.sale).toMatchObject({ price: 1250, currency: 'USD', sourceId: 'comicconnect', sourceAdapter: 'comicconnect', saleId: '100' });
    expect(getVerifiedIdentityApproval(normalized.sale, TARGET, IMAGE)).not.toBeNull();
    expect(getVerifiedIdentityApproval({ ...result.verified.sale }, TARGET, IMAGE)).toBeNull();
    expect(chain(sale({ identityApproval: result.sealed.identityApproval }), TARGET, false).normalized.valuationEligible).toBe(false);
    const forged = sealCanonicalObservation('comicconnect', sale(), { signingKey: KEY, acquiredAt: NOW,
      identityApproval: { kind: 'server-final-identity-approval' } });
    expect(forged.identityApproval).toBeUndefined();
  });
  it.each([
    { sourceId: 'university_archives' }, { sourceAdapter: 'sold_comps' }, { sourceAdapter: undefined },
    { originMarketplace: 'ebay' }, { originMarketplace: undefined }, { marketplace: 'ebay' },
    { saleId: null }, { saleId: '101' }, { lotId: '101' }, { saleId: 'server-row:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    { saleId: true }, { saleId: ['100'] }, { saleId: { id: '100' } },
    { url: undefined }, { url: 'not a URL' }, { url: 'javascript://comicconnect.com/item/100' },
    { url: 'ftp://comicconnect.com/item/100' }, { url: 'https://comicconnect.com.evil.invalid/item/100' },
    { url: 'https://evil.invalid/item/100' }, { url: 'https://user:secret@comicconnect.com/item/100' },
    { url: 'https://comicconnect.com:444/item/100' }, { url: 'https://comicconnect.com/browse/?search=100' },
    { url: 'https://comicconnect.com/item/101' }, { url: 'https://comicconnect.com/item/100?token=private' },
    { price: null }, { price: 0 }, { price: -1 }, { price: NaN }, { price: Infinity }, { price: true }, { price: [1250] },
    { currency: null }, { currency: 'EUR' }, { date: null }, { date: 'nonsense' }, { date: '2026-02-30' }, { date: '2026-12-31' },
    { saleStatus: 'active' }, { priceBasis: 'unknown' }, { priceBasis: 'realized' }, { completed: false },
    { completedStatusBasis: 'unverified public asking label' }, { identityMatched: false }, { valuationEligible: false },
    { exclusionReason: 'independent grade conflict' }, { hardException: true }, { contextOnlyReason: 'source partition hold' },
    { marketUseHoldReasons: ['independent financial hold'] }, { preVisionExclusionReasons: ['issue conflict'] },
    { evidenceReasons: ['independent publication-year hold'] }, { evidenceDisposition: 'context_only' },
    { evidenceDisposition: 'warning_review' }, { evidenceDisposition: 'rejected_objective_conflict' },
    { evidenceDisposition: 'omitted_by_cap' }, { evidenceDisposition: 'not_visually_reviewed_window' },
    { lotQuantity: 2 }, { lotQuantity: 0 }, { lotQuantity: [1] }, { saleForm: 'bundle' }, { saleForm: 'manual-only' },
    { imageUrl: undefined }, { imageUrl: IMAGE }, { imageUrl: 'https://comicconnect.com/img/loader.svg' },
    { imageUrl: 'https://127.0.0.1/photo.jpg' }, { imageUrl: 'javascript:fake' },
    { visualRequirement: 'not_required' }, { visualReviewStatus: 'not_reviewed' },
    { visualReviewFinalDecision: undefined }, { visualReviewFinalDecision: 'no_match' }, { visualReviewFinalDecision: 'inconclusive' },
    { visualExecution: undefined }, { visualExecution: { state: 'completed', hardExclusion: true } },
  ])('fails closed on original source facts, identity, image or independent hold %#', patch => {
    const result = chain(sale(patch)); expect(result.handle).toBeNull();
    expect(result.normalized.valuationEligible).toBe(false); expect(hasVerifiedHistoricSaleEconomics(result.normalized.sale)).toBe(false);
  });
  it.each([
    { selectedForReview: false }, { hardExclusion: true }, { state: 'not_dispatched' }, { state: 'dispatched_inconclusive' },
    { state: 'timed_out' }, { attempts: [] },
    { identity: { origin: 'deterministic', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 } },
    { identity: { origin: 'visual', result: 'match', reviewVerdict: 'rough_match', finalDecision: 'match', decidingAttemptOrdinal: 1 } },
    { identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'inconclusive', decidingAttemptOrdinal: 1 } },
    { identity: { origin: 'visual', result: 'match', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 2 } },
    { attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'error' }] },
    { attempts: [{ ordinal: 1, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' }] },
  ])('rejects missing/failed/unselected or nondeciding native receipt %#', patch => {
    expect(mint(sale({ visualExecution: { ...sale().visualExecution, ...patch } }))).toBeNull();
  });
  it.each(['no_match', 'inconclusive'] as const)('rejects actual deciding %s review rather than a copied public Match', finalDecision => {
    expect(mint(sale(), TARGET, review({ finalDecision, verdict: finalDecision === 'no_match' ? 'mismatch' : 'unreadable' }))).toBeNull();
  });
  it('requires own completed retry evidence and receipt to agree', () => {
    const deciding = review(); deciding.visualAudit = { ...deciding.visualAudit!, finalPass: 'high_resolution_retry', retryStatus: 'performed',
      initialVerdict: 'unreadable', retryVerdict: 'match', retryConfidence: 'high', retryRationale: RATIONALE, adjudicationStatus: 'confirmed' };
    const row = sale(); row.visualExecution.identity.decidingAttemptOrdinal = 2;
    row.visualExecution.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' });
    expect(mint(row, TARGET, deciding)).not.toBeNull();
    delete deciding.visualAudit.finalEvidence; expect(mint(row, TARGET, deciding)).toBeNull();
  });
  it.each([{ category: 'sports_cards' }, { category: 'coins' }, { category: 'autographs' }, { category: 'pokemon' },
    { itemType: 'original_art' }, { itemType: 'signed_item' }, { itemType: 'collection_lot' }, { itemType: 'set' },
    { itemType: 'individual_card' }, { itemType: undefined }])('restricts issuance to Comics single_comic %#', patch => {
    expect(mint(sale(), { ...TARGET, ...patch })).toBeNull();
  });
  it('retains target/metadata/image and deciding independent identity gates', () => {
    expect(mint(sale(), TARGET, review(), { reviewedTarget: { ...TARGET, grade: '9.6' } })).toBeNull();
    expect(mint(sale(), TARGET, review(), { targetMetadata: buildVisualTargetMetadata({ ...TARGET, itemType: 'original_art' }) })).toBeNull();
    expect(mint(sale(), TARGET, review(), { expectedImageReference: `${IMAGE}?changed` })).toBeNull();
    expect(mint(sale(), TARGET, review(), { targetImageReference: '' })).toBeNull();
    expect(mint(sale(), TARGET, review(), { purpose: 'current_market_context' })).toBeNull();
    expect(mint(sale(), TARGET, review({ visualDifferences: [{ field: 'issueNumber', targetObservation: '300', candidateObservation: '301', impact: 'material conflict' }] }))).toBeNull();
  });
  it.each([{ price: 1251 }, { currency: 'EUR' }, { date: '2026-12-21' }, { saleId: '101' }, { lotQuantity: 2 },
    { saleStatus: 'active' }, { priceBasis: 'unknown' }, { buyerPremium: 'included' }, { shipping: 'included' }, { tax: 'included' },
    { url: 'comicconnect.com/item/101' }, { sourceId: 'sold_comps' }, { sourceAdapter: 'sold_comps' }, { originMarketplace: 'ebay' },
    { imageUrls: ['https://comicconnect.com/coverimages/101.jpg'] }, { visualReviewFinalDecision: 'no_match' }, { evidenceDisposition: 'context_only' }])
  ('does not transfer private authority to a mutated normalized successor %#', patch => {
    const result = requireApproved();
    expect(transferVerifiedIdentityApproval(result.verified.sale, { ...result.verified.sale, ...patch } as MarketSale)).toBe(false);
  });
  it('drops approval if exact source facts or independent holds change between mint and seal', () => {
    for (const patch of [{ price: 1251 }, { date: '2026-12-21' }, { saleId: '101' }, { lotId: '101' },
      { sourceAdapter: 'sold_comps' }, { imageUrl: 'https://comicconnect.com/coverimages/101.jpg' }, { hardException: true }]) {
      const row = sale(), handle = mint(row); expect(handle).not.toBeNull(); Object.assign(row, patch);
      expect(sealCanonicalObservation('comicconnect', row, { signingKey: KEY, acquiredAt: NOW, identityApproval: handle }).identityApproval).toBeUndefined();
    }
  });
  it('rejects target identity/image reuse and expired/tampered signed tokens', () => {
    const result = requireApproved();
    expect(getVerifiedIdentityApproval(result.verified.sale, { ...TARGET, grade: '9.6' }, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.verified.sale, { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails!), issueNumber: '301' }) }, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.verified.sale, { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails!), year: '1989' }) }, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.verified.sale, { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails!), publicationYear: '1989' }) }, IMAGE)).toBeNull();
    expect(getVerifiedIdentityApproval(result.verified.sale, TARGET, `${IMAGE}?changed`)).toBeNull();
    expect(verifyCanonicalObservation({ provenanceToken: `${result.sealed.provenanceToken}x` }, { now: NOW, signingKey: KEY }).verified).toBe(false);
    expect(verifyCanonicalObservation(result.wire, { now: new Date(NOW.getTime() + 21 * 60_000), signingKey: KEY }).verified).toBe(false);
  });
  it.each([
    (p: Record<string, any>) => { p.identityApproval.originMarketplace = 'ebay'; },
    (p: Record<string, any>) => { p.identityApproval.adapterId = 'sold_comps'; },
    (p: Record<string, any>) => { p.facts.visualReviewFinalDecision = undefined; },
    (p: Record<string, any>) => { p.facts.finalVisualExecution.selectedForReview = false; },
    (p: Record<string, any>) => { p.facts.finalVisualExecution.attempts[0].outcome = 'error'; },
    (p: Record<string, any>) => { p.facts.currency = 'EUR'; },
    (p: Record<string, any>) => { p.facts.date = '2026-12-31T00:00:00.000Z'; },
    (p: Record<string, any>) => { p.facts.sourceRecordId = '101'; },
    (p: Record<string, any>) => { p.identityApproval.decidingPass = 'high_resolution_retry'; },
  ])('verifier independently rejects deliberately re-signed invalid contract %#', mutate => {
    const result = requireApproved();
    const token = rewriteToken(result.sealed.provenanceToken!, mutate);
    expect(verifyCanonicalObservation({ provenanceToken: token }, { now: NOW, signingKey: KEY }).verified).toBe(false);
  });
  it('returns bounded rejection diagnostics without provider errors or raw URLs', () => {
    const onRejected = vi.fn(); expect(mint(sale({ url: `https://user:${'private'.repeat(1000)}@comicconnect.com/item/100` }), TARGET, review(), { onRejected })).toBeNull();
    expect(onRejected).toHaveBeenCalledTimes(1); expect(onRejected.mock.calls[0][0].length).toBeLessThanOrEqual(700);
    expect(onRejected.mock.calls[0][0]).not.toContain('private');
  });
  it('keeps unreviewed context observations signed and visible without supplying private approval', () => {
    const result = chain(sale({ visualReviewStatus: 'not_reviewed', visualReviewFinalDecision: undefined,
      visualExecution: undefined, imageUrl: undefined, evidenceDisposition: 'context_only' }));
    expect(result.handle).toBeNull(); expect(result.sealed.provenanceToken).toBeTruthy();
    expect(result.verified.verified).toBe(true); expect(result.verified.sale.sourceId).toBe('comicconnect');
    expect(result.normalized.valuationEligible).toBe(false);
    expect(getVerifiedIdentityApproval(result.verified.sale, TARGET, IMAGE)).toBeNull();
  });
  describe('publication-year aliases', () => {
    const aliases = ['year', 'publicationYear', 'originalReleaseYear', 'releaseYear'] as const;
    function yearTarget(years: Record<string, unknown>): ComparableTarget {
      const details = JSON.parse(TARGET.itemDetails!); delete details.year;
      return { ...TARGET, title: 'Amazing Spider-Man #300 CGC 9.8', itemDetails: JSON.stringify({ ...details, ...years }) };
    }
    it.each(aliases)('binds a correct single %s through signing, JSON verification and normalized succession', alias => {
      const target = yearTarget({ [alias]: '1988' });
      const result = chain(sale(), target);
      expect(result.handle).not.toBeNull();
      expect(result.sealed.identityApproval).toBeDefined();
      expect(result.wire.identityApproval.targetFields.publicationYear).toBe('1988');
      expect(result.verified.verified).toBe(true);
      expect(getVerifiedIdentityApproval(result.verified.sale, target, IMAGE)).not.toBeNull();
      expect(result.normalized.valuationEligible).toBe(true);
      expect(getVerifiedIdentityApproval(result.normalized.sale, target, IMAGE)).not.toBeNull();
      const equivalent = yearTarget({ year: 1988, publicationYear: ' 1988 ', originalReleaseYear: '1988', releaseYear: 1988 });
      const stable = chain(sale(), equivalent);
      expect(stable.handle).not.toBeNull(); expect(stable.verified.verified).toBe(true);
      expect(stable.wire.identityApproval.targetFingerprint).toBe(result.wire.identityApproval.targetFingerprint);
      expect(stable.wire.identityApproval.sourceFactsHash).toBe(result.wire.identityApproval.sourceFactsHash);
      expect(getVerifiedIdentityApproval(result.normalized.sale, equivalent, IMAGE)).not.toBeNull();
    });
    it.each(['originalReleaseYear', 'releaseYear'])('rejects a yearless target replay with changed %s', alias => {
      const target = yearTarget({ [alias]: '1988' }), changed = yearTarget({ [alias]: '1989' });
      const result = chain(sale(), target);
      expect(result.handle).not.toBeNull(); expect(result.verified.verified).toBe(true);
      expect(getVerifiedIdentityApproval(result.verified.sale, target, IMAGE)).not.toBeNull();
      expect(getVerifiedIdentityApproval(result.normalized.sale, target, IMAGE)).not.toBeNull();
      expect(getVerifiedIdentityApproval(result.verified.sale, changed, IMAGE)).toBeNull();
      expect(getVerifiedIdentityApproval(result.normalized.sale, changed, IMAGE)).toBeNull();
      const replay = normalizeAnalysisMarketSale(result.wire, NOW, { target: changed, signingKey: KEY });
      expect(replay.valuationEligible).toBe(false);
      expect(getVerifiedIdentityApproval(replay.sale, changed, IMAGE)).toBeNull();
    });
    it('rejects independent opposing aliases without minting or transferring approval', () => {
      for (let left = 0; left < aliases.length; left++) for (let right = left + 1; right < aliases.length; right++) {
        const target = yearTarget({ [aliases[left]]: '1988', [aliases[right]]: '1989' });
        const result = chain(sale(), target);
        expect(result.handle).toBeNull(); expect(result.sealed.identityApproval).toBeUndefined();
        expect(result.verified.verified).toBe(true); expect(result.normalized.valuationEligible).toBe(false);
        expect(getVerifiedIdentityApproval(result.normalized.sale, target, IMAGE)).toBeNull();
      }
    });
    it('keeps oversized and non-scalar original aliases conservative rather than clipping or projecting a year', () => {
      for (const alias of aliases) for (const original of [`1988${'x'.repeat(4_000)}`, ['1988'], { value: '1988' }, true]) {
        const target = yearTarget({ [alias]: original });
        const result = chain(sale(), target);
        expect(result.handle).toBeNull(); expect(result.sealed.identityApproval).toBeUndefined();
        expect(result.normalized.valuationEligible).toBe(false);
        expect(getVerifiedIdentityApproval(result.normalized.sale, target, IMAGE)).toBeNull();
      }
    });
  });
  it('preserves legacy signing and omits ComicConnect-only image facts when absent on other sources', () => {
    const row = sale({ sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', marketplace: 'ebay',
      saleId: '176000000100', url: 'https://ebay.com/itm/176000000100', visualReviewFinalDecision: undefined, visualExecution: undefined });
    // Explicit undefined is an invalid new enum carrier, not absent legacy data.
    delete row.visualReviewFinalDecision;
    const handle = mint(row, TARGET, review({ finalDecision: undefined }));
    expect(handle).not.toBeNull();
    const sealed = sealCanonicalObservation('sold_comps', row, { acquiredAt: NOW, signingKey: KEY, identityApproval: handle });
    const payload = JSON.parse(Buffer.from(sealed.provenanceToken!.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.facts).not.toHaveProperty('candidateImageUrls');
    expect(verifyCanonicalObservation({ provenanceToken: sealed.provenanceToken }, { now: NOW, signingKey: KEY }).verified).toBe(true);
  });
});
