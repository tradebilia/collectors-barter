import type { MarketSale } from './testAiComparableEngine';
import { transactionIdentity } from './testAiEconomicIntegrity';

/** Mapping policy only. This version is diagnostic, not a new signing domain. */
export const NAMED_SOURCE_MAPPING_POLICY = 'stage6-named-source-mapping-v1' as const;
export type NamedSourceAdapter = 'sold_comps' | 'the_card_api' | 'cardsight_ai' | 'pokemon_price_tracker' | 'lelands'
  | 'pristine_auction' | 'comicconnect' | 'weiss' | 'goldin' | 'hakes' | 'theriaults' | 'iconic_auctions';
export type NamedSourceRole = 'signed_item_relevance' | 'original_art_relevance' | 'source_observation';
export type NamedSourceMappingOptions = {
  partition?: 'sales' | 'context';
  role?: NamedSourceRole;
};
export type NamedSourceEconomicsDiagnostic = {
  policy: typeof NAMED_SOURCE_MAPPING_POLICY;
  convention: 'reported_retail_sale' | 'hammer_excluded' | 'bid_side_unresolved'
    | 'cardsight_sold_buyer_paid' | 'pricing_fixed_ask' | 'active_ask'
    | 'reported_included_total' | 'premium_unresolved' | 'origin_unresolved';
  finalContextOnly: boolean;
  caveats: string[];
};
export type NamedSourceRelevanceDiagnostic = {
  role: NamedSourceRole;
  disposition: MarketSale['evidenceDisposition'];
  reasons: string[];
  valuationEligible: boolean | null;
  identityMatched: boolean | null;
  exclusionReason: string | null;
};
export type MappedNamedSourceRow<T> = T & MarketSale & {
  sourceEconomics: NamedSourceEconomicsDiagnostic;
  sourceRelevance: NamedSourceRelevanceDiagnostic;
};

type SourceRow = Record<string, any>;
const restrictive = new Set(['warning_review', 'context_only', 'rejected_objective_conflict',
  'omitted_by_cap', 'not_visually_reviewed_window']);
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function recordId(...values: unknown[]): string | null {
  for (const value of values) {
    const candidate = typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
    if (candidate && /[a-z0-9]/i.test(candidate) && !/^(unknown|none|null|undefined|n\/?a)$/i.test(candidate)) return candidate;
  }
  return null;
}
function positiveScalar(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}
function inclusion(value: unknown): NonNullable<MarketSale['buyerPremium']> {
  return value === true ? 'included' : value === false ? 'excluded' : 'unknown';
}
/** Explicit reported exclusions only; hammer_plus_premium is not hammer-only. */
export function reportedHammerOrExcluded(row: SourceRow): boolean {
  const basis = text(row.priceBasis)?.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return text(row.buyerPremium)?.toLowerCase() === 'excluded' || Boolean(basis && (
    /^(?:hammer(?: price| bid)?|winning bid|bid side)(?: only| excluded)?$/.test(basis)
    || /(?:excluding|excludes|without) (?:the )?(?:buyer'?s? )?premium\b/.test(basis)
    || /(?:buyer'?s? )?premium (?:excluded|not included)\b/.test(basis)
  ));
}
function actualRole(row: SourceRow, options?: NamedSourceMappingOptions): NamedSourceRole {
  if (options?.role) return options.role;
  const role = row.metadataRanking?.scorerRole;
  if (role === 'signed_item_relevance' || role === 'original_art_relevance') return role;
  if (String(row.visualRequirement ?? '').includes('autograph')) return 'signed_item_relevance';
  if (String(row.visualRequirement ?? '').includes('original_art')) return 'original_art_relevance';
  return 'source_observation';
}

/**
 * Called only on actual server source rows, AFTER existing review/tail partitions.
 * No retrieval, amount arithmetic, identity decision or final approval is performed.
 * Diagnostic fields are not consumed by the verified economic predicate.
 */
export function mapNamedSourceEconomics<T extends SourceRow>(
  adapterId: NamedSourceAdapter, row: T, options?: NamedSourceMappingOptions,
): MappedNamedSourceRow<T> {
  const role = actualRole(row, options);
  const originalReasons: string[] = Array.isArray(row.evidenceReasons) ? [...row.evidenceReasons] : [];
  const mapped: SourceRow = {
    ...row,
    saleId: recordId(row.saleId, row.lotId, row.id),
    date: row.date ?? row.endedAt ?? null,
    url: row.url ?? row.itemUrl ?? null,
    // Currency and selected price are deliberately untouched: never default USD,
    // convert a currency, select a different amount, or calculate a premium.
    sourceRelevance: {
      role, disposition: row.evidenceDisposition ?? null, reasons: originalReasons,
      valuationEligible: typeof row.valuationEligible === 'boolean' ? row.valuationEligible : null,
      identityMatched: typeof row.identityMatched === 'boolean' ? row.identityMatched : null,
      exclusionReason: text(row.exclusionReason),
    } satisfies NamedSourceRelevanceDiagnostic,
  };
  let convention: NamedSourceEconomicsDiagnostic['convention'] = 'premium_unresolved';
  const caveats: string[] = [];
  // No named mapping path is an approval issuer. Retain image verdict/audit and
  // raw provider metadata, but never advertise a copied final approval payload.
  delete mapped.identityApproval;
  const observedCompleted = row.completed === true;
  const eligibleAutographSale = (adapterId === 'sold_comps' || adapterId === 'goldin' && observedCompleted)
    && role === 'signed_item_relevance'
    && options?.partition !== 'context'
    && row.evidenceDisposition === 'valuation_eligible'
    && (adapterId === 'goldin' || row.valuationEligible === true)
    && String(row.visualRequirement ?? '').includes('not_required_autograph');
  const eligibleOriginalArtSale = adapterId === 'sold_comps'
    && role === 'original_art_relevance'
    && options?.partition !== 'context'
    && row.evidenceDisposition === 'valuation_eligible'
    && row.valuationEligible === true
    && String(row.visualRequirement ?? '').startsWith('not_required_original_art');
  const eligibleSpecialMarketSale = eligibleAutographSale || eligibleOriginalArtSale;
  // Goldin's raw flag includes a broad search-title match. The completed lot
  // must use the later signer/object/authentication gate, not that retrieval
  // shortcut. Preserve the raw decision in sourceRelevance above; the actual
  // sale facts still face all Goldin checks below and final normalization.
  const goldinAutographGateApproved = adapterId === 'goldin' && eligibleAutographSale;
  const iconicAutographGateApproved = adapterId === 'iconic_auctions' && observedCompleted
    && role === 'signed_item_relevance' && options?.partition === 'sales'
    && row.sourceId === 'iconic_auctions' && row.evidenceDisposition === 'valuation_eligible'
    && row.hardException !== true && row.visualExecution?.hardExclusion !== true
    && !row.marketUseHoldReasons?.length
    && String(row.visualRequirement ?? '').startsWith('not_required_autograph');
  const goldinVisualValuationApproved = adapterId === 'goldin' && row.evidenceDisposition === 'valuation_eligible';
  let hold = options?.partition === 'context' || restrictive.has(row.evidenceDisposition)
    || !goldinAutographGateApproved && !goldinVisualValuationApproved && !iconicAutographGateApproved
      && (row.valuationEligible === false || Boolean(text(row.exclusionReason)));
  switch (adapterId) {
    case 'sold_comps':
      // Scope is ONLY the existing special completed-endpoint early returns.
      mapped.originMarketplace = 'ebay';
      mapped.saleStatus = 'completed';
      mapped.completedStatusBasis = 'Sold-Comps completed-sale endpoint';
      mapped.priceBasis = 'sold';
      convention = 'reported_retail_sale';
      if (!eligibleSpecialMarketSale) {
        hold = true;
        caveats.push(role === 'original_art_relevance'
          ? 'Original Art is broad context; never a primary comparable.'
          : 'Signed-item source relevance is context unless the server-authorized Autographs valuation gate has passed.');
      }
      break;
    case 'the_card_api': {
      const origin = text(row.platform) ?? text(row.originMarketplace) ?? text(row.marketplace);
      mapped.sourceId = 'the_card_api';
      mapped.sourceAdapter = 'the_card_api';
      mapped.originMarketplace = origin ?? 'unknown_marketplace';
      mapped.saleStatus = row.confirmed === true ? 'completed' : 'unknown';
      mapped.completedStatusBasis = row.confirmed === true ? 'The Card API provider-confirmed final sale' : null;
      if (origin?.toLowerCase() === 'goldin') {
        mapped.originMarketplace = 'goldin';
        mapped.priceBasis = 'realized'; mapped.buyerPremium = 'included';
        convention = 'reported_included_total';
        if (positiveScalar(row.price) === null) { hold = true; caveats.push('The Card API Goldin record did not provide a positive final-sale amount.'); }
        if (String(row.currency ?? '').toUpperCase() !== 'USD') { hold = true; caveats.push('The Card API Goldin record did not report the final sale in USD.'); }
        if (!text(row.date) || !Number.isFinite(Date.parse(text(row.date)!))) { hold = true; caveats.push('The Card API Goldin record did not provide a valid final-sale date.'); }
      } else if (origin?.toLowerCase() === 'ebay') {
        mapped.originMarketplace = 'ebay';
        mapped.priceBasis = 'sold'; mapped.buyerPremium = 'included';
        convention = 'reported_retail_sale';
      } else {
        mapped.priceBasis = 'unknown'; mapped.buyerPremium = 'unknown';
        convention = 'origin_unresolved'; hold = true;
        caveats.push('The Card API origin economics are unresolved; retained as context.');
      }
      if (row.confirmed !== true) hold = true;
      break;
    }
    case 'cardsight_ai': {
      mapped.originMarketplace = text(row.originMarketplace ?? row.marketplace ?? row.source) ?? 'unknown_marketplace';
      const pricingAuction = row.sourceEndpoint === 'pricing'
        && String(row.listingType ?? '').toLowerCase() === 'auction';
      const validDate = Boolean(text(mapped.date) && Number.isFinite(Date.parse(text(mapped.date)!)));
      const completedSale = pricingAuction && observedCompleted && validDate;
      mapped.saleStatus = completedSale ? 'completed' : row.saleStatus === 'active' ? 'active' : 'unknown';
      mapped.completedStatusBasis = completedSale ? 'Cardsight.ai pricing endpoint completed auction reported as buyer-paid amount' : null;
      mapped.priceBasis = completedSale ? 'realized' : 'unknown';
      mapped.buyerPremium = completedSale ? 'included' : 'unknown';
      convention = completedSale ? 'cardsight_sold_buyer_paid' : row.sourceEndpoint === 'marketplace' ? 'active_ask' : 'pricing_fixed_ask';
      if (!completedSale) {
        hold = true;
        caveats.push(row.sourceEndpoint === 'marketplace'
          ? 'Cardsight.ai marketplace endpoint is live asking-price context only.'
          : 'Cardsight.ai fixed / Buy-It-Now pricing is seller asking-price context only.');
      }
      break;
    }
    case 'pokemon_price_tracker': {
      // Projection owns soldDate, listingId, documented USD and venue facts.
      // Never replace a missing individual fact with catalog or generic aliases.
      mapped.saleId = row.saleId ?? null;
      mapped.date = row.date ?? null;
      mapped.url = row.url ?? null;
      const origin = text(row.originMarketplace);
      const providerId = transactionIdentity(mapped).providerRecordId;
      const actualId = Boolean(providerId && !/^server-row:/i.test(providerId)
        && (origin === 'ebay' && !/^fanatics:/i.test(providerId)
          || origin === 'fanatics' && /^fanatics:.+/i.test(providerId)
            && transactionIdentity({ saleId: providerId.slice('fanatics:'.length) }).providerRecordId));
      const date = text(mapped.date);
      const validFacts = row.sourceId === adapterId && row.sourceAdapter === adapterId
        && row.sourceEndpoint === 'soldListings' && (origin === 'ebay' || origin === 'fanatics')
        && typeof row.price === 'number' && Number.isFinite(row.price) && row.price > 0
        && row.currency === 'USD' && date !== null && Number.isFinite(Date.parse(date)) && actualId
        && row.confirmed === true && row.completed === true;
      const acceptedOfferUnknown = origin === 'ebay' && row.bestOfferAccepted !== false;
      const resolved = validFacts && !acceptedOfferUnknown && row.buyerPremium === 'included'
        && row.priceBasis === (origin === 'fanatics' ? 'realized' : 'sold');
      mapped.visualRequirement = 'required';
      mapped.saleStatus = validFacts ? 'completed' : 'unknown';
      mapped.priceBasis = resolved ? row.priceBasis : 'unknown';
      convention = resolved ? origin === 'fanatics' ? 'reported_included_total' : 'reported_retail_sale' : 'premium_unresolved';
      if (!resolved) {
        hold = true;
        caveats.push(acceptedOfferUnknown
          ? 'Pokémon Price Tracker eBay Best Offer final amount is unknown; reported asking amount remains context only.'
          : 'Pokémon Price Tracker individual soldListings identity, completion, date, currency or final-price economics are unresolved.');
      }
      break;
    }
    case 'lelands':
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = observedCompleted ? 'Lelands realized-auction archive' : null;
      mapped.priceBasis = 'realized'; mapped.buyerPremium = inclusion(row.buyersPremiumIncluded);
      convention = mapped.buyerPremium === 'included' ? 'reported_included_total' : 'premium_unresolved';
      if (mapped.buyerPremium !== 'included') { hold = true; caveats.push('Lelands actual inclusion flag does not confirm buyer premium included.'); }
      if (reportedHammerOrExcluded(row)) {
        mapped.buyerPremium = 'excluded'; convention = 'hammer_excluded'; hold = true;
        caveats.push('Lelands reported hammer/excluded basis cannot be overwritten by an inclusion flag; selected amount retained as context.');
      }
      break;
    case 'pristine_auction': {
      const total = positiveScalar(row.totalPrice), selected = positiveScalar(row.price);
      const selectedPositiveTotal = total !== null && selected !== null && total === selected;
      const winningBid = positiveScalar(row.winningBid), reportedPremium = positiveScalar(row.buyerPremium);
      // Equality selects the reported total, but cannot erase known hammer facts.
      // Missing/unknown optional bid or premium is not a contradiction. No fee math.
      const selectedHammer = selected !== null && winningBid === selected && reportedPremium !== null;
      const reportedExcluded = reportedHammerOrExcluded(row) || selectedHammer;
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = observedCompleted ? 'Pristine Auction realized-auction archive' : null;
      mapped.priceBasis = 'realized'; mapped.buyerPremium = reportedExcluded ? 'excluded' : selectedPositiveTotal ? 'included' : 'unknown';
      convention = reportedExcluded ? 'hammer_excluded' : selectedPositiveTotal ? 'reported_included_total' : 'premium_unresolved';
      if (!selectedPositiveTotal) { hold = true; caveats.push('Pristine selected amount is not a valid positive actual total including premium.'); }
      if (reportedExcluded) {
        hold = true;
        caveats.push('Pristine reported hammer/excluded basis or selected winning bid with a positive reported premium contradicts included-total use; selected amount retained as context.');
      }
      break;
    }
    case 'comicconnect':
      mapped.originMarketplace = 'comicconnect';
      mapped.sourceAdapter = row.sourceAdapter ?? 'comicconnect';
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = 'ComicConnect sold archive record with explicit sold amount and date';
      mapped.priceBasis = row.priceBasis ?? 'unknown'; mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = 'reported_retail_sale';
      if (row.identityMatched === false) hold = true;
      if (row.completed === false) { mapped.saleStatus = 'unknown'; hold = true; }
      caveats.push('ComicConnect dates retain final 365-day / conditional 730-day policy; no 36-month current authorization.');
      break;
    case 'weiss':
      mapped.originMarketplace = 'weiss';
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = 'Weiss completed-webcast final leading bid';
      mapped.priceBasis = row.priceBasis ?? 'unknown';
      mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = mapped.buyerPremium === 'excluded'
        ? 'hammer_excluded' : mapped.buyerPremium === 'included' ? 'reported_included_total' : 'premium_unresolved';
      hold = true;
      caveats.push('Weiss final hammer remains context; no premium added.');
      break;
    case 'goldin':
      mapped.originMarketplace = 'goldin';
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = observedCompleted ? 'Goldin Lot Sold record' : null;
      mapped.priceBasis = row.priceBasis ?? 'unknown';
      mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = mapped.buyerPremium === 'included' ? 'reported_included_total' : 'premium_unresolved';
      if (!observedCompleted) {
        hold = true;
        caveats.push('Goldin did not confirm that this lot sold.');
      }
      if (!['sold', 'closed', 'realized'].includes(mapped.priceBasis)) {
        hold = true;
        caveats.push('Goldin did not identify the amount as a completed-sale price.');
      }
      if (positiveScalar(row.price) === null) {
        hold = true;
        caveats.push('Goldin did not provide a positive sale amount.');
      }
      if (row.currency !== 'USD') {
        hold = true;
        caveats.push('Goldin did not report the sale amount in USD.');
      }
      const saleDate = text(mapped.date);
      if (!saleDate || !Number.isFinite(Date.parse(saleDate))) {
        hold = true;
        caveats.push('Goldin did not provide a valid completed-sale date.');
      }
      if (mapped.buyerPremium !== 'included') {
        hold = true;
        caveats.push('Goldin did not confirm that the reported price includes the buyer premium.');
      }
      if (reportedHammerOrExcluded(row)) {
        hold = true;
        mapped.buyerPremium = 'excluded';
        convention = 'hammer_excluded';
        caveats.push('Goldin reported a hammer-only price rather than a price including the buyer premium.');
      }
      break;
    case 'iconic_auctions': {
      mapped.originMarketplace = 'iconic_auctions';
      mapped.saleStatus = observedCompleted ? 'completed' : 'unknown';
      mapped.completedStatusBasis = observedCompleted
        ? 'Iconic exact-lot closed bidding with actual ended date, positive bids and inclusive final price' : null;
      mapped.priceBasis = row.priceBasis === 'closed' || row.priceBasis === 'realized' ? 'closed' : 'unknown';
      mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = mapped.buyerPremium === 'included' ? 'reported_included_total' : 'premium_unresolved';
      const date = text(mapped.date);
      if (!iconicAutographGateApproved || mapped.priceBasis !== 'closed'
        || mapped.buyerPremium !== 'included' || positiveScalar(row.price) === null || row.currency !== 'USD'
        || !date || !Number.isFinite(Date.parse(date)) || Date.parse(date) > Date.now()
        || reportedHammerOrExcluded(row)) {
        hold = true;
        caveats.push('Iconic requires native Autographs admission and a confirmed dated, positive, premium-inclusive USD exact-lot sale; unresolved facts remain context.');
      }
      break;
    }
    case 'hakes':
      mapped.originMarketplace = 'hakes';
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = observedCompleted ? "Hake's completed lot result" : null;
      mapped.priceBasis = row.priceBasis ?? 'unknown';
      mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = mapped.buyerPremium === 'included' ? 'reported_included_total' : 'premium_unresolved';
      if (!observedCompleted) {
        hold = true;
        caveats.push("Hake's did not confirm that this lot was completed.");
      }
      if (!['sold', 'closed', 'realized'].includes(String(mapped.priceBasis).toLowerCase())) {
        hold = true;
        caveats.push("Hake's did not identify the amount as a completed-sale price.");
      }
      if (positiveScalar(row.price) === null) {
        hold = true;
        caveats.push("Hake's did not provide a positive sale amount.");
      }
      if (String(row.currency ?? '').toUpperCase() !== 'USD') {
        hold = true;
        caveats.push("Hake's did not report the sale amount in USD.");
      }
      if (mapped.buyerPremium !== 'included') {
        hold = true;
        caveats.push("Hake's did not confirm that the reported price includes the buyer premium.");
      }
      if (options?.partition !== 'context' && row.evidenceDisposition === 'valuation_eligible'
        && observedCompleted && mapped.priceBasis === 'closed' && positiveScalar(row.price) !== null
        && String(row.currency ?? '').toUpperCase() === 'USD' && mapped.buyerPremium === 'included'
        && row.identityMatched === true) hold = false;
      break;
    case 'theriaults':
      mapped.originMarketplace = 'theriaults';
      mapped.saleStatus = observedCompleted ? 'completed' : row.saleStatus ?? 'unknown';
      mapped.completedStatusBasis = observedCompleted ? "Theriault's archived sold listing" : null;
      mapped.priceBasis = row.priceBasis ?? 'unknown';
      mapped.buyerPremium = inclusion(row.buyerPremiumIncluded);
      convention = 'premium_unresolved';
      if (!observedCompleted) {
        hold = true;
        caveats.push("Theriault's did not confirm that this lot was completed.");
      }
      if (mapped.priceBasis !== 'realized') {
        hold = true;
        caveats.push("Theriault's did not identify the amount as a realized auction price.");
      }
      if (positiveScalar(row.price) === null) {
        hold = true;
        caveats.push("Theriault's did not provide a positive realized amount.");
      }
      if (String(row.currency ?? '').toUpperCase() !== 'USD') {
        hold = true;
        caveats.push("Theriault's did not report the realized amount in USD.");
      }
      if (options?.partition !== 'context' && row.evidenceDisposition === 'valuation_eligible'
        && observedCompleted && mapped.priceBasis === 'realized' && positiveScalar(row.price) !== null
        && String(row.currency ?? '').toUpperCase() === 'USD' && row.identityMatched === true) hold = false;
      break;
  }
  if (role !== 'source_observation' && !eligibleAutographSale && !eligibleOriginalArtSale && !iconicAutographGateApproved) hold = true;
  if (adapterId !== 'sold_comps' && adapterId !== 'the_card_api' && row.completed === false) {
    hold = true;
    if (adapterId !== 'cardsight_ai') mapped.saleStatus = row.saleStatus === 'active' ? 'active' : 'unknown';
  }
  // Generic source signatures never supply required final image approval.
  const hakesVisualApproval = adapterId === 'hakes'
    && row.visualReviewStatus === 'match'
    && row.visualExecution?.state === 'completed';
  const goldinVisualApproval = adapterId === 'goldin'
    && row.evidenceDisposition === 'valuation_eligible'
    && row.visualReviewStatus === 'match'
    && row.visualExecution?.state === 'completed';
  const cardApiFinalVisualApproval = adapterId === 'the_card_api'
    && (mapped.originMarketplace === 'ebay' || mapped.originMarketplace === 'goldin')
    && mapped.saleStatus === 'completed'
    && (mapped.priceBasis === 'sold' || mapped.priceBasis === 'realized')
    && row.visualReviewStatus === 'match'
    && row.visualExecution?.state === 'completed';
  const cardsightFinalVisualApproval = adapterId === 'cardsight_ai'
    && row.sourceEndpoint === 'pricing'
    && mapped.saleStatus === 'completed'
    && mapped.priceBasis === 'realized'
    && mapped.buyerPremium === 'included'
    && row.visualReviewStatus === 'match'
    && row.visualExecution?.state === 'completed';
  const pokemonFinalVisualApproval = adapterId === 'pokemon_price_tracker'
    && row.sourceEndpoint === 'soldListings' && mapped.saleStatus === 'completed'
    && mapped.priceBasis !== 'unknown' && row.visualReviewStatus === 'match'
    && row.visualReviewFinalDecision === 'match' && row.visualExecution?.state === 'completed'
    && row.visualExecution?.hardExclusion === false;
  // This only preserves native review eligibility. The ComicConnect route must
  // still mint and seal the exact target/source/image-bound canonical approval.
  const comicConnectFinalVisualApproval = adapterId === 'comicconnect'
    && row.sourceId === 'comicconnect' && row.completed === true && row.identityMatched === true
    && mapped.saleStatus === 'completed' && mapped.priceBasis === 'sold'
    && row.evidenceDisposition === 'valuation_eligible' && row.visualReviewStatus === 'match'
    && row.visualReviewFinalDecision === 'match' && row.visualExecution?.state === 'completed'
    && row.visualExecution?.selectedForReview === true && row.visualExecution?.hardExclusion === false
    && row.visualExecution?.identity?.result === 'match'
    && row.visualExecution?.attempts?.at(-1)?.outcome === 'usable_review';
  if (mapped.visualRequirement === 'required' && !hakesVisualApproval && !goldinVisualApproval && !cardApiFinalVisualApproval && !cardsightFinalVisualApproval && !pokemonFinalVisualApproval && !comicConnectFinalVisualApproval) {
    hold = true;
    caveats.push('Required final image approval is not issued by this source mapping.');
  }
  if (!hold && (iconicAutographGateApproved || goldinAutographGateApproved || adapterId === 'hakes' || goldinVisualApproval || cardApiFinalVisualApproval || cardsightFinalVisualApproval || pokemonFinalVisualApproval || comicConnectFinalVisualApproval)) {
    mapped.valuationEligible = true;
    mapped.exclusionReason = null;
  }
  if (hold) {
    mapped.evidenceDisposition = restrictive.has(row.evidenceDisposition) ? row.evidenceDisposition : 'context_only';
    mapped.valuationEligible = false;
    mapped.evidenceReasons = [...originalReasons, ...(text(row.exclusionReason) ? [text(row.exclusionReason)!] : []), ...caveats];
  }
  mapped.sourceEconomics = { policy: NAMED_SOURCE_MAPPING_POLICY, convention, finalContextOnly: hold, caveats } satisfies NamedSourceEconomicsDiagnostic;
  return mapped as MappedNamedSourceRow<T>;
}

/** Map both actual final review partitions once; never infer use from array name. */
export function mapNamedSourcePartitions<T extends SourceRow>(
  adapterId: NamedSourceAdapter, reviewed: { listings: T[]; contextListings?: T[] }, options?: Omit<NamedSourceMappingOptions, 'partition'>,
): { sales: MappedNamedSourceRow<T>[]; context: MappedNamedSourceRow<T>[] } {
  return {
    sales: reviewed.listings.map((row) => mapNamedSourceEconomics(adapterId, row, { ...options, partition: 'sales' })),
    context: (reviewed.contextListings ?? []).map((row) => mapNamedSourceEconomics(adapterId, row, { ...options, partition: 'context' })),
  };
}
