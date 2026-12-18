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

import { currentMarketContextGradingHold } from '../shared/testAiMarketContext';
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
  grade: reference.target.grade == null ? undefined : String(reference.target.grade),
  certificationCompany: reference.target.certificationCompany ?? undefined,
  itemDetails: JSON.stringify(reference.target.itemDetails) };
const AUDIT_TARGET = { ...TARGET, approvalTargetImageReference: TARGET_IMAGE };
const METADATA = { ...reference.target.itemDetails, quantity: undefined, serialNumbered: undefined, grade: reference.candidate.grade,
  certificationCompany: reference.candidate.certificationCompany,
  gradingCompany: reference.candidate.certificationCompany };
const API_KEY = 'sports-card-sold-route-synthetic-api-key';
const SIGNING_KEY = 'sports-card-sold-route-synthetic-signing-key';
const MATCH_EVIDENCE = {
  slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true,
  dateMatches: true, varietyMatches: true, mintMarkMatches: true, denominationMatches: true,
  autographAssessment: {
    target: { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
      observation: 'Controlled target card surface has no added hand autograph.' },
    candidate: { signature: 'unsigned', label: 'ordinary_card_grade', labelText: 'PSA 10',
      observation: 'Controlled candidate card surface has no added hand autograph.' },
  },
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
  expect(row.visualExecution.attempts, diagnostic).toEqual([]);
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

describe('sports audit route-to-final authoritative integration (offline)', () => {
  it('preserves an actual matching source through signing, JSON, audit, profile and SSR without inventing quantity', async () => {
    const { row } = await assertSoldAdmission();
    expect(row.lotQuantity).toBeNull();
    expect(currentMarketContextGradingHold(row), JSON.stringify(row)).toBeNull();
  });
  it('retains a candidate-owned set extraction reference as one offered card without a lot hold', async () => {
    const { row } = await route({ title: `${TITLE} From Complete Set` });
    expect(offline.model).toHaveBeenCalled();
    expect(row.lotQuantity).toBeNull();
    expect(row.evidenceReasons?.join(' ')).not.toMatch(/multi-item lot/);
  });
  it.each(['quantity', 'lotQuantity', 'itemCount', 'numberOfItems'])('blocks genuine original opposing %s without erasing it or spending visual calls', async alias => {
    const patch = { itemDetails: { ...METADATA, quantity: 1, [alias]: 2 } };
    const { row } = await assertHardExclusion(patch);
    expect(row.rawMetadata.itemDetails[alias]).toBe(2);
  });
  it.each(['price', 'date', 'source', 'quantity', 'image', 'target'])('cannot approve browser-tampered %s after the real signed route', async field => {
    const { row } = await route();
    const tampered = wire(row);
    if (field === 'price') tampered.price = 999999;
    if (field === 'date') tampered.date = '2030-01-01';
    if (field === 'source') tampered.sourceId = 'mercari_sold_comps';
    if (field === 'quantity') tampered.lotQuantity = 2;
    const target = field === 'target' ? { ...AUDIT_TARGET, grade: '9' } : field === 'image'
      ? { ...AUDIT_TARGET, approvalTargetImageReference: 'https://example.test/tampered.jpg' } : AUDIT_TARGET;
    const rows = normalizeAnalysisMarketSales(wire([tampered]), new Date(), { target, signingKey: SIGNING_KEY });
    const profile = buildMarketProfile(target, rows, null, new Date());
    if (['price', 'date', 'source', 'quantity'].includes(field)) {
      // Verified reconstruction either rejects tampering or retains the signed original,
      // never the unsigned replacement. Do not demand a new signing schema.
      const verified = verifyCanonicalObservation(tampered, { now: new Date(), signingKey: SIGNING_KEY });
      if (verified.verified) {
        expect(verified.sale.price).toBe(125); expect(verified.sale.lotQuantity).toBeNull();
        expect(verified.sale.sourceId).toBe('sold_comps');
      }
      expect(profile.primaryValue).not.toBe(999999);
    } else expect(profile.primaryValue).toBeNull();
  });
});
