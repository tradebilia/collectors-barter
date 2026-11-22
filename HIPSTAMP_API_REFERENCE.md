# HIPStamp API reference for the Tradebilia sandbox

## Verified API contract

The official HIP eCommerce documentation states that HipStamp is accessed at `https://www.hipstamp.com/api`. The active-listings collection is `GET /listings`, not `/listings/active` in the current API implementation. Example:

```text
GET https://www.hipstamp.com/api/listings?limit=25&page=1
```

Authentication can use the `X-ApiKey` header or the `api_key` query parameter. Tradebilia uses the header so the key is not placed in request URLs.

Documented default limits are 10,000 requests per 24 hours and 10 requests per second per API key. The integration is read-only and sandbox-only.

## Observed active-listing response

The live response returned an object with `count`, `type`, `results`, `params`, and `facets`. Listing records included:

- `id`, `name`, `description`, `url`, `images`
- `listing_type`, `active`, `closed`, `quantity`
- `start_price`, `buyout_price`, `current_price`, `currency`
- `username`, `category_id`, `category_path`
- `start_time`, `created_at`, `duration`
- Stamp-specific fields including country, catalog number, stamp type, condition, centering, format, certificate flag, certificate grade, and topic

## Tradebilia source role

HIPStamp active listings are current asking-price and supply context. They are not completed-sale evidence. They must not directly set the deterministic valuation or verdict.

For Stamps, the query should prioritize catalog number, country, issue year when known, denomination, PSE/certification company, grade, and **physical format**. A single stamp, raw hinged block, raw unhinged block, stamp set, and raw collection lot are separate market objects. Mint hinged (MH), previously hinged, and mint never hinged (MNH) singles are also separated because the condition can materially change value. Candidate admission should preserve the exact listing URL, price, currency, listing type, seller, image, and stamp-specific fields. Only USD records with positive prices should enter the displayed price metrics; non-USD records remain excluded from USD metrics with a transparent diagnostic.

The sandbox classifies the selected target and each candidate listing, adds format terms to the HIPStamp query, excludes known format mismatches, and reports the target format plus the number of excluded mismatches. Unknown format remains conservative: it does not discard a candidate solely because the listing omits format information. This prevents a raw hinged block from inflating a single-stamp comparable set while retaining sparse listings for review.

## Retired sold / closed integration — November 22, 2026

HIPStamp Sold / Closed has been removed because the API owners no longer supply this information, as confirmed by the project owner. There is no selectable source, client query, server RPC, store discovery, or closed-listing request. Do not retry its former endpoint or treat its retirement as a credentials problem.

Existing stored data is not deleted. Retired-source packets and rows are excluded from candidate display, audit submissions, current/historical context, analysis, and valuation, including legacy signed observations. Retired-source summary claims are removed; unseparable legacy aggregate coverage requires a fresh supported-source run. The old source ID remains only as an inert rejection tombstone and regression fixture.

HIPStamp Active remains supported and unchanged: every distinct nonempty primary, year-and-country, and Scott-only query executes in that order, with at most three requests, a first-ID union, the existing filters and 20-row presentation cap, and USD asking-price context only. Its matching, visual review, scoring, and provenance/security boundaries are unchanged.

## Terms and rights boundary

HIP eCommerce terms prohibit crawling, scraping, or spidering pages and state that API use is governed by the API documentation and API Terms of Use. Catalog content may be used solely in connection with HIP eCommerce listings, may be modified or revoked, and may contain third-party copyrighted or proprietary material. The sandbox adapter therefore uses the authorized API key, requests only the minimum page size needed for a lookup, does not scrape HTML pages, does not store HIPStamp data in the database, and labels the result as contextual asking-price evidence.

## Sources

- [HIP eCommerce API basics](https://hip-ecommerce.readme.io/reference/api-basics)
- [HIP eCommerce API documentation index](https://hip-ecommerce.readme.io/llms.txt)
- [Find active listings](https://hip-ecommerce.readme.io/reference/listings)
- [HIPStamp API field values](https://www.hipstamp.com/api-field-values)
- [HIPStamp terms](https://www.hipstamp.com/terms)
