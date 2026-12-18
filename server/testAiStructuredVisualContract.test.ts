import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';

// Only external boundaries are mocked: no provider, image fetch, or DB access.
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), db: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'structured-visual-contract-test-key' } }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import {
  applyVisualSourceReviews, buildVisualTargetMetadata, filterVisualSourceCandidates,
  normalizeSingleCandidateVisualReview, reconcileStructuredVisualReview,
  type VisualSourceReview,
} from './testAiVisualSourceFilter';
import { loadRegressionFixtures } from './testAiRegressionFixtures';
import {
  createServerFinalIdentityApproval, getVerifiedIdentityApproval,
  sealCanonicalObservation, verifyCanonicalObservation,
} from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { scoreComparable, type MarketSale } from './testAiComparableEngine';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';
import { currentMarketContextAdmission, isConfirmedCurrentMarketVisualMatch } from '../shared/testAiMarketContext';
import type { VisualExecution } from '../shared/testAiVisualExecution';

const fixture = loadRegressionFixtures().find(row => row.id === 'sports-cards-ebay-active-mcgwire-centering')!;
const targetImage = 'https://example.test/structured-contract/target.jpg';
const image = 'https://example.test/structured-contract/candidate.jpg';
const target = { ...fixture.target, category: fixture.category, itemType: fixture.itemType,
  grade: String(fixture.target.grade ?? ''), certificationCompany: fixture.target.certificationCompany ?? undefined,
  itemDetails: JSON.stringify(fixture.target.itemDetails), approvalTargetImageReference: targetImage };
const metadata = buildVisualTargetMetadata(target);
const facts = { ...fixture.candidate.itemDetails, grade: fixture.candidate.grade,
  certificationCompany: fixture.candidate.certificationCompany,
  gradingCompany: fixture.candidate.certificationCompany,
  // This suite's positive control offers one card. The shared immutable audit
  // fixture also contains opposing transaction counts; exercise those below as
  // independent hard holds rather than letting a visual Match erase them.
  quantity: 1, lotQuantity: 1, itemCount: 1, numberOfItems: 1 };
const evidence = {
  slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true,
  dateMatches: true, varietyMatches: true, mintMarkMatches: true, denominationMatches: true,
  autographAssessment: {
    target: { signature: 'unsigned' as const, label: 'ordinary_card_grade' as const,
      labelText: 'PSA 10', observation: 'Controlled target card surface has no added hand autograph.' },
    candidate: { signature: 'unsigned' as const, label: 'ordinary_card_grade' as const,
      labelText: 'PSA 10', observation: 'Controlled candidate card surface has no added hand autograph.' },
  },
};
const difference = { field: 'arbitrary descriptive observation', targetObservation: 'first presentation',
  candidateObservation: 'second presentation', impact: 'material' };
function review(patch: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
    rationale: 'Same card, PSA grader and numeric grade confirmed.', visualEvidence: { ...evidence },
    visualDifferences: [], ...patch };
}
function candidate(patch: Record<string, unknown> = {}): Record<string, any> {
  return { title: fixture.candidate.title, saleId: 'structured-contract-sale', imageUrl: image,
    sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', price: 125,
    itemDetails: { ...facts }, itemSpecifics: { ...facts }, ...patch };
}
const reply = (value: unknown) => ({ choices: [{ message: { content: JSON.stringify(value) } }] });
async function live(value: unknown, candidatePatch: Record<string, unknown> = {}, targetMetadata = metadata) {
  offline.model.mockResolvedValue(reply({ reviews: [value] }));
  const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Synthetic Sports Card Active',
    targetImageUrl: targetImage, targetMetadata,
    listings: [candidate(candidatePatch)] });
  const rows = [...result.listings, ...(result.contextListings ?? [])];
  expect(rows).toHaveLength(1);
  return { result, row: rows[0] };
}
function receipt(patch: Partial<VisualExecution> = {}): VisualExecution {
  return { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
    hardExclusion: false, identity: { result: 'match', origin: 'visual', reviewVerdict: 'match',
      finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'usable_review' }], ...patch };
}
function activeRow(execution = receipt()) {
  return { ...candidate(), category: 'sports_cards', visualReviewStatus: 'match',
    visualReviewFinalDecision: 'match', visualExecution: execution, visualEvidence: { ...evidence }, metadataMatchScore: 100 };
}
const signingKey = 'structured-visual-contract-test-key';
const acquiredAt = new Date('2026-12-01T12:00:00Z');
function completed(decision: 'match' | 'no_match' | 'inconclusive'): MarketSale {
  return { title: '1985 Topps Mark McGwire #401 PSA 10', sourceId: 'sold_comps', saleId: 'structured-contract-sale',
    url: 'https://www.ebay.com/itm/176198504001', price: 125, currency: 'USD', date: '2026-11-30',
    saleStatus: 'completed', priceBasis: 'sold', visualRequirement: 'required',
    visualReviewStatus: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable',
    visualReviewFinalDecision: decision, evidenceDisposition: decision === 'match' ? 'valuation_eligible' : 'warning_review',
    visualReviewRationale: 'The server-owned final visual decision.', visualDifferences: [difference] };
}
function auditedReview(patch: Partial<VisualSourceReview> = {}): VisualSourceReview {
  return review({ visualDifferences: [difference], visualAudit: { imageCount: 1, initialVerdict: 'match',
    initialConfidence: 'high', initialRationale: 'Same card and PSA 10 confirmed.', retryStatus: 'not_needed',
    finalPass: 'initial', initialEvidence: { ...evidence }, finalEvidence: { ...evidence } }, ...patch });
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.model.mockReset();
  offline.db.mockImplementation(() => { throw new Error('Contract tests forbid database access'); });
  offline.fetch.mockImplementation(() => { throw new Error('Contract tests forbid external network'); });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  expect(offline.db).not.toHaveBeenCalled();
  expect(offline.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('Sports Card authoritative structured visual contract', () => {
  it.each([
    { name: 'missing', value: undefined }, { name: 'null', value: null },
    { name: 'uppercase', value: 'MATCH' }, { name: 'unknown enum', value: 'rough_match' },
    { name: 'object', value: { match: true } }, { name: 'boolean', value: true },
  ])('fails closed on a live $name finalDecision even with a legacy match and perfect booleans', async ({ value }) => {
    const raw: Record<string, unknown> = { ...review() };
    if (value === undefined) delete raw.finalDecision; else raw.finalDecision = value;
    const parsed = normalizeSingleCandidateVisualReview({ reviews: [raw] }, 1, 0, true);
    expect(parsed[0]).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
    const { row } = await live(raw);
    expect(offline.model).toHaveBeenCalled();
    expect(row).toMatchObject({ visualReviewFinalDecision: 'inconclusive', visualReviewStatus: 'unreadable' });
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it.each(['empty reviews', 'provider error'] as const)('makes live %s explicitly inconclusive rather than legacy match', async failure => {
    if (failure === 'empty reviews') offline.model.mockResolvedValue(reply({ reviews: [] }));
    else offline.model.mockRejectedValue(new Error('Synthetic provider failure'));
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Synthetic Sports Card Active',
      targetImageUrl: targetImage, targetMetadata: metadata, listings: [candidate()] });
    const row = [...result.listings, ...(result.contextListings ?? [])][0];
    expect(offline.model).toHaveBeenCalled();
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(row.visualExecution?.identity.result).not.toBe('match');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it('requires finalDecision on the actual high-resolution deciding response too', async () => {
    const retry: Record<string, unknown> = { ...review() };
    delete retry.finalDecision;
    offline.model.mockResolvedValueOnce(reply({ reviews: [review({ finalDecision: 'no_match' })] }))
      .mockResolvedValue(reply({ reviews: [retry] }));
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Synthetic Sports Card Active',
      targetImageUrl: targetImage, targetMetadata: metadata, listings: [candidate()] });
    const row = [...result.listings, ...(result.contextListings ?? [])][0];
    expect(offline.model.mock.calls.length).toBeGreaterThan(1);
    expect(row.visualAudit?.finalPass).toBe('high_resolution_retry');
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it.each(['no_match', 'inconclusive'] as const)('never upgrades final %s through legacy recovery despite perfect grade evidence', async finalDecision => {
    const { result, row } = await live(review({ finalDecision, verdict: 'match',
      rationale: 'The PSA 10 numeric grade is clearly readable and matches; holder differences are only presentation.',
      visualDifferences: [difference] }));
    expect(result.reviews[0].finalDecision).toBe(finalDecision);
    expect(row.visualReviewStatus).toBe(finalDecision === 'no_match' ? 'mismatch' : 'unreadable');
    expect(candidateVisualFinalDecision(row)).toBe(finalDecision);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it.each([
    { name: 'the word material', rationale: 'material', differences: [difference] },
    { name: 'arbitrary difference prose', rationale: 'The label is different; material contradiction; candidate is raw and grade differs.',
      differences: [{ field: 'grade', targetObservation: '10', candidateObservation: '9', impact: 'hard material conflict' }] },
    { name: 'empty difference array', rationale: 'Same card identity confirmed.', differences: [] },
  ])('preserves final match despite $name when structured facts agree', async ({ rationale, differences }) => {
    const { row } = await live(review({ verdict: 'mismatch', rationale, visualDifferences: differences }));
    expect(row).toMatchObject({ visualReviewFinalDecision: 'match', visualReviewStatus: 'match' });
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualDifferences ?? []).toEqual(differences);
    expect(isConfirmedCurrentMarketVisualMatch(row)).toBe(true);
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
  });

  it.each([
    { name: 'identity contradiction', patch: { identityMatches: false } },
    { name: 'artwork contradiction', patch: { artworkMatches: false } },
    { name: 'date contradiction', patch: { dateMatches: false } },
    { name: 'variety contradiction', patch: { varietyMatches: false } },
    { name: 'grade contradiction', patch: { gradeMatches: false } },
    { name: 'visibly raw contradiction', patch: { rawOrLooseVisible: true } },
    { name: 'missing numeric grade evidence', patch: { numericGradeVisible: undefined } },
    { name: 'missing identity evidence', patch: { identityMatches: undefined } },
  ])('makes a claimed match inconclusive for $name', async ({ patch }) => {
    const input = review({ visualEvidence: { ...evidence, ...patch } });
    expect(reconcileStructuredVisualReview(input, metadata)).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
    const { row } = await live(input);
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(row.visualReviewStatus).toBe('unreadable');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it('accepts explicit set identity when design evidence is omitted but the visual rationale confirms the same set and card range', async () => {
    const setMetadata = buildVisualTargetMetadata({
      title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
      itemDetails: { itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'No', setType: 'Factory Set' },
    });
    const setReview = {
      candidateIndex: 0, finalDecision: 'match' as const, verdict: 'match' as const, confidence: 'high' as const,
      rationale: 'Both images show the same 1985 Topps Baseball Traded Series factory set box, with matching purple-and-cream Topps design and card-number range 1-T through 132-T. Differences are only viewing angle, framing, and box condition.',
      visualEvidence: { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
        gradeMatches: true, rawOrLooseVisible: true, identityMatches: undefined, setDesignMatches: undefined, setIdentityMatches: true,
        dateMatches: true, varietyMatches: true },
      visualDifferences: [{ field: 'viewing angle and box condition', targetObservation: 'Straight-on clean box.', candidateObservation: 'Angled worn box.', impact: 'Non-material presentation and condition difference.' }],
    };
    expect(reconcileStructuredVisualReview(setReview, setMetadata)).toMatchObject({ finalDecision: 'match', verdict: 'match' });
    const { row } = await live(setReview, { title: '1985 Topps Traded Factory Set', itemDetails: { itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'No', setType: 'Factory Set' }, itemSpecifics: { itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'No', setType: 'Factory Set' } }, setMetadata);
    expect(row).toMatchObject({ visualReviewFinalDecision: 'match', visualReviewStatus: 'match' });
    expect(row.visualEvidence?.setIdentityMatches).toBe(true);
    expect(candidateVisualFinalDecision(row)).toBe('match');
  });

  it('accepts confirmed set-design identity for a raw Sports Card factory set when generic identity evidence is omitted', () => {
    const setMetadata = buildVisualTargetMetadata({
      title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
      itemDetails: { itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'No', setType: 'Factory Set' },
    });
    const setReview = review({
      rationale: 'Both images show the same 1985 Topps Traded factory-set box; the differences are packaging, tape, framing, and condition presentation only.',
      visualEvidence: {
        ...evidence, slabVisible: false, gradingLabelVisible: false, graderVisible: false,
        numericGradeVisible: false, identityMatches: undefined, setDesignMatches: true, setIdentityMatches: true, rawOrLooseVisible: true,
      },
      visualDifferences: [{
        field: 'packaging and framing',
        targetObservation: 'Factory-set box shown nearly straight-on.',
        candidateObservation: 'The same factory-set box shown from above with tape and more worn edges.',
        impact: 'Non-identity presentation and condition difference; the set packaging design and identifying text correspond.',
      }],
    });
    expect(reconcileStructuredVisualReview(setReview, setMetadata)).toMatchObject({ finalDecision: 'match', verdict: 'match' });
  });

  it('keeps a genuine different-set signal blocked even when the rationale uses matching language', () => {
    const setMetadata = buildVisualTargetMetadata({
      title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
      itemDetails: { itemType: 'set', series: 'Topps Traded Set', year: '1985', isGraded: 'No', setType: 'Factory Set' },
    });
    const result = reconcileStructuredVisualReview({
      candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
      rationale: 'The boxes look similar, but the candidate is a different factory set.',
      visualEvidence: { identityMatches: undefined, setIdentityMatches: false, setDesignMatches: false, dateMatches: true, varietyMatches: true, rawOrLooseVisible: true },
    }, setMetadata);
    expect(result).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
  });

  it('fails closed when an explicitly raw target receives a claimed match with a visibly graded candidate', () => {
    const rawMetadata = buildVisualTargetMetadata({ ...target, grade: undefined, certificationCompany: undefined,
      itemDetails: JSON.stringify({ ...fixture.target.itemDetails, isGraded: 'No' }) });
    const result = reconcileStructuredVisualReview(review({ visualEvidence: { ...evidence,
      slabVisible: true, gradingLabelVisible: true, rawOrLooseVisible: false } }), rawMetadata);
    expect(result).toMatchObject({ finalDecision: 'inconclusive', verdict: 'unreadable' });
  });

  it('does not reuse a retained initial match after a failed deciding retry', () => {
    const input = auditedReview();
    input.visualAudit = { ...input.visualAudit!, retryStatus: 'failed', adjudicationStatus: 'unavailable', finalPass: 'initial' };
    const execution = receipt({ state: 'dispatched_inconclusive', attempts: [
      ...receipt().attempts, { ordinal: 2, stage: 'high_resolution_retry', format: 'json_object', outcome: 'error' },
    ] });
    const result = applyVisualSourceReviews([candidate()], [input], 1, { targetMetadata: metadata,
      visualAcceptanceIsFinal: true, executionReceipts: new Map([[0, execution]]) });
    const row = result.listings[0];
    expect(row).toMatchObject({ visualReviewFinalDecision: 'inconclusive', visualReviewStatus: 'unreadable' });
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(row.visualExecution.identity.result).not.toBe('match');
    expect(isConfirmedCurrentMarketVisualMatch(row)).toBe(false);
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it('records an actual failed high-resolution deciding call without recycling its initial positive evidence', async () => {
    offline.model.mockResolvedValueOnce(reply({ reviews: [review({ finalDecision: 'no_match' })] }))
      .mockRejectedValue(new Error('Synthetic retry unavailable'));
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Synthetic Sports Card Active',
      targetImageUrl: targetImage, targetMetadata: metadata, reviewAllImageBearingCandidates: true,
      listings: [candidate()] });
    const row = [...result.listings, ...(result.contextListings ?? [])][0];
    expect(offline.model.mock.calls.length).toBeGreaterThan(1);
    expect(row.visualExecution?.attempts.at(-1)).toMatchObject({ stage: 'high_resolution_retry', outcome: 'error' });
    expect(row.visualAudit).toMatchObject({ retryStatus: 'failed', initialEvidence: evidence });
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });

  it.each([
    { name: 'grade', patch: { title: '1985 Topps Mark McGwire #401 PSA 9',
      itemDetails: { ...facts, grade: '9' }, itemSpecifics: { ...facts, grade: '9' } } },
    { name: 'grader', patch: { title: '1985 Topps Mark McGwire #401 SGC 10',
      itemDetails: { ...facts, gradingCompany: 'SGC', certificationCompany: 'SGC' },
      itemSpecifics: { ...facts, gradingCompany: 'SGC', certificationCompany: 'SGC' } } },
    { name: 'signature', patch: { title: '1985 Topps Mark McGwire #401 PSA 10 Signed Autograph',
      itemDetails: { ...facts, autograph: 'Yes' }, itemSpecifics: { ...facts, autograph: 'Yes' } } },
    { name: 'transaction quantity', patch: {
      itemDetails: { ...facts, itemCount: 2 }, itemSpecifics: { ...facts, itemCount: 2 } } },
  ])('keeps true material $name metadata conflicts hard-excluded even when the model would match', async ({ patch }) => {
    const { result, row } = await live(review(), patch);
    expect(offline.model).not.toHaveBeenCalled();
    expect(row.visualExecution).toMatchObject({ state: 'not_dispatched', selectedForReview: false, hardExclusion: true, attempts: [] });
    expect(candidateVisualFinalDecision(row)).not.toBe('match');
    expect(result.listings).toEqual([]);
    expect(result.contextListings).toHaveLength(1);
    expect(row.valuationEligible).not.toBe(true);
    expect(row.identityApproval).toBeUndefined();
    expect(row.evidenceDisposition).not.toBe('valuation_eligible');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
});

describe('shared authoritative decision receipt binding', () => {
  it('uses a completed latest usable deciding receipt rather than a forged row overlay', () => {
    const row = { ...activeRow(), visualReviewFinalDecision: 'no_match' };
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(isConfirmedCurrentMarketVisualMatch(row)).toBe(true);
  });
  it.each(['error', 'no_decision', 'timed_out', 'started'] as const)('does not borrow initial match when the latest actual attempt is %s', outcome => {
    const execution = receipt({ attempts: [...receipt().attempts,
      { ordinal: 2, stage: 'high_resolution_retry', format: 'json_object', outcome }] });
    expect(candidateVisualFinalDecision(activeRow(execution))).toBe('inconclusive');
    expect(isConfirmedCurrentMarketVisualMatch(activeRow(execution))).toBe(false);
  });
  it('requires the deciding ordinal to identify the latest usable attempt and completed state', () => {
    const attempts = [...receipt().attempts,
      { ordinal: 2, stage: 'high_resolution_retry' as const, format: 'json_object' as const, outcome: 'usable_review' as const }];
    expect(candidateVisualFinalDecision(activeRow(receipt({ attempts })))).toBe('inconclusive');
    const bound = receipt({ attempts, identity: { ...receipt().identity, decidingAttemptOrdinal: 2 } });
    expect(candidateVisualFinalDecision(activeRow(bound))).toBe('match');
    expect(candidateVisualFinalDecision(activeRow({ ...bound, state: 'selected_pending' }))).toBe('inconclusive');
  });
  it('fails closed on malformed explicit receipt decisions instead of falling back to row match', () => {
    const execution = receipt();
    (execution.identity as Record<string, unknown>).finalDecision = 'MATCH';
    expect(candidateVisualFinalDecision(activeRow(execution))).toBe('inconclusive');
    expect(candidateVisualFinalDecision({})).toBeUndefined();
    expect(candidateVisualFinalDecision({ visualReviewFinalDecision: null })).toBe('inconclusive');
  });
});

describe('signed canonical visual decision and forged browser overlays', () => {
  it.each(['dateMatches', 'varietyMatches'] as const)('refuses direct approval signing when deciding %s is false', field => {
    const sale = { ...completed('match'), visualExecution: receipt() };
    const contradictoryEvidence = { ...evidence, [field]: false };
    const input = auditedReview({ visualEvidence: contradictoryEvidence });
    input.visualAudit = { ...input.visualAudit!, initialEvidence: contradictoryEvidence, finalEvidence: contradictoryEvidence };
    const rejected = vi.fn();
    const handle = createServerFinalIdentityApproval({ sale, target, reviewedTarget: target,
      targetImageReference: targetImage, expectedImageReference: targetImage, targetMetadata: metadata,
      review: input, acquiredAt, visualAcceptanceIsFinal: true, onRejected: rejected });
    expect(handle).toBeNull();
    expect(rejected).toHaveBeenCalledWith(expect.stringContaining(`APPROVAL_VISUAL_IDENTITY_CONFLICT: deciding evidence reports false for ${field}`));
    const sealed = sealCanonicalObservation('sold_comps', sale, { signingKey, acquiredAt, identityApproval: handle });
    expect(sealed.identityApproval).toBeUndefined();
    const normalized = normalizeAnalysisMarketSale({ ...sale, provenanceToken: sealed.provenanceToken }, acquiredAt, { signingKey, target });
    expect(normalized.valuationEligible).toBe(false);
  });

  it.each(['dateMatches', 'varietyMatches'] as const)('rejects a correctly re-signed approval with contradictory deciding %s despite positive browser overlays', field => {
    const sale = { ...completed('match'), visualExecution: receipt() };
    const handle = createServerFinalIdentityApproval({ sale, target, reviewedTarget: target,
      targetImageReference: targetImage, expectedImageReference: targetImage, targetMetadata: metadata,
      review: auditedReview(), acquiredAt, visualAcceptanceIsFinal: true });
    expect(handle).not.toBeNull();
    const sealed = sealCanonicalObservation('sold_comps', sale, { signingKey, acquiredAt, identityApproval: handle });
    expect(verifyCanonicalObservation({ ...sale, provenanceToken: sealed.provenanceToken }, { signingKey, now: acquiredAt }).verified).toBe(true);
    const payload = JSON.parse(Buffer.from(sealed.provenanceToken!.split('.')[0], 'base64url').toString('utf8'));
    payload.identityApproval.decidingEvidence[field] = false;
    // Recompute both authentication layers so this tests policy, not a bad signature/hash.
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({
      adapterId: payload.provenance.adapterId, facts: payload.facts, acquiredAt: payload.provenance.acquiredAt,
      identityApproval: payload.identityApproval,
    })).digest('hex');
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', signingKey).update(encoded).digest('base64url');
    const forged = { ...sale, provenanceToken: `${encoded}.${signature}`, visualEvidence: { ...evidence },
      identityApproval: sealed.identityApproval, valuationEligible: true };
    const verified = verifyCanonicalObservation(forged, { signingKey, now: acquiredAt });
    expect(verified.verified).toBe(false);
    expect(verified.reasons).toContain('server identity approval contract or binding is invalid');
    expect(getVerifiedIdentityApproval(verified.sale, target, targetImage)).toBeNull();
    expect(normalizeAnalysisMarketSale(forged, acquiredAt, { signingKey, target }).valuationEligible).toBe(false);
  });

  it.each(['match', 'no_match', 'inconclusive'] as const)('preserves signed %s across verification and normalization despite a forged opposite overlay', decision => {
    const sale = completed(decision);
    const sealed = sealCanonicalObservation('sold_comps', sale, { signingKey, acquiredAt });
    const forged = { ...sale, provenanceToken: sealed.provenanceToken,
      visualReviewFinalDecision: decision === 'match' ? 'no_match' : 'match', visualReviewStatus: 'match',
      visualExecution: receipt(), visualDifferences: [] } as MarketSale;
    const verified = verifyCanonicalObservation(forged, { signingKey, now: acquiredAt });
    expect(verified.verified).toBe(true);
    expect(candidateVisualFinalDecision(verified.sale)).toBe(decision);
    expect(verified.sale.visualReviewFinalDecision).toBe(decision);
    const normalized = normalizeAnalysisMarketSale(forged, acquiredAt, { signingKey, target });
    expect(normalized.sale.visualReviewFinalDecision).toBe(decision);
    // A generic source-only token cannot invent a server visual approval.
    expect(normalized.valuationEligible).toBe(false);
    if (decision !== 'match') expect(scoreComparable(target, normalized.sale).accepted).toBe(false);
  });

  it('retains a real signed match approval and valuation despite forged material difference prose and decision overlay', () => {
    const sale = { ...completed('match'), visualExecution: receipt() };
    const handle = createServerFinalIdentityApproval({ sale, target, reviewedTarget: target,
      targetImageReference: targetImage, expectedImageReference: targetImage, targetMetadata: metadata,
      review: auditedReview(), acquiredAt, visualAcceptanceIsFinal: true });
    expect(handle).not.toBeNull();
    const sealed = sealCanonicalObservation('sold_comps', sale, { signingKey, acquiredAt, identityApproval: handle });
    const forged = { ...sale, provenanceToken: sealed.provenanceToken, visualReviewFinalDecision: 'no_match',
      visualReviewStatus: 'mismatch', visualExecution: receipt({ identity: { result: 'mismatch', origin: 'visual',
        finalDecision: 'no_match', decidingAttemptOrdinal: 1 } }),
      visualDifferences: [{ field: 'grade', targetObservation: '10', candidateObservation: '9', impact: 'material' }] } as MarketSale;
    const verified = verifyCanonicalObservation(forged, { signingKey, now: acquiredAt });
    expect(verified.verified).toBe(true);
    expect(candidateVisualFinalDecision(verified.sale)).toBe('match');
    expect(verified.sale.visualExecution).toEqual(receipt());
    expect(getVerifiedIdentityApproval(verified.sale, target, targetImage)).not.toBeNull();
    const normalized = normalizeAnalysisMarketSale(forged, acquiredAt, { signingKey, target });
    expect(normalized.sale.visualReviewFinalDecision).toBe('match');
    expect(normalized.sale.visualExecution).toEqual(receipt());
    expect(normalized.valuationEligible).toBe(true);
    const comparable = scoreComparable(target, normalized.sale);
    expect(comparable.accepted).toBe(true);
    expect(comparable.visualExecution).toEqual(receipt());
    expect(candidateVisualFinalDecision(comparable)).toBe('match');
  });
});

describe('signed per-image Sports Card autograph consistency', () => {
  it.each(['missing', 'candidate hand-signed', 'target conflicts with original No'] as const)('refuses approval for %s deciding autograph evidence', state => {
    const changed = structuredClone(evidence);
    if (state === 'missing') delete (changed as any).autographAssessment;
    else if (state === 'candidate hand-signed') changed.autographAssessment.candidate.signature = 'hand_signed' as any;
    else {
      changed.autographAssessment.target.signature = 'hand_signed' as any;
      changed.autographAssessment.candidate.signature = 'hand_signed' as any;
    }
    const sale = { ...completed('match'), visualExecution: receipt() };
    const input = auditedReview({ visualEvidence: changed });
    input.visualAudit = { ...input.visualAudit!, initialEvidence: changed, finalEvidence: changed };
    expect(createServerFinalIdentityApproval({ sale, target, reviewedTarget: target,
      targetImageReference: targetImage, expectedImageReference: targetImage, targetMetadata: metadata,
      review: input, acquiredAt, visualAcceptanceIsFinal: true })).toBeNull();
  });

  it.each(['missing', 'candidate hand-signed', 'target conflicts with original No'] as const)('rejects correctly re-signed %s evidence despite compatible browser observations', state => {
    const sale = { ...completed('match'), visualExecution: receipt() };
    const handle = createServerFinalIdentityApproval({ sale, target, reviewedTarget: target,
      targetImageReference: targetImage, expectedImageReference: targetImage, targetMetadata: metadata,
      review: auditedReview(), acquiredAt, visualAcceptanceIsFinal: true });
    expect(handle).not.toBeNull();
    const sealed = sealCanonicalObservation('sold_comps', sale, { signingKey, acquiredAt, identityApproval: handle });
    const good = verifyCanonicalObservation({ ...sale, provenanceToken: sealed.provenanceToken }, { signingKey, now: acquiredAt });
    expect(good.verified).toBe(true);
    expect(good.sale.visualEvidence?.autographAssessment).toEqual(evidence.autographAssessment);
    const payload = JSON.parse(Buffer.from(sealed.provenanceToken!.split('.')[0], 'base64url').toString('utf8'));
    if (state === 'missing') delete payload.identityApproval.decidingEvidence.autographAssessment;
    else if (state === 'candidate hand-signed') payload.identityApproval.decidingEvidence.autographAssessment.candidate.signature = 'hand_signed';
    else {
      payload.identityApproval.decidingEvidence.autographAssessment.target.signature = 'hand_signed';
      payload.identityApproval.decidingEvidence.autographAssessment.candidate.signature = 'hand_signed';
    }
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
      facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const token = `${encoded}.${createHmac('sha256', signingKey).update(encoded).digest('base64url')}`;
    const forged = { ...sale, provenanceToken: token, identityApproval: sealed.identityApproval, visualEvidence: evidence, valuationEligible: true };
    expect(verifyCanonicalObservation(forged, { signingKey, now: acquiredAt }).verified).toBe(false);
    expect(normalizeAnalysisMarketSale(forged, acquiredAt, { signingKey, target }).valuationEligible).toBe(false);
  });
});
