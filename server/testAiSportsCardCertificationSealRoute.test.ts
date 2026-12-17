import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHash, createHmac } from 'node:crypto';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Certification-seal route tests forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'certification-seal-route-signing-key', appId: 'certification-seal-route' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, transferVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
type Seal = 'No' | undefined;
type CompanySource = 'structured' | 'title';
const NOW = new Date('2026-12-14T03:05:00Z');
const KEY = 'certification-seal-route-signing-key';
const TARGET_IMAGE = 'https://example.test/certification-seal-target.jpg';
const IMAGE = 'https://example.test/certification-seal-candidate.jpg';
const POLICY = 'PAIRED CERTIFICATION FACTORY-SEAL POLICY';
const CURRENT_SOLD_COMPS_KEY = `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8`;
const BASE_DETAILS = { productName: 'O-Pee-Chee', manufacturer: 'O-Pee-Chee', sport: 'Hockey',
  year: '1987', productFormat: 'Box', isGraded: 'No' };
const EVIDENCE = { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
  gradeMatches: true, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true, dateMatches: true,
  varietyMatches: true, boxIdentityAssessment: 'same_product' };
const MATCH = { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'Synthetic images establish the same complete O-Pee-Chee 1987 Hockey box product and compatible contents, with no slab or numeric grade. Both boxes have explicit BBCE authentication.',
  visualDifferences: [], visualEvidence: EVIDENCE };
const FORM_ONLY = { ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
  rationale: 'The same complete box artwork is shown, but candidate framing and the wax-box label differ. Form labels alone do not establish different contents.',
  visualEvidence: { ...EVIDENCE, boxIdentityAssessment: 'form_or_presentation_only' } };
const TOPPS_TITLE = '1987 Topps Baseball Wax Box BBCE/FASC. FROM A SEALED CASE! FASC!';
const TOPPS_MATCH = { ...MATCH,
  rationale: 'Synthetic images establish the same complete 1987 Topps Baseball unopened wax box and compatible contents. BBCE is box authentication; Topps is the manufacturer, not an authenticator. Neither box has a slab or numerical grade.' };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
let target: Row & { title: string; category: string; itemType: string; itemDetails: string };
let provider: Row;
let responses: Array<Row | null>;
let providerCalls: number;
let prompts: string[];

function configure(targetSeal: Seal = undefined, candidateSeal: Seal = undefined,
  candidateCompanySource: CompanySource = 'structured', targetCompanySource: CompanySource = 'structured') {
  const targetDetails: Row = { ...BASE_DETAILS, ...(targetSeal === undefined ? {} : { factorySealed: targetSeal }) };
  const candidateDetails: Row = { ...BASE_DETAILS, ...(candidateSeal === undefined ? {} : { factorySealed: candidateSeal }) };
  if (targetCompanySource === 'structured') targetDetails.authenticationCompany = 'BBCE';
  if (candidateCompanySource === 'structured') candidateDetails.authenticationCompany = 'BBCE';
  target = { title: `1987 O-Pee-Chee Hockey Box${targetCompanySource === 'title' ? ' BBCE AUTHENTIC' : ''}`,
    category: 'sports_cards', itemType: 'unopened_product',
    ...(targetCompanySource === 'structured' ? { certificationCompany: 'BBCE' } : {}),
    itemDetails: JSON.stringify(targetDetails) };
  provider = { title: `1986-87 O-PEE-CHEE HOCKEY WAX BOX${candidateCompanySource === 'title' ? ' BBCE AUTHENTIC' : ''}`,
    itemId: '176198607019', url: 'https://www.ebay.com/itm/176198607019',
    soldPrice: '3850.00', soldCurrency: 'USD', buyingFormat: 'buyItNow', listingType: 'sold',
    endedAt: '2026-11-30', thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE,
    itemDetails: candidateDetails,
    ...(candidateCompanySource === 'structured' ? { certificationCompany: 'BBCE' } : {}) };
}

function configureToppsManufacturer(companyFields: string[]) {
  configure('No', 'No', 'title');
  const product = { productName: 'Topps', manufacturer: 'Topps', sport: 'Baseball', year: '1987',
    productFormat: 'Box', productType: 'Wax', authenticated: 'Yes', fromASealedCase: 'Yes', factorySealed: 'No' };
  target.title = '1987 Topps Baseball Box';
  target.itemDetails = JSON.stringify({ ...product, authenticationCompany: 'BBCE' });
  provider.title = TOPPS_TITLE;
  provider.itemDetails = { ...product, ...Object.fromEntries(companyFields.map(field => [field, 'Topps'])) };
  responses = [structuredClone(TOPPS_MATCH)];
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', 'certification-seal-route-api-key'); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  configure(); responses = [structuredClone(MATCH)]; providerCalls = 0; prompts = [];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && (init?.method === undefined || init.method === 'GET')
      && new Headers(init?.headers).get('Authorization') === 'Bearer certification-seal-route-api-key') {
      return new Response(JSON.stringify({ items: ++providerCalls === 1 ? [structuredClone(provider)] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`); throw new Error('Only mocked provider HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    prompts.push(text);
    const images = parts.filter(part => part.type === 'image_url');
    expect(images.map(part => part.image_url.url)).toEqual([TARGET_IMAGE, IMAGE]);
    expect(text).toContain(provider.title); expect(text).toContain(target.title);
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1]; expect(index).toBeDefined();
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
  expect(CURRENT_SOLD_COMPS_KEY.length).toBeLessThanOrEqual(80);
  const packet = wire(await caller().getSoldCompsData({ ...target, imageUrl: TARGET_IMAGE, approvalTarget: target,
    approvalTargetImageReference: TARGET_IMAGE,
    visualReviewVersion: CURRENT_SOLD_COMPS_KEY } as any)) as Row;
  expect(packet.error).toBeNull(); expect(packet.audit.ledger).toHaveLength(1);
  expect(target).toEqual(originalTarget); expect(provider).toEqual(originalProvider);
  const row = packet.audit.ledger[0] as Row;
  const runId = 'paired-certification-seal-real-item-a';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId);
  expect(intake.submitted).toHaveLength(1);
  const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted }));
  expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }) }));
  expect(target).toEqual(originalTarget); expect(provider).toEqual(originalProvider);
  return { packet, row, intake, profile, html };
}

function assertPairedPrompt() {
  expect(prompts.length).toBeGreaterThan(0);
  for (const text of prompts) {
    expect(text).toContain(POLICY);
    const policy = text.slice(text.indexOf(POLICY));
    expect(policy).toMatch(/target[^\n]*BBCE/i);
    expect(policy).toMatch(/candidate[^\n]*BBCE/i);
    expect(policy).toMatch(/factory.?seal/i);
  }
}
function assertRealSealAward(row: Row, source: CompanySource) {
  const awards = (row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'factorySealed');
  expect(awards, JSON.stringify(row.metadataFieldComparisons)).toHaveLength(1);
  expect(awards[0]).toMatchObject({ field: 'factorySealed', awardedPoints: 5, source });
  expect(awards[0].evidence).toEqual(expect.arrayContaining([expect.objectContaining({ source, value: expect.stringMatching(/BBCE/i) })]));
  const comparisons = row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'factorySealed');
  expect(comparisons).toHaveLength(1);
  expect(comparisons[0]).toMatchObject({ targetValue: 'Yes', candidateValue: 'Yes', status: 'match',
    rankingContribution: { awardedPoints: 5, matched: true } });
  expect(comparisons[0].rankingContribution.awards).toHaveLength(1);
  expect(comparisons[0].rankingContribution.scoringEvidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ awardField: 'factorySealed', source, awardedPoints: 5 }) ]));
  expect(comparisons[0].scoreExplanation).toMatch(/paired certification/i);
  expect(comparisons[0].scoreExplanation).toMatch(/target.*BBCE/i);
  expect(comparisons[0].scoreExplanation).toMatch(/candidate.*BBCE/i);
  expect(comparisons[0].scoreExplanation).toMatch(/original.*factory sealed/i);
  expect(awards[0].evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ field: expect.stringMatching(/^target\./), value: expect.stringMatching(/BBCE/i) }),
    expect.objectContaining({ field: expect.stringMatching(/^candidate\./), value: expect.stringMatching(/BBCE/i) }),
  ]));
}
function assertToppsTitleCompany(row: Row, companyFields: string[]) {
  const comparison = row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'authenticationCompany');
  const bare = (value: unknown) => String(value ?? '').replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+(?:target\s+)?(?:title|metadata)\)\s*$/i, '').trim();
  expect(comparison, JSON.stringify(row.metadataFieldComparisons)).toBeDefined();
  expect(bare(comparison.targetValue)).toBe('BBCE');
  expect(bare(comparison.candidateValue)).toBe('BBCE');
  expect(bare(comparison.titleDerivedValue)).toBe('BBCE');
  expect(comparison.status).toBe('match');
  expect(comparison.scoreExplanation).toMatch(/Topps/i);
  expect(comparison.scoreExplanation).toMatch(/manufacturer/i);
  expect(comparison.rankingContribution).toMatchObject({ potentialPoints: 10, awardedPoints: 10, sources: ['title'] });
  const awards = row.metadataScoreAwards.filter((award: Row) => award.field === 'authenticationCompany');
  expect(awards).toHaveLength(1);
  expect(awards[0]).toMatchObject({ source: 'title', awardedPoints: 10 });
  expect(awards[0].evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ field: 'title', source: 'title', value: expect.stringMatching(/BBCE/i) }) ]));
  for (const field of companyFields) {
    expect(row.rawMetadata.itemDetails[field]).toBe('Topps');
    expect(row.providerMetadata.itemDetails[field]).toBe('Topps');
    expect(provider.itemDetails[field]).toBe('Topps');
  }
  expect(JSON.parse(target.itemDetails)).toMatchObject({ manufacturer: 'Topps', authenticationCompany: 'BBCE', factorySealed: 'No' });
  expect(row.rawMetadata.itemDetails.factorySealed).toBe('No');
  expect(row.providerMetadata.itemDetails.factorySealed).toBe('No');
}
function assertMatchAdmission(result: Awaited<ReturnType<typeof route>>, price = 3850) {
  const { row, profile, html } = result;
  expect(row).toMatchObject({ price, visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
    visualExecution: { state: 'completed', hardExclusion: false }, identityApproval: { status: 'approved', origin: 'server_final_visual' } });
  expect(candidateVisualFinalDecision(row)).toBe('match');
  expect(row.visualEvidence.boxIdentityAssessment).toBe('same_product');
  expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  const payload = JSON.parse(Buffer.from(row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
  expect(payload.facts.visualReviewFinalDecision).toBe('match');
  expect(payload.identityApproval.decidingEvidence.boxIdentityAssessment).toBe('same_product');
  const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
  expect(candidateVisualFinalDecision(normalized[0])).toBe('match');
  expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).not.toBeNull();
  expect(profile.primaryValue, JSON.stringify({ approvalFailure: row.approvalFailure, use: profile.comparables[0]?.valuationUse })).toBe(Math.round(price));
  expect(profile.authoritativeSaleCount).toBe(1);
  expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  expect(html).toContain('USED IN VALUATION'); expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(1);
  return payload;
}
async function assertHardHeld() {
  const result = await route();
  expect(offline.model, JSON.stringify(result.row)).not.toHaveBeenCalled();
  expect(result.row.visualExecution).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
  expect(result.row.identityApproval).toBeUndefined(); expect(result.packet.audit.valuationEligible).toBe(0);
  expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_MARKET_CONTEXT');
  expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
  expect(result.html).toContain('NOT USED — HARD EXCLUSION'); expect(result.html).not.toContain('USED IN VALUATION');
  return result;
}

// Only external provider/model responses and forbidden DB access are mocked.
// Synthetic model MATCH fixtures do not claim that a live model has reviewed these images.
describe('paired Sports Card certification seal through actual Sold-Comps, signed intake, audit and SSR (offline)', () => {
  const pairedCases = [undefined, 'No'].flatMap(targetSeal => [undefined, 'No'].flatMap(candidateSeal =>
    (['structured', 'title'] as const).map(source => ({ targetSeal: targetSeal as Seal, candidateSeal: candidateSeal as Seal, source }))));
  it.each(pairedCases)('derives both Yes once for target=$targetSeal candidate=$candidateSeal with $source BBCE evidence', async ({ targetSeal, candidateSeal, source }) => {
    configure(targetSeal, candidateSeal, source);
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    assertPairedPrompt(); assertRealSealAward(result.row, source);
    const payload = assertMatchAdmission(result);
    if (targetSeal === 'No') expect(payload.identityApproval.targetFields.sealed).toBe('no');
    else expect(payload.identityApproval.targetFields.sealed).toBeUndefined();
    if (candidateSeal === 'No') {
      expect(result.row.rawMetadata.itemDetails.factorySealed).toBe('No');
      expect(result.row.providerMetadata.itemDetails.factorySealed).toBe('No');
    }
  });

  it('accepts established BBCE Authentic title evidence on both sides without globally changing target No', async () => {
    configure('No', 'No', 'title', 'title');
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    assertPairedPrompt(); assertRealSealAward(result.row, 'title');
    const payload = assertMatchAdmission(result);
    expect(payload.identityApproval.targetFields.sealed).toBe('no');
    expect(JSON.parse(target.itemDetails).factorySealed).toBe('No');
  });

  it.each(['structured', 'title'] as const)('admits BBCE Box authentication without isGraded or numeric grade on either side using %s witnesses', async source => {
    configure('No', 'No', source, source);
    const details = JSON.parse(target.itemDetails); delete details.isGraded;
    target.itemDetails = JSON.stringify(details); delete provider.itemDetails.isGraded;
    expect(JSON.parse(target.itemDetails)).toMatchObject({ productFormat: 'Box' });
    expect(provider.itemDetails).toMatchObject({ productFormat: 'Box' });
    expect(JSON.parse(target.itemDetails)).not.toHaveProperty('isGraded');
    expect(provider.itemDetails).not.toHaveProperty('isGraded');
    expect(JSON.parse(target.itemDetails)).not.toHaveProperty('grade');
    expect(provider.itemDetails).not.toHaveProperty('grade');
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    assertPairedPrompt(); assertRealSealAward(result.row, source);
    const payload = assertMatchAdmission(result);
    expect(payload.identityApproval.targetFields.sealed).toBe('no');
    expect(result.row.rawMetadata.itemDetails).not.toHaveProperty('isGraded');
    expect(result.row.providerMetadata.itemDetails).not.toHaveProperty('isGraded');
  });

  it.each([{ company: 'BBCE', grade: '10' }, { company: 'PSA', grade: undefined }])(
    'does not waive required grading for $company Box with grade=$grade and missing isGraded on both sides', async ({ company, grade }) => {
      configure('No', 'No');
      const details = JSON.parse(target.itemDetails); delete details.isGraded;
      details.authenticationCompany = company;
      if (grade !== undefined) details.grade = grade;
      target.itemDetails = JSON.stringify(details); target.certificationCompany = company;
      delete provider.itemDetails.isGraded;
      provider.itemDetails.authenticationCompany = company; provider.certificationCompany = company;
      if (grade !== undefined) provider.itemDetails.grade = grade;
      const result = await route();
      expect(candidateVisualFinalDecision(result.row), JSON.stringify(result.row)).not.toBe('match');
      expect(result.row.identityApproval).toBeUndefined();
      expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
      expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
      expect(result.html).not.toContain('USED IN VALUATION');
    });

  it.each([true, 'Yes', '1'])('does not infer a factory seal from boolean/numeric-only company value %s on both sides', async company => {
    configure('No', 'No');
    const details = JSON.parse(target.itemDetails); details.authenticationCompany = company;
    target.itemDetails = JSON.stringify(details); delete target.certificationCompany;
    provider.itemDetails.authenticationCompany = company; provider.certificationCompany = company;
    expect(target.title).not.toMatch(/BBCE/i); expect(provider.title).not.toMatch(/BBCE/i);
    const { row } = await route();
    const comparisons = (row.metadataFieldComparisons ?? []).filter((field: Row) => field.fieldKey === 'factorySealed');
    expect(comparisons, JSON.stringify(row)).toHaveLength(1);
    expect(comparisons[0].targetValue).not.toBe('Yes');
    expect(comparisons[0].candidateValue).not.toBe('Yes');
    expect(comparisons[0].scoreExplanation ?? '').not.toMatch(/paired certification/i);
    expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'factorySealed')
      .flatMap((award: Row) => award.evidence ?? []).some((evidence: Row) => /^target\.|^candidate\./.test(evidence.field ?? ''))).toBe(false);
    for (const text of prompts) expect(text).toContain('There is no qualifying certified-pair seal inference');
  });

  it('uses actual top-level certificationCompany witnesses for both the existing company award and seal award', async () => {
    configure('No', 'No');
    const details = JSON.parse(target.itemDetails); delete details.authenticationCompany;
    target.itemDetails = JSON.stringify(details); delete provider.itemDetails.authenticationCompany;
    const result = await route(); assertPairedPrompt(); assertRealSealAward(result.row, 'structured'); assertMatchAdmission(result);
    const companyAwards = result.row.metadataScoreAwards.filter((award: Row) => award.field === 'authenticationCompany');
    expect(companyAwards).toHaveLength(1);
    expect(companyAwards[0]).toMatchObject({ awardedPoints: 10, source: 'structured' });
    expect(companyAwards[0].evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'certificationCompany', value: 'BBCE', source: 'structured' }) ]));
  });

  it.each([
    { label: 'authenticationCompany', fields: ['authenticationCompany'] },
    { label: 'gradingCompany', fields: ['gradingCompany'] },
    { label: 'certificationCompany and grader', fields: ['certificationCompany', 'grader'] },
  ])('uses title BBCE/FASC, not original Topps $label, in the real signed valuation', async ({ fields }) => {
    configureToppsManufacturer(fields);
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    assertPairedPrompt(); assertToppsTitleCompany(result.row, fields); assertRealSealAward(result.row, 'title');
    const payload = assertMatchAdmission(result);
    expect(payload.identityApproval.targetFields.sealed).toBe('no');
    expect(JSON.parse(target.itemDetails)).not.toHaveProperty('isGraded');
    expect(result.row.rawMetadata.itemDetails).not.toHaveProperty('isGraded');
    expect(result.html).toContain('Authentication Company');
    expect(result.html).toContain(TOPPS_TITLE);
  });

  it('never lets title BBCE/FASC or ignored Topps aliases hide an actual competing gradingCompany PSA', async () => {
    configureToppsManufacturer(['authenticationCompany', 'certificationCompany', 'grader']);
    provider.itemDetails.gradingCompany = 'PSA';
    const { row } = await assertHardHeld();
    expect(candidateVisualFinalDecision(row)).not.toBe('match');
    expect(row.rawMetadata.itemDetails).toMatchObject({ authenticationCompany: 'Topps', certificationCompany: 'Topps', grader: 'Topps', gradingCompany: 'PSA' });
    expect(row.providerMetadata.itemDetails.gradingCompany).toBe('PSA');
    expect(JSON.stringify([row.preVisionExclusionReasons, row.evidenceReasons, row.visualReviewRationale])).toMatch(/company|grading|graded/i);
    const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
  });

  it('reuses the same validated BBCE company and rejected Topps manufacturer witnesses in the deciding retry', async () => {
    const fields = ['authenticationCompany', 'gradingCompany', 'certificationCompany', 'grader'];
    configureToppsManufacturer(fields); responses = [structuredClone(FORM_ONLY), structuredClone(TOPPS_MATCH)];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPairedPrompt();
    expect(prompts).toHaveLength(2); expect(prompts[1]).not.toBe(prompts[0]);
    const policies = prompts.map(text => text.slice(text.indexOf(POLICY)).split('\n')[0]);
    expect(policies[1]).toBe(policies[0]);
    for (const policy of policies) {
      expect(policy).toContain('"target":{"company":"bbce"');
      expect(policy).toContain('"candidate":{"company":"bbce","field":"title"');
      expect(policy).toContain('known manufacturers were rejected as authentication evidence');
      expect(policy).toContain('Do not treat those manufacturer values as grading/authentication companies');
      for (const field of fields) expect(policy).toContain(`"field":"${field}","value":"Topps"`);
    }
    expect(result.row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' },
      { stage: 'high_resolution_retry', outcome: 'usable_review' }]);
    expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 2 });
    expect(result.row.visualAudit).toMatchObject({ retryStatus: 'performed', finalPass: 'high_resolution_retry' });
    assertToppsTitleCompany(result.row, fields); assertRealSealAward(result.row, 'title');
    const payload = assertMatchAdmission(result);
    expect(payload.identityApproval.targetFields.sealed).toBe('no');
  });

  it('rebuilds the paired policy and both actual company witnesses for the independent deciding retry', async () => {
    configure('No', undefined, 'title'); responses = [FORM_ONLY, MATCH];
    const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPairedPrompt();
    expect(prompts).toHaveLength(2); expect(prompts[1]).not.toBe(prompts[0]);
    expect(result.row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' },
      { stage: 'high_resolution_retry', outcome: 'usable_review' }]);
    expect(result.row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 2 });
    expect(result.row.visualAudit).toMatchObject({ retryStatus: 'performed', finalPass: 'high_resolution_retry' });
    assertRealSealAward(result.row, 'title'); assertMatchAdmission(result);
  });

  it('keeps original target No cryptographically bound and rejects No-to-Yes tampering in the actual intake', async () => {
    configure('No', 'No'); const result = await route();
    const payload = assertMatchAdmission(result); expect(payload.identityApproval.targetFields.sealed).toBe('no');
    const changedTarget = { ...target, itemDetails: JSON.stringify({ ...JSON.parse(target.itemDetails), factorySealed: 'Yes' }),
      approvalTargetImageReference: TARGET_IMAGE };
    const normalized = normalizeAnalysisMarketSales(wire([result.row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], changedTarget)).toBeNull();
    const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: changedTarget, sales: result.intake.submitted }));
    expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(audit.snapshot.profile.comparables[0].valuationUse?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
    expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  });

  const contrary = ['Opened', 'Resealed', 'Unsealed', 'Broken Seal', 'Empty Box', 'Loose Pack'];
  it.each(contrary.flatMap(evidence => ['No', 'Yes'].map(factorySealed => ({ evidence, factorySealed }))))(
    'hard-holds paired BBCE candidate $evidence despite structured factorySealed=$factorySealed before model', async ({ evidence, factorySealed }) => {
      configure('No', 'No'); provider.title += ` ${evidence}`; provider.itemDetails.factorySealed = factorySealed;
      const { row } = await assertHardHeld();
      expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'factorySealed' && award.awardedPoints > 0)).toHaveLength(0);
    });
  it.each(['Opened', 'Resealed', 'Unsealed', 'Broken Seal'])('hard-holds actual $evidence target evidence despite paired BBCE', async evidence => {
    configure('No', 'No'); target.title += ` ${evidence}`; await assertHardHeld();
  });

  it.each(['target', 'candidate'].flatMap(side => ['re-sealed', 'broken factory seal'].map(evidence => ({ side, evidence }))))(
    'hard-holds paired BBCE $side title evidence $evidence before model', async ({ side, evidence }) => {
      configure('No', 'No');
      if (side === 'target') target.title += ` ${evidence}`;
      else provider.title += ` ${evidence}`;
      const { row } = await assertHardHeld();
      expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'factorySealed' && award.awardedPoints > 0)).toHaveLength(0);
    });

  it.each(['target', 'candidate'].flatMap(side => [
    { field: 'packageType', value: 'empty box' }, { field: 'productForm', value: 'opened' },
  ].map(evidence => ({ side, ...evidence }))))(
    'hard-holds actual structured $side $field=$value despite paired BBCE before model', async ({ side, field, value }) => {
      configure('No', 'No');
      if (side === 'target') target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), [field]: value });
      else provider.itemDetails[field] = value;
      const { row } = await assertHardHeld();
      expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'factorySealed' && award.awardedPoints > 0)).toHaveLength(0);
    });

  it.each(['target', 'candidate'] as const)('does not hard-hold a valid paired BBCE box for negated not re-sealed $side wording', async side => {
    configure('No', 'No');
    if (side === 'target') target.title += ' not re-sealed';
    else provider.title += ' not re-sealed';
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    assertPairedPrompt(); assertRealSealAward(result.row, 'structured'); assertMatchAdmission(result);
  });

  it('hard-holds independently differing authentication companies even when both certify their products', async () => {
    configure('No', 'No'); provider.itemDetails.authenticationCompany = 'RVP'; provider.certificationCompany = 'RVP';
    const { html } = await assertHardHeld();
    expect(html).toContain('Authentication company differs');
    expect(html).not.toContain('Grading company differs');
  });
  it('retains the BBCE-candidate versus non-BBCE-target blocker', async () => {
    configure('No', 'No', 'title'); delete target.certificationCompany;
    target.itemDetails = JSON.stringify({ ...BASE_DETAILS, factorySealed: 'No' });
    const { html } = await assertHardHeld();
    expect(html).toContain('Authentication company differs');
    expect(html).not.toContain('Grading company differs');
  });
  it.each(['BBCE Sealed', 'BBCE'])('hard-holds the USD133.50 Basketball %s title through actual Sold-Comps and final audit', async claim => {
    configure(undefined, undefined, 'title');
    delete target.certificationCompany;
    target.title = '1990 Fleer Basketball Wax Box';
    target.itemDetails = JSON.stringify({ year: '1990', manufacturer: 'Fleer', sport: 'Basketball',
      productFormat: 'Box', productType: 'Wax', factorySealed: 'Yes', authenticationIncluded: 'No' });
    provider.title = `1990-91 Fleer Basketball Unopened Wax Box ${claim} Michael Jordan HOF`;
    provider.soldPrice = '133.50';
    provider.itemDetails = { authenticationCompany: 'Topps', productType: 'Wax', manufacturer: 'Topps', sport: 'Basketball' };
    const original = structuredClone(provider);
    const { row, html } = await assertHardHeld();
    const company = row.metadataFieldComparisons.find((field: Row) => field.fieldKey === 'authenticationCompany');
    expect(company).toMatchObject({ candidateValue: 'BBCE' });
    expect(company.titleDerivedValue).toMatch(/^BBCE(?:\s*\(|$)/);
    expect(company.scoreExplanation).toContain('Topps');
    // Manufacturer is the current first blocking reason; authentication-company
    // evidence remains independently asserted in the metadata comparison.
    expect(html).toContain('Manufacturer differs');
    expect(html).not.toContain('Grading company differs');
    expect(provider).toEqual(original);
  });
  it('does not infer a seal from target certification alone to erase an independent Yes-versus-No conflict', async () => {
    configure('No', 'No'); target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), factorySealed: 'Yes' });
    delete provider.certificationCompany; delete provider.itemDetails.authenticationCompany; await assertHardHeld();
  });
  it('keeps an independent FASC mismatch hard-held without valuation or context', async () => {
    configure('No', 'No'); target.itemDetails = JSON.stringify({ ...JSON.parse(target.itemDetails), fromASealedCase: 'Yes' });
    provider.itemDetails.fromASealedCase = 'No'; await assertHardHeld();
  });
  it('keeps independent graded-versus-raw product evidence hard-held despite paired certification', async () => {
    configure('No', 'No'); provider.itemDetails.isGraded = 'Yes'; provider.itemDetails.grade = '10';
    await assertHardHeld();
  });

  it.each([undefined, 'unresolved', 'form_or_presentation_only', 'invented_assessment'])(
    'does not fabricate a final match or valuation from paired certification with invalid box assessment %s', async basis => {
      configure('No', 'No'); responses = [{ ...MATCH, visualEvidence: { ...EVIDENCE, boxIdentityAssessment: basis } }];
      const result = await route(); expect(offline.model).toHaveBeenCalledTimes(2); assertPairedPrompt();
      expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); expect(result.row.identityApproval).toBeUndefined();
      expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
      expect(result.html).not.toContain('USED IN VALUATION');
    });
  it('does not fabricate a final match when the initial model response contains no review', async () => {
    configure('No', 'No'); responses = [null]; const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(1); assertPairedPrompt();
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); expect(result.row.identityApproval).toBeUndefined();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).not.toContain('USED IN VALUATION');
  });
  it('does not fabricate a final match when the independent deciding retry contains no review', async () => {
    configure('No', 'No'); responses = [FORM_ONLY, null]; const result = await route();
    expect(offline.model).toHaveBeenCalledTimes(2); assertPairedPrompt();
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); expect(result.row.identityApproval).toBeUndefined();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).not.toContain('USED IN VALUATION');
  });
  it('does not fabricate a final match when the independent deciding review fails', async () => {
    configure('No', 'No'); responses = [FORM_ONLY]; const implementation = offline.model.getMockImplementation()!;
    offline.model.mockImplementationOnce(implementation).mockRejectedValueOnce(new Error('Offline deciding review failed'));
    const result = await route(); expect(offline.model).toHaveBeenCalledTimes(2);
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive'); expect(result.row.identityApproval).toBeUndefined();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.html).not.toContain('USED IN VALUATION');
  });
  it('does not let paired certification bypass independent non-USD financial safeguards', async () => {
    configure('No', 'No'); provider.soldCurrency = 'GBP'; const result = await route();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).not.toContain('USED IN VALUATION');
  });
  it('keeps paired-certified old completed sales in historic context, never current valuation', async () => {
    configure('No', undefined, 'title'); provider.endedAt = '2024-11-30'; const result = await route();
    assertPairedPrompt(); assertRealSealAward(result.row, 'title');
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
  });
});

// Synthetic recent sold counterpart of the reported USD270 ACTIVE listing, not a claim that it sold
// or that a live model reviewed the screenshot. The real route owns parsing, decisions and signing.
describe('Fleer numbered wax-box title through real Sold-Comps, signed intake, audit and SSR (offline)', () => {
  const title = '1990 FLEER Basketball Wax Box Jordan 36 Sealed Packs #900';
  const target1990FleerBasketball = { productName: 'Fleer', manufacturer: 'Fleer', sport: 'Basketball',
    year: '1990', productFormat: 'Box', productType: 'WaxBox', factorySealed: 'Yes', isGraded: 'No',
    authenticationIncluded: 'No' };
  const match = { ...MATCH,
    rationale: 'Synthetic visual comparison confirms the same complete 1990 Fleer Basketball wax box and compatible 36 sealed-pack contents. Jordan marketing and trailing #900 do not identify a separate single card. Neither product requires or shows BBCE authentication or a numerical grade.' };

  beforeEach(() => {
    target.title = '1990 Fleer Basketball Wax Box';
    delete target.certificationCompany;
    target.itemDetails = JSON.stringify(target1990FleerBasketball);
    provider.title = title; provider.soldPrice = '270.00';
    delete provider.certificationCompany;
    provider.itemDetails = { ...target1990FleerBasketball };
    responses = [structuredClone(match)];
    expect(target).not.toHaveProperty('certificationCompany');
    expect(JSON.stringify([target, provider])).not.toMatch(/BBCE/i);
  });

  it('dispatches the exact #900 box and admits only the actual model MATCH/same_product at USD270', async () => {
    const result = await route();
    expect(offline.fetch).toHaveBeenCalled(); expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    expect(result.row.visualExecution).toMatchObject({ selectedForReview: true,
      identity: { finalDecision: 'match', decidingAttemptOrdinal: 1 } });
    expect(result.row.visualAudit).toMatchObject({ retryStatus: 'not_needed', finalPass: 'initial' });
    expect(result.row.metadataMatchScore).toBeGreaterThanOrEqual(55);
    expect(result.packet.audit.valuationEligible).toBe(1);
    const payload = assertMatchAdmission(result, 270);
    expect(payload.facts).toMatchObject({ title, price: 270, currency: 'USD', saleStatus: 'completed', priceBasis: 'sold' });
    expect(payload.identityApproval.decidingEvidence).toMatchObject(EVIDENCE);
    expect(result.row.title).toBe(title);
    expect(result.row.rawMetadata.itemDetails).toEqual(provider.itemDetails);
    expect(result.row.providerMetadata.itemDetails).toEqual(provider.itemDetails);
    expect(result.html).toContain(title); expect(result.html).toContain('USD 270');
    expect(JSON.parse(target.itemDetails)).toEqual(target1990FleerBasketball);
    for (const prompt of prompts) {
      expect(prompt).toContain(title); expect(prompt).toContain(target.title);
      expect(prompt).toContain('There is no qualifying certified-pair seal inference');
    }
  });

  it('also dispatches and values the exact title when the provider supplies no structured product details', async () => {
    delete provider.itemDetails;
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    expect(result.row.metadataMatchScore).toBeGreaterThanOrEqual(55);
    assertMatchAdmission(result, 270);
    expect(result.row.title).toBe(title); expect(result.html).toContain('USD 270');
    expect(provider).not.toHaveProperty('itemDetails');
  });

  it('keeps an actual model NO MATCH/contents conflict held despite the valid #900 product title', async () => {
    responses = [{ ...match, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'Synthetic actual visual review finds independently different offered contents, not a title-number inference.',
      visualEvidence: { ...EVIDENCE, identityMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row, profile, html } = await route();
    expect(offline.model, JSON.stringify(row)).toHaveBeenCalledTimes(1);
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true,
      identity: { finalDecision: 'no_match', decidingAttemptOrdinal: 1 } });
    expect(candidateVisualFinalDecision(row)).toBe('no_match');
    expect(row.visualEvidence.boxIdentityAssessment).toBe('different_identity_or_contents');
    expect(row.identityApproval).toBeUndefined(); expect(packet.audit.valuationEligible).toBe(0);
    const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
    expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    expect(html).toContain('NOT USED — HARD EXCLUSION'); expect(html).not.toContain('USED IN VALUATION');
  });

  it.each([
    { label: 'bare number without product title', candidateTitle: '1990 FLEER Basketball Jordan #900', details: {} },
    { label: 'card from a named box, not an offer of the box', candidateTitle: '1990 Fleer Basketball Michael Jordan #900 from a 1990 Fleer wax box', details: {} },
    { label: 'box packaging only', candidateTitle: '1990 Fleer Basketball Wax Box Packaging Only #900', details: {} },
    { label: 'genuine single card', candidateTitle: `${title} Single Card`, details: { itemType: 'single_card' } },
    { label: 'genuine graded card', candidateTitle: '1990 FLEER Basketball Michael Jordan #26 PSA 10', details: { isGraded: 'Yes', grade: '10', gradingCompany: 'PSA' } },
    { label: 'genuine complete set', candidateTitle: `${title} Complete Set`, details: { itemType: 'set' } },
    { label: 'genuine lot', candidateTitle: `${title} Lot of 2`, details: { itemType: 'collection_lot' } },
    { label: 'genuine collection', candidateTitle: `${title} Collection`, details: { itemType: 'collection_lot' } },
    { label: 'independent title authentication conflict', candidateTitle: `${title} BBCE Sealed`, details: {} },
    { label: 'independent structured authentication conflict', candidateTitle: title, details: { authenticationCompany: 'BBCE' } },
  ])('retains the $label pre-vision blocker, with no signed approval or valuation', async ({ label, candidateTitle, details }) => {
    provider.title = candidateTitle;
    provider.itemDetails = label === 'bare number without product title' ? details : { ...provider.itemDetails, ...details };
    const { row } = await assertHardHeld();
    expect(candidateVisualFinalDecision(row)).not.toBe('match');
    const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
  });

  it('retains strict canonical evidence and economic binding for the newly admitted #900 box', async () => {
    const result = await route(); assertMatchAdmission(result, 270);
    const verified = verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, { ...target, approvalTargetImageReference: TARGET_IMAGE })).not.toBeNull();
    for (const patch of [{ price: 99 }, { currency: 'GBP' }, { listingType: 'active' }, { listingType: undefined }]) {
      expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, ...patch })).toBe(false);
    }
    for (const changed of [{ boxIdentityAssessment: 'unresolved' }, { boxIdentityAssessment: 'different_identity_or_contents' },
      { identityMatches: false }, { artworkMatches: false }]) {
      const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
      Object.assign(payload.identityApproval.decidingEvidence, changed);
      payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
        facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const provenanceToken = `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
      expect(verifyCanonicalObservation({ provenanceToken }, { now: NOW, signingKey: KEY }).verified, JSON.stringify(changed)).toBe(false);
    }
  });

  it('does not admit unsigned or invalidly signed client MATCH/approval lookalikes for #900', async () => {
    const result = await route(); assertMatchAdmission(result, 270);
    for (const provenanceToken of [undefined, 'invalid.signature']) {
      const sales = wire(result.intake.submitted).map((sale: Row) => ({ ...sale, provenanceToken }));
      expect(verifyCanonicalObservation(sales[0], { now: NOW, signingKey: KEY }).verified).toBe(false);
      const normalized = normalizeAnalysisMarketSales(wire(sales), NOW, { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
      expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
      const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
      const audit = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales }));
      expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
      expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
      expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    }
  });
});

// Exact transcribed candidate title, with a controlled recent completed USD provider sale.
// Neither this fixture nor the mocked model claims a live listing/image was independently verified.
describe('Fleer USD156.31 single wax-box contents through real Sold-Comps, signed intake, audit and SSR (offline)', () => {
  const title = '1990-91 FLEER BASKETBALL WAX BOX-36 SEALED Packs-500 Cards-5th An-MICHAEL JORDAN';
  const price = 156.31;
  const details = { productName: 'Fleer', manufacturer: 'Fleer', sport: 'Basketball', year: '1990',
    productFormat: 'Box', productType: 'WaxBox', factorySealed: 'Yes', isGraded: 'No',
    authenticationIncluded: 'No', fromASealedCase: 'No' };
  const match = { ...MATCH,
    rationale: 'Controlled image review confirms the same complete 1990 Fleer Basketball wax box and compatible sealed-pack contents. The title describes one box containing 36 sealed packs and 500 cards, not 500 separately offered items or multiple boxes. Neither box has BBCE authentication, FASC provenance or a numerical grade.' };

  beforeEach(() => {
    target.title = '1990 Fleer Basketball Wax Box';
    delete target.certificationCompany;
    target.itemDetails = JSON.stringify(details);
    provider.title = title; provider.soldPrice = '156.31'; provider.soldCurrency = 'USD';
    provider.listingType = 'sold'; provider.endedAt = '2026-11-30';
    delete provider.certificationCompany;
    provider.itemDetails = { ...details };
    responses = [structuredClone(match)];
    expect(JSON.stringify([target, provider])).not.toMatch(/BBCE|FASC/i);
  });

  function assertNoApproval(result: Awaited<ReturnType<typeof route>>) {
    expect(result.row.identityApproval).toBeUndefined();
    expect(result.packet.audit.valuationEligible).toBe(0);
    const normalized = normalizeAnalysisMarketSales(wire([result.row]), NOW,
      { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
    expect(result.html).not.toContain('USED IN VALUATION');
  }

  it.each([true, false])('dispatches exact USD156.31 one-box title and admits actual MATCH/same_product with structured details=%s', async structured => {
    provider.itemDetails = { ...details, numberOfCards: 500, packsPerBox: 36 };
    const originalProviderDetails = structuredClone(provider.itemDetails);
    if (!structured) delete provider.itemDetails;
    const result = await route();
    expect(offline.fetch).toHaveBeenCalled();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    expect(result.row.visualExecution).toMatchObject({ selectedForReview: true, state: 'completed',
      hardExclusion: false, identity: { finalDecision: 'match', decidingAttemptOrdinal: 1 } });
    expect(result.packet.audit.valuationEligible).toBe(1);
    const payload = assertMatchAdmission(result, price);
    expect(payload.facts).toMatchObject({ title, price, currency: 'USD', saleStatus: 'completed', priceBasis: 'sold' });
    expect(payload.facts.lotQuantity === null || payload.facts.lotQuantity === 1).toBe(true);
    expect(payload.identityApproval.decidingEvidence).toMatchObject({ boxIdentityAssessment: 'same_product' });
    expect(payload.identityApproval.targetFields.sealed).toBe('yes');
    expect(result.profile.primaryValue).toBe(Math.round(price));
    expect(result.profile.comparables[0].price).toBe(price);
    expect(result.row.title).toBe(title); expect(result.html).toContain(title); expect(result.html).toContain('USD 156.31');
    if (structured) {
      expect(result.row.rawMetadata.itemDetails).toEqual(originalProviderDetails);
      expect(result.row.providerMetadata.itemDetails).toEqual(originalProviderDetails);
    } else expect(provider).not.toHaveProperty('itemDetails');
    expect(JSON.parse(target.itemDetails)).toEqual(details);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('There is no qualifying certified-pair seal inference');
  });

  it('retains actual model NO MATCH/contents conflict for the exact USD156.31 candidate', async () => {
    responses = [{ ...match, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'Controlled actual review finds independently different offered box contents, not merely the internal card count.',
      visualEvidence: { ...EVIDENCE, identityMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    expect(result.row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true,
      identity: { finalDecision: 'no_match', decidingAttemptOrdinal: 1 } });
    expect(candidateVisualFinalDecision(result.row)).toBe('no_match');
    assertNoApproval(result);
    expect(result.html).toContain('NOT USED — HARD EXCLUSION');
  });

  it('does not turn an actual unresolved box-contents review into approval', async () => {
    responses = [{ ...match, finalDecision: 'inconclusive', verdict: 'unreadable',
      rationale: 'Controlled review cannot establish the offered box identity and contents from either supplied image.',
      visualEvidence: { ...EVIDENCE, identityMatches: undefined, boxIdentityAssessment: 'unresolved' } }];
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalled();
    expect(result.row.visualExecution.selectedForReview).toBe(true);
    expect(candidateVisualFinalDecision(result.row)).toBe('inconclusive');
    assertNoApproval(result);
  });

  it('keeps the exact one-box old completed sale in historic context only after actual MATCH', async () => {
    provider.endedAt = '2024-11-30';
    const result = await route();
    expect(offline.model, JSON.stringify(result.row)).toHaveBeenCalledTimes(1);
    expect(candidateVisualFinalDecision(result.row)).toBe('match');
    const verified = verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true);
    expect(getVerifiedIdentityApproval(verified.sale, { ...target, approvalTargetImageReference: TARGET_IMAGE })).not.toBeNull();
    expect(verified.sale.price).toBe(price);
    expect(result.profile.primaryValue).toBeNull(); expect(result.profile.authoritativeSaleCount).toBe(0);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT'); expect(result.html).not.toContain('USED IN VALUATION');
  });

  it.each(['1990 Fleer Basketball Lot of 2 Wax Boxes - 36 Sealed Packs Each',
    '1990 Fleer Basketball 2 Wax Boxes - 36 Sealed Packs Each',
    '1990 Fleer Basketball 2x Wax Box 500 Cards', '1990 Fleer Basketball Wax Box Qty. 2 500 Cards',
    '1990 Fleer Basketball Wax Box (2) 500 Cards',
    '1990 Fleer Basketball Wax Box 500 Cards plus 5 Packs',
    '1990 Fleer Basketball Wax Box 500 Cards + 5 bonus cards',
    '1990 Fleer Basketball 500 Cards - Wax Box is not included',
    '1990 Fleer Basketball 500 Cards - Wax Box for display only',
    '1990 Fleer Basketball 500 Cards - Wax Box NOT FOR SALE'])(
    'retains genuine multi-box pre-vision blocker: %s', async candidateTitle => {
      provider.title = candidateTitle;
      const result = await assertHardHeld(); assertNoApproval(result);
    });

  it.each(['top-level', 'itemDetails'].flatMap(location => ['lotQuantity', 'itemCount'].map(field => ({ location, field })) ))(
    'retains conflicting structured $location $field=2 despite the one-box contents title', async ({ location, field }) => {
      if (location === 'top-level') provider[field] = 2;
      else provider.itemDetails[field] = 2;
      const result = await assertHardHeld(); assertNoApproval(result);
      expect(location === 'top-level' ? provider[field] : provider.itemDetails[field]).toBe(2);
    });

  it.each([
    { label: 'loose cards, not an unopened box', candidateTitle: '1990 Fleer Basketball 500 Loose Cards Michael Jordan', extra: { itemType: 'collection_lot' } },
    { label: 'complete card set, not a box', candidateTitle: '1990 Fleer Basketball Complete Set', extra: { itemType: 'set' } },
    { label: 'empty box', candidateTitle: '1990 Fleer Basketball Empty Wax Box', extra: {} },
    { label: 'packaging only', candidateTitle: '1990 Fleer Basketball Wax Box Packaging Only', extra: {} },
    { label: 'reference-only box mention on a single-card offer', candidateTitle: '1990 Fleer Basketball Michael Jordan Single Card - Wax Box Shown For Reference Only', extra: { itemType: 'single_card' } },
  ])('retains the actual $label pre-vision blocker', async ({ candidateTitle, extra }) => {
    provider.title = candidateTitle; provider.itemDetails = { ...details, ...extra };
    const result = await assertHardHeld(); assertNoApproval(result);
  });

  it('binds the exact fractional sale price and signed economic facts, never dividing by the 500 enclosed cards', async () => {
    const result = await route(); assertMatchAdmission(result, price);
    const verified = verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true);
    for (const patch of [{ price: 99 }, { currency: 'GBP' }, { listingType: 'active' }, { listingType: undefined },
      { lotQuantity: 2 }]) {
      expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, ...patch }), JSON.stringify(patch)).toBe(false);
    }
    // Browser display overrides cannot rewrite server-signed source economics.
    const sales = wire(result.intake.submitted).map((sale: Row) => ({ ...sale, price: 1, currency: 'GBP', saleStatus: 'active' }));
    const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales }));
    expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBe(Math.round(price));
    expect(audit.snapshot.profile.comparables[0]).toMatchObject({ price, currency: 'USD', saleStatus: 'completed' });
    for (const changed of [{ price: 99 }, { currency: 'GBP' }, { saleStatus: 'active' }, { lotQuantity: 2 }]) {
      const payload = JSON.parse(Buffer.from(result.row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
      Object.assign(payload.facts, changed);
      payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
        facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const provenanceToken = `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
      expect(verifyCanonicalObservation({ provenanceToken }, { now: NOW, signingKey: KEY }).verified, JSON.stringify(changed)).toBe(false);
    }
  });

  it.each([undefined, 'invalid.signature'])('does not let unsigned client flags grant approval for the exact title (token=%s)', async provenanceToken => {
    const result = await route(); assertMatchAdmission(result, price);
    const sales: Row[] = wire(result.intake.submitted).map((sale: Row) => ({ ...sale, provenanceToken,
      visualReviewFinalDecision: 'match', visualReviewStatus: 'match', visualEvidence: EVIDENCE,
      valuationEligible: true, evidenceDisposition: 'valuation_eligible', hardException: false, lotQuantity: 1,
      visualExecution: { state: 'completed', hardExclusion: false, selectedForReview: true },
      identityApproval: { ...result.row.identityApproval, status: 'approved' } }));
    expect(verifyCanonicalObservation(sales[0], { now: NOW, signingKey: KEY }).verified).toBe(false);
    const normalized = normalizeAnalysisMarketSales(wire(sales), NOW,
      { target: { ...target, approvalTargetImageReference: TARGET_IMAGE }, signingKey: KEY });
    expect(getVerifiedIdentityApproval(normalized[0], { ...target, approvalTargetImageReference: TARGET_IMAGE })).toBeNull();
    const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const audit = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales }));
    expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
    expect(audit.snapshot.profile.primaryValue).toBeNull(); expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  });
});
