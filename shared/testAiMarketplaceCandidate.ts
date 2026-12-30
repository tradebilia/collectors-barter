import { buildMarketplaceTitleEvidence } from './testAiTitleEvidence';
import { classifyDisneyPinForm } from './testAiDisneyPinForm';
import { withoutMarketplaceLotIdentifiers } from './testAiLotIdentifier';
import { attachedStampPairAssessment } from './testAiStampPair';
import { hasMultipleSportsCardBoxes, hasSeparateSportsCardBoxItems, isSportsCardBoxContentsTarget, sportsCardBoxContentsTitle } from './testAiSportsCardBoxPolicy';
import { collectOriginalMetadataObservations } from './testAiMetadataValues';
import { assessSportsCardOfferedProduct } from './testAiSportsCardOfferedProduct';
import { assessPokemonOfferedProduct } from './testAiPokemonOfferedProduct';
import { itemDescriptionForParsing } from './testAiItemDescription';
import { titleHasMultipleComicIssues, withoutComicIssueNumberForLotParsing } from './testAiComicIssueNumber';

/**
 * Extract an explicit multi-item quantity from marketplace title text.
 * Four-digit release years such as "2008 Pin" are not quantities.
 */
export function extractMarketplaceLotQuantity(title: unknown, targetMetadata = ''): number | null {
  const original = withoutMarketplaceLotIdentifiers(title).trim();
  if (parseTargetMetadata(targetMetadata).category === 'sports_cards') {
    const offered = assessSportsCardOfferedProduct({ title: original, category: 'sports_cards' });
    return offered.transactionQuantity !== null && offered.transactionQuantity > 1 ? offered.transactionQuantity : null;
  }
  if (parseTargetMetadata(targetMetadata).category === 'pokemon') {
    const offered = assessPokemonOfferedProduct({ title: original, category: 'pokemon' });
    return offered.transactionQuantity !== null && offered.transactionQuantity > 1 ? offered.transactionQuantity : null;
  }
  // Only a proved box-product context distinguishes enclosed contents. The
  // context-free parser and every original provider transaction count stay conservative.
  const normalized = parseTargetMetadata(targetMetadata).category === 'comics'
    ? withoutComicIssueNumberForLotParsing(original)
    : sportsCardBoxContentsTitle(original, targetMetadata) ?? original;
  if (parseTargetMetadata(targetMetadata).category === 'comics') {
    // Inspect every independent offered count, not only the first (Qty1/Qty2).
    const counts = /\b(?:lot|bundle|collection)\s+of\s+(\d+)\b|\b(?:qty|quantity)\s*[:=]?\s*(\d+)\b|\b(\d+)\s+(copies|comics|comic[\s-]*books)\b/gi;
    for (const match of normalized.matchAll(counts)) {
      const raw = match[1] ?? match[2] ?? match[3];
      const quantity = Number(raw);
      const yearDescriptor = Boolean(match[3] && !/^copies$/i.test(match[4]) && raw.length === 4 && quantity >= 1700 && quantity <= 2099);
      if (!yearDescriptor && Number.isInteger(quantity) && quantity > 1) return quantity;
    }
    const leadingCount = Number(normalized.match(/^\s*\(\s*(\d+)\s*\)\s*\S/)?.[1]);
    if (Number.isInteger(leadingCount) && leadingCount > 1 && !(leadingCount >= 1700 && leadingCount <= 2099)) return leadingCount;
  }
  const explicitLot = normalized.match(/\b(?:lot|bundle|collection)\s+of\s+(\d+)\b/i);
  if (explicitLot) {
    const quantity = Number(explicitLot[1]);
    return Number.isInteger(quantity) && quantity > 1 ? quantity : null;
  }
  const countedItems = /(?:\b|\()?(\d{1,4})\)?\s*(?:(?:signed|autographed)\s+)?(?:cards?|comics?|pins?|games?|records?|items?|pieces?|cars?|vehicles?|baseballs?|footballs?|basketballs?|hockey\s+pucks?)\b/gi;
  for (const match of normalized.matchAll(countedItems)) {
    const rawQuantity = match[1];
    const quantity = Number(rawQuantity);
    const isReleaseYear = rawQuantity.length === 4 && quantity >= 1700 && quantity <= 2099;
    if (!isReleaseYear && Number.isInteger(quantity) && quantity > 1) return quantity;
  }
  return null;
}

type MultiItemTargetContext = {
  category: string;
  itemType: string;
};

function parseTargetMetadata(metadata: string): MultiItemTargetContext {
  const category = metadata.match(/(?:^|;)\s*category=([^;]*)/i)?.[1]?.trim() ?? "";
  const itemType = metadata.match(/(?:^|;)\s*(?:itemType|productType|form)=([^;]*)/i)?.[1]?.trim() ?? "";
  return {
    category: category.toLowerCase().replace(/[\s-]+/g, "_"),
    itemType: itemType.toLowerCase().replace(/[\s-]+/g, "_"),
  };
}

export function isSportsCardSerialOrParallelNotation(title: unknown, targetMetadata = ""): boolean {
  const context = parseTargetMetadata(targetMetadata);
  const sportsCardSingle = context.category === "sports_cards"
    && !/(?:^|_)(?:set|collection|bundle|lot|multi_card)(?:_|$)/.test(context.itemType)
    && !context.itemType.endsWith("_set");
  const normalizedTitle = withoutMarketplaceLotIdentifiers(title).trim();
  // The live listing uses +50/50+, not the earlier /50+50/ transcription.
  // Without this boundary the generic list detector consumes “50/50+ 1985”.
  return sportsCardSingle && (/\/\s*\d+(?:\s*[+,/]\s*\d+)+\s*\//i.test(normalizedTitle)
    || /\+\s*\d+\s*\/\s*\d+\s*\+/i.test(normalizedTitle));
}

function plusDelimitedCenteringTitle(title: string): string {
  return title.replace(/\+\s*\d+\s*\/\s*\d+\s*\+/g, ' ');
}

/** Remove presentation ratios, not independent serial numbers or card lists. */
export function withoutSportsCardCenteringNotation(title: string): string {
  return plusDelimitedCenteringTitle(title).replace(/\/\s*\d+\s*\+\s*\d+\s*\//g, ' ');
}

function candidateStructuredDetails(listing: Record<string, unknown>): Record<string, unknown> {
  const raw = listing.itemDetails ?? listing.item_details ?? listing.details ?? listing.specifics;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // Provider metadata is advisory; malformed details must not become an
      // implicit multi-item exclusion.
    }
  }
  return {};
}

/**
 * Decide whether a marketplace record is explicitly a multi-item listing.
 *
 * For ordinary categories, the historical conservative behavior remains:
 * collection, bundle, lot, and multipack language is treated as non-comparable.
 * Disney Pins are target-aware because “Collection” is frequently the series
 * name or a broad eBay product label for one named pin. For an individual-pin
 * target, that ambiguous word alone is not enough; explicit quantity or strong
 * multi-item wording is still required.
 */
export function isExplicitMultiItemListing(listing: unknown, targetMetadata = ""): boolean {
  const record = listing && typeof listing === "object" ? listing as Record<string, unknown> : {};
  const details = candidateStructuredDetails(record);
  const stampPair = attachedStampPairAssessment(targetMetadata, record);
  if (stampPair.conflict) return true;
  const title = withoutMarketplaceLotIdentifiers(record.title ?? record.itemTitle ?? record.listingTitle ?? record.productName ?? record.name ?? "").trim();
  const context = parseTargetMetadata(targetMetadata);
  // Two expressly named issues are a multi-item offer too; the older generic
  // list grammar below requires three and must not rely on a false issue count.
  if (context.category === 'comics' && titleHasMultipleComicIssues(title)) return true;
  if (context.category === 'sports_cards') {
    const offered = assessSportsCardOfferedProduct({ title, description: record.description ?? record.shortDescription, raw: record, category: context.category });
    if (offered.multiItem || offered.conflicted || offered.packagingOnly || offered.selector) return true;
    if(/\b(?:set|sets)\s+of\s+(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(offered.quantityTitle))return true;
    if(/^(?:single_card|single|individual_card)$/.test(context.itemType)&&offered.form==='card_set')return true;
    if(/\b(?:empty|replacement)\s+(?:(?:wax|hobby|retail|sealed|unopened)[\s-]+)*(?:box|pack|case)\b/i.test(title)&&offered.contents.length===0)return true;
    // A real set is not a box contents exemption for an explicitly unopened target.
    if(/unopened|sealed_product|box_set/.test(context.itemType)&&offered.form==='card_set')return true;
    if(/\b(?:box|set)\s*(?:and|&)\s*\d+\s*(?:sealed\s+)?(?:packs?|cards?)\b/i.test(title))return true;
    return false;
  }
  if (context.category === 'pokemon') {
    const offered = assessPokemonOfferedProduct({ title, raw: record, category: context.category });
    // Packs/cards enclosed in one sealed box or tin are contents, not a
    // transaction lot. Block only explicit offered multiplicity or an
    // independently restrictive product fact.
    const transactionTitle = title
      .replace(/\bfrom\s+(?:my|a|the)?\s*collection\b/gi, ' ')
      .replace(/\b(?:acrylic|display|protective)\s+case\b/gi, ' ');
    const explicitTitleMulti = /\b(?:lot|bundle|collection|assortment|group\s+of|multipack|multi[-\s]?pack|display|case)\b/i.test(transactionTitle)
      || /\b(?:set|box|tin|pack)s?\s+of\s+(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(transactionTitle)
      || /\b(?:choose|pick|select)\b[^.;!?\n]{0,80}\b(?:card|pack|box|tin|variant)\b/i.test(transactionTitle);
    const singleCardTarget = /^(?:single_card|single|individual_card)$/.test(context.itemType);
    const restrictionRequiresHold = offered.packagingOnly || offered.opened || offered.selector
      || offered.referenceOnly && !singleCardTarget
      || (offered.restrictedProduct && !offered.malformed && !offered.truncated && !singleCardTarget);
    if (offered.transactionQuantity !== null && offered.transactionQuantity > 1
      || offered.form === 'multi_item' || offered.form === 'case'
      || offered.conflicted || restrictionRequiresHold || explicitTitleMulti) return true;
    const setTarget = /^(?:set|card_set|complete_set|master_set)$/.test(context.itemType);
    if (offered.form === 'card_set') return !setTarget || offered.completeness === 'partial';
    const boxTarget = /(?:unopened|sealed_product|booster_box|box)/.test(context.itemType);
    return boxTarget && offered.referenceOnly;
  }
  const disneyIndividualPin = context.category === "disney_pins"
    && /(?:individual_pin|single_pin)/.test(context.itemType);
  const sportsCardSetTarget = context.category === "sports_cards"
    && /(?:^|_)set(?:$|_)/.test(context.itemType);
  const sportsCardBoxTarget = isSportsCardBoxContentsTarget(targetMetadata);
  const sportsCardSerialOrParallelNotation = !sportsCardBoxTarget && isSportsCardSerialOrParallelNotation(title, targetMetadata);
  if (sportsCardBoxTarget && collectOriginalMetadataObservations({ itemDetails: record }).observations.some(observation => {
    const key = observation.normalizedLookupLabel, value = observation.rawScalar;
    if (/^(?:lotquantity|itemcount|numberofitems|quantity)$/.test(key)) return Number(value) > 1;
    if (/^(?:islot|isset|bundle)$/.test(key)) return value === true || /^(?:true|yes|1)$/i.test(String(value));
    return /^(?:itemtype|producttype|form|saleform)$/.test(key)
      && /(?:^|[\s_/-])(?:lot|bundle|set|collection|multipack|multi[\s_-]+pack)(?:$|[\s_/-])/i.test(String(value));
  })) return true;
  if (sportsCardBoxTarget && (hasMultipleSportsCardBoxes(title, targetMetadata) || hasSeparateSportsCardBoxItems(title, targetMetadata)
    || /\b(?:loose|single|individual)\s+(?:(?:sports|trading)\s+)?cards?\b/i.test(title))) return true;
  // Count aliases can be availability for this notation case. Explicit physical
  // lots, sets, bundles and multiple item records still override that exception.
  if ((sportsCardSerialOrParallelNotation || sportsCardBoxTarget) && [record, details].some(source =>
    [source.isLot, source.isSet, source.bundle].some(value => value === true || /^(?:true|yes)$/i.test(String(value)))
    || (Array.isArray(source.items) && source.items.length > 1))) return true;
  const structuredValues = [
    sportsCardSerialOrParallelNotation ? null : record.lotQuantity,
    sportsCardSerialOrParallelNotation ? null : record.itemCount,
    sportsCardSerialOrParallelNotation ? null : record.numberOfItems,
    sportsCardSerialOrParallelNotation ? null : record.numberOfPins,
    sportsCardSerialOrParallelNotation ? null : record.quantity,
    sportsCardSerialOrParallelNotation ? null : details.lotQuantity,
    sportsCardSerialOrParallelNotation ? null : details.itemCount,
    sportsCardSerialOrParallelNotation ? null : details.numberOfItems,
    sportsCardSerialOrParallelNotation ? null : details.numberOfPins,
    sportsCardSerialOrParallelNotation ? null : details.quantity,
  ];
  if (structuredValues.some((value) => {
    const quantity = Number(value);
    return Number.isFinite(quantity) && quantity > 1;
  }) && !stampPair.eligibleForVisual) return true;
  if (extractMarketplaceLotQuantity(title, targetMetadata) !== null) return true;

  const videoGameAccessory = context.category === "video_games" && context.itemType === "accessory";
  const structuredTypes = [
    record.itemType,
    record.productType,
    record.form,
    record.saleForm,
    details.itemType,
    details.productType,
    details.form,
    details.saleForm,
  ].filter((value) => value != null).map(String).map((value) => value.trim()).filter(Boolean);
  const structuredType = structuredTypes.join(" ");

  if (sportsCardBoxTarget && structuredTypes.some(value => /(?:^|[\s_/-])multi[\s_-]*pack(?:$|[\s_/-])/i.test(value))) return true;
  if (disneyIndividualPin) {
    return classifyDisneyPinForm({
      title,
      itemType: record.itemType,
      productType: record.productType,
      form: record.form,
      saleForm: record.saleForm,
      itemDetails: record.itemDetails ?? record.item_details ?? record.details ?? record.specifics,
      lotQuantity: record.lotQuantity,
      itemCount: record.itemCount,
      numberOfItems: record.numberOfItems,
      numberOfPins: record.numberOfPins,
      quantity: record.quantity,
      targetItemType: context.itemType,
    }) === 'lot';
  }

  const explicitStructuredMultiItem = structuredTypes.some((value) =>
    /(?:lot|bundle|mixed|assortment|group\s+of|multipack|multi\s*pack)/i.test(value)
    && !/^(?:collection|collection\s*[/_-]\s*lot)$/i.test(value),
  );
  if ((sportsCardSerialOrParallelNotation || sportsCardBoxTarget) && structuredTypes.some(value => /(?:^|[\s_/-])set(?:$|[\s_/-])/i.test(value))) return true;
  if (explicitStructuredMultiItem) return true;

  const numberListTitle = sportsCardSerialOrParallelNotation ? withoutSportsCardCenteringNotation(title) : title;
  const explicitTitleMultiItem = /\b(?:mixed\s+)?(?:lot|bundle|multipack|multi[-\s]?pack|assortment|group\s+of|set\s+of\s+\d+|collection\s+lot|collection\s+of\s+\d+|(?:[2-9]|[1-9]\d|[1-9]\d{2})\s+pins?)\b/i.test(title)
    || /\b(?:cards?|comics?|issues?|figures?)\s+\d+\s*[-–]\s*\d+\b/i.test(title)
    || /#?\d+\s*(?:\+|,|\/)\s*#?\d+(?:\s*(?:\+|,|\/)\s*#?\d+)+/i.test(numberListTitle);
  if (explicitTitleMultiItem) return true;

  // Named console packages such as “NES Action Set” and “Deluxe Set” are
  // legitimate single products. Explicit quantities and “set of N” above
  // still remain hard multi-item evidence.
  const legitimateConsoleSet = context.category === "video_games"
    && context.itemType === "console"
    && /\b(?:action|deluxe|starter|control\s+deck)\s+set\b/i.test(title);
  const legoProductTarget = context.category === "vintage_toys" && context.itemType === "lego";
  const unitAwareTitle = stampPair.compatible ? title.replace(/\bpair\b/gi, 'attached stamp unit') : title;
  if (/\b(?:set|pair|duo|trio)\b/i.test(unitAwareTitle) && !sportsCardSetTarget && !videoGameAccessory && !legoProductTarget && !legitimateConsoleSet) return true;
  if (disneyIndividualPin) return false;
  return /\b(?:collection|lot)\b/i.test(title) || /\b(?:collection|lot)\b/i.test(structuredType);
}

export type MarketplaceCandidateStatus = 'active' | 'completed' | 'closed' | 'unknown';
export type MarketplaceCandidatePriceBasis = 'asking' | 'sold' | 'realized' | 'closed' | 'unknown';
export type MarketplaceCandidateEvidenceSource = 'structured' | 'title' | 'description' | 'image' | 'unknown';
export type MarketplaceCandidateTitleSource = 'title' | 'itemTitle' | 'listingTitle' | 'productName' | 'name' | 'structured' | 'unknown';
export type MarketplaceConditionEvidence = {
  marketplaceLabel: string | null;
  usable: boolean | null;
  damaged: boolean;
  incomplete: boolean;
  nonFunctional: boolean;
  replacementOnly: boolean;
  packagingOnly: boolean;
  source: MarketplaceCandidateEvidenceSource;
  reasons: string[];
};
export type MarketplaceCandidateDisposition = 'valuation_eligible' | 'context_only' | 'rejected' | 'not_evaluated';
export type MarketplaceCandidateFilterState = 'passed' | 'blocked' | 'unknown';

export type MarketplaceCandidateDecision = {
  state: MarketplaceCandidateFilterState;
  reasons: string[];
};

export type MarketplaceCandidateRanking = {
  state: 'assigned' | 'not_assigned';
  score: number | null;
  rank: number | null;
  label: string | null;
  reasons: string[];
  matchedFields: string[];
};

export type MarketplaceCandidateVisual = {
  requirement: 'required' | 'not_required' | 'unknown';
  status: 'match' | 'rough_match' | 'mismatch' | 'unreadable' | 'not_reviewed' | 'unknown';
  rationale: string | null;
  audit: unknown;
};

export type MarketplaceCandidateValuation = {
  disposition: MarketplaceCandidateDisposition;
  reasons: string[];
};

export type MarketplaceCandidate = {
  candidateId: string;
  sourceId: string;
  sourceLabel: string;
  providerRecordId: string | null;
  retrievalQuery: string | null;
  title: string;
  titleSource: MarketplaceCandidateTitleSource;
  titleCandidates: string[];
  normalizedTitle: string;
  url: string | null;
  imageUrl: string | null;
  imageUrls: string[];
  imageAvailability: 'available' | 'missing' | 'invalid';
  rawMetadata: Record<string, unknown>;
  structuredMetadata: Record<string, unknown>;
  titleEvidence: Record<string, unknown>;
  titleEvidenceSources: Record<string, MarketplaceCandidateEvidenceSource>;
  price: number | null;
  currency: string | null;
  date: string | null;
  saleStatus: MarketplaceCandidateStatus;
  priceBasis: MarketplaceCandidatePriceBasis;
  marketplace: string | null;
  originMarketplace: string | null;
  seller: string | null;
  marketplaceCondition: string | null;
  conditionEvidence: MarketplaceConditionEvidence;
  lotQuantity: number | null;
  buyerPremium: 'included' | 'excluded' | 'unknown' | null;
  shipping: 'included' | 'excluded' | 'unknown' | null;
  tax: 'included' | 'excluded' | 'unknown' | null;
  universalFilter: MarketplaceCandidateDecision;
  itemTypeFilter: MarketplaceCandidateDecision;
  ranking: MarketplaceCandidateRanking;
  visual: MarketplaceCandidateVisual;
  valuation: MarketplaceCandidateValuation;
  descriptionMetadataFields?: string[];
};

type CandidateInput = Record<string, unknown> & {
  title?: unknown;
  itemTitle?: unknown;
  listingTitle?: unknown;
  productName?: unknown;
  name?: unknown;
  canonicalTitle?: unknown;
  canonicalTitleSource?: unknown;
  normalizedListingTitle?: unknown;
  normalizedListingTitleSource?: unknown;
  normalizedListingTitleCandidates?: unknown;
  sourceId?: unknown;
  sourceLabel?: unknown;
  id?: unknown;
  saleId?: unknown;
  itemId?: unknown;
  url?: unknown;
  itemUrl?: unknown;
  itemWebUrl?: unknown;
  imageUrl?: unknown;
  thumbnailUrl?: unknown;
  imageUrls?: unknown;
  images?: unknown;
  price?: unknown;
  soldPrice?: unknown;
  currency?: unknown;
  soldCurrency?: unknown;
  date?: unknown;
  endedAt?: unknown;
  saleStatus?: unknown;
  priceBasis?: unknown;
  marketplace?: unknown;
  originMarketplace?: unknown;
  seller?: unknown;
  sellerUsername?: unknown;
  lotQuantity?: unknown;
  buyerPremium?: unknown;
  shipping?: unknown;
  tax?: unknown;
  retrievalQuery?: unknown;
  metadataMatchScore?: unknown;
  metadataMatchRank?: unknown;
  metadataMatchLabel?: unknown;
  metadataMatchReasons?: unknown;
  visualRequirement?: unknown;
  visualReviewStatus?: unknown;
  visualReviewRationale?: unknown;
  visualAudit?: unknown;
  evidenceDisposition?: unknown;
  evidenceReasons?: unknown;
  titleEvidence?: unknown;
  titleEvidenceSources?: unknown;
  condition?: unknown;
  marketplaceCondition?: unknown;
  description?: unknown;
  descriptionMetadataFields?: unknown;
  conditionEvidence?: unknown;
};

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function nullableText(value: unknown): string | null {
  const result = text(value);
  return result || null;
}

function finiteNumber(value: unknown): number | null {
  const result = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(result) ? result : null;
}

function marketValue(value: unknown): number | null {
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return finiteNumber(record.value ?? record.amount ?? record.price);
  }
  return finiteNumber(value);
}

function positiveInteger(value: unknown): number | null {
  const result = finiteNumber(value);
  return result !== null && Number.isInteger(result) && result > 0 ? result : null;
}

function normalizeTitle(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”‘’]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeRemoteUrl(value: unknown): string | null {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? candidate : null;
  } catch {
    return null;
  }
}

function imageList(input: CandidateInput): { urls: string[]; invalid: boolean } {
  const values: unknown[] = [];
  if (Array.isArray(input.imageUrls)) values.push(...input.imageUrls);
  if (Array.isArray(input.images)) values.push(...input.images);
  values.push(input.imageUrl, input.thumbnailUrl);
  const urls: string[] = [];
  let invalid = false;
  for (const value of values) {
    const candidate = typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>).url ?? (value as Record<string, unknown>).src
      : value;
    if (value != null && safeRemoteUrl(candidate) === null) invalid = true;
    const url = safeRemoteUrl(candidate);
    if (url && !urls.includes(url)) urls.push(url);
  }
  return { urls, invalid };
}

function arrayOfText(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function buildConditionEvidence(input: CandidateInput): MarketplaceConditionEvidence {
  const marketplaceLabel = nullableText(input.marketplaceCondition ?? input.condition);
  const title = text(input.title ?? input.itemTitle ?? input.listingTitle ?? input.productName ?? input.name);
  const description = itemDescriptionForParsing(text(input.description));
  const evidenceText = `${title} ${description}`;
  const damaged = /\b(?:damaged|broken|cracked|defective)\b/i.test(evidenceText);
  const incomplete = /\b(?:incomplete|missing\s+(?:disc|discs|case|manual|contents|parts)|no\s+(?:disc|discs|case|manual))\b/i.test(evidenceText);
  const nonFunctional = /\b(?:not\s+working|does\s+not\s+work|untested|non[-\s]?working)\b/i.test(evidenceText);
  const replacementOnly = /\b(?:replacement|spare|repair\s+part|for\s+parts|parts\s+only)\b/i.test(evidenceText);
  const packagingOnly = /\b(?:empty\s+box|box\s+only|case\s+only|manual\s+only|packaging\s+only)\b/i.test(evidenceText);
  const reasons = [
    damaged ? 'explicit damage wording' : null,
    incomplete ? 'explicit missing or incomplete contents wording' : null,
    nonFunctional ? 'explicit non-functional or untested wording' : null,
    replacementOnly ? 'replacement or repair-part wording' : null,
    packagingOnly ? 'packaging-only or manual-only wording' : null,
  ].filter((reason): reason is string => Boolean(reason));
  return {
    marketplaceLabel,
    usable: reasons.length > 0 ? false : marketplaceLabel ? true : null,
    damaged,
    incomplete,
    nonFunctional,
    replacementOnly,
    packagingOnly,
    source: reasons.length > 0 ? (description ? 'description' : 'title') : marketplaceLabel ? 'structured' : 'unknown',
    reasons,
  };
}

function titleCandidates(input: CandidateInput): Array<{ source: MarketplaceCandidateTitleSource; value: string }> {
  const aliases: Array<[MarketplaceCandidateTitleSource, unknown]> = [
    ['title', input.title],
    ['itemTitle', input.itemTitle],
    ['listingTitle', input.listingTitle],
    ['productName', input.productName],
    ['name', input.name],
    ['structured', input.canonicalTitle],
  ];
  const seen = new Set<string>();
  return aliases.flatMap(([source, value]) => {
    const candidate = text(value);
    const key = candidate.toLowerCase();
    if (!candidate || seen.has(key)) return [];
    seen.add(key);
    return [{ source, value: candidate }];
  });
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function structuredMetadata(input: CandidateInput): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  for (const key of ['itemSpecifics', 'item_specifics', 'aspects', 'specifics', 'itemDetails', 'fullItemDetails']) {
    const value = input[key];
    if ((value && typeof value === 'object') || (typeof value === 'string' && value.trim())) metadata[key] = value;
  }
  return metadata;
}

function validTitleSource(value: unknown, fallback: MarketplaceCandidateTitleSource): MarketplaceCandidateTitleSource {
  const candidate = text(value);
  return ['title', 'itemTitle', 'listingTitle', 'productName', 'name', 'structured', 'unknown'].includes(candidate)
    ? candidate as MarketplaceCandidateTitleSource
    : fallback;
}

function candidateId(input: CandidateInput, title: string, url: string | null): string {
  const explicit = text(input.candidateId ?? input.id ?? input.saleId ?? input.itemId);
  if (explicit) return explicit;
  return `${text(input.sourceId) || 'unknown'}:${text(input.providerRecordId) || url || normalizeTitle(title)}`;
}

export function normalizeMarketplaceCandidate(input: CandidateInput, defaults: Partial<MarketplaceCandidate> = {}): MarketplaceCandidate {
  const titles = titleCandidates(input);
  const title = titles[0]?.value || 'Untitled listing';
  const titleSource = validTitleSource(input.canonicalTitleSource, titles[0]?.source || 'unknown');
  const images = imageList(input);
  const url = safeRemoteUrl(input.url ?? input.itemUrl ?? input.itemWebUrl);
  const imageUrl = images.urls[0] ?? null;
  const score = finiteNumber(input.metadataMatchScore);
  const rank = positiveInteger(input.metadataMatchRank);
  const universalFilter = defaults.universalFilter ?? { state: 'unknown', reasons: [] };
  const itemTypeFilter = defaults.itemTypeFilter ?? { state: 'unknown', reasons: [] };
  const titleEvidence = defaults.titleEvidence ?? {
    ...buildMarketplaceTitleEvidence(title),
    ...recordOf(input.titleEvidence),
  };
  const titleEvidenceSources = defaults.titleEvidenceSources ?? {
    productRole: 'title' as const,
    packagingState: 'title' as const,
    ...recordOf(input.titleEvidenceSources),
  };
  const valuation = defaults.valuation ?? {
    disposition: input.evidenceDisposition === 'valuation_eligible' ? 'valuation_eligible' : input.evidenceDisposition === 'rejected_objective_conflict' ? 'rejected' : 'not_evaluated',
    reasons: arrayOfText(input.evidenceReasons),
  };

  return {
    candidateId: defaults.candidateId ?? candidateId(input, title, url),
    sourceId: defaults.sourceId ?? (text(input.sourceId) || 'unknown'),
    sourceLabel: defaults.sourceLabel ?? (text(input.sourceLabel) || 'Unknown source'),
    providerRecordId: defaults.providerRecordId ?? nullableText(input.providerRecordId ?? input.id ?? input.saleId ?? input.itemId),
    retrievalQuery: defaults.retrievalQuery ?? nullableText(input.retrievalQuery),
    title,
    titleSource,
    titleCandidates: defaults.titleCandidates ?? titles.map((candidate) => candidate.value),
    normalizedTitle: defaults.normalizedTitle ?? normalizeTitle(title),
    url,
    imageUrl: defaults.imageUrl ?? imageUrl,
    imageUrls: defaults.imageUrls ?? images.urls,
    imageAvailability: defaults.imageAvailability ?? (imageUrl ? 'available' : images.invalid ? 'invalid' : 'missing'),
    rawMetadata: defaults.rawMetadata ?? { ...input },
    structuredMetadata: defaults.structuredMetadata ?? structuredMetadata(input),
    titleEvidence,
    titleEvidenceSources,
    price: defaults.price ?? marketValue(input.price ?? input.soldPrice),
    currency: defaults.currency ?? nullableText(input.currency ?? input.soldCurrency ?? (input.price && typeof input.price === 'object' ? (input.price as Record<string, unknown>).currency : null)),
    date: defaults.date ?? nullableText(input.date ?? input.endedAt),
    saleStatus: defaults.saleStatus ?? (['active', 'completed', 'closed', 'unknown'].includes(text(input.saleStatus)) ? text(input.saleStatus) as MarketplaceCandidateStatus : 'unknown'),
    priceBasis: defaults.priceBasis ?? (['asking', 'sold', 'realized', 'closed', 'unknown'].includes(text(input.priceBasis)) ? text(input.priceBasis) as MarketplaceCandidatePriceBasis : 'unknown'),
    marketplace: defaults.marketplace ?? nullableText(input.marketplace),
    originMarketplace: defaults.originMarketplace ?? nullableText(input.originMarketplace),
    seller: defaults.seller ?? nullableText(input.seller ?? input.sellerUsername),
    marketplaceCondition: defaults.marketplaceCondition ?? nullableText(input.marketplaceCondition ?? input.condition),
    conditionEvidence: defaults.conditionEvidence ?? buildConditionEvidence(input),
    descriptionMetadataFields: defaults.descriptionMetadataFields ?? arrayOfText(input.descriptionMetadataFields),
    lotQuantity: defaults.lotQuantity ?? positiveInteger(input.lotQuantity),
    buyerPremium: defaults.buyerPremium ?? (['included', 'excluded', 'unknown'].includes(text(input.buyerPremium)) ? text(input.buyerPremium) as MarketplaceCandidate['buyerPremium'] : null),
    shipping: defaults.shipping ?? (['included', 'excluded', 'unknown'].includes(text(input.shipping)) ? text(input.shipping) as MarketplaceCandidate['shipping'] : null),
    tax: defaults.tax ?? (['included', 'excluded', 'unknown'].includes(text(input.tax)) ? text(input.tax) as MarketplaceCandidate['tax'] : null),
    universalFilter,
    itemTypeFilter,
    ranking: defaults.ranking ?? {
      state: score === null && rank === null ? 'not_assigned' : 'assigned',
      score,
      rank,
      label: nullableText(input.metadataMatchLabel),
      reasons: [],
      matchedFields: arrayOfText(input.metadataMatchReasons),
    },
    visual: defaults.visual ?? {
      requirement: ['required', 'not_required'].includes(text(input.visualRequirement)) ? text(input.visualRequirement) as MarketplaceCandidateVisual['requirement'] : 'unknown',
      status: ['match', 'rough_match', 'mismatch', 'unreadable', 'not_reviewed'].includes(text(input.visualReviewStatus)) ? text(input.visualReviewStatus) as MarketplaceCandidateVisual['status'] : 'unknown',
      rationale: nullableText(input.visualReviewRationale),
      audit: input.visualAudit ?? null,
    },
    valuation,
  };
}

export function withMarketplaceCandidateDecision(
  candidate: MarketplaceCandidate,
  update: Partial<Pick<MarketplaceCandidate, 'universalFilter' | 'itemTypeFilter' | 'ranking' | 'visual' | 'valuation'>>,
): MarketplaceCandidate {
  return { ...candidate, ...update };
}
