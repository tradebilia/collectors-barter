import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ llm: vi.fn(() => { throw new Error('No model may run in an Item A audit'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-item-a-audit-signing-key', appId: 'synthetic-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: mocks.llm }));
vi.mock('./db', () => ({ requireDb: vi.fn(() => { throw new Error('No database access may run in an Item A audit'); }) }));
import { analysisMarketSaleTransportSchema, testAIRouter } from './testAIRouter';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { auditItemValuation } from './testAiItemAudit';
import { buildVisualTargetMetadata, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
const item = { title: 'Batman LaserDisc', category: 'movies', itemType: 'individual_movie', estimatedValue: 5000,
  itemDetails: JSON.stringify({ movieTitle: 'Batman', format: 'LaserDisc', isGraded: 'No' }) };
const caller = (role: 'admin' | 'user' | null = 'admin') => testAIRouter.createCaller({ user: role ? { id: 1, role } as any : null, req: { headers: {} } as any, res: {} as any });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe('Item A-only final valuation audit', () => {
  it('preserves a valid paired Comics assessment instead of rejecting it as Boolean evidence', () => {
    const comicDistributionAssessment = {
      target: { distribution: 'newsstand', indicator: 'uncrossed_upc', observation: 'Target cover has an independently visible uncrossed UPC.' },
      candidate: { distribution: 'newsstand', indicator: 'uncrossed_upc', observation: 'Candidate cover has an independently visible uncrossed UPC.' },
    };
    const parsed = analysisMarketSaleTransportSchema.parse({
      title: 'CGC 9.8 UNCANNY X-MEN #221 NEWSSTAND Marvel 1987', visualReviewFinalDecision: 'match',
      visualEvidence: { identityMatches: true, comicDistributionAssessment },
    });
    expect(parsed.visualEvidence?.comicDistributionAssessment).toEqual(comicDistributionAssessment);
    expect(parsed.visualEvidence?.identityMatches).toBe(true);
  });
  it('accepts and preserves provider-specific nested diagnostic fields in final-audit sale transport', () => {
    const parsed = analysisMarketSaleTransportSchema.parse({
      title: 'Scratch the Cat',
      visualDifferences: [{ field: 'artwork', targetObservation: 'target', candidateObservation: 'candidate', impact: 'context', providerReasonCode: 'photo-angle' }],
      metadataFieldComparisons: [{ targetField: 'Toy Name', targetValue: 'Scratch the Cat', candidateField: 'toyNameCharacter', candidateValue: 'TMNT Scratch The Cat', status: 'match', providerFieldPath: 'itemSpecifics[0]' }],
      displayCorrelation: { version: 'stage5-display-v1', side: 'item_a', sourceId: 'sold', runId: 'run', occurrenceKey: 'occ', requestOccurrenceRef: 'request', providerOccurrenceId: 'provider-occ' },
    });
    expect(parsed.visualDifferences?.[0]).toHaveProperty('providerReasonCode', 'photo-angle');
    expect(parsed.metadataFieldComparisons?.[0]).toHaveProperty('providerFieldPath', 'itemSpecifics[0]');
    expect(parsed.displayCorrelation).toHaveProperty('providerOccurrenceId', 'provider-occ');
  });
  it('accepts long server-final approval diagnostics from hard-exclusion rows', () => {
    const detail = `MERCARI_HARD_EXCLUSION: ${'candidate metadata difference; '.repeat(80)}`;
    const parsed = analysisMarketSaleTransportSchema.parse({
      approvalFailure: { boundary: 'server_final_approval', code: 'MERCARI_HARD_EXCLUSION', plainEnglish: 'The candidate was held.', detail },
    });
    expect(parsed.approvalFailure?.detail).toBe(detail);
  });
  it('runs with no Item B, no source lookup or model call and never uses the owner estimate as a missing value', async () => {
    const fetch = vi.fn(() => { throw new Error('No lookup may run'); }); vi.stubGlobal('fetch', fetch);
    const result = await caller().auditItemValuation({ item, sales: [], evidenceSummary: normalizeTestAiEvidence(item, []) });
    expect(result.side).toBe('item_a'); expect(result.snapshot.finalUseReport.side).toBe('item_a');
    expect(result.snapshot.profile.primaryValue).toBeNull(); expect(result.snapshot.profile.valuationBasisReason).toContain('cannot');
    expect(result).not.toHaveProperty('rightMarketProfile'); expect(result).not.toHaveProperty('tradeTerms');
    expect(fetch).not.toHaveBeenCalled(); expect(mocks.llm).not.toHaveBeenCalled();
  });
  it.each(['user', null] as const)('denies non-admin caller %s', async role => {
    await expect(caller(role).auditItemValuation({ item, sales: [] })).rejects.toMatchObject({ code: role ? 'FORBIDDEN' : 'UNAUTHORIZED' });
  });
  it('rejects a fake Item B rather than relabeling its receipt', async () => {
    const sales = stampCandidateDisplayIntake([{ title: 'Candidate', price: 11 }], 'item_b', 'wrong-side');
    await expect(caller().auditItemValuation({ item, sales })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
  it('retains invalid diagnostic rows and transports exact financial reason details', async () => {
    const sales = stampCandidateDisplayIntake([{ title: 'Bad currency candidate', price: 11, currency: 'CAD',
      priceBasis: 'asking', saleStatus: 'active', date: null, evidenceDisposition: 'pre_vision_excluded' }], 'item_a', 'audit-test');
    const result = await caller().auditItemValuation({ item, sales });
    expect(result.snapshot.profile.comparables).toHaveLength(1);
    const admission = result.snapshot.profile.comparables[0].valuationUse!.sourceAdmission;
    expect(admission.blockerCodes).toContain('UNSUPPORTED_CURRENCY');
    expect(admission.reasonDetails?.join('; ')).toContain('unsupported currency CAD');
    expect(admission.reasonDetails?.join('; ')).toContain('active asking listing');
    expect(result.snapshot.profile.comparables[0].valuationUse!.auditRef.displayCorrelation?.requestOccurrenceRef).toBe('audit-test:item_a:intake:0');
  });
  it('audits the actual Excellent versus Pre-Owned Movie comparison payload instead of rejecting the entire request', async () => {
    const target = { ...item, condition: 'excellent' };
    const candidate = withMetadataFieldComparisons(buildVisualTargetMetadata(target), { title: 'BATMAN (1989) Laserdisc LD', price: 19.99,
      condition: 'Pre-Owned', sourceId: 'sold_comps', metadata: 'condition=Pre-Owned',
      metadataOriginOccurrenceKey: 'sold_comps:batman-run:occ:3' });
    expect(candidate.metadataFieldComparisons.find(row => row.targetField === 'Condition')?.status).toBe('soft_difference');
    const sales = stampCandidateDisplayIntake([candidate], 'item_a', 'batman-soft-condition');
    const result = await caller().auditItemValuation({ item: target, sales });
    expect(result.snapshot.profile.comparables).toHaveLength(1);
    expect(result.snapshot.profile.comparables[0].valuationUse?.auditRef.displayCorrelation?.requestOccurrenceRef)
      .toBe('batman-soft-condition:item_a:intake:0');
    expect(mocks.llm).not.toHaveBeenCalled();
  });
  it.each(['not_required_pre_visual', 'not_required_no_target_image', 'not_required_context_workflow'])('audits retained visualRequirement=%s rather than rejecting the whole request', async visualRequirement => {
    const result = await caller().auditItemValuation({ item, sales: [{ title: 'Held row', visualRequirement, price: 11, currency: 'USD', sourceId: 'mercari_sold_comps' }] });
    expect(result.snapshot.profile.comparables).toHaveLength(1);
    expect(result.snapshot.profile.comparables[0].valuationUse?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
  });
  it('rejects Collection/Lot and the audit ceiling, without migrations or persistence', async () => {
    await expect(caller().auditItemValuation({ item: { ...item, itemType: 'collection_lot' }, sales: [] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(caller().auditItemValuation({ item, sales: Array.from({ length: 121 }, () => ({ title: 'Row' })) })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
  it('keeps reported material identity flags as a valuation hold', () => {
    const summary = normalizeTestAiEvidence(item, []);
    summary.reviewFlags.push({ kind: 'material', message: 'Wrong release / identity requires review' });
    const result = auditItemValuation({ item, sales: [], evidenceSummary: summary }, { now: new Date('2026-11-10T23:00:00Z'), analysisRunId: 'synthetic-run' });
    expect(result.snapshot.evidence.reviewFlags).toContain('Wrong release / identity requires review');
    expect(result.snapshot.profile.primaryValue).toBeNull(); expect(result.analysisRunId).toBe('synthetic-run');
  });
  it('keeps invalid provenance held without falsely reporting a missing provider ID or listing URL', async () => {
    for (const identity of [{ saleId: '304775878422', url: null }, { saleId: null, url: 'https://www.ebay.com/itm/304775878422' }]) {
      const result = await caller().auditItemValuation({ item, sales: [{ title: 'Batman LaserDisc', price: 500, currency: 'USD',
        date: new Date().toISOString(), sourceId: 'sold_comps', provenanceToken: 'invalid.proof', ...identity }] });
      const row = result.snapshot.profile.comparables[0];
      expect(row.valuationUse?.sourceAdmission.blockerCodes).toContain('PROVENANCE_UNVERIFIED');
      expect(row.valuationUse?.sourceAdmission.blockerCodes).not.toContain('TRANSACTION_IDENTITY_MISSING');
      expect(row.valuationUse?.sourceAdmission.reasonDetails?.join('; ')).not.toContain('provider record ID or valid listing/transaction URL is missing');
      expect(row.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
      expect(result.snapshot.profile.primaryValue).toBeNull();
    }
  });
});
