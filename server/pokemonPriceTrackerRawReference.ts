import type { PokemonPriceTrackerLookupInput } from './pokemonPriceTracker';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { comparePokemonMetadataField, pokemonSemanticMetadataConflicts } from '../shared/testAiPokemonSemanticIdentity';

/** Catalog display only. No sales, counts, dates, anchors or pricing authority. */
export type PokemonPriceTrackerRawReference = {
  status: 'available';
  eligibility: 'explicitly_ungraded';
  scope: 'raw_catalog_reference';
  currency: 'USD';
  marketPrice?: number;
  lowestListedPrice?: number;
  printing?: string;
  condition?: string;
};

type RecordValue = Record<string, unknown>;
type Fact = { field: string; value: unknown };
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/^custom/, '');
const wrappers = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata', 'fullitemdetails',
  'itemdetails', 'details', 'itemspecifics', 'localizedaspects', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
const states = new Set(['isgraded', 'graded', 'gradingstatus', 'gradingstate']);
const grades = new Set(['grade', 'numericgrade', 'finalgrade', 'professionalgrade']);
const graders = new Set(['certificationcompany', 'gradingcompany', 'grader', 'professionalgrader']);
const titles = new Set(['title', 'itemtitle', 'listingtitle', 'productname', 'name']);
const printingFields = new Set(['finish', 'finishvariant', 'holotype', 'printing', 'variant', 'variation', 'parallel', 'parallelvariation', 'edition', 'editionera']);
const record = (value: unknown): RecordValue | null => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null;
const positivePrice = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const unknown = /^(?:unknown|other|n\s*\/?\s*a|not applicable|not (?:available|provided|specified)|none|null|undefined|unspecified|unavailable|missing|unreadable|[-–—?]+)$/i;
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const present = (value: unknown) => value !== null && value !== undefined && value !== '';
const boundedText = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
const knownText = (value: unknown) => boundedText(value) && !unknown.test(text(value));

/** Retain aliases and every named carrier sibling; malformed/unvisited originals hold. */
function originalFacts(input: unknown): { facts: Fact[]; invalid: boolean } {
  const facts: Fact[] = [];
  const ancestors = new WeakSet<object>();
  let remaining = 2048, invalid = false;
  const relevant = (field: string) => states.has(field) || grades.has(field) || graders.has(field)
    || titles.has(field) || printingFields.has(field) || field === 'condition';
  function add(field: string, value: unknown) {
    if (!relevant(field)) return;
    if (remaining-- <= 0) { invalid = true; return; }
    if (Array.isArray(value)) {
      if (value.length > 256) invalid = true;
      value.slice(0, 256).forEach(child => add(field, child));
    } else {
      if (value && typeof value === 'object' || typeof value === 'number' && !Number.isFinite(value)
        || typeof value === 'string' && value.length > (titles.has(field) ? 4096 : 256)) invalid = true;
      facts.push({ field, value });
    }
  }
  function visit(value: unknown, depth: number) {
    if (remaining-- <= 0 || depth > 6) { invalid = true; return; }
    if (typeof value === 'string') {
      if (!value.trim()) return;
      if (value.length > 200000) { invalid = true; return; }
      try { const parsed = JSON.parse(value); if (!record(parsed) && !Array.isArray(parsed)) invalid = true; else visit(parsed, depth + 1); }
      catch { invalid = true; }
      return;
    }
    if (!value || typeof value !== 'object') { if (present(value)) invalid = true; return; }
    if (ancestors.has(value)) { invalid = true; return; }
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 256) invalid = true;
        value.slice(0, 256).forEach(child => visit(child, depth + 1)); return;
      }
      const entries = Object.entries(value);
      if (entries.length > 512) invalid = true;
      const bounded = entries.slice(0, 512);
      const named = bounded.filter(([field, child]) => ['name', 'key', 'label', 'propertyname'].includes(key(field)) && typeof child === 'string');
      const siblings = bounded.filter(([field]) => ['value', 'values', 'propertyvalue'].includes(key(field)));
      const namedCarrier = named.length > 0 && siblings.length > 0;
      if (namedCarrier) {
        for (const [, descriptor] of named) for (const [, child] of siblings) add(key(descriptor as string), child);
      }
      for (const [field, child] of bounded) {
        const normalized = key(field);
        // Carrier plumbing is not a listing title. Every unrelated direct or
        // wrapper original still participates in the same bounded traversal.
        if (namedCarrier && ['name', 'key', 'label', 'propertyname', 'value', 'values', 'propertyvalue'].includes(normalized)) continue;
        if (wrappers.has(normalized)) { if (present(child)) visit(child, depth + 1); }
        else add(normalized, child);
      }
    } finally { ancestors.delete(value); }
  }
  visit(input, 0);
  return { facts, invalid };
}

function explicitlyRaw(facts: Fact[]): boolean {
  let raw = false;
  for (const { field, value } of facts) {
    if (!present(value)) continue;
    if (titles.has(field)) {
      if (typeof value !== 'string') return false;
      // Uncertain/unknown grading wording never becomes raw evidence; retained
      // grader mentions also prevent missing grade coverage falling back to raw.
      if (/\b(?:PSA|AFA|CGC|CBCS|BGS|BVG|BCCG|SGC|TAG|PCGS|NGC|WATA|VGA|HGA|CSG|ISA|GMA|PSE|ASG|PMG|ICG|ANACS)\b/i.test(value)
        || /\b(?:grade|graded|grading|score|rating)\s*(?:(?:is|of)\s*)?[:=-]?\s*(?:unknown|unreadable|unspecified|unavailable|missing|n\s*\/\s*a|\?|\d)/i.test(value)
        || /\b(?:maybe|possibly|possible|potentially)\s+(?:raw|ungraded|graded)\b/i.test(value)
        || /\b(?:not|no|never|non|without)[-\s]+(?:(?:a|an|is|yet|professionally|being|been)[-\s]+)*(?:raw|ungraded)\b/i.test(value)
        || /\b(?:raw|ungraded|graded)\s*(?:\?|(?:style|like|candidate|ready|possible|maybe)\b)/i.test(value)) return false;
      const assessment = determineExplicitGradingState({}, { category: 'pokemon', title: value });
      if (assessment.truncated || assessment.state === 'graded' || assessment.state === 'conflicted') return false;
      raw ||= assessment.state === 'raw';
    } else if (states.has(field)) {
      const assessment = determineExplicitGradingState({ isGraded: value }, { category: 'pokemon', title: '' });
      if (assessment.state !== 'raw' || assessment.truncated) return false;
      raw = true;
    } else if (grades.has(field)) {
      // Zero is a storage sentinel, never affirmative raw evidence.
      if (!(value === 0 || typeof value === 'string' && /^0(?:\.0+)?$/.test(value.trim()))) return false;
    } else if (graders.has(field)) {
      // Any nonempty company original, including Unknown/custom, is unresolved
      // or graded evidence rather than permission to silently erase the alias.
      return false;
    }
  }
  return raw;
}

function conditionValue(value: string): string {
  const normalized = value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const aliases: Record<string, string> = { nm: 'near mint', lp: 'lightly played', mp: 'moderately played', hp: 'heavily played', dmg: 'damaged' };
  return aliases[normalized] ?? normalized;
}
function compatibleFacts(facts: Fact[], field: 'printing' | 'condition'): boolean {
  const values = facts.filter(f => (field === 'printing' ? printingFields.has(f.field) : f.field === 'condition') && knownText(f.value));
  for (let i = 0; i < values.length; i++) for (const other of values.slice(i + 1)) {
    const current = values[i];
    // The shared edition owner recognizes series, mechanics and actual edition/
    // foil dimensions. Do not reinterpret a declared series as an unknown finish;
    // mixed or opposing edition/printing facts still use its conflict checks.
    const comparisonField = field === 'condition' ? 'condition'
      : [current.field, other.field].some(value => value === 'edition' || value === 'editionera') ? 'edition' : 'finish';
    if (comparePokemonMetadataField(comparisonField,
      field === 'condition' ? conditionValue(current.value as string) : current.value,
      field === 'condition' ? conditionValue(other.value as string) : other.value) === 'conflict') return false;
  }
  return true;
}

/**
 * Caller MUST invoke only after successful independent exact catalog/detail
 * verification. This helper qualifies target grading and provider prices only;
 * it does not grant identity, transport, sales, visual or signing authority.
 */
export function buildPokemonPriceTrackerRawReference(
  input: PokemonPriceTrackerLookupInput,
  detail: unknown,
): PokemonPriceTrackerRawReference | null {
  if (!record(input) || typeof input.category !== 'string' || input.category.trim().toLowerCase() !== 'pokemon') return null;
  const provider = record(detail), prices = record(provider?.prices);
  if (!provider || !prices) return null;
  if (present(input.itemDetails)) {
    if (typeof input.itemDetails !== 'string' || input.itemDetails.length > 200000) return null;
    try { if (!record(JSON.parse(input.itemDetails))) return null; } catch { return null; }
  }
  const target = originalFacts(input);
  if (target.invalid || !explicitlyRaw(target.facts)) return null;
  const observed = originalFacts(provider);
  if (observed.invalid) return null;
  // A present Unknown primary printing is retained as unresolved, not erased
  // into generic raw prices. Absent printing is permitted and never invented.
  if ('primaryPrinting' in prices && !knownText(prices.primaryPrinting)) return null;
  if ('condition' in prices && present(prices.condition) && !boundedText(prices.condition)) return null;
  const providerPrinting = knownText(prices.primaryPrinting) ? text(prices.primaryPrinting) : undefined;
  const providerCondition = knownText(prices.condition) ? text(prices.condition)
    : knownText(provider.condition) ? text(provider.condition) : undefined;
  const facts = [...target.facts, ...observed.facts,
    ...(providerPrinting ? [{ field: 'printing', value: providerPrinting }] : []),
    ...(providerCondition ? [{ field: 'condition', value: providerCondition }] : [])];
  if (!compatibleFacts(facts, 'printing') || !compatibleFacts(facts, 'condition')) return null;
  // Include original title foil/artwork/edition opposition without projecting
  // any target facts into provider printing, condition or prices.
  const conflicts = pokemonSemanticMetadataConflicts(input as unknown as RecordValue,
    { ...provider, finish: providerPrinting ?? provider.finish }, '');
  if (conflicts.some(conflict => ['finish', 'finishVariant', 'printing', 'edition', 'condition'].includes(conflict.field))) return null;
  for (const currency of [prices.currency, provider.currency]) if (present(currency) && currency !== 'USD') return null;
  const marketPrice = positivePrice(prices.market) ? prices.market : undefined;
  const lowestListedPrice = positivePrice(prices.low) ? prices.low : undefined;
  if (marketPrice === undefined && lowestListedPrice === undefined) return null;
  return { status: 'available', eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference', currency: 'USD',
    ...(marketPrice !== undefined ? { marketPrice } : {}),
    ...(lowestListedPrice !== undefined ? { lowestListedPrice } : {}),
    ...(providerPrinting ? { printing: providerPrinting } : {}),
    ...(providerCondition ? { condition: providerCondition } : {}) };
}
