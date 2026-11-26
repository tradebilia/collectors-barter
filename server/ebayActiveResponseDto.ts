/**
 * eBay Active transport only. Called after all acquisition, matching, ranking,
 * visual decisions, metrics and population accounting. No admission authority.
 * A denylist deliberately retains unknown/custom metadata instead of guessing
 * which collectible fields a future category may need.
 */
const PROVIDER_BULK_KEYS = new Set([
  'leafCategoryIds', 'categories', 'categoryPath', 'categoryIdPath', 'categoryId',
  'itemHref', 'marketingPrice', 'shippingOptions', 'itemLocation', 'shipToLocations',
  'returnTerms', 'taxes', 'paymentMethods', 'availableCoupons', 'adultOnly',
  'itemOriginDate', 'itemCreationDate', 'topRatedBuyingExperience', 'priorityListing',
  'listingMarketplaceId', 'estimatedAvailabilities', 'immediatePay',
  'enabledForGuestCheckout', 'eligibleForInlineCheckout', 'sellerItemRevision',
  'epid', 'primaryProductReviewRating', 'qualifiedPrograms',
  'authenticityGuarantee', 'pickupOptions',
]);

type RecordValue = Record<string, unknown>;
function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function projectRecord(record: RecordValue, rawSnapshot = false): RecordValue {
  return Object.fromEntries(Object.entries(record).flatMap(([key, value]) => {
    if (PROVIDER_BULK_KEYS.has(key)) return [];
    // A second normalization snapshots an already decorated provider row.
    // Shared metadata readers do not traverse these keys. The actual current
    // candidate remains on the final row; its original structured/raw facts,
    // full descriptions, galleries and every independent alias stay intact.
    if (rawSnapshot && (key === 'marketplaceCandidate' || key === 'canonicalCandidate')) return [];
    if ((key === 'rawMetadata' || key === 'providerMetadata') && isRecord(value)) {
      return [[key, projectRecord(value, true)]];
    }
    if ((key === 'marketplaceCandidate' || key === 'canonicalCandidate') && isRecord(value)) {
      return [[key, projectRecord(value)]];
    }
    // Opaque approvals/provenance, structured/aspect containers, comparisons,
    // receipts/audits and safety text are deliberately not recursively walked.
    // tax/shipping conventions are different fields from taxes/shippingOptions.
    return [[key, value]];
  }));
}

export function toEbayActiveVisualFilterResponse<T extends {
  listings: unknown[];
  contextListings?: unknown[];
}>(filter: T | null): T | null {
  if (filter === null) return null;
  const project = (row: unknown) => isRecord(row) ? projectRecord(row) : row;
  return {
    ...filter,
    listings: filter.listings.map(project),
    ...(Object.hasOwn(filter, 'contextListings') && Array.isArray(filter.contextListings)
      ? { contextListings: filter.contextListings.map(project) } : {}),
  } as T;
}
