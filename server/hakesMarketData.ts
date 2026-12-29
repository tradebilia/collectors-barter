import { JSDOM } from 'jsdom';
import type {
  SpecialistMarketplaceLookupInput,
  SpecialistMarketplaceLookupResult,
  SpecialistMarketplaceRecord,
} from './specialistMarketplaceMarketData';
import { videoGameGradersEquivalent } from '../shared/videoGameGraderEquivalence';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';
import { itemDescriptionForParsing } from '../shared/testAiItemDescription';

const HAKES_BASE = 'https://www.hakes.com';
const HAKES_PAST_AUCTIONS = `${HAKES_BASE}/auctions/past`;
const HAKES_SEARCH_AJAX = `${HAKES_BASE}/search/search`;
const MAX_CATALOGS = 12;
const MAX_RECORDS = 24;
const MAX_DETAIL_PAGES = 12;
// Hake’s public past-auctions index is intermittently 12–35 seconds from the
// sandbox. Keep this bounded and source-specific; do not relax shared source
// timeouts or admission rules for the slow upstream.
const REQUEST_TIMEOUT_MS = 45_000;
const HAKES_BUYER_PREMIUM_PERCENTAGE = 20;

function text(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}
function normalized(value: unknown): string {
  return text(value).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
function canonicalUrl(value: string): string | null {
  if (!value.trim()) return null;
  try {
    const url = new URL(value, HAKES_BASE);
    if (url.protocol !== 'https:' || !['hakes.com', 'www.hakes.com'].includes(url.hostname.toLowerCase())) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}
function buildHakesQuery(input: SpecialistMarketplaceLookupInput): string {
  return buildMarketplaceSearchDefinition(input).baseQuery.slice(0, 240);
}
function significantQueryTokens(input: SpecialistMarketplaceLookupInput): string[] {
  const query = buildMarketplaceSearchDefinition(input).baseQuery;
  return normalized(query).split(' ').filter((token) => token.length >= 3 && !['the', 'and', 'with', 'card', 'cards', 'lot', 'auction', 'vintage', 'collectible', 'collectibles'].includes(token));
}
function extractDate(value: string): string | null {
  const match = value.match(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}\b/i) ?? value.match(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/);
  if (!match) return null;
  const timestamp = Date.parse(match[0]);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
function extractPrice(value: string): number | null {
  const match = value.match(/(?:sold\s+for|price\s+realized|realized\s+price|final\s+price|winning\s+bid)\D{0,80}\$\s*([\d,]+(?:\.\d{2})?)/i);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}
function extractStructuredOffer(document: Document): { hammerPrice: number; currency: 'USD'; completed: boolean } | null {
  const visit = (value: unknown): { hammerPrice: number; currency: 'USD'; completed: boolean } | null => {
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value)) {
      for (const entry of value) {
        const found = visit(entry);
        if (found) return found;
      }
      return null;
    }
    const record = value as Record<string, unknown>;
    const offers = record.offers;
    if (offers && typeof offers === 'object' && !Array.isArray(offers)) {
      const offer = offers as Record<string, unknown>;
      const price = typeof offer.price === 'number' ? offer.price : Number(offer.price);
      const currency = text(offer.priceCurrency).toUpperCase();
      if (currency !== 'USD') return null;
      if (Number.isFinite(price) && price > 0) {
        return { hammerPrice: price, currency: 'USD', completed: /soldout|sold out|closed/i.test(text(offer.availability)) };
      }
    }
    for (const child of Object.values(record)) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  };
  for (const script of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const found = visit(JSON.parse(script.textContent ?? ''));
      if (found) return found;
    } catch {
      // Ignore malformed third-party JSON-LD and continue with visible text parsing.
    }
  }
  return null;
}
function explicitCompleted(value: string): boolean {
  return /\b(?:sold\s+for|price\s+realized|realized\s+price|final\s+price|winning\s+bid|sold)\b/i.test(value)
    && !/\b(?:current\s+bid|starting\s+bid|register\s+to\s+bid|upcoming)\b/i.test(value);
}
function catalogSearchUrl(catalogUrl: string, query: string): string {
  const url = new URL(catalogUrl);
  url.hash = '';
  url.searchParams.set('search', query);
  return url.toString();
}
function hakesAjaxSearchUrl(query: string): string {
  const url = new URL(HAKES_SEARCH_AJAX);
  url.searchParams.set('is_ajax', '1');
  url.searchParams.set('search', query);
  // Hake’s own search UI uses filter 7 for Past, excluding upcoming lots.
  url.searchParams.set('filters', '7');
  return url.toString();
}
function hiddenPrice(value: string): boolean {
  return /\b(?:login|log in)\s+for\s+price\b/i.test(value);
}
function buyerPremiumPercentage(value: string): number | null {
  const match = value.match(/(?:buyer.?s?\s+premium|includes?)\D{0,40}(\d+(?:\.\d+)?)\s*%/i);
  if (!match) return null;
  const amount = Number(match[1]);
  return Number.isFinite(amount) ? amount : null;
}
function extractLotId(card: Element, url: string | null, body: string): string | null {
  const id = text(card.getAttribute('id')).match(/(?:stl-|ba_)?(\d{5,})/i)?.[1]
    ?? url?.match(/-(\d{6,})(?:\?|$)/)?.[1]
    ?? body.match(/\bLot\s+(\d+)\b/i)?.[1];
  return id ?? null;
}
function extractCertificationCompany(value: string): string | null {
  return value.match(/\b(PSA|WATA|VGA|CGC|BGS|SGC|AFA)\b/i)?.[1]?.toUpperCase() ?? null;
}
function extractTitle(card: Element, body: string): string {
  const title = text(card.querySelector('.item-title, .item_name, .title, h2, h3')?.textContent)
    || Array.from(card.querySelectorAll('a[href*="/online-auctions/"]')).map((anchor) => text(anchor.textContent)).find(Boolean)
    || '';
  if (title) return title.replace(/^Lot\s+\d+\s*/i, '').trim();
  return body.replace(/^Lot\s+\d+\s*/i, '').split(/Estimate:|Current Bid|Sold for|Price Realized/i)[0].trim();
}
function identity(input: SpecialistMarketplaceLookupInput, title: string): { matched: boolean; tokens: string[]; certificationCompany: string | null } {
  const candidate = normalized(title);
  const tokens = significantQueryTokens(input);
  const matched = tokens.filter((token) => candidate.includes(token));
  const distinctive = tokens.filter((token) => token.length >= 6);
  const certificationCompany = extractCertificationCompany(title);
  const targetCertificationCompany = input.category === 'video_games' ? input.certificationCompany : null;
  const graderCompatible = !targetCertificationCompany || !certificationCompany
    || videoGameGradersEquivalent(input.category, targetCertificationCompany, certificationCompany)
    || targetCertificationCompany.trim().toUpperCase() === certificationCompany.trim().toUpperCase();
  return { matched: (distinctive.length ? distinctive.some((token) => matched.includes(token)) : matched.length >= 2) && graderCompatible, tokens: matched, certificationCompany };
}
async function getHtml(url: string): Promise<{ html: string; finalUrl: string } | { error: string }> {
  try {
    const response = await fetch(url, { headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': "Tradebilia Sandbox Read-Only Hakes Adapter/1.0" }, redirect: 'follow', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) return { error: `Hake’s returned HTTP ${response.status}; no retry or access workaround was attempted.` };
    const finalUrl = canonicalUrl(response.url || url);
    if (!finalUrl) return { error: 'Hake’s redirected outside the allowlisted public domain; the response was not parsed.' };
    return { html: await response.text(), finalUrl };
  } catch (error) {
    return { error: error instanceof Error && error.name === 'TimeoutError' ? 'Hake’s timed out; no retry was attempted.' : 'Hake’s could not be reached; no access workaround was attempted.' };
  }
}
async function getHakesAjaxSearch(query: string): Promise<{ html: string; finalUrl: string; legacyPastHtml?: boolean } | { error: string }> {
  try {
    const response = await fetch(hakesAjaxSearchUrl(query), {
      headers: {
        Accept: 'application/json,text/plain;q=0.9,*/*;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': 'Tradebilia Sandbox Read-Only Hakes Adapter/1.0',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return { error: `Hake’s search returned HTTP ${response.status}; catalog fallback will be attempted.` };
    const finalUrl = canonicalUrl(response.url || hakesAjaxSearchUrl(query));
    if (!finalUrl) return { error: 'Hake’s search redirected outside the allowlisted public domain; catalog fallback will be attempted.' };
    const body = await response.text();
    try {
      const payload = JSON.parse(body) as { items?: unknown };
      return { html: typeof payload.items === 'string' ? payload.items : '', finalUrl };
    } catch {
      // Kept for deterministic tests and any Hake’s edge response that serves
      // the legacy past-auctions HTML instead of the documented JSON payload.
      return { html: body, finalUrl, legacyPastHtml: true };
    }
  } catch {
    return { error: 'Hake’s AJAX search was unavailable; catalog fallback will be attempted.' };
  }
}
function canonicalImageUrl(value: string, base = HAKES_BASE): string | null {
  if (!value.trim()) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || !['hakes.com', 'www.hakes.com', 's1.img.bidsquare.com'].includes(url.hostname.toLowerCase())) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}
function extractImageUrl(document: Document, fallback: string | null): string | null {
  const detailImage = document.querySelector('#lot-image[href]')?.getAttribute('href')
    ?? document.querySelector('[data-zoom-id="lot-image"][data-image]')?.getAttribute('data-image');
  return canonicalImageUrl(detailImage ?? '', document.URL) ?? fallback;
}
/** Recover image attributes already present in the downloaded card, not more pages. */
function capturedCardImageUrl(card: Element, base: string): string | null {
  for (const image of Array.from(card.querySelectorAll('img'))) {
    for (const attribute of ['data-src', 'data-original', 'data-lazy-src', 'src']) {
      const url = canonicalImageUrl(image.getAttribute(attribute) ?? '', base);
      if (url) return url;
    }
    const srcset = image.getAttribute('data-srcset') ?? image.getAttribute('srcset') ?? '';
    for (const entry of srcset.split(',')) {
      const url = canonicalImageUrl(entry.trim().split(/\s+/)[0] ?? '', base);
      if (url) return url;
    }
  }
  return null;
}
function base(input: SpecialistMarketplaceLookupInput, requestUrl: string | null): SpecialistMarketplaceLookupResult {
  return { source: 'hakes', label: "Hake's Auction Results", status: 'success', searchContract: 'automatic_title_search', query: buildHakesQuery(input), sales: [], context: [], messages: [], requestUrl, recordCap: MAX_RECORDS };
}
export async function lookupHakes(input: SpecialistMarketplaceLookupInput): Promise<SpecialistMarketplaceLookupResult> {
  const empty = base(input, HAKES_SEARCH_AJAX);
  const ajaxSearch = await getHakesAjaxSearch(empty.query);
  let catalogUrls: string[] = [];
  let catalogPages: Array<{ catalogUrl: string; html: string; finalUrl: string }> = [];
  if (!('error' in ajaxSearch) && ajaxSearch.html && !ajaxSearch.legacyPastHtml) {
    catalogUrls = [ajaxSearch.finalUrl];
    catalogPages = [{ catalogUrl: ajaxSearch.finalUrl, ...ajaxSearch }];
  } else {
    const past = !('error' in ajaxSearch) && ajaxSearch.legacyPastHtml
      ? ajaxSearch
      : await getHtml(HAKES_PAST_AUCTIONS);
    if ('error' in past) return { ...empty, status: 'error', messages: [('error' in ajaxSearch ? ajaxSearch.error : 'Hake’s AJAX search returned no result cards.'), past.error] };
    const pastDocument = new JSDOM(past.html, { url: past.finalUrl }).window.document;
    catalogUrls = [...new Set(Array.from(pastDocument.querySelectorAll('a[href]')).map((anchor) => canonicalUrl(anchor.getAttribute('href') ?? '')).filter((url): url is string => Boolean(url && /\/auctions\/hakes-auctions\/[^/?#]+\/catalog$/i.test(url))))].slice(0, MAX_CATALOGS);
    if (!catalogUrls.length) return { ...empty, status: 'success', messages: ['Hake’s public past-auction page exposed no catalog links; no records were created.'] };
    catalogPages = (await Promise.all(catalogUrls.map(async (catalogUrl) => {
      const searchUrl = catalogSearchUrl(catalogUrl, empty.query);
      const catalog = await getHtml(searchUrl);
      return 'error' in catalog ? null : { catalogUrl, ...catalog };
    }))).filter((catalog): catalog is { catalogUrl: string; html: string; finalUrl: string } => Boolean(catalog));
  }
  const records: SpecialistMarketplaceRecord[] = [];
  let detailPages = 0;
  let matchedCards = 0;
  for (const catalog of catalogPages) {
    if (!catalog) continue;
    const document = new JSDOM(catalog.html, { url: catalog.finalUrl }).window.document;
    const eventText = text(document.body?.textContent);
    const eventDate = extractDate(eventText);
    const cards = Array.from(document.querySelectorAll('.gtm-visible_item, [class*="gtm-visible_item"], [id^="stl-"], [id^="ba_"]'));
    for (const card of cards) {
      const body = text(card.textContent);
      const lotUrl = canonicalUrl(card.querySelector('a[href*="/online-auctions/"]')?.getAttribute('href') ?? '');
      const capturedTitle = extractTitle(card, body);
      let imageUrl = capturedCardImageUrl(card, catalog.finalUrl);
      if (!capturedTitle && !imageUrl) continue;
      const title = capturedTitle || 'Untitled captured Hake’s lot';
      const review = identity(input, title);
      // Title/grade restrictions hold market use, not captured image comparison.
      // Preserve the old no-image unrelated-row behavior without fetching more.
      if (!review.matched && !imageUrl) continue;
      const withinLegacyDetailWindow = review.matched && matchedCards++ < MAX_RECORDS;
      const completed = explicitCompleted(body);
      const price = completed ? extractPrice(body) : null;
      let detailBody = body;
      let originalDescription = card.innerHTML;
      let detailCompleted = completed;
      let detailPrice = price;
      let detailPremium: number | null = null;
      let detailWinningBid: number | null = price;
      let detailCurrency: 'USD' | null = detailPrice ? 'USD' : null;
      const activeCurrentBid = /\b(?:current bid|starting bid|register to bid|upcoming)\b/i.test(body);
      if (withinLegacyDetailWindow && lotUrl && detailPages < MAX_DETAIL_PAGES && !activeCurrentBid && (!detailCompleted || detailPrice === null || !imageUrl)) {
        detailPages += 1;
        const lot = await getHtml(lotUrl);
        if (!('error' in lot)) {
          const lotDocument = new JSDOM(lot.html, { url: lot.finalUrl }).window.document;
          detailBody = text(lotDocument.body?.textContent) || body;
          originalDescription = lotDocument.body?.innerHTML || originalDescription;
          detailCompleted = explicitCompleted(detailBody);
          detailPrice = detailCompleted ? extractPrice(detailBody) : null;
          detailWinningBid = detailPrice;
          detailCurrency = detailPrice ? 'USD' : null;
          const structuredOffer = extractStructuredOffer(lotDocument);
          if (structuredOffer?.completed && structuredOffer.hammerPrice > 0) {
            detailCompleted = true;
            detailWinningBid = structuredOffer.hammerPrice;
            detailCurrency = structuredOffer.currency;
            detailPremium = HAKES_BUYER_PREMIUM_PERCENTAGE;
            detailPrice = Math.round(structuredOffer.hammerPrice * (1 + detailPremium / 100) * 100) / 100;
          }
          const visiblePremium = buyerPremiumPercentage(detailBody);
          if (visiblePremium !== null) {
            detailPremium = visiblePremium;
            if (detailWinningBid !== null) {
              detailPrice = Math.round(detailWinningBid * (1 + detailPremium / 100) * 100) / 100;
            }
          }
          imageUrl = extractImageUrl(lotDocument, imageUrl);
        }
      }
      const priceHidden = hiddenPrice(detailBody) && detailPrice === null;
      const description = detailBody.slice(0, 2_000) || '';
      const parsingDescription = text(new JSDOM(itemDescriptionForParsing(originalDescription).replace(/<[^>]*>/g, ' ')).window.document.body.textContent);
      const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: parsingDescription });
      const itemDetails = descriptionMetadata.metadata;
      const identityHold = !review.matched ? 'Hake’s title identity or grading compatibility could not be confirmed; retained for independent image review, not market use.' : null;
      records.push({ sourceId: 'hakes', provider: "Hake's Auction Results", title, description: description || null, rawMetadata: { description: originalDescription }, ...(Object.keys(itemDetails).length ? { itemDetails } : {}), descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields, lotId: extractLotId(card, lotUrl, detailBody), auctionName: text(document.querySelector('h1')?.textContent || document.title) || null, url: lotUrl ?? catalog.finalUrl, imageUrl, saleStatus: detailCompleted && detailPrice ? 'completed' : 'unknown', completed: Boolean(detailCompleted && detailPrice), price: detailPrice, currency: detailCurrency, date: extractDate(detailBody) ?? extractDate(body) ?? eventDate, grade: null, certificationCompany: review.certificationCompany, priceBasis: detailPrice ? 'closed' : 'unknown', buyerPremiumIncluded: detailPremium !== null ? true : null, winningBid: detailWinningBid, buyerPremiumPercentage: detailPremium, identityMatched: review.matched, matchedTokens: review.tokens, marketUseHoldReasons: identityHold ? [identityHold] : [], exclusionReason: identityHold || (!detailCompleted || !detailPrice ? (priceHidden ? 'The matching Hake’s lot is closed, but its realized price is hidden behind Login for Price.' : 'The matching Hake’s lot did not expose an explicit completed-sale status and realized price.') : 'Context-only pending source activation and category-specific admission review.'), valuationEligible: false });
    }
  }
  const sales = records.filter((record) => record.completed && record.identityMatched);
  return { ...empty, status: 'success', sales, context: records.filter((record) => !record.completed || !record.identityMatched), messages: [`Hake’s searched ${catalogUrls.length} public past-auction catalog${catalogUrls.length === 1 ? '' : 's'} using structured fields (“${empty.query}”) and retained ${records.length} captured lot candidates; ${sales.length} passed completed-sale and identity checks. The ${MAX_DETAIL_PAGES}-detail-page acquisition budget is unchanged; the legacy ${MAX_RECORDS}-record display cap does not discard downloaded images. Completed records require the route-level visual gate before valuation; identity-held, active/current-bid, hidden-price, incomplete, missing-image, and visual-mismatch records remain context-only.`] };
}
export const HAKES_TEST_URLS = { pastAuctions: HAKES_PAST_AUCTIONS } as const;
export const buildHakesSearchQueryForTest = buildHakesQuery;
