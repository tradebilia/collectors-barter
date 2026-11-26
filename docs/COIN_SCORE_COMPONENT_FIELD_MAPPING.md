# Single Coin score-component field mapping

## Purpose and scope

The Single Coin comparison table has one row per ranking component. Target values, candidate structured values, independently parsed title values, Potential Points, recorded Score and Result now share that row. For example, **Year** carries the actual issue-year values and the `yearDate` component's 15 points; **Composition** carries composition/metal values and the `compositionMetal` component's 3 points. Separate empty “Year Date” and “Composition Metal” rows are no longer emitted for Single Coin targets.

This is a comparison/presentation mapping, not a new scorer, inventory schema, provider parser or admission policy. Exact ranking terms, weights, minimums, caps and recorded awards are unchanged. It applies to Coins / Single Coin and the existing legacy Coins target with no item type. Coin Set, Paper Money and other categories retain their existing mappings.

## Master labels, stored keys and component names

Current inventory labels come from the active Coin field definitions. The historical `master-camelcase-mapping.md` at checkpoint e99332f documented display lookup, not scoring authority. `shared/testAiCoinScoreComponents.ts` is this repair's comparison-only registry.

| Inventory/master label | Stored inventory key | Canonical comparison row key | Exact scorer term | Potential | Existing accepted value inputs |
|---|---|---|---|---:|---|
| Coin title / series / type (computed component, not a separate form field) | Existing title and series/type inputs | `coinTitleSeriesType` | `coinTitleSeriesType` | 20 | Target: `series`, `coinSeries`, `coinType`, `coin`, `type`, `name`, `subject`, then target title. Scorer compares against existing normalized candidate title/condition/item type/details text. |
| Year | `year` | `year` | `yearDate` | 15 | `year`, `issueYear`, `mintYear`; existing independent title year parser |
| Denomination | `denomination` | `denomination` | `denomination` | 15 | `denomination`, `coinDenomination`; existing scoped cent, dollar and Mexico Onza behavior |
| Mint Mark | `mintMark` | `mintMark` | `mintMark` | 10 | `mintMark`, `mint`; existing U.S. mint/year context and conflict policy |
| Variety | `variety` | `variety` | `variety` | 10 | Target: `variety`, `varietyName`, `coin`, `series`, `coinSeries`. Candidate also accepts `coinType`; existing title variety parsing |
| Grade | `grade` | `grade` | `numericGrade` | 12 | Existing target grade lookup; structured `grade`/`numericGrade`/`professionalGrade`/`finalGrade` projection and existing title grade parsing |
| Grading Company | `gradingCompany` | `certificationCompany` | `gradingCompany` | 8 | Existing grader/certification lookup and custom recovery; `certificationCompany`, `gradingCompany`, `grader` display observations |
| Strike / Designation (as printed on holder) | `designation` | `designation` | `designationStrikeFinish` | 5 | `designation`, `strike`, `finish`; existing title designation parser behavior |
| Composition | `composition` | `composition` | `compositionMetal` | 3 | `composition`, `metal`; existing independent title composition parser |
| Country | `country` | `country` | `countryIssuingAuthority` | 2 | `country`, `issuingCountry`, `issuingAuthority`; existing independent title country parsing |

The declared model has **100 potential points**, once each. Scorer-name aliases such as `yearDate` identify an old/computed row; they do not add new authoritative raw value inputs to the scorer. Unsupported scorer-name-only raw values remain unknown on the component rather than being promoted into facts.

## Evidence and result rules

Structured values remain structured; title values remain independently parsed hints. Highlighted source columns must agree with the actual selected award witness. A metadata match without a recorded award still has Score 0. A combined/rule award with no selected witness keeps its original source and empty witness list; the comparison never fabricates a title or structured witness to explain those points.

Meaningful contradictory accepted aliases are displayed explicitly as `Conflicted (...)` on merged Year, Composition, Country, Grade, Grading Company, Denomination and non-U.S. Mint Mark fact rows. The existing U.S. mint conflict policy remains in charge of its mint row. Scalar target grade/company and detail observations are both retained. A contrary structured value is still DIFFERENT even when the title matches and a recorded award exists. The table never rewrites that award or uses a positive score to manufacture a MATCH. Unknown/unavailable fields remain UNKNOWN.

`coinTitleSeriesType` and `variety` are distinct components (20 and 10). Their scorer inputs can overlap; source sharing is not component equivalence. Differently named fallback series/type/variety facts are not asserted to be identical, and their established ordered selection is preserved rather than introducing a new contradiction policy. The computed title/series/type row displays the actual target fallback and available structured identity inputs; its independent title parsing is not an invented selected witness or a recomputation of the combined scorer's aggregate-text rule. A partial variety-only title hint cannot override an equal structured whole identity or manufacture a whole-identity difference.

For raw targets the existing contingent-grading scorer can place its combined 20-point award on **Is Graded**, while the declared model retains Grade 12 and Grading Company 8 potential. This repair preserves that established distinction; it does not reallocate model potential or change raw/graded ranking rules.

## Important exclusions and refresh behavior

Marketplace `date`, `endedAt`, `soldAt`, `saleDate`, `itemEndDate`, timestamps and prices are **not** coin issue years. `countryOfOrigin` is not silently treated as issuing country; `mintLocation` does not create a mint-mark claim; `strikeType` does not create a designation award. Such provider facts remain separate informational rows with no component points.

Fresh Single Coin projections rebuild comparison rows from current target/listing inputs. Older split tables, including label-only aliases and either row order, cannot restore duplicate scored rows or override fresh facts. Score, award objects, ranking/population and raw provider inputs are untouched. All ten component rows and actual awarded rows are retained ahead of extra metadata within the existing 40-row transport cap.

Refresh the isolated development preview and rerun the source to replace a previously rendered response. This repair does not publish the project or authorize financial admission; visual confirmation and existing signed provenance/security checks still apply.
