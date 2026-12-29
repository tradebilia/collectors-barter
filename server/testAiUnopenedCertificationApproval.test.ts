import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';

// Explicitly synthetic observations only. No live provider, model, database,
// image verdict or browser authority is used; every application owner is real.
const external = vi.hoisted(() => ({ model: vi.fn(() => { throw new Error('No model calls permitted'); }),
  db: vi.fn(() => { throw new Error('No database access permitted'); }),
  fetch: vi.fn(() => { throw new Error('No network calls permitted'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'unopened-certification-offline-key', appId: 'offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: external.model }));
vi.mock('./db', () => ({ getDb: external.db, requireDb: external.db }));
import { canonicalizeIdentityApprovalTarget, canonicalizeIdentityApprovalCandidateFields,
  identityApprovalTargetsEquivalent, identityApprovalCandidateFieldsCompatible,
  type IdentityApprovalTargetInput } from '../shared/testAiIdentityApprovalTarget';
import { createServerFinalIdentityApproval, sealCanonicalObservation, verifyCanonicalObservation,
  getVerifiedIdentityApproval, MERCARI_UNDATED_SALE_POLICY, MERCARI_REPORTED_SOLD_PRICE_BASIS,
  type ServerFinalIdentityApprovalOptions, type IdentityApprovalV1 } from './testAiCanonicalObservation';
import { buildVisualTargetMetadata, type VisualEvidence, type VisualSourceReview } from './testAiVisualSourceFilter';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { auditItemValuation } from './testAiItemAudit';
import { testAIRouter } from './testAIRouter';
import type { MarketSale } from './testAiComparableEngine';
import type { VisualExecution } from '../shared/testAiVisualExecution';

const NOW = new Date('2026-12-29T12:00:00Z');
const KEY = 'unopened-certification-offline-key';
const IMAGE = 'https://example.test/synthetic-unopened/target.jpg';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const pokemon = { title: '2023 Pokemon Scarlet & Violet Build & Battle Box', category: 'pokemon',
  itemType: 'unopened_product', certificationCompany: 'CGC', itemDetails: {
    productName: 'Scarlet & Violet', productType: 'Build & Battle Box', productFormat: 'Box',
    setName: 'Scarlet & Violet', releaseYear: '2023', edition: 'Standard / Unmarked', language: 'English',
    authenticationCompany: 'CGC', factorySealed: 'Yes', quantity: '1' } };
const sports = { title: '1987 Topps Baseball Wax Box BBCE', category: 'sports_cards',
  itemType: 'Unopened Product', certificationCompany: 'BBCE', itemDetails: {
    productName: 'Topps Baseball', productType: 'Wax', productFormat: 'Box', year: '1987', manufacturer: 'Topps',
    sport: 'Baseball', authenticationCompany: 'BBCE', factorySealed: 'Yes', quantity: '1' } };
const evidence: VisualEvidence = { identityMatches: true, artworkMatches: true, dateMatches: true,
  varietyMatches: true, boxIdentityAssessment: 'same_product' };
function review(patch: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
    rationale: 'Controlled synthetic deciding response confirms the same offered product and certification.',
    visualEvidence: evidence, visualDifferences: [], visualAudit: { imageCount: 1,
      initialVerdict: 'match', initialConfidence: 'high', initialEvidence: evidence, finalEvidence: evidence,
      initialRationale: 'Controlled synthetic product identity assessment.', retryStatus: 'not_needed',
      finalPass: 'initial', adjudicationStatus: 'confirmed' }, ...patch };
}
function receipt(): VisualExecution {
  return { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
    hardExclusion: false, identity: { result: 'match', origin: 'visual', reviewVerdict: 'match',
      finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] };
}
function sale(target: IdentityApprovalTargetInput = pokemon, patch: Partial<MarketSale> = {}): MarketSale {
  return { title: target.title, price: 120, currency: 'USD', date: '2026-12-20T12:00:00Z',
    sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay',
    saleId: 'synthetic-unopened-123', url: 'https://www.ebay.com/itm/176123456789',
    saleStatus: 'completed', priceBasis: 'sold', completedStatusBasis: 'Sold-Comps completed-sale endpoint',
    visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
    visualExecution: receipt(), evidenceDisposition: 'valuation_eligible', evidenceReasons: [],
    // Explicit synthetic provider facts, not inferred from target company/name.
    normalizedStructuredMetadata: { certificationCompany: target.category === 'sports_cards' ? 'BBCE'
      : target.category === 'video_games' ? 'WATA' : 'CGC' },
    saleForm: 'unopened_product', lotQuantity: 1, ...patch };
}
function options(target: IdentityApprovalTargetInput = pokemon, patch: Partial<ServerFinalIdentityApprovalOptions> = {}): ServerFinalIdentityApprovalOptions {
  return { sale: sale(target), target, reviewedTarget: target, targetMetadata: buildVisualTargetMetadata(target),
    targetImageReference: IMAGE, expectedImageReference: IMAGE, review: review(), acquiredAt: NOW, ...patch };
}
function signed(target: IdentityApprovalTargetInput = pokemon, final = false, patch: Partial<ServerFinalIdentityApprovalOptions> = {}) {
  const input = options(target, { visualAcceptanceIsFinal: final, ...patch });
  const reasons: string[] = [];
  const handle = createServerFinalIdentityApproval({ ...input, onRejected: reason => reasons.push(reason) });
  expect(handle, reasons.join('\n')).not.toBeNull();
  const sealed = sealCanonicalObservation('sold_comps', input.sale, { identityApproval: handle, acquiredAt: NOW, signingKey: KEY });
  expect(sealed.identityApproval).toBeDefined();
  return wire({ ...input.sale, ...sealed }) as MarketSale & { identityApproval: IdentityApprovalV1 };
}
function targetForAudit(target: IdentityApprovalTargetInput = pokemon) {
  return { ...target, title: target.title!, category: target.category!, itemType: target.itemType ?? undefined,
    grade: target.grade ?? undefined, condition: target.condition ?? undefined,
    certificationCompany: target.certificationCompany ?? undefined,
    itemDetails: typeof target.itemDetails === 'string' ? target.itemDetails : JSON.stringify(target.itemDetails),
    approvalTargetImageReference: IMAGE };
}
function resign(row: MarketSale, change: (payload: any) => void): MarketSale {
  const payload = JSON.parse(Buffer.from(row.provenanceToken!.split('.')[0], 'base64url').toString());
  change(payload);
  payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
    facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { provenanceToken: `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}` };
}
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubGlobal('fetch', external.fetch); });
afterEach(() => {
  try { expect(external.model).not.toHaveBeenCalled(); expect(external.db).not.toHaveBeenCalled(); expect(external.fetch).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

describe('explicit Unopened Product canonical certification identity', () => {
  it.each([pokemon, sports])('does not infer graded/raw state from certification: $category', target => {
    const before = wire(target), canonical = canonicalizeIdentityApprovalTarget(target);
    expect(canonical.conflicts).toEqual([]); expect(canonical.fields.certificationCompany).toBe(target.certificationCompany);
    expect(canonical.fields.gradedState).toBeUndefined(); expect(canonical.fields.grade).toBeUndefined();
    expect(target).toEqual(before);
    let replay = canonical;
    for (let pass = 0; pass < 4; pass++) {
      replay = canonicalizeIdentityApprovalTarget({ title: replay.fields.title, category: replay.fields.category,
        itemType: replay.fields.itemType, certificationCompany: replay.fields.certificationCompany,
        condition: replay.fields.hardCondition, itemDetails: replay.fields });
      expect(replay).toEqual(canonical);
    }
  });
  it.each(['Unopened Product', 'UNOPENED_PRODUCT', ' unopened-product ', 'UnopenedProduct'])('uses exact formatting-equivalent type %s', itemType => {
    expect(identityApprovalTargetsEquivalent(pokemon, { ...pokemon, itemType })).toBe(true);
  });
  it('ignores numeric grade/state/qualifier requirements before aliases and P0 fallback without deleting originals', () => {
    const stale = { ...pokemon, grade: '9.5', condition: 'raw', itemDetails: { ...pokemon.itemDetails,
      grade: '10', numericGrade: '8', isGraded: 'No', graded: 'Yes', gradingState: 'graded', rawOrGraded: 'raw',
      gradeQualifier: 'OC', qualifier: 'MC', certificationLabelStatus: 'Qualified' } };
    const original = wire(stale), canonical = canonicalizeIdentityApprovalTarget(stale);
    expect(canonical.conflicts).toEqual([]); expect(identityApprovalTargetsEquivalent(pokemon, stale)).toBe(true);
    expect(canonical.fields.certificationCompany).toBe('CGC'); expect(stale).toEqual(original);
  });
  it('binds authentication aliases for Pokémon and rejects independent opposing original companies', () => {
    expect(identityApprovalTargetsEquivalent(pokemon, { ...pokemon, certificationCompany: undefined })).toBe(true);
    for (const alias of ['authenticationCompany', 'gradingCompany', 'grader', 'customCertificationCompany']) {
      const changed = { ...pokemon, itemDetails: { ...pokemon.itemDetails, [alias]: 'PSA' } };
      expect(canonicalizeIdentityApprovalTarget(changed).conflicts).toContain('conflicting certificationCompany');
      expect(identityApprovalTargetsEquivalent(pokemon, changed)).toBe(false);
    }
  });
  it('retains opposing nested original company observations, not just the first projection', () => {
    for (const original of [{ gradingCompany: 'PSA' }, { itemSpecifics: { authenticationCompany: 'PSA' } },
      { localizedAspects: [{ name: 'Authentication Company', value: 'PSA', values: ['CGC'] }] }]) {
      const target = { ...pokemon, itemDetails: { ...pokemon.itemDetails, rawMetadata: original } };
      expect(canonicalizeIdentityApprovalTarget(target).conflicts).toContain('conflicting certificationCompany');
    }
  });
  it.each([{ productName: 'Obsidian Flames' }, { productType: 'Booster Box' }, { productFormat: 'Case' },
    { releaseYear: '2022' }, { factorySealed: 'No' }, { quantity: '2' }, { language: 'Japanese' }, { edition: '1st Edition' }])
  ('binds actual unopened identity independently of grading: %j', patch => {
    expect(identityApprovalTargetsEquivalent(pokemon, { ...pokemon, itemDetails: { ...pokemon.itemDetails, ...patch } })).toBe(false);
  });
  it('does not let candidate type or sealing exempt an individual target', () => {
    for (const itemType of [undefined, 'single_card', 'sealed_box', 'game']) {
      const target = { ...pokemon, itemType, itemDetails: { ...pokemon.itemDetails, grade: '10', isGraded: 'Yes' } };
      expect(canonicalizeIdentityApprovalTarget(target).fields.gradedState).toBe('graded');
    }
    const individual = canonicalizeIdentityApprovalTarget({ category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'CGC' });
    const candidate = canonicalizeIdentityApprovalCandidateFields('pokemon', { itemType: 'unopened_product', grade: '9', gradingCompany: 'CGC' });
    expect(identityApprovalCandidateFieldsCompatible(individual.fields, candidate.fields)).toBe(false);
  });
});

describe('real unopened certification approval, signing, verification and final audit', () => {
  it('retains original certification through sealing when the source projection contains only language and numeric grade', () => {
    const original = sale(pokemon, { normalizedStructuredMetadata: { language: 'English', grade: '7' },
      rawMetadata: { authenticationCompany: 'CGC' } } as Partial<MarketSale>);
    const before = wire(original), reasons: string[] = [];
    const handle = createServerFinalIdentityApproval(options(pokemon, { sale: original, visualAcceptanceIsFinal: true,
      onRejected: reason => reasons.push(reason) }));
    expect(handle, reasons.join('\n')).not.toBeNull();
    const sealed = sealCanonicalObservation('sold_comps', original, { identityApproval: handle, acquiredAt: NOW, signingKey: KEY });
    expect(sealed.identityApproval?.candidateIdentityFields).toEqual({ certificationCompany: 'CGC' });
    const row = wire({ ...original, ...sealed });
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(normalizeAnalysisMarketSale(row, NOW, { target: targetForAudit(), signingKey: KEY }).valuationEligible).toBe(true);
    expect(original).toEqual(before);
  });
  it('does not seal approval after an independently original certification company changes behind a reduced projection', () => {
    const original = sale(pokemon, { normalizedStructuredMetadata: { language: 'English', grade: '7' },
      rawMetadata: { authenticationCompany: 'CGC' } } as Partial<MarketSale>);
    const handle = createServerFinalIdentityApproval(options(pokemon, { sale: original, visualAcceptanceIsFinal: true }));
    expect(handle).not.toBeNull();
    (original as MarketSale & { rawMetadata: { authenticationCompany: string } }).rawMetadata.authenticationCompany = 'PSA';
    const sealed = sealCanonicalObservation('sold_comps', original, { identityApproval: handle, acquiredAt: NOW, signingKey: KEY });
    expect(sealed.identityApproval).toBeUndefined();
  });
  it.each([pokemon, sports])('passes real protected Item A audit with no external calls: $category', async target => {
    const row = signed(target, true);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
      req: { headers: {} } as any, res: {} as any });
    const result = wire(await caller.auditItemValuation(wire({ item: targetForAudit(target), sales: [row] })));
    expect(result.snapshot.profile.authoritativeSaleCount, JSON.stringify(result.snapshot.profile.comparables)).toBe(1);
    expect(result.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  });
  it('carries actual Mercari undated certification-only authority through JSON, normalization and protected audit despite legacy grade differences', async () => {
    const target = { ...pokemon, grade: '10', itemDetails: { ...pokemon.itemDetails, isGraded: 'No' } };
    const original = sale(target, { title: `${pokemon.title} CGC 7`, sourceId: 'mercari_sold_comps', sourceAdapter: 'mercari_sold_comps',
      originMarketplace: 'mercari', saleId: 'synthetic-mercari-unopened', url: 'https://www.mercari.com/us/item/m12345678901/',
      date: null, recency: 'undated', saleDatePolicy: MERCARI_UNDATED_SALE_POLICY,
      completedStatusBasis: MERCARI_REPORTED_SOLD_PRICE_BASIS });
    const reasons: string[] = [];
    const handle = createServerFinalIdentityApproval(options(target, { sale: original, visualAcceptanceIsFinal: true,
      onRejected: reason => reasons.push(reason) }));
    expect(handle, reasons.join('\n')).not.toBeNull();
    const sealed = sealCanonicalObservation('mercari_sold_comps', original, { identityApproval: handle, acquiredAt: NOW, signingKey: KEY });
    const row = wire({ ...original, ...sealed });
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    const normalized = normalizeAnalysisMarketSale(row, NOW, { target: targetForAudit(target), signingKey: KEY });
    expect(normalized.valuationEligible).toBe(true);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
      req: { headers: {} } as any, res: {} as any });
    const audit = await caller.auditItemValuation(wire({ item: targetForAudit(target), sales: [row] }));
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
  });
  it.each([false, true])('admits Pokémon Build & Battle without numeric/slab/raw-loose proof (final=%s)', final => {
    const row = signed(pokemon, final), target = targetForAudit();
    expect(row.identityApproval?.targetFields.gradedState).toBeUndefined();
    expect(row.identityApproval?.targetFields.certificationCompany).toBe('CGC');
    const verified = verifyCanonicalObservation(row, { now: NOW, signingKey: KEY });
    expect(verified.verified, verified.reasons.join('\n')).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, target)).toBeTruthy();
    const normalized = normalizeAnalysisMarketSale(wire(row), NOW, { target, signingKey: KEY });
    expect(normalized.valuationEligible).toBe(true); expect(getVerifiedIdentityApproval(normalized.sale, target)).toBeTruthy();
    const audit = auditItemValuation({ item: target, sales: [wire(row)] }, { now: NOW, signingKey: KEY });
    expect(audit.snapshot.profile.authoritativeSaleCount, JSON.stringify(audit.snapshot.profile.comparables)).toBe(1); expect(audit.snapshot.profile.primaryValue).toBe(120);
    expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  });
  it.each([false, true])('admits Sports BBCE product with same-product evidence, not fabricated grading (final=%s)', final => {
    const row = signed(sports, final), target = targetForAudit(sports);
    const verified = verifyCanonicalObservation(row, { now: NOW, signingKey: KEY });
    expect(verified.verified, verified.reasons.join('\n')).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, target)).toBeTruthy();
    const audit = auditItemValuation({ item: target, sales: [row] }, { now: NOW, signingKey: KEY });
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
  });
  it.each([false, true])('keeps opposing original candidate certification company material (final=%s)', visualAcceptanceIsFinal => {
    const input = options(pokemon, { visualAcceptanceIsFinal,
      candidateIdentityFields: { itemType: 'unopened_product', authenticationCompany: 'CGC', gradingCompany: 'PSA' } });
    expect(createServerFinalIdentityApproval(input)).toBeNull();
  });
  it.each([false, true])('binds original candidate raw-company opposition even after final model acceptance (final=%s)', visualAcceptanceIsFinal => {
    for (const rawMetadata of [{ gradingCompany: 'PSA' }, { itemDetails: { authenticationCompany: 'PSA' } },
      { localizedAspects: [{ name: 'Authentication Company', values: ['CGC', 'PSA'] }] }]) {
      const original = { ...sale(), normalizedStructuredMetadata: { certificationCompany: 'CGC' }, rawMetadata };
      expect(createServerFinalIdentityApproval(options(pokemon, { visualAcceptanceIsFinal, sale: original }))).toBeNull();
    }
  });
  it('keeps absent original company values neutral rather than declaring them malformed', () => {
    signed(pokemon, true, { sale: { ...sale(), rawMetadata: { authenticationCompany: null, gradingCompany: undefined } } as MarketSale });
  });
  it.each([false, true])('retains signed original candidate company through JSON and private-authority transfer (final=%s)', final => {
    const candidateIdentityFields = { authenticationCompany: 'CGC' };
    const original = { ...sale(), normalizedStructuredMetadata: candidateIdentityFields };
    const row = signed(pokemon, final, { sale: original, candidateIdentityFields });
    const verified = verifyCanonicalObservation(row, { now: NOW, signingKey: KEY });
    expect(verified.verified, verified.reasons.join('\n')).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, targetForAudit())).toBeTruthy();
    const normalized = normalizeAnalysisMarketSale(row, NOW, { target: targetForAudit(), signingKey: KEY });
    expect(normalized.valuationEligible).toBe(true);
    const audit = auditItemValuation({ item: targetForAudit(), sales: [row] }, { now: NOW, signingKey: KEY });
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
    const changed = resign(row, payload => { payload.identityApproval.candidateIdentityFields.certificationCompany = 'PSA'; });
    expect(verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY }).verified).toBe(false);
  });
  it('retains only a confirmed same-product deciding retry with its own actual receipt', () => {
    const retry = { ...review().visualAudit!, finalPass: 'high_resolution_retry' as const, retryStatus: 'performed' as const,
      retryVerdict: 'match' as const, retryConfidence: 'high' as const, initialVerdict: 'unreadable' as const };
    const execution = receipt();
    execution.identity.decidingAttemptOrdinal = 2;
    execution.attempts.push({ ordinal: 2, stage: 'high_resolution_retry', format: 'json_schema', outcome: 'usable_review' });
    const row = signed(sports, true, { sale: sale(sports, { visualExecution: execution }), review: review({ visualAudit: retry }) });
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(createServerFinalIdentityApproval(options(sports, { sale: sale(sports, { visualExecution: execution }),
      review: review({ visualAudit: { ...retry, adjudicationStatus: 'unavailable' } }) }))).toBeNull();
  });
  it.each([false, true])('does not require Grade/Is Graded to approve an explicitly certified target (final=%s)', final => {
    const stale = { ...pokemon, grade: '9', itemDetails: { ...pokemon.itemDetails, grade: '10', isGraded: 'Yes', gradedState: 'raw' } };
    const row = signed(stale, final);
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(normalizeAnalysisMarketSale(row, NOW, { target: targetForAudit(stale), signingKey: KEY }).valuationEligible).toBe(true);
    const audit = auditItemValuation({ item: targetForAudit(stale), sales: [row] }, { now: NOW, signingKey: KEY });
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(1);
  });
  it.each(['grade', 'Is Graded', 'Grade Qualifier', 'Slab', 'Grading Label', 'Raw versus Graded'])('does not mistake %s for certification-company opposition', field => {
    signed(pokemon, false, { review: review({ visualDifferences: [{ field, targetObservation: '10',
      candidateObservation: 'Unknown', impact: 'Material grading difference' }] }) });
  });
  it('preserves the Sports manufacturer rejection policy without hiding a real other authenticator', () => {
    const original = { ...sale(sports), normalizedStructuredMetadata: { certificationCompany: 'BBCE' },
      rawMetadata: { authenticationCompany: 'Topps' } };
    const row = signed(sports, true, { sale: original });
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(createServerFinalIdentityApproval(options(sports, { visualAcceptanceIsFinal: true,
      sale: { ...original, rawMetadata: { authenticationCompany: 'PSA' } } as MarketSale }))).toBeNull();
  });
  it.each(['Authentication Company', 'Certification Company', 'Grading Company'])('retains material %s differences', field => {
    expect(createServerFinalIdentityApproval(options(pokemon, { review: review({ visualDifferences: [{ field,
      targetObservation: 'CGC', candidateObservation: 'PSA', impact: 'Material company conflict' }] }) }))).toBeNull();
  });
  it.each([{ currency: 'CAD' }, { price: 0 }, { date: null }, { date: '2027-01-01' }, { sourceId: 'unknown' },
    { saleStatus: 'active' }, { priceBasis: 'unknown' }, { lotQuantity: 2 }, { saleForm: 'lot' },
    { evidenceDisposition: 'context_only' }])('retains independent source/financial/quantity hold: %j', patch => {
    expect(createServerFinalIdentityApproval(options(pokemon, { sale: sale(pokemon, patch as Partial<MarketSale>) }))).toBeNull();
  });
  it.each(['no_match', 'inconclusive'] as const)('never turns %s into Match', finalDecision => {
    expect(createServerFinalIdentityApproval(options(pokemon, { review: review({ finalDecision }) }))).toBeNull();
  });
  it.each(['identityMatches', 'artworkMatches'] as const)('requires nonconflicting material %s evidence', key => {
    const failed = { ...evidence, [key]: false };
    expect(createServerFinalIdentityApproval(options(pokemon, { review: review({ visualEvidence: failed,
      visualAudit: { ...review().visualAudit!, initialEvidence: failed, finalEvidence: failed } }) }))).toBeNull();
  });
  it.each([false, true])('rejects an undispatched or unconfirmed deciding receipt (final=%s)', visualAcceptanceIsFinal => {
    for (const visualExecution of [undefined, { ...receipt(), state: 'not_dispatched', selectedForReview: false, attempts: [] },
      { ...receipt(), attempts: [{ ...receipt().attempts[0], outcome: 'no_decision' }] },
      { ...receipt(), hardExclusion: true }]) {
      expect(createServerFinalIdentityApproval(options(pokemon, { visualAcceptanceIsFinal,
        sale: sale(pokemon, { visualExecution } as Partial<MarketSale>) }))).toBeNull();
    }
  });
  it('keeps target-image, target-product and target-company binding through JSON and final audit', () => {
    const row = signed(pokemon, true);
    const changes = [{ ...targetForAudit(), approvalTargetImageReference: 'https://example.test/changed.jpg' },
      targetForAudit({ ...pokemon, certificationCompany: 'PSA', itemDetails: { ...pokemon.itemDetails, authenticationCompany: 'PSA' } }),
      targetForAudit({ ...pokemon, itemDetails: { ...pokemon.itemDetails, productName: 'Different release' } }),
      targetForAudit({ ...pokemon, itemDetails: { ...pokemon.itemDetails, factorySealed: 'No' } }),
      targetForAudit({ ...pokemon, itemDetails: { ...pokemon.itemDetails, quantity: '2' } })];
    for (const item of changes) {
      expect(normalizeAnalysisMarketSale(wire(row), NOW, { target: item, signingKey: KEY }).valuationEligible).toBe(false);
      expect(auditItemValuation({ item, sales: [wire(row)] }, { now: NOW, signingKey: KEY }).snapshot.profile.authoritativeSaleCount).toBe(0);
    }
    expect(createServerFinalIdentityApproval(options(pokemon, { expectedImageReference: 'https://example.test/changed.jpg' }))).toBeNull();
  });
  it('does not grant unsigned, modified-price or copied public approval authority', () => {
    const row = signed(pokemon, true), target = targetForAudit();
    expect(normalizeAnalysisMarketSale({ ...row, price: 99999 }, NOW, { target, signingKey: KEY }).sale.price).toBe(120);
    for (const provenanceToken of [null, row.provenanceToken!.replace(/.$/, 'x')]) {
      const forged = { ...row, provenanceToken };
      expect(normalizeAnalysisMarketSale(forged, NOW, { target, signingKey: KEY }).valuationEligible).toBe(false);
    }
    const verified = verifyCanonicalObservation(row, { now: NOW, signingKey: KEY });
    expect(getVerifiedIdentityApproval({ ...verified.sale }, target)).toBeNull();
  });
  it('strict verifier independently rejects re-signed missing execution and conflicting identity evidence', () => {
    const row = signed(pokemon, true);
    for (const change of [(payload: any) => { delete payload.facts.finalVisualExecution; },
      (payload: any) => { payload.identityApproval.decidingEvidence.identityMatches = false; },
      (payload: any) => { payload.identityApproval.targetFields.certificationCompany = 'PSA'; }]) {
      const changed = resign(row, change);
      expect(verifyCanonicalObservation(changed, { now: NOW, signingKey: KEY }).verified).toBe(false);
    }
  });
  it('keeps Sports paired-certification sealing separate from actual opened-product opposition', () => {
    const canonical = canonicalizeIdentityApprovalTarget({ ...sports, itemDetails: { ...sports.itemDetails, factorySealed: 'No' } });
    const compatible = canonicalizeIdentityApprovalCandidateFields('sports_cards', {
      itemType: 'unopened_product', authenticationCompany: 'BBCE', factorySealed: 'Yes' }, sports.itemType);
    expect(identityApprovalCandidateFieldsCompatible(canonical.fields, compatible.fields)).toBe(true);
    expect(identityApprovalCandidateFieldsCompatible(canonical.fields, { ...compatible.fields, hardCondition: 'opened' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(canonical.fields, { ...compatible.fields, certificationCompany: 'PSA' })).toBe(false);
  });
  it('individual graded Pokémon cards and sealed video games retain numerical grading gates', () => {
    const card = { title: 'Charizard', category: 'pokemon', itemType: 'single_card', grade: '10', certificationCompany: 'CGC',
      itemDetails: { cardName: 'Charizard', setName: 'Base Set', cardNumber: '4', isGraded: 'Yes' } };
    const game = { title: 'Zelda NES', category: 'video_games', itemType: 'game', grade: '9', certificationCompany: 'WATA',
      itemDetails: { gameTitle: 'Zelda', platform: 'NES', sealed: 'Yes', isGraded: 'Yes' } };
    for (const target of [card, game]) {
      expect(canonicalizeIdentityApprovalTarget(target).fields.gradedState).toBe('graded');
      expect(createServerFinalIdentityApproval(options(target))).toBeNull();
      const graded = { ...evidence, slabVisible: true, gradingLabelVisible: true, graderVisible: true,
        numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false };
      expect(createServerFinalIdentityApproval(options(target, { review: review({ visualEvidence: graded,
        visualAudit: { ...review().visualAudit!, initialEvidence: graded, finalEvidence: graded } }) }))).not.toBeNull();
    }
  });
});
