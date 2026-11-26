# Single Coin score-component field mapping

## Purpose and scope

The Single Coin comparison table has one row per component. Target values, candidate structured values, independently parsed title values, Potential Points, recorded Score and Result share that row. **Year** carries issue-year values and the `yearDate` component's 20 points; **Composition** carries composition/metal values and the `compositionMetal` component's 3 points. Separate empty “Year Date” and “Composition Metal” rows are not emitted for Single Coin targets.

The approved redistribution removes the combined **Coin title / series / type** field from earning points. Its previous 20 points move to **Variety (+10), Year (+5) and Mint Mark (+5)**. The combined identity row remains informational, with zero potential and zero awarded points, while its actual identity Result and genuine conflict safeguards remain. The model still totals 100; the minimum remains 60 and visual-review cap tiers are unchanged.

This policy applies to Coins / Single Coin and the existing legacy Coins metadata with a genuinely empty item type. An explicit `unknown` item type is not legacy absence. Coin Set, Paper Money and other categories retain their existing policies. The row registry is comparison-only, not scorer or admission authority; no inventory fields are added.

## Master labels, stored keys and component names

Current inventory labels come from the active Coin field definitions. The historical `master-camelcase-mapping.md` at checkpoint e99332f documented display lookup, not scoring authority. `shared/testAiCoinScoreComponents.ts` remains the comparison-only registry; `shared/testAiCoinIdentity.ts` owns the bounded Single Coin core/subtype assessment and the narrow series alias.

| Inventory/master label | Stored inventory key | Canonical comparison row key | Scorer/component identifier | Potential | Accepted value inputs |
|---|---|---|---|---:|---|
| Coin title / series / type (informational, not a separate form field) | Existing title and series/type inputs | `coinTitleSeriesType` | Informational; no award | 0 | Target: `series`, `coinSeries`, `coinType`, `coin`, `type`, `name`, `subject`, then actual target title. Candidate: supported explicit series/type plus explicit coin form/denomination, or independently supported listing-title identity. |
| Coin subtype (informational, not a new inventory field) | Existing explicit Type claims | `coinSubtype` | None | 0 | Explicit Type N or Roman I–VI in accepted identity/variety fields or actual titles; `coinSubtype`, `subtype`, `typeNumber` also accept explicit numeric subtype values. No year-to-Type inference. |
| Year | `year` | `year` | `yearDate` | 20 | `year`, `issueYear`, `mintYear`; existing independent title year parser |
| Denomination | `denomination` | `denomination` | `denomination` | 15 | `denomination`, `coinDenomination`; existing scoped cent, dollar and Mexico Onza behavior |
| Mint Mark | `mintMark` | `mintMark` | `mintMark` | 15 | `mintMark`, `mint`; existing U.S. mint/year context and conflict policy |
| Variety | `variety` | `variety` | `variety` | 20 | Target: `variety`, `varietyName`, `coin`, `series`, `coinSeries`. Candidate also accepts `coinType`; existing title variety parsing plus the exact Walking Liberty / Liberty Walking alias |
| Grade | `grade` | `grade` | `numericGrade` | 12; raw target 0 | Existing target grade lookup; structured `grade`/`numericGrade`/`professionalGrade`/`finalGrade` projection and existing title grade parsing |
| Grading Company | `gradingCompany` | `certificationCompany` | `gradingCompany` | 8; raw target 0 | Existing grader/certification lookup and custom recovery; `certificationCompany`, `gradingCompany`, `grader` display observations |
| Strike / Designation (as printed on holder) | `designation` | `designation` | `designationStrikeFinish` | 5 | `designation`, `strike`, `finish`; existing title designation parser behavior |
| Composition | `composition` | `composition` | `compositionMetal` | 3 | `composition`, `metal`; existing independent title composition parser |
| Country | `country` | `country` | `countryIssuingAuthority` | 2 | `country`, `issuingCountry`, `issuingAuthority`; existing independent title country parsing |
| Is Graded | `isGraded` | `isGraded` | `isGraded` for the raw pool | Raw target 20; otherwise 0 | Existing explicit-state observer, including accepted No/false aliases and explicit title Raw; unknown or conflicted state is not raw |

There are **nine declared scored components totaling 100 potential points**. An explicitly raw target replaces Grade12 and Company8 with one Is Graded20 component, still totaling100. The combined identity and conditional subtype diagnostics remain zero-point. Scorer-name aliases such as `yearDate` identify an old/computed row; they do not add authoritative raw value inputs. Unsupported scorer-name-only raw values remain unknown rather than being promoted into facts.

## Core identity and subtype rules

A listing need not repeat every word of the target title. Descriptive sales wording such as “Antique” does not prevent a supported informational core match. Recognized series families require an explicit coin form/unit: a partial “Morgan” alone is UNKNOWN, while “Morgan Dollar” can MATCH. Supported structured series plus denomination can establish the same core. Unrecognized named identities use conservative exact cleaned-name comparison, not fuzzy substring matching or an external catalog inference.

For **“Antique 1886 Type 2 Indian Head Cent”** versus **“1886 Indian Head Small Cent 1C BN Bronze Business Strike Philadelphia”**, the informational core is **Indian Head Cent**, so its row can show **MATCH / 0 points**. Because the candidate does not explicitly state Type 2, the separate subtype row shows **UNKNOWN / 0 points**. Missing detail is not a contradiction. Explicit Type 1 versus Type 2 remains blocked; year, Variety N, VAM, grade and price do not imply a subtype.

A matching preferred alias or title cannot erase a known contrary family, coin form, explicit subtype, VAM/FS number, material or strike qualifier. Known contrary variety-family observations remain conflict evidence. Unrecognized structured names/varieties retain the existing conservative material gate. Negated claims such as “not a Type 1” and “not Lincoln” are not positive contrary evidence. Name and denomination fields are scanned separately so `VAM 2` plus `Dollar` never becomes `2 Dollar`. Explicit asking-price phrases are not core denomination evidence.

## Exact Walking Liberty alias

**Walking Liberty** and **Liberty Walking** identify the same supported series. The complete series alias is applied consistently to actual Variety scoring, structured/title comparison, selected-column highlights and the finite core identity assessment used by existing declared/shared/signed safeguards. The original provider/title spelling remains visible as evidence.

This is not a general word-order rule: Standing Liberty, bare Liberty, unrelated reversed names and qualified varieties are not silently normalized into Walking Liberty. Explicit contrary subtype, VAM/FS, material, strike or other-series claims remain subject to existing safeguards. Negated Walking Liberty title claims do not create the new positive title witness.

The controlled screenshot-shaped graded example earns **78 = Year20 + Denomination15 + Variety20 + Grade12 + Grading Company8 + Composition3** if those observations are unchanged. It earns neither mint points from informational Philadelphia/Mint Location nor issuing-country points from Country Of Origin. The combined identity may still be UNKNOWN and always earns 0. This arithmetic does not establish visual confirmation or financial admission.

## Evidence, refresh and admission safeguards

Structured values remain structured; title values remain independently parsed hints. Highlighted source columns must agree with the actual selected award witness. The informational core row has no score award, selected-column scoring highlight or obsolete 20-point snapshot. Result remains based on actual identity evidence, not point allocation. A metadata match without a recorded award has Score 0; the table never uses positive points alone to manufacture MATCH. Meaningful contradictory accepted aliases on merged fact rows remain `Conflicted (...)` / DIFFERENT. Scalar target grade/company and detail observations are retained.

For raw targets, the active table allocation now matches the unchanged contingent-grading scorer: **Is Graded potential20, Grade potential0, Grading Company potential0**. This applies at both builder and final projection boundaries and depends only on the target's existing observed state, not the candidate or earned score. An unknown, graded, or conflicted candidate may earn0 while Is Graded retains20 potential. Non-raw targets retain Grade12/Company8/Is Graded0. `grade: Raw` alone remains unknown under the shared state contract. When the existing observer resolves raw from the target title rather than a supplied state field, the table labels it `No (inferred from target title)` without writing inventory or structured metadata.

Single Coin denomination, designation, country and non-U.S. mint title columns now expose the actual captures already recognized by the scorer. A target `1` and candidate title `Dollar` display `Dollar (detected in title)`, not a copied target `1`. Mexico's existing one-Onza convention displays actual `1 Onza`. Supported Half Dollar/Dime/Nickel, designation words, 17xx/18xx or explicit non-U.S. mint witnesses, and contrary title countries no longer vanish into Unknown. The U.S. mint reader is unchanged. The denomination comparator strips only the known display annotation before applying existing dollar/Onza rules; exact U.S. `50C`/`50¢`/`50 cent(s)` and `Half Dollar` are equivalent display units, without changing scoring or admission aliases.

Full-title Grade awards retain their original selected title. Only Single Coin title-source attribution uses the same existing title-grade parser as the scorer, so a leading issue year no longer wrongly removes the Grade highlight. Structured grade parsing, numeric precision, plus/qualifier requirements, and opposed/multiple claims remain unchanged. A stale, empty or missing transported witness cannot borrow the current title's value for a source highlight.

Title-only Indian Head, Franklin and Liberty can independently compare MATCH while the unchanged Variety scorer records0. These weighted metadata-only matches now explicitly display **“Metadata match only; no ranking points awarded.”** Structured Indian Head still earns20 when actually supplied. A recorded structured award may also coexist with DIFFERENT when an independent title or accepted alias is contrary; the table preserves both facts rather than forcing MATCH or erasing the award. Existing permissive substring scoring and capture-order limitations remain separate scorer-policy issues, not repaired by this display correction.

Marketplace `date`, `endedAt`, `soldAt`, `saleDate`, `itemEndDate`, timestamps and prices are **not** coin issue years. `countryOfOrigin` is not silently treated as issuing country; `mintLocation` does not create a mint claim; `strikeType` does not create a designation award. Such facts remain informational without component points.

Fresh Single Coin final projections recompute deterministic current score/awards from current target/listing inputs without provider/model calls, then rebuild comparison rows. Old split tables and obsolete core awards cannot restore duplicate points or override fresh facts. Exact duplicate transported award identities are also owned once in the direct builder, on a copied comparison snapshot. All applicable scored components—including an unawarded raw Is Graded20 pool—and informational identity/subtype diagnostics remain within the existing 40-row transport cap. This projection refresh does not issue signed approvals or grant valuation authority.

A successful first deciding visual match does **not** require a second independent visual review. The narrow server signing/verification guard rejects known original/signed core or subtype contradictions; it neither runs a new model review nor trusts browser overlays. Raw target title and accepted target core/subtype aliases remain bound to signed approvals so changed Type/core facts cannot reuse an old receipt. Score alone does not authorize valuation. Existing mint, grading, visual confirmation, source, transaction, financial and provenance safeguards still apply, including the genuine missing-candidate-image exception for current asking context. Active asking listings remain context-only.

Refresh the isolated development preview and rerun the source to replace previously rendered responses. This development-only repair does not publish the project or attach a production domain.
