/** Inert retirement tombstones only: no registry entry, endpoint, or lookup. */
export function isRetiredTestAiSource(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const id = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return id === 'wikidata' || id === 'wikidata_metadata'
    || /^hipstamp_(?:sold|closed)(?:_|$)/.test(id);
}

/** Same source namespace shape used by the ranking/display occurrence ledger. */
function retiredOccurrenceNamespace(value: unknown): boolean {
  if (typeof value !== 'string' || !value.includes(':occ:')) return false;
  try { return isRetiredTestAiSource(decodeURIComponent(value.split(':')[0])); }
  catch { return false; }
}

/** Check known source bindings, never arbitrary listing IDs, titles, or debug. */
export function isRetiredTestAiObservation(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const ranking = row.metadataRanking as Record<string, unknown> | undefined;
  const display = row.displayCorrelation as Record<string, unknown> | undefined;
  return [row.sourceId, row.sourceAdapter, row.marketplace, row.originMarketplace, row.sourceLabel,
    ranking?.sourceId, display?.sourceId].some(isRetiredTestAiSource)
    || [row.metadataOriginOccurrenceKey, row.candidateDisplayOccurrenceKey, ranking?.originOccurrenceKey, ranking?.occurrenceKey,
      display?.occurrenceKey].some(retiredOccurrenceNamespace);
}

/** Old clients also transport summary-derived material flags separately. */
export function excludeRetiredTestAiIdentityGate<T extends {
  materialFlags?: string[]; materialReviewRequired?: boolean;
  sourceAlignmentStatus?: 'aligned' | 'conflicted' | 'unavailable';
}>(gate: T): T {
  const materialFlags = gate.materialFlags?.filter(flag => !containsRetiredTestAiSourceReference(flag));
  if (materialFlags?.length === gate.materialFlags?.length) return gate;
  return { ...gate, materialFlags,
    materialReviewRequired: materialFlags?.length ? gate.materialReviewRequired : false,
    sourceAlignmentStatus: !materialFlags?.length && gate.sourceAlignmentStatus === 'conflicted'
      ? 'unavailable' : gate.sourceAlignmentStatus };
}

/** Summary prose may name the retired source after a prefix such as “Source:”. */
export function containsRetiredTestAiSourceReference(value: unknown): boolean {
  return typeof value === 'string'
    && /(?:^|[^a-z0-9])(?:wikidata|hipstamp[^a-z0-9]+(?:sold|closed))(?=[^a-z0-9]|$)/i.test(value);
}
