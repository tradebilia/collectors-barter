import type { MarketSale } from './testAiComparableEngine';
import { hasExcludedSourceTitleGradeClaim, readSourceGradeClaimsFromTitle } from '../shared/testAiGradeComparison';
import { reportedHammerOrExcluded } from './testAiSourceEconomics';

const DAY_MS = 86_400_000;
type RecordValue = Record<string, any>;
export type PokemonPriceTrackerSale = MarketSale & RecordValue;
const record = (value: unknown): RecordValue | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null;
const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;
const positive = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

/** Compare only recognized venue and supported URL ID witnesses, never titles. */
function transactionConflict(origin: string, id: string | null, url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const venue = /^(?:[a-z0-9-]+\.)*ebay\.(?:com|ca|co\.uk|com\.au|de|fr|it|es)$/.test(host) ? 'ebay'
      : /^(?:[a-z0-9-]+\.)*fanaticscollect\.com$/.test(host) ? 'fanatics' : null;
    if (venue && venue !== origin) return true;
    if (!id || !venue) return false;
    const embedded = venue === 'ebay' ? parsed.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)(?:\/|$)/)?.[1]
      : parsed.pathname.match(/^\/(?:items?\/)?([^/]+)\/?$/)?.[1];
    const providerId = venue === 'ebay' ? id.replace(/^v1\|(\d+)\|0$/, '$1') : id.replace(/^fanatics:/i, '');
    return Boolean(embedded && embedded.toLowerCase() !== providerId.toLowerCase());
  } catch { return false; } // Existing URL safety/identity checks own malformed URLs.
}

/** Reject impossible calendar dates and ambiguous locale strings before Date.parse. */
export function pokemonPriceTrackerSaleDate(value: unknown, now: Date): { date: string | null; recency: 'recent' | 'historical' | 'undated' } {
  const supplied = text(value);
  if (!supplied || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(supplied)) return { date: null, recency: 'undated' };
  const calendar = supplied.slice(0, 10);
  const day = new Date(`${calendar}T00:00:00.000Z`);
  const parsed = Date.parse(supplied);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== calendar || !Number.isFinite(parsed) || parsed > now.getTime()) return { date: null, recency: 'undated' };
  return { date: new Date(parsed).toISOString(), recency: now.getTime() - parsed <= 365 * DAY_MS ? 'recent' : 'historical' };
}

/** Only the provider's individual records are projected. No catalog facts are copied into a candidate. */
export function projectPokemonPriceTrackerSales(packet: RecordValue, now = new Date()) {
  const window = { days: 365 as const, asOf: now.toISOString(), start: new Date(now.getTime() - 365 * DAY_MS).toISOString(),
    status: 'catalog_unavailable' as 'ready' | 'individual_listings_not_returned' | 'target_grade_unavailable' | 'catalog_unavailable' | 'malformed_listings',
    returned: 0, recent: 0, historical: 0, held: 0, malformed: 0 };
  const sales: PokemonPriceTrackerSale[] = [], context: PokemonPriceTrackerSale[] = [];
  if (!packet.selected?.exactIdentity || !packet.detail || packet.status !== 'success') return { sales, context, valuationWindow: window };
  const key = text(packet.gradeReference?.key);
  if (!key) { window.status = 'target_grade_unavailable'; return { sales, context, valuationWindow: window }; }
  const ebay = record(packet.detail.ebay);
  const byGrade = record(ebay?.soldListings);
  if (!byGrade || !Object.prototype.hasOwnProperty.call(byGrade, key)) {
    window.status = ebay?.soldListings !== undefined && !byGrade ? 'malformed_listings' : 'individual_listings_not_returned';
    return { sales, context, valuationWindow: window };
  }
  const members = byGrade[key];
  if (!Array.isArray(members)) { window.status = 'malformed_listings'; window.malformed = 1; return { sales, context, valuationWindow: window }; }
  window.status = 'ready'; window.returned = members.length;
  for (const value of members) {
    const raw = record(value);
    if (!raw || !Object.keys(raw).length) { window.malformed++; continue; }
    const title = text(raw.title), origin = text(raw.source)?.toLowerCase() ?? 'unknown_marketplace';
    const price = positive(raw.price), dateInfo = pokemonPriceTrackerSaleDate(raw.soldDate, now);
    const currency = raw.currency === undefined ? 'USD' : text(raw.currency)?.toUpperCase() ?? null;
    const id = typeof raw.listingId === 'number' && Number.isSafeInteger(raw.listingId) && raw.listingId > 0 ? String(raw.listingId) : text(raw.listingId);
    const url = text(raw.url);
    const reasons: string[] = [];
    if (!title) reasons.push('Individual sale title is missing; catalog/target titles are not substituted.');
    const partition = key.match(/^([a-z]+)(\d+(?:_\d+)?)$/);
    const claims = readSourceGradeClaimsFromTitle(title, { category: 'pokemon' });
    if (!partition || hasExcludedSourceTitleGradeClaim(title ?? '') || claims.some(claim =>
      claim.grader && claim.grader.toLowerCase() !== partition[1]
      || claim.comparable.numeric !== partition[2].replace('_', '.') || claim.comparable.plus
      || claim.comparable.qualifiers.length > 0 || claim.comparable.qualifierUncertain)) {
      reasons.push('Original candidate grade, grader or qualifier conflicts with the exact provider grade partition.');
    }
    if (!['ebay', 'fanatics'].includes(origin)) reasons.push('Individual sale source is unsupported or unknown.');
    if (price === null) reasons.push('Invalid price: the individual record has no positive finite USD sale amount.');
    if (currency !== 'USD') reasons.push('Unsupported currency: the individual sale is not reported in USD.');
    if (!dateInfo.date) reasons.push('Individual soldDate is missing, invalid or in the future; aggregate dates are not substituted.');
    const statusValues = [raw.saleStatus, raw.status];
    const malformedStatus = statusValues.some(value => value != null && typeof value !== 'string')
      || [raw.completed, raw.confirmed].some(value => value != null && typeof value !== 'boolean');
    const completionConflict = raw.completed === false || raw.confirmed === false || malformedStatus
      || statusValues.some(value => text(value) && !/^(?:completed|closed|sold|paid)$/i.test(text(value)!));
    if (malformedStatus) { window.malformed++; reasons.push('Malformed individual completion/status field; original member retained for review.'); }
    if (completionConflict) reasons.push('The individual source record contradicts or does not establish completed-sale status.');
    if (transactionConflict(origin, id, url)) reasons.push('Original sale source, listingId and listing URL contradict one another.');
    const premiumConflict = reportedHammerOrExcluded(raw) || raw.buyerPremiumIncluded === false || raw.premiumIncluded === false
      || raw.buyerPremium != null && raw.buyerPremium !== true && text(raw.buyerPremium)?.toLowerCase() !== 'included'
      || raw.priceBasis != null && !/^(?:sold|realized|paid|buyer[_ -]paid|total|hammer[_ -]plus[_ -]premium)$/i.test(text(raw.priceBasis) ?? '');
    if (premiumConflict) reasons.push('Original amount basis or buyer-premium facts conflict with the documented included-total sale price; no premium is estimated or added.');
    // The documented eBay amount can be the displayed asking price after a Best Offer.
    // Do not apply the provider estimate's statistical discount to an individual sale.
    if (origin === 'ebay' && raw.bestOfferAccepted !== false) reasons.push('Best Offer final price is unresolved; no estimated discount is used for valuation.');
    if (!id && !url) reasons.push('Individual transaction ID and listing URL are both missing.');
    const knownOrigin = origin === 'ebay' || origin === 'fanatics';
    const resolvedPrice = knownOrigin && !premiumConflict && !(origin === 'ebay' && raw.bestOfferAccepted !== false);
    const sale: PokemonPriceTrackerSale = {
      sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker', sourceEndpoint: 'soldListings',
      sourceLabel: 'Pokémon Price Tracker dated sales', marketplace: origin, originMarketplace: origin,
      title, price, currency, saleId: id, url, date: dateInfo.date, recency: dateInfo.recency,
      completed: knownOrigin && !completionConflict, confirmed: knownOrigin && reasons.length === 0,
      saleStatus: knownOrigin && !completionConflict ? 'completed' : 'unknown',
      completedStatusBasis: knownOrigin && !completionConflict ? 'Pokémon Price Tracker individual completed soldListings record' : null,
      priceBasis: resolvedPrice ? origin === 'fanatics' ? 'realized' : 'sold' : 'unknown',
      buyerPremium: resolvedPrice ? 'included' : 'unknown',
      shipping: raw.shippingCost === undefined ? 'unknown' : 'excluded',
      shippingCost: raw.shippingCost ?? null, bestOfferAccepted: raw.bestOfferAccepted ?? null,
      listingType: text(raw.listingType), providerGradeKey: key,
      // Only a photo owned by this actual sale may enter the ordinary recovery/review path.
      imageUrl: text(raw.imageUrl), images: Array.isArray(raw.images) ? raw.images.filter((image: unknown) => typeof image === 'string') : [],
      visualRequirement: 'required',
      ...(reasons.length ? { evidenceDisposition: 'context_only' as const, evidenceReasons: reasons, valuationEligible: false } : {}),
      priceSemantics: premiumConflict
        ? 'Original reported amount/premium facts are unresolved or contradictory; amount unchanged and no premium is estimated or added.'
        : origin === 'fanatics'
          ? 'Provider-reported paid Fanatics sale in USD; buyer premium is already included. No premium is added.'
          : 'Provider-reported individual eBay item price in USD; shipping is retained separately, never added or estimated.',
      rawMetadata: raw, raw,
    };
    if (reasons.length) { context.push(sale); window.held++; }
    else { sales.push(sale); if (dateInfo.recency === 'historical') window.historical++; else window.recent++; }
  }
  if (window.malformed) window.status = 'malformed_listings';
  return { sales, context, valuationWindow: window };
}
