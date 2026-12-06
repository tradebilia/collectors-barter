# Test AI regression fixtures

This directory stores durable Test AI reference cases. These are not live marketplace captures and must not contain credentials, private image URLs, database values, or secrets.

## Directory structure

```text
server/fixtures/test-ai-regressions/
  README.md
  schema.json
  comics/
    <case-id>.json
  vintage-toys/
    <case-id>.json
  ...
server/testAiRegressionFixtures.test.ts
```

Use one JSON file per reference case. Keep fixtures grouped by the normalized Test AI category, while recording the exact marketplace in `candidate.marketSource`. Marketplace-specific cases must remain separate from generic category baselines when source policy, visual evidence, sale age, or final disposition matters. A fixture is a contract for behavior, so a title or observation may be synthetic when it is needed to preserve a known rule.

## File format

Each fixture must contain:

- `schemaVersion`: currently `1`.
- `id`: stable kebab-case identifier.
- `category` and `itemType`: normalized target classification.
- `kind`: `known_good` or `known_bad`.
- `reference`: why the case is trusted and where it came from, without private URLs or credentials.
- `target`: the target title and the structured metadata needed for identity checks.
- `candidate`: the candidate title, structured metadata, score, market source, source mode, and optional visual review evidence.
- `expected`: the behavior that must remain true. `identity` is `match` or `exclude`; `destination` is `valuation`, `current_market_context`, `historic_market_context`, or `hard_exclusion`.

`target.itemDetails` and `candidate.itemDetails` are JSON objects in the fixture file. The test harness serializes them for the application functions. Marketplace field mapping remains explicit in the data: master-list `Signatures` and eBay `Signed By` are represented by the shared `signatures` key.

## Maintenance rules

A known-good item that is confirmed for valuation, Current Market Context, or Historic Market Context must be added here before it is used as a future reference. Capture it under the correct category **and** exact marketplace; do not collapse Goldin, Heritage, Hake's, Theriault's, eBay, or another source into a generic category case when their evidence or final destination is material. A known-bad counterexample should be added alongside it whenever possible. Any change to shared admission logic or a category-specific parser must run the complete fixture suite and the category's ordinary focused tests before commit. Update the fixture's `reference` text when the source evidence or intended destination changes; do not silently change `expected` to make a failing test pass.
