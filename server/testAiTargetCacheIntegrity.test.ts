import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { build } from "esbuild";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MetadataFieldComparison, VisualSourceCandidate } from "./testAiVisualSourceFilter";
import type { MetadataScoreResult } from "../shared/testAiRankingAwards";

/**
 * Execute the real module, not a rewritten parser/scorer. esbuild appends private
 * exports in memory and replaces only _core/llm with a throwing stub. Every test
 * evaluates a fresh bundle, so its caches are invocation-independent controls.
 * AST inspection exposes top-level Maps for the explicit retention-bound tests;
 * semantic tests do not depend on cache names, entry layouts, or clone strategy.
 * No generated files, production exports, providers, DB, signing, or vision calls.
 */
type Details = Record<string, any>;
type Harness = {
  metadataValue(metadata: string, key: string): string;
  extractTargetItemDetails(metadata: string): Details;
  rankingScoreFieldsForCategory(category: string, itemType: string): readonly (readonly [string, number])[];
  rankingPotentialPointsForField(category: string, itemType: string, field: string): number;
  buildMetadataFieldComparisons(metadata: string, listing: VisualSourceCandidate): MetadataFieldComparison[];
  coinsSingleVisualScore(listing: VisualSourceCandidate, metadata: string): MetadataScoreResult;
  annotatePreVisualComparableScores(listings: VisualSourceCandidate[], metadata: string): VisualSourceCandidate[];
  hasExplicitlyUngradedTarget(metadata: string): boolean;
  __cacheMaps: Record<string, Map<string, any>>;
};
const sourcePath = fileURLToPath(new URL("./testAiVisualSourceFilter.ts", import.meta.url));
const sourceRoot = dirname(dirname(sourcePath));
const localRequire = createRequire(join(sourceRoot, "package.json"));
const privateHelpers = ["metadataValue", "extractTargetItemDetails", "rankingScoreFieldsForCategory", "rankingPotentialPointsForField"] as const;
let bundle = "";
let cacheRoles: Record<string, string> = {};
let api: Harness;

beforeAll(async () => {
  const source = readFileSync(sourcePath, "utf8");
  const ast = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const mapNames: string[] = [];
  const functions = new Map<string, ts.FunctionDeclaration>();
  for (const statement of ast.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement);
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer && ts.isNewExpression(declaration.initializer)
        && ts.isIdentifier(declaration.initializer.expression) && declaration.initializer.expression.text === "Map") {
        mapNames.push(declaration.name.text);
      }
    }
  }
  cacheRoles = {};
  for (const name of privateHelpers) {
    const fn = functions.get(name);
    if (!fn) throw new Error(`Source-backed harness cannot locate ${name}`);
    const references = new Set<string>();
    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node) && mapNames.includes(node.text)) references.add(node.text);
      ts.forEachChild(node, visit);
    };
    visit(fn);
    if (references.size === 1) cacheRoles[name] = [...references][0];
  }
  const result = await build({
    entryPoints: [sourcePath], bundle: true, platform: "node", format: "cjs", write: false,
    logLevel: "silent", nodePaths: [join(sourceRoot, "node_modules")],
    plugins: [{ name: "target-cache-offline-private-probes", setup(builder) {
      builder.onLoad({ filter: /[/\\]_core[/\\]llm\.ts$/ }, () => ({
        contents: 'export async function invokeLLM() { throw new Error("Target-cache tests forbid model/provider calls"); }', loader: "ts",
      }));
      builder.onLoad({ filter: /[/\\]testAiVisualSourceFilter\.ts$/ }, () => ({
        contents: `${source}\nexport { ${privateHelpers.join(", ")} };\nexport const __cacheMaps = { ${mapNames.join(", ")} };\n`,
        loader: "ts", resolveDir: dirname(sourcePath),
      }));
    }}],
  });
  bundle = result.outputFiles[0].text;
});
beforeEach(() => {
  const module = { exports: {} };
  api = new Function("require", "module", "exports", `${bundle}\nreturn module.exports;`)(localRequire, module, module.exports) as Harness;
});
function cache(helper: typeof privateHelpers[number]): Map<string, any> {
  const name = cacheRoles[helper];
  if (!name || !api.__cacheMaps[name]) throw new Error(`Update test-only Map instrumentation for ${helper}; do not change production exports`);
  return api.__cacheMaps[name];
}
function row(metadata: string, key: string, listing: VisualSourceCandidate = {}) {
  const result = api.buildMetadataFieldComparisons(metadata, listing).find(entry => entry.fieldKey === key);
  expect(result, `comparison row for ${JSON.stringify(key)}`).toBeDefined();
  return result!;
}
function nestedTarget(label = "ownership", detailsKey = "itemDetails"): string {
  return `title=Silver Eagle; category=coins; itemType=single_coin; grade=unknown; certificationCompany=unknown; isGraded=No; fixture=${label}; ${detailsKey}={"year":["2025"],"country":"United States","denomination":"$1","variety":"Silver Eagle","isGraded":"No","rawMetadata":{"grade":"MS70","audit":{"labels":["original"]}}}`;
}
function coin(): VisualSourceCandidate {
  return { title: "Silver Eagle", itemDetails: { year: "2025", country: "United States", denomination: "$1", variety: "Silver Eagle", isGraded: "No" } };
}
function churnDetails() {
  for (let i = 0; i < 17; i++) api.extractTargetItemDetails(`fixture=evict-${i}; itemDetails={"year":"${2000 + i}"}`);
}

// These direct-vs-JSON assertions intentionally cover public comparison output.
describe("archival scalar lookup compatibility through actual comparisons", () => {
  it.each([
    ["custom-key", "Direct", "Fallback"],
    ["1field", "DigitDirect", "DigitFallback"],
    ["東京", "UnicodeDirect", "UnicodeFallback"],
    ["field name", "SpaceDirect", "SpaceFallback"],
    ["field:part", "PunctuationDirect", "PunctuationFallback"],
    ["café", "AccentDirect", "AccentFallback"],
  ])("direct %s overrides its different fullItemDetails fallback", (key, direct, fallback) => {
    const target = `category=unknown; itemType=thing; ${key}=${direct}; fullItemDetails=${JSON.stringify({ [key]: fallback })}`;
    for (let read = 0; read < 2; read++) {
      expect(api.metadataValue(target, key)).toBe(direct);
      // The pre-existing flat candidate projection omits fully non-ASCII keys;
      // preserve that independent behavior while checking the target override.
      expect(row(target, key, { itemDetails: { [key]: direct } })).toMatchObject({
        targetValue: direct, candidateValue: key === "東京" ? "Unknown" : direct,
        status: key === "東京" ? "unknown" : "match",
      });
    }
  });
  it("uses the first case-insensitive occurrence, including the cached read", () => {
    const target = ' YEAR=2025; year=2024; fullItemDetails={"year":"2023"}';
    for (const key of ["year", "YEAR", "Year", "year"]) expect(api.metadataValue(target, key)).toBe("2025");
    expect(row(target, "year", { itemDetails: { year: "2025" } }).targetValue).toBe("2025");
  });
  it("keeps an empty first occurrence instead of advancing to a later duplicate", () => {
    const target = 'year= ; YEAR=2024; fullItemDetails={"year":"2023"}';
    expect(api.metadataValue(target, "year")).toBe("");
    expect(api.metadataValue(target, "YEAR")).toBe("");
    expect(row(target, "year").targetValue).toBe("2023");
  });
  it("keeps missing, empty requested key, and whitespace requested key semantics", () => {
    const target = "= EmptyKey ; field name=Space ; year =WrongSpacing; year=2025";
    expect(api.metadataValue(target, "absent")).toBe("");
    expect(api.metadataValue(target, "")).toBe("EmptyKey");
    expect(api.metadataValue(target, "field name")).toBe("Space");
    expect(api.metadataValue(target, "year ")).toBe("WrongSpacing");
    expect(api.metadataValue(target, "year")).toBe("2025");
  });
  it("retains semicolon boundaries, embedded equals, and trimmed multiline values", () => {
    const target = "prefixedyear=bad; \n year= 2025=release \n; flag=false; zero=0";
    for (let i = 0; i < 2; i++) {
      expect(api.metadataValue(target, "year")).toBe("2025=release");
      expect(api.metadataValue(target, "flag")).toBe("false");
      expect(api.metadataValue(target, "zero")).toBe("0");
    }
  });
  it("retains archival regex metacharacter matching rather than escaping the requested key", () => {
    const target = 'aXb=RegexDirect; a.b=LiteralLater; fullItemDetails={"a.b":"Fallback"}';
    expect(api.metadataValue(target, "a.b")).toBe("RegexDirect");
    expect(row(target, "a.b").targetValue).toBe("RegexDirect");
    expect(api.metadataValue(target, "a\\.b")).toBe("LiteralLater");
    expect(api.metadataValue(target, "a.b")).toBe("RegexDirect");
  });
  it("preserves valid archival capture-group semantics", () => {
    expect(api.metadataValue("year=2025", "(year)")).toBe("year");
    expect(api.metadataValue("year=2025", "(year)")).toBe("year");
  });
  it.each(["[", "a(b", "foo[", "field)"])('uses literal lookup only for malformed requested patterns: %s', key => {
    const target = `category=unknown; ${key}=Direct; fullItemDetails=${JSON.stringify({ [key]: "Fallback", year: "2025" })}`;
    expect(api.metadataValue(target, key)).toBe("Direct");
    expect(api.metadataValue(target, key)).toBe("Direct");
    expect(row(target, key).targetValue).toBe("Direct");
    expect(row(target, "year").targetValue).toBe("2025");
  });
  it("retains structured fallback and the rest of the comparison for malformed target-only labels", () => {
    const target = 'category=unknown; fullItemDetails={"[":"value","year":"2025"}';
    expect(api.metadataValue(target, "[")).toBe("");
    expect(row(target, "[").targetValue).toBe("value");
    expect(row(target, "year").targetValue).toBe("2025");
  });
  it("keeps an ordinary target comparable when a provider contributes a malformed regex label", () => {
    const target = 'category=unknown; fullItemDetails={"year":"2025"}';
    const candidate = { itemDetails: { "foo[": "Value", year: "2025" } };
    expect(row(target, "foo[", candidate)).toMatchObject({ targetValue: "Unknown", candidateValue: "Value" });
    expect(row(target, "year", candidate)).toMatchObject({ targetValue: "2025", candidateValue: "2025", status: "match" });
  });
  it("propagates non-syntax pattern-construction errors rather than hiding them", () => {
    const original = globalThis.RegExp;
    const failure = new RangeError("synthetic pattern allocation failure");
    let caught: unknown;
    try {
      globalThis.RegExp = function () { throw failure; } as unknown as typeof RegExp;
      try { api.metadataValue("year=2025", "year"); }
      catch (error) { caught = error; }
    } finally { globalThis.RegExp = original; }
    expect(caught).toBe(failure);
  });
  it("recovers Other/custom values but does not manufacture a value when custom is absent", () => {
    const target = 'category=unknown; fullItemDetails={"platform":"Other","customPlatform":"Arcade","manufacturer":"Other","customField":"Other","customCustomField":"Choice"}';
    expect(row(target, "platform").targetValue).toBe("Arcade");
    expect(row(target, "customField").targetValue).toBe("Choice");
    expect(api.extractTargetItemDetails(target)).not.toHaveProperty("manufacturer");
    expect(row('category=unknown; fullItemDetails={"manufacturer":"Other"}', "manufacturer", { itemDetails: { manufacturer: "Maker" } }).targetValue).toBe("Unknown");
  });
  it("preserves false and zero in parsed details, comparison values, and explicit raw state", () => {
    const target = 'category=unknown; isGraded=0; fullItemDetails={"flag":false,"count":0,"isGraded":false}';
    expect(api.extractTargetItemDetails(target)).toMatchObject({ flag: false, count: 0, isGraded: false });
    expect(row(target, "flag").targetValue).toBe("false");
    expect(row(target, "count").targetValue).toBe("0");
    expect(api.hasExplicitlyUngradedTarget(target)).toBe(true);
  });
});

describe("target details are independently owned on every return", () => {
  it("isolates the first returned year array from all same-string reads", () => {
    const target = nestedTarget();
    const first = api.extractTargetItemDetails(target);
    first.year[0] = "2024";
    const second = api.extractTargetItemDetails(target);
    expect(second.year).toEqual(["2025"]);
    expect(second.year).not.toBe(first.year);
  });
  it("isolates a cached returned array, nested rawMetadata, and deeper arrays", () => {
    const target = nestedTarget();
    api.extractTargetItemDetails(target);
    const cached = api.extractTargetItemDetails(target);
    cached.year.push("2099");
    cached.rawMetadata.grade = "MS61";
    cached.rawMetadata.audit.labels[0] = "poisoned";
    const next = api.extractTargetItemDetails(target);
    expect(next.year).toEqual(["2025"]);
    expect(next.rawMetadata).toEqual({ grade: "MS70", audit: { labels: ["original"] } });
    expect(next.rawMetadata).not.toBe(cached.rawMetadata);
    expect(next.rawMetadata.audit.labels).not.toBe(cached.rawMetadata.audit.labels);
  });
  it("keeps top-level writes isolated without freezing caller-owned results", () => {
    const target = nestedTarget();
    const first = api.extractTargetItemDetails(target);
    first.country = "Canada";
    delete first.denomination;
    first.extra = "caller-local";
    expect(api.extractTargetItemDetails(target)).toMatchObject({ country: "United States", denomination: "$1" });
    expect(api.extractTargetItemDetails(target)).not.toHaveProperty("extra");
  });
  it.each([false, true])("keeps the complete public coin score stable after returned nested mutation (prewarm=%s)", prewarm => {
    const target = nestedTarget();
    if (prewarm) api.extractTargetItemDetails(target);
    const score = api.coinsSingleVisualScore(coin(), target);
    expect(score.score).toBe(62);
    const details = api.extractTargetItemDetails(target);
    details.year[0] = "2024";
    details.rawMetadata.grade = "MS61";
    expect(api.coinsSingleVisualScore(coin(), target)).toEqual(score);
    expect(api.extractTargetItemDetails(target).rawMetadata.grade).toBe("MS70");
  });
  it("keeps complete public comparisons stable after returned nested mutation", () => {
    const target = nestedTarget(); // legacy itemDetails exercises the cached reader, not the fullItemDetails reparse overlay.
    const before = api.buildMetadataFieldComparisons(target, coin());
    expect(before.find(entry => entry.fieldKey === "year")).toMatchObject({ targetValue: "2025", status: "match" });
    api.extractTargetItemDetails(target).year[0] = "2024";
    expect(api.buildMetadataFieldComparisons(target, coin())).toEqual(before);
  });
  it("interleaves two target strings without cross-target or same-string poisoning", () => {
    const a = nestedTarget("A");
    const b = nestedTarget("B").replaceAll("2025", "2026").replaceAll("MS70", "MS69");
    const scoreA = api.coinsSingleVisualScore(coin(), a);
    const detailsA = api.extractTargetItemDetails(a);
    const detailsB = api.extractTargetItemDetails(b);
    detailsA.year[0] = "1900";
    detailsB.rawMetadata.grade = "MS60";
    expect(api.extractTargetItemDetails(a).year).toEqual(["2025"]);
    expect(api.extractTargetItemDetails(b).year).toEqual(["2026"]);
    expect(api.extractTargetItemDetails(b).rawMetadata.grade).toBe("MS69");
    expect(api.coinsSingleVisualScore(coin(), a)).toEqual(scoreA);
  });
  it("isolates returns before and after 16-entry eviction and re-admission", () => {
    const target = nestedTarget();
    const score = api.coinsSingleVisualScore(coin(), target);
    const first = api.extractTargetItemDetails(target);
    first.year[0] = "1900";
    churnDetails();
    const reloaded = api.extractTargetItemDetails(target);
    expect(reloaded.year).toEqual(["2025"]);
    first.rawMetadata.grade = "MS60";
    reloaded.rawMetadata.grade = "MS61";
    expect(api.extractTargetItemDetails(target).rawMetadata.grade).toBe("MS70");
    expect(api.coinsSingleVisualScore(coin(), target)).toEqual(score);
  });
  it("retains primitive-array value semantics while copying arrays independently", () => {
    const target = 'itemDetails={"values":["kept",false,0,null],"year":["2025","2026"]}';
    const first = api.extractTargetItemDetails(target);
    expect(first.values).toEqual(["kept", false, 0, null]);
    first.values.splice(0, 4, "changed");
    expect(api.extractTargetItemDetails(target).values).toEqual(["kept", false, 0, null]);
  });
  it("preserves an own __proto__ field safely and isolates its nested graph", () => {
    const target = 'itemDetails={"__proto__":{"marker":["original"]},"country":"Japan"}';
    const first = api.extractTargetItemDetails(target);
    expect(Object.hasOwn(first, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(first)).toBe(Object.prototype);
    expect(first.__proto__.marker).toEqual(["original"]);
    first.__proto__.marker[0] = "changed";
    const next = api.extractTargetItemDetails(target);
    expect(Object.hasOwn(next, "__proto__")).toBe(true);
    expect(next.__proto__.marker).toEqual(["original"]);
    expect(Object.getPrototypeOf(next)).toBe(Object.prototype);
    expect(({} as Details).marker).toBeUndefined();
  });
  it("preserves missing, unknown, malformed, primitive, and array-JSON empty-details semantics", () => {
    for (const suffix of ["", "unknown", "UNKNOWN", "{broken", "null", "0", '"text"', '[{"year":"2025"}]']) {
      const target = `title=fixture; fullItemDetails=${suffix}`;
      const first = api.extractTargetItemDetails(target);
      first.localMutation = true;
      expect(api.extractTargetItemDetails(target)).toEqual({});
    }
  });
  it("retains the existing whole-tail parser and semicolon-in-JSON limitation", () => {
    expect(api.extractTargetItemDetails('itemDetails={"note":"left;right","year":"2025"}')).toMatchObject({ note: "left;right", year: "2025" });
    expect(api.extractTargetItemDetails('itemDetails={"year":"2025"}; trailing=value')).toEqual({});
    expect(api.metadataValue('fullItemDetails={"note":"left;right"}', "fullItemDetails")).toBe('{"note":"left');
  });
  it("computes deeply valid JSON even when structuredClone cannot clone its nesting", () => {
    const depth = 4000;
    const target = `itemDetails={"country":"Japan","deep":${'{"child":'.repeat(depth)}{"marker":"original"}${"}".repeat(depth)}}`;
    const first = api.extractTargetItemDetails(target);
    expect(first.country).toBe("Japan");
    let cursor = first.deep;
    for (let i = 0; i < depth; i++) cursor = cursor.child;
    cursor.marker = "changed";
    const next = api.extractTargetItemDetails(target);
    expect(next.country).toBe("Japan");
    cursor = next.deep;
    for (let i = 0; i < depth; i++) cursor = cursor.child;
    expect(cursor.marker).toBe("original");
  });
  it("returns fresh parsed JSON, not empty details, when the first ownership clone fails", () => {
    const target = nestedTarget();
    const clone = vi.spyOn(globalThis, "structuredClone").mockImplementationOnce(() => { throw new Error("synthetic clone failure"); });
    try {
      const first = api.extractTargetItemDetails(target);
      expect(first).toMatchObject({ year: ["2025"], rawMetadata: { grade: "MS70" } });
      expect(cache("extractTargetItemDetails").has(target)).toBe(false);
      first.year[0] = "1900";
      expect(api.extractTargetItemDetails(target).year).toEqual(["2025"]);
      expect(api.coinsSingleVisualScore(coin(), target).score).toBe(62);
    } finally { clone.mockRestore(); }
  });
  it("reparses after a cached ownership clone fails, preserving fresh scoring and details", () => {
    const target = nestedTarget();
    const score = api.coinsSingleVisualScore(coin(), target);
    const clone = vi.spyOn(globalThis, "structuredClone").mockImplementationOnce(() => { throw new Error("synthetic cached clone failure"); });
    try {
      const recovered = api.extractTargetItemDetails(target);
      expect(recovered).toMatchObject({ year: ["2025"], rawMetadata: { grade: "MS70" } });
      recovered.rawMetadata.grade = "MS61";
      recovered.year[0] = "1900";
      expect(api.extractTargetItemDetails(target)).toMatchObject({ year: ["2025"], rawMetadata: { grade: "MS70" } });
      expect(api.coinsSingleVisualScore(coin(), target)).toEqual(score);
    } finally { clone.mockRestore(); }
  });
  it("does not share score, award/witness, comparison contribution, or annotation output graphs", () => {
    const target = nestedTarget();
    const score = api.coinsSingleVisualScore(coin(), target);
    const expectedScore = structuredClone(score);
    score.matched.push("local-only");
    score.awards[0].awardedPoints = 999;
    const witness = score.awards.find(award => award.evidence?.length)?.evidence?.[0];
    expect(witness).toBeDefined();
    witness!.value = "poisoned";
    expect(api.coinsSingleVisualScore(coin(), target)).toEqual(expectedScore);
    const listing = { ...coin(), metadataScoreAwards: expectedScore.awards };
    const comparisons = api.buildMetadataFieldComparisons(target, listing);
    const expectedComparisons = structuredClone(comparisons);
    comparisons[0].targetValue = "poisoned";
    comparisons[0].rankingContribution!.reasons.push("local-only");
    expect(api.buildMetadataFieldComparisons(target, listing)).toEqual(expectedComparisons);
    const annotated = api.annotatePreVisualComparableScores([coin()], target);
    const expectedAnnotated = structuredClone(annotated);
    (annotated[0].metadataMatchReasons as string[]).push("local-only");
    expect(api.annotatePreVisualComparableScores([coin()], target)).toEqual(expectedAnnotated);
  });
});

describe("chosen cache bounds change retention only, not results", () => {
  it("bounds scalar targets at 32 with FIFO eviction rather than clearing all entries", () => {
    const map = cache("metadataValue");
    for (let i = 0; i < 32; i++) expect(api.metadataValue(`year=${2000 + i}`, "year")).toBe(String(2000 + i));
    api.metadataValue("year=2000", "year"); // a hit does not refresh FIFO age.
    api.metadataValue("year=2032", "year");
    expect(map.size).toBe(32);
    expect(map.has("year=2000")).toBe(false);
    expect(map.has("year=2001")).toBe(true);
    expect(api.metadataValue("year=2000", "year")).toBe("2000");
  });
  it("bounds per-target exact requested scalar keys at 256, including empty misses", () => {
    const target = "year=2025";
    api.metadataValue(target, "YEAR");
    api.metadataValue(target, "year");
    for (let i = 0; i < 254; i++) expect(api.metadataValue(target, `missing${i}`)).toBe("");
    const fields = cache("metadataValue").get(target);
    expect(fields).toBeInstanceOf(Map);
    expect(fields.size).toBe(256);
    expect(fields.has("YEAR")).toBe(true);
    expect(fields.has("year")).toBe(true);
    api.metadataValue(target, "anotherMissing");
    expect(fields.size).toBe(256);
    expect(fields.has("YEAR")).toBe(false);
    expect(fields.has("year")).toBe(true);
    expect(api.metadataValue(target, "YEAR")).toBe("2025");
  });
  it("does not retain oversized scalar metadata, request keys, or result values", () => {
    const normal = "year=2025";
    api.metadataValue(normal, "year");
    const map = cache("metadataValue");
    const boundaryMetadata = "year=2027; padding=".padEnd(200000, "x");
    expect(api.metadataValue(boundaryMetadata, "year")).toBe("2027");
    expect(map.has(boundaryMetadata)).toBe(true);
    const boundaryKey = "k".repeat(256);
    const boundaryKeyTarget = `${boundaryKey}=Direct`;
    expect(api.metadataValue(boundaryKeyTarget, boundaryKey)).toBe("Direct");
    expect(map.get(boundaryKeyTarget).has(boundaryKey)).toBe(true);
    const boundaryResult = "v".repeat(4096);
    const boundaryResultTarget = `key=${boundaryResult}`;
    expect(api.metadataValue(boundaryResultTarget, "key")).toBe(boundaryResult);
    expect(map.get(boundaryResultTarget).get("key")).toBe(boundaryResult);
    const oversized = `year=2026; padding=${"x".repeat(200001)}`;
    expect(api.metadataValue(oversized, "year")).toBe("2026");
    expect(map.has(oversized)).toBe(false);
    const longKey = "k".repeat(257);
    expect(api.metadataValue(`${longKey}=Direct`, longKey)).toBe("Direct");
    expect([...map.values()].some(fields => fields.has(longKey))).toBe(false);
    const longValue = "v".repeat(4097);
    const longResultTarget = `key=${longValue}`;
    expect(api.metadataValue(longResultTarget, "key")).toBe(longValue);
    expect([...map.values()].some(fields => [...fields.values()].includes(longValue))).toBe(false);
    expect(api.metadataValue(normal, "year")).toBe("2025");
  });
  it("bounds details at 16 with FIFO eviction and bypasses oversized metadata", () => {
    const map = cache("extractTargetItemDetails");
    const targets = Array.from({ length: 17 }, (_, i) => `fixture=${i}; itemDetails={"year":"${2000 + i}"}`);
    targets.slice(0, 16).forEach(target => api.extractTargetItemDetails(target));
    api.extractTargetItemDetails(targets[0]);
    api.extractTargetItemDetails(targets[16]);
    expect(map.size).toBe(16);
    expect(map.has(targets[0])).toBe(false);
    expect(map.has(targets[1])).toBe(true);
    const boundaryMetadata = 'itemDetails={"year":["2025"]}'.padStart(200000, " ");
    expect(api.extractTargetItemDetails(boundaryMetadata).year).toEqual(["2025"]);
    expect(map.has(boundaryMetadata)).toBe(true);
    const oversized = `padding=${"x".repeat(200001)}; itemDetails={"year":["2025"]}`;
    api.extractTargetItemDetails(oversized).year[0] = "changed";
    expect(api.extractTargetItemDetails(oversized).year).toEqual(["2025"]);
    expect(map.has(oversized)).toBe(false);
    expect(map.size).toBe(16);
  });
  it("bounds schema and potential caches at 256 and 2048 entries without bulk clearing", () => {
    const schema = cache("rankingScoreFieldsForCategory");
    const potential = cache("rankingPotentialPointsForField");
    for (let i = 0; i < 257; i++) expect(api.rankingScoreFieldsForCategory("unknown", `type${i}`)).toEqual([]);
    expect(schema.size).toBe(256);
    const remainingSchemaKeys = [...schema.keys()];
    expect(remainingSchemaKeys.some(key => key.includes('"type0"'))).toBe(false);
    expect(remainingSchemaKeys.some(key => key.includes('"type1"'))).toBe(true);
    for (let i = 0; i < 2049; i++) expect(api.rankingPotentialPointsForField("coins", "single_coin", `custom${i}`)).toBe(0);
    expect(potential.size).toBe(2048);
    const remainingPotentialKeys = [...potential.keys()];
    expect(remainingPotentialKeys.some(key => key.includes('"custom0"'))).toBe(false);
    expect(remainingPotentialKeys.some(key => key.includes('"custom1"'))).toBe(true);
    expect(api.rankingPotentialPointsForField("coins", "single_coin", "yearDate")).toBe(15);
  });
  it("computes long schema/potential inputs without retaining cache keys over 512 characters", () => {
    const longType = `single_coin${"x".repeat(513)}`;
    expect(api.rankingScoreFieldsForCategory("coins", longType).length).toBe(10);
    expect(api.rankingPotentialPointsForField("coins", longType, "yearDate")).toBe(15);
    expect(api.rankingPotentialPointsForField("coins", "single_coin", "x".repeat(513))).toBe(0);
    expect([...cache("rankingScoreFieldsForCategory").keys()].every(key => key.length <= 512)).toBe(true);
    expect([...cache("rankingPotentialPointsForField").keys()].every(key => key.length <= 512)).toBe(true);
  });
  it("keeps NUL-bearing schema and potential tuples separate in both call orders", () => {
    for (const reverse of [false, true]) {
      cache("rankingScoreFieldsForCategory").clear();
      cache("rankingPotentialPointsForField").clear();
      const schemas = [["coins", "single_coin\0x", 10], ["coins\0single_coin", "x", 0]] as const;
      for (const [category, type, size] of reverse ? [...schemas].reverse() : schemas) expect(api.rankingScoreFieldsForCategory(category, type).length).toBe(size);
      const potentials = [["coins", "single_coin", "x\0yearDate", 0], ["coins", "single_coin\0x", "yearDate", 15]] as const;
      for (const [category, type, field, points] of reverse ? [...potentials].reverse() : potentials) expect(api.rankingPotentialPointsForField(category, type, field)).toBe(points);
    }
  });
  it("uses exact raw triples for potential retention while schema uses normalized category/type tuples", () => {
    expect(api.rankingPotentialPointsForField("coins", "single_coin", "yearDate")).toBe(15);
    expect(api.rankingPotentialPointsForField(" Coins ", "Single Coin", "yearDate")).toBe(15);
    expect(cache("rankingPotentialPointsForField").size).toBe(2);
    expect(cache("rankingScoreFieldsForCategory").size).toBe(1);
    expect([...cache("rankingPotentialPointsForField").keys()].map(key => JSON.parse(key))).toEqual([
      ["coins", "single_coin", "yearDate"], [" Coins ", "Single Coin", "yearDate"],
    ]);
  });
});
