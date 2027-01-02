import type { CandidateDisplayRow } from './testAiCandidateLedger';
import { formatCandidateDisplayPrice } from './testAiCandidateStatus';

/** Display-only exact-lot diagnostics, never a price fallback or admission rule. */
export function formatIconicCandidateDisplayPrice(row: CandidateDisplayRow): string {
  const price = formatCandidateDisplayPrice(row);
  if (price !== 'Price unavailable' || row.sourceId !== 'iconic_auctions') return price;
  const detail = row.iconicDetailDiagnostic;
  if (!detail || !row.lotId || String(detail.lotId) !== String(row.lotId)) return price;
  if (detail.status === 'skipped') {
    if (detail.outcome === 'detail_cap') return 'Detail not fetched—cap reached';
    if (detail.outcome === 'upstream_blocked_stop') return 'Detail not fetched—source blocked';
    if (detail.outcome === 'acquisition_timeout') return 'Detail not fetched—time limit reached';
    if (detail.outcome === 'not_signer_relevant') return 'Detail not fetched—not a relevant signed lot';
  }
  if (detail.status === 'error') {
    if (detail.httpStatus === 403 || detail.outcome === 'upstream_blocked') return 'Detail fetch blocked';
    if (detail.httpStatus === 429) return 'Detail fetch rate-limited';
    if (detail.outcome === 'request_timeout' || detail.outcome === 'network_or_timeout') return 'Detail fetch failed or timed out';
    return 'Detail fetch failed—price unverified';
  }
  if (detail.status === 'success' && (detail.outcome === 'incomplete_sale_facts' || detail.outcome === 'cached_incomplete_sale_facts')) {
    return 'Exact-lot price unverified';
  }
  return price;
}
