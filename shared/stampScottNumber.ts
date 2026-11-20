/** Scott identifiers retain their letter prefix and suffix; neither is optional identity evidence. */
export const STAMP_SCOTT_TITLE_PATTERN = /\b(?:Scott|Stamp|catalog|cat\.?)\s*#?\s*([A-Z]*\d{1,8}[A-Z]?)\b/i;

/** Normalize a complete declared identifier, never a substring of a longer catalog code. */
export function normalizeStampScottNumber(value: unknown): string {
  const bare = String(value ?? "").trim()
    .replace(/^(?:Scott|Stamp|catalog|cat\.?)(?:\s*#\s*|\s+)/i, "")
    .replace(/^#\s*/, "");
  return /^[A-Z]*\d{1,8}[A-Z]?$/i.test(bare) ? bare.toUpperCase() : "";
}

export function stampScottNumberFromTitle(title: string): string {
  return title.match(STAMP_SCOTT_TITLE_PATTERN)?.[1] ?? "";
}

export function compareStampScottNumbers(target: unknown, candidate: unknown): "match" | "different" | "unknown" {
  const left = normalizeStampScottNumber(target);
  const right = normalizeStampScottNumber(candidate);
  return !left || !right ? "unknown" : left === right ? "match" : "different";
}
