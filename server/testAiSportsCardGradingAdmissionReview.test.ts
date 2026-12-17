import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { readSourceGradeClaimsFromTitle } from '../shared/testAiGradeComparison';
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

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; expectedModelCalls = 0;
  provider = structuredClone(PROVIDER); responses = [structuredClone(MATCH)];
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


describe('sports-card grading admission independent real-route controls', () => {
  const fullEvidence = { ...AUTHENTICATION_EVIDENCE, slabVisible: true, gradingLabelVisible: true,
    graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false };
  const cases = [
    { name: 'Unknown target authentication-only box positive', changes: { isGraded: 'Unknown' }, expectedAdmission: true, targetState: 'unknown', candidateState: 'unknown', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'No target authentication-only box with raw pixels positive', changes: { isGraded: 'No' }, evidence: { ...AUTHENTICATION_EVIDENCE, rawOrLooseVisible: true }, expectedAdmission: true, targetState: 'raw', candidateState: 'unknown', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'No target vs candidate explicit Yes', changes: { isGraded: 'No' }, candidate: { isGraded: 'Yes' }, expectedAdmission: false, targetState: 'raw', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'No target vs candidate numeric grade 9', changes: { isGraded: 'No' }, candidate: { grade: '9' }, expectedAdmission: false, targetState: 'raw', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'No target vs candidate title Grade 9', changes: { isGraded: 'No' }, suffix: 'Grade 9', expectedAdmission: false, targetState: 'raw', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown target vs candidate numeric grade 9 no grade pixels', changes: { isGraded: 'Unknown' }, candidate: { grade: '9' }, expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 1, visual: "match", code: 'ACTIVE_GRADING_REVIEW_REQUIRED' },
    { name: 'Unknown target vs candidate numeric grade 9 full graded pixels but no target grade', changes: { isGraded: 'Unknown' }, candidate: { grade: '9' }, evidence: fullEvidence, expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 1, visual: "match", code: 'ACTIVE_GRADING_REVIEW_REQUIRED' },
    { name: 'Unknown target vs candidate explicit Yes no grade pixels', changes: { isGraded: 'Unknown' }, candidate: { isGraded: 'Yes' }, expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 1, visual: "match", code: 'ACTIVE_GRADING_REVIEW_REQUIRED' },
    { name: 'Unknown target vs candidate title PSA10 no grade pixels', changes: { isGraded: 'Unknown' }, suffix: 'PSA10', expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown target vs candidate title PSA 10 no grade pixels', changes: { isGraded: 'Unknown' }, suffix: 'PSA 10', expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown target vs candidate independent structured PSA grader', changes: { isGraded: 'Unknown' }, candidate: { gradingCompany: 'PSA' }, expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Actual target grade 10 BBCE vs compact PSA10 equal numeric but opposing grader', changes: { isGraded: 'Yes', grade: '10' }, targetGrade: '10', suffix: 'PSA10', evidence: fullEvidence, expectedAdmission: false, targetState: 'graded', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Actual target grade 10 BBCE vs spaced PSA 10 equal numeric but opposing grader', changes: { isGraded: 'Yes', grade: '10' }, targetGrade: '10', suffix: 'PSA 10', evidence: fullEvidence, expectedAdmission: false, targetState: 'graded', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown target vs opposing candidate No and numeric grade 9', changes: { isGraded: 'Unknown' }, candidate: { isGraded: 'No', grade: '9' }, expectedAdmission: false, targetState: 'unknown', candidateState: 'conflicted', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Opposing target No and numeric grade 9 vs candidate grade 9', changes: { isGraded: 'No', grade: '9' }, targetGrade: '9', candidate: { grade: '9' }, evidence: fullEvidence, expectedAdmission: false, targetState: 'conflicted', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown typed state with actual target grade 9 vs candidate grade 9 positive', changes: { isGraded: 'Unknown', grade: '9' }, targetGrade: '9', candidate: { grade: '9' }, evidence: fullEvidence, expectedAdmission: true, targetState: 'graded', candidateState: 'graded', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'Unknown typed state with actual target grade 9 vs candidate grade 10', changes: { isGraded: 'Unknown', grade: '9' }, targetGrade: '9', candidate: { grade: '10' }, evidence: fullEvidence, expectedAdmission: false, targetState: 'graded', candidateState: 'graded', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Unknown typed state with actual target grade 9 vs candidate Unknown no grade pixels', changes: { isGraded: 'Unknown', grade: '9' }, targetGrade: '9', expectedAdmission: false, targetState: 'graded', candidateState: 'unknown', calls: 2, visual: "inconclusive", code: 'VISUAL_INCONCLUSIVE' },
    { name: 'Explicit Yes target grade 9 vs candidate grade 9 positive', changes: { isGraded: 'Yes', grade: '9' }, targetGrade: '9', candidate: { grade: '9' }, evidence: fullEvidence, expectedAdmission: true, targetState: 'graded', candidateState: 'graded', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'Explicit Yes target grade 9 vs candidate No', changes: { isGraded: 'Yes', grade: '9' }, targetGrade: '9', candidate: { isGraded: 'No' }, expectedAdmission: false, targetState: 'graded', candidateState: 'raw', calls: 0, visual: undefined, code: 'HARD_EXCLUDED' },
    { name: 'Pack format only with successful authentication model receipt', changes: { productFormat: undefined, format: 'Pack', isGraded: 'Unknown' }, expectedAdmission: true, targetState: 'unknown', candidateState: 'unknown', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'Pack format only with successful full graded model receipt', changes: { productFormat: undefined, format: 'Pack', isGraded: 'Unknown' }, evidence: fullEvidence, expectedAdmission: true, targetState: 'unknown', candidateState: 'unknown', calls: 1, visual: "match", code: 'ACTIVE_MARKET_CONTEXT_MATCH' },
    { name: 'Unknown target vs actual candidate grade 9 model Inconclusive', changes: { isGraded: 'Unknown' }, candidate: { grade: '9' }, decision: 'inconclusive', expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 2, visual: "inconclusive", code: 'VISUAL_INCONCLUSIVE' },
    { name: 'Unknown target vs actual candidate grade 9 model No Match', changes: { isGraded: 'Unknown' }, candidate: { grade: '9' }, decision: 'no_match', expectedAdmission: false, targetState: 'unknown', candidateState: 'graded', calls: 2, visual: "inconclusive", code: 'VISUAL_INCONCLUSIVE' },
  ];
  it.each(cases)('$name', async fixture => {
    expectedModelCalls = fixture.calls;
    const target = targetWithDetails(fixture.changes) as typeof TARGET & { grade?: string };
    if (fixture.targetGrade) target.grade = fixture.targetGrade;
    if (fixture.candidate) provider.itemDetails = fixture.candidate;
    if (fixture.suffix) provider.title += ' ' + fixture.suffix;
    const decision = fixture.decision || 'match';
    responses = [{ ...MATCH, finalDecision: decision,
      verdict: decision === 'inconclusive' ? 'unreadable' : decision === 'no_match' ? 'mismatch' : 'match',
      rationale: decision === 'match' ? 'Controlled product identity Match; structured visual facts are returned verbatim and do not establish an undeclared target grade.'
        : 'Controlled model-owned unresolved or different product identity; never promote from metadata.',
      visualEvidence: fixture.evidence || AUTHENTICATION_EVIDENCE }];
    const { packet, row } = await route(target);
    const originalContext = { category: target.category, title: target.title, itemType: target.itemType,
      productFormat: fixture.changes.format || 'Box' };
    expect(determineExplicitGradingState({ ...JSON.parse(target.itemDetails), grade: target.grade }, originalContext).state).toBe(fixture.targetState);
    expect(determineExplicitGradingState(provider, { ...originalContext, title: provider.title, productFormat: 'Box' }).state).toBe(fixture.candidateState);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: fixture.expectedAdmission,
      basis: fixture.expectedAdmission ? 'visual_match' : 'held' });
    expect(candidateFinalDecision(row).code).toBe(fixture.code);
    expect(candidateVisualFinalDecision(row)).toBe(fixture.visual);
    const html = expectNotSubmittedAndRender(packet);
    expect(html.includes('MATCH CONFIRMED — CURRENT MARKET CONTEXT')).toBe(fixture.expectedAdmission);
    if (fixture.calls === 0) expectHardHeld(packet, row);
    else {
      expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
      expect(row.visualExecution.attempts).toHaveLength(fixture.calls);
      expect(row.visualExecution.attempts.every((attempt: Row) => attempt.outcome === 'usable_review')).toBe(true);
    }
    if (fixture.code === 'ACTIVE_GRADING_REVIEW_REQUIRED') {
      expect(html).toContain('NOT USED — REVIEW REQUIRED');
      expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
      expect(JSON.parse(target.itemDetails)).not.toHaveProperty('grade');
    }
  });
});

describe('contextual physical title grader preservation', () => {
  const targetMetadata = 'category=sports_cards; itemType=unopened_product; title=1987 Topps Baseball Box; authenticationCompany=BBCE';
  it.each(['PSA10', 'BGS9.5', 'BVG9', 'PSA10 BGS9.5'])('retains every actual title grader alongside BBCE: %s', suffix => {
    const title = `${TITLE} ${suffix}`;
    expect(readSourceGradeClaimsFromTitle(title, { category: 'sports_cards' }).some(claim => Boolean(claim.grader))).toBe(true);
    const original = { title };
    const preserved = structuredClone(original);
    expect(assessSportsCardCertificationSeal(targetMetadata, original)).toMatchObject({ pairedCertified: true, companyConflict: true });
    expect(original).toEqual(preserved);
  });
  it('keeps a later compact grader even when the first parsed grader matches the target', () => {
    const target = targetMetadata.replace('authenticationCompany=BBCE', 'authenticationCompany=PSA');
    expect(assessSportsCardCertificationSeal(target, { title: '1987 Topps Baseball Box PSA10 BVG9' }))
      .toMatchObject({ pairedCertified: true, companyConflict: true });
  });
  it.each(['not PSA10', 'without PSA10', 'PSA10 autograph grade', 'autograph PSA10', 'PSA style 10'])
  ('does not add a physical grader from excluded or non-physical claim %s', suffix => {
    const title = `${TITLE} ${suffix}`;
    expect(readSourceGradeClaimsFromTitle(title, { category: 'sports_cards' })).toEqual([]);
    expect(assessSportsCardCertificationSeal(targetMetadata, { title })).toMatchObject({ pairedCertified: true, companyConflict: false });
  });
});

describe('format-only Pack labels preserve the actual negative model decision', () => {
  it.each(['no_match', 'inconclusive'])('never admits a controlled model %s on Pack format alone', async decision => {
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: decision, verdict: decision === 'no_match' ? 'mismatch' : 'unreadable',
      rationale: decision === 'no_match'
        ? 'The images show independently different actual product identity and different contents, not merely a Pack or Box label.'
        : 'The actual product identity and contents cannot be read; a format label cannot resolve them.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false,
        boxIdentityAssessment: decision === 'no_match' ? 'different_identity_or_contents' : 'unresolved' } }];
    const { packet, row } = await route(targetWithDetails({ productFormat: undefined, format: 'Pack', isGraded: 'Unknown' }));
    expect(candidateVisualFinalDecision(row)).toBe(decision);
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(expectNotSubmittedAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
});
