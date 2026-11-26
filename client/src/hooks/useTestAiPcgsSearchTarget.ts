import { useLayoutEffect, useState } from 'react';

/** Structural subset of a TanStack query result; status, not cached data or
 * success/error convenience flags, determines the terminal outcome. */
export type TestAiPcgsTargetQuery = {
  status: 'pending' | 'success' | 'error';
  fetchStatus: 'idle' | 'fetching' | 'paused';
  data?: unknown;
  isPending?: boolean;
  isFetching?: boolean;
  isPlaceholderData?: boolean;
};

export type TestAiPcgsSearchTarget<T> = {
  searchItem: T | null;
  waiting: boolean;
  fallback: boolean;
};

type PcgsItem = { category: string; gradingCompany?: string; certId?: string };
type Snapshot<T> = { scope: string; searchItem: T; fallback: boolean };

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

// Reject malformed primitives and absence markers, without interpreting a
// grade as valuation evidence or introducing a new grading policy.
function meaningfulText(value: unknown): boolean {
  return typeof value === 'string' && !!value.trim()
    && !/^(?:0|[-?]+|n\/?a|none|null|undefined|unknown|not\s+(?:available|applicable|graded)|\[object object\])$/i.test(value.trim());
}

function matchingCert(value: unknown, selectedCert: string): boolean {
  return (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
    && String(value).trim() === selectedCert;
}

function meaningfulGrade(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0;
  if (!meaningfulText(value)) return false;
  const text = (value as string).trim();
  if (/^[+-]?(?:nan|infinity)$/i.test(text)) return false;
  const numeric = Number(text);
  // Preserve existing grade descriptions; apply primitive numeric usability
  // consistently to numeric text without introducing a grading taxonomy.
  return Number.isNaN(numeric) || (Number.isFinite(numeric) && numeric > 0);
}

function usablePacket(value: unknown, selectedCert: string): boolean {
  const packet = record(value);
  const coin = record(packet?.data);
  if (packet?.status !== 'success' || !matchingCert(packet.certNumber, selectedCert) || !coin) return false;
  if (coin.certNo !== undefined && coin.certNo !== null && !matchingCert(coin.certNo, selectedCert)) return false;
  const usableYear = (typeof coin.year === 'string' || typeof coin.year === 'number')
    && /^\d{1,4}$/.test(String(coin.year).trim()) && Number(coin.year) > 0;
  // The unchanged builder prefers String(name). A supplied unusable name
  // must not borrow year/denomination validation and then override them.
  const absentName = coin.name == null || (typeof coin.name === 'string' && !coin.name.trim());
  const hasIdentity = absentName ? usableYear && meaningfulText(coin.denomination) : meaningfulText(coin.name);
  return hasIdentity && meaningfulGrade(coin.grade);
}

/** UI sequencing only: the caller builds the candidate with existing field
 * precedence and supplies a value-based selected-item/source/control scope.
 * Never include PCGS response data or effective-target identity in that scope.
 * The full SelectedItem DTO (including image/details/value) is copied once;
 * its fields are scalar. No inventory, provider, cache or authority is changed.
 */
export function useTestAiPcgsSearchTarget<T extends PcgsItem>(options: {
  item: T | null;
  candidateItem: T | null;
  scope: string;
  /** Any selected usable source, not just the visible PCGS source. */
  active: boolean;
  query: TestAiPcgsTargetQuery;
}): TestAiPcgsSearchTarget<T> {
  const { item, candidateItem, scope, active, query } = options;
  const [stored, setStored] = useState<Snapshot<T> | null>(null);
  const relevant = !!item && item.category === 'coins' && item.gradingCompany === 'PCGS' && !!item.certId;
  const enabled = relevant && active;
  const settled = (query.status === 'success' || query.status === 'error')
    && query.fetchStatus === 'idle' && !query.isPending && !query.isFetching && !query.isPlaceholderData;

  useLayoutEffect(() => {
    setStored((current) => {
      if (!enabled || !item) return null;
      // Once committed, background failures/refetches/late successes cannot
      // replace this run, even when the caller's candidate object changes.
      if (current?.scope === scope) return current;
      // Clear another scope even while unresolved, so A -> B -> A cannot
      // resurrect A's old snapshot. Exposure rejects the old scope below.
      if (!settled) return null;
      const fallback = query.status !== 'success' || !candidateItem
        || !usablePacket(query.data, item.certId!.trim());
      return { scope, searchItem: { ...(fallback ? item : candidateItem!) }, fallback };
    });
  }, [enabled, scope, settled, item, candidateItem, query.status, query.data]);

  if (!enabled) return { searchItem: candidateItem, waiting: false, fallback: false };
  if (stored?.scope === scope) return { searchItem: stored.searchItem, waiting: false, fallback: stored.fallback };
  // Includes the first render of a new scope, before the commit effect runs.
  return { searchItem: null, waiting: true, fallback: false };
}
