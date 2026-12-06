

## 2026-12-05 — Vintage Toys title identity and ambiguous-year lot-filter correction

Corrected the second half of the `1976/1977 Mattel Superstar Barbie (#9720) NRFB` failure. Literal placeholder identity values such as `Unknown` now count as missing evidence for Vintage Toys scoring, so an explicitly transported Unknown Toy Name / Character value can be resolved from the candidate title. The title-derived identity witness is recorded as title evidence and earns the normal Toy Name / Character points. `Never Removed From Box` / `NFRB` / `NRFB` wording is no longer treated as an identity negation. Title-only legacy listings retain their existing combined provenance.

The pre-visual lot filter no longer treats multiple years plus a slash/separator as a multi-item lot. The candidate remains visible with both years preserved, Year = UNKNOWN, zero Year points, no Year hard conflict, and no declared-identity review. Explicit quantity, bundle, group, set, lot, or comparable multi-item signals remain active; multiple years combined with explicit lot language can still be held as a real lot.

For the exact candidate, the validated result is score **40**: Toy Name / Character **25** from title evidence plus Brand **15**; Year is UNKNOWN with **0** points; `multiItemLotReason()` is null; and no declared identity review is created.

Validation passed: exact ambiguous-year regression **1/1**; previously failing score-alignment cases **3/3**; complete Vintage Toys metadata-audit plus score-alignment suites **218/218**; Vintage Toys carded route suite **39/39**; TypeScript no-emit; production build; and `git diff --check`. The production build retains existing large-chunk warnings. No browser-visible verification, checkpoint, commit, push, deployment, database operation, migration, seed, or production change was performed.


## 2026-12-05 — Superstar Barbie Toy Name scoring correction

The isolated Test AI screenshot exposed a second path-level issue after the ambiguous-year repair: the candidate title `Vintage Original 1976 Superstar Barbie Doll NIB Mattel No 9720` correctly produced the title-derived value `Superstar Barbie`, but Toy Name / Character still received 0 points. The cause was twofold in the shared Vintage Toys scoring path: placeholder-only transported `itemDetails` could be normalized away before the fallback check, and the native identity-negation guard interpreted `No 9720` as the word `no` rather than an item/model-number declaration. The correction treats non-empty structured JSON metadata as transported evidence even when its values are Unknown, permits the established title-derived identity fallback, and excludes `No <number>` / `No #<number>` from the negation pattern. The comparison projection uses the existing UI mapping (`fieldKey: toyName`, `scoreComponent: toyNameCharacter`) and records the 25-point award as title-derived.

Validation: exact screenshot-shaped regression passed; Vintage Toys score-alignment, metadata-audit, and carded-route suites passed 257/257; TypeScript no-emit passed; production build passed; `git diff --check` passed; obsolete old multiple-year rationale absent from current source and compiled output. The full `testAiVisualSourceFilter.test.ts` file still has 11 inherited Board Game baseline failures involving unrelated expected point allocations; these are not caused by this correction. No checkpoint, commit, push, deployment, database operation, migration, seed, or production change was performed.


## 2026-12-05 — Goldin historic-context UI legacy receipt follow-up

- User reported the isolated Test AI card still showed `NOT USED — HARD EXCLUSION` with the sole reason `sale date is older than one year` for Goldin completed sales.
- Confirmed the isolated dev server was serving commit `158137e90`; this was not merely an old frontend bundle.
- Reviewed the earlier historical-context implementation (`ba205b925`) and the current render path: `TestAiEvidenceReview` reconciles current final rows, `TestAiCandidateMasterList` calls `candidateFinalDecision`, and the stale red label came from the final-decision precedence path.
- Added a narrowly scoped compatibility path in `client/src/components/test-ai/candidateFinalDecision.ts`: a verified `FINAL_HARD_EXCLUDED` receipt is reclassified as `HISTORIC_MARKET_CONTEXT` only when `HISTORICAL_DATE`/age is the only blocker, completion is present or implied by the verified receipt, and no identity blocker is present. Existing server-owned `historicMarketContextEligible` handling remains supported. Genuine identity, grading, visual, provenance, economic, and other blocker codes remain hard/review holds.
- Updated `server/testAiCurrentMarketVisualAdmission.test.tsx` to reproduce the legacy screenshot-shaped receipt: completed Goldin sale, verified admission, `FINAL_HARD_EXCLUDED`, `HISTORICAL_DATE` only, age-only evidence reason, no historic eligibility flag. It asserts `HISTORIC_MARKET_CONTEXT` and rejects `HARD EXCLUSION` wording.
- Validation passed after cleanup: UI suite `88/88`, TypeScript no-emit, production build, and `git diff --check`. Build retains existing large-chunk warnings only.
- No browser-visible verification of the user’s exact selected row was claimed. No database, production, migration, seed, or destructive operation.
