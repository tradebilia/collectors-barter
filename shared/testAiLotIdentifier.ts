/**
 * Parsing-only text view: “Lot #88436” identifies an auction/listing record,
 * not its item count or product form. Mask the entire identifier so its digits
 * cannot become a quantity, catalog number, or second issue year in a lot gate.
 * Call before lossy punctuation normalization, and never persist this view in
 * raw titles, IDs, signed source facts, or structured quantity/form channels.
 * Separated multi-item wording remains available to every existing safeguard.
 */
export function withoutMarketplaceLotIdentifiers(value: unknown): string {
  // Underscores are separators, not identifier characters. Consume the
  // separator too so “Lot #4_bundle” retains a detectable standalone bundle.
  // Keep a nonnumeric sentinel between surviving words: deleting the span
  // must not manufacture “#582 cards” from “#582 Lot #4 cards”.
  return String(value ?? '').replace(/\blot\s*#\s*[a-z0-9]+(?:[-/.]\d+[a-z0-9]*)*_*/gi, ' marketplaceidentifier ');
}
