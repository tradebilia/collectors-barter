import {
  collectOriginalMetadataObservations,
  readMetadataValue,
  type OriginalMetadataObservation,
} from './testAiMetadataValues';

const normalizeKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
// Keep the generic ledger's priorities; raw is an additional original transport
// channel in the Sports Card resolver, not a projection with a new priority.
const WRAPPER_PRIORITIES = new Map([
  'normalizedStructuredMetadata', 'structuredMetadata', 'soldCompsMetadata',
  'fullItemDetails', 'itemDetails', 'item_details', 'details', 'itemSpecifics',
  'item_specifics', 'localizedAspects', 'specifics', 'aspects', 'metadata', 'rawMetadata',
].map((name, index) => [normalizeKey(name), index + 1] as const));
WRAPPER_PRIORITIES.set('raw', 0);
const NAME_KEYS = ['name', 'key', 'label', 'propertyName'] as const;
const VALUE_KEYS = new Set(['value', 'values', 'propertyvalue']);
const MAX_DEPTH = 6;
const MAX_NODES = 2048;
const MAX_ENTRIES = 512;
const MAX_ARRAY = 256;
const MAX_JSON_LENGTH = 200000;
const childPath = (parent: string, key: string) => parent ? `${parent}.${key}` : key;

/**
 * Supplemental original facts only: the generic ledger still owns direct fields.
 * Isolating each named value prevents its first-value-key shortcut from hiding
 * another original claim. No comparison, score, approval or arbitrary-object
 * channels are traversed, and nothing is written back to the input.
 */
export function collectSportsCardNamedOriginals(input: unknown): {
  observations: OriginalMetadataObservation[];
  truncated: boolean;
  malformed: boolean;
} {
  const observations: OriginalMetadataObservation[] = [];
  const ancestors = new WeakSet<object>();
  let remaining = MAX_NODES;
  let truncated = false;
  let malformed = false;

  function consume(): boolean {
    if (remaining <= 0) { truncated = true; return false; }
    remaining--;
    return true;
  }

  function collectScalar(name: string, valueKey: string, raw: unknown, path: string, priority: number, index?: number): void {
    if (!consume()) return;
    if (raw !== null && raw !== undefined && !['string', 'number', 'boolean'].includes(typeof raw)) {
      malformed = true;
      return;
    }
    if (typeof raw === 'number' && !Number.isFinite(raw)) { malformed = true; return; }
    // Keep readable originals intact; a long deciding string is still unsafe to
    // resolve, matching the shared resolver's unsupported-value barrier.
    if (typeof raw === 'string' && raw.length > 4096) malformed = true;
    const isolated = collectOriginalMetadataObservations({ name, [valueKey]: raw });
    truncated ||= isolated.truncated;
    for (const observation of isolated.observations) {
      observations.push({
        ...observation,
        physicalPath: index === undefined ? path : `${path}[${index}]`,
        ...(index === undefined ? {} : { arrayIndex: index, arrayPath: path }),
        wrapperPriority: priority + observation.wrapperPriority,
      });
    }
  }

  function collectValue(name: string, valueKey: string, raw: unknown, path: string, priority: number): void {
    if (!Array.isArray(raw)) {
      collectScalar(name, valueKey, raw, path, priority);
      return;
    }
    if (!consume()) return;
    if (raw.length > MAX_ARRAY) truncated = true;
    const limit = Math.min(raw.length, MAX_ARRAY);
    for (let index = 0; index < limit; index++) {
      if (remaining <= 0) { truncated = true; break; }
      if (!Object.prototype.hasOwnProperty.call(raw, index)) continue;
      // Nested arrays and objects are unsupported, not text and not another
      // original wrapper. Preserve the physical index of each readable sibling.
      collectScalar(name, valueKey, raw[index], path, priority, index);
    }
  }

  function visit(raw: unknown, depth: number, path: string, priority: number): void {
    if (depth > MAX_DEPTH) { truncated = true; return; }
    if (!consume()) return;
    if (typeof raw === 'string') {
      if (!raw.trim()) return;
      if (raw.length > MAX_JSON_LENGTH) { truncated = true; return; }
      try { visit(JSON.parse(raw), depth + 1, path, priority); }
      catch { malformed = true; }
      return;
    }
    if (raw === null || raw === undefined) return;
    if (typeof raw !== 'object') { malformed = true; return; }
    if (ancestors.has(raw)) { truncated = true; return; }
    ancestors.add(raw);
    try {
      if (Array.isArray(raw)) {
        if (raw.length > MAX_ARRAY) truncated = true;
        for (let index = 0; index < Math.min(raw.length, MAX_ARRAY); index++) {
          if (remaining <= 0) { truncated = true; break; }
          if (!Object.prototype.hasOwnProperty.call(raw, index)) continue;
          visit(raw[index], depth + 1, `${path}[${index}]`, priority);
        }
        return;
      }
      const entries: [string, unknown][] = [];
      // Stop before reading an out-of-budget entry instead of projecting the
      // entire object or accidentally invoking unrelated DTO accessors.
      let count = 0;
      for (const name in raw) {
        if (!Object.prototype.hasOwnProperty.call(raw, name)) continue;
        if (count++ >= MAX_ENTRIES) { truncated = true; break; }
        const normalized = normalizeKey(name);
        if (!WRAPPER_PRIORITIES.has(normalized) && !VALUE_KEYS.has(normalized)
          && !NAME_KEYS.some(key => normalizeKey(key) === normalized)) continue;
        const descriptor = Object.getOwnPropertyDescriptor(raw, name);
        if (!descriptor || !('value' in descriptor)) { malformed = true; continue; }
        entries.push([name, descriptor.value]);
      }
      const record: Record<string, unknown> = Object.create(null);
      for (const [name, value] of entries) record[name] = value;
      const namedField = readMetadataValue(record, NAME_KEYS);
      // Let the generic collector decide which labels are original identity,
      // including its exclusions for title/score/approval/transport labels.
      const admitted = namedField && collectOriginalMetadataObservations({ name: namedField, value: undefined }).observations.length > 0;
      if (admitted) {
        for (const [name, value] of entries) {
          if (!VALUE_KEYS.has(normalizeKey(name))) continue;
          if (remaining <= 0) { truncated = true; break; }
          collectValue(namedField, name, value, childPath(path, name), priority);
        }
      }
      for (const [name, value] of entries) {
        const wrapperPriority = WRAPPER_PRIORITIES.get(normalizeKey(name));
        if (wrapperPriority === undefined) continue;
        if (remaining <= 0) { truncated = true; break; }
        visit(value, depth + 1, childPath(path, name), priority + wrapperPriority);
      }
    } finally { ancestors.delete(raw); }
  }

  visit(input, 0, '', 0);
  return { observations, truncated, malformed };
}
