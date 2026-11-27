import { meaningfulMetadataText, readMetadataValue } from './testAiMetadataValues';

/** Exact U.S. one-cent aliases, not a general currency or coin-type parser. */
export function isUsCoinDenominationCountry(value: unknown): boolean {
  const text = String(value ?? '').normalize('NFKC').trim().toLowerCase()
    .replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(?:us|u s|usa|u s a|united states|united states of america)$/.test(text);
}

export function isUsCoinOneCentDenomination(value: unknown, country: unknown): boolean {
  if (!isUsCoinDenominationCountry(country)) return false;
  const text = String(value ?? '').normalize('NFKC').trim().toLowerCase()
    .replace(/[-‐‑‒–—―]+/g, ' ').replace(/\s+/g, ' ');
  return /^(?:1(?:\.0+)?\s*(?:c|¢|cents?)|one\s+cent|cent|penny|(?:1|one)\s+penny|small\s+cent)$/.test(text);
}

/** Exact U.S. half-dollar aliases; do not infer generic numeric values or currencies. */
export function isUsCoinHalfDollarDenomination(value: unknown): boolean {
  const text = String(value ?? '').normalize('NFKC').trim().toLowerCase()
    .replace(/[-‐‑‒–—―]+/g, ' ').replace(/\s+/g, ' ');
  return /^(?:half\s+dollar|50\s*(?:c|¢|cents?))$/.test(text);
}

// Complete amounts are consumed before bare words, including contrary units.
export const US_COIN_CENT_TITLE_PATTERN = /(?<![a-z0-9.,/$£])((?:\d{1,3}\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)[½¼¾]?[-\s‐‑‒–—―]*(?:cents?|c|¢|penny|pennies)|(?:[½¼¾]|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred|half|quarter)[-\s‐‑‒–—―]*(?:cents?|c|¢|penny|pennies)|(?:small|large)[-\s‐‑‒–—―]+cent|penny|cent)(?![a-z0-9]|[.,]\d)/i;

/** Independent observed title values; callers retain contradictory witnesses. */
export function usCoinCentTitleValues(title: unknown, country: unknown): string[] {
  if (!isUsCoinDenominationCountry(country)) return [];
  const pattern = new RegExp(US_COIN_CENT_TITLE_PATTERN.source, 'gi');
  return [...String(title ?? '').matchAll(pattern)].map(match => match[1].trim());
}

/** Prefer an explicit amount to redundant bare denomination words for display. */
export function usCoinCentTitleValue(title: unknown, country: unknown): string {
  const values = usCoinCentTitleValues(title, country);
  return values.find(value => /^(?:\d|[½¼¾]|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|twenty\b|fifty\b|hundred\b|half\b|quarter\b)/i.test(value)) ?? values[0] ?? '';
}

const WRAPPERS = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata',
  'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
const denominationKey = (value: string) => /^(?:denomination|coindenomination)$/.test(key(value));

/**
 * Cent-only conflict witnesses, not a replacement provider projection. Read
 * known wrappers independently so a preferred display value cannot erase a
 * contrary raw fact. Bounds mirror the existing structured metadata reader.
 */
export function coinDenominationObservations(listing: unknown): string[] {
  const values: string[] = [], seen = new WeakSet<object>();
  let remaining = 2048;
  const add = (value: unknown) => {
    for (const child of Array.isArray(value) ? value.slice(0, 256) : [value]) {
      const text = meaningfulMetadataText(child);
      if (text && !values.includes(text)) values.push(text);
    }
  };
  function visit(value: unknown, depth: number): void {
    if (depth > 6 || remaining-- <= 0) return;
    if (typeof value === 'string') {
      if (value.length > 200000 || !/^\s*[\[{]/.test(value)) return;
      try { visit(JSON.parse(value), depth + 1); } catch { /* malformed wrapper is not evidence */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const child of value.slice(0, 256)) visit(child, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    const label = readMetadataValue(record, ['name', 'key', 'label', 'propertyName']);
    const entries = Object.entries(record).slice(0, 512);
    if (denominationKey(label)) {
      for (const [name, child] of entries) if (/^(?:value|values|propertyvalue)$/.test(key(name))) add(child);
    }
    for (const [name, child] of entries) {
      if (denominationKey(name)) add(/^other$/i.test(String(child ?? '').trim()) ? readMetadataValue(record, [name]) : child);
      if (WRAPPERS.has(key(name))) visit(child, depth + 1);
    }
  }
  visit(listing, 0);
  return values;
}
