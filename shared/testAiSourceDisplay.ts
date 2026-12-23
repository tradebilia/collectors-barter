import { POKEMON_PRICE_TRACKER_QUERY_VERSION } from './testAiPokemonPriceTracker';

/** Reporting only: does not calculate or change legacy metrics, confidence or admission. */
export function sourceCurrentWindowLabel(kind: string): string {
  return kind === 'market_current' ? 'asking-price context' : 'current-window source candidates';
}
export function sourceRecordBucketLabel(bucket: string, kind?: string): string {
  return bucket === 'current_value' ? (kind === 'market_current' ? 'Source-stage asking context' : 'Source-stage current window')
    : bucket === 'historical_trend' ? 'Historical source context' : bucket.replace(/_/g, ' ');
}
export type SourceMetricDisplay = {
  observationCount: number | null;
  verified: boolean;
  currency: string | null;
  basis: string | null;
  reason: string;
  avg: string;
  median: string;
  range: string;
};
/** Only actual complete metric members with explicit matching currency/basis
 * can justify an aggregate label. Anonymous arrays or guessed endpoint defaults
 * cannot. We format the existing metrics; no recalculation, FX or fee arithmetic.
 */
export function sourceMetricDisplay(metrics: any, members?: ReadonlyArray<Record<string, any>>): SourceMetricDisplay {
  const count = Number(metrics?.count);
  const observationCount = metrics?.count != null && Number.isSafeInteger(count) && count >= 0 ? count : null;
  const priced = (members ?? []).filter((row) => {
    const raw = row.price ?? row.soldPrice ?? row.salePrice ?? row.finalPrice ?? row.currentPrice;
    const amount = Number(typeof raw === 'object' ? raw?.value : raw);
    return Number.isFinite(amount) && amount > 0;
  });
  const currencies = priced.map((row) => {
    const raw = row.price ?? row.soldPrice ?? row.salePrice ?? row.finalPrice ?? row.currentPrice;
    return String(row.currency ?? row.soldCurrency ?? (typeof raw === 'object' ? raw?.currency : '') ?? '').trim().toUpperCase();
  });
  const bases = priced.map((row) => String(row.priceBasis ?? '').trim().toLowerCase());
  const currency = currencies[0] ?? null;
  const basis = bases[0] ?? null;
  const verified = Boolean(members && observationCount && priced.length === observationCount && currency && /^[A-Z]{3}$/.test(currency)
    && currencies.every((value) => value === currency) && basis && !['unknown', 'unspecified', 'unverified'].includes(basis)
    && bases.every((value) => value === basis));
  const format = (amount: unknown) => Number.isFinite(Number(amount)) ? `${currency} ${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'Not reported';
  return { observationCount, verified, currency: verified ? currency : null, basis: verified ? basis : null,
    reason: verified ? `${currency} · ${basis} as reported · source-stage context, not final pricing use; no FX or fee recomputation`
      : 'Currency/basis unresolved — aggregate not shown · unverified legacy source metrics; not final pricing use',
    avg: verified ? format(metrics?.avg) : 'Withheld', median: verified ? format(metrics?.median) : 'Withheld',
    range: verified ? `${format(metrics?.min)}–${format(metrics?.max)}` : 'Withheld' };
}
function measuredCount(value: any): number | null {
  return value != null && Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
}
/** One actual attempt channel; do not count duplicated metric/audit projections twice. */
export function sourceRetrievalRows(data: any): any[] {
  for (const channel of [data?.audit?.retrievalCoverage, data?.retrievalCoverage, data?.searchMetrics?.retrievalCoverage, data?.metrics?.retrievalCoverage]) {
    if (Array.isArray(channel) && channel.length) return channel;
  }
  return [];
}
export function sourceRetrievalCoverage(data: any) {
  const packet = data?.sourcePopulation ?? data;
  const query = packet?.queryCoverage;
  const audit = sourceRetrievalRows(data);
  const executed = audit.filter((row: any) => row.executed !== false);
  const failedQueryCount = measuredCount(query?.failedQueryCount) ?? (audit.length ? executed.filter((row: any) => row.status === 'error').length : null);
  const executedQueryCount = measuredCount(query?.executedQueryCount) ?? (audit.length ? executed.length : null);
  const partialRetrieval = Boolean(query?.hasIssues || (failedQueryCount ?? 0) > 0 || audit.some((row: any) => row.status === 'error' || (measuredCount(row.rejected) ?? 0) > 0 || (measuredCount(row.normalizationRejected) ?? 0) > 0 || (measuredCount(row.rejectionCounts?.normalization_failure) ?? 0) > 0) || data?.partialRetrieval || data?.partial || data?.status === 'error' || data?.error);
  const partial = partialRetrieval || data?.displayCoverage === 'partial'
    || ['provider_unavailable', 'completed_with_timeout'].includes(data?.visualFilter?.status);
  return { partial, partialRetrieval, failedQueryCount, executedQueryCount,
    note: query?.note ?? null,
    label: partialRetrieval ? 'partial/error retrieval' : query?.measured || audit.length ? 'measured retrieval' : 'unmeasured retrieval' };
}

function cardsightObservationAliases(row: any): string[] {
  if (row?.sourceId !== 'cardsight_ai' && row?.sourceAdapter !== 'cardsight_ai') return [];
  const values = [row?.providerRecordId, row?.recordId, row?.listingId, row?.saleId, row?.id,
    row?.raw?.providerRecordId, row?.raw?.recordId, row?.raw?.listingId, row?.raw?.id,
    row?.url, row?.link].filter((value) => typeof value === 'string' && value.trim() || typeof value === 'number' && Number.isFinite(value));
  return [...new Set(values.map((value) => {
    const normalized = String(value).trim().replace(/\/$/, '').toLowerCase();
    return /^https?:\/\//.test(normalized) ? `url:${normalized}` : `id:${normalized}`;
  }))];
}

function cardsightProjectionStrength(row: any): number {
  return (row?.sourceEndpoint === 'pricing' ? 8 : 0)
    + (String(row?.listingType ?? '').toLowerCase() === 'auction' ? 4 : 0)
    + (row?.completed === true || row?.saleStatus === 'completed' ? 4 : 0)
    + (row?.provenance?.payloadHash ? 1 : 0);
}

function cardsightOccurrence(row: any): string | null {
  return row?.metadataOriginOccurrenceKey ?? row?.metadataRanking?.originOccurrenceKey
    ?? row?.metadataRanking?.occurrenceKey ?? row?.candidateDisplayOccurrenceKey ?? row?.displayCorrelation?.occurrenceKey ?? null;
}
function cardsightObservedImages(row: any): string[] {
  return [...new Set([row?.imageUrl, row?.thumbnailUrl, row?.image_url, row?.thumbnail_url, ...(Array.isArray(row?.imageUrls) ? row.imageUrls : [])]
    .filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).map((value) => value.trim()))].sort();
}
function sameCardsightObservation(left: any, right: any): boolean {
  for (const field of ['observationId', 'providerRecordId', 'recordId', 'listingId', 'saleId', 'id']) {
    if (left?.[field] && right?.[field] && left[field] !== right[field]) return false;
  }
  const leftOccurrence = cardsightOccurrence(left), rightOccurrence = cardsightOccurrence(right);
  if (leftOccurrence && rightOccurrence && leftOccurrence !== rightOccurrence) return false;
  const leftImages = cardsightObservedImages(left), rightImages = cardsightObservedImages(right);
  return !leftImages.length || !rightImages.length || JSON.stringify(leftImages) === JSON.stringify(rightImages);
}
const cardsightVisualFields = ['visualExecution', 'visualReviewStatus', 'visualReviewFinalDecision', 'visualReviewRationale',
  'visualReview', 'visualAudit', 'visualEvidence', 'visualDifferences', 'visualRequirement', 'evidenceDisposition', 'evidenceReasons'] as const;
function cardsightReviewOrder(row: any): number[] {
  const receipt = row?.visualExecution;
  const attempts = Array.isArray(receipt?.attempts) ? receipt.attempts : [];
  const usable = receipt?.version === 1 && receipt?.identity?.origin === 'visual'
    && ['completed', 'dispatched_inconclusive'].includes(receipt.state)
    && attempts.some((attempt: any) => attempt.outcome === 'usable_review' && attempt.candidateBinding !== 'not_recorded');
  return [receipt?.version === 1 && attempts.length > 0 ? 1 : 0, receipt?.version === 1 ? 1 : 0,
    attempts.reduce((max: number, attempt: any) => Math.max(max, Number(attempt.ordinal) || 0), 0),
    attempts.filter((attempt: any) => attempt.outcome !== 'started').length, usable ? 1 : 0];
}
function cardsightDecidingProjection(first: any, second: any): any {
  const left = cardsightReviewOrder(first), right = cardsightReviewOrder(second);
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return left[index] > right[index] ? first : second;
  }
  // Equal receipts keep producer order; Match has no special strength.
  return first;
}

/** Economic projection and image enrichment never choose visual outcomes. */
function mergeCardsightProviderProjection(preferred: any, supplemental: any, deciding: any): any {
  const merged = { ...supplemental, ...preferred };
  for (const key of cardsightVisualFields) {
    if (key in deciding) merged[key] = deciding[key];
    else delete merged[key];
  }
  const firstValue = (...values: unknown[]) => values.find((value) => value !== null && value !== undefined && value !== '') ?? null;
  for (const key of ['imageUrl', 'thumbnailUrl', 'image_url', 'thumbnail_url', 'imageRetrieval', 'imageAvailability']) {
    const value = firstValue(preferred?.[key], supplemental?.[key]);
    if (value !== null) merged[key] = value;
  }
  const imageUrls = [...new Set([
    ...(Array.isArray(supplemental?.imageUrls) ? supplemental.imageUrls : []),
    ...(Array.isArray(preferred?.imageUrls) ? preferred.imageUrls : []),
    ...[preferred?.imageUrl, supplemental?.imageUrl].filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
  ])];
  if (imageUrls.length) merged.imageUrls = imageUrls;
  return merged;
}

/** Join only explicit Cardsight provider identity; title/price/date are not identity. */
export function dedupeCardsightProviderRows(rows: any[]): any[] {
  const byAlias = new Map<string, Set<number>>();
  const output: any[] = [];
  for (const row of rows) {
    const aliases = cardsightObservationAliases(row);
    if (!aliases.length) { output.push(row); continue; }
    const indices = [...new Set(aliases.flatMap((alias) => [...(byAlias.get(alias) ?? [])]))];
    const compatible = indices.filter((index) => sameCardsightObservation(output[index], row));
    const previousIndex = compatible.length === 1 ? compatible[0] : undefined;
    if (previousIndex === undefined) {
      const index = output.length;
      output.push(row);
      aliases.forEach((alias) => byAlias.set(alias, new Set([...(byAlias.get(alias) ?? []), index])));
      continue;
    }
    const previous = output[previousIndex];
    // Stable input order breaks ties, independent of endpoint/decision positivity.
    const deciding = cardsightDecidingProjection(previous, row);
    const preferred = cardsightProjectionStrength(row) > cardsightProjectionStrength(previous) ? row : previous;
    const merged = mergeCardsightProviderProjection(preferred, preferred === row ? previous : row, deciding);
    output[previousIndex] = merged;
    aliases.forEach((alias) => byAlias.set(alias, new Set([...(byAlias.get(alias) ?? []), previousIndex])));
  }
  return output;
}

export function removeOverlappingCardsightProviderRows(authoritative: any[], rows: any[]): any[] {
  return rows.filter((row) => {
    const aliases = new Set(cardsightObservationAliases(row));
    const overlapping = authoritative.filter((other) => sameCardsightObservation(row, other)
      && cardsightObservationAliases(other).some((alias) => aliases.has(alias)));
    return overlapping.length !== 1;
  });
}

/** Prefer the actual mapped source projections for display. The diagnostic tag
 * identifies a projection, never identity or price authority. Legacy ordering
 * is unchanged, and complementary raw metadata remains in the existing merge.
 */
export function sourceVisualDisplayGroups(data: any): any[][] {
  const array = (value: unknown): any[] => Array.isArray(value) ? value : [];
  const legacy = [array(data?.visualReviewListings), array(data?.listings), array(data?.sales),
    array(data?.visualFilter?.contextListings), array(data?.data?.items)];
  const sales = dedupeCardsightProviderRows(array(data?.sales));
  const context = dedupeCardsightProviderRows(array(data?.context));
  const supplements = [...context, ...legacy.flat()];
  const mappedSales = dedupeCardsightProviderRows([...sales, ...supplements.filter((row) => removeOverlappingCardsightProviderRows(sales, [row]).length === 0)]);
  const mappedContext = removeOverlappingCardsightProviderRows(mappedSales, context);
  const mapped = [mappedSales, mappedContext];
  const cardsightMapped = [...mappedSales, ...mappedContext].some((row) => row?.sourceId === 'cardsight_ai' || row?.sourceAdapter === 'cardsight_ai');
  const filteredLegacy = cardsightMapped
    ? legacy.map((group) => removeOverlappingCardsightProviderRows(mappedSales, group))
    : legacy;
  return cardsightMapped || mapped.some((group) => group.some((row) => row?.sourceEconomics?.policy === 'stage6-named-source-mapping-v1'))
    ? [...mapped, ...filteredLegacy] : filteredLegacy;
}

/** Preserve the existing Goldin source-stage completed/eligible predicate, but
 * read the mapped source rows rather than an older pre-mapping visual copy.
 * This never creates final identity approval, adds context to intake or refills
 * transport slots. The final server still verifies every submitted fact.
 */
export function sourceReviewedGoldinSales(data: any): any[] {
  const sales = Array.isArray(data?.sales) ? data.sales : [];
  const context = Array.isArray(data?.context) ? data.context : [];
  const mapped = [...sales, ...context];
  const hasMapping = mapped.some((row) => row?.sourceEconomics?.policy === 'stage6-named-source-mapping-v1');
  const reviewed = hasMapping ? mapped : [
    ...(Array.isArray(data?.visualFilter?.listings) ? data.visualFilter.listings : []),
    ...(Array.isArray(data?.visualFilter?.contextListings) ? data.visualFilter.contextListings : []),
  ];
  return reviewed.filter((record) => record.completed === true && record.evidenceDisposition === 'valuation_eligible');
}

const SOURCE_DISPATCH_OVERFLOW_MESSAGE = 'The source request was not sent because it exceeded the client request-size limit. Refresh this development page and retry the source search.';

/** Only expose bounded, known-safe transport wording; never serialize an error object. */
export function sourceRequestSafeErrorMessage(error: unknown): string | null {
  const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'message') : undefined;
  const text = typeof error === 'string' ? error : descriptor && 'value' in descriptor && typeof descriptor.value === 'string'
    ? descriptor.value : '';
  return /input is too big for a single dispatch/i.test(text) ? SOURCE_DISPATCH_OVERFLOW_MESSAGE : null;
}

/** Error objects are not displayed or serialized; retain known rows and label the
 * transport failure. An equivalent successful query keeps the original object.
 */
export function sourceRequestDisplayData<T>(data: T | undefined, requestFailed: boolean, error?: unknown): T | undefined {
  if (!requestFailed) return data;
  const safeError = sourceRequestSafeErrorMessage(error) ?? 'Source request failed before a complete response; known returned rows are retained, and missing counts remain unmeasured.';
  return { ...(data && typeof data === 'object' ? data : { listings: [], sales: [], context: [] }), error: safeError, partial: true } as T;
}

export function sourceRetainedDisplayGroups(data: any): any[][] {
  const mappedRows = [...(Array.isArray(data?.sales) ? data.sales : []), ...(Array.isArray(data?.context) ? data.context : [])];
  const hasNamedMapping = mappedRows.some((row) => row?.sourceEconomics?.policy === 'stage6-named-source-mapping-v1');
  return [data?.audit?.ledger, data?.listings, data?.retainedListings, data?.preVisionExcludedListings,
    ...(hasNamedMapping ? [] : [data?.visualFilter?.contextListings]), data?.context]
    .map((group) => Array.isArray(group) ? group : []);
}

/** A reporting status only; partial retrieval does not discard valid observations
 * or establish completion, image identity, guide trust or final price authority.
 */
export function sourceEvidenceStatus(data: any): 'success' | 'partial' | 'not_found' | 'error' | 'idle' {
  if (!data) return 'idle';
  if (sourceRetrievalCoverage(data).partialRetrieval || data.status === 'partial') {
    if (data.request?.lookupVersion === POKEMON_PRICE_TRACKER_QUERY_VERSION && data.selected?.card) return 'partial';
    const knownRows = [...sourceRetainedDisplayGroups(data), data?.sales ?? [], data?.data?.items ?? [], data?.data?.auctions ?? []];
    return knownRows.some((group) => Array.isArray(group) && group.length > 0) || data.data ? 'partial' : 'error';
  }
  if (data.status === 'error' || data.error) return 'error';
  if (data.status === 'not_found' || data.status === 'review_required') return 'not_found';
  return 'success';
}
export function sourceEvidenceMessage(data: any): string | null {
  if (typeof data?.error === 'string' && data.error.trim()) return data.error;
  if (sourceRetrievalCoverage(data).partialRetrieval || data?.status === 'partial') {
    return 'Partial/error retrieval; known source observations are retained. See actual attempt outcomes; unreadable responses are not zero matches.';
  }
  return null;
}

export function sourceRetainedEmptyMessage(data: any, retainedCount: number, marketplace: string): string {
  if (retainedCount > 0) return `No candidates entered the main list; ${retainedCount} known retained ${marketplace} candidates remain in the ranked master list with their reasons.`;
  if (sourceRetrievalCoverage(data).partialRetrieval) return 'No usable retained candidates are available; failed or unreadable attempts do not establish zero marketplace matches.';
  const attempts = sourceRetrievalRows(data).filter((row) => row.executed !== false);
  if (attempts.length && attempts.every((row) => row.outcome === 'not_found')) return `No completed ${marketplace} records found in the executed searches.`;
  return 'No retained candidates are available; marketplace result coverage is unmeasured.';
}
