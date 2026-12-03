# Tradebilia Hard-Exclusion Inventory

## Purpose and scope

This inventory documents the deterministic hard-exclusion rules currently represented in the Tradebilia matching and visual-admission code. It covers every configured category and item type, including shared rules and category-specific rules.

A hard exclusion means the candidate is withheld from the normal visual-review or valuation path because the system has an explicit, material contradiction. A score of “different” in the metadata table is not automatically a hard exclusion. Supporting fields such as vehicle type, board-game publisher, board-game year, piece count, and ordinary title variations are intentionally not hard exclusions under current policy.

The inventory is based on `server/testAiVisualSourceFilter.ts`, `shared/testAiMetadataConflict.ts`, `server/stampFormat.ts`, `shared/testAiItemType.ts`, and the canonical item-type registry in `client/src/lib/fieldDefinitionsRemaining.ts`. Rules are subject to the source code and may change as the matching policy evolves.

## Shared rules applied across categories

These rules can apply to multiple or all item types, subject to explicit category exceptions:

- **Quantity / multi-item mismatch:** A single-item target is held when the candidate explicitly declares multiple items, a lot, bundle, group, collection, assortment, multipack, or a numbered multi-item listing. Coin-set targets and legitimate console sets are handled as exceptions.
- **Grading state:** A target explicitly graded versus a candidate explicitly raw/ungraded, or the reverse, is a hard conflict. Disney Pins are exempt from grading-state logic.
- **Numeric grade:** When both sides are explicitly graded, a candidate grade that is materially different from the target grade is a hard conflict. Comparable numeric formats are normalized; equivalent representations such as `75.00` and `75` are not conflicts.
- **Grading company:** A different explicit grading company is a hard conflict when the target is graded. Video-game PSA and WATA are treated as equivalent in the approved policy; a console title using WATA with VGA evidence is handled as VGA.
- **Sealed state:** Explicit sealed versus explicitly opened/unsealed is a hard material conflict when both states are known.
- **Usability / completeness condition:** Explicit parts-only, damaged, or incomplete versus explicitly usable/complete is a hard material conflict.
- **Signature state:** Explicit signed versus explicitly unsigned is a hard conflict where the field is applicable.
- **Original versus reproduction:** Explicit original versus reproduction/facsimile is a hard authenticity conflict.
- **Component-only product:** A candidate explicitly marked replacement-part-only, component-only, or part-only is held when the target is not explicitly the same component.
- **Declared product form / variant:** Explicit incompatible product forms or declared variants can be held when the category treats that form as identity-defining. Movie edition wording and video-game seller variant wording have documented soft exceptions.
- **Exact provider duplicate:** An identical provider record reference is retained as context-only rather than sent through duplicate visual review. This is not an identity mismatch, but it is an exclusion from duplicate processing.

## Coins

### Single coin

Hard exclusions include:

- Explicit coin core identity mismatch: country/issuing authority, denomination, year/date, mint mark, coin subtype, series/type, or other core identity declared by the target.
- Explicit variety or designation mismatch when the field is an identity-defining variety/designation.
- Explicit composition/material mismatch when the configured coin identity requires it.
- Explicit mint-mark conflict, including a visible candidate mint mark that contradicts the target. Bare missing U.S. mint marks are not automatically treated as a conflict because Philadelphia is the default convention.
- Explicit grade, grading-company, grading-state, sealed/raw, or unusable-condition conflicts under the shared rules.
- Explicit restrike status conflict where the target declares an original/restrike state.
- A candidate that is explicitly a set, lot, bundle, or multi-coin product when the target is a single coin.

Not hard exclusions: ordinary title wording differences, equivalent denomination aliases such as `50c` and `half dollar`, supported variety aliases, and a missing URL or transaction ID.

### Coin set

Hard exclusions include:

- Candidate is an individual coin, while the target is a coin set.
- Set name or series mismatch.
- Country/issuing authority mismatch.
- Year/date mismatch.
- Set-type mismatch, such as proof set versus an incompatible set type.
- Declared number-of-coins mismatch.
- Original-packaging status mismatch when both sides explicitly declare yes/no.
- Explicit grading, authenticity, sealed-state, unusable-condition, or component-only conflicts where applicable.

### Paper money / banknote

Hard exclusions include explicit mismatch in:

- Country or issuing authority.
- Denomination or note value.
- Year or issue date.
- Shared grading, authenticity, sealed-state, unusable-condition, and multi-item rules where applicable.

### Collection lot

Collection/lot targets are not forced through single-item identity rules. Candidate multi-item language is expected and is not treated as a single-item mismatch. Genuine explicit conflicts in configured identity, grading, authenticity, or material fields can still be retained as hard conflicts.

## Comics

### Single comic

Hard exclusions include:

- Issue number mismatch.
- Publisher mismatch.
- Distribution type mismatch, including Direct versus Newsstand.
- Explicit variant-cover or variant-description mismatch.
- Original versus facsimile/reprint/reproduction mismatch.
- Signed versus unsigned mismatch when explicitly declared.
- Shared grade, grading company, grading state, authenticity, sealed-state, and multi-item conflicts.
- Declared incompatible edition or product-form variants.

### Original art

The item type is not treated as a normal single-comic issue. Hard exclusions are limited to explicit incompatible product form, authenticity/original-versus-reproduction, signed-state, grading conflicts when applicable, and declared multi-item/lot conflicts. Issue-number logic is not assumed merely because an original-art record mentions a comic issue.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-issue identity rules are not applied as if the target were one comic. Explicit authenticity, product-form, grading, and other configured material contradictions can still hold a candidate.

## Sports cards

### Single card

Hard exclusions include:

- Candidate is a set, unopened product, bundle, or multi-card product rather than a single card.
- Player/card name identity mismatch when explicitly declared.
- Year mismatch when explicitly declared.
- Manufacturer/brand, set/series, sport, team, league, or card-number mismatch when those fields are configured as identity evidence.
- Explicit parallel, serial-number, variant, finish, or edition mismatch.
- Explicit grading company, numeric grade, grading state, sealed/raw, or authenticity conflict.
- Declared incompatible product-form variants.

### Card set

Hard exclusions include:

- Candidate is a single card rather than a set.
- Set identity, year, manufacturer/brand, series, sport, team, league, or declared card-count mismatch.
- Explicit set/complete/partial status mismatch when the target requires a specific set state.
- Explicit variant, parallel, serial-number, grading, sealed-state, authenticity, or product-form conflicts.

### Unopened product

Hard exclusions include:

- Candidate is a single card or a different product form rather than the target unopened product.
- Product identity, set, product type/configuration, year, or declared card-count mismatch.
- Explicit opened/unsealed versus unopened/sealed mismatch.
- Explicit grading company, grade, authentication, or other material state mismatch.

### Collection lot

Collection-lot targets are not treated as single cards. Candidate multi-item language is compatible with the target type, while explicit identity, grading, authenticity, and product-form contradictions remain eligible for hard conflict handling.

## Stamps

### Single stamp

Hard exclusions include:

- Country or issuing authority mismatch.
- Issue year/date mismatch.
- Scott/catalog number mismatch.
- Denomination mismatch after stamp-denomination equivalence normalization.
- Mint/used/unused/CTO status mismatch.
- Hinge status mismatch, including hinged versus never hinged/unhinged where explicitly declared.
- Incompatible stamp format, such as a single stamp versus an attached pair or incompatible sheet/block format.
- Explicit attached-pair unit conflict.
- Shared grade, grading company, grading state, authenticity, and multi-item conflicts.

PSE certificate handling is specialized: a certificate-only stamp target does not require a slab, but an explicit different certifier/grade or wrong stamp identity remains a hard conflict.

### Stamp set / sheet

Hard exclusions include:

- Country or issuing authority mismatch.
- Issue year/date mismatch.
- Incompatible set/sheet/block/single format.
- Explicit attached-pair or unit-count conflict.
- Declared Scott/catalog number, denomination, mint/used, hinge, gum, or other identity mismatch when the field is populated and applicable.
- Shared grading, authenticity, and product-form conflicts.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-stamp unit rules are not automatically applied as if the target were one stamp, but explicit incompatible format or authenticity conflicts remain material.

## Video games

### Game

Hard exclusions include:

- Candidate item type mismatch, such as console or accessory when the target is a game.
- Game-title/product identity mismatch.
- Platform/console/system mismatch.
- Edition, region, release-type, format, or catalog/UPC identity mismatch when explicitly declared.
- Explicit incompatible product form, such as loose versus boxed/sealed or a different release configuration.
- Shared grade, grading company, grade, sealed/raw, authenticity, and multi-item conflicts.

Generic seller variant wording alone is not automatically a hard exclusion; the configured identity fields and visual review remain authoritative.

### Console

Hard exclusions include:

- Candidate item type mismatch, such as a game or accessory when the target is a console.
- Console/system identity mismatch.
- Explicit compatible-platform or system mismatch where configured.
- Edition, region, product form, or declared console-set mismatch when identity-defining.
- Shared grade, grading company, grade, sealed/raw, authenticity, and multi-item conflicts.

Legitimate console set wording such as action/control-deck/starter sets is protected from generic multi-item rejection when the target is a console set.

### Accessory

Hard exclusions include:

- Candidate item type mismatch.
- Accessory name/type identity mismatch.
- Compatible platform/system mismatch.
- Explicit product-form, edition, region, sealed/raw, grading, authenticity, or multi-item conflicts.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-game, single-console, or single-accessory product-form rules are not applied as if the target were one item.

## Movies

### Individual movie

Hard exclusions include:

- Candidate is a box set, complete series, trilogy, quadrilogy, or movie collection/lot rather than an individual movie.
- Movie title mismatch.
- Format mismatch, such as DVD, Blu-ray, 4K UHD, VHS, or LaserDisc when explicitly configured.
- Release-year mismatch.
- Region mismatch.
- Explicit sealed versus opened/used mismatch.
- Shared grade, grading company, grading state, authenticity, and multi-item conflicts.

Movie “Special Edition” wording alone is treated as a soft difference rather than an automatic hard exclusion.

### Box set

Hard exclusions include:

- Candidate is explicitly an individual movie when the target is a box set.
- Candidate is a collection/lot without box-set evidence.
- Box-set name mismatch.
- Format mismatch.
- Declared movie/season count mismatch.
- Explicit sealed-state, grading, authenticity, or product-form mismatch.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Individual-movie versus box-set rules are not applied as if the target were one product, but explicit configured identity and material conflicts remain possible.

## Music

### Vinyl record, cassette tape, compact disc, eight-track tape, and other music format

The same core music rules apply to each format, with format equivalence and format-specific normalization:

- Artist/performer identity mismatch.
- Release title/album identity mismatch.
- Format/media-format mismatch, such as vinyl versus cassette, CD, or eight-track.
- Record-label mismatch when explicitly identity-defining.
- Catalog number mismatch when configured.
- Country/region mismatch when configured.
- Pressing or pressing-details mismatch when explicitly declared.
- Media condition conflict, such as a target requiring a specific physical condition and the candidate explicitly declaring an incompatible condition.
- Shared multi-item, grading, authenticity, sealed-state, and reproduction conflicts where applicable.

## Autographs

### Signed item

Hard exclusions include:

- Signer identity mismatch.
- Signed-item type mismatch, such as baseball versus photograph when explicitly declared.
- Explicit authentication/authenticator conflict where the target requires a specific authentication company or status.
- Explicit signed versus unsigned conflict.
- Explicit original/reproduction or facsimile conflict.
- Shared multi-item and material conflicts where applicable.

Autographs do not use the ordinary graded-collectible rules for a signed-item target unless grading information is independently configured and applicable.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-signer or single-object assumptions are not applied as if the target were one signed item, but explicit authentication, authenticity, signer, or product-form contradictions may still be hard conflicts.

## Vintage toys

### LEGO

Hard exclusions include:

- LEGO set number mismatch when explicitly identified.
- Candidate item type/product-form mismatch.
- Explicit completeness or sealed/opened conflict when applicable.
- Shared grading, authenticity, material-state, and multi-item conflicts.

Piece count is supporting comparison/scoring evidence only and is not a hard exclusion. A title number is not automatically a set number unless the bounded parser identifies it as one.

### Plush / stuffed toy

Hard exclusions include:

- Toy name/character identity mismatch when explicitly declared and not confirmed by an independently matching title-derived identity.
- Brand or franchise contradiction when genuinely unrelated.
- Explicit completeness, packaging, authenticity, grading, or material-state conflict when configured.
- Shared multi-item conflict.

### Electronic toy

Hard exclusions include:

- Toy name/product identity mismatch.
- Brand/franchise contradiction when genuinely unrelated.
- Working-condition/product-state contradiction when explicitly declared and identity-defining for the target.
- Explicit packaging, completeness, authenticity, grading, or sealed-state conflict.
- Shared multi-item conflict.

### Model kit

Hard exclusions include:

- Model/kit identity mismatch.
- Brand/franchise contradiction when genuinely unrelated.
- Explicit built-versus-unbuilt conflict.
- Explicit completeness, packaging, authenticity, grading, or sealed-state conflict.
- Shared multi-item conflict.

### Action figure / doll

Hard exclusions include:

- Toy name/character identity mismatch when genuinely contradictory.
- Brand/franchise contradiction when genuinely unrelated.
- Explicit accessories/completeness/packaging conflict when the field is identity-defining and explicitly contradictory.
- Explicit grading, authenticity, sealed/opened, or material-state conflict.
- Shared multi-item conflict.

A broader structured identity is not a hard conflict when the target identity is contained in the structured value and independently confirmed by the candidate title. This prevents values such as `TMNT Scratch The Cat` from excluding target `Scratch Cat`.

### Vehicle

Hard exclusions include:

- Vehicle name/model identity mismatch when genuinely contradictory.
- Brand/franchise contradiction when genuinely unrelated.
- Explicit packaging, completeness, authenticity, grading, or sealed-state conflict.
- Shared multi-item conflict.

Vehicle type is comparison/scoring evidence and is intentionally not a hard exclusion under the current policy.

### Playset

Hard exclusions include:

- Playset name identity mismatch.
- Brand/franchise contradiction when genuinely unrelated.
- Explicit completeness, packaging, authenticity, grading, or sealed-state conflict.
- Shared multi-item conflict.

### Board game / puzzle

Hard exclusions include:

- Game/puzzle name identity mismatch.
- Explicit product-form or completeness conflict where the target requires a specific state.
- Explicit box/instructions state conflict when identity-defining and explicitly contradictory.
- Shared grading, authenticity, sealed-state, usability, and multi-item conflicts.

Board-game year and publisher/brand are comparison/scoring evidence only and are intentionally not hard exclusions.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-toy identity and single-item quantity assumptions are not applied as if the target were one toy, but explicit incompatible identity, authenticity, grading, and material conflicts remain possible.

## Pokémon

Pokémon is supported by the current conflict and scoring implementation (`pokemonIdentityConflict`) and is included here even though the current `CATEGORY_ITEM_TYPES` object does not currently expose a Pokémon key. The implementation recognizes four Pokémon item types.

### Single card

Hard exclusions include:

- Candidate item type mismatch, including a set, unopened product, or collection/lot when the target is a single card.
- Card name identity mismatch.
- Set identity mismatch.
- Language mismatch when explicitly declared.
- Finish mismatch, such as normal versus holo, reverse holo, full art, rainbow, or gold.
- Card type/mechanic mismatch, such as VMAX, VSTAR, GX, ex, BREAK, Tag Team, Radiant, Amazing Rare, or ACE SPEC.
- Rarity mismatch when explicitly declared.
- Edition or era mismatch when explicitly declared.

### Set

Hard exclusions include:

- Candidate item type mismatch, including a single card, unopened product, or collection/lot.
- Set identity mismatch.
- Language mismatch.
- Set state mismatch, such as master/complete versus partial/incomplete, when explicitly declared.
- Card-count mismatch when explicitly declared.

### Unopened product

Hard exclusions include:

- Candidate item type mismatch, including a single card, set, or collection/lot.
- Product name or set mismatch.
- Product configuration mismatch, including booster box/pack, Elite Trainer Box, collection box, blaster box, tin, premium collection, or Build & Battle box.
- Language mismatch.
- Release-year mismatch when explicitly declared.
- Explicit sealed versus opened/resealed status conflict.
- Explicit authentication-status conflict.
- Explicit authentication-company conflict when both sides require authentication.
- Explicit from-a-sealed-case (FASC) versus not-FASC conflict.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Single-card, set, and unopened-product identity rules are not applied as if the target were one item, but explicit material conflicts remain possible.

## Disney Pins

### Single pin

Hard exclusions are visual-identity focused:

- Different character when the primary character is visible and explicitly comparable.
- Different artwork, pose, silhouette, pin shape, color pattern, visible design detail, or pin layout.
- Different pin count/form when the target explicitly requires it.
- Different backing card, event, set, edition, or release detail only when the target metadata explicitly identifies that secondary detail as identity-defining and the candidate visibly contradicts it.

Disney Pins intentionally ignore grading company, certification, slab, numeric grade, and raw-versus-graded signals. Generic backing-card or packaging variation alone is a soft difference, not a hard exclusion.

### Pin set

Hard exclusions include primary pin-artwork/character/layout contradictions and explicitly required set/event/edition/form mismatches. Generic packaging or backing-card variation alone is not sufficient.

### Collection lot

Collection-lot targets are allowed to remain multi-item. Primary identity contradictions remain hard when the candidate can be independently compared; generic secondary packaging differences remain soft unless the target explicitly requires that detail.

## Important admission distinction

The system has several non-hard outcomes that can look similar in the interface:

- **Context-only hold:** the candidate is retained for audit/context but not used in the ordinary valuation path.
- **Review required:** evidence is unresolved or unreadable; the system should not guess a mismatch.
- **Hard exclusion:** a deterministic material contradiction has been established.
- **Score difference:** a field can display “different” for comparison/scoring without being permitted to hard-exclude the candidate.

The current policy requires that a confirmed metadata match cannot itself create a hard exclusion. Title-derived confirmation can resolve a broader structured identity value only when the target tokens occur in both the explicit candidate identity and the candidate title. Genuine contrary observations remain hard conflicts.

## Source map

- Canonical category/item types: `client/src/lib/fieldDefinitionsRemaining.ts`, `CATEGORY_ITEM_TYPES`.
- Universal conflict gate: `server/testAiVisualSourceFilter.ts`, `universalCandidateConflict`, `universalGradeConflict`, `gradeCompanyConflict`, `explicitGradingStateConflict`.
- Shared metadata conflict collector: `shared/testAiMetadataConflict.ts`, `findMaterialMetadataConflicts`.
- Declared identity review assembly: `server/testAiVisualSourceFilter.ts`, `buildDeclaredIdentityReviews`.
- Category-specific identity functions: `coinSingleIdentityConflict`, `coinSetIdentityConflict`, `pokemonIdentityConflict`, `movieIdentityConflict`, `paperMoneyIdentityConflict`, `stampsIdentityConflict`, `videoGameIdentityConflict`, `sportsCardSingleCardConflict`, `sportsCardSetConflict`, `sportsCardUnopenedProductConflict`, `musicIdentityConflict`, `comicSingleIdentityConflict`, `disneyPinsIdentityConflict`, and `vintageToyIdentityConflict`.
- Final Mercari reason propagation: `server/testAIRouter.ts`, `MERCARI_HARD_EXCLUSION`.
