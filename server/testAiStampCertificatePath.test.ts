import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'stamp-certificate-synthetic-key', appId: 'synthetic',
  openaiApiUrl: 'https://openai.example.test/v1', openaiApiKey: 'synthetic-only',
  forgeApiUrl: 'https://forge.example.test', forgeApiKey: 'synthetic-only',
} }));
import { filterVisualSourceCandidates, buildVisualTargetMetadata, isStampNumericCertificateMetadata } from './testAiVisualSourceFilter';
import { annotateSoldComparableCandidate, sealSoldCompsFinalVisualListings, testAIRouter } from './testAIRouter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { FINAL_VISUAL_ACCEPTANCE_POLICY, verifyCanonicalObservation, getVerifiedIdentityApproval, transferVerifiedIdentityApproval } from './testAiCanonicalObservation';

const targetImage = 'https://example.test/stamps/595-target.png';
const candidateImage = 'https://example.test/stamps/595-candidate.jpg';
const target = {
  title: 'US Scott #595 Mint NH OG Stamp w/ XF 90 Grade PSE Cert', category: 'stamps',
  itemType: 'single_stamp', grade: '90', certificationCompany: 'PSE', condition: 'mint',
  itemDetails: JSON.stringify({ centering: 'XF', country: 'United States', gum: 'OG', hinged: 'Never Hinged',
    isGraded: 'yes', mintOrUsed: 'Mint', quantity: '1', scottNumber: '595', stampGrade: 'XF', year: '1923' }),
  approvalTargetImageReference: targetImage,
};
const title = 'drbobstamps US Scott #595 Mint NH OG Stamp w/ XF 90 Grade PSE Cert SMQ is $850';
const original = {
  title, imageUrl: candidateImage, imageUrls: [candidateImage], price: 521, soldPrice: 521,
  currency: 'USD', date: '2026-10-07', endedAt: '2026-10-07', saleId: '800640255908',
  url: 'https://www.ebay.com/itm/800640255908', sourceId: 'sold_comps', originMarketplace: 'eBay',
  saleStatus: 'completed' as const, completedStatusBasis: 'Sold-Comps completed-sale endpoint',
  priceBasis: 'sold' as const, saleForm: null, lotQuantity: null,
  evidenceReasons: [],
};
const pixels = { identityMatches: true, artworkMatches: true, slabVisible: false, gradingLabelVisible: false,
  graderVisible: false, numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: true };
const now = new Date('2026-11-20T19:00:00Z');
let requests: Array<Record<string, any>>;
let fetchMock: ReturnType<typeof vi.fn>;
function respond(verdict = 'match', confidence = 'high', rationale = 'Visible Stamp identity matches; PSE and XF 90 are explicitly declared in the candidate title.', evidence = pixels) {
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)); requests.push(request);
    const text = JSON.stringify(request.messages);
    const index = Number(text.match(/exactly one JSON review for candidate (\d+)/)?.[1] ?? 0);
    const content = JSON.stringify({ reviews: [{ candidateIndex: index, verdict, confidence,
      rationale, visualDifferences: [], visualEvidence: evidence }] });
    return new Response(JSON.stringify({ id: 'synthetic', model: 'gpt-6-luna', choices: [{ finish_reason: 'stop',
      message: { role: 'assistant', content } }] }), { status: 200 });
  });
}
async function run(overrides: Record<string, unknown> = {}) {
  const metadata = buildVisualTargetMetadata(target);
  const filtered = await filterVisualSourceCandidates({ sourceRole: 'ebay', reviewBudgetRole: 'sold_source',
    sourceLabel: 'eBay Sold-Comps', visualProvider: 'openai', targetImageUrl: targetImage,
    targetMetadata: metadata, listings: [{ ...original, ...overrides }] });
  const row = filtered.listings[0] ?? filtered.contextListings?.[0];
  expect(row).toBeDefined();
  const annotated = annotateSoldComparableCandidate(row, { category: 'stamps', targetItemType: 'single_stamp',
    certificationCompany: 'PSE', targetGrade: 90, targetNumber: '595', targetPlayer: null,
    statedTradeValue: 1010, targetMetadata: metadata, visualReviewRequired: true });
  const sealed = sealSoldCompsFinalVisualListings([annotated], { target, reviewedTarget: target, targetMetadata: metadata,
    targetImageReference: targetImage, expectedImageReference: targetImage, query: target.title, acquiredAt: now,
    signingKey: 'stamp-certificate-synthetic-key' });
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed',
    packet: { listings: sealed, visualFilter: filtered, audit: { ledger: sealed } } }]);
  const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
  const result = await caller.auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(intake.submitted)) });
  return { row, filtered, sealed: sealed[0], intake, result, caller };
}
beforeEach(() => {
  // Freeze Date only: real HTTP timeout/retry timers still run, and acquisition
  // and actual RPC valuation share one clock instead of expiring this fixture.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  requests = []; fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); respond();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('numeric PSE Stamp certificate: HTTP request through actual valuation intake', () => {
  it.each(['high', 'medium'])('uses one %s-confidence initial match without inventing slab pixels', async confidence => {
    respond('match', confidence);
    const { row, sealed, result } = await run();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ model: 'gpt-6-luna', max_completion_tokens: 3000,
      response_format: { type: 'json_schema' } });
    expect(requests[0]).not.toHaveProperty('temperature');
    const prompt = JSON.stringify(requests[0].messages);
    expect(prompt).toContain('STAMP NUMERIC CERTIFICATE POLICY');
    expect(prompt).toContain('explicit, unambiguous CANDIDATE title/structured grading facts');
    expect(prompt).toContain('not set slabVisible');
    expect(prompt).toContain(title);
    expect(row.visualReviewStatus).toBe('match');
    expect(row.visualAudit).toMatchObject({ initialVerdict: 'match', finalPass: 'initial', retryStatus: 'not_needed',
      initialEvidence: pixels });
    expect(row.visualExecution).toMatchObject({ state: 'completed', identity: { result: 'match' } });
    expect(row.visualExecution?.attempts).toHaveLength(1);
    expect(sealed.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    expect(sealed.validationErrors).toEqual([]);
    expect(sealed.approvalFailure).toBeUndefined();
    expect(result.snapshot.profile.primaryValue, JSON.stringify(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission)).toBe(521);
    const comp = result.snapshot.profile.comparables[0];
    expect(comp.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
    expect(candidateFinalDecision({ ...sealed, valuationUse: comp.valuationUse }).label).toBe('USED IN VALUATION');
  });

  it('preserves a genuine grade alongside a PSE date through signed valuation intake without rewriting the title', async () => {
    const datedTitle = title.replace('PSE Cert', 'PSE (09/13) Cert');
    const { row, sealed, result } = await run({ title: datedTitle });
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests[0].messages)).toContain('STAMP CERTIFICATE DATE');
    expect(row.title).toBe(datedTitle);
    expect(sealed.title).toBe(datedTitle);
    expect(row.metadataFieldComparisons?.find((field: any) => field.fieldKey === 'grade')?.titleDerivedValue).toBe('XF90');
    expect(sealed.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    expect(result.snapshot.profile.primaryValue).toBe(521);
  });

  it('keeps a date-only PSE certificate unknown instead of inventing a grade or final approval', async () => {
    respond('unreadable', 'high', 'PSE certification is declared, but the certificate date is not a numeric grade.');
    const { row, sealed, result } = await run({ title: title.replace('XF 90 Grade PSE Cert', 'PSE (09/13) Cert') });
    expect(requests.length).toBeGreaterThan(0);
    expect(row.visualReviewRationale).not.toContain('different numeric grade');
    for (const request of requests) expect(JSON.stringify(request.messages)).toContain('STAMP CERTIFICATE DATE');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });

  it('uses the corrected focused high-resolution HTTP payload and accepts a usable retry without changing the initial-match shortcut', async () => {
    const responseIndex = (request: any) => Number(JSON.stringify(request.messages).match(/exactly one JSON review for candidate (\d+)/)?.[1] ?? 0);
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)); requests.push(request);
      const retry = requests.length > 1;
      if (retry) {
        expect(request).toMatchObject({ model: 'gpt-6-luna', reasoning_effort: 'low', max_completion_tokens: 3000 });
        expect(request).not.toHaveProperty('reasoning');
        expect(request).not.toHaveProperty('temperature');
        expect(JSON.stringify(request.messages)).toContain('"detail":"high"');
      }
      const content = JSON.stringify({ reviews: [{ candidateIndex: responseIndex(request), verdict: retry ? 'match' : 'mismatch',
        confidence: 'high', rationale: retry ? 'The high-resolution image confirms the same Stamp; the genuine PSE grade 90 is declared.'
          : 'The candidate appears to be a different Stamp design and needs a closer image review.', visualDifferences: [],
        visualEvidence: retry ? pixels : { ...pixels, identityMatches: false, artworkMatches: false } }] });
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] }), { status: 200 });
    });
    const { row, sealed, result } = await run();
    expect(requests).toHaveLength(2);
    expect(row.visualReviewStatus).toBe('match');
    expect(row.visualAudit?.finalPass).toBe('high_resolution_retry');
    expect(sealed.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    expect(result.snapshot.profile.primaryValue).toBe(521);
  });

  it('retains approval when the actual browser rationale truncates at a trailing space', async () => {
    respond('match', 'high', 'The visible stamp design matches: both images show a red U.S. two-cent Washington stamp with the same portrait, lettering, denomination, and overall design. The candidate title explicitly states PSE and numeric grade 90, supporting the required certifier and grade. The stamp is shown exposed in the candidate image, but for this stamp review that presentation alone does not establish it is uncertified or ungraded.');
    const { sealed, result } = await run();
    expect(sealed.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.verification).toBe('verified');
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
    expect(result.snapshot.profile.primaryValue).toBe(521);
    expect(requests).toHaveLength(1);
  });

  it.each([' ', '\t', '\n'])('preserves exact signed rationale at a %j clipping boundary but rejects changed bound text', async whitespace => {
    const prefix = 'Visible Stamp identity matches; PSE grade 90 is declared. ';
    const rationale = prefix + 'x'.repeat(299 - prefix.length) + whitespace + 'More visible identity detail.';
    respond('match', 'high', rationale);
    const { sealed, result } = await run();
    expect(result.snapshot.profile.primaryValue).toBe(521);
    const verified = verifyCanonicalObservation(sealed, { now, signingKey: 'stamp-certificate-synthetic-key' });
    expect(verified.verified).toBe(true);
    if (!verified.verified) throw new Error('Synthetic provenance should verify');
    expect(verified.sale.visualReviewRationale).toHaveLength(300);
    expect(verified.sale.visualReviewRationale?.endsWith(whitespace)).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, target)).toBeTruthy();
    const successor = { ...verified.sale };
    expect(transferVerifiedIdentityApproval(verified.sale, successor)).toBe(true);
    expect(getVerifiedIdentityApproval(successor, target)).toBeTruthy();
    successor.visualReviewRationale = `Different identity observation${successor.visualReviewRationale?.slice(30)}`;
    expect(getVerifiedIdentityApproval(successor, target)).toBeNull();
    expect(transferVerifiedIdentityApproval(verified.sale, successor)).toBe(false);
    const trimmedSuccessor = { ...verified.sale };
    expect(transferVerifiedIdentityApproval(verified.sale, trimmedSuccessor)).toBe(true);
    trimmedSuccessor.visualReviewRationale = trimmedSuccessor.visualReviewRationale?.trimEnd() ?? null;
    expect(getVerifiedIdentityApproval(trimmedSuccessor, target)).toBeNull();
    expect(transferVerifiedIdentityApproval(verified.sale, trimmedSuccessor)).toBe(false);
    expect(requests).toHaveLength(1);
  });

  it('retains unknown grade/certifier evidence rather than calling an exposed Stamp a hard raw conflict', async () => {
    respond('unreadable', 'high', 'The Stamp design matches, but a PF-only certificate does not establish the required PSE numeric grade 90.');
    const { sealed, result } = await run({ title: 'US Scott #595, 1923-26, Unused, OG, MNH, PF Cert' });
    expect(sealed.evidenceReasons?.join(' ')).not.toContain('visually raw/ungraded while the target is graded');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
    expect(requests).toHaveLength(1);
    expect(sealed.approvalFailure?.code).toBe('APPROVAL_VISUAL_REVIEW_NOT_MATCH');
    expect(sealed.approvalFailure?.detail).toContain('does not establish the required PSE numeric grade 90');
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.verification).toBe('verified');
  });

  it('does not report XF 90 Grade PSE Cert as an unstated grade when images remain uncertain', async () => {
    respond('unreadable', 'low', 'The grade is declared, but the image is too blurred to confirm Stamp identity.');
    const { sealed, result } = await run();
    expect(sealed.evidenceReasons?.join(' ')).not.toContain('grade is not stated or cannot be normalized');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });

  it.each([
    [{ title: title.replace('90 Grade', '85 Grade') }, 'different numeric grade'],
    [{ title: title.replace('90 Grade', '95 Grade') }, 'different numeric grade'],
    [{ title: title.replace('Scott #595', 'Scott #596') }, 'Scott/catalog number differs'],
    [{ title: 'US Scott #595 1923 raw ungraded stamp' }, 'Grading state differs'],
  ] as const)('preserves explicit previsual grading/identity conflicts: %j', async (overrides, reason) => {
    const { row, sealed, result } = await run(overrides);
    expect(requests).toHaveLength(0);
    expect(row.visualReviewStatus).toBe('mismatch');
    expect(sealed.evidenceReasons?.join(' ')).toContain(reason);
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('VISUAL_MISMATCH');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });

  it('retains the explicit ASG certifier conflict before review without manufacturing a visual match', async () => {
    const { row, sealed, result } = await run({ title: title.replace('PSE Cert', 'ASG Cert') });
    expect(requests).toHaveLength(0);
    expect(row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true, reasonCode: 'universal_pre_visual_hold' });
    expect(row.visualReviewRationale).toContain('Grading company differs');
    expect(row.visualReviewRationale).toContain('ASG');
    expect(row.visualReviewStatus).toBe('not_reviewed');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('SOURCE_DISPOSITION_RESTRICTIVE');
  });

  it.each([
    { certificationCompany: 'PSE', grader: 'ASG' },
    { certificationCompany: 'PSE', gradingCompany: 'ASG' },
    { certificationCompany: 'PSE', itemSpecifics: { grader: 'ASG' } },
    { normalizedStructuredMetadata: { certificationCompany: 'PSE' }, rawMetadata: { certificationCompany: 'ASG' } },
  ])('preserves competing structured certifiers in the actual initial and retry prompts: %j', async overrides => {
    respond('unreadable', 'high', 'The candidate declares both PSE and ASG; the certifier is contradictory and requires manual review.');
    const { sealed, result } = await run(overrides);
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      const prompt = JSON.stringify(request.messages);
      expect(prompt).toContain('STAMP NUMERIC CERTIFICATE POLICY');
      expect(prompt).toContain('PSE');
      expect(prompt).toContain('ASG');
      expect(prompt).toContain('never select just the first');
    }
    expect(sealed.identityApproval).toBeUndefined();
    expect(sealed.approvalFailure?.code).toBe('APPROVAL_VISUAL_REVIEW_NOT_MATCH');
    expect(result.snapshot.profile.primaryValue).toBeNull();
    expect(result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.verification).toBe('verified');
  });

  it('retains PSE-only certificate evidence when no numeric grade is declared', async () => {
    respond('unreadable', 'high', 'PSE certification is declared, but no numeric grade is provided.');
    const { sealed, result } = await run({ title: title.replace('XF 90 Grade ', '') });
    expect(requests.length).toBeGreaterThan(0);
    expect(sealed.identityApproval).toBeUndefined();
    expect(sealed.approvalFailure?.detail).toContain('no numeric grade');
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });

  it('preserves a genuine deciding visual identity mismatch and applies the Stamp policy to any retry', async () => {
    respond('mismatch', 'high', 'The candidate is a different Stamp design.', { ...pixels, identityMatches: false, artworkMatches: false });
    const { sealed, result } = await run();
    expect(requests.length).toBeGreaterThan(0);
    expect(sealed.approvalFailure?.code).toBe('APPROVAL_VISUAL_REVIEW_NOT_MATCH');
    expect(sealed.approvalFailure?.detail).toContain('different Stamp design');
    expect(result.snapshot.profile.primaryValue).toBeNull();
    expect(sealed.identityApproval).toBeUndefined();
    for (const request of requests) expect(JSON.stringify(request.messages)).toContain('STAMP NUMERIC CERTIFICATE POLICY');
  });

  it.each([
    [{ currency: 'CAD' }, 'UNSUPPORTED_CURRENCY', 1],
    [{ price: -1, soldPrice: -1 }, 'INVALID_PRICE', 1],
    [{ saleForm: 'bundle', lotQuantity: 2 }, 'TRANSACTION_LOT_CONFLICT', 0],
    [{ date: null, endedAt: null }, 'INVALID_DATE', 1],
    [{ saleId: null, url: null }, 'TRANSACTION_IDENTITY_MISSING', 1],
  ] as const)('keeps the exact transaction/economic blocker: %j', async (overrides, code, dispatches) => {
    const { row, sealed, result } = await run(overrides);
    const admission = result.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission;
    expect(requests).toHaveLength(dispatches);
    expect(row.visualReviewStatus).toBe(dispatches ? 'match' : 'not_reviewed');
    expect(admission?.verification).toBe('verified');
    expect(admission?.blockerCodes).toContain(code);
    expect(admission?.blockerCodes).not.toContain('PROVENANCE_UNVERIFIED');
    expect(sealed.identityApproval).toBeUndefined();
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });

  it.each([
    { grade: '95' },
    { approvalTargetImageReference: 'https://example.test/stamps/different-target.png' },
  ])('requires the same target and image at actual valuation: %j', async changedTarget => {
    const { result, caller, intake } = await run();
    expect(result.snapshot.profile.primaryValue).toBe(521);
    const changed = await caller.auditItemValuation({ item: { ...target, ...changedTarget }, sales: JSON.parse(JSON.stringify(intake.submitted)) });
    expect(changed.snapshot.profile.primaryValue).toBeNull();
    expect(changed.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
    expect(requests).toHaveLength(1);
  });

  it('rejects a changed signature on the exact otherwise-approved Stamp row', async () => {
    const { result, caller, intake } = await run();
    expect(result.snapshot.profile.primaryValue).toBe(521);
    const sales = JSON.parse(JSON.stringify(intake.submitted));
    const [payload, signature] = sales[0].provenanceToken.split('.');
    sales[0].provenanceToken = `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const changed = await caller.auditItemValuation({ item: target, sales });
    expect(changed.snapshot.profile.primaryValue).toBeNull();
    expect(changed.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('PROVENANCE_UNVERIFIED');
    expect(requests).toHaveLength(1);
  });

  it('keeps approval expiry fail-closed rather than relaxing it for Stamp matches', async () => {
    const { result, caller, intake } = await run();
    expect(result.snapshot.profile.primaryValue).toBe(521);
    vi.setSystemTime(new Date('2026-11-20T20:00:00Z'));
    const expired = await caller.auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(intake.submitted)) });
    expect(expired.snapshot.profile.primaryValue).toBeNull();
    expect(expired.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('PROVENANCE_UNVERIFIED');
    expect(requests).toHaveLength(1);
  });

  it('does not enable certificate policy for other categories, unknown grades, lots, or explicit ungraded targets', () => {
    expect(isStampNumericCertificateMetadata(buildVisualTargetMetadata(target))).toBe(true);
    for (const other of [{ ...target, category: 'comics' }, { ...target, grade: '' }, { ...target, itemType: 'collection_lot' },
      ...['90/95', '90?', '-90', '101'].map(grade => ({ ...target, grade })),
      { ...target, itemDetails: JSON.stringify({ isGraded: 'no' }) }]) {
      expect(isStampNumericCertificateMetadata(buildVisualTargetMetadata(other))).toBe(false);
    }
  });
});
