import { describe, expect, it } from 'vitest';
import { reconcileCandidateFinalUse, stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

const row = (index: number) => ({ sourceId: 'cardsight_ai', title: `Synthetic retained card ${index}`,
  metadataOriginOccurrenceKey: `cardsight_ai:source-run:occ:${index}`, metadataMatchRank: index + 1,
  metadataMatchScore: 75, price: 1500, currency: 'USD', visualReviewStatus: 'match' });
function fixture() {
  const rows = Array.from({ length: 121 }, (_, index) => row(index));
  const stamped = stampCandidateDisplayIntake(rows, 'item_a', 'current-request');
  const outcome = { side: 'item_a', requestRunId: 'current-request', analysisRunId: 'current-analysis',
    submitted: stamped.slice(0, 120), omittedRows: stamped.slice(120), finalRows: [] } as any;
  return { rows, stamped, outcome };
}
const scope = { side: 'item_a', sourceId: 'cardsight_ai' } as const;

describe('Cardsight current-request audit cap diagnostics', () => {
  it('labels an exactly bound omitted occurrence as AUDIT CAP without final authority', () => {
    const { rows, outcome } = fixture();
    const result = reconcileCandidateFinalUse([rows[120]], outcome, scope)[0];
    expect(result.auditOmittedByCap).toBe(true);
    expect(candidateFinalDecision(result)).toMatchObject({ code: 'AUDIT_TRANSPORT_CAP' });
    expect(result.valuationUse).toBeUndefined();
  });
  it.each(['receipt', 'key-only'] as const)('rejects cross-partition occurrence ambiguity in singleton %s reconciliation', kind => {
    const original = row(0);
    const repeated = kind === 'receipt' ? original : { sourceId: 'cardsight_ai',
      metadataRanking: { sourceId: 'cardsight_ai', populationId: 'source-run' },
      candidateDisplayOccurrenceKey: 'same-explicit-occurrence' };
    const stamped = stampCandidateDisplayIntake([repeated, ...Array.from({ length: 119 }, (_, i) => row(i + 1)), { ...repeated }], 'item_a', 'current-request');
    const outcome = { side: 'item_a', requestRunId: 'current-request', analysisRunId: 'current-analysis',
      submitted: stamped.slice(0, 120), omittedRows: stamped.slice(120), finalRows: [] } as any;
    const retained = kind === 'receipt' ? stamped[120] : repeated;
    const result = reconcileCandidateFinalUse([retained], outcome, scope)[0];
    expect(result.auditOmittedByCap).not.toBe(true);
    expect(result.valuationUse).toBeUndefined();
  });
  it.each(['side', 'source', 'run', 'occurrence', 'request', 'ordinal'] as const)('does not borrow cap diagnostics from an opposed %s receipt', field => {
    const { rows, outcome } = fixture();
    const receipt = outcome.omittedRows[0].displayCorrelation;
    const changes = { side: 'item_b', source: 'different-source', run: 'different-source-run',
      occurrence: 'different-occurrence', request: 'old-request:item_a:intake:120', ordinal: 'current-request:item_a:intake:0' };
    const key = { side: 'side', source: 'sourceId', run: 'runId', occurrence: 'occurrenceKey', request: 'requestOccurrenceRef', ordinal: 'requestOccurrenceRef' }[field];
    outcome.omittedRows[0] = { ...outcome.omittedRows[0], displayCorrelation: { ...receipt, [key]: changes[field] } };
    const result = reconcileCandidateFinalUse([rows[120]], outcome, scope)[0];
    expect(result.auditOmittedByCap).not.toBe(true);
    expect(result.valuationUse).toBeUndefined();
  });
  it('does not arbitrarily attach a cap marker to duplicate retained occurrences', () => {
    const { rows, outcome } = fixture();
    const result = reconcileCandidateFinalUse([rows[120], { ...rows[120] }], outcome, scope);
    expect(result.every(r => r.auditOmittedByCap !== true)).toBe(true);
  });
  it('does not attach a cap marker from multiple alleged omitted receipts', () => {
    const { rows, outcome } = fixture();outcome.omittedRows.push({ ...outcome.omittedRows[0] });
    expect(reconcileCandidateFinalUse([rows[120]], outcome, scope)[0].auditOmittedByCap).not.toBe(true);
  });
  it('removes stale cap diagnostics and final use when the current outcome is absent or belongs to Item B', () => {
    const { rows, outcome } = fixture();
    const stale = { ...rows[120], auditOmittedByCap: true, valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY' } } };
    for (const result of [reconcileCandidateFinalUse([stale], undefined, scope)[0],
      reconcileCandidateFinalUse([stale], { ...outcome, side: 'item_b' }, scope)[0]]) {
      expect(result.auditOmittedByCap).not.toBe(true);expect(result.valuationUse).toBeUndefined();
    }
  });
  it('never relabels a actually submitted occurrence as capped from an arbitrary omission overlay', () => {
    const { rows, stamped, outcome } = fixture();outcome.omittedRows = [stamped[0]];
    const result = reconcileCandidateFinalUse([rows[0]], outcome, scope)[0];
    expect(result.auditOmittedByCap).not.toBe(true);
    expect(result.candidatePricingLink).toBe('submitted_unresolved');
  });
});
