# Tradebilia architecture

## Existing structure

The application uses React 19 and Vite in `client`, Express and tRPC in `server`, TypeScript domain helpers in `shared`, Vitest regression tests, and the existing Drizzle database integration. Preserve framework, dependencies, design, serving, and storage behavior. The isolated development project serves the current working tree; publication uses a saved canonical-main checkpoint and is a separate user action.

## Final visual identity contract

`shared/testAiVisualDecision.ts` defines the `match | no_match | inconclusive` enum and compatibility mapping to legacy visual statuses. The live reviewer in `server/testAiVisualSourceFilter.ts` binds one candidate to each model request, requires the structured enum for Sports Cards, reconciles contradictory structured facts conservatively, and attaches the decision to the deciding execution attempt. Initial and independent retry prompts carry the same contract. Explanatory prose is not a second decision engine for new-contract reviews.

Source routes carry the decision and execution receipt to display rows. Completed-sale adapters add the decision to signed canonical facts when present, preserving legacy payload hashes when absent. The canonical verifier reconstructs trusted facts, market normalization uses those trusted facts, and comparable scoring uses the structured decision without reparsing visual-difference prose. Signing and verification continue to enforce existing source, target, transaction, price, currency, recency, and provenance rules.

The normalized successor must retain optional signed source facts, including `listingType` and `sourceEndpoint`, from the verified reconstruction. Private approval transfers only when the successor still matches the signed facts; public approval fields and browser overlays never substitute for that authority.

The visual comparison component shows the final visual decision above its existing differences. Current-market admission and the final destination card share the same structured enum. A match is not permission to bypass separate deterministic metadata or financial blockers; inconclusive remains held for review.

## Sports Card box identity

`shared/testAiSportsCardBoxPolicy.ts` owns bounded format canonicalization, explicit box-target detection, and the model-owned `boxIdentityAssessment` enum: `same_product | form_or_presentation_only | unresolved | different_identity_or_contents`. Box and Wax Box share format scoring; known other format/type labels stay soft without earning false box points. The generic material-conflict evaluator and unopened-product pre-filter do not hard-exclude solely for these labels. Metadata owner alignment preserves real values, title witnesses and soft status even without an award.

Initial and rebuilt retry prompts carry the same box identity instruction, including the user's pre-1994 naming convention without inferring contents, seal or authentication. A box Match requires `same_product` plus the existing structured identity/grading evidence. A form-only or unsupported No Match without an independent structured contradiction becomes Inconclusive and receives the existing bounded independent review. Actual identity/contents, year, artwork, grade, seal, certification, lot and economic conflicts remain blocking; prose alone never manufactures a Match.

The assessment is preserved by model parsing, deciding-attempt evidence, source DTOs, canonical bounds, signed receipt reconstruction and strict verification. The actual valuation intake Zod schema accepts only the known assessment enum and Boolean evidence keys. New-contract signed box approvals require `same_product` at issue and verification. Explicitly ungraded unopened BBCE boxes without numeric grades retain BBCE as authentication, not numerical grading; canonical replay is idempotent. Absent grading state is not reclassified as raw, and individual cards, explicit grades and other grading companies retain their independent safeguards.

Explicit `BBCE Authentic`/authenticated/authentication claims are company evidence; ordinary BBCE tape, negated claims and uncertain authentic-style wording are not promoted by this added parser branch. The shared grading-state resolver receives the same actual candidate product context in original scoring and title-derived metadata, preventing box authentication from reappearing as a fabricated numeric-graded state in the final card. The existing non-BBCE-target certification blocker remains active through the real Sold-Comps route.

`VISUAL_DECISION_CONTRACT_VERSION` is `visual-final-decision-v4-sports-box-identity`; existing source-specific query constants inherit it while retaining `sports-season-v4`. This prevents an open tab from reusing pre-box-policy visual results without changing provider retrieval, score thresholds or candidate-count caps.

## eBay acquisition and candidate normalization

`getEbayData` collects bounded Browse queries, counts returned observations, joins repeated provider IDs, enriches unique listings, and builds the metadata ranking population. Its top-level selection is capped; `collectEbayCandidateDisplayOccurrences` and `mergeCandidateDisplayGroups` preserve the complete unique display population across selected and held partitions.

`buildMetadataFieldComparisons` receives raw/decorated source rows. Manufacturer text evidence must pass those rows through `normalizeVisualSourceCandidate` before calling helpers that require `NormalizedVisualSourceCandidate.details`. A TypeScript assertion does not establish this runtime contract. The shared bounded metadata reader accepts supported scalar/array facts and known wrappers only; Other/custom recovery must not coerce arbitrary objects into strings or discard valid siblings in a JSON wrapper. Existing matching, visual, source-economics, and outer error policies remain unchanged.

The shared Sports Card season sport resolver respects explicit sport before title fallback. The qualified adjacent-season determination applies before either the direct-year or title-only material-conflict branch. Bounded original year/releaseYear/issueYear observations preserve independent scalar and season-range contradictions, including nested wrappers and arrays, through the same shared guard used by native scoring. The native Sports Card year assessment uses that season policy for its predicate and soft status; ordinary scoring owns the unchanged year award and its real title/structured witness. A structured first endpoint alone cannot claim the credit that depends on the title season. Final metadata alignment consumes that assessment, preserves Unknown provider Year, and consistently marks both title and overall status soft. It does not manufacture scores, visual execution, or a final match. Existing score thresholds, candidate caps, visual reconciliation, and separate current-market/completed-sale gates are unchanged.

The eBay Active and Sold-Comps client visual-review query discriminators both use `sports-season-v4` after the title-only/native evidence repair. Both comparison sides and their empty/disabled inputs carry the source-specific version. This changes query-cache identity only, preventing reuse of a pre-fix ledger without modifying provider queries or review budgets.

## Verification

Use real router calls and real signer/verifier/normalizer/scorer functions, replacing only external providers, network/model responses, and database access with synthetic fixtures. Include exact Mark McGwire PSA 10 recent and historical cases, arbitrary presentation wording, no-match/inconclusive, malformed/missing contracts, failed retry, material negative controls, and actual React server rendering. Do not mutate the shared database. Retain documented unrelated baseline failures rather than misreporting all tests as passing.

## Visual design

Reuse Tradebilia's existing dark comparison-card layout, typography, cyan/amber side accents, and green/red/amber outcome colors. The final visual decision is a small always-visible status line; the existing collapsible difference list and separate economic destination card remain intact. No new animation, decorative assets, or redesign is required.
