

## 2026-12-05 — Theriault’s description metadata fallback

- Added a Theriault’s-only `itemDetails` projection to each normalized lot record. It fills blank candidate metadata from explicit provider fields first, then explicit title evidence, then conservative item-description evidence.
- Supported fallback evidence includes manufacturer/brand, year, packaging type, completeness, accessories included, working/features, and condition. Placeholder values do not block a later meaningful fallback, while existing non-placeholder structured values are preserved even when title/description evidence conflicts.
- Description parsing is explicit-only: it does not infer grading, completeness, packaging, or accessories without supporting wording. Theriault’s records remain context-only and `valuationEligible: false`.
- Added regressions covering Mattel/year/condition/accessories extraction and preservation of conflicting structured brand/year values.
- Validation passed: specialist/source tests 55/55, TypeScript no-emit, production build, and `git diff --check`. No database operation, migration, seed, checkpoint, commit, push, publish, or deployment was performed.
