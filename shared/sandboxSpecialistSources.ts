export type SandboxSpecialistSourceId =
  | 'ngc'
  | 'rumsey'
  | 'cherrystone'
  | 'raritan'
  | 'theriaults'
  | 'poster_auctions'
  | 'comicconnect'
  | 'university_archives'
  | 'swann'
  | 'rr_auction'
  | 'alexander_historical'
  | 'goldin'
  | 'heritage'
  | 'hakes'
  | 'lcg'
  | 'weiss'
  | 'nate_sanders'
  | 'iconic_auctions'
  | 'tcgplayer_reef'
  | 'comic_book_realm';

export type SpecialistSourceSearchContract =
  | 'automatic_title_search'
  | 'public_locator_required'
  | 'price_table_locator_required'
  | 'public_contract_unverified';

export type SandboxSpecialistSource = {
  id: SandboxSpecialistSourceId;
  label: string;
  categories: readonly string[];
  sourceUrl: string;
  currencyPolicy: 'usd_explicit' | 'usd_inferred_us_route' | 'usd_symbol_context' | 'currency_unresolved';
  priceBasis: 'hammer' | 'including_buyers_premium' | 'sold' | 'unknown';
  evidenceMode: 'context_only_until_adapter' | 'valuation_candidate';
  /** The only public, bounded search/retrieval behavior that source testing verified. */
  searchContract: SpecialistSourceSearchContract;
  /** Plain-language reason shown in the Test AI sandbox. */
  searchInstruction: string;
  activationNote: string;
};

/** Master item-type values accepted by the Theriault’s Action Figure / Doll adapter. */
export const THERIAULTS_ALLOWED_ITEM_TYPES = ['action figure', 'action figure doll', 'doll'] as const;

/**
 * Sources approved for bounded sandbox testing on 2026-09-29.
 *
 * Registration does not make a source valuation-eligible. A source becomes
 * eligible only after its source-specific parser, completed-sale contract,
 * currency/price-basis policy, identity gates, and signed-admission tests pass.
 */
export const SANDBOX_SPECIALIST_SOURCES: readonly SandboxSpecialistSource[] = [
  { id: 'ngc', label: 'NGC Auction Central', categories: ['coins'], sourceUrl: 'https://www.ngccoin.com/auction-central/us/', currencyPolicy: 'usd_inferred_us_route', priceBasis: 'including_buyers_premium', evidenceMode: 'context_only_until_adapter', searchContract: 'public_locator_required', searchInstruction: 'Paste a public NGC Auction Central coin-result URL (the verified route includes the NGC Universal ID).', activationNote: 'One bounded public result page is parsed; no generic keyword endpoint was verified.' },
  { id: 'rumsey', label: 'Rumsey Auction Results', categories: ['stamps'], sourceUrl: 'https://www.rumseyauctions.com/auctions', currencyPolicy: 'usd_symbol_context', priceBasis: 'hammer', evidenceMode: 'context_only_until_adapter', searchContract: 'public_locator_required', searchInstruction: 'Paste a public Rumsey completed lot or allowlisted sale-results URL.', activationNote: 'Completed lot pages expose description, estimates, and realized price.' },
  { id: 'cherrystone', label: 'Cherrystone Realizations', categories: ['stamps'], sourceUrl: 'https://www.cherrystoneauctions.com/_auction/pr.asp', currencyPolicy: 'usd_symbol_context', priceBasis: 'unknown', evidenceMode: 'context_only_until_adapter', searchContract: 'public_locator_required', searchInstruction: 'Paste a public Cherrystone realization or lot URL with a known auction ID.', activationNote: 'Public realization and lot pages are bounded; price basis remains source-attributed.' },
  { id: 'raritan', label: 'Raritan Past Auctions', categories: ['stamps'], sourceUrl: 'https://www.raritanstamps.com/PastAuc/', currencyPolicy: 'currency_unresolved', priceBasis: 'hammer', evidenceMode: 'context_only_until_adapter', searchContract: 'price_table_locator_required', searchInstruction: 'A public PR{auction}.php result table can be read only with an exact lot locator; it does not contain enough title data for a general title search.', activationNote: 'No canonical per-lot route was verified, so title-only search remains unavailable.' },
  { id: 'theriaults', label: "Theriault's Archive", categories: ['vintage_toys'], sourceUrl: 'https://www.theriaults.com/events/archive', currencyPolicy: 'usd_symbol_context', priceBasis: 'sold', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia searches a bounded set of public Theriault’s year archives and matching event pages.', activationNote: 'The adapter reads the public event data payload. Completed, identity-matched lots with explicit positive USD realized amounts may enter valuation after visual review and final source-admission checks; passed or unsold lots remain context.' },
  { id: 'poster_auctions', label: 'Poster Auctions International', categories: ['movies'], sourceUrl: 'https://auctions.posterauctions.com/poster-price-guide-usage', currencyPolicy: 'usd_symbol_context', priceBasis: 'including_buyers_premium', evidenceMode: 'context_only_until_adapter', searchContract: 'public_contract_unverified', searchInstruction: 'The public guide describes search fields, but no stable server-search result transport was verified.', activationNote: 'Remote lookup stays off until a public result contract is verified without browser workarounds.' },
  { id: 'comicconnect', label: 'ComicConnect Sold Archive', categories: ['comics'], sourceUrl: 'https://www.comicconnect.com/browse?filtertype=Sold', currencyPolicy: 'usd_symbol_context', priceBasis: 'sold', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'ComicConnect uses its dedicated bounded query ladder.', activationNote: 'Identity-matched, dated sold records can enter the deterministic analyzer; records older than 36 months remain historical trend context, and buyer-premium treatment remains explicitly unknown.' },
  { id: 'goldin', label: 'Goldin Auction Results', categories: ['comics', 'sports_cards', 'vintage_toys', 'video_games', 'coins', 'pokemon', 'movies', 'autographs'], sourceUrl: 'https://goldin.co/buy/?show_only=Sold%20Items', currencyPolicy: 'usd_symbol_context', priceBasis: 'including_buyers_premium', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia sends one bounded public title search to Goldin’s sold-lot results service (maximum 50 candidates; no pagination or account access).', activationNote: 'Completed_Sold lots are admitted only with a valid date, positive bid plus buyer premium, USD semantics, and deterministic identity/grading compatibility. Non-qualifying records remain context-only.' },
  { id: 'weiss', label: 'Weiss Auctions', categories: ['comics', 'sports_cards', 'vintage_toys', 'stamps', 'coins', 'pokemon', 'music', 'autographs', 'disney_pins'], sourceUrl: 'https://weiss.auction/auctions/completed', currencyPolicy: 'usd_explicit', priceBasis: 'hammer', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia sends one bounded public completed-lot title search to Weiss Auctions (maximum 12 candidates; no pagination, login, or account access).', activationNote: 'The public browser-visible NextLot search returns completed auction and lot flags, close time, USD currency, final leading bid in cents, lot/auction IDs, title, and image. Identity-matched rows with complete sale facts can support valuation; the displayed amount is treated as the final closed hammer bid and buyer premium is not added.' },
  { id: 'hakes', label: "Hake's Auction Results", categories: ['comics', 'sports cards', 'vintage toys', 'music', 'autographs', 'disney pins', 'pokemon'], sourceUrl: 'https://www.hakes.com/auctions/past', currencyPolicy: 'usd_symbol_context', priceBasis: 'including_buyers_premium', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia searches Hake’s official Past-filtered public search with the selected item’s structured identity fields, then reads a bounded set of public lot details.', activationNote: 'Only completed, identity-matched lots with a positive explicit USD closed price and buyer-premium-safe economics can enter valuation, and only after completed visual matching when target and candidate images are available. Active/current-bid, hidden-price, incomplete, missing-image, and visual-mismatch records remain context-only.' },
  { id: 'lcg', label: 'LCG Auctions', categories: ['vintage_toys'], sourceUrl: 'https://auction.lcgauctions.com/Lots/Gallery', currencyPolicy: 'usd_symbol_context', priceBasis: 'unknown', evidenceMode: 'context_only_until_adapter', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia searches LCG’s public gallery with the selected Vintage Toys structured fields and reads a bounded set of lots.', activationNote: 'Public gallery rows expose lot titles, sold-for amounts, bid links, and images. Records remain context-only until sale-date coverage, currency/premium semantics, and permission are fully reviewed.' },
  { id: 'nate_sanders', label: 'Nate D. Sanders Auctions', categories: ['autographs'], sourceUrl: 'https://natedsanders.com/catalog.aspx', currencyPolicy: 'usd_explicit', priceBasis: 'including_buyers_premium', evidenceMode: 'context_only_until_adapter', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia sends one bounded public closed-lot title search to Nate D. Sanders (maximum 12 candidates).', activationNote: 'Closed catalog and lot pages expose final prices including buyer premium, ended dates, stable lot IDs, titles, and public images. Pass/non-sale records are excluded; results remain context-only.' },
  { id: 'iconic_auctions', label: 'Iconic Auctions', categories: ['autographs'], sourceUrl: 'https://www.iconicauctions.com/auctionresults.aspx', currencyPolicy: 'usd_symbol_context', priceBasis: 'including_buyers_premium', evidenceMode: 'valuation_candidate', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia searches the public All-auctions archive by signer and signed object, with one successful-empty signer fallback, maximum 12 candidates and four exact-lot detail reads.', activationNote: 'Experimental Autographs-only source. Actual closed dates, positive bids and precise final prices including buyer premium must be confirmed on the same lot. Shared signer/object/authentication/70-point and final financial/date gates apply without visual matching. Site results may be top-100 partial; commercial production access remains to be arranged.' },
  { id: 'tcgplayer_reef', label: 'TCGplayer via ReefAPI', categories: ['pokemon'], sourceUrl: 'https://www.tcgplayer.com/', currencyPolicy: 'usd_explicit', priceBasis: 'unknown', evidenceMode: 'context_only_until_adapter', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia sends one bounded TCGplayer product search and reads recent provider-confirmed sales through ReefAPI (maximum 12 products; five latest sales per product).', activationNote: 'Search identity, product detail, sale timestamp, price, condition, printing, language, and product URL are returned by the authorized read-only ReefAPI. Active listings and guide prices are not treated as completed sales; results remain context-only.' },
  { id: 'comic_book_realm', label: 'Comic Book Realm CGC Analyzer', categories: ['comics'], sourceUrl: 'https://comicbookrealm.com/cgc-analyzer/', currencyPolicy: 'usd_symbol_context', priceBasis: 'unknown', evidenceMode: 'context_only_until_adapter', searchContract: 'automatic_title_search', searchInstruction: 'Tradebilia searches Comic Book Realm’s public CGC Analyzer search-results route using the comic title and issue number, then verifies the best matching public issue page.', activationNote: 'The public server-rendered CGC table provides grade-specific estimated values, last-sale dates, recorded-sale counts, and aggregate recorded sales. These are guide/market context only—not individual sold comparables and never valuation-eligible.' },
] as const;

export function getSandboxSpecialistSource(id: string): SandboxSpecialistSource | null {
  return SANDBOX_SPECIALIST_SOURCES.find((source) => source.id === id) ?? null;
}

export function isSandboxSpecialistSourceApplicable(id: string, category: string, itemType?: string | null): boolean {
  const source = getSandboxSpecialistSource(id);
  const normalizedCategory = category.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!source?.categories.some((candidate) => candidate.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ') === normalizedCategory)) return false;
  if (id !== 'theriaults') return true;
  const normalizedItemType = String(itemType ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return THERIAULTS_ALLOWED_ITEM_TYPES.includes(normalizedItemType as typeof THERIAULTS_ALLOWED_ITEM_TYPES[number]);
}
