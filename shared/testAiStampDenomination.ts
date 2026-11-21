import { stampCountryFromTitle } from './testAiStampCountry';

// Title evidence is intentionally stricter than structured inventory data:
// three-digit dollar amounts are much more likely to be listing prices or
// seller typos than stamp face values. Keep the boundary below $100 so a
// title such as "... OG $100 ..." cannot become identity evidence.
const MAX_STAMP_DENOMINATION = 99;
const VULGAR_FRACTIONS: Record<string, string> = {
  '¼': '1/4', '½': '1/2', '¾': '3/4', '⅐': '1/7', '⅑': '1/9', '⅒': '1/10',
  '⅓': '1/3', '⅔': '2/3', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5',
  '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};
const FRACTION_CHARACTERS = Object.keys(VULGAR_FRACTIONS).join('');
const NUMBER_TOKEN = String.raw`\d[\d,]*(?:\.\d+)?`;
const SLASH_FRACTION_TOKEN = String.raw`${NUMBER_TOKEN}\s*[/⁄]\s*${NUMBER_TOKEN}`;
const FRACTION_TOKEN = String.raw`(?:${SLASH_FRACTION_TOKEN}|[${FRACTION_CHARACTERS}])`;
const FRACTION_CONTINUATION = String.raw`(?:[\s-]+${SLASH_FRACTION_TOKEN}|[\s-]*[${FRACTION_CHARACTERS}])`;
// Consume the entire fraction before considering a plain decimal. Even invalid
// repeated fractions must stay atomic so a tail cannot become a face value.
// Mixed-number branches are disjoint: slash fractions start with a digit;
// vulgar fractions start with a symbol. Numeric continuations require a
// separator, so a denominator cannot be repartitioned into another numerator.
const AMOUNT_TOKEN = String.raw`(?:${NUMBER_TOKEN}${FRACTION_CONTINUATION}+|${FRACTION_TOKEN}${FRACTION_CONTINUATION}*|${NUMBER_TOKEN})`;

function denominationAmount(value: string): number | null {
  const expanded = value.replace(/⁄/g, '/').replace(new RegExp(`([0-9])(?=[${FRACTION_CHARACTERS}])`, 'g'), '$1 ')
    .replace(new RegExp(`[${FRACTION_CHARACTERS}]`, 'g'), character => VULGAR_FRACTIONS[character]);
  if (/^\d+(?:\.\d+)?$/.test(expanded)) return Number(expanded);
  const fraction = expanded.match(/^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)$/);
  if (!fraction) return null;
  const whole = Number(fraction[1] ?? 0);
  const numerator = Number(fraction[2]);
  const denominator = Number(fraction[3]);
  if (![whole, numerator, denominator].every(Number.isSafeInteger) || denominator === 0
    || (fraction[1] !== undefined && numerator >= denominator)) return null;
  return whole + numerator / denominator;
}

/**
 * Canonicalizes marketplace and structured Stamp face values, including
 * decimal, mixed-fraction and vulgar-fraction forms. Unit is preserved:
 * one cent is not one dollar, and one pence is not one pound.
 */
export function normalizeStampDenomination(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, " ");
  if (!raw) return "";
  if (/^(?:cent|dollar|pence|pound):\d+(?:\.\d+)?$/.test(raw)) return raw;

  // Preserve existing bare decimal inventory values, but require a currency
  // unit for fractions so catalog identifiers and certificate dates stay noise.
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const amount = Number(raw);
    return Number.isFinite(amount) && amount <= MAX_STAMP_DENOMINATION ? `dollar:${amount}` : "";
  }

  const match = raw.match(new RegExp(String.raw`^([$£]?)\s*(${AMOUNT_TOKEN})\s*(\$|usd|dollars?|d|£|pounds?|pence|p|penny|cents?|c|¢)?$`, 'i'));
  if (!match) return "";
  const amount = denominationAmount(match[2]);
  if (amount === null || !Number.isFinite(amount) || amount < 0 || amount > MAX_STAMP_DENOMINATION) return "";

  const prefix = match[1];
  const suffix = match[3] ?? '';
  if (prefix === '$' || /^(?:usd|dollars?|d)$/i.test(suffix)) return `dollar:${amount}`;
  if (prefix === '£' || /^(?:£|pounds?)$/i.test(suffix)) return `pound:${amount}`;
  if (/^(?:pence|p|penny)$/i.test(suffix)) return `pence:${amount}`;
  if (/^(?:cents?|c|¢)$/i.test(suffix)) return `cent:${amount}`;
  return "";
}

// Keep decimal, comma-separated and fractional amounts together. Price guards
// operate on the complete token, never on a numeric tail inside a rejected value.
export const STAMP_TITLE_DENOMINATION_PATTERN = new RegExp(String.raw`((?<![\d.,$£/⁄${FRACTION_CHARACTERS}])\$\s*${AMOUNT_TOKEN}(?:\s*(?:usd|dollars?))?|(?<![\d.,$£/⁄${FRACTION_CHARACTERS}])£\s*${AMOUNT_TOKEN}(?:\s*pounds?)?|(?<![a-z0-9.,$£/⁄${FRACTION_CHARACTERS}])${AMOUNT_TOKEN}\s*(?:cents?|c|¢|dollars?|usd|d|pounds?|pence|penny|p))(?![a-z0-9${FRACTION_CHARACTERS}]|[.,]\d|\s*[/⁄])`, 'i');

export type StampTitleDenominationEvidence = { value: string; normalized: string };

/** The $10 limit is a conservative U.S. title-evidence policy, not an inventory-value limit. */
export function stampDenominationEvidenceFromTitle(title: unknown, country?: unknown): StampTitleDenominationEvidence[] {
  const text = String(title ?? "");
  const countryKey = String(country || stampCountryFromTitle(text)).toLowerCase().replace(/[^a-z]/g, '');
  const isUS = ['us', 'usa', 'unitedstates', 'unitedstatesofamerica'].includes(countryKey);
  const evidence: StampTitleDenominationEvidence[] = [];
  const consumedSuffixLabels = new Set<number>();
  // A catalog number before a simple fraction is not its whole-number part:
  // `Scott #582 3/2 cents` must read 3/2, not the invalid 582 3/2. Mask only
  // separated explicit hash identifiers, preserving raw offsets and amount
  // boundaries (`#582½c`, or `Scott 1.5c`, must not expose a numeric tail).
  // The word Scott/catalog alone is not enough to consume a following face
  // value such as `Scott 1c` or the whole part of `Scott 1 1/2 cents`.
  const parsingText = text.replace(/(?<!\w)#\s*[A-Z]*\d{1,8}[A-Z]?(?=\s|[;,):]|$)/gi,
    value => ' '.repeat(value.length));
  for (const match of parsingText.matchAll(new RegExp(STAMP_TITLE_DENOMINATION_PATTERN.source, 'gi'))) {
    const value = match[0];
    const index = match.index!;
    const before = text.slice(0, index);
    const after = text.slice(index + value.length);
    // Do not salvage a denominator from a malformed or signed fraction.
    if (/[/⁄]\s*[+-]?\s*$/.test(before)) continue;
    // A trailing label belongs to this price, not the following face value:
    // `$5 SCV 1.5c` must retain 1.5c. Conversely `$2 CV $5` labels the next
    // dollar price and must retain the first $2 face value.
    const suffix = after.match(/^\s*(s\.?c\.?v\.?|c\.?v\.?)(?=\s|[:=$£]|$)/i);
    const suffixRemainder = suffix ? after.slice(suffix[0].length).replace(/^\s*[:=]?\s*/, '') : '';
    const nextIsMoney = new RegExp(String.raw`^(?:[$£]|${AMOUNT_TOKEN}\s*(?:usd|dollars?|pounds?)\b)`, 'i').test(suffixRemainder);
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
