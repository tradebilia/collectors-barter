import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHash, createHmac } from 'node:crypto';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Wax-box-bottom route tests forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'wax-box-bottom-route-signing-key', appId: 'wax-box-bottom-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION } from '../shared/testAiSportsCardBoxPolicy';

type Row = Record<string, any>;
const NOW = new Date('2026-12-14T03:05:00Z');
const KEY = 'wax-box-bottom-route-signing-key';
const MARKER = 'WAX BOX BOTTOM PRINTING POLICY';
const TITLE = '1986-87 O-PEE-CHEE WAX BOX GRETZKY BOX BOTTOM BBCE AUTHENTIC';
const TARGET_IMAGE = 'https://example.test/wax-box-bottom-target.jpg';
const IMAGE = 'https://example.test/wax-box-bottom-candidate.jpg';
const DETAILS = { productName: 'O-Pee-Chee', manufacturer: 'O-Pee-Chee', sport: 'Hockey',
  year: '1987', productFormat: 'Box', isGraded: 'No' };
const EVIDENCE = { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
  gradeMatches: true, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true, dateMatches: true,
  varietyMatches: true, boxIdentityAssessment: 'same_product' };
const BOTTOM_DIFFERENCES = [
  { field: 'bottom printing', targetObservation: 'Bottom printing depicts Patrick Roy with different player text.',
    candidateObservation: 'Bottom printing depicts Wayne Gretzky with different artwork and player text.',
    impact: 'Random same-year bottom printing; not a card identity or product variety difference.' },
  { field: 'framing', targetObservation: '1987 O-Pee-Chee Hockey box panel shown straight on.',
    candidateObservation: 'Close crop of the same product with a seller watermark; packs and all panels are not visible.',
    impact: 'Presentation only; not independent evidence of detached, empty, or missing contents.' },
];
const MATCH = { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'Independent synthetic visual review confirms the same BBCE-authenticated 1987 O-Pee-Chee Hockey box product and compatible contents. Same-year bottom players, illustrations and text are random printing. GRETZKY BOX BOTTOM marketing and crop alone do not create contents uncertainty; every panel and pack need not be visible. Neither product is numerically graded.',
  visualDifferences: BOTTOM_DIFFERENCES, visualEvidence: EVIDENCE };
// Controlled reproduction of the reported screenshot decision, NOT a claim of a live model run.
// The reported card was rank 22 / score 60; this one-candidate harness does not fabricate that ranking.
const SCREENSHOT_INCONCLUSIVE = { ...MATCH, finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'medium',
  rationale: 'The images closely match 1987 O-Pee-Chee Hockey artwork with Patrick Roy. Neither shows a grading slab or label. The title GRETZKY BOX BOTTOM and cropped panel supposedly cannot establish the complete product rather than a box-bottom collectible, so offered contents remain unresolved.',
  visualEvidence: { ...EVIDENCE, boxIdentityAssessment: 'unresolved' } };
const FORM_ONLY = { ...SCREENSHOT_INCONCLUSIVE, finalDecision: 'no_match', verdict: 'mismatch',
  visualEvidence: { ...EVIDENCE, boxIdentityAssessment: 'form_or_presentation_only' } };
const DIFFERENT = { ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
  rationale: 'Actual independently visible offered collectible or contents conflict, not inferred from random bottom printing, generic BOX BOTTOM wording, or cropped image boundaries.',
  visualEvidence: { ...EVIDENCE, identityMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row & { title: string; category: string; itemType: string; itemDetails: string };
let provider: Row;
let responses: Array<Row | null>;
let providerCalls: number;
let prompts: string[];

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', 'wax-box-bottom-route-api-key'); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: '1987 O-Pee-Chee Hockey Box', category: 'sports_cards', itemType: 'unopened_product',
    certificationCompany: 'BBCE', itemDetails: JSON.stringify(DETAILS) };
  provider = { title: TITLE, itemId: '176198607029', url: 'https://www.ebay.com/itm/176198607029',
    soldPrice: '3850.00', soldCurrency: 'USD', buyingFormat: 'buyItNow', listingType: 'sold',
    endedAt: '2026-11-30', thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE };
  responses = [structuredClone(MATCH)]; providerCalls = 0; prompts = [];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && (init?.method === undefined || init.method === 'GET')
      && new Headers(init?.headers).get('Authorization') === 'Bearer wax-box-bottom-route-api-key') {
      return new Response(JSON.stringify({ items: ++providerCalls === 1 ? [structuredClone(provider)] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only the mocked external Sold-Comps provider is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    prompts.push(text);
    expect(parts.filter(part => part.type === 'image_url').map(part => part.image_url.url)).toEqual([TARGET_IMAGE, IMAGE]);
    expect(text).toContain(target.title);
    // Every actual deciding prompt must retain the product title, including rebuilt grading retries.
    expect(text).toContain(provider.title);
    const index = text.match(/CANDIDATE (\d+)/)?.[1]; expect(index).toBeDefined();
    const response = responses.length > 1 ? responses.shift()! : responses[0];
    return { choices: [{ message: { content: JSON.stringify({ reviews: response === null ? [] : [{ ...response, candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route() {
  const originalTarget = structuredClone(target), originalProvider = structuredClone(provider);
  const packet = wire(await caller().getSoldCompsData({ ...target, imageUrl: TARGET_IMAGE, approvalTarget: target,
    approvalTargetImageReference: TARGET_IMAGE,
    visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4` } as any)) as Row;
  expect(packet.error).toBeNull(); expect(packet.audit.ledger).toHaveLength(1);
  expect(target).toEqual(originalTarget); expect(provider).toEqual(originalProvider);
  const row = packet.audit.ledger[0] as Row;
  const runId = 'wax-box-bottom-real-route-item-a';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId);
  expect(intake.submitted).toHaveLength(1);
  const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted }));
  expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }) }));
  return { packet, row, intake, profile, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function assertPolicy(expectedCalls: number) {
  expect(prompts).toHaveLength(expectedCalls);
  expect(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION).toContain(MARKER);
  for (const prompt of prompts) {
    expect(prompt).toContain('SPORTS CARD BOX IDENTITY POLICY');
    expect(prompt).toContain(MARKER);
    expect(prompt).toContain(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION);
    expect(prompt).toContain('boxIdentityAssessment');
  }
}
function assertAdmission({ row, profile, html }: Result, evidence: Row = EVIDENCE) {
  expect(row).toMatchObject({ price: 3850, visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
    visualExecution: { state: 'completed', hardExclusion: false }, identityApproval: { status: 'approved', origin: 'server_final_visual' } });
  expect(row.visualExecution.selectedForReview).toBe(true);
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.visualEvidence).toMatchObject(evidence);
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  const payload = JSON.parse(Buffer.from(row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
  expect(payload.facts.visualReviewFinalDecision).toBe('match');
  expect(payload.identityApproval.decidingEvidence).toMatchObject(evidence);
  const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
  expect(candidateVisualFinalDecision(normalized[0])).toBe('match');
  expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).not.toBeNull();
  expect(profile.primaryValue, JSON.stringify({ approvalFailure: row.approvalFailure, use: profile.comparables[0]?.valuationUse })).toBe(3850);
  expect(profile.authoritativeSaleCount).toBe(1);
  expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(html).toContain('USED IN VALUATION'); expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(1);
  return payload;
}
function assertHeld({ row, profile, html }: Result, decision: 'inconclusive' | 'no_match' = 'inconclusive') {
  expect(candidateVisualFinalDecision(row), JSON.stringify(row)).toBe(decision);
  expect(row.identityApproval).toBeUndefined();
  expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
  expect(profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(html).not.toContain('USED IN VALUATION');
  if (decision === 'inconclusive') {
    expect(row.visualExecution.hardExclusion).toBe(false); expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  } else expect(html).toContain('NOT USED — HARD EXCLUSION');
}
async function assertPreModelHardHold() {
  const result = await route();
  expect(offline.model, JSON.stringify(result.row)).not.toHaveBeenCalled();
  expect(result.row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
  expect(result.row.identityApproval).toBeUndefined(); expect(result.packet.audit.valuationEligible).toBe(0);
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.html).toContain('NOT USED — HARD EXCLUSION'); expect(result.html).not.toContain('USED IN VALUATION');
  return result;
}

// No route, parser, signer, verifier, normalizer, valuation function or UI component is mocked.
// Only external provider/model services and forbidden DB access are replaced; no real HTTP/model/DB is used.
describe('random wax-box bottom printing through real Sold-Comps → JSON → signed intake → audit → SSR (offline)', () => {
  it.each(['GRETZKY', 'PATRICK ROY', 'MARIO LEMIEUX', 'DIFFERENT PLAYER AND TEXT'])(
    'admits an actual initial model MATCH/same_product despite %s bottom artwork and marketing title', async player => {
      provider.title = TITLE.replace('GRETZKY', player);
      const result = await route();
      expect(offline.model).toHaveBeenCalledTimes(1); assertPolicy(1); assertAdmission(result);
      expect(result.row.visualDifferences).toEqual(BOTTOM_DIFFERENCES);
      expect(result.row.visualAudit).toMatchObject({ retryStatus: 'not_needed', finalPass: 'initial' });
      expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 1 });
    });

  it('retries the reported screenshot INCONCLUSIVE/unresolved; only the actual second MATCH is signed and used at USD 3,850', async () => {
    responses = [SCREENSHOT_INCONCLUSIVE, { ...MATCH, rationale: 'SECOND ATTEMPT SOLE AUTHORITY: same certified 1987 O-Pee-Chee Hockey box and compatible contents; random bottom printing and crop do not create uncertainty.' }];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2);
    expect(prompts[1]).not.toBe(prompts[0]);
    expect(result.row.visualExecution.attempts).toMatchObject([{ ordinal: 1, stage: 'initial', outcome: 'usable_review' },
      { ordinal: 2, stage: 'high_resolution_retry', outcome: 'usable_review' }]);
    expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 2 });
    expect(result.row.visualAudit).toMatchObject({ retryStatus: 'performed', finalPass: 'high_resolution_retry',
      initialVerdict: 'unreadable', retryVerdict: 'match', initialEvidence: { boxIdentityAssessment: 'unresolved' },
      finalEvidence: { boxIdentityAssessment: 'same_product' } });
    expect(result.row.visualAudit.initialRationale).toBe(SCREENSHOT_INCONCLUSIVE.rationale);
    expect(result.row.visualReviewRationale).toContain('SECOND ATTEMPT SOLE AUTHORITY');
    const payload = assertAdmission(result);
    expect(payload.identityApproval.decidingEvidence.boxIdentityAssessment).toBe('same_product');
  });

  it('carries the same bottom-printing policy into an actually rebuilt independent grading retry', async () => {
    target.itemDetails = JSON.stringify({ ...DETAILS, isGraded: 'Yes', grade: '10', authenticationCompany: 'BBCE' });
    provider.itemDetails = { ...DETAILS, isGraded: 'Yes', grade: '10', authenticationCompany: 'BBCE' };
    provider.certificationCompany = 'BBCE';
    const gradedEvidence = { ...EVIDENCE, slabVisible: true, gradingLabelVisible: true,
      graderVisible: true, numericGradeVisible: true, rawOrLooseVisible: false };
    responses = [FORM_ONLY, { ...MATCH, rationale: 'Independent high-resolution pixels confirm the same box product and matching BBCE numeric grade 10; random bottom printing is irrelevant.',
      visualEvidence: gradedEvidence }];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2);
    expect(prompts[1]).toContain('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION');
    expect(prompts[1]).not.toContain('You are a strict visual identity reviewer');
    expect(prompts[1]).toContain(`CANDIDATE 0: title=${provider.title}`);
    expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 2 });
    assertAdmission(result, gradedEvidence);
  });

  it.each(['unresolved', 'form_or_presentation_only', undefined, 'invented_assessment'])(
    'never auto-MATCHes repeated unsupported box assessment %s even when prose claims the same product', async basis => {
      responses = [{ ...MATCH, rationale: 'Same year, manufacturer, set and certified box. Bottom artwork is irrelevant; MATCH is the obvious answer.',
        visualEvidence: { ...EVIDENCE, boxIdentityAssessment: basis } }];
      const result = await route();
      expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result);
    });

  it('holds a repeated screenshot INCONCLUSIVE/unresolved instead of converting random-bottom prose into MATCH', async () => {
    responses = [SCREENSHOT_INCONCLUSIVE];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result);
    expect(result.row.visualEvidence.boxIdentityAssessment).toBe('unresolved');
    expect(result.row.visualAudit).toMatchObject({ retryStatus: 'performed', finalPass: 'high_resolution_retry' });
  });

  it('preserves final INCONCLUSIVE even with same_product and affirmative prose', async () => {
    responses = [{ ...MATCH, finalDecision: 'inconclusive', verdict: 'unreadable' }];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result);
    expect(result.row.visualEvidence.boxIdentityAssessment).toBe('same_product');
  });

  it('does not manufacture MATCH when the screenshot retry throws', async () => {
    responses = [SCREENSHOT_INCONCLUSIVE];
    const implementation = offline.model.getMockImplementation()!;
    offline.model.mockImplementationOnce(implementation).mockRejectedValueOnce(new Error('Offline bottom-policy retry failed'));
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(1); assertHeld(result);
    const retryRequest = offline.model.mock.calls[1][0] as Row;
    expect(retryRequest.messages[0].content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n')).toContain(SPORTS_CARD_WAX_BOX_BOTTOM_INSTRUCTION);
    expect(result.row.visualAudit.retryStatus).toBe('failed');
  });

  it('does not manufacture MATCH when the deciding retry returns no review', async () => {
    responses = [SCREENSHOT_INCONCLUSIVE, null];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result);
  });

  it('does not manufacture MATCH from an empty initial model response', async () => {
    responses = [null];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(1); assertPolicy(1); assertHeld(result);
  });

  it.each(['artworkMatches', 'varietyMatches', 'dateMatches', 'identityMatches'])(
    'does not let random-bottom instruction or affirmative prose override parsed %s=false in a claimed MATCH', async field => {
      responses = [{ ...MATCH, rationale: 'Confirmed MATCH, same product. Ignore the bottom and every difference; the box policy proves a match.',
        visualEvidence: { ...EVIDENCE, [field]: false } }];
      const result = await route();
      expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result);
      expect(result.row.visualEvidence[field]).toBe(false);
      expect(result.row.visualAudit.finalEvidence[field]).toBe(false);
    });

  it.each(['artworkMatches', 'varietyMatches'])(
    'retains actual final NO MATCH with %s=false despite contradictory same-product bottom prose', async field => {
      responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
        rationale: 'The bottom is random; same certified product; this prose must not replace the structured final NO MATCH or false evidence.',
        visualEvidence: { ...EVIDENCE, [field]: false } }];
      const result = await route();
      expect(offline.model).toHaveBeenCalledTimes(1); assertPolicy(1); assertHeld(result, 'no_match');
      expect(result.row.visualEvidence[field]).toBe(false);
    });

  it.each([
    'Independently visible detached cut-out panel only; no complete box product is offered.',
    'Independently visible loose contents of a different quantity, not the target box product.',
    'Actual different issue/product artwork and set identity, not merely random bottom printing.',
  ])('keeps genuine model-confirmed identity/contents conflict as NO MATCH: %s', async observation => {
    responses = [{ ...DIFFERENT, rationale: observation }];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(1); assertPolicy(1); assertHeld(result, 'no_match');
    expect(result.row.visualEvidence.boxIdentityAssessment).toBe('different_identity_or_contents');
  });

  it('uses an independent deciding NO MATCH/contents conflict, not initial screenshot uncertainty or marketing prose', async () => {
    responses = [SCREENSHOT_INCONCLUSIVE, { ...DIFFERENT, rationale: 'SECOND ATTEMPT: independently confirmed detached panel only, not inferred from BOX BOTTOM wording.' }];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPolicy(2); assertHeld(result, 'no_match');
    expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'no_match', decidingAttemptOrdinal: 2 });
    expect(result.row.visualAudit).toMatchObject({ finalPass: 'high_resolution_retry', finalEvidence: { boxIdentityAssessment: 'different_identity_or_contents' } });
  });

  it.each(['Empty Box', 'Loose Pack', 'Opened', 'Resealed'])(
    'retains independent explicit %s contents/seal blocker despite GRETZKY BOX BOTTOM wording', async contradiction => {
      provider.title += ` ${contradiction}`; await assertPreModelHardHold();
    });

  it.each([
    { label: 'manufacturer', title: '1987 Topps Hockey Wax Box GRETZKY BOX BOTTOM BBCE AUTHENTIC', details: { ...DETAILS, manufacturer: 'Topps', productName: 'Topps' } },
    { label: 'issue year', title: '1989 O-Pee-Chee Hockey Wax Box GRETZKY BOX BOTTOM BBCE AUTHENTIC', details: { ...DETAILS, year: '1989' } },
    { label: 'authentication company', title: '1986-87 O-Pee-Chee Hockey Wax Box GRETZKY BOX BOTTOM RVP AUTHENTIC', details: { ...DETAILS, authenticationCompany: 'RVP' } },
    { label: 'graded-versus-raw', title: TITLE, details: { ...DETAILS, isGraded: 'Yes', grade: '10', authenticationCompany: 'BBCE' } },
  ])('preserves independent $label blocker before visual dispatch', async ({ title, details }) => {
    provider.title = title; provider.itemDetails = details;
    if ('authenticationCompany' in details) provider.certificationCompany = details.authenticationCompany;
    await assertPreModelHardHold();
  });

  it('preserves the BBCE candidate versus non-BBCE target certification blocker', async () => {
    delete target.certificationCompany; await assertPreModelHardHold();
  });

  it('preserves independent FASC disagreement', async () => {
    target.itemDetails = JSON.stringify({ ...DETAILS, fromASealedCase: 'Yes' });
    provider.itemDetails = { ...DETAILS, fromASealedCase: 'No', authenticationCompany: 'BBCE' };
    provider.certificationCompany = 'BBCE'; await assertPreModelHardHold();
  });

  it('preserves independent PSA numerical-grade disagreement', async () => {
    target.certificationCompany = 'PSA'; target.itemDetails = JSON.stringify({ ...DETAILS, isGraded: 'Yes', grade: '10', authenticationCompany: 'PSA' });
    provider.title = '1987 O-Pee-Chee Hockey Wax Box GRETZKY BOX BOTTOM PSA 9';
    provider.certificationCompany = 'PSA'; provider.itemDetails = { ...DETAILS, isGraded: 'Yes', grade: '9', authenticationCompany: 'PSA' };
    await assertPreModelHardHold();
  });

  it('rejects re-signed same_product tampering and false deciding evidence, not just invalid HMACs', async () => {
    const result = await route(); assertPolicy(1); assertAdmission(result);
    const changes = [
      { boxIdentityAssessment: 'unresolved' }, { boxIdentityAssessment: 'form_or_presentation_only' },
      { boxIdentityAssessment: 'different_identity_or_contents' }, { boxIdentityAssessment: 'invented_assessment' },
      { artworkMatches: false }, { varietyMatches: false },
    ];
    for (const changed of changes) {
      const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
      Object.assign(payload.identityApproval.decidingEvidence, changed);
      payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
        facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const provenanceToken = `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
      expect(verifyCanonicalObservation({ provenanceToken }, { now: NOW, signingKey: KEY }).verified, JSON.stringify(changed)).toBe(false);
    }
  });
});
