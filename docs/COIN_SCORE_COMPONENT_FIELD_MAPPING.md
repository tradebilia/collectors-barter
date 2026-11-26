# Single Coin score-component field mapping

## Purpose and scope

The Single Coin comparison table has one row per ranking component. Target values, candidate structured values, independently parsed title values, Potential Points, recorded Score and Result share that row. **Year** carries issue-year values and the `yearDate` component's 15 points; **Composition** carries composition/metal values and the `compositionMetal` component's 3 points. Separate empty “Year Date” and “Composition Metal” rows are no longer emitted for Single Coin targets.

The row registry is comparison-only. The subsequent core-identity repair changes only how the existing 20-point `coinTitleSeriesType` component recognizes a supported Single Coin identity; it does not change weights, minimums, caps, other component scorers or the inventory schema. This policy applies to Coins / Single Coin and the existing legacy Coins metadata with a genuinely empty item type. Coin Set, Paper Money and other categories retain their existing policies.

## Master labels, stored keys and component names

Current inventory labels come from the active Coin field definitions. The historical `master-camelcase-mapping.md` at checkpoint e99332f documented display lookup, not scoring authority. `shared/testAiCoinScoreComponents.ts` remains the comparison-only registry; `shared/testAiCoinIdentity.ts` owns the bounded Single Coin core/subtype assessment.

| Inventory/master label | Stored inventory key | Canonical comparison row key | Exact scorer term | Potential | Accepted value inputs |
|---|---|---|---|---:|---|
| Coin title / series / type (computed component, not a separate form field) | Existing title and series/type inputs | `coinTitleSeriesType` | `coinTitleSeriesType` | 20 | Target: `series`, `coinSeries`, `coinType`, `coin`, `type`, `name`, `subject`, then actual target title. Candidate: supported explicit series/type plus an explicit coin form/denomination, or an independently supported actual listing-title identity. |
| Coin subtype (informational, not a new inventory field or score component) | Existing explicit Type claims | `coinSubtype` | None | 0 | Explicit Type N or Roman I–VI in accepted identity/variety fields or actual titles; `coinSubtype`, `subtype`, `typeNumber` also accept explicit numeric subtype values. No year-to-Type inference. |
| Year | `year` | `year` | `yearDate` | 15 | `year`, `issueYear`, `mintYear`; existing independent title year parser |
| Denomination | `denomination` | `denomination` | `denomination` | 15 | `denomination`, `coinDenomination`; existing scoped cent, dollar and Mexico Onza behavior |
| Mint Mark | `mintMark` | `mintMark` | `mintMark` | 10 | `mintMark`, `mint`; existing U.S. mint/year context and conflict policy |
| Variety | `variety` | `variety` | `variety` | 10 | Target: `variety`, `varietyName`, `coin`, `series`, `coinSeries`. Candidate also accepts `coinType`; existing title variety parsing |
| Grade | `grade` | `grade` | `numericGrade` | 12 | Existing target grade lookup; structured `grade`/`numericGrade`/`professionalGrade`/`finalGrade` projection and existing title grade parsing |
| Grading Company | `gradingCompany` | `certificationCompany` | `gradingCompany` | 8 | Existing grader/certification lookup and custom recovery; `certificationCompany`, `gradingCompany`, `grader` display observations |
| Strike / Designation (as printed on holder) | `designation` | `designation` | `designationStrikeFinish` | 5 | `designation`, `strike`, `finish`; existing title designation parser behavior |
| Composition | `composition` | `composition` | `compositionMetal` | 3 | `composition`, `metal`; existing independent title composition parser |
| Country | `country` | `country` | `countryIssuingAuthority` | 2 | `country`, `issuingCountry`, `issuingAuthority`; existing independent title country parsing |

The declared model has **100 potential points**, once each. The subtype row has zero potential and zero awarded points and does not add an eleventh scored component. Scorer-name aliases such as `yearDate` identify an old/computed row; they do not add new authoritative raw value inputs. Unsupported scorer-name-only raw values remain unknown rather than being promoted into facts.

## Core identity and subtype rules

A listing need not repeat every word of the target title. Descriptive sales wording such as “Antique” does not prevent a supported core match. Recognized series families require an explicit coin form/unit: a partial “Morgan” alone is UNKNOWN, while “Morgan Dollar” can MATCH. Supported structured series plus denomination can establish the same core; the exact selected denomination alias is retained as evidence. Unrecognized named identities use conservative exact cleaned-name comparison, not fuzzy substring matching or an external catalog inference.

For **“Antique 1886 Type 2 Indian Head Cent”** versus **“1886 Indian Head Small Cent 1C BN Bronze Business Strike Philadelphia”**, the core is **Indian Head Cent**, so the core row can show **MATCH / 20 points**. Because the candidate does not explicitly state Type 2, the separate subtype row shows **UNKNOWN / 0 points**. Missing detail is not a contradiction. Explicit Type 1 versus Type 2 remains blocked; year, Variety N, VAM, grade and price do not imply a subtype.

A matching preferred alias or title cannot erase a known contrary family, coin form, explicit subtype, VAM/FS number, material or strike qualifier. Known contrary variety-family observations are retained as conflict evidence, not repurposed as structured core award witnesses. Unrecognized structured names/varieties retain the existing conservative material gate. Negated claims such as “not a Type 1” and “not Lincoln” are not positive contrary evidence. Name and denomination fields are scanned separately so `VAM 2` plus `Dollar` never becomes `2 Dollar`. Explicit asking-price phrases are not core denomination evidence.

## Evidence and result rules

Structured values remain structured; title values remain independently parsed hints. Highlighted source columns must agree with the actual selected award witness. Fresh core awards now have a genuine selected structured or title witness instead of an unexplained aggregate-title award. An archival combined/rule award with no selected witness retains its empty witness list; the comparison never fabricates a source to explain it.

A metadata match without a recorded award has Score 0. Meaningful contradictory accepted aliases are displayed explicitly as `Conflicted (...)` on merged fact rows. The existing U.S. mint conflict policy remains in charge of its mint row. Scalar target grade/company and detail observations are retained. A contrary structured value remains DIFFERENT even if an independent title hint matches. The table never uses a positive score alone to manufacture a MATCH. Unknown/unavailable fields remain UNKNOWN.

`coinTitleSeriesType` and `variety` remain distinct components, worth 20 and 10 points. Their source inputs may overlap without double-counting either component. Other component scoring remains unchanged. For raw targets, the existing contingent-grading scorer can place its combined 20-point award on **Is Graded**, while the declared model retains Grade 12 and Grading Company 8 potential; this repair does not reallocate those points.

## Refresh and admission safeguards

Marketplace `date`, `endedAt`, `soldAt`, `saleDate`, `itemEndDate`, timestamps and prices are **not** coin issue years. `countryOfOrigin` is not silently treated as issuing country; `mintLocation` does not create a mint claim; `strikeType` does not create a designation award. Such facts remain informational without component points.

Fresh Single Coin projections rebuild comparison rows from current target/listing inputs. Old split tables cannot restore duplicate scored rows or override fresh facts. All ten scored components, actual awards and the adjacent zero-point subtype diagnostic are retained within the existing 40-row transport cap.

A successful first deciding visual match does **not** require a second independent visual review. The narrow server signing/verification guard rejects known original/signed core or subtype contradictions; it neither runs a new model review nor trusts browser overlays. Raw target title and accepted target core/subtype aliases are bound to the existing signed approval so changed Type/core facts cannot reuse an old receipt. Score alone does not authorize valuation. Existing mint, grading, visual confirmation, source, transaction, financial and provenance safeguards still apply, including the existing genuinely missing-candidate-image exception for current asking context.

Refresh the isolated development preview and rerun the source to replace previously rendered responses. This development-only repair does not publish the project or attach a production domain.
