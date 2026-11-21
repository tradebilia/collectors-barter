import { stampCountryFromTitle } from './testAiStampCountry';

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
export const STAMP_TITLE_DENOMINATION_PATTERN = /((?<![\d.,$£])\$\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:usd|dollars?))?|(?<![\d.,$£])£\s*\d[\d,]*(?:\.\d+)?(?:\s*pounds?)?|(?<![a-z0-9.,$£])\d[\d,]*(?:\.\d+)?\s*(?:cents?|c|¢|dollars?|usd|d|pounds?|pence|penny|p))(?![a-z0-9]|[.,]\d)/i;

export type StampTitleDenominationEvidence = { value: string; normalized: string };

/** The $10 limit is a conservative U.S. title-evidence policy, not an inventory-value limit. */
export function stampDenominationEvidenceFromTitle(title: unknown, country?: unknown): StampTitleDenominationEvidence[] {
  const text = String(title ?? "");
  const countryKey = String(country || stampCountryFromTitle(text)).toLowerCase().replace(/[^a-z]/g, '');
  const isUS = ['us', 'usa', 'unitedstates', 'unitedstatesofamerica'].includes(countryKey);
  const evidence: StampTitleDenominationEvidence[] = [];
  const consumedSuffixLabels = new Set<number>();
  for (const match of text.matchAll(new RegExp(STAMP_TITLE_DENOMINATION_PATTERN.source, 'gi'))) {
    const value = match[0];
    const index = match.index!;
    const before = text.slice(0, index);
    const after = text.slice(index + value.length);
    // A trailing label belongs to this price, not the following face value:
    // `$5 SCV 1.5c` must retain 1.5c. Conversely `$2 CV $5` labels the next
    // dollar price and must retain the first $2 face value.
    const suffix = after.match(/^\s*(s\.?c\.?v\.?|c\.?v\.?)(?=\s|[:=$£]|$)/i);
    const suffixRemainder = suffix ? after.slice(suffix[0].length).replace(/^\s*[:=]?\s*/, '') : '';
    const nextIsMoney = /^(?:[$£]|\d[\d,]*(?:\.\d+)?\s*(?:usd|dollars?|pounds?)\b)/i.test(suffixRemainder);
    if (suffix && !nextIsMoney) {
      consumedSuffixLabels.add(index + value.length + suffix[0].indexOf(suffix[1]));
      continue;
    }
    // Reject formatted prices before normalization removes commas. Keep the
    // entire token together; never retry a numeric fragment inside it.
    if (/,\s*\d/.test(value)) continue;
    const prefix = before.match(/\b(?:s\.?c\.?v\.?|c\.?v\.?|catalog(?:ue)?(?:\s+value)?|scott\s+(?:catalog(?:ue)?\s+)?value)\s*[:=–-]?\s*$/i);
    if (prefix && !consumedSuffixLabels.has(prefix.index!)) continue;
    const normalized = normalizeStampDenomination(value);
    if (!normalized) continue;
    if (isUS && normalized.startsWith('dollar:') && Number(normalized.slice('dollar:'.length)) > 10) continue;
    evidence.push({ value, normalized });
  }
  return evidence;
}

export function stampDenominationFromTitle(title: unknown, country?: unknown): string {
  return stampDenominationEvidenceFromTitle(title, country)[0]?.normalized ?? '';
}

export function stampDenominationsEquivalent(left: unknown, right: unknown): boolean {
  const a = normalizeStampDenomination(left);
  const b = normalizeStampDenomination(right);
  return Boolean(a && b && a === b);
}
