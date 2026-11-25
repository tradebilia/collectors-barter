export const COLLECTION_LOT_NOT_COMPARABLE_MESSAGE = 'Not comparable — Collection/Lot items cannot be analyzed because they may contain multiple different items';

/**
 * Collection/Lot is a deliberately non-comparable item type. Accept the
 * persisted key plus the labels that can arrive from older forms or clients.
 */
export function isCollectionLotItemType(value: unknown): boolean {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/[\/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return normalized === 'collection lot'
    || normalized === 'collection / lot'
    || normalized === 'collection/lot'
    || normalized === 'collection and lot';
}

export function collectionLotNotComparable<T extends Record<string, unknown> = Record<string, unknown>>(extra?: T): any {
  return {
    ...(extra ?? {}),
    status: 'not_comparable' as const,
    message: COLLECTION_LOT_NOT_COMPARABLE_MESSAGE,
    comparable: false as const,
  };
}

export function collectionLotGuard(input: { itemType?: unknown } | null | undefined): any {
  return isCollectionLotItemType(input?.itemType) ? collectionLotNotComparable() : null;
}

export const COIN_SET_WHOLE_PRODUCT_POLICY = 'coin-set-whole-product-v1';

/** A Coin Set is one target product containing multiple coins, not a single coin. */
export function isCoinSetTarget(category: unknown, itemType: unknown): boolean {
  const normalized = (value: unknown) => typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ') : '';
  return normalized(category) === 'coins' && normalized(itemType) === 'coin set';
}

/** Only the configured target fields count; listing language cannot opt into this policy. */
export function isCoinSetMetadataTarget(metadata: string): boolean {
  // Titles are unescaped in this legacy transport. Repeated policy keys are
  // ambiguous (including title-injected keys), never permission to relax a gate.
  const field = (key: string) => {
    const matches = [...metadata.matchAll(new RegExp(`(?:^|;)\\s*${key}=([^;]*)`, 'gi'))];
    return matches.length === 1 ? matches[0][1] : undefined;
  };
  return isCoinSetTarget(field('category'), field('itemType'));
}
