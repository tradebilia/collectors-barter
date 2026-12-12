# Cardsight Mark McGwire #401 investigation — 2026-12-12

## Scope

Target: Mark McGwire, 1985 Topps #401, Sports Cards, PSA 10.

The current Cardsight catalog lookup resolves exactly one candidate:

- CardSight card UUID: `47794976-a3f5-4f8f-a585-833f5fba60ea`
- Release: Topps
- Release year: 1985
- Number: 401
- Attribute: RC
- Parallel list: only `Collector's Edition (Tiffany)`; the target has no declared parallel, so the base-card partition is correct.

## Authoritative sources

- Cardsight API reference: https://cardsight.ai/documentation/api-reference
- OpenAPI JSON: https://api.cardsight.ai/documentation/json
- Price-data explanation: https://cardsight.ai/solutions/price-data

The OpenAPI reference documents:

- `GET /v1/pricing/{card_id}` as historical bid/ask data.
- `listing_type=auction` as completed auction sales and `listing_type=fixed` as Buy-It-Now asking prices, not necessarily completed sales.
- `period=90d`, `1y`, `all`, and other lookback values.
- `grade_id` as an exact grade UUID filter; `limit` maximum 500 for the GET endpoint.
- `GET /v1/marketplace/{card_id}` as active listings, with the same exact `grade_id` filtering and `limit` maximum 500.
- Pricing responses contain `raw.records`, grouped `graded[].grades[].records`, per-group `count`, and `meta.total_records`.
- Marketplace responses contain the same raw/graded grouping and `meta.total_records`.
- Pricing `as_of_date` is the provider’s effective window anchor; paging farther back uses an older `as_of_date`, not a larger limit.

## Live read-only observations

Probe date: 2026-12-12; provider `as_of_date`: 2026-12-12.

### Unfiltered requests used by the old adapter

`GET /v1/pricing/47794976-a3f5-4f8f-a585-833f5fba60ea?period=90d&listing_type=both&limit=100`

- HTTP 200.
- `meta.total_records`: 94.
- `raw.records`: 61.
- PSA groups returned: 6 (1), 8 (9), 9 (12), 7 (2); no PSA 10 records/group in the returned arrays.

The same result shape appeared for `period=30d` and `period=1y` in the current provider response. `limit=1000` is rejected with HTTP 400; the documented hard cap is 500.

`GET /v1/marketplace/47794976-a3f5-4f8f-a585-833f5fba60ea?listing_type=both&limit=100`

- HTTP 200.
- `meta.total_records`: 101 (62 raw, 39 grouped graded).
- PSA 10 active group: 1 record, a Fanatics fixed-price listing at $6,500.
- Other PSA grades, other companies, raw rows, and a provider search-link row are also returned.

### Exact provider grade filter

The marketplace response exposes the PSA 10 grade UUID:

`4c004b81-2c7d-4d29-b69a-dc8d2f477aeb`

`GET /v1/pricing/47794976-a3f5-4f8f-a585-833f5fba60ea?grade_id=4c004b81-2c7d-4d29-b69a-dc8d2f477aeb&period=90d&listing_type=both&limit=500`

- HTTP 200.
- `meta.total_records`: **15**.
- PSA 10 group `count`: **15**, `records.length`: **15**.
- Sources: eBay 13, Fanatics 2.
- Listing types: 9 fixed/Buy-It-Now asks and 6 auction/completed sales.
- Dates run from 2026-09-15 through 2026-12-03.

This exactly matches the user’s Cardsight website screenshot (`PSA 10 — 15 listings`, `Listings (15)`, last 90 days). The old adapter could not recover these rows because it filtered the unfiltered grouped response after retrieval, and the provider’s unfiltered response did not include the PSA 10 group. Title parsing was not the root cause.

The same exact `grade_id` request with `period=1y` returns 20 records and `period=all` returns 22. Therefore the website’s 15 is specifically the 90-day exact-grade pricing result set, not the 1-year set and not the current marketplace count.

`GET /v1/marketplace/{card_id}?grade_id=<PSA10>&listing_type=both&limit=500` currently returns 2 total records: one grouped PSA 10 active listing and one raw/provider search-link row. The broad marketplace request remains useful for the existing audit/context partition; only exact PSA 10 rows are primary.

### Time series

The unfiltered monthly time-series response reports PSA 10 totals over its 12-month window (7 auction, 13 fixed before outlier filtering; filtered counts are 2 and 1). It is a rollup, not the website’s 15 row listing set, and cannot replace the exact pricing records because it has no individual listing URLs/titles.

## Correct classification

- Exact pricing rows with `listing_type=auction`: completed auction/sold evidence; may proceed toward valuation only after existing identity, provenance, economics, date, duplicate, visual, currency, and final-decision safeguards.
- Exact pricing rows with `listing_type=fixed`: historical Buy-It-Now asking-price context; never completed-sale valuation evidence.
- Marketplace rows: active asking-price context; may enter Current Market Context after existing gates, never valuation.
- PSA 9, other graders, raw, search-link, and duplicate rows: retained only in broader audit/context where applicable; cannot enter the exact PSA 10 primary route.

## Planned scoped correction

1. Resolve the target company/grade provider `grade_id` from the existing graded marketplace response (and use the provider’s exact UUID rather than title inference).
2. Request pricing with `grade_id` and `period=90d`, `listing_type=both`, and a documented safe limit of 500.
3. Apply the same exact grade filter to the time-series request where supported.
4. Preserve broad marketplace visibility and existing exact/other/raw partitioning, deduplication, current-market routing, and valuation blockers.
5. Add a fixture/regression for the exact 15-record PSA 10 payload shape and assert 15 exact records, 9 fixed vs 6 auction, no PSA 9/BGS/raw rows in the exact pricing set, and no live/fixed row becomes valuation evidence.

No provider credentials are included in this note. No database writes, migrations, seeds, publication, or public GitHub synchronization were performed during the investigation.
