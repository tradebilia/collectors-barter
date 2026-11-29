import { withoutMarketplaceLotIdentifiers } from "./testAiLotIdentifier";
import { meaningfulMetadataText, metadataBooleanState } from "./testAiMetadataValues";

/** Quantity is stamps in the priced unit, not two independently priced units. */
export type StampPairTitleEvidence = {
  pair: boolean;
  quantity: number | null;
  stampsAttached: "yes" | "no" | null;
  conflict: string | null;
};
type Field = { key: string; value: unknown; nested: boolean };
const keyOf = (value: unknown) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const choice = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s/-]+/g, "_");
const containers = new Set([
  "itemdetails",
  "fullitemdetails",
  "details",
  "itemspecifics",
  "specifics",
  "aspects",
  "catalog",
  "structuredmetadata",
  "normalizedstructuredmetadata",
  "soldcompsmetadata",
  "localizedaspects",
  "metadata",
  "rawmetadata",
]);
function object(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function fields(
  value: unknown,
  nested = false,
  depth = 0,
  seen = new Set<object>()
): Field[] {
  if (depth > 6) return [];
  if (Array.isArray(value))
    return value
      .slice(0, 200)
      .flatMap(entry => fields(entry, true, depth + 1, seen));
  const record = object(value);
  if (seen.has(record)) return [];
  seen.add(record);
  const result: Field[] = [];
  const fieldName = Object.entries(record).find(([key]) =>
    ["name", "key", "label", "propertyname"].includes(keyOf(key))
  )?.[1];
  const fieldValue = Object.entries(record).find(([key]) =>
    ["value", "values", "propertyvalue"].includes(keyOf(key))
  )?.[1];
  if (fieldName != null && fieldValue != null) {
    for (const entry of [fieldValue].flat())
      result.push({ key: keyOf(fieldName), value: entry, nested: true });
  }
  for (const [key, entry] of Object.entries(record).slice(0, 200)) {
    const canonical = keyOf(key);
    if (containers.has(canonical))
      result.push(...fields(entry, true, depth + 1, seen));
    else
      for (const scalar of [entry].flat()) {
        if (scalar == null || typeof scalar !== "object")
          result.push({ key: canonical, value: scalar, nested });
      }
  }
  return result;
}
/** Read a serialized target without treating semicolons within JSON strings as delimiters. */
function metadataObject(metadata: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of [
    "category",
    "itemType",
    "productType",
    "form",
    "quantity",
    "stampsAttached",
  ]) {
    result[key] = metadata
      .match(new RegExp(`(?:^|;)\\s*${key}=([^;]*)`, "i"))?.[1]
      ?.trim();
  }
  for (const key of ["fullItemDetails", "itemDetails", "details", "catalog"]) {
    const match = new RegExp(`(?:^|;)\\s*${key}=`, "i").exec(metadata);
    if (!match) continue;
    const text = metadata.slice(match.index + match[0].length).trimStart();
    if (!text.startsWith("{")) continue;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let i = 0; i < text.length; i++) {
      const character = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === "{") depth++;
      else if (character === "}" && --depth === 0) {
        result[key] = object(text.slice(0, i + 1));
        break;
      }
    }
  }
  return result;
}
export function isAttachedStampPairTarget(target: unknown): boolean {
  const record =
    typeof target === "string" ? metadataObject(target) : object(target);
  const observed = fields(record);
  const category = choice(record.category);
  const itemType = choice(
    record.itemType ??
      record.productType ??
      record.form ??
      observed.find(field => field.key === "itemtype")?.value
  );
  const quantities = observed.filter(
    field =>
      field.key === "quantity" &&
      field.value != null &&
      String(field.value).trim() !== ""
  );
  const attachments = observed.filter(
    field =>
      field.key === "stampsattached" &&
      field.value != null &&
      String(field.value).trim() !== ""
  );
  return (
    category === "stamps" &&
    itemType === "single_stamp" &&
    quantities.length > 0 &&
    quantities.every(field => Number(field.value) === 2) &&
    attachments.length > 0 &&
    attachments.every(field => choice(field.value) === "yes")
  );
}
function numericWord(value: string): number {
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };
  return words[value.toLowerCase()] ?? Number(value);
}
export function stampPairTitleEvidence(title: unknown): StampPairTitleEvidence {
  // Partial Original Gum is a supported gum condition, not a missing stamp.
  const text = withoutMarketplaceLotIdentifiers(title)
    .replace(/[_-]+/g, " ")
    .replace(/\bpartial\s+original\s+gum\b/gi, "POG");
  const pair = /\bpair\b/i.test(text);
  const loose =
    /\b(?:loose|detached|separate[d]?|unattached|unjoined|disconnected|not\s+(?:attached|joined))\b/i.test(
      text
    );
  const attached = /\b(?:attached|joined|connected)\b/i.test(text) && !loose;
  const countToken = "(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)";
  const pairCount = text.match(
    new RegExp(`\\b${countToken}\\s*(?:x\\s*)?pairs?\\b`, "i")
  );
  const counts = [
    ...text.matchAll(new RegExp(`\\b${countToken}\\s+stamps?\\b`, "gi")),
  ]
    .map(match => numericWord(match[1]))
    .filter(value => value < 1700 || value > 2099);
  const explicitPairSize = text.match(/\bpair\s+of\s+(\d+)\b/i);
  const quantity = pairCount
    ? numericWord(pairCount[1]) * 2
    : explicitPairSize
      ? Number(explicitPairSize[1])
      : (counts[0] ?? (pair ? 2 : null));
  const strongLot =
    /\b(?:lot(?!\s*#)|bundle|group|collection|assortment|multipack|multi\s*pack|duo|trio|set|block|sheet|strip)\b/i.test(
      text
    );
  const multiplePairs =
    /\bpairs\b/i.test(text) ||
    Boolean(pairCount && numericWord(pairCount[1]) !== 1) ||
    /\bpair\s*(?:\+|&|and|,|\/)\s*(?:another\s+)?pair\b/i.test(text) ||
    /\bpair\s*[x×]\s*(?:[2-9]|[1-9]\d+)\b/i.test(text);
  const additionalStamps =
    pair &&
    /(?:\b(?:plus|and)|[+&])\s*(?:(?:a|an|one)\s+(?:single\s+)?|single\s+|(?:two|three|four|\d+)\s+)stamps?\b/i.test(
      text
    );
  const partial =
    /\b(?:partial\s+(?:pair|unit|product|listing)|half\s+(?:of\s+)?(?:a\s+)?pair|one\s+(?:stamp\s+)?from\s+(?:a\s+)?pair)\b/i.test(
      text
    );
  const invalidCount = /\b\d+[.,]\d+\s*(?:stamps?|pairs?)\b/i.test(text);
  const conflict =
    strongLot || multiplePairs || partial || additionalStamps
      ? "Stamp unit is an explicit lot, multiple pairs, extra stamps, partial product, or another multi-stamp form."
      : invalidCount
        ? "Stamp quantity is not a valid whole-number count."
        : (quantity != null && quantity !== 2) ||
            counts.some(count => count !== 2)
          ? `Stamp quantity differs: target has 2 stamps, candidate declares ${counts.find(count => count !== 2) ?? quantity}.`
          : loose
            ? "Stamps Attached? differs: target is Yes, candidate explicitly declares loose/separate stamps."
            : null;
  return {
    pair,
    quantity: invalidCount || partial || additionalStamps ? null : quantity,
    stampsAttached: loose
      ? "no"
      : multiplePairs ||
          strongLot ||
          partial ||
          additionalStamps ||
          invalidCount
        ? null
        : pair || attached
          ? "yes"
          : null,
    conflict,
  };
}
export function attachedStampPairAssessment(
  target: unknown,
  candidate: unknown,
  options: { ignoreTitle?: boolean } = {}
): {
  targetPair: boolean;
  compatible: boolean;
  eligibleForVisual: boolean;
  conflict: string | null;
  titleEvidence: StampPairTitleEvidence;
} {
  const record = object(candidate);
  const title = [
    record.normalizedListingTitle,
    record.title,
    record.itemTitle,
    record.listingTitle,
    record.productName,
    record.name,
  ].find(
    value =>
      typeof value === "string" &&
      value.trim() &&
      !/^unknown$/i.test(value.trim())
  );
  const titleEvidence = stampPairTitleEvidence(
    options.ignoreTitle ? "" : title
  );
  const targetPair = isAttachedStampPairTarget(target);
  if (!targetPair)
    return { targetPair, compatible: false, eligibleForVisual: false, conflict: null, titleEvidence };
  const observed = fields(record);
  let conflict = titleEvidence.conflict;
  const counts = observed.filter(field =>
    [
      "quantity",
      "stampcount",
      "numberofstamps",
      "itemcount",
      "numberofitems",
      "numberofpins",
      "lotquantity",
    ].includes(field.key)
  );
  for (const field of counts) {
    if (!meaningfulMetadataText(field.value)) continue;
    const count = Number(field.value);
    // Provider top-level quantity <=1 can be stock availability for one priced pair.
    // Nested inventory quantity and explicit stamp/item counts are content evidence.
    if (
      field.key === "quantity" &&
      !field.nested &&
      Number.isSafeInteger(count) &&
      count >= 0 &&
      count <= 1
    )
      continue;
    if (field.key === "lotquantity" && count === 1) continue;
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count !== 2 ||
      (field.key === "lotquantity" && count > 1)
    ) {
      conflict = `Stamp quantity/lot differs: ${field.key} explicitly declares ${String(field.value)}; target is one attached pair of 2 stamps.`;
      break;
    }
  }
  const attachment = observed.filter(field => field.key === "stampsattached");
  if (attachment.some(field => metadataBooleanState(field.value) === "no"
    || stampPairTitleEvidence(field.value).stampsAttached === "no"))
    conflict =
      "Stamps Attached? differs: target is Yes, candidate explicitly declares No.";
  const forms = observed.filter(field =>
    [
      "itemtype",
      "producttype",
      "form",
      "saleform",
      "format",
      "stampformat",
      "itemformat",
    ].includes(field.key)
  );
  if (
    forms.some(
      field =>
        stampPairTitleEvidence(field.value).conflict ||
        /\b(?:multiple\s+(?:stamps?|items?|units?)|partial|components?\s+only)\b/i.test(
          String(field.value).replace(/[_/-]+/g, " ")
        )
    )
  ) {
    conflict =
      "Stamp unit differs: candidate metadata explicitly declares a lot or another multi-stamp form.";
  }
  if (
    observed.some(
      field =>
        [
          "islot",
          "isset",
          "bundle",
          "ismultiitem",
          "ispartial",
          "partialproduct",
          "partiallisting",
        ].includes(field.key) && metadataBooleanState(field.value) === "yes"
    )
  ) {
    conflict =
      "Stamp unit differs: candidate explicitly declares a lot, bundle, or partial product.";
  }
  const structuredPair =
    counts.some(
      field => field.key !== "lotquantity" && Number(field.value) === 2
    ) && attachment.some(field => choice(field.value) === "yes");
  return {
    targetPair,
    compatible: !conflict && (titleEvidence.pair || structuredPair),
    // Missing count/attachment is not a contradiction, but never proves a pair.
    eligibleForVisual: !conflict,
    conflict,
    titleEvidence,
  };
}
