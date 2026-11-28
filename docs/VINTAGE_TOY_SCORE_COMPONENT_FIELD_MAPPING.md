# Vintage Toy comparison-table field mapping

Updated: November 28, 2026. Includes the field-by-field metadata consistency audit, revised Plush allocation, and authorized Carded completeness. A clean Carded Vintage Toy title establishes completeness for both its existing award and final category identity.

## Why this mapping exists

The action-figure form saves **Toy Name / Character** as `toyName`, while the existing scorer records its 25-point contribution as `toyNameCharacter`. The previous table treated these as separate rows: a populated name row had no points and an Unknown/Unknown row owned the award. Its presentation model lookup also failed to resolve stored subtype `action_figure` to the existing `action figure/doll` model, so it showed earned points as the full potential.

The comparison now has one populated canonical `toyName` row with `scoreComponent: toyNameCharacter`. It owns the existing award once. The same subtype-scoped approach connects the other existing toy fields with their scoring components and seeds every declared component, including those with no evidence or award.

The follow-up fixes MATCH with zero points where the existing title or structured comparator accepts a genuine scored-field match, including Year, MOC/Carded packaging, and punctuation/token-normalized names. The scorer re-reads raw evidence through the same component aliases and comparison semantics; it never awards points from a transported or browser MATCH flag. These are existing fields and parsers, not new inventory fields, schema changes, or a category-wide vocabulary expansion.

## Sources and scope

The form/master-label mappings below were checked against `client/src/lib/fieldDefinitionsGenerated.ts`; active components, weights, and side-specific aliases were checked against `VINTAGE_TOY_SCORE_FIELDS` and `vintageToyVisualScore` in `server/testAiVisualSourceFilter.ts`. The separate master spreadsheet was unavailable in this session. LEGO rows and any scorer component absent from the generated form are identified as existing scorer-facing fields rather than newly verified spreadsheet labels.

In particular, the existing model/kit scorer includes Year and the plush scorer includes Franchise, while those particular generated subtype forms omit these fields. Their model potential is retained; this repair does not add fields to either form.

The descriptor applies only to an existing supported Vintage Toy subtype. Unknown subtypes and Collection / Lot do not receive a fabricated 100-point model. Other categories retain their existing mapping.

## Labels, keys, and award owners

Aliases are ordered. The first meaningful value is the existing scorer's preferred value. A disagreement between meaningful aliases is displayed as `Conflicted (...)`, not hidden by choosing the matching value. Accepted candidate aliases are read through the existing structured-metadata extractor; listing-title or presentation-only `name` fields are not promoted into new structured authority.

| Existing form label or scorer-facing label | Canonical comparison key | Scorer award owner | Existing structured aliases / notes |
|---|---|---|---|
| Toy Name / Character — action figure/doll and plush | `toyName` | `toyNameCharacter` | Target: `toyNameCharacter`, `toyName`, `character`. Candidate: same plus existing `name` alias, subject to structured extraction. Action figure form uses `toyName`; plush form uses `toyNameCharacter`. |
| Toy Name — electronic toy | `toyName` | `toyName` | Target: `toyName`; candidate: `toyName`, `name`. |
| Game / Puzzle Name | `gamePuzzleName` | `gamePuzzleName` | Target: `gamePuzzleName`, `gameName`, `puzzleName`; candidate also accepts `name`. |
| Model / Kit Name | `modelKitName` | `modelKitName` | Target: `modelKitName`, `modelName`, `kitName`; candidate also accepts `name`. |
| Playset Name | `playsetName` | `playsetName` | Target: `playsetName`; candidate also accepts `name`. |
| Vehicle Name | `vehicleName` | `vehicleName` | Both: explicit `vehicleName`. A generic listing `name` is not new vehicle identity authority; a bounded full vehicle-name phrase may be recovered separately from the candidate title. |
| Set Number — existing LEGO scorer field | `setNumber` | `setNumber` | Both: `setNumber`, `setNo`, `number`. |
| Piece Count — existing LEGO scorer field | `pieceCount` | `pieceCount` | Target: **only `pieceCount`**. Candidate: `pieceCount`, `pieces`, `numberOfPieces`. A target `numberOfPieces` alone does not become scoring evidence. |
| Number of Pieces — board game/puzzle | `numberOfPieces` | `numberOfPieces` | Target: `numberOfPieces`, `pieceCount`; candidate also accepts `pieces`. |
| Year — non-LEGO models | `year` | `year` | Both: `year`, `releaseYear`; matching structured or accepted title Year earns 5 once. |
| Release Year — existing LEGO scorer field | `releaseYear` | `releaseYear` | Both: `releaseYear`, `year`; matching structured or accepted title Year earns 5 once. |
| Brand | `brand` | `brand` | Both: `brand`, `manufacturer`. |
| Publisher / Brand — board game/puzzle | `publisherBrand` | `publisherBrand` | Both: `publisherBrand`, `publisher`, `brand`. |
| Franchise | `franchise` | `franchise` | Both: `franchise`, `series`, `line`, `toyLine`, and normalized provider label `Series/Franchise`. Broad Hot Wheels can match its bounded Treasure Hunt or Super Treasure Hunt child; two specific lines remain distinct. |
| Theme — existing LEGO scorer field | `theme` | `theme` | Both: `theme`. |
| Scale | `scale` | `scale` | Both: `scale`. |
| Vehicle Type | `vehicleType` | `vehicleType` | Both: `vehicleType`, `type`. |
| Packaging Type | `packagingType` | `packagingType` | Both: `packagingType`, `packageType`, `packaging`. Accepted matches under the existing carded/loose comparator earn the existing packaging weight, including MOC/Carded aliases. Exclusions are unchanged. |
| Complete | `complete` | `complete` | Both: `complete`, `isComplete`, `completeness`, including explicit booleans at final identity. Table's existing label is Completeness. Clean Carded/MOC title evidence now establishes Yes; explicit contrary facts veto this inference. |
| Accessories Included | `accessoriesIncluded` | `accessoriesIncluded` | Both: `accessoriesIncluded`, `accessories`. |
| Instructions Included | `instructionsIncluded` | `instructionsIncluded` | Both: `instructionsIncluded`, `instructions`. Scored only where declared in the active subtype model. |
| Box Included — board game/puzzle | `boxIncluded` | `boxIncluded` | Target: `boxIncluded`, `originalBoxIncluded`; candidate also accepts `box`. |
| Original Box Included — playset | `originalBoxIncluded` | `originalBoxIncluded` | Target: `originalBoxIncluded`, `boxIncluded`; candidate also accepts `box`. |
| Tested | `tested` | `tested` | Both: `tested`. |
| Working Condition | `workingCondition` | `workingCondition` | Both: `workingCondition`, `functionality`. |
| Battery Compartment Condition | `batteryCompartmentCondition` | `batteryCompartmentCondition` | Both: `batteryCompartmentCondition`, `batteryCondition`. |
| Sound Works and Lights Work | `soundOrLights` | `soundOrLights` | One existing OR component reads `soundWorks` and `lightsWork`. The combined row labels both observations. Separate child rows remain informational, with no duplicated award. |
| Built or Unbuilt | `builtOrUnbuilt` | `builtOrUnbuilt` | Both: `builtOrUnbuilt`, `buildStatus`. |
| Retired Status — existing LEGO scorer field | `retiredStatus` | `retiredStatus` | Both: `retiredStatus`, `retired`. |
| Minifigures Included — existing LEGO scorer field | `minifiguresIncluded` | `minifiguresIncluded` | Both: `minifiguresIncluded`, `minifigures`. |
| Tags Attached | `tagsAttached` | `tagsAttached` | Both: `tagsAttached`, `tags`. |
| Condition | `condition` | `condition` | Both: `condition`, `mediaCondition`, `cosmeticCondition`. Scored for Plush / stuffed toy; explicit condition differences remain visible and do not become equivalent merely because both items are collectibles. |
| Missing Pieces — playset scoring component | `missingPieces` | `missingPieces` | Both: `missingPieces`. The board-game form also has this field, but its existing model does not award it points. |
| Working Features | `workingFeatures` | `workingFeatures` | Explicit Boolean status from `workingFeatures` or `features`. Marketplace descriptions such as Chase, Limited Edition, Special Edition, Unopened Box remain visible but operational status is Unknown and earns zero. The optional hard-exclusion exemption covers both aliases. |
| Cleanliness / Odor Notes | `cleanlinessOdorNotes` | informational only | Retained as descriptive evidence but no longer contributes ranking points for Plush / stuffed toy because it is subjective and inconsistently reported. |
| Grading Company | `certificationCompany` | `gradingCompany` | Existing shared grader reader: `certificationCompany`, `gradingCompany`, `grader`, including existing top-level/custom recovery. |
| Grade | `grade` | `grade` | Existing shared numeric-grade reader and aliases: `grade`, `numericGrade`, `professionalGrade`, `finalGrade`; significant grade qualifiers remain protected. |
| Is Graded | `isGraded` | `isGraded` | Existing explicit grading-state resolution. For an explicitly raw target, this row owns the configured combined grading pool: 20 for Plush and 10 for the other supported subtypes. Grade and Company then have zero potential. |

## Existing full potential by subtype

Every supported model totals **100**. This is potential, not an earned-score claim.

| Subtype | Existing components and points |
|---|---|
| Action figure / doll | Toy Name / Character 25; Brand 15; Franchise 15; Year 5; Packaging 10; Complete 10; Accessories 10; Company 5; Grade 5 |
| Board game / puzzle | Name 25; Publisher / Brand 15; Year 5; Complete 15; Pieces 10; Instructions 10; Box 10; Company 5; Grade 5 |
| Electronic toy | Name 25; Brand 15; Year 5; Tested 15; Working Condition 15; Battery Condition 10; Sound **or** Lights 5; Company 5; Grade 5 |
| LEGO | Set Number 25; Theme 20; Complete 15; Packaging 10; Release Year 5; Piece Count 5; Minifigures 5; Retired 5; Company 5; Grade 5 |
| Model / kit | Name 25; Brand 10; Scale 15; Built / Unbuilt 15; Complete 10; Instructions 10; Year 5; Company 5; Grade 5 |
| Playset | Name 25; Brand 15; Franchise 15; Year 5; Complete 15; Missing Pieces 10; Original Box 5; Company 5; Grade 5 |
| Plush / stuffed toy | Name / Character 30; Brand 15; Franchise 10; Year 5; Tags 10; Condition 10; Company 10; Numeric Grade 10 |
| Vehicle | Name 25; Brand 15; Franchise 10; Year 5; Type 15; Packaging 10; Working Features 10; Company 5; Grade 5 |

For an explicitly raw target, Company and Numeric Grade each have potential 0 and Is Graded owns the combined **20-point** raw grading pool. This target-only allocation remains even when the candidate is unknown, graded, or conflicted; those candidate states do not automatically earn the raw points. Absence of a grade is not an explicit raw declaration. Is Graded remains a supporting grading-state field, not an additional scored Plush component, so graded evidence is not double-counted alongside Company and Numeric Grade.

## Evidence and result rules

Target identity fields retain the scorer's existing listing-title fallback when no meaningful stored name is supplied. The comparison labels that fallback and does not write it into the target's raw metadata.

A title hint remains a separate title column. It does not become structured metadata. Legacy `combined` awards retain their recorded provenance. The audited Brand/Publisher, Franchise, Vehicle Name, Year, Vehicle Type, Packaging, Working Features, Tags, Company and Grade fields now use the same bounded original-observation assessment in scorer and table. A real conflict vetoes their awards rather than preserving a preferred matching substring. Existing unaudited specialty/composite rules, including the separately approved legacy explicit Completeness behavior, remain scoped as before.

Grade and Company preserve original alias, wrapper and named-aspect facts alongside top-level/custom recovery. Grade 80 plus Numeric Grade 90, or AFA plus CAS, displays Conflicted and earns zero for that component. Equivalent 80/80.0 remains compatible. Numeric-free Graded AFA supplies a real Company witness without inventing a numeric Grade. Existing toy CAS/UKG support and original localized grading-state facts prevent false raw bonuses. An exact structured numeric Grade 80 remains known when a title adds compatible NM 80 condition wording; the independent title comparison stays unresolved. Numeric plus, real opposed designations, uncertainty and qualifiers remain strict.

Source-column highlighting requires an actual selected award witness that agrees with the displayed value. Evidence aliases are associated only within the active toy descriptor: a LEGO `number` witness can highlight Set Number, without making generic `number` a global set-number alias. Unknown, Conflicted, and stale differently valued observations stay neutral. The recorded evidence field, source, and value are not rewritten.

Newly recovered Year awards retain the actual parsed year as title evidence, not structured metadata. Recovered normalized-name matches retain the actual full candidate title as their selected witness, not reconstructed target wording. Both evidence channels matching never doubles the component's points. Informational zero-potential rows, including graded Is Graded, do not gain points merely because they match.

The sound/light component owns only one 5-point award. Its underlying rule remains OR, not AND, and the original selected witness is retained. Separate Sound Works and Lights Work rows cannot own a second copy. Both matching and contrary observations remain visible.

`yearManufactured` is not an existing toy-year scoring alias. It remains informational and cannot receive the Year award. A matching title-only Year earns the existing 5 points. The bounded parser retains all accepted independent release-year observations; incompatible years remain conflicted instead of searching for whichever year equals the target. Prices, certificate numbers, model years, and piece-count numbers are not release years. A completed count such as `100 pieces` does not suppress a separate following `2000` year. Board-game title Year is shown and scored under this same authorization, while its separate material-conflict gate remains structured-only. No broader Year exclusion policy or manufacture-year alias was added.

The original-observation reader is limited to known metadata wrappers, depth 6, 2,048 work units, 256 array entries, 512 object entries, 4,096 characters per scalar/title, and 200,000 characters per parsed JSON input. Truncated evidence cannot score. Transported comparison rows, matches, and awards are not original evidence.

For the Vehicle screenshot, Quantity, Shipping, GTIN, Condition, Vehicle Make, Color, Material, Scale, Gender, Age Level, Year of Manufacture, Model, Theme, Vehicle Year, Recommended Age Range, Country of Origin and Item Type remain informational at zero potential/award. Unknown target evidence cannot become a match merely because the candidate has a value. Mint versus New is not newly equated, and the real vehicle's model year is not the toy's release year. Theme does not authorize Franchise and packaging/rarity descriptions do not authorize Working Features.

Final supported-toy projection now deterministically refreshes score, reasons, unknowns, and awards from raw evidence, then rebuilds the comparison rows. Obsolete or fabricated transported awards cannot survive that refresh. Rank bindings, visual decisions, provenance, evidence disposition, and valuation authority remain unchanged; no provider/model call or valuation approval is created. The direct comparison builder remains presentation-only and does not manufacture awards. The existing 40-row cap retains model rows and actual award owners. Rerun the source to establish a fresh rank population after a score change.

## Screenshot-shaped regression

The original row-alignment Bumblebee fixture has title 1984 versus target 1985. With the authorized Carded completeness rule it now produces **85**: Name 25 + Brand 15 + Franchise 15 + Packaging 10 + Complete 10 + Company 5 + Grade 5. Year remains zero and its mismatch safeguard remains intact. The table shows full potential **100/100**.

The user's matching-Year title begins **1985 Hasbro Transformers Bumblebee** and includes **Carded Action Figure**. It now produces **90**, up from 80: Year contributes 5 and Completeness contributes its existing 10. Structured candidate Completeness remains **Unknown**, while its separate title value is **Yes (inferred from title)** with a real title-owned award once. Accessories remain Unknown and contribute zero; Carded does not supply separate accessory points.

The same guarded helper drives the scorer, title column, and final Vintage Toy category completeness check. Clean Carded, MOC, Mint on Card, On Card, and blister-card/pack wording can confirm Completeness. Opened, resealed, loose, packaging-only, negated Carded, incomplete, missing-parts, or missing-accessory claims prevent that inference. Bounded Never Opened and No Missing Parts clauses are not affirmative contradictions, but they cannot hide a separate actual contradiction. Explicit completeness and booleans are normalized without the former incomplete/complete substring error.

Goldin's generic nonvisual source signature does not carry general raw provider metadata. A toy-only contradiction veto therefore runs before signing and preserves restrictive disposition when actual provider facts oppose Carded completeness. It does not restore unsigned metadata, change signatures, or invent visual approval. Clearing the Completeness hold still requires every other identity, source, date, completed-sale, currency, price, and economic gate for valuation. The existing packaging identity policy and board-game structured-only exclusion safeguard are unchanged. Other categories keep their existing title completeness parser.

This is an actual scorer → comparison builder → final projector → React-renderer regression using synthetic screenshot-shaped inputs, not a fresh retrieval of the original live candidate. Refresh and rerun the source in the isolated development preview to replace an old response.

## Durable verification

`server/testAiVintageToyScoreAlignment.test.ts` covers the screenshot shape; all eight subtype models; aliases and asymmetric sides; missing evidence; raw grading allocation; contrary alias values; composite sound/light ownership; title-only combined provenance; stale-row rebuild; immutability/idempotence; semantic subtype spellings; and the 40-row cap. Existing toy, numeric-evidence, grading, metadata, coin-table, title, and visual-filter suites remain baseline controls.

`server/testAiVintageToyMatchedScore.test.ts` covers title/structured/both Year scoring, existing packaging-form and normalized-name MATCH recovery, actual title witnesses, unknown/contrary facts, informational zero rows, unchanged caps, stale score refresh, input immutability, and fabricated incoming-match rejection. The old stale LEGO test now requires obsolete points to be removed; the old board-game title-Year test now requires its genuine 5-point award and preserves the piece-count witness.

`server/testAiVintageToyCardedCompleteness.test.ts` exercises actual scoring, final projection, React SSR, final category identity, aliases, booleans, missing accessories, bounded negation, incomplete-target conflict, and unchanged non-toy completeness. `server/testAiVintageToyCardedRoutes.test.ts` exercises the actual Goldin route through source signing, wire serialization, verification, normalization, and the final valuation profile using synthetic data and denied live provider/model/database access.

`server/testAiVintageToyMetadataAudit.test.ts` covers the Hot Wheels and Nintendo screenshot-shaped reconstructions, field-specific semantic matches, false substring awards, independent alias conflicts, original wrapper facts, operational Boolean equivalents, optional Features, real versus unknown Tags, Company/Grade provenance, raw-state boundaries, stale refresh, immutable authority and all eight subtype totals. The original full provider packet was not supplied: its reconstructed 75-to-65 Vehicle score demonstrates removal of the invalid Working Features ten points, not a fresh live-source result or automatic valuation admission.

Title parsing remains bounded, not a universal model or vocabulary catalog. Vehicle model years, toy release years, prices, certificates, set numbers and counts remain distinct. `yearManufactured` remains informational; no new form field or manufacture-year scoring alias was added. Year identity policy, visual confirmation, signed-source and economic safeguards still apply. Missing Tags no longer compares the entire listing title against Yes; an explicit contrary Tags state remains a real conflict.

Independent corrective regressions preserve the original parsed grade qualifier-uncertainty fact rather than reparsing a shortened numeric capture. `AFA 80 qualifier unknown`, unknown suffixes, and equivalent CAS/UKG title claims cannot earn Grade points, even alongside structured80. The original uncertain source wording remains visible. Clean structured80/titleNM80 compatibility still retains only the structured witness.

Vehicle title identity requires an affirmative actual source span: `Not Batmobile`, `Not a Batmobile`, and `Batmobile style` cannot earn Name25. Treasure Hunt specialization likewise requires an affirmative child span in a bounded associated Hot Wheels clause. Exact source text is retained separately from its canonical comparison value; `Hot Wheels Not Treasure Hunt` cannot manufacture a positive child witness. A specific Treasure Hunt target versus a merely generic Hot Wheels title is Unknown, not a guessed contrary child or a title award. Genuine structured Treasure Hunt remains compatible with that generic title, while explicit Treasure Hunt versus Super Treasure Hunt stays different.
