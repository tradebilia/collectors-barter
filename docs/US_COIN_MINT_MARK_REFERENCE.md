# U.S. coin mint-mark aliases

This reference records Rich's supplied letter, full name and short name chart for Tradebilia coin matching. The matching implementation is `shared/testAiCoinMint.ts`. Values remain verbatim in displayed metadata and recorded scoring evidence; comparison uses mint identity rather than raw string equality.

## Accepted alias groups

- **P:** Philadelphia Mint; Philadelphia.
- **D — Denver:** Denver Mint; Denver.
- **S:** San Francisco Mint; San Francisco.
- **W:** West Point Mint; West Point.
- **O:** New Orleans Mint; New Orleans.
- **CC:** Carson City Mint; Carson City.
- **C:** Charlotte Mint; Charlotte.
- **D — Dahlonega:** Dahlonega Mint; Dahlonega.
- **M:** Manila Mint; Manila.

Comparison ignores case and normalizes spacing and punctuation in these exact labels. Explicit combinations such as `O (New Orleans)` are recognized. An arbitrary sentence containing a mint name is not an exact alias value.

## D must be resolved by the coin year

The U.S. Mint confirms Dahlonega used **D in 1838–1861**, while Denver used **D from 1906 onward**. These date windows disambiguate the reused letter; they are not a complete issue-date catalogue or a new mint/date validity exclusion. [1]

- A dated 1850 `D` matches `Dahlonega` or `Dahlonega Mint`, not Denver.
- A dated 1950 `D` matches `Denver` or `Denver Mint`, not Dahlonega.
- When the candidate supplies only `D`, a missing, unreadable, or gap-year date leaves its comparison with either named mint unresolved and earns no mint points. An unresolved interpretation alone is not a hard exclusion. A separate explicit named mint can supply a resolved witness; the row must display that actual named witness, not the earlier unresolved D.
- Two explicitly different names, `Denver` and `Dahlonega`, remain different.
- Two matching `D` letters can establish the same declared mark without identifying the facility. Independently contrary coin years remain handled by the existing year conflict policy.
- Use issue year, not auction end date, sale date, or retrieval time. Each record's genuine structured year or title year supplies its own context.

## Matching and scoring behavior

For U.S. single-coin targets, apply the same shared exact alias comparison in structured metadata conflicts, the single-coin identity gate, mint ranking points, the metadata comparison row, and exact alias-only visual-difference handling.

A target `New Orleans Mint` and candidate `1903-O ...` should compare as a match and earn the existing **10 mint-mark points**. The target stays `New Orleans Mint`; candidate title evidence stays `O (detected in title)`. A structured candidate `New Orleans` likewise stays that original value and earns the same points. `mint` and `mintMark` describe one scored fact and render as one canonical Mint Mark row.

The title reader recognizes supported letter notation after a four-digit issue year, explicit `mint mark` notation, and the supplied names in a U.S.-scoped title. It does not read unrelated bare letters from prose.

## Safeguards

Do not use substring matching: `D` is not Philadelphia, `P` is not West Point, `C` is not `CC`, and `O` is not San Francisco.

Do not infer `P` or Philadelphia from an omitted, unknown, unmarked, or `no mint mark` field. Facility attribution and physical presence of a mint mark are not identical. The official mint page describes Philadelphia coins without P and historical periods without circulating mint marks. [1]

Do not activate U.S. city/letter aliases for a foreign or unknown-issuer target. For a U.S. target, an unspecified candidate country can inherit the comparison scope only; this is not independent proof of its issuer, and explicit country conflicts remain enforced. Manila is included in the supplied U.S.-mint reference, but an explicitly Philippine-issuer record requires its own issuer-aware policy rather than a guessed U.S. issuer.

Preserve every available contrary mint observation. A matching structured alias cannot hide a contrary title mark or another structured alias. Unknown candidate evidence earns no mint points but does not become a hard mismatch.

An exact visual observation pair such as `New Orleans Mint` / `O` is an alias match, not a material difference. This does not override a false `mintMarkMatches` observation, an explicitly visible absence, an actual different mark, or an unreadable/cropped mint area. Do not reinterpret sentences such as `No O mint mark, area clearly visible` as alias labels.

Signed raw mint attestations, target fingerprints, provenance verification, price/date authority, visual-review requirements, other category rules, score weights and caps are unchanged. The alias comparator does not issue approval or admit an active asking listing as a completed sale.

If a deciding mint observation is exactly `D` and its genuine structured issue year is not recoverable from the signed listing title, the server can also sign a bounded four-digit `candidateMintYear`. This optional mint-only context preserves the same D interpretation during issuance and verification. It is not a sale date or general candidate metadata authority. Its signature/hash binding and seal-time equality prevent client overlays or later provider metadata changes from changing the interpretation. Existing tokens without it retain their existing rules; a missing year cannot be fabricated from the target.

## References

The nine alias rows come from Rich's supplied chart, November 25, 2026. The chart was read directly in the conversation; the image was not reopened.

[1]: https://www.usmint.gov/learn/collecting-basics/mint-marks "United States Mint — Mint Marks"

Official source read November 25, 2026. It supports the D reuse/date windows and the distinction between facility attribution and an actual P mint mark. Manila is retained from the supplied chart, not claimed as verified by that page.
