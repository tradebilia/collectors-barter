import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import type { ComparableTarget, MarketSale } from './testAiComparableEngine';
import { isCompletedSaleCandidate, scoreComparable } from './testAiComparableEngine';
import { evaluateAdapterEconomicPolicy, hasMeaningfulTransactionIdentity, signedTransactionLotConflict, transactionIdentity } from './testAiEconomicIntegrity';
import { evaluateSoldCompPriceSafety } from '../shared/testAiSoldCompSafety';
import { nullableTestAiPrice } from '../shared/testAiEvidenceNormalization';
import { isRetiredTestAiObservation } from '../shared/testAiRetiredSources';
import { getVerifiedIdentityApproval, getVerifiedCurrentMarketContextApproval, hasVerifiedMercariUndatedSale, transferVerifiedIdentityApproval, transferVerifiedCurrentMarketContextApproval, verifyCanonicalObservation,
  MERCARI_REPORTED_SOLD_PRICE_BASIS } from './testAiCanonicalObservation';
import { randomUUID } from 'node:crypto';
import { hasStrongVisualContradiction, highScoreVisualAdmission, isNonMaterialComicProtectiveSleeveDifference, isNonMaterialComicSignaturePresentationDifference, isNonMaterialComicUnlabeledClearHolderDifference } from '../shared/testAiHighScoreAdmission';
import { hasCandidateImageReference } from '../shared/testAiCandidateImages';
import { isConfirmedCurrentMarketVisualMatch } from '../shared/testAiMarketContext';
import { FINAL_VALUATION_USE_VERSION, boundedFinalSourceCorrelation, makeFinalAuditRef,
  boundedFinalDisplayCorrelation, boundedDiagnosticVisualExecution, retainServerNormalizationReport, structuredSourceAdmissionBlocker,
  type NormalizationBlockerCode, type ValuationUseSide } from '../shared/testAiValuationUse';

/**
 * The Test AI client may transport marketplace observations, but it never gets
 * to promote an observation into valuation evidence. This module is the
 * server-side admission decision used immediately before snapshot creation.
 */
export const COMPLETED_SALE_SOURCE_DEFAULTS: Record<string, { priceBasis: NonNullable<MarketSale['priceBasis']>; statusBasis: string }> = {
  sold_comps: { priceBasis: 'sold', statusBasis: 'Sold-Comps completed-sale endpoint' },
  mercari_sold_comps: { priceBasis: 'sold', statusBasis: MERCARI_REPORTED_SOLD_PRICE_BASIS },
  '130point': { priceBasis: 'sold', statusBasis: '130point completed-sale endpoint' },
  the_card_api: { priceBasis: 'sold', statusBasis: 'The Card API completed-sale endpoint' },
  cardsight_ai: { priceBasis: 'sold', statusBasis: 'Cardsight.ai completed-sale endpoint' },
  pokemon_price_tracker: { priceBasis: 'unknown', statusBasis: 'Pokémon Price Tracker individual soldListings record' },
  lelands: { priceBasis: 'realized', statusBasis: 'Lelands realized-auction endpoint' },
  pristine_auction: { priceBasis: 'realized', statusBasis: 'Pristine Auction realized-auction endpoint' },
  collect_auction: { priceBasis: 'realized', statusBasis: 'Collect Auctions completed-sale endpoint via Parse.bot' },
  sirius_sports_auctions: { priceBasis: 'realized', statusBasis: 'Sirius closed-lot prices-realized archive' },
  pcgs_auction_results: { priceBasis: 'realized', statusBasis: 'PCGS auction-prices-realized endpoint' },
  weiss: { priceBasis: 'closed', statusBasis: 'Weiss completed-lot endpoint with final leading bid' },
};

const RESTRICTIVE_DISPOSITIONS = new Set<NonNullable<MarketSale['evidenceDisposition']>>([
  'warning_review',
  'context_only',
  'rejected_objective_conflict',
  'omitted_by_cap',
  'not_visually_reviewed_window',
]);

function sourceKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}
function isAutographTarget(target: ComparableTarget | undefined): boolean {
  const category = sourceKey(target?.category);
  const itemType = sourceKey(target?.itemType);
  return category === 'autographs' || itemType === 'signed_item' || itemType === 'autograph';
}
function isOriginalArtTarget(target: ComparableTarget | undefined): boolean {
  return sourceKey(target?.category) === 'comics'
    && ['original_art', 'comic_original_art', 'comics_original_art'].includes(sourceKey(target?.itemType));
}

function safeText(value: unknown, maximum = 600): string | null {
  const text = typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim();
  return text ? text.slice(0, maximum) : null;
}

const ILLIQUID_MARKET_EXTENSION_CATEGORIES = new Set([
  'stamps',
  'vintage_toys',
  'autographs',
  'movies',
  'music',
  'disney_pins',
  'coins',
  'comics',
]);

function normalizedDate(value: unknown, nowMs: number, options?: { category?: string | null; allowIlliquidExtension?: boolean; strict365Days?: boolean }): { date: string | null; recency: NonNullable<MarketSale['recency']> } {
  const text = safeText(value, 120);
  if (!text) return { date: null, recency: 'undated' };
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed) || parsed > nowMs) return { date: null, recency: 'undated' };
  const ageDays = Math.floor((nowMs - parsed) / 86_400_000);
  if (options?.strict365Days) return { date: new Date(parsed).toISOString(),
    recency: nowMs - parsed <= 365 * 86_400_000 ? 'recent' : 'historical' };
  if (ageDays <= 365) return { date: new Date(parsed).toISOString(), recency: 'recent' };
  const category = sourceKey(options?.category);
  const canExtend = Boolean(options?.allowIlliquidExtension && ILLIQUID_MARKET_EXTENSION_CATEGORIES.has(category) && ageDays <= 730);
  return { date: new Date(parsed).toISOString(), recency: canExtend ? 'extended' : 'historical' };
}

function knownCurrency(value: unknown): string | null {
  const currency = safeText(value, 12)?.toUpperCase() ?? null;
  return currency && /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function normalizedPriceBasis(value: unknown): NonNullable<MarketSale['priceBasis']> {
  const basis = safeText(value, 32)?.toLowerCase();
  return basis === 'realized' || basis === 'sold' || basis === 'closed' ? basis : 'unknown';
}

function normalizedVisualStatus(value: unknown): NonNullable<MarketSale['visualReviewStatus']> {
  return value === 'match' || value === 'rough_match' || value === 'mismatch' || value === 'unreadable' || value === 'not_reviewed'
    ? value
    : 'not_reviewed';
}

function uniqueReasons(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => String(value ?? '').trim()).filter(Boolean))].slice(0, 20);
}

function isHistoricalAgeReason(reason: string): boolean {
  return /(?:sale date is older than one year|sale is outside the current-date policy window|outside the current date policy window)/i.test(reason.trim());
}

export type MarketEvidenceDecision = {
  sale: MarketSale;
  valuationEligible: boolean;
  reasons: string[];
};

export type MarketNormalizationOptions = {
  signingKey?: string; category?: string | null; target?: ComparableTarget; allowIlliquidExtension?: boolean;
  side?: ValuationUseSide; analysisRunId?: string; intakeOrdinal?: number;
};

/**
 * Fail closed for valuation while preserving every supplied row for the audit.
 * A known trusted completed-sale adapter may supply its fixed semantics, but an
 * arbitrary client record cannot self-attest its status, price basis, or date.
 */
export function normalizeAnalysisMarketSale(input: MarketSale, now = new Date(), options?: MarketNormalizationOptions): MarketEvidenceDecision {
  const nowMs = now.getTime();
  // A browser may carry an observation back from a source panel for display,
  // but it may not establish completed-sale facts. Rebuild the trusted facts
  // only when the short-lived server provenance reference verifies.
  const verification = verifyCanonicalObservation(input, { now, signingKey: options?.signingKey });
  const trustedInput = verification.verified ? verification.sale : input;
  const sourceId = sourceKey(trustedInput.sourceId || trustedInput.marketplace);
  const retiredSource = isRetiredTestAiObservation(input, options?.category) || isRetiredTestAiObservation(trustedInput, options?.category);
  const mercariSourceIdentityMissing = sourceId === 'mercari_sold_comps'
    && !hasMeaningfulTransactionIdentity(trustedInput);
  const sourceDefault = COMPLETED_SALE_SOURCE_DEFAULTS[sourceId];
  // PCGS Auction Prices Realized has an intentionally narrower policy than the
  // general illiquid-market extension. Exact-grade PCGS rows older than one
  // year are useful for movement/trend context, but never become a current
  // value merely because no newer sale is available.
  const isPcgsAuctionResult = sourceId === 'pcgs_auction_results';
  const isPokemonPriceTracker = sourceId === 'pokemon_price_tracker';
  const isComicConnect = sourceId === 'comicconnect';
  const isIconicAuctions = sourceId === 'iconic_auctions';
  const dateInfo = normalizedDate(trustedInput.date, nowMs, {
    ...options,
    // ComicConnect's archive search windows are not current-value authority.
    // Its newly signed older Matches stay historic, including bulk fallback.
    strict365Days: isPokemonPriceTracker || isComicConnect || isIconicAuctions,
    allowIlliquidExtension: Boolean(options?.allowIlliquidExtension && !isPcgsAuctionResult && !isPokemonPriceTracker && !isComicConnect && !isIconicAuctions),
  });
  const price = nullableTestAiPrice(trustedInput.price);
  const currency = knownCurrency(trustedInput.currency);
  const declaredStatus = trustedInput.saleStatus;
  const saleStatus: NonNullable<MarketSale['saleStatus']> = declaredStatus === 'completed' || declaredStatus === 'closed'
    ? 'completed'
    : declaredStatus === 'active'
      ? 'active'
      : 'unknown';
  const priceBasis = normalizedPriceBasis(trustedInput.priceBasis);
  const resolvedPriceBasis = priceBasis;
  const buyerPremium = trustedInput.buyerPremium === 'included' || trustedInput.buyerPremium === 'excluded'
    ? trustedInput.buyerPremium
    : 'unknown';
  const visualReviewStatus = normalizedVisualStatus(trustedInput.visualReviewStatus);
  // Autographs use broad market-range context, not exact-image identity. The
  // source filter marks these rows as not required; do not re-enable a
  // Mercari visual approval requirement at the final audit boundary.
  const autographNoVisual = isAutographTarget(options?.target) && sourceId === 'mercari_sold_comps';
  const originalArtNoVisual = isOriginalArtTarget(options?.target) && sourceId === 'sold_comps'
    && String(trustedInput.visualRequirement ?? '').startsWith('not_required_original_art');
  const signedItemNoVisual = !isPokemonPriceTracker && isAutographTarget(options?.target) && (autographNoVisual
    || trustedInput.visualRequirement === 'not_required'
    || String(trustedInput.visualRequirement ?? '').startsWith('not_required_autograph'));
  // A transported image can impose a hold, never grant signed approval. Preserve
  // this requirement on the successor even when canonical facts omit the photo.
  const imageReviewRequired = !originalArtNoVisual && !signedItemNoVisual && hasCandidateImageReference(input);
  const visualRequirement = originalArtNoVisual ? 'not_required_original_art'
    : signedItemNoVisual ? 'not_required'
    : isPokemonPriceTracker ? 'required'
    : imageReviewRequired ? 'required'
    : mercariSourceIdentityMissing ? 'not_required'
    : sourceId === 'mercari_sold_comps' || trustedInput.visualRequirement === 'required' ? 'required' : 'not_required';
  const requiresFinalVisual = !originalArtNoVisual && !signedItemNoVisual
    && (visualRequirement === 'required' || /^not_required_/.test(String(trustedInput.visualRequirement ?? '')));
  // Source-route targets can carry the actual reviewed image as imageUrl.
  // An explicit binding always wins; verification still checks its fingerprint.
  const targetImageReference = options?.target?.approvalTargetImageReference ?? options?.target?.imageUrl;
  const identityApproval = verification.verified && options?.target
    ? getVerifiedIdentityApproval(trustedInput, options.target, targetImageReference)
    : null;
  const contextApproval = verification.verified && options?.target
    ? getVerifiedCurrentMarketContextApproval(trustedInput, options.target, targetImageReference)
    : null;
  const hakesVisualApproval = verification.verified && sourceId === 'hakes'
    && trustedInput.evidenceDisposition === 'valuation_eligible'
    && trustedInput.visualReviewStatus === 'match'
    && (trustedInput as MarketSale & { visualExecutionState?: 'completed' }).visualExecutionState === 'completed'
    && (trustedInput.visualExecution as { state?: string } | undefined)?.state === 'completed';
  const finalVisualApproval = Boolean(identityApproval || hakesVisualApproval);
  const mercariUndated = Boolean(identityApproval && options?.target
    && hasVerifiedMercariUndatedSale(trustedInput, options.target, targetImageReference));
  const mercariAutographUndated = Boolean(autographNoVisual && verification.verified
    && trustedInput.saleDatePolicy === 'mercari_undated_sold_v1'
    && trustedInput.date === null && trustedInput.saleStatus === 'completed'
    && trustedInput.priceBasis === 'sold' && trustedInput.evidenceDisposition === 'valuation_eligible');
  const transactionLotConflict = verification.verified && signedTransactionLotConflict(options?.target, trustedInput);
  const nonMaterialComicSignaturePresentation = sourceKey(options?.target?.category) === 'comics'
    && isNonMaterialComicSignaturePresentationDifference(input.visualDifferences);
  const nonMaterialComicProtectiveSleeve = sourceKey(options?.target?.category) === 'comics'
    && isNonMaterialComicProtectiveSleeveDifference(input.visualDifferences);
  const nonMaterialComicUnlabeledClearHolder = sourceKey(options?.target?.category) === 'comics'
    && isNonMaterialComicUnlabeledClearHolderDifference(input.visualDifferences);
  const nonMaterialComicPresentation = nonMaterialComicSignaturePresentation || nonMaterialComicProtectiveSleeve || nonMaterialComicUnlabeledClearHolder;
  const finalVisualDecision = candidateVisualFinalDecision(trustedInput);
  const visualInconclusive = finalVisualDecision === 'inconclusive';
  const visualMismatch = finalVisualDecision !== undefined ? finalVisualDecision === 'no_match'
    : visualReviewStatus === 'mismatch' && !nonMaterialComicPresentation;
  // Preserve the trusted-row identity path for normal signed visual approvals.
  // A separate transported-row probe is used only to carry the explicit,
  // non-authoritative metadata score into the bounded unresolved-visual rule.
  const identityProbe = options?.target ? scoreComparable(options.target, { ...trustedInput, identityApproval: undefined }).identityAdmission : null;
  const transportedIdentityProbe = options?.target ? scoreComparable(options.target, { ...input, identityApproval: undefined }).identityAdmission : null;
  const highScoreVisualUncertaintyAdmission = Boolean((identityProbe?.basis === 'high_score_visual_uncertainty'
    || transportedIdentityProbe?.basis === 'high_score_visual_uncertainty')
    && highScoreVisualAdmission({ metadataMatchScore: input.metadataMatchScore, visualReviewStatus: nonMaterialComicPresentation ? 'unreadable' : input.visualReviewStatus ?? visualReviewStatus,
      requiredVisualReview: requiresFinalVisual,
      completedVisualMatch: finalVisualApproval && isConfirmedCurrentMarketVisualMatch(trustedInput),
      strongVisualContradiction: finalVisualDecision !== undefined ? finalVisualDecision !== 'match'
        : visualMismatch || hasStrongVisualContradiction(input.visualDifferences) }).eligible
    // Even a completed visual Match cannot replace the private signed approval
    // at this boundary. Scores never clear a required-approval failure.
    && !requiresFinalVisual
    && !visualMismatch
    && !['rejected_objective_conflict', 'omitted_by_cap', 'not_visually_reviewed_window'].includes(String(trustedInput.evidenceDisposition)));
  // A signed visual approval proves that the reviewed images matched, but it
  // must not override a contradictory structured identity on an undated
  // Mercari sale. Re-run the canonical comparable identity check without the
  // transported approval and retain only explicit hard-conflict blockers. This
  // preserves sparse-but-compatible candidates while preventing a wrong grade,
  // catalog/card number, athlete/title identity, or bundle from becoming an
  // authoritative undated valuation.
  const mercariUndatedIdentityProbe = mercariUndated && !autographNoVisual && options?.target
    ? scoreComparable(options.target, { ...trustedInput, identityApproval: undefined })
    : null;
  const mercariUndatedIdentityConflictCodes = new Set([
    'CATALOG_NUMBER_CONFLICT',
    'CATEGORY_IDENTITY_CONFLICT',
    'UNIVERSAL_IDENTITY_CONFLICT',
    'VARIANT_CONFLICT',
    'GRADE_ADJACENT',
    'CERTIFICATION_ADJACENT',
  ]);
  const mercariUndatedIdentityConflicts = mercariUndatedIdentityProbe
    ? (mercariUndatedIdentityProbe.identityAdmission?.blockerCodes ?? []).filter((code) => mercariUndatedIdentityConflictCodes.has(code))
    : [];
  const mercariUndatedIdentityConflict = mercariUndatedIdentityConflicts.length > 0;
  // Availability and authority are separate facts. A failed signature/approval
  // check does not mean the supplied ID or URL is missing. It still fails the
  // provenance gate; only verified identity can authorize valuation.
  const transactionIdentityAvailable = hasMeaningfulTransactionIdentity(trustedInput);
  const transactionIdentityPresent = verification.verified && transactionIdentityAvailable;
  const economics = evaluateAdapterEconomicPolicy({ ...trustedInput, sourceAdapter: sourceId, priceBasis: resolvedPriceBasis,
    buyerPremium, recency: dateInfo.recency });
  const statedTradeValue = options?.target?.statedTradeValue;
  const priceSafety = evaluateSoldCompPriceSafety(typeof statedTradeValue === 'number' && Number.isFinite(statedTradeValue)
    && statedTradeValue >= 0 ? statedTradeValue : undefined, price ?? NaN, { sourceId });
  // Original Art Sold-Comps are explicitly broad-market evidence for a
  // generally one-of-one object. A stale or aspirational target estimate
  // must not suppress a positively evidenced completed sale; artist identity,
  // non-original evidence, provenance, price, currency, date, and transaction
  // safeguards remain enforced below and by the comparable engine.
  const highValuePriceConflict = priceSafety.applies
    && priceSafety.status !== 'accepted'
    && !isOriginalArtTarget(options?.target);
  const inputReasons = Array.isArray(trustedInput.evidenceReasons) ? trustedInput.evidenceReasons.map((reason) => safeText(reason, 300)).filter((reason): reason is string => Boolean(reason)) : [];
  const ageOnlyHistoricalContext = trustedInput.evidenceDisposition === 'context_only'
    && dateInfo.recency === 'historical'
    && inputReasons.length > 0
    && inputReasons.every(isHistoricalAgeReason);
  const restrictiveInputDisposition = RESTRICTIVE_DISPOSITIONS.has(trustedInput.evidenceDisposition as NonNullable<MarketSale['evidenceDisposition']>)
    && !ageOnlyHistoricalContext
    ? trustedInput.evidenceDisposition
    : null;
  const reasons = [...inputReasons, ...verification.reasons].filter((reason) => !mercariSourceIdentityMissing
    || (!/server provenance is not verified/i.test(reason)
      && !/source record/i.test(reason)
      && !/provider record ID|listing\/transaction URL/i.test(reason)));

  if (retiredSource) reasons.push('retired marketplace source is excluded from analysis and valuation');
  if (!verification.verified) reasons.push(mercariSourceIdentityMissing
    ? 'Mercari source identity is unavailable; retained as current-market context only and excluded from valuation.'
    : 'server provenance is not verified; browser-carried source facts cannot influence valuation');
  if (!safeText(trustedInput.title, 600)) reasons.push('missing marketplace title');
  if (price === null || !Number.isFinite(price) || price <= 0) reasons.push('missing or non-positive realized price');
  if (!currency) reasons.push('sale currency is unknown; retained as context only');
  else if (currency !== 'USD') reasons.push(`unsupported currency ${currency}; retained as context only`);
  if (saleStatus !== 'completed') reasons.push(saleStatus === 'active' ? 'active asking listing is not a completed sale' : 'completed-sale status is not verifiable for this source');
  if (resolvedPriceBasis === 'unknown') reasons.push('price basis is not verifiable as sold, closed, or realized');
  if (economics.reason) reasons.push(economics.reason);
  if (!transactionIdentityAvailable && !mercariSourceIdentityMissing) reasons.push('meaningful observed provider record ID or valid listing/transaction URL is missing; retained as context only');
  if (highValuePriceConflict && priceSafety.reason) reasons.push(priceSafety.reason);
  if (mercariUndated) reasons.push('Qualified undated Mercari exception: sale date remains Unknown; timing is unverified and sold=true reported sold price is used as reported, not proof of a recent sale or a private accepted-offer amount.');
  if (mercariUndatedIdentityConflict) {
    const details = (mercariUndatedIdentityProbe?.identityAdmission?.reasonDetails ?? []).filter((reason) => /differs|conflict|bundle|lot|grade|certif/i.test(reason)).slice(0, 3);
    reasons.push(`Mercari undated candidate identity conflicts with the target; signed visual approval cannot override ${details?.join('; ') || mercariUndatedIdentityConflicts.join(', ')}.`);
  }
  if (mercariAutographUndated) reasons.push('Qualified Autographs market-context exception: exact visual review is not required; the verified sold=true reported price remains usable market evidence while sale date remains Unknown.');
  if (dateInfo.recency === 'undated' && !mercariUndated && !mercariAutographUndated) reasons.push('sale date is missing, invalid, or future-dated');
  if (dateInfo.recency === 'historical') reasons.push('sale date is older than one year');
  if (dateInfo.recency === 'extended') reasons.push('sale date is older than one year and is admitted only under the labeled illiquid-market extension policy');
  if (visualInconclusive) reasons.push('final visual decision is inconclusive; retained for review and not admitted to current or historic value');
  if (visualMismatch) reasons.push(`visual comparison requires review${trustedInput.visualReviewRationale ? `: ${safeText(trustedInput.visualReviewRationale, 300)}` : ''}`);
  if (requiresFinalVisual && (visualReviewStatus !== 'match' || !finalVisualApproval) && !highScoreVisualUncertaintyAdmission) reasons.push('a required visual identity review has no valid server-final target/source/image-bound approval; retained for review');
  if (transactionLotConflict) reasons.push('signed transaction quantity or explicit lot/bundle sale form is not a single retail product; no guessed unit price is used');
  if (restrictiveInputDisposition) reasons.push(`source disposition retained: ${restrictiveInputDisposition}`);

  // Age changes the destination, not the authenticity of a completed sale.
  // Preserve every other existing financial, source and visual safeguard.
  const financiallyEligible = !retiredSource && verification.verified
    // A signed target/image-bound visual approval supersedes stale pre-visual
    // source disposition labels. Provenance, price, completion, currency,
    // identity reference, visual mismatch, and lot checks remain mandatory.
    && (!restrictiveInputDisposition || finalVisualApproval || highScoreVisualUncertaintyAdmission)
    && price !== null
    && Number.isFinite(price)
    && price > 0
    && currency === 'USD'
    && saleStatus === 'completed'
    && resolvedPriceBasis !== 'unknown'
    && economics.eligible
    && transactionIdentityPresent
    && !highValuePriceConflict
    && !visualMismatch
    && !visualInconclusive
    && !transactionLotConflict
    && !mercariUndatedIdentityConflict
    && (!requiresFinalVisual || (visualReviewStatus === 'match' && finalVisualApproval || highScoreVisualUncertaintyAdmission));
  const valuationEligible = financiallyEligible
    && (sourceId === 'mercari_sold_comps' ? (mercariUndated || mercariAutographUndated) : dateInfo.recency === 'recent' || dateInfo.recency === 'extended');
  const historicMarketContextEligible = financiallyEligible
    && (dateInfo.recency === 'historical' || dateInfo.recency === 'extended');
  // Mirror the actual terms above, not free-form provider/visual rationale.
  // Missing title is deliberately not a term of the existing eligibility gate.
  const blockerCodes: NormalizationBlockerCode[] = [];
  if (!verification.verified && !mercariSourceIdentityMissing) blockerCodes.push('PROVENANCE_UNVERIFIED');
  if (restrictiveInputDisposition && !highScoreVisualUncertaintyAdmission) blockerCodes.push('SOURCE_DISPOSITION_RESTRICTIVE');
  if (price === null || !Number.isFinite(price) || price <= 0) blockerCodes.push('INVALID_PRICE');
  if (!currency) blockerCodes.push('UNKNOWN_CURRENCY');
  else if (currency !== 'USD') blockerCodes.push('UNSUPPORTED_CURRENCY');
  if (saleStatus !== 'completed') blockerCodes.push('NOT_COMPLETED');
  if (resolvedPriceBasis === 'unknown') blockerCodes.push('UNKNOWN_PRICE_BASIS');
  if (economics.blocker) blockerCodes.push(economics.blocker);
  if (!transactionIdentityAvailable && !mercariSourceIdentityMissing) blockerCodes.push('TRANSACTION_IDENTITY_MISSING');
  if (priceSafety.applies && priceSafety.status === 'too_low') blockerCodes.push('HIGH_VALUE_PRICE_TOO_LOW');
  if (priceSafety.applies && priceSafety.status === 'too_high') blockerCodes.push('HIGH_VALUE_PRICE_TOO_HIGH');
  if (dateInfo.recency === 'undated' && !mercariUndated && !mercariAutographUndated) blockerCodes.push('INVALID_DATE');
  if (dateInfo.recency === 'historical') blockerCodes.push('HISTORICAL_DATE');
  if (visualMismatch) blockerCodes.push('VISUAL_MISMATCH');
  if (visualInconclusive && !blockerCodes.includes('REQUIRED_APPROVAL_MISSING')) blockerCodes.push('REQUIRED_APPROVAL_MISSING');
  if (transactionLotConflict) blockerCodes.push('TRANSACTION_LOT_CONFLICT');
  if (transactionLotConflict && identityApproval) blockerCodes.push('APPROVED_LOT_CONFLICT');
  if (requiresFinalVisual && (visualReviewStatus !== 'match' || !finalVisualApproval) && !highScoreVisualUncertaintyAdmission) blockerCodes.push('REQUIRED_APPROVAL_MISSING');
  // These remain valid reasons NOT to use an ask as a completed sale. Only a
  // separately minted target/source/image-bound context approval can establish
  // the independent asking destination; no browser eligibility flag is read.
  const saleOnlyContextCodes = new Set<NormalizationBlockerCode>([
    'SOURCE_DISPOSITION_RESTRICTIVE', 'NOT_COMPLETED', 'UNKNOWN_PRICE_BASIS',
    'AUCTION_AMOUNT_UNRESOLVED', 'REQUIRED_APPROVAL_MISSING', 'INVALID_DATE', 'HISTORICAL_DATE',
  ]);
  const currentMarketContextEligible = Boolean(contextApproval && sourceId === 'cardsight_ai'
    && saleStatus === 'active' && restrictiveInputDisposition === 'context_only'
    && currency === 'USD' && price !== null && price > 0 && transactionIdentityPresent
    && !highValuePriceConflict && !transactionLotConflict && !visualMismatch && !visualInconclusive
    && isConfirmedCurrentMarketVisualMatch(trustedInput)
    && blockerCodes.every(code => saleOnlyContextCodes.has(code)));
  const warningCodes: string[] = [];
  if (!safeText(trustedInput.title, 600)) warningCodes.push('MISSING_TITLE');
  if (economics.warning) warningCodes.push(economics.warning);
  if (verification.verified && !transactionIdentity(trustedInput).providerRecordId && transactionIdentity(trustedInput).listingUrl) warningCodes.push('LISTING_REFERENCE_EVENT_AMBIGUITY');
  if (dateInfo.recency === 'extended') warningCodes.push('ILLIQUID_EXTENSION_DIAGNOSTIC');
  if (mercariUndated) warningCodes.push('MERCARI_UNDATED_TIMING_UNVERIFIED', 'MERCARI_SOLD_TRUE_PRICE_AS_REPORTED');
  const sourceCorrelation = boundedFinalSourceCorrelation(input);
  const analysisIntake = {
    version: FINAL_VALUATION_USE_VERSION,
    auditRef: makeFinalAuditRef({ side: options?.side, analysisRunId: options?.analysisRunId ?? randomUUID(),
      intakeOrdinal: options?.intakeOrdinal ?? 0, sourceCorrelation,
      displayCorrelation: boundedFinalDisplayCorrelation(input.displayCorrelation),
      verifiedObservationId: verification.verified ? trustedInput.observationId : null,
      verifiedCanonicalTransactionId: verification.verified ? trustedInput.canonicalTransactionId : null }),
    sourceAdmission: {
      reportedDisposition: safeText(input.evidenceDisposition, 80),
      reportedVisualReviewStatus: safeText(input.visualReviewStatus, 40),
      verifiedSourceId: verification.verified ? sourceId || null : null,
      verifiedSourceDisposition: verification.verified ? safeText(trustedInput.evidenceDisposition, 80) : null,
      verification: verification.verified ? 'verified' as const : 'unverified' as const,
      normalizationEligible: valuationEligible, historicMarketContextEligible, currentMarketContextEligible, blockerCodes,
      sourceBlockers: blockerCodes.map((code) => structuredSourceAdmissionBlocker(code,
        code === 'PROVENANCE_UNVERIFIED'
          ? verification.reasons[0]
          : uniqueReasons(reasons).find((reason) => reason.includes(code)))),
      ...(input.approvalFailure ? { approvalFailure: input.approvalFailure } : {}),
      warningCodes,
      reasonDetails: uniqueReasons(reasons).slice(0, 40),
    },
  };
  const evidenceDisposition: NonNullable<MarketSale['evidenceDisposition']> = valuationEligible
    ? 'valuation_eligible'
    : highScoreVisualUncertaintyAdmission && dateInfo.recency === 'historical'
      ? 'context_only'
    : restrictiveInputDisposition === 'rejected_objective_conflict'
      ? 'rejected_objective_conflict'
      : restrictiveInputDisposition === 'omitted_by_cap'
        ? 'omitted_by_cap'
        : restrictiveInputDisposition === 'not_visually_reviewed_window'
          ? 'not_visually_reviewed_window'
          : restrictiveInputDisposition === 'warning_review' || visualReviewStatus === 'mismatch'
            ? 'warning_review'
            : 'context_only';

  const sale: MarketSale = {
    title: safeText(trustedInput.title, 600),
    price,
    currency,
    date: dateInfo.date,
    recency: dateInfo.recency,
    ...(verification.verified && trustedInput.saleDatePolicy ? { saleDatePolicy: trustedInput.saleDatePolicy } : {}),
    marketplace: safeText(trustedInput.marketplace, 160),
    originMarketplace: safeText(trustedInput.originMarketplace, 160),
    sourceId: verification.verified ? sourceId || null : null,
    sourceAdapter: verification.verified ? (trustedInput.sourceAdapter ?? sourceId ?? null) : null,
    // These optional fields are signed facts, not display-only metadata.
    // Dropping either invalidates private approval transfer to this successor.
    ...(verification.verified && trustedInput.sourceEndpoint ? { sourceEndpoint: trustedInput.sourceEndpoint } : {}),
    ...(verification.verified && trustedInput.listingType ? { listingType: trustedInput.listingType } : {}),
    sourceLabel: verification.verified
      ? safeText(trustedInput.sourceLabel, 160)
      : mercariSourceIdentityMissing
        ? 'Mercari — context only; source identity unavailable'
        : 'Unverified client observation',
    saleId: safeText(trustedInput.saleId, 240),
    url: safeText(trustedInput.url, 1_500),
    saleStatus,
    completedStatusBasis: safeText(trustedInput.completedStatusBasis, 240) || sourceDefault?.statusBasis || null,
    priceBasis: resolvedPriceBasis,
    visualRequirement,
    visualReviewStatus,
    ...(finalVisualDecision !== undefined ? { visualReviewFinalDecision: finalVisualDecision } : {}),
    // Verified source text is already signed and bounded. Re-trimming a
    // truncated trailing space changes its facts and loses approval transfer.
    visualReviewRationale: identityApproval || contextApproval
      ? trustedInput.visualReviewRationale ?? null
      : safeText(trustedInput.visualReviewRationale, 300),
    buyerPremium,
    shipping: trustedInput.shipping ?? 'unknown',
    tax: trustedInput.tax ?? 'unknown',
    saleForm: safeText(trustedInput.saleForm, 80),
    lotQuantity: Number.isInteger(Number(trustedInput.lotQuantity)) && Number(trustedInput.lotQuantity) > 0 ? Number(trustedInput.lotQuantity) : null,
    observationId: verification.verified ? trustedInput.observationId ?? null : null,
    canonicalTransactionId: verification.verified ? trustedInput.canonicalTransactionId ?? null : null,
    duplicateStatus: trustedInput.duplicateStatus ?? 'unique',
    provenance: verification.verified ? trustedInput.provenance ?? null : null,
    ...(verification.verified && sourceId === 'pcgs_auction_results' && trustedInput.pcgsIdentityScope
      ? { pcgsIdentityScope: trustedInput.pcgsIdentityScope } : {}),
    evidenceDisposition,
    evidenceReasons: uniqueReasons(reasons),
    ...(identityApproval || contextApproval ? { identityApproval: identityApproval ?? contextApproval } : {}),
    ...(identityApproval || contextApproval ? { visualEvidence: (identityApproval ?? contextApproval)!.decidingEvidence }
      : input.visualEvidence ? { visualEvidence: input.visualEvidence } : {}),
    ...((identityApproval ?? contextApproval)?.candidateIdentityFields !== undefined ? { normalizedStructuredMetadata: trustedInput.normalizedStructuredMetadata } : {}),
    // These remain display diagnostics from the transported source row. They
    // never mint authority, change economic facts, or supply scoring points.
    visualAudit: input.visualAudit,
    visualDifferences: Array.isArray(input.visualDifferences) ? input.visualDifferences.slice(0, 30) : null,
    metadataMatchScore: Number.isFinite(input.metadataMatchScore) ? input.metadataMatchScore : null,
    metadataMatchRank: Number.isInteger(input.metadataMatchRank) ? input.metadataMatchRank : null,
    metadataMatchReasons: Array.isArray(input.metadataMatchReasons) ? input.metadataMatchReasons.slice(0, 40) : null,
    metadataFieldComparisons: Array.isArray(input.metadataFieldComparisons) ? input.metadataFieldComparisons.slice(0, 40) : null,
    metadataRanking: sourceCorrelation.metadataRanking,
    metadataOriginOccurrenceKey: sourceCorrelation.metadataOriginOccurrenceKey,
    metadataUnknownFields: Array.isArray(input.metadataUnknownFields) ? input.metadataUnknownFields.slice(0, 40) : null,
    metadataScoreAwards: Array.isArray(input.metadataScoreAwards) ? input.metadataScoreAwards.slice(0, 40) : null,
    metadataMatchLabel: safeText(input.metadataMatchLabel, 160),
    visualExecution: verification.verified && finalVisualDecision !== undefined
      ? trustedInput.visualExecution : boundedDiagnosticVisualExecution(input.visualExecution),
    reportedVisualExecution: boundedDiagnosticVisualExecution(input.visualExecution),
    displayCorrelation: analysisIntake.auditRef.displayCorrelation,
    analysisIntake,
  };
  if (currentMarketContextEligible && !transferVerifiedCurrentMarketContextApproval(trustedInput, sale)) {
    analysisIntake.sourceAdmission.currentMarketContextEligible = false;
  }
  retainServerNormalizationReport(sale, analysisIntake);
  if ((valuationEligible || historicMarketContextEligible) && identityApproval) transferVerifiedIdentityApproval(trustedInput, sale);
  return { sale, valuationEligible, reasons: sale.evidenceReasons ?? [] };
}

export function normalizeAnalysisMarketSales(inputs: MarketSale[] | null | undefined, now = new Date(), options?: Omit<MarketNormalizationOptions, 'allowIlliquidExtension' | 'intakeOrdinal'>): MarketSale[] {
  const analysisRunId = options?.analysisRunId ?? randomUUID();
  const supportedInputs = (inputs ?? []).filter(input => !isRetiredTestAiObservation(input, options?.category));
  const strict = supportedInputs.map((input, intakeOrdinal) => normalizeAnalysisMarketSale(input, now, { ...options, analysisRunId, intakeOrdinal }).sale)
    .filter(sale => !isRetiredTestAiObservation(sale, options?.category));
  // Reuse actual final admission: a recent wrong-target observation must not
  // suppress a permitted older exact comparable. Without a target, preserve
  // the existing conservative financial-only behavior for legacy callers.
  if (strict.some((sale) => isCompletedSaleCandidate(sale, now.getTime(), options?.target)
    && (!options?.target || scoreComparable(options.target, sale).accepted))) return strict;
  const category = sourceKey(options?.category);
  if (!ILLIQUID_MARKET_EXTENSION_CATEGORIES.has(category)) return strict;
  return supportedInputs.map((input, intakeOrdinal) => normalizeAnalysisMarketSale(input, now, {
    signingKey: options?.signingKey,
    category,
    target: options?.target,
    side: options?.side,
    analysisRunId,
    intakeOrdinal,
    allowIlliquidExtension: true,
  }).sale).filter(sale => !isRetiredTestAiObservation(sale, options?.category));
}
