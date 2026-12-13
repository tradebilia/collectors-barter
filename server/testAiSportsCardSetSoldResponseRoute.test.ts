import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fixture from './fixtures/sold-comps-factory-set-approval-transfer.json';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Database access is forbidden in the factory-set sold route regression'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'factory-set-sold-route-signing-key', appId: 'factory-set-sold-route',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, transferVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import type { CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';

type Row = Record<string, any>;
const API_KEY = 'factory-set-sold-route-api-key';
const SIGNING_KEY = 'factory-set-sold-route-signing-key';
const NOW = new Date(fixture.capture.capturedAt);
const TARGET_IMAGE = fixture.targetImage;
const CANDIDATE_IMAGE = fixture.provider.fullResThumbnailUrl;
// The captured source request uses SuperJSON undefined markers for these raw
// fields; its final audit target has a null certification company.
const TARGET = { ...fixture.target, grade: undefined, certificationCompany: undefined,
  itemDetails: JSON.stringify(fixture.target.itemDetails) };
const TARGET_INPUT = { ...TARGET, approvalTargetImageReference: TARGET_IMAGE };
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
let provider: Row;
let providerCalls: number;

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  provider = structuredClone(fixture.provider); providerCalls = 0;
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && new Headers(init?.headers).get('Authorization') === `Bearer ${API_KEY}`) {
      providerCalls += 1;
      return new Response(JSON.stringify({ items: providerCalls === 1 ? [structuredClone(provider)] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP: ${url.origin}${url.pathname}`);
    throw new Error('Only mocked Sold-Comps HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n') : '';
    const images = Array.isArray(content) ? content.filter((part: Row) => part.type === 'image_url') : [];
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    if (!text.includes('strict visual identity reviewer') || !text.includes(TARGET.title)
      || !text.includes(provider.title) || images.length !== 2 || index === undefined
      || images.some((part: Row) => ![TARGET_IMAGE, CANDIDATE_IMAGE].includes(part.image_url?.url))) {
      offline.denied.push('unconfigured model request');
      throw new Error('Only exact captured factory-set review is allowed');
    }
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      ...structuredClone(fixture.review), candidateIndex: Number(index),
    }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.fetch).toHaveBeenCalled();
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route(patch: Row = {}) {
  provider = { ...provider, ...patch };
  const packet = wire(await caller().getSoldCompsData({
    ...TARGET, imageUrl: TARGET_IMAGE, approvalTarget: TARGET,
    approvalTargetImageReference: TARGET_IMAGE, statedTradeValue: fixture.statedTradeValue,
    visualReviewVersion: 'sold-comps-live-factory-set-approval-transfer',
  })) as Row;
  expect(packet.error).toBeNull();
  expect(packet.audit.ledger).toHaveLength(1);
  return { packet, row: packet.audit.ledger[0] as Row };
}
async function auditPacket(packet: Row, target: typeof TARGET_INPUT = TARGET_INPUT) {
  const runId = 'captured-factory-set-audit';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId);
  expect(intake.submitted).toHaveLength(1);
  const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: { ...target, certificationCompany: null }, sales: intake.submitted }));
  expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch);
  expect(offline.model).toHaveBeenCalledTimes(calls.model);
  return { audit, intake, runId };
}

describe('captured live eBay Sold-Comps factory-set approval transfer', () => {
  it('uses the exact $44.99 MATCH through JSON, client intake, final audit and the rendered card', async () => {
    const { packet, row } = await route();
    expect(row).toMatchObject({
      title: fixture.provider.title, price: 44.99, currency: 'USD', saleStatus: 'completed', priceBasis: 'sold',
      listingType: 'sold', metadataMatchScore: 75, visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
      evidenceDisposition: 'valuation_eligible', evidenceReasons: [], validationErrors: [],
      identityApproval: { status: 'approved', policyVersion: 'visual-acceptance-final-v2' },
    });
    expect(row.approvalFailure).toBeUndefined();
    expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: SIGNING_KEY }).verified).toBe(true);
    const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: TARGET_INPUT, signingKey: SIGNING_KEY });
    expect(normalized[0].analysisIntake?.sourceAdmission).toMatchObject({ verification: 'verified', normalizationEligible: true, blockerCodes: [] });
    const { audit, intake, runId } = await auditPacket(packet);
    const profile = audit.snapshot.profile;
    expect(profile.primaryValue, JSON.stringify(profile.comparables[0]?.valuationUse)).toBe(45);
    expect(profile.comparables[0].price).toBe(44.99);
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(getVerifiedIdentityApproval(normalized[0], TARGET_INPUT)).not.toBeNull();
    expect(normalized[0].listingType).toBe('sold');
    expect(profile.comparables[0].valuationUse?.identityAdmission.serverFinalApprovalVerified).toBe(true);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId,
      submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables };
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
      children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }),
    }));
    expect(html).toContain(fixture.provider.title);
    expect(html).toContain('USED IN VALUATION');
    expect(html).toContain('data-final-decision-code="CURRENT_SALES_PRIMARY"');
    expect(html).not.toContain('NOT USED — REVIEW REQUIRED');
  });

  it('routes the same approved sale older than 365 days to historic context, never current valuation', async () => {
    const { packet, row } = await route({ endedAt: '2025-10-31' });
    expect(row.identityApproval?.status).toBe('approved');
    const { audit } = await auditPacket(packet);
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    const comparable = audit.snapshot.profile.comparables[0];
    expect(comparable.valuationUse?.use).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', historicMarketContext: true, primaryMarketSales: false });
    expect(candidateFinalDecision({ ...row, valuationUse: comparable.valuationUse }).label).toBe('HISTORIC MARKET CONTEXT');
  });

  it.each([
    ['BBCE certification', { title: `${fixture.provider.title} BBCE Tape Intact` }],
    ['different year', { title: fixture.provider.title.replace('1985', '1986') }],
    ['different manufacturer and set', { title: fixture.provider.title.replace('Topps Traded', 'Fleer Update') }],
    ['single card instead of set', { title: '1985 Topps Traded Baseball Mark McGwire #1T Single Card' }],
    ['genuine multi-set lot', { title: `${fixture.provider.title} Lot of 2 Sets`, lotQuantity: 2 }],
  ])('keeps material conflict %s out of valuation', async (_name, patch) => {
    const { packet, row } = await route(patch);
    expect(row.identityApproval).toBeUndefined();
    expect(offline.model).not.toHaveBeenCalled();
    const { audit } = await auditPacket(packet);
    expect(audit.snapshot.profile.primaryValue).toBeNull();
    expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(audit.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  });

  it('does not let transported MATCH override a changed target or image', async () => {
    const { packet } = await route();
    for (const target of [
      { ...TARGET_INPUT, approvalTargetImageReference: 'https://example.test/another-target.jpg' },
      { ...TARGET_INPUT, itemDetails: JSON.stringify({ ...fixture.target.itemDetails, year: '1986' }) },
    ]) {
      const { audit } = await auditPacket(packet, target);
      expect(audit.snapshot.profile.primaryValue).toBeNull();
      expect(audit.snapshot.profile.authoritativeSaleCount).toBe(0);
    }
  });

  it('preserves strict signed listing-type and economic binding rather than ignoring changed facts', async () => {
    const { row } = await route();
    const verified = verifyCanonicalObservation(wire(row), { now: NOW, signingKey: SIGNING_KEY });
    expect(verified.verified).toBe(true);
    if (!verified.verified) throw new Error('Captured row must verify');
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, listingType: 'active' })).toBe(false);
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, listingType: undefined })).toBe(false);
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, price: 99 })).toBe(false);
    expect(transferVerifiedIdentityApproval(verified.sale, { ...verified.sale, currency: 'EUR' })).toBe(false);
    const { provenanceToken: _token, ...unsigned } = row;
    const normalized = normalizeAnalysisMarketSales(wire([unsigned]), NOW, { target: TARGET_INPUT, signingKey: SIGNING_KEY });
    expect(buildMarketProfile(TARGET_INPUT, normalized, null, NOW).primaryValue).toBeNull();
  });
});
