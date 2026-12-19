import React from 'react';
import { candidateExecutionReceipt, candidateExecutionFact } from '../../../shared/testAiCandidateStatus';
import { candidateVisualFinalDecision } from '../../../shared/testAiVisualDecision';
import { hasCompletedUsableVisualResponse } from '../../../shared/testAiMarketContext';

type ScoringEvidence = {
  awardField: string;
  source: string;
  awardedPoints: number;
  shared?: boolean;
  evidence: Array<{ field: string; source: string; value?: string; path?: string }>;
};

type RankingContribution = {
  matched?: boolean;
  structured?: boolean;
  titleDerived?: boolean;
  descriptionDerived?: boolean;
  potentialPoints?: number;
  points?: number;
  awardedPoints?: number;
  sources?: string[];
  reasons?: string[];
  scoringEvidence?: ScoringEvidence[];
  awards?: Array<{ field: string; source: string; awardedPoints: number; evidence?: ScoringEvidence['evidence'] }>;
};

type CandidateResolution = {
  state: 'resolved' | 'missing' | 'ambiguous' | 'conflicted';
  source: 'metadata' | 'description' | 'title' | 'policy' | null;
  originalValue: string;
  value: string;
  observations: Array<{ source: string; value: string; raw: unknown; path: string }>;
  reason: string;
};

function boundedResolutionText(value: unknown, limit: number): string {
  const text = typeof value === 'string' ? value
    : value == null ? '' : typeof value === 'object' ? '[non-text value]' : String(value);
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Resolution provenance is independent of score awards; keep detailed evidence on hover only. */
function candidateResolutionTooltip(resolution: CandidateResolution): string {
  const observations = Array.isArray(resolution.observations) ? resolution.observations : [];
  return [
    `Original supplied/display value: ${boundedResolutionText(resolution.originalValue, 240) || '(empty)'}`,
    `Resolution: ${resolution.state}${resolution.source ? ` (${resolution.source})` : ''}`,
    `Reason: ${boundedResolutionText(resolution.reason, 320) || 'Not recorded'}`,
    ...observations.slice(0, 6).map(observation =>
      `${boundedResolutionText(observation.source, 24)} · ${boundedResolutionText(observation.path, 80) || 'path not recorded'}: ${boundedResolutionText(observation.value, 120)}; original: ${boundedResolutionText(observation.raw, 160)}`),
    ...(observations.length > 6 ? [`${observations.length - 6} additional observations not shown.`] : []),
  ].join('\n');
}

function candidateResolutionLabel(resolution: CandidateResolution): string {
  if (resolution.state === 'resolved') return resolution.source ? `Source: ${resolution.source}` : 'Source: not recorded';
  if (resolution.state === 'conflicted') return 'Conflicting evidence';
  if (resolution.state === 'ambiguous') return 'Ambiguous evidence';
  return 'Missing evidence';
}

/** Presentation only: an award explains points, never identity or price authority. */
export function metadataContributionTooltip(contribution?: RankingContribution): string | undefined {
  if (!contribution?.matched) return undefined;
  const source = contribution.descriptionDerived ? 'item-description evidence' : contribution.sources?.join(', ') || (contribution.structured && contribution.titleDerived
    ? 'mixed evidence' : contribution.structured ? 'structured evidence' : contribution.titleDerived ? 'title-derived evidence' : 'combined or rule evidence');
  return source;
}

function scoringSourceLabel(source: string): string {
  if (source === 'title') return 'Title evidence';
  if (source === 'structured') return 'Structured evidence';
  if (source === 'description') return 'Item-description evidence';
  if (source === 'mixed') return 'Mixed scoring evidence';
  return `Rule/combined scoring evidence (${source})`;
}

/** Use only recorded awards; never substitute the listing title or parser hint. */
export function metadataSelectedScoringEvidence(contribution?: RankingContribution): ScoringEvidence[] {
  if (!contribution?.matched) return [];
  if (Array.isArray(contribution.scoringEvidence)) return contribution.scoringEvidence;
  return (contribution.awards ?? []).filter(award => award.awardedPoints > 0).map(award => ({
    awardField: award.field, source: award.source, awardedPoints: award.awardedPoints, evidence: award.evidence ?? [],
  }));
}

function scoreAwardKey(award: { awardField: string; source: string; awardedPoints: number }): string {
  return `${award.awardField}|${award.source}|${award.awardedPoints}`;
}

/** Allocate each recorded award to one visible row so displayed values sum to the ranking score. */
function metadataRowScores(comparisons: any[]): { scores: number[]; total: number } {
  const seen = new Set<string>();
  const scores = comparisons.map((comparison) => {
    const contribution = comparison.rankingContribution as RankingContribution | undefined;
    if (!contribution?.matched) return 0;
    const awards = contribution.awards ?? [];
    if (awards.length === 0) return contribution.awardedPoints ?? contribution.points ?? 0;
    return awards.reduce((sum, award) => {
      const key = scoreAwardKey({ awardField: award.field, source: award.source, awardedPoints: award.awardedPoints });
      if (seen.has(key)) return sum;
      seen.add(key);
      return sum + award.awardedPoints;
    }, 0);
  });
  return { scores, total: scores.reduce((sum, score) => sum + score, 0) };
}

export function MetadataComparisonTable({ listing }: { listing: any }) {
  const comparisons = Array.isArray(listing?.metadataFieldComparisons) ? listing.metadataFieldComparisons : [];
  if (comparisons.length === 0) return <details className="mt-1 rounded border border-cyan-700/30 bg-cyan-950/20 p-2">
    <summary className="cursor-pointer text-[12px] font-semibold text-cyan-200">Full metadata comparison</summary>
    <p className="mt-2 text-xs text-slate-400">No field comparison was returned for this candidate. Missing metadata is not an image mismatch.</p>
  </details>;
  const statusClass: Record<string, string> = { match: 'text-emerald-300', different: 'text-red-300', soft_difference: 'text-amber-200', unknown: 'text-slate-300' };
  const statusLabel: Record<string, string> = { match: 'match', different: 'different', soft_difference: 'soft difference', unknown: 'unknown' };
  const termClass = (contribution?: RankingContribution) => contribution?.matched
    ? 'rounded bg-sky-900/50 px-1 text-sky-100 ring-1 ring-sky-400/50' : 'text-gray-300';
  const structuredClass = (contribution?: RankingContribution) => contribution?.matched && contribution.structured
    ? 'rounded bg-cyan-900/60 px-1 text-cyan-100 ring-1 ring-cyan-400/60' : 'text-gray-300';
  const titleClass = (contribution?: RankingContribution) => contribution?.matched && contribution.titleDerived
    ? 'rounded bg-violet-900/60 px-1 text-violet-100 ring-1 ring-violet-400/60' : 'text-gray-200';
  const descriptionClass = (contribution?: RankingContribution) => contribution?.matched && contribution.descriptionDerived
    ? 'rounded bg-amber-900/60 px-1 text-amber-100 ring-1 ring-amber-400/60' : 'text-gray-200';
  const rowScores = metadataRowScores(comparisons);
  const rankingTotal = Number.isFinite(Number(listing?.metadataMatchScore)) ? Number(listing.metadataMatchScore) : rowScores.total;
  const potentialTotal = comparisons.reduce((sum: number, comparison: any) => sum + Number(comparison.rankingContribution?.potentialPoints ?? 0), 0);
  const availablePotential = comparisons.reduce((sum: number, comparison: any) => {
    const target = String(comparison.targetValue ?? '').trim().toLowerCase();
    return target && (!['unknown', 'n/a', 'na', 'none'].includes(target) || comparison.fieldKey === 'missingPins' && target === 'none')
      ? sum + Number(comparison.rankingContribution?.potentialPoints ?? 0) : sum;
  }, 0);
  return <details className="mt-1 rounded border border-cyan-700/30 bg-cyan-950/20 p-1.5">
    <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-cyan-200">Full metadata comparison</summary>
    <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-gray-400" aria-label="Ranking highlight legend">
      <span className="rounded bg-cyan-900/60 px-1 text-cyan-100 ring-1 ring-cyan-400/60">Scored field</span>
      <span className="rounded bg-violet-900/60 px-1 text-violet-100 ring-1 ring-violet-400/60">Title-derived scored field</span>
      <span className="rounded bg-amber-900/60 px-1 text-amber-100 ring-1 ring-amber-400/60">Item-description-derived scored field</span>
      <span>Highlighted field names contributed to the ranking score. Selected scoring evidence is separate from structured values and independent title parsing; it does not confirm identity or valuation.</span>
    </div>
    <div className="mt-1 overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-[11px] leading-snug">
      <thead><tr className="border-b border-cyan-800/50 text-left text-cyan-200/80"><th className="p-1">Target field</th><th className="p-1">Target value</th><th className="p-1">Candidate field</th><th className="p-1">Candidate value</th><th className="p-1">Candidate title-derived value</th><th className="p-1">Potential Points</th><th className="p-1">Score</th><th className="p-1">Result</th></tr></thead>
      <tbody>{comparisons.map((comparison: any, comparisonIndex: number) => {
        const contribution = comparison.rankingContribution as RankingContribution | undefined;
        const label = metadataContributionTooltip(contribution);
        const resolution = comparison.candidateResolution as CandidateResolution | undefined;
        const candidateValue = resolution?.value ?? comparison.candidateValue;
        // Canonical Single Coin rows already resolve structured/title conflicts
        // on the server. A scored title cannot erase a different provider fact.
        // Unresolved comparison evidence cannot borrow a scored title's conclusion.
        const titleMatch = (!resolution || resolution.state === 'resolved')
          && comparison.status !== 'different' && !comparison.scoreComponent
          && comparison.titleDerivedStatus === 'match' && contribution?.titleDerived === true;
        const resultStatus = resolution && resolution.state !== 'resolved' && comparison.status !== 'different'
          ? 'unknown' : titleMatch ? 'match' : comparison.status;
        return <tr key={`${comparison.targetField}-${comparisonIndex}`} className="border-b border-gray-800/60 align-top">
          <td className="p-1 font-semibold"><span className={termClass(contribution)} title={label}>{comparison.targetField || 'Unknown field'}</span>{label && <div className="mt-1 font-normal text-sky-200" data-ranking-contribution>{label}</div>}</td>
          <td className="max-w-[150px] break-words p-1 text-gray-200">{comparison.targetValue || 'Unknown'}</td>
          <td className="p-1 font-semibold"><span className={`${structuredClass(contribution)} ${contribution?.descriptionDerived ? 'rounded bg-amber-900/60 px-1 text-amber-100 ring-1 ring-amber-400/60' : ''}`} title={contribution?.descriptionDerived ? 'Item-description evidence' : contribution?.structured ? label : undefined}>{comparison.candidateField || 'Unknown field'}</span></td>
          <td className="max-w-[150px] break-words p-1 text-gray-200" title={resolution ? candidateResolutionTooltip(resolution) : undefined}>
            <span className={contribution?.matched && contribution.descriptionDerived ? 'rounded bg-amber-900/40 px-1 text-amber-100 ring-1 ring-amber-400/40' : ''}>{candidateValue || 'Unknown'}</span>
            {resolution && <div className="mt-0.5 text-[10px] text-slate-400" data-candidate-resolution-state={resolution.state} data-candidate-value-source={resolution.state === 'resolved' ? resolution.source ?? undefined : undefined}>{candidateResolutionLabel(resolution)}</div>}
          </td>
          <td className="max-w-[250px] break-words p-1 text-gray-200">
            <span className={titleClass(contribution)} title={contribution?.titleDerived ? label : undefined}>{comparison.titleDerivedValue || 'Unknown'}</span>
            {metadataSelectedScoringEvidence(contribution).filter(selected => !selected.evidence.length || selected.evidence.some(evidence => String(evidence.value ?? '').trim().toLowerCase() !== String(comparison.titleDerivedValue ?? '').replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+title\)\s*$/i,'').trim().toLowerCase())).map((selected,index) => <div key={index} className="mt-1 text-[10px] text-slate-400" data-ranking-selected-evidence>
              {selected.evidence.length ? selected.evidence.map((evidence,evidenceIndex) => <div key={evidenceIndex}>
                <span className={evidence.source === 'title' ? 'text-violet-200' : 'text-cyan-200'}>{scoringSourceLabel(evidence.source)} · {evidence.path || evidence.field}: {evidence.value || 'Value not recorded'}</span>
              </div>) : <span>{scoringSourceLabel(selected.source)} · exact witness not recorded</span>}
              {selected.shared && <span>Shared component source; no additional points.</span>}
            </div>)}
          </td>
          <td className="p-1 text-center font-semibold text-slate-300" data-ranking-potential-points title="Maximum points available for this field under the active ranking model">{contribution?.potentialPoints ?? contribution?.awardedPoints ?? contribution?.points ?? 0}</td>
          <td className="p-1 text-center font-semibold text-amber-200" data-ranking-score>{rowScores.scores[comparisonIndex] ?? 0}</td>
          <td className={`p-1 font-semibold uppercase ${statusClass[resultStatus] ?? statusClass.unknown}`}>
            {statusLabel[resultStatus] ?? 'unknown'}
          </td>
        </tr>;
      })}</tbody>
      <tfoot><tr className="border-t border-cyan-700/60 text-cyan-100"><td className="p-1 font-semibold" colSpan={6}>Total ranking score <span className="font-normal text-gray-400">(potential {potentialTotal}/100; available {availablePotential})</span></td><td className="p-1 text-center font-bold text-amber-200" data-ranking-score-total>{rowScores.total}</td><td className="p-1 text-right text-gray-400">{rowScores.total === rankingTotal ? `of ${potentialTotal || rankingTotal}` : `reported ${rankingTotal}`}</td></tr></tfoot>
      </table></div>
  </details>;
}

/** Visual observations only. Never manufactures a mismatch from metadata or a missing call. */
export function TestAiVisualComparison({ listing }: { listing: any }) {
  const receipt = candidateExecutionReceipt(listing);
  const reviewed = hasCompletedUsableVisualResponse(listing);
  const explicitDecision = candidateVisualFinalDecision(listing);
  const legacyDecision = receipt?.identity?.reviewVerdict === 'rough_match' || receipt?.identity?.reviewVerdict === 'unreadable'
    ? 'inconclusive' : receipt?.identity?.result === 'match' ? 'match'
      : receipt?.identity?.result === 'mismatch' ? 'no_match' : 'inconclusive';
  const decision = reviewed ? explicitDecision ?? legacyDecision : undefined;
  const label = decision === 'match' ? 'MATCH' : decision === 'no_match' ? 'NO MATCH'
    : decision === 'inconclusive' ? 'INCONCLUSIVE' : 'NOT AVAILABLE';
  const decisionClass = decision === 'match' ? 'text-emerald-200' : decision === 'no_match' ? 'text-red-200'
    : decision === 'inconclusive' ? 'text-amber-200' : 'text-slate-300';
  const differences = reviewed && Array.isArray(listing.visualDifferences) ? listing.visualDifferences.filter((difference: any) => difference && typeof difference === 'object') : [];
  const execution = candidateExecutionFact(listing);
  return <section className="mt-2 rounded border border-slate-700/60 bg-slate-950/40 p-2" aria-label="Candidate visual comparison">
    <p className={`text-[12px] font-bold ${decisionClass}`} data-visual-decision={decision ?? 'not_available'}>Visual decision: {label}</p>
    {reviewed && explicitDecision !== undefined && typeof listing.visualReviewRationale === 'string' && listing.visualReviewRationale.trim()
      && <p className="mt-1 text-[12px] text-slate-300" data-visual-rationale>{listing.visualReviewRationale}</p>}
    <details className="mt-2">
    <summary className="cursor-pointer text-[12px] font-semibold text-cyan-200">Visual comparison — observed differences</summary>
    <div className="mt-2 space-y-2 text-[12px] text-slate-300">
      {differences.length > 0 ? <ul className="space-y-2">{differences.map((difference: any, index: number) => <li key={index} className="rounded bg-slate-900/60 p-2">
        <p className="font-semibold text-slate-100">{difference.field || 'Visual detail'}</p>
        <p><span className="text-cyan-200">Target:</span> {difference.targetObservation || 'Observation not recorded'}</p>
        <p><span className="text-emerald-200">Candidate:</span> {difference.candidateObservation || 'Observation not recorded'}</p>
        {difference.impact && <p className="mt-1 text-amber-200">{difference.impact}</p>}
      </li>)}</ul> : <p>{!reviewed ? `No completed visual comparison. ${execution.label}${execution.reason ? ` — ${execution.reason}` : ''}.`
        : decision === 'inconclusive'
          ? 'Visual identity was not confirmed; no specific visual differences were recorded.'
          : decision === 'no_match' ? 'The reviewer reported a mismatch but did not record specific visual differences.'
            : decision === 'match' ? 'No specific visual differences were recorded.' : 'No visual differences were recorded; identity remains unconfirmed.'}</p>}
    </div>
    </details>
  </section>;
}
