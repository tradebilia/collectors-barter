import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Exercise real acquisition adapters, router, visual policy, transport, signing,
// normalization, audit, admission, and SSR. Only external HTTP/model/DB are mocked.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Autograph visual route fixtures forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'autograph-visual-route-signing-key', appId: 'autograph-visual-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
type ImageAssessment = {
  signature: 'hand_signed' | 'printed_facsimile_only' | 'unsigned' | 'unreadable';
  label: 'autograph_authenticated' | 'ordinary_card_grade' | 'unreadable' | 'not_applicable';
  labelText: string;
  observation: string;
};
const NOW = new Date('2026-12-18T12:00:00Z');
const TITLE = '1980 Topps Rickey Henderson #482 Rookie Card RC PSA 7 Oakland Athletics HOF';
const TARGET_IMAGE = 'https://example.test/autograph-visual/rickey-target-auto10.jpg';
const IMAGE = 'https://example.test/autograph-visual/rickey-candidate.jpg';
const KEY = 'autograph-visual-route-signing-key';
const CLIENT = 'autograph-visual-route-ebay-client';
const SECRET = 'autograph-visual-route-ebay-secret';
const TOKEN = 'autograph-visual-route-ebay-token';
const API_KEY = 'autograph-visual-route-cardapi-key';
const DETAILS = { year: '1980', sport: 'Baseball', manufacturer: 'Topps', setName: 'Topps',
  player: 'Rickey Henderson', cardNumber: '482', rookieCard: 'yes', isGraded: 'yes', autograph: 'yes', serialNumbered: 'no' };
const GRADED_EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true,
  numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false,
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const SIGNED: ImageAssessment = { signature: 'hand_signed', label: 'autograph_authenticated',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7 AUTO 10',
  observation: 'Added blue-ink hand autograph crosses the card image, separate from the printed facsimile; the label authenticates and grades the autograph AUTO 10.' };
const PRINTED: ImageAssessment = { signature: 'printed_facsimile_only', label: 'ordinary_card_grade',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7',
  observation: 'Only the design-printed facsimile signature is visible. No added hand ink is present; PSA NM 7 is the physical card grade, not autograph authentication.' };
const UNSIGNED: ImageAssessment = { signature: 'unsigned', label: 'ordinary_card_grade',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7',
  observation: 'The image shows no added hand autograph. The ordinary PSA NM 7 label grades the physical card only.' };
const UNREADABLE: ImageAssessment = { signature: 'unreadable', label: 'unreadable',
  labelText: '', observation: 'The signature area and label cannot be read at the available resolution.' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row;
let provider: Row;
let sale: Row;
let responses: Array<Row | null | Error>;
let prompts: string[];

function review(targetAssessment: ImageAssessment = SIGNED, candidateAssessment: ImageAssessment = SIGNED,
  decision: Decision = 'match'): Row {
  return { candidateIndex: 0, finalDecision: decision,
    verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
    rationale: decision === 'match'
      ? 'Controlled fixture images confirm the same 1980 Topps Rickey Henderson #482 card, PSA physical grade 7, and compatible autograph state. Holder styling is presentation only.'
      : decision === 'no_match'
        ? 'The target has an added blue-ink hand autograph and AUTO 10 authentication, while the candidate has only the design-printed facsimile and an ordinary PSA 7 label. This is a material autograph identity difference.'
        : 'The deciding image review cannot establish compatible autograph state; no completed Match is available.',
    visualDifferences: decision === 'no_match' ? [{ field: 'autograph', targetObservation: targetAssessment.observation,
      candidateObservation: candidateAssessment.observation, impact: 'Material added-hand-autograph difference.' }] : [],
    visualEvidence: { ...GRADED_EVIDENCE, autographAssessment: { target: wire(targetAssessment), candidate: wire(candidateAssessment) } } };
}
function staleMatch(): Row {
  const response = review(SIGNED, SIGNED);
  delete response.visualEvidence.autographAssessment;
  response.rationale = 'Same 1980 Topps Rickey Henderson #482 and PSA 7. Different holder generation, label layout, framing, and printed signature are presentation differences only.';
  response.visualDifferences = [{ field: 'label layout', targetObservation: 'AUTO 10 label with blue ink on card',
    candidateObservation: 'Ordinary PSA NM 7 label and printed facsimile', impact: 'Presentation difference only.' }];
  return response;
}
function parts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}
function setTargetDetails(patch: Row) {
  target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), ...patch });
}
function useRawPair() {
  delete target.grade; delete target.certificationCompany;
  setTargetDetails({ isGraded: 'no' });
  provider.title = TITLE.replace(' PSA 7', '');
  provider.itemDetails = { ...provider.itemDetails, isGraded: 'no', grade: undefined, gradingCompany: undefined, certificationCompany: undefined };
  provider.itemSpecifics = wire(provider.itemDetails);
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; prompts = [];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('EBAY_PROD_CLIENT_ID', CLIENT); vi.stubEnv('EBAY_PROD_CLIENT_SECRET', SECRET);
  vi.stubEnv('THE_CARD_API_KEY', API_KEY); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  target = { title: '1980 Topps Rickey Henderson #482', category: 'sports_cards', itemType: 'single_card',
    grade: '7', certificationCompany: 'PSA', itemDetails: JSON.stringify(DETAILS) };
  // Native Browse fixture: missing AUTO in this title is not an unsigned claim.
  const metadata = { ...DETAILS, autograph: undefined, grade: '7', gradingCompany: 'PSA', certificationCompany: 'PSA' };
  provider = { itemId: 'v1|176198004482|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/176198004482',
    price: { value: '175', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], image: { imageUrl: IMAGE },
    condition: 'Used', itemDetails: wire(metadata), itemSpecifics: wire(metadata) };
  // A separate actual CardAPI completed-sale route, explicitly declared eBay origin.
  sale = { id: '176198004482', listing_id: '176198004482', listing_url: provider.itemWebUrl, title: TITLE,
    player: 'Rickey Henderson', year: 1980, manufacturer: 'Topps', card_number: '482', sport: 'Baseball',
    grader: 'PSA', grade: '7', platform: 'eBay', listing_type: 'auction',
    price: 175, price_usd: 175, price_confirmed: true, currency: 'USD',
    sold_at: '2026-11-30T00:00:00Z', sale_date: '2026-11-30T00:00:00Z', image_url: IMAGE };
  responses = [staleMatch(), review(SIGNED, PRINTED, 'no_match')];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers), get = !init?.method || init.method === 'GET';
    if (url.origin === 'https://api.ebay.com' && url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST'
      && headers.get('Authorization') === `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`
      && String(init.body) === 'grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope')
      return new Response(JSON.stringify({ access_token: TOKEN }));
    if (url.origin === 'https://api.ebay.com' && get && headers.get('Authorization') === `Bearer ${TOKEN}`) {
      if (url.pathname === '/buy/browse/v1/item_summary/search'
        && url.searchParams.get('q')?.includes('Henderson') && url.searchParams.get('limit') === '40'
        && ['0', '40', '80'].includes(url.searchParams.get('offset') ?? '')
        && url.searchParams.get('filter') === 'buyingOptions:{FIXED_PRICE|AUCTION}')
        return new Response(JSON.stringify({ total: 1, itemSummaries: url.searchParams.get('offset') === '0' ? [wire(provider)] : [] }));
      if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`)
        return new Response(JSON.stringify(wire(provider)));
    }
    if (get && url.origin === 'https://thecardapi.com' && url.pathname === '/api/v1/market/sales'
      && headers.get('x-market-api-key') === API_KEY && url.searchParams.get('limit') === '20'
      && url.searchParams.get('sort') === 'date_desc')
      return new Response(JSON.stringify({ data: [wire(sale)] }));
    if (get && url.origin === 'https://www.thecardapi.com' && url.pathname === '/api/v1/catalog'
      && headers.get('x-api-key') === API_KEY && url.searchParams.get('limit') === '5')
      return new Response(JSON.stringify({ data: [] }));
    offline.denied.push(`Unconfigured HTTP ${url.origin}${url.pathname}`);
    throw new Error('No live HTTP allowed in autograph visual route tests');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request);
    const text = content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const images = content.filter((part: Row) => part.type === 'image_url');
    prompts.push(text);
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (index === undefined || !text.includes('Henderson') || images.length !== 2
      || images[0].image_url?.url !== TARGET_IMAGE || images[1].image_url?.url !== IMAGE) {
      offline.denied.push('Unconfigured model request');
      throw new Error('Only the exact synthetic target/candidate review is allowed');
    }
    const response = responses[Math.min(offline.model.mock.calls.length - 1, responses.length - 1)];
    if (response instanceof Error) throw response;
    return { choices: [{ message: { content: JSON.stringify({ reviews: response === null ? [] : [{ ...wire(response), candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    // One initial review plus the EXISTING bounded independent retry, never a new third call.
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(2);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(source: 'active' | 'completed' = 'active', targetImage: string | null = TARGET_IMAGE) {
  const originalTarget = wire(target), originalProvider = wire(provider), originalSale = wire(sale);
  const input = { ...target, ...(targetImage ? { imageUrl: targetImage } : {}),
    includeVisualReview: true, visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION };
  const packet = wire(source === 'active' ? await caller().getEbayData(input as any) : await caller().getTheCardApiData(input as any)) as Row;
  expect(packet.error ?? null).toBeNull();
  const runId = `autograph-real-${source}`;
  const intake = buildItemAuditSubmission([{ id: source === 'active' ? 'ebay_active' : 'the_card_api',
    label: source === 'active' ? 'eBay Active' : 'The Card API', kind: source === 'active' ? 'market_current' : 'market_completed', packet }], runId);
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(1);
  const row = rows[0];
  expect(row.title).toBe(source === 'active' ? provider.title : sale.title);
  if (source === 'active') {
    expect(packet.sourcePopulation.retainedIngressCount).toBe(1);
    expect(intake.submitted).toEqual([]); // Active asks are NEVER completed sales.
  } else {
    expect(packet.raw.sales.data).toEqual([originalSale]);
    expect(intake.submitted).toHaveLength(1);
    expect(row.originMarketplace).toBe('ebay');
  }
  const auditTarget = { ...target, ...(targetImage ? { approvalTargetImageReference: targetImage } : {}) };
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const normalized = normalizeAnalysisMarketSales(wire(source === 'active' ? [row] : intake.submitted), NOW,
    { target: auditTarget as any, signingKey: KEY });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    ...(source === 'completed' ? { outcome: { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
      analysisRunId: audit.analysisRunId, finalRows: profile.comparables } } : {}),
    children: createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: source === 'active' ? 'eBay Active' : 'The Card API',
      targetImageUrl: targetImage ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(provider).toEqual(originalProvider); expect(sale).toEqual(originalSale); expect(target).toEqual(originalTarget);
  return { packet, row, intake, normalized, auditTarget, profile, html };
}
type Result = Awaited<ReturnType<typeof route>>;
function held(result: Result) {
  expect(result.row.identityApproval).toBeUndefined();
  expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: false, basis: 'held' });
  expect(summarizeCurrentMarketPrices([result.row]).count).toBe(0);
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  for (const row of result.profile.comparables)
    expect(['CURRENT_SALES_PRIMARY', 'CURRENT_MARKET_CONTEXT', 'HISTORIC_MARKET_CONTEXT']).not.toContain(row.valuationUse?.use.code);
  for (const normalized of result.normalized) expect(getVerifiedIdentityApproval(normalized, result.auditTarget as any)).toBeNull();
  expect(result.html).not.toContain('MATCH CONFIRMED'); expect(result.html).not.toContain('USED IN VALUATION');
  expect(result.html).not.toContain('data-final-decision-code="HISTORIC_MARKET_CONTEXT"');
}
function independentRetry(result: Result, completed = true) {
  expect(offline.model).toHaveBeenCalledTimes(2);
  expect(prompts[1]).toContain('INDEPENDENT SPORTS CARD AUTOGRAPH ADJUDICATION');
  expect(prompts[1]).not.toBe(prompts[0]);
  // Existing failed-retry receipts retain finalPass=initial for audit history;
  // retryStatus/unavailable plus finalDecision must still prevent admission.
  expect(result.row.visualAudit).toMatchObject(completed ? { finalPass: 'high_resolution_retry' }
    : { retryStatus: 'failed', adjudicationStatus: 'unavailable' });
  expect(result.row.visualExecution.attempts.map((attempt: Row) => attempt.stage)).toEqual(['initial', 'high_resolution_retry']);
}
function activeMatch(result: Result) {
  expect(candidateVisualFinalDecision(result.row), JSON.stringify(result.row)).toBe('match');
  expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
  expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 175, high: 175, average: 175 });
  expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(result.html).not.toContain('USED IN VALUATION');
  expect(result.profile.primaryValue).toBeNull(); expect(result.intake.submitted).toEqual([]);
}
function signedApproval(result: Result) {
  expect(result.row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
  expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
  const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
  expect(payload.facts.visualReviewFinalDecision).toBe('match');
  return payload;
}

// These are controlled model fixtures, not assertions that a live model inspected
// the screenshot. The exact screenshot semantics are supplied at the model boundary.
describe('Sports Card autograph identity through actual eBay Active route, audit and SSR (offline)', () => {
  it('reopens the exact stale PSA7 Match without assessment; independent No Match hard-excludes the USD175 printed-only candidate', async () => {
    const result = await route();
    independentRetry(result);
    expect(result.row.title).toBe(TITLE);
    expect(Number(typeof result.row.price === 'object' ? result.row.price.value : result.row.price)).toBe(175);
    expect(result.row.visualReviewFinalDecision).toBe('no_match');
    expect(result.row.visualReviewStatus).toBe('mismatch');
    expect(result.row.visualEvidence.autographAssessment).toEqual({ target: SIGNED, candidate: PRINTED });
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    expect(candidateFinalDecision(result.row).label).toBe('NOT USED — HARD EXCLUSION');
    expect(result.html).toContain('NOT USED — HARD EXCLUSION');
    held(result);
  });

  it('turns a deciding Match with contradictory signed-versus-printed assessment into Inconclusive, never a forged No Match', async () => {
    responses = [staleMatch(), review(SIGNED, PRINTED)];
    const result = await route(); independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive');
    expect(result.row.visualExecution.hardExclusion).toBe(false);
    expect(candidateFinalDecision(result.row).code).toBe('VISUAL_INCONCLUSIVE');
    expect(result.html).toContain('data-final-decision-code="VISUAL_INCONCLUSIVE"'); held(result);
  });

  it('requires retry even when the initial Match already carries conflicting autograph facts', async () => {
    responses = [review(SIGNED, PRINTED), review(SIGNED, PRINTED, 'no_match')];
    const result = await route(); independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match'); held(result);
  });

  it.each(['provider failure', 'missing review', 'missing assessment', 'missing candidate', 'missing observation', 'unreadable'])(
    'holds the deciding %s without borrowing initial autograph evidence or dispatching a third call', async failure => {
      const retry = review(SIGNED, SIGNED);
      if (failure === 'missing assessment') delete retry.visualEvidence.autographAssessment;
      if (failure === 'missing candidate') delete retry.visualEvidence.autographAssessment.candidate;
      if (failure === 'missing observation') retry.visualEvidence.autographAssessment.candidate.observation = '';
      if (failure === 'unreadable') retry.visualEvidence.autographAssessment.candidate = UNREADABLE;
      responses = [staleMatch(), failure === 'provider failure' ? new Error('Synthetic independent review failure') : failure === 'missing review' ? null : retry];
      const result = await route(); independentRetry(result, !['provider failure', 'missing review'].includes(failure));
      expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); held(result);
    });

  it('allows a genuine hand-signed positive despite different holder style and a title with no AUTO token', async () => {
    const newerHolder = { ...SIGNED, labelText: 'PSA/DNA CERTIFIED 1980 TOPPS RICKEY HENDERSON #482 NM 7 AUTO 10',
      observation: 'An added blue-ink hand autograph is visible on the same card. The newer holder label authenticates the autograph AUTO 10 and gives the same physical card grade NM 7.' };
    const matchingReview = review(SIGNED, newerHolder);
    matchingReview.visualDifferences = [{ field: 'holder style', targetObservation: 'Older PSA holder and label layout',
      candidateObservation: 'Newer PSA/DNA holder with rearranged label text', impact: 'Presentation difference only; same card grade and autograph state.' }];
    responses = [matchingReview];
    expect(provider.title).not.toMatch(/\bAUTO\b|signed|autograph/i);
    expect(provider.itemDetails).not.toHaveProperty('autograph');
    const result = await route(); expect(offline.model).toHaveBeenCalledTimes(1); activeMatch(result);
    expect(result.row.visualEvidence.autographAssessment.candidate).toEqual(newerHolder);
  });

  it.each(['printed_facsimile_only', 'unsigned'] as const)('allows both %s without treating a design signature as an added hand autograph', async state => {
    setTargetDetails({ autograph: 'no' });
    const assessment = state === 'printed_facsimile_only' ? PRINTED : UNSIGNED;
    responses = [review(assessment, assessment)];
    const result = await route(); expect(offline.model).toHaveBeenCalledTimes(1); activeMatch(result);
    expect(result.row.visualEvidence.autographAssessment.target.signature).toBe(state);
    expect(result.row.visualEvidence.autographAssessment.candidate.signature).toBe(state);
  });

  it('keeps reverse printed-only target versus actually hand-signed candidate No Match hardblocked without title inference', async () => {
    setTargetDetails({ autograph: 'no' });
    const mismatch = review(PRINTED, SIGNED, 'no_match');
    mismatch.rationale = 'The ordinary PSA 7 target has only printed facsimile. The candidate has added blue ink and AUTO 10 autograph authentication. Preserve this actual reverse autograph identity conflict.';
    responses = [mismatch];
    const result = await route();
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true); held(result);
  });

  it('retries a raw signed target Match without assessment and retains the deciding raw printed-only No Match', async () => {
    useRawPair();
    const rawSigned: ImageAssessment = { ...SIGNED, label: 'not_applicable', labelText: '',
      observation: 'Raw target card has a separate added blue-ink hand autograph; no grading or authentication label exists.' };
    const rawPrinted: ImageAssessment = { ...PRINTED, label: 'not_applicable', labelText: '',
      observation: 'Raw candidate has only the factory-printed facsimile signature and no added hand ink or label.' };
    const initial = staleMatch(), deciding = review(rawSigned, rawPrinted, 'no_match');
    for (const response of [initial, deciding]) response.visualEvidence = { ...response.visualEvidence,
      slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
      gradeMatches: false, rawOrLooseVisible: true };
    responses = [initial, deciding];
    const result = await route(); independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match'); held(result);
  });

  it('allows a complete raw hand-signed pair without inventing a slab or autograph-authentication label', async () => {
    useRawPair();
    const rawSigned: ImageAssessment = { signature: 'hand_signed', label: 'not_applicable', labelText: '',
      observation: 'Added blue-ink hand autograph is visible on the raw card; there is no label or slab.' };
    const response = review(rawSigned, rawSigned);
    response.visualEvidence = { ...response.visualEvidence, slabVisible: false, gradingLabelVisible: false,
      graderVisible: false, numericGradeVisible: false, gradeMatches: false, rawOrLooseVisible: true };
    responses = [response];
    const result = await route(); expect(offline.model).toHaveBeenCalledTimes(1); activeMatch(result);
  });

  it('does not dispatch or approve when the target image is absent', async () => {
    responses = [review(SIGNED, SIGNED)];
    const result = await route('active', null);
    expect(offline.model).not.toHaveBeenCalled(); held(result);
  });
});

describe('Sports Card autograph completed-sale signing, JSON transport, normalization and audit (offline actual CardAPI route)', () => {
  it.each(['recent', 'historic'] as const)('never admits the exact signed-versus-printed USD175 %s sale after deciding No Match', async age => {
    if (age === 'historic') sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    const result = await route('completed'); independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true); held(result);
    expect(result.html).toContain('NOT USED — HARD EXCLUSION');
  });

  it('retains a deciding contradictory Match as Inconclusive through signed source transport and final valuation', async () => {
    responses = [staleMatch(), review(SIGNED, PRINTED)];
    const result = await route('completed'); independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); held(result);
  });

  it('admits a genuinely signed recent sale only after real server approval, token verification and normalization', async () => {
    responses = [review(SIGNED, SIGNED)];
    const result = await route('completed'); expect(offline.model).toHaveBeenCalledTimes(1);
    const payload = signedApproval(result);
    expect(result.profile.primaryValue, JSON.stringify(result.profile.comparables[0]?.valuationUse)).toBe(175);
    expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).toContain('USED IN VALUATION');
    // The complete deciding per-image assessment must survive the signed
    // authority, not merely remain as unsigned display-only evidence.
    expect(payload.identityApproval.decidingEvidence.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
    expect(result.normalized[0].visualEvidence?.autographAssessment).toEqual({ target: SIGNED, candidate: SIGNED });
  });

  it('keeps an approved actual signed older sale in Historic Market Context, never current value', async () => {
    responses = [review(SIGNED, SIGNED)]; sale.sold_at = sale.sale_date = '2024-11-30T00:00:00Z';
    const result = await route('completed'); expect(offline.model).toHaveBeenCalledTimes(1); signedApproval(result);
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
  });

  it('does not let a browser edit autograph metadata or target image reuse a real signed approval', async () => {
    responses = [review(SIGNED, SIGNED)];
    const result = await route('completed'); signedApproval(result);
    const changedTarget = { ...result.auditTarget, itemDetails: JSON.stringify({ ...DETAILS, autograph: 'no' }) };
    expect(getVerifiedIdentityApproval(result.normalized[0], changedTarget as any)).toBeNull();
    const changedImage = { ...result.auditTarget, approvalTargetImageReference: 'https://example.test/other-target.jpg' };
    expect(getVerifiedIdentityApproval(result.normalized[0], changedImage as any)).toBeNull();
    const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: changedTarget, sales: result.intake.submitted }) as any);
    expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  });
});

describe('optional target item-type autograph safety', () => {
  it('retries an apparent active Match when itemType is omitted and retains unresolved Inconclusive', async () => {
    delete target.itemType;
    responses = [staleMatch(), staleMatch()];
    const result = await route();
    independentRetry(result);
    expect(prompts[0]).toContain('SPORTS CARD AUTOGRAPH IDENTITY');
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive');
    held(result);
  });
  it('hard-excludes the independently decided signed-versus-printed candidate when itemType is omitted', async () => {
    delete target.itemType;
    const result = await route();
    independentRetry(result);
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    expect(result.row.visualExecution.hardExclusion).toBe(true);
    held(result);
  });
});
