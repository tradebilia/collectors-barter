# Marketplace Description Metadata Audit

Date: 2026-12-05

This was a read-only audit of the 14 active specialist marketplace registrations in `shared/sandboxSpecialistSources.ts`. The purpose was to determine whether item descriptions or equivalent metadata are publicly available and whether they can safely fill blank candidate fields. No code, database, permission, activation, checkpoint, commit, push, publish, or deployment changes were made during this audit.

## Overall conclusion

The safest shared rule is field-by-field and source-scoped:

1. Preserve an existing meaningful candidate value.
2. Use provider structured metadata next.
3. Use explicit title evidence next.
4. Use explicit description evidence last, and only for blank, null, `Unknown`, or approved placeholder values.
5. Never convert estimates, current bids, guide values, aggregate statistics, hidden prices, or generic adjectives into item metadata or completed-sale evidence.
6. Keep structured provider fields separate from free-text description evidence and preserve source/category provenance.

Theriault’s, Goldin, and Weiss are the strongest first implementation targets. Hake’s and LCG have useful descriptions but need more cautious source-specific handling. The other sources either belong to different categories, require locator/permission work, expose guide context instead of individual sold lots, or do not provide a completed-item description.

## Source findings

### Theriault’s Archive

Theriault’s has a verified public automatic archive/event contract. Public event pages expose Inertia `data-page` JSON containing `props.listings.data`, with lot title, description, status, sold price/highest bid, date, URL, and images. The current adapter now also projects conservative `itemDetails` values.

Safe Vintage Toys fallback fields are explicit brand/manufacturer, year, packaging type, completeness, named accessories, condition, and working/features evidence. Provider values take priority over title and description evidence. Sold records remain context-only until price basis and buyer-premium treatment are validated.

Sources: [Theriault’s archive](https://www.theriaults.com/events/archive), [Barbie event](https://www.theriaults.com/events/event/298/marquis-barbie-returns-again-sunday-december-7-2025), [Barbie lot](https://www.theriaults.com/events/listing/79951/1960-blonde-4-ponytail-barbie-doll-in-plantation-belle-costume), [auction results](https://www.theriaults.com/content/auction-results).

### Goldin Auction Results

Goldin has a strong public API-backed automatic search. The search response supplies sale fields, while a second public lot-detail request supplies `lot.description`. The current adapter already enriches search results with detail descriptions but does not yet convert explicit description facts into `itemDetails`.

Recommended fields include explicit brand/manufacturer, year, packaging type, named accessories, condition, certification company, certificate number, and grade. Goldin’s own terms warn that listed/described contents are the full extent presented and that some lots may be incomplete. Therefore, accessories must not be converted into `complete=yes` without explicit completeness wording.

Sources: [Goldin results](https://goldin.co/results), [Goldin sold search](https://goldin.co/buy/?page=1&sort=Highest_Bids&number_of_lots=24&show_only=Sold%2520Items), [sample Barbie lot](https://goldin.co/item/1959-mattel-barbie-second-editionzan8o), [sample carded toy](https://goldin.co/item/1986-amtoy-madballs-carded-toy-fist-facej3ri0), [Goldin user agreement](https://goldin.co/useragreement).

### Weiss Auctions

Weiss uses a public NextLot JSON contract. The adapter receives `description_html`, which is currently stripped into `description` but not projected into `itemDetails`. Public descriptions include boxed/loose status, accessories, instructions, completeness, and condition language.

Recommended fields include explicit brand/manufacturer, year, packaging, completeness, named accessories, condition, and grade when explicitly stated. Weiss descriptions and condition reports are opinions and lots are sold as-is, so the text should remain evidence rather than authoritative fact. The 18% buyer premium must remain separate from the hammer bid.

Sources: [Weiss completed auctions](https://weiss.auction/auctions/completed), [sample auction lots](https://weiss.auction/auctions/1836466/lots), [sample lot](https://weissauctions.nextlot.com/auctions/1836466/lots/51187655), [terms](https://weissauctions.com/terms-conditions/), [NextLot endpoint](https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots).

### Hake’s Auction Results

Hake’s exposes public item descriptions on some lot-detail pages, but availability varies by route and auction era. Older archived pages can contain rich descriptions. Some newer pages show an empty description area or hide the realized price behind “Login for Price.” The current adapter stores detail text but does not project it into `itemDetails`.

Recommended fields include explicit toy name, character, brand/manufacturer, line/franchise, year, packaging, condition, completeness, named accessories, working features, grade, and certification company. Do not infer completeness from a box or image, or accessories from generic wording. Premium treatment varies by auction date, including documented 18% and 20% periods.

Sources: [Hake’s past auctions](https://www.hakes.com/auctions/past), [sample catalog](https://www.hakes.com/auctions/hakes-auctions/november-2026-pop-culture-premier-auction-25117/catalog?search=aurora%20godzilla%201966), [sample lot](https://www.hakes.com/online-auctions/hakes-auctions/aurora-godzillas-go-cart-very-rare-model-unused-original-1966-issue-in-box-9893012), [terms](https://www.hakes.com/terms-conditions).

### LCG Auctions

LCG public lot-detail pages expose substantial descriptions, including packaging, condition, authentication, grade, certificate number, and accessories. The current adapter stores detail text but does not create `itemDetails`. LCG remains context-only and is currently affected by the known blocked-endpoint condition.

Potential fields include explicit toy name, brand/manufacturer, line/franchise, year, packaging, grade, certification company, condition, and explicitly listed accessories or parts. Do not infer manufacturer from franchise, completeness from packaging, or year from the auction date. LCG’s terms document a 20% buyer premium and the displayed sold-for semantics must remain source-attributed.

Sources: [LCG gallery](https://auction.lcgauctions.com/Lots/Gallery), [sample search](https://auction.lcgauctions.com/lots/gallery?search=transformers&searchin=title&order=2), [sample lot](https://auction.lcgauctions.com/bids/bidplace?itemid=2809), [terms](https://auction.lcgauctions.com/terms.pdf).

### ComicConnect Sold Archive

ComicConnect exposes free-text comments on public sold-result cards and lot pages. This is useful for comics, not Vintage Toys. Safe fields are explicit issue markers, publication year, edition/distribution qualifiers, restoration/page-quality wording, creators, and significance notes. The source’s displayed sold price is hammer-related and buyer-premium treatment remains separate.

Source: [ComicConnect sold archive](https://www.comicconnect.com/browse?filtertype=Sold), [sample lot](https://www.comicconnect.com/item/1108175), [help](https://www.comicconnect.com/article/help), [user agreement](https://www.comicconnect.com/article/user-agreement).

### Rumsey, Cherrystone, and Raritan

These are stamps sources and must not populate Vintage Toys fields. Rumsey exposes catalog-style lot descriptions and realized results through exact public locators. Cherrystone exposes descriptions on legacy and newer result/detail routes, but its current allowlist and permission state need review. Raritan separates a realized-price table from archived catalogue lot descriptions and requires exact auction/lot locators.

If future stamp enrichment is desired, use philatelic fields only, such as country, denomination, catalog number, issue year, condition wording, gum, perforation, cancellation, and certificate references. Keep descriptions as free-text evidence and do not normalize stamp abbreviations into cross-category grades without dedicated rules.

Sources: [Rumsey lot](https://www.rumseyauctions.com/auctions/lot/125/2686), [Rumsey realized results](https://www.rumseyauctions.com/pr/sale/133), [Cherrystone results](https://www.cherrystoneauctions.com/_auction/results.asp?country=RUSSIA), [Cherrystone lot](https://auctions.cherrystoneauctions.com/LotDetail.aspx?inventoryid=24185), [Raritan past auctions](https://www.raritanstamps.com/PastAuc/), [Raritan catalogue lot](https://www.raritanstamps.com/Catold/LotView.php?MA=53&NumberInside=1092).

### Poster Auctions International

Poster Auctions exposes rich poster-art descriptions and structured fields such as artist, size, condition, printer, references, medium, signature, and provenance. However, the project currently treats the source as permission-pending and its remote contract as unverified. It must remain disabled until a stable approved read-only contract and permission state exist. Poster metadata must not be mapped into Vintage Toys fields.

Source: [Price Guide usage](https://auctions.posterauctions.com/poster-price-guide-usage), [sample lot](https://auctions.posterauctions.com/lots/view/1-OJU9N/revue-ngre-1925), [Price Guide](https://auctions.posterauctions.com/poster-price-guide).

### Nate D. Sanders

Nate D. Sanders lot-detail pages expose useful descriptions, but the current catalog-search adapter does not follow result links to those detail pages. The Prices Realized route is login-gated, and catalog results may be active or upcoming rather than completed sales. The source is not registered for Vintage Toys.

Future detail enrichment could support explicit year, brand, line, packaging, completeness, accessories, condition, working features, dimensions, and material, but only after a bounded detail-page contract is verified. Do not expand the source to Vintage Toys through the current adapter.

Sources: [sample lot detail](https://natedsanders.com/LotDetail.aspx?inventoryid=70655), [catalog search](https://www.natedsanders.com/catalog.aspx?searchby=3&searchvalue=fabric), [auction results](https://natedsanders.com/auctionresults.aspx).

### NGC Auction Central

NGC exposes coin identity, grade/service, auction-result rows, and aggregate statistics, but no conventional completed-lot item description. It is locator-only, coins-only, permission-pending, and must not populate Vintage Toys or general catalog fields. If later activated, parse explicit coin fields only, such as year, mintmark, denomination, strike, grade, service, auction date, and lot identity.

Sources: [NGC Auction Central](https://www.ngccoin.com/auction-central/us/), [sample result](https://www.ngccoin.com/auction-central/us/lincoln-cents-wheat-reverse-1909-1958-pscid-99/auctions/1945-d-1c-ms-desig-RD-fgrade-66plus-tgrade-66plus-coinid-12737).

### TCGplayer via ReefAPI

The ReefAPI completed-sales contract does not provide a free-text sold-item description. The adapter synthesizes a description from product set and condition. Product-detail endpoints may expose catalog description, flavor text, notes, attributes, release date, sealed status, printing, language, and condition, but that is catalog/product data rather than an individual completed-sale description.

For Pokemon only, explicit provider fields such as set, card number, rarity, release date, product type, sealed status, condition, printing, and language may be mapped if an approved enrichment is later added. Do not use this source for Vintage Toys or cross-category description fallback.

Sources: [ReefAPI](https://reefapi.com/tcgplayer-api), [TCGplayer product API](https://docs.tcgplayer.com/reference/catalog_getproduct-1), [TCGplayer API terms](https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions).

### Comic Book Realm CGC Analyzer

Comic Book Realm is a guide/context source, not an individual completed-lot feed. Public issue pages expose issue identity, Art Comments, Key Comments, grade-level last-sale dates, recorded-sale counts, populations, and estimated values. Recorded-sale details are membership-gated. Keep it comic guide/context-only and never use it for Vintage Toys or completed-sale valuation.

Sources: [CGC Analyzer](https://comicbookrealm.com/cgc-analyzer/), [sample search](https://comicbookrealm.com/cgc-analyzer/search-results/X-Men%20137), [sample issue](https://comicbookrealm.com/cgc-analyzer/comic/id/2595/marvel-comics-the-amazing-spider-man-12).

## Recommended implementation order

1. Formalize one shared merge contract and test helper for placeholder-aware, field-by-field non-overwrite behavior.
2. Add source-specific extractors for Goldin and Weiss, using Theriault’s implementation as the pattern but not assuming every field has the same semantics.
3. Add bounded extractors for Hake’s and LCG while preserving their current context-only and valuation-disabled treatment.
4. Keep stamps, comics, coins, Pokemon, and poster-art mappings category-specific. Do not create a universal description-to-any-field inference engine.
5. Resolve permission and contract gaps before changing Cherrystone, Poster Auctions, Nate D. Sanders, NGC, or any other pending source.
6. Only consider valuation activation after description extraction, completion, identity, currency, price-basis, buyer-premium, and visual-admission rules are separately tested.

This audit did not implement any of these future changes.
