import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Offline synthetic evidence only. Routing, approval, provenance, JSON,
// normalization, identity reconstruction and protected Item A audit are real.
const external = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Final authority tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'unopened-final-authority-test-key', appId: 'offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: external.model }));
vi.mock('./db', () => ({ getDb: external.db, requireDb: external.db }));
import { testAIRouter } from './testAIRouter';
import { createServerFinalIdentityApproval, sealCanonicalObservation, verifyCanonicalObservation,
  getVerifiedIdentityApproval, MERCARI_REPORTED_SOLD_PRICE_BASIS, MERCARI_UNDATED_SALE_POLICY } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualSourceReview } from './testAiVisualSourceFilter';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { scoreComparable, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

const NOW = new Date('2026-12-29T17:00:00Z'), KEY = 'unopened-final-authority-test-key';
const IMAGE = 'https://example.test/unopened-final/target.jpg', CANDIDATE_IMAGE = 'https://example.test/unopened-final/candidate.jpg';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const DETAILS = { productName: 'Pokemon TCG', setName: 'Scarlet & Violet', productType: 'Build & Battle Box',
  releaseYear: '2023', language: 'English', factorySealed: 'Yes', authenticationCompany: 'CGC', quantity: '1' };
const TARGET: ComparableTarget = { title: '2023 Pokemon TCG Scarlet & Violet Build & Battle Box', category: 'pokemon',
  itemType: 'unopened_product', grade: '10', certificationCompany: 'CGC', itemDetails: JSON.stringify(DETAILS), approvalTargetImageReference: IMAGE };
const EVIDENCE = { identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true, boxIdentityAssessment: 'same_product' as const };
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
function review(): VisualSourceReview {
  return { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
    rationale: 'Controlled synthetic same offered certified product; no numeric grading or raw-state pixel assertion.',
    visualEvidence: EVIDENCE, visualDifferences: [], visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high',
      initialEvidence: EVIDENCE, finalEvidence: EVIDENCE, initialRationale: 'Controlled synthetic product identity.',
      retryStatus: 'not_needed', finalPass: 'initial', adjudicationStatus: 'confirmed' } };
}
function sale(patch: Partial<MarketSale> = {}): MarketSale {
  return { title: `${TARGET.title} CGC 7`, price: 120, currency: 'USD', date: null, recency: 'undated',
    sourceId: 'mercari_sold_comps', sourceAdapter: 'mercari_sold_comps', originMarketplace: 'mercari', marketplace: 'mercari',
    saleId: 'm100000000001', url: 'https://www.mercari.com/us/item/m100000000001/', saleStatus: 'completed', priceBasis: 'sold',
    completedStatusBasis: MERCARI_REPORTED_SOLD_PRICE_BASIS, saleDatePolicy: MERCARI_UNDATED_SALE_POLICY,
    visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match', evidenceDisposition: 'valuation_eligible',
    saleForm: 'unopened_product', lotQuantity: 1, visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned',
      selectedForReview: true, hardExclusion: false, identity: { result: 'match', origin: 'visual', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] }, ...patch };
}
function signed(target = TARGET, patch: Partial<MarketSale> = {}, requireApproval = true) {
  const row = sale(patch), before = wire({ target, row }), reasons: string[] = [];
  const approval = createServerFinalIdentityApproval({ sale: row, target, reviewedTarget: target,
    targetMetadata: buildVisualTargetMetadata(target), targetImageReference: IMAGE, expectedImageReference: IMAGE,
    review: review(), acquiredAt: NOW, visualAcceptanceIsFinal: true, onRejected: reason => reasons.push(reason) });
  if (requireApproval) expect(approval, reasons.join('\n')).not.toBeNull();
  const sealed = sealCanonicalObservation('mercari_sold_comps', row, { identityApproval: approval, signingKey: KEY, acquiredAt: NOW });
  expect(wire({ target, row })).toEqual(before);
  return { row: wire({ ...row, ...sealed }) as MarketSale, approval, reasons };
}
async function audit(row: MarketSale, target = TARGET) {
  const calls = [external.fetch.mock.calls.length, external.model.mock.calls.length];
  const result = wire(await caller().auditItemValuation({ item: target, sales: [wire(row)] } as any));
  expect([external.fetch.mock.calls.length, external.model.mock.calls.length]).toEqual(calls);
  return result.snapshot.profile;
}
beforeEach(() => {
  vi.clearAllMocks(); external.denied.length = 0; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', ''); vi.stubEnv('SOLD_COMPS_API_KEY', 'synthetic-final-authority-provider-key'); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  external.fetch.mockImplementation(() => { throw new Error('Network forbidden unless explicitly configured by this test'); });
  external.model.mockImplementation(() => { throw new Error('Model forbidden unless explicitly configured by this test'); });
  vi.stubGlobal('fetch', external.fetch);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  try { expect(external.db).not.toHaveBeenCalled(); expect(external.denied).toEqual([]); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe('explicit actual-target final certification authority', () => {
  it('keeps a genuinely signed verified Mercari same-company different-grade Match through normalization and protected Item A', async () => {
    const { row } = signed(), verified = verifyCanonicalObservation(row, { signingKey: KEY, now: NOW });
    expect(verified.verified, verified.reasons.join('\n')).toBe(true); expect(getVerifiedIdentityApproval(verified.sale, TARGET)).toBeTruthy();
    const normalized = normalizeAnalysisMarketSale(wire(row), NOW, { target: TARGET, signingKey: KEY });
    expect(normalized.valuationEligible, normalized.reasons.join('\n')).toBe(true);
    expect(getVerifiedIdentityApproval(normalized.sale, TARGET)).toBeTruthy();
    const profile = await audit(row); expect(profile.authoritativeSaleCount).toBe(1); expect(profile.primaryValue).toBe(120);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(profile.comparables[0].reasons).not.toContain('grade matches');
  });
  it('does not reopen legacy raw-versus-certified state after genuine approval', async () => {
    const target = { ...TARGET, grade: undefined, certificationCompany: undefined, condition: 'raw', itemDetails: JSON.stringify({ ...DETAILS, authenticationCompany: undefined }) };
    const { row } = signed(target, { title: `${TARGET.title} CGC Certified` });
    const normalized = normalizeAnalysisMarketSale(row, NOW, { target, signingKey: KEY });
    expect(normalized.valuationEligible, normalized.reasons.join('\n')).toBe(true);
    expect((await audit(row, target)).authoritativeSaleCount).toBe(1);
  });
  it('does not award grade points or apply missing/different-grade penalties within the actual target scope', () => {
    const target = { ...TARGET, title: `${TARGET.title} CGC`, grade: undefined };
    const row = sale({ title: `${TARGET.title} CGC 7` });
    const baseline = scoreComparable(target, row);
    for (const grade of ['7', '10', undefined]) {
      const scored = scoreComparable({ ...target, grade }, row);
      expect(scored.score).toBe(baseline.score);
      expect(scored.reasons.some(reason => /^(?:grade matches|grade differs|sale grade is not identifiable)$/.test(reason))).toBe(false);
      expect(scored.identityAdmission?.blockerCodes).not.toContain('GRADE_ADJACENT');
    }
  });
  it.each([undefined, 'single_card', 'sealed_box', 'game'])('does not scope from candidate type/title/seal with target type %s', itemType => {
    const target = { ...TARGET, itemType }, row = sale({ normalizedStructuredMetadata: { itemType: 'unopened_product', factorySealed: 'Yes' } });
    expect(scoreComparable(target, row).identityAdmission?.blockerCodes).toContain('GRADE_ADJACENT');
  });
  it('retains sealed individual-game numerical grading', () => {
    const target = { title: '1987 The Legend of Zelda NES WATA 9 Sealed', category: 'video_games', itemType: 'game', grade: '9', certificationCompany: 'WATA' };
    expect(scoreComparable(target, { title: '1987 The Legend of Zelda NES WATA 7 Sealed', price: 120,
      normalizedStructuredMetadata: { itemType: 'unopened_product' } }).identityAdmission?.blockerCodes).toContain('GRADE_ADJACENT');
  });
  it.each(['PSA', undefined])('retains independent opposing/missing certification company %s', async company => {
    const { row } = signed(TARGET, { title: `${TARGET.title}${company ? ` ${company} 7` : ''}`,
      normalizedStructuredMetadata: company ? { authenticationCompany: company } : {} }, false);
    expect((await audit(row)).authoritativeSaleCount).toBe(0);
  });
  it.each(['no_match', 'inconclusive'] as const)('retains real %s and cannot manufacture final approval', async decision => {
    const { row, approval } = signed(TARGET, { visualReviewFinalDecision: decision,
      visualReviewStatus: decision === 'no_match' ? 'mismatch' : 'unreadable' }, false);
    expect(approval).toBeNull(); expect((await audit(row)).authoritativeSaleCount).toBe(0);
  });
  it.each([{ currency: 'CAD' }, { price: 0 }, { saleStatus: 'active', priceBasis: 'unknown' }, { sourceAdapter: 'sold_comps' },
    { lotQuantity: 2 }, { saleForm: 'lot' }, { title: `${TARGET.title} Opened empty box` }])('retains independent financial/source/lot/form hold %j', async patch => {
    const { row } = signed(TARGET, patch as Partial<MarketSale>, false);
    expect((await audit(row)).authoritativeSaleCount).toBe(0);
  });
  it('retains target-image binding and rejects unsigned client authority', async () => {
    const { row } = signed();
    expect((await audit(row, { ...TARGET, approvalTargetImageReference: `${IMAGE}?other` })).authoritativeSaleCount).toBe(0);
    expect((await audit({ ...row, provenanceToken: undefined })).authoritativeSaleCount).toBe(0);
  });
  it.each([120, 60_000])('retains the real Mercari high-value price hold at USD%s', async price => {
    const { row } = signed(TARGET, { price });
    const target = { ...TARGET, statedTradeValue: 20_000 };
    const normalized = normalizeAnalysisMarketSale(row, NOW, { target, signingKey: KEY });
    expect(normalized.valuationEligible).toBe(false);
    expect(normalized.reasons.join('; ')).toMatch(/high-value price safety gate/);
    expect((await audit(row, { ...TARGET, estimatedValue: 20_000 } as ComparableTarget)).authoritativeSaleCount).toBe(0);
  });
  it.each(['absent', 'undispatched', 'hard_excluded', 'unusable'] as const)('retains %s visual execution instead of fabricating approval', async mode => {
    const execution = sale().visualExecution!;
    if (mode === 'undispatched') Object.assign(execution, { state: 'not_dispatched', selectedForReview: false, attempts: [] });
    if (mode === 'hard_excluded') Object.assign(execution, { hardExclusion: true });
    if (mode === 'unusable') Object.assign(execution, { attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'error' }] });
    const { row, approval } = signed(TARGET, { visualExecution: mode === 'absent' ? undefined : execution }, false);
    expect(approval).toBeNull(); expect((await audit(row)).authoritativeSaleCount).toBe(0);
  });
  it('does not resurrect a rejected Sports manufacturer authenticator at final signed normalization or protected audit', async () => {
    const target = { ...TARGET, title: '1987 Topps Baseball Wax Box BBCE', category: 'sports_cards', certificationCompany: 'BBCE',
      itemDetails: JSON.stringify({ productName: 'Topps Baseball', productType: 'Wax', productFormat: 'Box', year: '1987',
        manufacturer: 'Topps', sport: 'Baseball', authenticationCompany: 'BBCE', factorySealed: 'Yes', quantity: '1' }) };
    const provider = sale({ title: target.title, normalizedStructuredMetadata: { authenticationCompany: 'Topps' } });
    const probe = scoreComparable(target, provider);
    expect(probe.identityAdmission?.blockerCodes, probe.reasons.join('; ')).not.toContain('CERTIFICATION_ADJACENT');
    expect(probe.identityAdmission?.blockerCodes).not.toContain('UNIVERSAL_IDENTITY_CONFLICT');
    const { row } = signed(target, provider);
    const normalized = normalizeAnalysisMarketSale(row, NOW, { target, signingKey: KEY });
    expect(normalized.valuationEligible, normalized.reasons.join('\n')).toBe(true);
    expect((await audit(row, target)).authoritativeSaleCount).toBe(1);
  });
  it('retains independent one-sided Sports BBCE authentication opposition', () => {
    const target = { ...TARGET, title: '1987 Topps Baseball Wax Box', category: 'sports_cards', certificationCompany: undefined,
      itemDetails: JSON.stringify({ productName: 'Topps Baseball', productFormat: 'Box', year: '1987', manufacturer: 'Topps' }) };
    const probe = scoreComparable(target, sale({ title: `${target.title} BBCE`, normalizedStructuredMetadata: { authenticationCompany: 'BBCE' } }));
    expect(probe.identityAdmission?.blockerCodes).toContain('CERTIFICATION_ADJACENT');
  });
});

describe('observations versus actual-target applicability', () => {
  it('retains genuine observed grades/states while suppressing only scoped numeric comparisons', () => {
    const target = extractIdentityState({ ...TARGET, condition: 'raw', certificationCompany: undefined,
      itemDetails: JSON.stringify({ ...DETAILS, authenticationCompany: undefined }) });
    const candidate = extractIdentityState({ actualCategory: 'pokemon', title: `${TARGET.title} CGC 7` });
    expect(candidate).toMatchObject({ state: 'graded', grade: '7', grader: 'cgc' });
    expect(identityStateConflicts(target, candidate, false, 'pokemon').join('; ')).toMatch(/grade differs/);
    expect(identityStateConflicts(target, candidate, false, 'pokemon', TARGET.itemType)).toEqual([]);
    expect(candidate).toMatchObject({ state: 'graded', grade: '7', grader: 'cgc' });
  });
  it.each(['gradingCompany', 'certificationCompany', 'authenticationCompany'])('keeps %s company binding without a title grader', alias => {
    const target = scoreComparable(TARGET, sale({ title: TARGET.title, normalizedStructuredMetadata: { [alias]: 'PSA' } }));
    expect(target.identityAdmission?.blockerCodes).toContain('CERTIFICATION_ADJACENT');
  });
  it('retains every opposing original company alias rather than selecting the first', () => {
    const scored = scoreComparable(TARGET, sale({ normalizedStructuredMetadata: { authenticationCompany: 'CGC', gradingCompany: 'PSA' } }));
    expect(scored.identityAdmission?.blockerCodes).toContain('UNIVERSAL_IDENTITY_CONFLICT');
  });
  it('suppresses numerical qualifier-only negative signals but retains real physical alteration and signature/lot conflicts', () => {
    const target = extractIdentityState(TARGET);
    const candidate = extractIdentityState({ actualCategory: 'pokemon', title: `${TARGET.title} CGC 7`,
      itemDetails: JSON.stringify({ gradeQualifier: 'Trimmed' }) });
    expect(candidate.negativeSignals).toContain('condition alteration');
    expect(identityStateConflicts(target, candidate, false, 'pokemon', TARGET.itemType)).toEqual([]);
    for (const title of [`${TARGET.title} CGC 7 Trimmed`, `${TARGET.title} CGC 7 Signed by Someone`, `${TARGET.title} CGC 7 Lot of 2`]) {
      const original = extractIdentityState({ actualCategory: 'pokemon', title });
      expect(identityStateConflicts(target, original, false, 'pokemon', TARGET.itemType).length).toBeGreaterThan(0);
    }
  });
});

describe('protected Mercari source through JSON intake and actual Item A', () => {
  it('retains same-company different-grade unopened Match from native review through final valuation', async () => {
    const target = { ...TARGET }; delete target.approvalTargetImageReference;
    const provider = { itemId: 'm100000000002', title: `${TARGET.title} CGC 7`, price: '120.00', currency: 'USD', status: 'sold',
      marketplace: 'mercari', url: 'https://www.mercari.com/us/item/m100000000002/', imageUrl: CANDIDATE_IMAGE,
      gradingCompany: 'CGC',
      itemDetails: { ...DETAILS, gradingCompany: 'CGC', grade: '7', isGraded: 'Yes' } };
    const before = wire({ target, provider });
    external.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
      if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/mercari'
        && (!init?.method || init.method === 'GET') && url.searchParams.get('sold') === 'true'
        && new Headers(init?.headers).get('Authorization') === 'Bearer synthetic-final-authority-provider-key')
        return Response.json({ items: [wire(provider)], scrapedAt: NOW.toISOString(), hasNextPage: false });
      external.denied.push(`${url.origin}${url.pathname}`); throw new Error('Unconfigured external HTTP');
    });
    external.model.mockImplementation(async (request: any) => {
      const parts = request.messages.flatMap((message: any) => Array.isArray(message.content) ? message.content : []);
      const text = parts.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n');
      const index = text.match(/CANDIDATE (\d+)/)?.[1];
      expect(index).toBeDefined(); expect(text).toContain(target.title); expect(text).toContain(provider.title);
      expect(parts.filter((part: any) => part.type === 'image_url').map((part: any) => part.image_url.url)).toEqual([IMAGE, CANDIDATE_IMAGE]);
      return { choices: [{ message: { content: JSON.stringify({ reviews: [{ ...review(), candidateIndex: Number(index) }] }) } }] };
    });
    const packet = wire(await caller().getMercariSoldCompsData({ ...target, imageUrl: IMAGE, approvalTarget: wire(target),
      approvalTargetImageReference: IMAGE, visualReviewVersion: `mercari-${VISUAL_DECISION_CONTRACT_VERSION}` } as any));
    const intake = wire(buildItemAuditSubmission([{ id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet }], 'synthetic-final-authority'));
    expect(intake.submitted).toHaveLength(1);
    const row = intake.submitted[0];
    expect(row.visualReviewFinalDecision).toBe('match'); expect(row.identityApproval, JSON.stringify({ row, ledger: packet.audit.ledger })).toBeTruthy();
    expect(verifyCanonicalObservation(row, { signingKey: KEY, now: NOW }).verified).toBe(true);
    const profile = await audit(row); expect(profile.authoritativeSaleCount).toBe(1); expect(profile.primaryValue).toBe(120);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(external.model).toHaveBeenCalledTimes(1); expect(wire({ target, provider })).toEqual(before);
  });
});
