import type { ComicConnectLookupResult, ComicConnectSale } from './comicConnectMarketData';
import type { ComparableTarget, MarketSale } from './testAiComparableEngine';
import { buildVisualTargetMetadata, filterVisualSourceCandidates, type VisualSourceReview, type VisualSourceCandidate } from './testAiVisualSourceFilter';
import { mapNamedSourceEconomics } from './testAiSourceEconomics';
import { createServerFinalIdentityApproval, sealCanonicalObservation } from './testAiCanonicalObservation';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { prepareComicConnectDescriptionEvidence } from './comicConnectDescriptionEvidence';

export const COMICCONNECT_QUERY_VERSION = 'comicconnect-native-v2-no-title-year';

/** The archive's combined grade label is not a scalar numerical grade. Keep it
 * intact for audit, and resolve only a complete recognized ordinary label. */
export function prepareComicConnectComparison(row: ComicConnectSale): ComicConnectSale & MarketSale & VisualSourceCandidate & { reportedGrade: string | null; gradingCompany?: string; publisher?: string } {
  const label = row.grade?.trim() ?? '';
  const parsed = label.match(/^(?:(Marvel|DC|Image|Dark Horse|IDW|Archie|Valiant|Dell|Gold Key)\s+)?(CGC|CBCS|PGX)\s+(?:(PR|FR|AG|G|G\/VG|VG|VG\/FN|FN|FN\/VF|VF|VF\/NM|NM-|NM|NM\+|NM\/M|MINT|GEM MINT)\s*:\s*)?(0\.5|[1-9](?:\.\d)?|10(?:\.0)?)$/i);
  const descriptionEvidence = prepareComicConnectDescriptionEvidence(row);
  return {
    ...row,
    ...descriptionEvidence,
    reportedGrade: row.grade,
    ...(parsed ? { grade: parsed[4], gradingCompany: parsed[2].toUpperCase(),
      ...(parsed[1] ? { publisher: parsed[1] } : {}) } : {}),
    // Missing photos must never acquire the nonvisual compatibility exception.
    visualRequirement: 'required' as const,
    // This is the adapter's provisional source partition, not final authority.
    // Native holds may restrict it; only the later genuine visual signer approves.
    evidenceDisposition: row.completed && row.identityMatched && row.valuationEligible
      && descriptionEvidence.valuationEligible !== false
      ? 'valuation_eligible' as const : 'context_only' as const,
    ...(!row.completed || !row.identityMatched ? { evidenceDisposition: 'context_only' as const,
      valuationEligible: false, evidenceReasons: [...(descriptionEvidence.evidenceReasons ?? []),
        row.exclusionReason ?? 'ComicConnect source identity or completion is unresolved.'] } : {}),
  };
}

function sealComicConnectReview(row: ComicConnectSale & MarketSale & VisualSourceCandidate, context: {
  target: ComparableTarget; targetMetadata: string; targetImageReference?: string; query: string;
}, partition: 'sales' | 'context') {
  const acquiredAt = new Date();
  const sale = mapNamedSourceEconomics('comicconnect', row, { partition });
  const audit = sale.visualAudit as VisualSourceReview['visualAudit'];
  const confidence = audit?.finalPass === 'high_resolution_retry' ? audit.retryConfidence : audit?.initialConfidence;
  const review: VisualSourceReview = {
    candidateIndex: 0, finalDecision: candidateVisualFinalDecision(sale),
    verdict: sale.visualReviewStatus === 'match' ? 'match' : sale.visualReviewStatus === 'mismatch' ? 'mismatch' : 'unreadable',
    confidence: confidence === 'high' || confidence === 'medium' ? confidence : 'low',
    rationale: String(sale.visualReviewRationale ?? ''), visualAudit: audit,
    visualEvidence: sale.visualEvidence as VisualSourceReview['visualEvidence'],
    visualDifferences: sale.visualDifferences as VisualSourceReview['visualDifferences'],
  };
  const failures: string[] = [];
  const approval = partition === 'sales' && audit && context.targetImageReference
    && sale.evidenceDisposition === 'valuation_eligible' && sale.valuationEligible === true
    ? createServerFinalIdentityApproval({ sale, target: context.target, reviewedTarget: context.target,
      targetImageReference: context.targetImageReference, expectedImageReference: context.targetImageReference,
      targetMetadata: context.targetMetadata, review, acquiredAt, visualAcceptanceIsFinal: true,
      onRejected: reason => failures.push(reason) }) : null;
  const approved = approval ? sale : { ...sale,
    ...(sale.evidenceDisposition === 'valuation_eligible' ? { evidenceDisposition: 'context_only' as const } : {}),
    valuationEligible: false,
    evidenceReasons: [...new Set([...(sale.evidenceReasons ?? []),
      ...(failures.length ? failures : ['ComicConnect final visual approval is unavailable; retained for review.'])])],
  };
  return { ...approved, ...sealCanonicalObservation('comicconnect', approved, {
    acquiredAt, query: context.query, identityApproval: approval ?? undefined,
  }) };
}

/** Native scoring and capped deciding review share one retained source population.
 * Original source holds survive; a visual Match alone cannot promote context. */
export async function reviewComicConnectCandidates(result: ComicConnectLookupResult, input: ComparableTarget & {
  imageUrl?: string; visualProvider?: 'manus_forge' | 'openai';
}) {
  const targetMetadata = buildVisualTargetMetadata(input);
  const originalSales = new Set(result.sales.map(row => row.lotId ?? row.url));
  const visualFilter = await filterVisualSourceCandidates({
    sourceRole: 'marketplace', sourceLabel: 'ComicConnect Sold Archive', reviewBudgetRole: 'sold_source',
    targetMetadata, targetImageUrl: input.imageUrl, visualProvider: input.visualProvider,
    listingImagesPrepared: true,
    listings: [...result.sales, ...result.context].map(prepareComicConnectComparison),
  });
  const sealContext = { target: input, targetMetadata, targetImageReference: input.imageUrl, query: result.query };
  const rows = [...visualFilter.listings, ...(visualFilter.contextListings ?? [])].map(row => {
    const sourceSale = originalSales.has(row.lotId ?? row.url) && row.completed && row.identityMatched
      && row.evidenceDisposition === 'valuation_eligible' && row.valuationEligible === true;
    return sealComicConnectReview(row, sealContext, sourceSale ? 'sales' : 'context');
  });
  const sales = rows.filter(row => row.evidenceDisposition === 'valuation_eligible' && row.valuationEligible === true);
  const context = rows.filter(row => !sales.includes(row));
  // Every exposed projection uses the same signed successor, never a stale
  // pre-approval visual copy that could overwrite it during client intake.
  return { ...result, sales, context, visualFilter: { ...visualFilter, listings: sales, contextListings: context },
    comicConnectQueryVersion: COMICCONNECT_QUERY_VERSION };
}
