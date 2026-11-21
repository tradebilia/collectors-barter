// Title evidence is intentionally stricter than structured inventory data:
// three-digit dollar amounts are much more likely to be listing prices or
// seller typos than stamp face values. Keep the boundary below $100 so a
// title such as "... OG $100 ..." cannot become identity evidence.
const MAX_STAMP_DENOMINATION = 99;

/**
 * Canonicalizes the common ways marketplace titles write a stamp face value.
 * Unit is preserved: one cent is not one dollar, and one pence is not one pound.
 * Values at or above the plausible title-denomination ceiling are treated as prices or
 * listing noise rather than collectible identity evidence.
 */
export function normalizeStampDenomination(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, " ");
  if (!raw) return "";
  if (/^(?:cent|dollar|pence|pound):\d+(?:\.\d+)?$/.test(raw)) return raw;

  // Inventory denomination fields sometimes store a dollar face value as a
  // bare number (for example `2`), while title evidence must still require a
  // unit to avoid mistaking years, prices, or catalog numbers for a value.
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const amount = Number(raw);
    return Number.isFinite(amount) && amount <= MAX_STAMP_DENOMINATION ? `dollar:${amount}` : "";
  }

  const match = raw.match(/^(?:\$|\u00a3)?\s*(\d+(?:\.\d+)?)\s*(?:\$|usd|dollars?|d|\u00a3|pounds?|pence|p|penny|cents?|c|\u00a2)?$/i);
  if (!match) return "";

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_STAMP_DENOMINATION) return "";

  const hasDollarSymbol = /^\s*\$/.test(raw);
  const hasPoundSymbol = /^\s*\u00a3/.test(raw);
  const unitText = raw.replace(match[1], "").replace(/[\s$]/g, "");
  if (hasDollarSymbol || /^(?:usd|dollars?|d)$/i.test(unitText)) return `dollar:${amount}`;
  if (hasPoundSymbol || /^(?:\u00a3|pounds?)$/i.test(unitText)) return `pound:${amount}`;
  if (/^(?:pence|p|penny)$/i.test(unitText)) return `pence:${amount}`;
  if (/^(?:cents?|c|\u00a2)$/i.test(unitText)) return `cent:${amount}`;

  return "";
}

// Keep comma-separated and decimal currency amounts together so a catalog or
// market annotation such as `CV $2,250.00` cannot be truncated to `$2` and
// misclassified as the stamp face value. normalizeStampDenomination() then
// rejects the complete amount above the plausible title-denomination ceiling.
export const STAMP_TITLE_DENOMINATION_PATTERN = /(\$\s*\d[\d,]*(?:\.\d+)?|[£]\s*\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s*(?:c|¢|cent|cents|d|dollar|dollars|usd|p|pence|penny|pound|pounds))/i;

export function stampDenominationFromTitle(title: unknown): string {
  const text = String(title ?? "");
  const match = text.match(STAMP_TITLE_DENOMINATION_PATTERN);
  if (!match?.[0]) return "";
  // A comma beside digits is a formatted catalog/market amount, not a Stamp
  // face value. Reject it before normalization can remove the comma.
  if (/,\s*\d/.test(match[0])) return "";
  return normalizeStampDenomination(match[0]);
}

export function stampDenominationsEquivalent(left: unknown, right: unknown): boolean {
  const a = normalizeStampDenomination(left);
  const b = normalizeStampDenomination(right);
  return Boolean(a && b && a === b);
}
