import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Actual Cardsight HTTP adapter, route, ranking, reader, visual parser, signer,
// verification, normalization, audit and React. Only external boundaries are mocked.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Missing-image admission fixtures forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'cardsight-missing-image-offline-key', appId: 'cardsight-missing-image' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { currentMarketContextAdmission, hasCompletedUsableVisualResponse } from '../shared/testAiMarketContext';
import { hasActualVisualDispatch, hasActualVisualResponse } from '../shared/testAiCandidateStatus';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { summarizeCurrentMarketPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Mode = 'match' | 'no_match' | 'inconclusive' | 'missing_response' | 'failure';
const NOW = new Date('2026-12-18T12:00:00Z');
const KEY = 'cardsight-missing-image-offline-key';
const API_KEY = 'cardsight-missing-image-provider-key';
const TITLE = '1980 Topps Rickey Henderson #482 RC PSA 7';
const LISTING = 'https://www.ebay.com/itm/176198004483';
const TARGET_IMAGE = 'https://example.test/missing-image-admission/target.png';
const IMAGES = ['https://example.test/missing-image-admission/front.png', 'https://example.test/missing-image-admission/back.png'];
const RECOMMENDATION = 'https://example.test/missing-image-admission/unrelated.png';
const DETAILS = { year: '1980', manufacturer: 'Topps', setName: 'Topps', sport: 'Baseball',
  player: 'Rickey Henderson', cardNumber: '482', isGraded: 'Yes', grade: '7', gradingCompany: 'PSA',
  rookieCard: 'Yes', autograph: 'No', serialNumbered: 'No' };
const TARGET = { title: TITLE, category: 'sports_cards', itemType: 'single_card', grade: '7.00',
  certificationCompany: 'PSA', itemDetails: JSON.stringify(DETAILS) };
// Synthetic controlled acquisition/model packets, NOT the original screenshot
// provider response or a claim of inspecting Rickey's actual listing pixels.
const PRINTED = { signature: 'printed_facsimile_only', label: 'ordinary_card_grade',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7',
  observation: 'Controlled response: factory-printed facsimile only, no added hand ink; the ordinary PSA NM 7 label grades the physical card.' };
const SIGNED = { signature: 'hand_signed', label: 'autograph_authenticated',
  labelText: '1980 TOPPS #482 RICKEY HENDERSON NM 7 AUTO 10',
  observation: 'Controlled response: added blue hand ink is separate from the factory facsimile, with autograph authentication on the label.' };
const UNREADABLE = { signature: 'unreadable', label: 'unreadable', labelText: '',
  observation: 'Controlled response: the candidate card surface and label cannot establish signature identity in this pass.' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzWQAAAAASUVORK5CYII=', 'base64');
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let provider: Row, mode: Mode, recover: boolean;
function response(body: unknown, status = 200, type = 'application/json', url?: string): Response {
  const result = new Response(body instanceof Uint8Array ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body),
    { status, headers: { 'content-type': type } });
  if (url) Object.defineProperty(result, 'url', { value: url });
  return result;
}
function parts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}
function marketplace() {
  return { graded: [{ company_name: 'PSA', grades: [{ grade_value: '7', grade_id: 'offline-psa7', records: [wire(provider)] }] }] };
}
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; mode = 'match'; recover = false;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('CARDSIGHT_API_KEY', API_KEY); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  provider = { id: 'offline-rickey-psa7-active', title: TITLE, url: LISTING, price: 300, currency: 'USD',
    source: 'ebay', listing_type: 'fixed', itemDetails: wire(DETAILS),
    fixtureSentinel: 'original-missing-image-provider-facts' }; // Deliberately NO provider image field.
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === 'object' && 'url' in input ? input.url : String(input), url = new URL(href);
    const headers = new Headers(init?.headers);
    expect(!init?.method || init.method === 'GET').toBe(true);
    if (url.origin === 'https://api.cardsight.ai' && headers.get('X-API-Key') === API_KEY) {
      const card = { id: 'offline-rickey', name: 'Rickey Henderson', number: '482',
        setName: 'Topps', releaseName: 'Topps', releaseYear: '1980' };
      if (url.pathname === '/v1/catalog/cards') {
        expect(url.searchParams.get('take')).toBe('5'); expect(url.searchParams.get('name')).toBe('Rickey Henderson');
        expect(url.searchParams.get('number')).toBe('482'); return response({ cards: [card] });
      }
      if (url.pathname === '/v1/catalog/cards/offline-rickey') return response({ ...card, parallels: [] });
      if (url.pathname === '/v1/marketplace/offline-rickey') {
        expect(url.searchParams.get('limit')).toBe('500'); expect(url.searchParams.get('listing_type')).toBe('both');
        expect(url.searchParams.get('parallel_id')).toBe('null');
        expect([null, 'offline-psa7']).toContain(url.searchParams.get('grade_id')); return response(marketplace());
      }
      if (url.pathname === '/v1/pricing/offline-rickey') {
        expect(url.searchParams.get('limit')).toBe('500'); expect(url.searchParams.get('grade_id')).toBe('offline-psa7');
        return response({ graded: [{ company_name: 'PSA', grades: [{ grade_value: '7', records: [] }] }] });
      }
      if (url.pathname === '/v1/pricing/offline-rickey/timeseries') return response({});
      if (url.pathname === '/v1/population/card/offline-rickey') return response({});
    }
    if (href === LISTING) {
      expect(headers.get('Authorization')).toBeNull(); return response('Forbidden', 403, 'text/html', href);
    }
    if (href === `https://r.jina.ai/${LISTING}`) {
      expect(headers.get('X-With-Images-Summary')).toBe('true');
      expect(headers.get('Authorization')).toBeNull(); expect(headers.get('X-API-Key')).toBeNull(); expect(headers.get('Cookie')).toBeNull();
      const markdown = `Title: ${TITLE}\n\nURL Source: ${LISTING}\n\nMarkdown Content:\n# ${TITLE}\n\n## Listing Gallery\n\n` +
        `![${TITLE} - Front](${IMAGES[0]})\n\n![${TITLE} - Back](${IMAGES[1]})\n\n` +
        `## You may also like\n\n![Other card](${RECOMMENDATION})\n`;
      return response(recover ? markdown : 'Reader unavailable', recover ? 200 : 503, 'text/plain', href);
    }
    if (recover && IMAGES.includes(href)) return response(PNG, 200, 'image/png', href);
    offline.denied.push(href); throw new Error('Unconfigured HTTP forbidden; no live network');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = parts(request), text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = content.filter(part => part.type === 'image_url').map(part => part.image_url.url);
    const index = text.match(/CANDIDATE (\d+)/)?.[1];
    if (!recover || index === undefined || !text.includes('Rickey Henderson') || images[0] !== TARGET_IMAGE
      || !images.includes(IMAGES[0]) || images.some(image => image !== TARGET_IMAGE && !IMAGES.includes(image))) {
      offline.denied.push('Unconfigured model request'); throw new Error('Only controlled recovered-photo reviews allowed');
    }
    if (mode === 'failure') throw new Error('Controlled model failure');
    if (mode === 'missing_response') return { choices: [{ message: { content: JSON.stringify({ reviews: [] }) } }] };
    const candidate = mode === 'no_match' ? SIGNED : mode === 'inconclusive' ? UNREADABLE : PRINTED;
    const review = { candidateIndex: Number(index), finalDecision: mode,
      verdict: mode === 'match' ? 'match' : mode === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: mode === 'match' ? 'Controlled fixture confirms the same 1980 Topps Rickey Henderson #482 PSA physical grade 7 and printed facsimile only.'
        : mode === 'no_match' ? 'Controlled candidate has an added hand autograph; the target has only the factory-printed facsimile. This is a material signature difference.'
        : 'Controlled deciding review cannot establish compatible card-surface and label evidence; retain Inconclusive.',
      visualDifferences: mode === 'no_match' ? [{ field: 'autograph', targetObservation: PRINTED.observation,
        candidateObservation: SIGNED.observation, impact: 'Material added-hand-autograph identity difference.' }] : [],
      visualEvidence: { identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
        slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true,
        rawOrLooseVisible: false, autographAssessment: { target: wire(PRINTED), candidate: wire(candidate) } } };
    return { choices: [{ message: { content: JSON.stringify({ reviews: [review] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(4); // Existing initial/independent format fallbacks, not a larger review budget.
    const reads = offline.fetch.mock.calls.map(([input]) => typeof input === 'object' && 'url' in input ? input.url : String(input));
    expect(reads.filter(url => url === LISTING)).toHaveLength(1);
    expect(reads.filter(url => url === `https://r.jina.ai/${LISTING}`)).toHaveLength(1);
    expect(reads.filter(url => url.startsWith('https://api.cardsight.ai/')).length).toBeLessThanOrEqual(7);
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); }
});

async function route(targetImage: string | null = TARGET_IMAGE) {
  const original = wire(provider), originalTarget = wire(TARGET);
  const packet: Row = wire(await caller().getCardsightAiData({ ...TARGET, ...(targetImage ? { imageUrl: targetImage } : {}),
    visualProvider: 'openai', visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION }));
  expect(packet.status).toBe('success'); expect(packet.raw.marketplace).toEqual(marketplace());
  expect(packet.raw.marketplaceExact).toEqual(marketplace()); expect(packet.sales).toEqual([]);
  expect(packet.activeListings).toHaveLength(1); expect(packet.broaderActiveListings).toHaveLength(0);
  const source = { id: 'cardsight_ai', label: 'Cardsight.ai', kind: 'market_completed', packet };
  const intake = buildItemAuditSubmission([source], 'missing-image-real-route');
  expect(intake.sources[0].rows).toHaveLength(1); expect(intake.submitted).toHaveLength(1);
  const row: Row = intake.sources[0].rows[0];
  expect(row).toMatchObject({ title: TITLE, url: LISTING, price: 300, currency: 'USD',
    sourceId: 'cardsight_ai', sourceEndpoint: 'marketplace', completed: false, saleStatus: 'active',
    certificationCompany: 'PSA', grade: '7', cardsightGradePartition: 'exact', itemDetails: DETAILS,
    fixtureSentinel: original.fixtureSentinel });
  expect(row.metadataMatchScore).toBeGreaterThanOrEqual(90); expect(row.metadataMatchRank).toBe(1);
  expect(row.metadataScoreAwards).toEqual(packet.activeListings[0].metadataScoreAwards);
  expect(row.metadataRanking).toEqual(packet.activeListings[0].metadataRanking);
  expect(row.preVisionExclusionReasons ?? []).toEqual([]);
  const grade = row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'grade');
  expect(grade).toMatchObject({ status: 'match' });
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  const auditTarget = { ...TARGET, ...(targetImage ? { approvalTargetImageReference: targetImage } : {}) };
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { signingKey: KEY, target: auditTarget });
  expect(normalized).toHaveLength(1); expect(getVerifiedIdentityApproval(normalized[0], auditTarget)).toBeNull();
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }));
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  expect(audit.snapshot.profile.comparables.every((candidate: Row) => candidate.valuationUse?.use?.code !== 'CURRENT_SALES_PRIMARY')).toBe(true);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: 'missing-image-real-route', submitted: wire(intake.submitted),
    analysisRunId: audit.analysisRunId, finalRows: audit.snapshot.profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'Cardsight.ai', targetImageUrl: targetImage }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(html).toContain(TITLE); expect(html).toContain('USD 300'); expect(html).not.toContain('USED IN VALUATION');
  expect(provider).toEqual(original); expect(TARGET).toEqual(originalTarget);
  const sourceHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'Cardsight.ai', targetImageUrl: targetImage }) }));
  return { packet, row, normalized, audit, html, sourceHtml };
}
type Result = Awaited<ReturnType<typeof route>>;
function held(result: Result) {
  expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: false, basis: 'held' });
  expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 0, low: null, high: null, average: null });
  expect(result.row.identityApproval).toBeUndefined();
  expect(candidateFinalDecision(result.row).label).toMatch(/^NOT USED/);
  expect(result.html).toContain('NOT USED');
  expect(result.html).not.toContain('MATCH CONFIRMED');
  expect(result.html).not.toContain('CURRENT MARKET CONTEXT — HIGH METADATA SCORE');
  expect(result.html).not.toContain('CURRENT MARKET CONTEXT — CANDIDATE IMAGE UNAVAILABLE');
  expect(result.html).not.toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT');
}
function recovered(row: Row) {
  expect(row).toMatchObject({ imageUrl: IMAGES[0], imageUrls: IMAGES, imageAvailability: 'available',
    imageRetrieval: { method: 'listing_reader_fallback', listingUrl: LISTING, directReason: 'listing page returned HTTP 403' } });
  expect(row.imageUrls).not.toContain(RECOMMENDATION);
  for (const image of IMAGES) expect(offline.fetch.mock.calls.some(([url]) => String(url) === image)).toBe(true);
}

describe('Cardsight Sports Card missing-image admission through actual route/JSON/audit/React (offline)', () => {
  it('retains the compatible USD300 PSA7 card after both recovery stages fail, without inventing a review or context permission', async () => {
    const result = await route();
    expect(offline.model).not.toHaveBeenCalled(); expect(result.row.imageUrl ?? null).toBeNull();
    expect(result.row.imageRetrieval).toMatchObject({ method: 'unavailable', listingUrl: LISTING,
      directReason: 'listing page returned HTTP 403', reason: 'listing page returned HTTP 403; reader returned HTTP 503' });
    expect(result.row.visualExecution).toMatchObject({ state: 'not_dispatched', selectedForReview: false,
      hardExclusion: false, identity: { result: 'not_established', origin: 'none' }, attempts: [] });
    expect(hasActualVisualDispatch(result.row)).toBe(false); expect(hasActualVisualResponse(result.row)).toBe(false);
    expect(hasCompletedUsableVisualResponse(result.row)).toBe(false);
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined(); expect(result.row.visualEvidence).toBeUndefined();
    expect(result.row.hardException).not.toBe(true); held(result);
    expect(result.html).toMatch(/NOT USED — (?:VISUAL CONFIRMATION REQUIRED|REVIEW REQUIRED)/);
    expect(result.html).not.toContain('NOT USED — HARD EXCLUSION');
  });

  it('cannot treat a stale not_required_pre_visual projection as an image substitute for this Sports Card', async () => {
    // A compatibility field on a synthetic provider packet, not a fabricated review receipt.
    provider.visualRequirement = 'not_required_pre_visual';
    const result = await route(); expect(offline.model).not.toHaveBeenCalled();
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    expect(result.row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: false, attempts: [] });
    held(result);
  });

  it('a recovered actual listing photo and controlled deciding Match permit asking context, never sold primary value', async () => {
    recover = true; const result = await route(); recovered(result.row);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false,
      identity: { origin: 'visual', finalDecision: 'match' }, attempts: [{ stage: 'initial', outcome: 'usable_review' }] });
    expect(candidateVisualFinalDecision(result.row)).toBe('match'); expect(hasCompletedUsableVisualResponse(result.row)).toBe(true);
    expect(result.row.visualEvidence.autographAssessment).toEqual({ target: PRINTED, candidate: PRINTED });
    expect(currentMarketContextAdmission(result.row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(summarizeCurrentMarketPrices([result.row])).toEqual({ count: 1, low: 300, high: 300, average: 300 });
    expect(candidateFinalDecision(result.row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(result.sourceHtml).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    // Retain completed-sale diagnostics, but use the separate verified context
    // approval after final audit. Recovery or the public Match alone is not
    // authority and the active amount never enters completed-sale statistics.
    expect(result.audit.snapshot.profile.comparables[0].valuationUse!.sourceAdmission.blockerCodes)
      .toEqual(expect.arrayContaining(['INVALID_DATE', 'REQUIRED_APPROVAL_MISSING']));
    expect(result.audit.snapshot.profile.comparables[0].valuationUse).toMatchObject({
      sourceAdmission: { verification: 'verified', currentMarketContextEligible: true, normalizationEligible: false },
      identityAdmission: { serverFinalApprovalVerified: false, serverCurrentMarketContextApprovalVerified: true },
      use: { code: 'CURRENT_MARKET_CONTEXT', currentMarketContextPrice: 300, currentMarketContextCurrency: 'USD',
        primaryMarketSales: false, postPolicySaleDiagnostics: false, currentSaleMedianDiagnostics: false, historicMarketContext: false } });
    expect(result.audit.snapshot.profile.primaryValue).toBeNull();
    expect(result.audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(result.html).toContain('data-final-decision-code="CURRENT_MARKET_CONTEXT"');
    expect(result.html).not.toContain('NOT USED — REVIEW REQUIRED');
    expect(result.html).not.toContain('NOT USED — HARD EXCLUSION');
    expect(result.row.identityApproval?.purpose).toBe('current_market_context');
  });

  it.each(['no_match', 'inconclusive', 'missing_response', 'failure'] as const)(
    'recovery and a high real metadata score cannot admit a deciding %s', async decision => {
      recover = true; mode = decision; const result = await route(); recovered(result.row);
      expect(offline.model).toHaveBeenCalled(); expect(hasActualVisualDispatch(result.row)).toBe(true);
      expect(candidateVisualFinalDecision(result.row)).toBe(decision === 'no_match' ? 'no_match' : 'inconclusive');
      if (decision === 'no_match') {
        expect(result.row.visualEvidence.autographAssessment).toEqual({ target: PRINTED, candidate: SIGNED });
        expect(result.row.visualExecution.hardExclusion).toBe(true); expect(result.html).toContain('NOT USED — HARD EXCLUSION');
      } else expect(result.html).toContain('NOT USED — REVIEW REQUIRED');
      if (decision === 'missing_response' || decision === 'failure') expect(hasActualVisualResponse(result.row)).toBe(false);
      held(result);
    });

  it('retains a recovered compatible photo but cannot review or admit it when the actual target image is absent', async () => {
    recover = true; const result = await route(null); recovered(result.row);
    expect(offline.model).not.toHaveBeenCalled(); expect(hasActualVisualResponse(result.row)).toBe(false);
    expect(candidateVisualFinalDecision(result.row)).toBeUndefined();
    expect(result.row.visualExecution).toMatchObject({ reasonCode: 'target_image_unavailable', hardExclusion: false, attempts: [] });
    held(result);
  });
});
