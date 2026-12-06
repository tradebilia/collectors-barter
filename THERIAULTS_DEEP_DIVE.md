# Theriault’s auction-results deep dive

## Finding

Theriault’s does have public Barbie auction results. The current Tradebilia adapter returns no records because it looks for rendered lot anchors and visible lot blocks, while Theriault’s event pages place the lot inventory in an escaped Inertia `data-page` JSON payload. The public HTML contains the data, but not as ordinary `<a href="/events/listing/...">` elements that the generic parser can see.

## Reproduction

Public Barbie event page tested:

- https://www.theriaults.com/events/event/298/marquis-barbie-returns-again-sunday-december-7-2025

The page responds HTTP 200 with HTML. Its `data-page` payload contains `props.listings.data` with 298 entries. The first entry includes:

- `id: 79951`
- title: `1960 Blonde #4 Ponytail Barbie Doll in "Plantation Belle" Costume`
- `status: sold`
- `is_sold: true`
- `highest_bid_amount: "400.00"`
- `sold_price: 400`
- `lot_number: "1"`
- `description` with the doll details and Mattel reference
- `end_time: 2025-12-07T16:03:38.000000Z`
- `hero`, `hero_md`, and `thumbnail` image URLs
- relative lot URL `/events/listing/79951/1960-blonde-4-ponytail-barbie-doll-in-plantation-belle-costume`

The exact current parser call against this downloaded page returned:

- status: `success`
- candidate records found: `0`
- sales: `0`
- context: `0`

That result is caused by the parser’s `collectCandidateBlocks()` function. It scans `document.querySelectorAll('a[href]')`, but the lot URLs are present only as escaped JSON such as `\/events\/listing\/79951\/...`. The current parser never reaches the structured sold-price data.

## Why the UI can show no results

The Theriault’s source is currently registered as `public_locator_required`, not `automatic_title_search`. Its UI instruction is therefore to paste a public event or lot URL. If no URL is supplied, `buildSpecialistMarketplaceRequest()` returns setup-required and makes no remote request. If a valid event URL is supplied, the request succeeds but the generic HTML parser finds zero lot records because it does not decode `data-page`.

The relevant current code is:

- `shared/sandboxSpecialistSources.ts`: Theriault’s is locator-required and context-only.
- `server/specialistMarketplaceMarketData.ts`: `SOURCE_RULES.theriaults` allows event/listing/archive paths, but `parseSpecialistMarketplaceHtml()` uses the generic DOM-anchor parser.
- `buildSpecialistMarketplaceRequest()`: Theriault’s falls through to the locator-required URL branch.
- `lookupSpecialistMarketplace()`: a supplied Theriault’s URL is fetched and passed to the generic parser; there is no Theriault’s-specific hydration-payload branch.

## Public event discovery

Theriault’s exposes a year-specific archive route:

- https://www.theriaults.com/events/archive/2025
- https://www.theriaults.com/events/archive/2026

The route returns an Inertia `data-page` payload with an `events` array, including event IDs and slugs. Examples found in the public archive include:

- Event 298: `Marquis: Barbie Returns Again - Sunday, December 7, 2025`
- Event 262: `Golden: The Barbie Collection of Bill Greening - Sunday, May 18, 2025`
- Event 317: `Sparkling: Barbie Doll Auction - Saturday, April 18, 2026`
- Event 331: `Marquis: "ELUSIVE" - Treasures from Barbie's Past - Saturday, October 10, 2026`
- Event 8: `VINTAGE BARBIE - THE THOMAS ROMANOTTO COLLECTION` in the 2022 archive

The year route is `/events/archive/{year}`. A query parameter such as `?year=2025` was ignored and continued to return the default 2026 archive, so an automatic adapter must use the path form.

## Recommended retrieval design

The safest fix is a Theriault’s-specific read-only adapter with two bounded stages.

First, discover relevant event URLs from `/events/archive/{year}`. Parse only the public `data-page` payload, select events whose title or description is relevant to the target’s Vintage Toys identity, and bound the number of years and event pages fetched. The archive page itself is not a lot-results endpoint.

Second, fetch each selected event page and parse `data-page.props.listings.data`. Normalize each entry from structured fields instead of scraping visible text:

- use `title` and `description` for identity and metadata;
- use `status === "sold"`, `is_sold === true`, or a positive `sold_price` as completed-sale evidence;
- use `sold_price` or `highest_bid_amount` as the realized amount, with an explicit source policy for whether the amount is hammer or all-in;
- use `end_time` for the sale date;
- use `id` and `lot_number` for stable identifiers;
- resolve the relative `url` against the event URL;
- use `hero`/`hero_md`/`thumbnail` for the candidate image;
- preserve unsold/passed/no-price rows as context or diagnostics rather than silently dropping them.

For the first implementation, the source should remain context-only until Theriault’s price semantics are verified. The event page exposes `buyers_premium` and related event fields, so the adapter should preserve the raw bid/price basis and not label the result all-in without confirming that policy. The adapter can still return the records for context and visual review.

The existing deterministic identity review can then be applied to each normalized lot. This is important because a Barbie event contains many dolls, costumes, accessories, and multi-item lots. A matching event title alone is not enough; lot-level title/description identity and lot quantity must remain authoritative.

## Alternative fallback

If automatic archive discovery is considered too broad for the first change, the smallest reliable repair is to keep the existing locator-required contract and add only a Theriault’s `data-page` parser for a supplied event URL. That would immediately make the known Barbie event return its sold lots. The larger automatic event-discovery adapter can then be added separately after source-rate and bounded-request rules are agreed.

## No code change made during this investigation

This document records the read-only investigation. No production request, database operation, migration, seed, deployment, checkpoint, commit, or push was performed.
