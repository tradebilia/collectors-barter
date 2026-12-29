import { collectOriginalMetadataObservations, meaningfulMetadataText } from './testAiMetadataValues';
import { assessPokemonOfferedProduct } from './testAiPokemonOfferedProduct';

export const POKEMON_PRODUCT_TYPE_ALIASES = ['productType', 'productConfiguration', 'format'] as const;
const labels = new Map([
  ['booster box', 'Booster Box'], ['booster pack', 'Booster Pack'], ['elite trainer box', 'Elite Trainer Box'],
  ['collection box', 'Collection Box'], ['blaster box', 'Blaster Box'], ['tin', 'Tin'],
  ['premium collection', 'Premium Collection'], ['build and battle box', 'Build & Battle Box'],
]);
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/&/g, ' and ')
  .replace(/[\s\u2010-\u2015_-]+/g, ' ').trim();
export function pokemonProductTypeValue(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 256) return null;
  const text = normalize(value).replace(/^build battle box$/, 'build and battle box');
  return labels.get(text) ?? null;
}
export function comparePokemonProductTypes(left: unknown, right: unknown): 'match' | 'different' | 'unknown' {
  const a = pokemonProductTypeValue(left), b = pokemonProductTypeValue(right);
  return !a || !b ? 'unknown' : a === b ? 'match' : 'different';
}
const formPattern = /\b(?:build[\s\u2010-\u2015_-]*(?:&|and)?[\s\u2010-\u2015_-]*battle[\s\u2010-\u2015_-]+box|booster[\s\u2010-\u2015_-]+box|booster[\s\u2010-\u2015_-]+pack|elite[\s\u2010-\u2015_-]+trainer[\s\u2010-\u2015_-]+box|collection[\s\u2010-\u2015_-]+box|blaster[\s\u2010-\u2015_-]+box|tin|premium[\s\u2010-\u2015_-]+collection)\b/gi;
/** Entirely candidate-owned and affirmative; a reference or packaging offer cannot supply form points. */
export function pokemonProductTypeTitleEvidence(title: unknown): { value: string | null; raw: string | null; unresolved: boolean } {
  if (typeof title !== 'string' || title.length > 4096) return { value: null, raw: null, unresolved: true };
  const matches = [...title.matchAll(formPattern)];
  // Named Collection Box/Premium Collection are product forms, not offered lots.
  // Remove only these complete recognized spans from the lot diagnostic view.
  const offerTitle = title.replace(/\b(?:collection[\s\u2010-\u2015_-]+box|premium[\s\u2010-\u2015_-]+collection)\b/gi, match => ' '.repeat(match.length));
  const offered = assessPokemonOfferedProduct({ title: offerTitle, category: 'pokemon' });
  if (offered.multiItem || offered.conflicted || offered.packagingOnly || offered.opened || offered.referenceOnly
    || offered.selector || offered.restrictedProduct || offered.truncated || offered.malformed
    || /\b(?:loose\s+(?:cards?|packs?)|mixed\s+(?:offer|lot)|unknown\s+product\s+type|(?:product\s+type|form)\s+(?:unknown|unverified))\b/i.test(title)) {
    return { value: null, raw: null, unresolved: matches.length > 0 };
  }
  const safe = matches.filter(match => {
    const start = match.index ?? 0, end = start + match[0].length;
    const before = title.slice(Math.max(0, start - 100), start).split(/[.;!\n]/).at(-1) ?? '';
    const after = title.slice(end, end + 100);
    return !/\b(?:not|no|without|maybe|possibly|perhaps|uncertain|unverified|unknown|from|inside|pulled\s+from|reference|example|empty|replacement)\b[^.;!\n]{0,80}$/i.test(before)
      && !/^[\s,:()\u2010-\u2015-]*(?:\?|(?:empty|packaging|wrapper|artwork|reference|style|protector|replacement|only|unknown|unverified|not\s+(?:included|offered))\b)/i.test(after);
  });
  const forms = new Set(safe.map(match => pokemonProductTypeValue(match[0])).filter(Boolean));
  // Pack wording alongside a named box/tin may describe its contents, never a second type award.
  if (forms.size > 1 && forms.has('Booster Pack') && [...forms].some(value => value === 'Tin' || value?.endsWith('Box'))) forms.delete('Booster Pack');
  if (safe.length !== matches.length || forms.size !== 1) return { value: null, raw: null, unresolved: matches.length > 0 };
  const value = [...forms][0]!, witness = safe.find(match => pokemonProductTypeValue(match[0]) === value)!;
  return { value, raw: witness[0], unresolved: false };
}

/** Retains supported original aliases, including opposing siblings and unknown/malformed declarations. */
export function assessPokemonProductType(input: unknown, title?: unknown) {
  const ledger = collectOriginalMetadataObservations(input);
  const wanted = new Set(POKEMON_PRODUCT_TYPE_ALIASES.map(key => key.toLowerCase()));
  const observations = ledger.observations.filter(o => wanted.has(o.normalizedLookupLabel));
  const meaningful = observations.filter(o => meaningfulMetadataText(o.rawScalar));
  let unresolved = ledger.truncated || meaningful.some(o => !pokemonProductTypeValue(o.rawScalar));
  // Unsupported object-valued form fields do not appear in the scalar ledger.
  // Inspect only the existing metadata carriers with strict finite bounds.
  const wrappers = new Set('normalizedstructuredmetadata structuredmetadata soldcompsmetadata fullitemdetails itemdetails details itemspecifics localizedaspects specifics aspects metadata rawmetadata raw originalprovidermetadata'.split(' '));
  const queue: Array<{ value: unknown; depth: number }> = [{ value: input, depth: 0 }];
  let count = 0;
  while (queue.length && count++ < 512) {
    const { value, depth } = queue.shift()!;
    if (depth > 12) { unresolved = true; continue; }
    if (Array.isArray(value)) { if (value.length > 128) unresolved = true; value.slice(0,128).forEach(value => queue.push({value,depth:depth+1})); continue; }
    if (!value || typeof value !== 'object') continue;
    for (const [key, raw] of Object.entries(value as Record<string, unknown>).slice(0,128)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (wanted.has(normalized) && raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const supported = Object.keys(raw).every(k => ['value','values','propertyValue'].includes(k));
        if (!supported) unresolved = true;
      }
      if (wrappers.has(normalized) || wanted.has(normalized)) {
        if (typeof raw === 'string' && /^\s*[\[{]/.test(raw)) {
          try { queue.push({value:JSON.parse(raw),depth:depth+1}); } catch { unresolved = true; }
        } else queue.push({value:raw,depth:depth+1});
      }
    }
  }
  if (queue.length) unresolved = true;
  const titleEvidence = title === undefined ? { value: null, raw: null, unresolved: false } : pokemonProductTypeTitleEvidence(title);
  const values = [...meaningful.map(o => pokemonProductTypeValue(o.rawScalar)), titleEvidence.value].filter((v): v is string => Boolean(v));
  const conflicted = new Set(values).size > 1;
  unresolved ||= titleEvidence.unresolved;
  return { observations: meaningful, titleEvidence, conflicted, unresolved,
    value: conflicted || unresolved ? null : values[0] ?? null,
    witness: conflicted || unresolved ? null : meaningful.find(o => pokemonProductTypeValue(o.rawScalar)) ?? null };
}
