import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Offline sports-card sold route forbids DB'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'sports-card-sold-route-synthetic-signing-key', appId: 'offline-sports-card-sold-route',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { loadRegressionFixtures } from './testAiRegressionFixtures';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import type { CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';

type Row = Record<string, any>;
const reference = loadRegressionFixtures().find(row => row.id === 'sports-cards-ebay-active-mcgwire-centering');
if (!reference) throw new Error('Required McGwire centering fixture missing');
const TARGET_IMAGE = 'https://example.test/sports-card-sold-route/target.jpg';
const CANDIDATE_IMAGE = 'https://example.test/sports-card-sold-route/candidate.jpg';
const TITLE = reference.candidate.title;
const TARGET = { ...reference.target, category: reference.category, itemType: reference.itemType,
  itemDetails: JSON.stringify(reference.target.itemDetails) };
const AUDIT_TARGET = { ...TARGET, approvalTargetImageReference: TARGET_IMAGE };
const METADATA = { ...reference.target.itemDetails, serialNumbered: undefined, grade: reference.candidate.grade,
  certificationCompany: reference.candidate.certificationCompany,
  gradingCompany: reference.candidate.certificationCompany };
const API_KEY = 'sports-card-sold-route-synthetic-api-key';
const SIGNING_KEY = 'sports-card-sold-route-synthetic-signing-key';
const MATCH_EVIDENCE = {
  slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true,
  dateMatches: true, varietyMatches: true, mintMarkMatches: true, denominationMatches: true,
};
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
let providerRow: Row;
let providerCalls: number;
function sale(patch: Row = {}): Row {
  return { title: TITLE, saleId: '176198504001', url: 'https://www.ebay.com/itm/176198504001',
    soldPrice: '125', soldCurrency: 'USD', endedAt: new Date().toISOString(),
    imageUrl: CANDIDATE_IMAGE, itemDetails: { ...METADATA }, itemSpecifics: { ...METADATA }, ...patch };
}
beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; providerCalls = 0; providerRow = sale();
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && (init?.method === undefined || init.method === 'GET')
      && new Headers(init?.headers).get('Authorization') === `Bearer ${API_KEY}`
      && url.searchParams.get('count') === '100' && url.searchParams.get('sortOrder') === 'endedRecently'
      && url.searchParams.get('ebaySite') === 'ebay.com'
      && url.searchParams.get('keyword')?.includes('McGwire') && !url.searchParams.has('hydrateBoa')) {
      providerCalls += 1;
      return new Response(JSON.stringify({ items: providerCalls === 1 ? [structuredClone(providerRow)] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP: ${url.origin}${url.pathname}`);
    throw new Error('Only exact synthetic sold provider HTTP allowed; no external network');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content)
      ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    const images = Array.isArray(content) ? content.filter((part: Row) => part.type === 'image_url') : [];
    if (index === undefined || !text.includes('strict visual identity reviewer')
      || !text.includes(TARGET.title) || !text.includes(`title=${providerRow.title}`)
      || images.length !== 2
      || images.some((part: Row) => ![TARGET_IMAGE, CANDIDATE_IMAGE].includes(part.image_url?.url))) {
      offline.denied.push('unconfigured model request');
      throw new Error('Only exact synthetic graded sports-card review allowed; no external model');
    }
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: Number(index), verdict: 'match', confidence: 'high',
      finalDecision: 'match',
      rationale: 'Synthetic pixels confirm the exact 1985 Topps Mark McGwire #401 artwork, visible PSA slab, label and numeric grade 10. Centering notation describes this one card.',
      visualDifferences: [], visualEvidence: { ...MATCH_EVIDENCE },
    }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled();
    expect(offline.fetch).toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
async function route(patch: Row = {}, includeExplicitBinding = true) {
  providerRow = sale(patch);
  const original = structuredClone(providerRow);
  const packet = wire(await caller().getSoldCompsData({
    ...TARGET, imageUrl: TARGET_IMAGE, approvalTarget: TARGET,
    ...(includeExplicitBinding ? { approvalTargetImageReference: TARGET_IMAGE } : {}), statedTradeValue: 150,
  } as any)) as Row;
  expect(packet.error).toBeNull(); expect(providerRow).toEqual(original);
  expect(packet.audit.ledger).toHaveLength(1);
  expect(packet.audit.ledger[0].title).toBe(providerRow.title);
  return { packet, row: packet.audit.ledger[0] as Row };
}
async function assertSoldAdmission(patch: Row = {}) {
  const { packet, row } = await route(patch);
  const diagnostic = JSON.stringify({ status: row.visualReviewStatus, evidenceDisposition: row.evidenceDisposition,
    evidenceReasons: row.evidenceReasons, approvalFailure: row.approvalFailure, lotQuantity: row.lotQuantity });
  expect(offline.model, diagnostic).toHaveBeenCalledTimes(1);
  expect(row, diagnostic).toMatchObject({ title: TITLE, price: 125, saleStatus: 'completed', priceBasis: 'sold',
    visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible',
    visualExecution: { state: 'completed', hardExclusion: false },
    identityApproval: { status: 'approved', origin: 'server_final_visual', policyVersion: 'visual-acceptance-final-v2' } });
  expect(row.provenanceToken).toEqual(expect.any(String));
  const now = new Date();
  const verified = verifyCanonicalObservation(wire(row), { now, signingKey: SIGNING_KEY });
  expect(verified.verified, diagnostic).toBe(true);
  const normalized = normalizeAnalysisMarketSales(wire([row]), now, { target: AUDIT_TARGET, signingKey: SIGNING_KEY });
  const profile = buildMarketProfile(AUDIT_TARGET, normalized, null, now);
  expect(profile.primaryValue, JSON.stringify({ source: JSON.parse(diagnostic), final: profile.comparables[0]?.valuationUse })).toBe(125);
  expect(profile.authoritativeSaleCount).toBe(1);
  const runId = 'offline-sports-card-sold-final-audit';
  const intake = buildItemAuditSubmission([
    { id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet },
  ], runId);
  expect(intake.submitted).toHaveLength(1);
  const callsBeforeAudit = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({
    item: { ...TARGET, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted,
  }));
  expect(offline.fetch).toHaveBeenCalledTimes(callsBeforeAudit.fetch);
  expect(offline.model).toHaveBeenCalledTimes(callsBeforeAudit.model);
  expect(audit.snapshot.profile.primaryValue).toBe(125);
  expect(audit.snapshot.profile.comparables).toHaveLength(1);
  expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
  const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId,
    submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: audit.snapshot.profile.comparables };
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }),
  }));
  expect(html).toContain(TITLE); expect(html).toContain('USED IN VALUATION');
  expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(1);
  expect(html).not.toContain('VALUATION NOT RUN');
  return { packet, row, verified, normalized };
}
function expectUnknownSerial(row: Row) {
  expect(row.serialNumbered, 'Unknown serial status must not be fabricated as no').toBeUndefined();
  for (const evidence of [row.itemDetails, row.itemSpecifics, row.rawMetadata?.itemDetails,
    row.rawMetadata?.itemSpecifics, row.providerMetadata?.itemDetails, row.providerMetadata?.itemSpecifics])
    expect(evidence?.serialNumbered).toBeUndefined();
  expect(row.metadataMatchReasons ?? []).not.toContain('serialNumberedStatus');
  expect((row.metadataScoreAwards ?? []).filter((award: Row) => award.field === 'serialNumberedStatus'))
    .toEqual([]);
  const comparison = (row.metadataFieldComparisons ?? []).find((field: Row) => field.fieldKey === 'serialNumbered');
  expect(comparison, 'Unknown serial status must remain unknown with zero awarded points').toMatchObject({
    status: 'unknown', candidateValue: 'Unknown', rankingContribution: { awardedPoints: 0, matched: false },
  });
}
function renderSoldCard(row: Row): string {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a',
    children: createElement(TestAiCandidateMasterList, {
      listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE,
    }),
  }));
}
async function assertHardExclusion(patch: Row, reasonIncludes?: string) {
  const { packet, row } = await route(patch);
  const diagnostic = JSON.stringify({ decision: candidateFinalDecision(row),
    execution: row.visualExecution, reasons: row.evidenceReasons });
  expect(offline.model, diagnostic).not.toHaveBeenCalled();
  expect(row.visualExecution, diagnostic).toMatchObject({ state: 'not_dispatched', hardExclusion: true });
  expect(candidateFinalDecision(row), diagnostic).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
  if (reasonIncludes)
    expect(candidateFinalDecision(row).reason.toLowerCase(), diagnostic).toContain(reasonIncludes);
  expect(row.identityApproval).toBeUndefined();
  expect(packet.audit.valuationEligible).toBe(0);
  const normalized = normalizeAnalysisMarketSales(wire([row]), new Date(), { target: AUDIT_TARGET, signingKey: SIGNING_KEY });
  const profile = buildMarketProfile(AUDIT_TARGET, normalized, null, new Date());
  expect(profile.primaryValue).toBeNull();
  expect(profile.authoritativeSaleCount).toBe(0);
  const intake = buildItemAuditSubmission([
    { id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet },
  ]);
  // Intake retains hard exclusions for explanation; only the final server
  // audit decides whether a transported completed row authorizes any price.
  expect(intake.submitted).toHaveLength(1);
  const callsBeforeAudit = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({
    item: { ...TARGET, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted,
  }));
  expect(offline.fetch).toHaveBeenCalledTimes(callsBeforeAudit.fetch);
  expect(offline.model).toHaveBeenCalledTimes(callsBeforeAudit.model);
  expect(audit.snapshot.profile.primaryValue).toBeNull();
  expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
  expect(audit.snapshot.profile.comparables).toHaveLength(1);
  // Unsigned held rows may canonically require review; that is not admission
  // and must not erase the source producer's actual hard-exclusion receipt.
  expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  const html = renderSoldCard(row);
  expect(html).toContain('data-final-decision-code="HARD_EXCLUDED"');
  expect(html).toContain('NOT USED — HARD EXCLUSION');
  expect(html).not.toContain('USED IN VALUATION');
  const outcome: CandidateFinalDisplayOutcome = {
    side: 'item_a', requestRunId: 'offline-sports-card-sold-hard-audit',
    submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId,
    finalRows: audit.snapshot.profile.comparables,
  };
  const finalHtml = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, {
      listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE,
    }),
  }));
  expect(finalHtml).toContain('data-final-decision-code="HARD_EXCLUDED"');
  expect(finalHtml).toContain('NOT USED — HARD EXCLUSION');
  expect(finalHtml).not.toContain('USED IN VALUATION');
  return { packet, row };
}
const QUANTITY_CASES = ['quantity', 'lotQuantity', 'itemCount', 'numberOfItems'].flatMap(alias => [
  { scope: 'root', alias }, { scope: 'nested', alias },
]);
const SERIAL_CASES = [
  { name: 'separate serial fraction 12/50', patch: { title: `${TITLE} 12/50` } },
  { name: 'explicit serial-numbered title', patch: { title: `${TITLE} Serial Numbered` } },
  ...['serialNumbered', 'serialNumber', 'printRun'].flatMap(field => {
    const value = field === 'serialNumbered' ? 'Yes' : field === 'serialNumber' ? '12/50' : '50';
    return [
      { name: `root ${field}`, patch: { [field]: value } },
      { name: `nested ${field}`, patch: { itemDetails: { ...METADATA, [field]: value } } },
    ];
  }),
];
describe('actual sold McGwire sports-card route through final signed valuation (offline)', () => {
  it('uses the exact +50/50+ completed sale at $125 in actual normalization, audit and SSR', async () => {
    const { row } = await assertSoldAdmission();
    expect(row.lotQuantity).toBe(1);
    expectUnknownSerial(row);
  });
  it('uses the validated visual image as the legacy final-approval binding when the explicit field is absent', async () => {
    const { row } = await route({}, false);
    expect(row.identityApproval).toMatchObject({ status: 'approved', origin: 'server_final_visual' });
    expect(row.approvalFailure).toBeUndefined();
    expect(row.evidenceDisposition).toBe('valuation_eligible');
  });
  it.each(QUANTITY_CASES)('hard-holds original $scope $alias > 1 while preserving raw evidence', async ({ scope, alias }) => {
    const patch = scope === 'root' ? { [alias]: 2 } : { itemDetails: { ...METADATA, [alias]: 2 } };
    const { row } = await assertHardExclusion(patch);
    expect(row.lotQuantity).not.toBe(1);
    expect(scope === 'root' ? row.rawMetadata[alias] : row.rawMetadata.itemDetails[alias]).toBe(2);
    expect(scope === 'root' ? row.providerMetadata[alias] : row.providerMetadata.itemDetails[alias]).toBe(2);
    expectUnknownSerial(row);
  });
  it.each(SERIAL_CASES)('hard-blocks genuine $name despite centering, without model dispatch or sold valuation', async ({ patch }) => {
    const { row } = await assertHardExclusion(patch, 'serial');
    for (const evidence of [row.rawMetadata, row.providerMetadata]) {
      if (patch.itemDetails)
        expect(evidence.itemDetails).toMatchObject(wire(patch.itemDetails));
      else
        expect(evidence).toMatchObject(patch);
    }
  });
  it('does not let centering conceal an independent three-card-number list', async () => {
    await assertHardExclusion({ title: `${TITLE} #401 + #402 + #403` });
  });
  it('keeps an independently explicit Lot of 2 hard-excluded without model dispatch or sold valuation', async () => {
    await assertHardExclusion({ title: `${TITLE} Lot of 2`, quantity: 2,
      itemDetails: { ...METADATA, lotQuantity: 2, saleForm: 'lot' } });
  });
});
