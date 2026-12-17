import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('BBCE Active grading regression forbids DB access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'bbce-active-grading-unused-key', appId: 'offline-bbce-active-grading' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
const TITLE = '1987 Topps Baseball Unopened Wax Box - BBCE Certified - FASC!';
const TARGET_IMAGE = 'https://example.test/bbce-grading/target-box.jpg';
const CANDIDATE_IMAGE = 'https://example.test/bbce-grading/candidate-box.jpg';
const TARGET_DETAILS = {
  year: '1987', manufacturer: 'Topps', sport: 'Baseball', productFormat: 'Box', productType: 'Wax',
  authenticationCompany: 'BBCE', authenticated: 'Yes', fromASealedCase: 'Yes', factorySealed: 'No',
};
const TARGET = {
  title: '1987 Topps Baseball Box', category: 'sports_cards', itemType: 'unopened_product',
  itemDetails: JSON.stringify(TARGET_DETAILS), includeVisualReview: true, imageUrl: TARGET_IMAGE,
  visualReviewVersion: `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`,
};
const PROVIDER = {
  itemId: 'v1|199987001250|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/199987001250',
  price: { value: '250.00', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
  image: { imageUrl: CANDIDATE_IMAGE },
  localizedAspects: [
    { name: 'Year', value: '1987' }, { name: 'Manufacturer', value: 'Topps' },
    { name: 'Sport', value: 'Baseball' }, { name: 'Product Format', value: 'Box' },
    { name: 'Authentication Company', value: 'BBCE' }, { name: 'Authenticated', value: 'Yes' },
    { name: 'From A Sealed Case', value: 'Yes' },
  ],
  description: '<p>1987 Topps Baseball unopened wax box, BBCE certified authentication, FASC.</p>',
};
// Controlled external-model fixtures, not a live review or actual screenshot analysis.
// Authentication is not a slab, numerical grade, grading label, or loose-card claim.
const AUTHENTICATION_EVIDENCE = {
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  boxIdentityAssessment: 'same_product', rawOrLooseVisible: false,
  slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, gradeMatches: false,
};
const MATCH = {
  candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'The same 1987 Topps Baseball unopened wax box product and compatible contents are confirmed. BBCE is box authentication only. Neither box has a numerical grade, grading slab, or numeric-grade label; unknown grading metadata is not proof of raw status.',
  visualDifferences: [], visualEvidence: AUTHENTICATION_EVIDENCE,
};
let provider: Row;
let responses: Row[];
let expectedModelCalls: number;
let expectBoxPolicy: boolean;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });

function targetWithDetails(changes: Row) {
  return { ...TARGET, itemDetails: JSON.stringify({ ...TARGET_DETAILS, ...changes }) };
}
function addAspect(name: string, value: string) {
  provider.localizedAspects.push({ name, value });
}
function display(packet: Row) {
  return mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(packet)]);
}
function expectNotSubmittedAndRender(packet: Row) {
  const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }]);
  // Exercise the actual client intake, not a fabricated valuation destination.
  expect(intake.submitted).toEqual([]);
  expect(intake.sources[0].rows).toHaveLength(1);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: 'item_a', children: createElement(TestAiCandidateMasterList, {
      listings: intake.sources[0].rows, sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE,
    }),
  }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(html).toContain(provider.title);
  expect(html).not.toContain('USED IN VALUATION');
  return html;
}
async function route(target = TARGET) {
  const originalProvider = structuredClone(provider);
  const originalTarget = structuredClone(target);
  const packet = wire(await caller().getEbayData(target)) as Row;
  expect(packet.error).toBeNull();
  expect(packet.sourcePopulation.retainedIngressCount).toBe(1);
  const rows = display(packet);
  expect(rows).toHaveLength(1);
  expect(provider).toEqual(originalProvider);
  expect(target).toEqual(originalTarget);
  return { packet, row: rows[0] as Row };
}
function expectHardHeld(packet: Row, row: Row) {
  expect(row.visualExecution, JSON.stringify(row)).toMatchObject({ state: 'not_dispatched', selectedForReview: false, hardExclusion: true });
  expect(row.visualExecution.attempts).toEqual([]);
  expect(offline.model).not.toHaveBeenCalled();
  expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(row).label).toBe('NOT USED — HARD EXCLUSION');
  expect(expectNotSubmittedAndRender(packet)).toContain('NOT USED — HARD EXCLUSION');
}

function expectGradingReview(packet: Row, row: Row) {
  expect(determineExplicitGradingState(TARGET_DETAILS, {
    category: TARGET.category, title: TARGET.title, itemType: TARGET.itemType, productFormat: 'Box',
  }).state).toBe('unknown');
  expect(determineExplicitGradingState(provider, {
    category: TARGET.category, title: provider.title, itemType: TARGET.itemType, productFormat: 'Box',
  }).state).toBe('graded');
  expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
  expect(row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(row)).toMatchObject({ code: 'ACTIVE_GRADING_REVIEW_REQUIRED', label: 'NOT USED — REVIEW REQUIRED' });
  const html = expectNotSubmittedAndRender(packet);
  expect(html).toContain('NOT USED — REVIEW REQUIRED');
  expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; expectedModelCalls = 0;
  provider = structuredClone(PROVIDER); responses = [structuredClone(MATCH)];
  expectBoxPolicy = true;
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'bbce-active-grading-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'bbce-active-grading-secret');
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (url: URL) => {
    if (url.pathname === '/buy/browse/v1/item_summary/search') {
      const offset = Number(url.searchParams.get('offset') ?? '0');
      return new Response(JSON.stringify({ total: 1, itemSummaries: offset === 0 ? [structuredClone(provider)] : [] }));
    }
    if (url.pathname === `/buy/browse/v1/item/${encodeURIComponent(provider.itemId)}`) {
      return new Response(JSON.stringify(structuredClone(provider)));
    }
    offline.denied.push(`unconfigured eBay HTTP ${url.pathname}`);
    throw new Error('Unconfigured synthetic eBay HTTP');
  });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'bbce-active-grading-token' }));
      }
      if (new Headers(init?.headers).get('Authorization') === 'Bearer bbce-active-grading-token') return offline.fetch(url);
    }
    offline.denied.push(`unauthorized HTTP ${url.origin}${url.pathname}`);
    throw new Error('Only configured synthetic eBay HTTP is allowed');
  });
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = parts.filter(part => part.type === 'image_url');
    expect(images).toHaveLength(2);
    expect(images.map(part => part.image_url.url)).toEqual([TARGET_IMAGE, CANDIDATE_IMAGE]);
    expect(text).toContain(provider.title);
    if (expectBoxPolicy) {
      expect(text).toContain('SPORTS CARD BOX IDENTITY POLICY');
      expect(text).toContain('BBCE BOX AUTHENTICATION');
      expect(text).toContain('Missing grading state remains unknown, not newly raw');
    }
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    expect(index).toBeDefined();
    const response = responses.length > 1 ? responses.shift()! : responses[0];
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ ...response, candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).toHaveBeenCalledTimes(expectedModelCalls);
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe('eBay Active BBCE Certified authentication-only box grading through the real route', () => {
  it.each(['missing', 'Unknown'])('dispatches the screenshot-title USD 250 box with %s grading state and retains a model-confirmed context match', async state => {
    expectedModelCalls = 1;
    const target = state === 'missing' ? TARGET : targetWithDetails({ isGraded: 'Unknown' });
    // No top-level company: the actual target authentication company lives in itemDetails.
    expect(target).not.toHaveProperty('certificationCompany');
    expect(target).not.toHaveProperty('grade');
    expect(provider.localizedAspects.some((aspect: Row) => /^(?:is ?graded|graded|grade|numeric ?grade|grading company|grader)$/i.test(aspect.name))).toBe(false);
    const { packet, row } = await route(target);
    expect(offline.model, JSON.stringify({ execution: row.visualExecution, reasons: row.preVisionExclusionReasons, debug: packet.debug })).toHaveBeenCalledTimes(1);
    expect(row.preVisionExclusionReasons ?? []).toEqual([]);
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
    expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 });
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualReviewStatus).toBe('match');
    expect(row.visualEvidence).toMatchObject(AUTHENTICATION_EVIDENCE);
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(55);
    const grading = row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'isGraded');
    expect(grading).toMatchObject({ targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' });
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=Yes');
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
    expect(currentMarketContextAdmission(row), JSON.stringify(row.metadataFieldComparisons)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(row).label).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    const html = expectNotSubmittedAndRender(packet);
    expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(html).not.toContain('NOT USED — HARD EXCLUSION');
    expect(Number(typeof row.price === 'object' ? row.price.value : row.price)).toBe(250);
    expect(row.currency).toBe('USD');
    expect(row.completed).not.toBe(true);
    const normalized = packet.visualFilter.listings[0].marketplaceCandidate;
    expect(normalized).toMatchObject({ price: 250, currency: 'USD', priceBasis: 'asking', saleStatus: 'active' });
  });

  it.each(['productFormat', 'format'])('admits an explicitly ungraded BBCE-authenticated box with %s Box and actual raw presentation evidence', async formatField => {
    expectedModelCalls = 1;
    // A known product-name anchor keeps the alias fixture review eligible without
    // changing the existing scorer's productFormat-only points or Wax parsing.
    const target = targetWithDetails({ productName: 'Topps', productFormat: undefined, [formatField]: 'Box', isGraded: 'No' });
    responses = [{ ...MATCH,
      rationale: 'Both images show the same authenticated 1987 Topps Baseball unopened wax box product and compatible contents. The box is presented without a numerical grading slab or grading label; BBCE authenticates the box rather than assigning a numerical grade.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, rawOrLooseVisible: true } }];
    expect(provider).not.toHaveProperty('itemType');
    expect(provider).not.toHaveProperty('grade');
    expect(target).not.toHaveProperty('certificationCompany');
    const { packet, row } = await route(target);
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.preVisionExclusionReasons ?? []).toEqual([]);
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualEvidence).toMatchObject({ ...AUTHENTICATION_EVIDENCE, rawOrLooseVisible: true });
    expect(row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'isGraded')).toMatchObject({
      targetValue: 'No', candidateValue: 'Unknown', titleDerivedValue: 'Unknown',
    });
    expect(currentMarketContextAdmission(row), JSON.stringify(row.metadataFieldComparisons)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(row).label).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(expectNotSubmittedAndRender(packet)).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('allows a format-only Pack label to receive a usable model-owned Match', async () => {
    expectedModelCalls = 1;
    expectBoxPolicy = false;
    const { packet, row } = await route(targetWithDetails({ productFormat: undefined, format: 'Pack' }));
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(expectNotSubmittedAndRender(packet)).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it.each([
    ['explicit candidate isGraded Yes', (row: Row) => { row.itemDetails = { isGraded: 'Yes' }; }],
    ['compact PSA10 title', (row: Row) => { row.title += ' PSA10'; }],
    ['actual numerical grade', (row: Row) => { row.itemDetails = { grade: '10' }; }],
    ['explicit graded title', (row: Row) => { row.title += ' Graded'; }],
  ] as const)('holds independent grading against an original Unknown target at the actual destination: %s', async (name, change) => {
    expectedModelCalls = name === 'compact PSA10 title' ? 0 : 1;
    change(provider);
    const { packet, row } = await route();
    if (name === 'compact PSA10 title') expectHardHeld(packet, row);
    else expectGradingReview(packet, row);
  });

  it.each([
    ['explicit graded metadata', (row: Row) => { row.itemDetails = { isGraded: 'Yes' }; }],
    ['numericGrade alias with no grader label', (row: Row) => { row.itemDetails = { numericGrade: '10' }; }],
    ['numeric grade in provider aspects', (_row: Row) => { addAspect('Grade', '10'); }],
    ['compact PSA10', (row: Row) => { row.title += ' PSA10'; }],
  ] as const)('independently holds real grading without changing original Unknown facts: %s', async (name, change) => {
    expectedModelCalls = name === 'compact PSA10' ? 0 : 1;
    provider.title = '1987 Topps Baseball Unopened Wax Box - BBCE Authentic - FASC!';
    change(provider);
    const { packet, row } = await route();
    if (name === 'compact PSA10') expectHardHeld(packet, row);
    else expectGradingReview(packet, row);
  });

  it('does not let primary raw metadata hide an original localized Graded Yes observation', async () => {
    provider.title = '1987 Topps Baseball Unopened Wax Box - BBCE Authentic - FASC!';
    provider.itemDetails = { isGraded: 'No' };
    addAspect('Graded', 'Yes');
    const { packet, row } = await route(targetWithDetails({ isGraded: 'No' }));
    expectHardHeld(packet, row);
  });

  it.each(['PSA', 'iCert'])('does not dispatch a BBCE candidate against a different explicit target authentication company %s', async company => {
    const { packet, row } = await route(targetWithDetails({ authenticationCompany: company }));
    expectHardHeld(packet, row);
  });

  it.each(['isGraded', 'graded'])('preserves explicit ungraded-target versus graded-candidate safeguards (%s)', async field => {
    provider.itemDetails = { [field]: 'Yes' };
    const { packet, row } = await route(targetWithDetails({ isGraded: 'No' }));
    expectHardHeld(packet, row);
  });

  it('does not dispatch a candidate with conflicting actual numerical grade against an explicitly graded target', async () => {
    addAspect('Grade', '10');
    const target = { ...targetWithDetails({ isGraded: 'Yes', grade: '9' }), grade: '9', certificationCompany: 'BBCE' };
    const { packet, row } = await route(target);
    expectHardHeld(packet, row);
  });

  it('keeps the actual model NO MATCH for independently different product identity out of current context', async () => {
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'The candidate image identifies a different box product and different contents, independently of BBCE authentication or grading state.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(55);
    expect(candidateVisualFinalDecision(row)).toBe('no_match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(expectNotSubmittedAndRender(packet)).toContain('NOT USED — HARD EXCLUSION');
  });

  it('keeps genuine unresolved model evidence inconclusive through the bounded independent retry', async () => {
    expectedModelCalls = 2;
    responses = [{ ...MATCH, finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'medium',
      rationale: 'The actual product identity and contents remain unreadable in the available images; BBCE authentication cannot supply that missing identity evidence.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'unresolved' } }];
    const { packet, row } = await route();
    expect(row.metadataMatchScore).toBeGreaterThanOrEqual(55);
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts).toMatchObject([
      { stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' },
    ]);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(expectNotSubmittedAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
});
