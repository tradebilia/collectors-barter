import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Only external HTTP/model/ENV and forbidden database boundaries are isolated.
// Acquisition, visual parsing, signing, transport, audit, reconciliation and SSR are real.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Hakes historic route tests forbid database access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'hakes-historic-route-offline-key', appId: 'hakes-historic-route-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { reconcileCandidateFinalUse, type CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
const NOW = new Date('2026-12-30T19:49:00.000Z');
const KEY = 'hakes-historic-route-offline-key';
const TARGET_IMAGE = 'https://example.test/hakes-historic/target.jpg';
const TITLE = 'Edge of Spider-Verse #2 November 2014 CGC 9.8';
const TARGET = { title: TITLE, category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC',
  estimatedValue: 750, itemDetails: JSON.stringify({ comicTitle: 'Edge of Spider-Verse', issueNumber: '2',
    year: '2014', publicationYear: '2014', publicationMonth: 'November', publisher: 'Marvel',
    grade: '9.8', gradingCompany: 'CGC', printing: '1st Printing', quantity: '1' }) };
const AUDIT_TARGET = { ...TARGET, approvalTargetImageReference: TARGET_IMAGE };
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const image = (tag: string) => `https://www.hakes.com/images/historic-${tag}.jpg`;
const direct = (side: string) => ({ distribution: 'direct', indicator: 'direct_marked_upc',
  observation: `Controlled fixture: independently inspected ${side} cover distribution box explicitly identifies Direct Edition.` });
let oldDecision: 'match' | 'no_match' | 'inconclusive';
let oldTitle: string;

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; oldDecision = 'match'; oldTitle = TITLE;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://www.hakes.com') {
      if (url.pathname === '/search/search') return new Response('<a href="/auctions/hakes-auctions/historic-control/catalog">View Catalog</a>', { headers: { 'content-type': 'text/html' } });
      if (url.pathname === '/auctions/hakes-auctions/historic-control/catalog') {
        const rows = [
          { id: '9830961', tag: 'recent', title: TITLE, price: '750', date: 'September 15, 2026' },
          { id: '9830962', tag: 'old', title: oldTitle, price: '571.56', date: 'September 15, 2025' },
        ];
        return new Response(rows.map(row => `<div class="gtm-visible_item" id="stl-${row.id}"><a href="https://www.hakes.com/online-auctions/hakes-auctions/historic-${row.tag}-${row.id}">${row.title}</a><img src="${image(row.tag)}" />Lot ${row.tag === 'recent' ? 1 : 2} ${row.title === TITLE ? 'Login for Price' : `Sold for $${row.price}`} ${row.date}</div>`).join('\n'), { headers: { 'content-type': 'text/html' } });
      }
      if (/^\/online-auctions\/hakes-auctions\/historic-(?:recent|old)-983096[12]$/.test(url.pathname)) {
        const recent = url.pathname.includes('historic-recent');
        // The real adapter applies its existing 20% premium to these synthetic
        // hammer amounts, returning $750 and $571.56 without changing that policy.
        return new Response(`<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', offers: {
          price: recent ? 625 : 476.30, priceCurrency: 'USD', availability: 'SoldOut' } })}</script></head><body><h1>${recent ? TITLE : oldTitle}</h1><p>Login for Price ${recent ? 'September 15, 2026' : 'September 15, 2025'}</p></body></html>`, { headers: { 'content-type': 'text/html' } });
      }
    }
    offline.denied.push(`${url.origin}${url.pathname}`);
    throw new Error('Unconfigured HTTP forbidden in Hakes historic regression');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url').map((part: Row) => part.image_url.url);
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    expect(images).toContain(TARGET_IMAGE);
    const candidate = images.find((url: string) => url !== TARGET_IMAGE);
    expect([image('recent'), image('old')]).toContain(candidate);
    const decision = candidate === image('old') ? oldDecision : 'match';
    const candidateDistribution = decision === 'no_match'
      ? { distribution: 'newsstand', indicator: 'uncrossed_upc', observation: 'Controlled fixture: candidate independently has a newsstand cover UPC, unlike the Direct target.' }
      : decision === 'inconclusive'
        ? { distribution: 'unknown', indicator: 'unreadable', observation: 'Controlled fixture: glare prevents reading the candidate distribution indicator.' }
        : direct('candidate');
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: Number(text.match(/CANDIDATE (\d+)/)?.[1] ?? 0), finalDecision: decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: decision === 'match' ? 'Controlled fixture confirms the same issue, cover, grade and Direct Edition on both independently inspected images.'
        : decision === 'no_match' ? 'Controlled fixture confirms opposing Direct and Newsstand distribution editions.'
          : 'Controlled fixture cannot resolve the candidate distribution box; keep the review inconclusive.',
      visualDifferences: decision === 'match' ? [] : [{ field: 'comic_distribution_edition', targetObservation: direct('target').observation,
        candidateObservation: candidateDistribution.observation, impact: decision === 'no_match' ? 'Material distribution-edition conflict.' : 'Distribution identity is unresolved.' }],
      visualEvidence: { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
        gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true,
        varietyMatches: true, comicDistributionAssessment: { target: direct('target'), candidate: candidateDistribution } },
    }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

async function acquireAndAudit() {
  const packet = wire(await caller().getSpecialistMarketplaceData({ ...TARGET, sourceId: 'hakes', imageUrl: TARGET_IMAGE,
    historyWindow: 'all', visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION })) as Row;
  expect(packet.status).toBe('success');
  expect(packet.visualReviewListings).toHaveLength(2);
  const runId = 'hakes-historic-route-regression';
  const intake = buildItemAuditSubmission([{ id: 'hakes', label: "Hake's", kind: 'market_completed', status: 'success', packet }], runId);
  expect(intake.submitted, JSON.stringify(packet.visualReviewListings.map((row: Row) => ({ title: row.title,
    price: row.price, completed: row.completed, identityMatched: row.identityMatched, evidenceDisposition: row.evidenceDisposition,
    evidenceReasons: row.evidenceReasons, marketUseHoldReasons: row.marketUseHoldReasons, visualExecution: row.visualExecution,
    visualReviewFinalDecision: row.visualReviewFinalDecision, visualReviewRationale: row.visualReviewRationale })))).toHaveLength(oldDecision === 'match' && oldTitle === TITLE ? 2 : 1);
  expect(intake.omitted).toBe(0);
  const submittedBefore = wire(intake.submitted);
  const before = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const result = await caller().auditItemValuation(wire({ item: AUDIT_TARGET, sales: intake.submitted }));
  expect(intake.submitted).toEqual(submittedBefore);
  expect(offline.fetch).toHaveBeenCalledTimes(before.fetch); expect(offline.model).toHaveBeenCalledTimes(before.model);
  const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
    analysisRunId: result.analysisRunId, finalRows: result.snapshot.profile.comparables };
  const originals = [...intake.sources[0].rows, ...packet.visualReviewListings.filter((row: Row) => !intake.submitted.some(sale => sale.url === row.url))];
  const reconciled = reconcileCandidateFinalUse(originals, outcome, { side: 'item_a', sourceId: 'hakes' });
  expect(reconciled.filter(row => intake.submitted.some(sale => sale.url === row.url)).every(row => row.candidatePricingLink === 'resolved')).toBe(true);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: originals, sourceLabel: "Hake's", targetImageUrl: TARGET_IMAGE }) }));
  return { packet, intake, result, html, recent: reconciled.find(row => row.url?.includes('historic-recent'))!,
    old: reconciled.find(row => row.url?.includes('historic-old'))! };
}

describe('Hakes completed Comics sales through the real source-to-final-audit path', { timeout: 30_000 }, () => {
  it('uses September 2026 $750 for valuation and September 2025 $571.56 only for historic context', async () => {
    const { intake, result, html, recent, old } = await acquireAndAudit();
    for (const sale of intake.submitted) {
      expect(verifyCanonicalObservation(sale as any, { now: NOW, signingKey: KEY }).verified).toBe(true);
      // The source owns the signed native Hakes receipt; no fabricated generic approval.
      expect(sale.identityApproval).toBeUndefined();
      expect(sale.visualReviewFinalDecision).toBe('match');
    }
    expect(recent).toMatchObject({ price: 750, date: '2026-09-15T00:00:00.000Z' });
    expect(old).toMatchObject({ price: 571.56, date: '2025-09-15T00:00:00.000Z' });
    expect(recent.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(old.valuationUse?.sourceAdmission).toMatchObject({ verification: 'verified', normalizationEligible: false,
      historicMarketContextEligible: true, blockerCodes: ['HISTORICAL_DATE'] });
    expect(old.valuationUse?.identityAdmission).toMatchObject({ accepted: true, serverFinalApprovalVerified: true, blockerCodes: [] });
    expect(old.valuationUse?.use).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', primaryMarketSales: false,
      historicMarketContext: true, historicPrice: 571.56, historicCurrency: 'USD', historicSaleDate: '2025-09-15T00:00:00.000Z' });
    expect(candidateFinalDecision(old).code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(candidateFinalDecision(recent).code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.snapshot.profile.primaryValue).toBe(750);
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(1);
    expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(1);
    expect(html.match(/data-final-decision-code="HISTORIC_MARKET_CONTEXT"/g)).toHaveLength(1);
    expect(html).not.toContain('VALUATION NOT RUN');
    expect(html).not.toContain('NOT USED — REVIEW REQUIRED');
  });

  it.each(['no_match', 'inconclusive'] as const)('does not grant historic use to an old actual %s', async decision => {
    oldDecision = decision;
    const { result, old, recent } = await acquireAndAudit();
    expect(old.visualReviewFinalDecision).toBe(decision);
    expect(old.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(old.valuationUse?.use.primaryMarketSales).not.toBe(true);
    expect(candidateFinalDecision(old).code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(recent.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(result.snapshot.profile.primaryValue).toBe(750);
  });

  it('preserves an independent title/issue source hold despite an old visual Match', async () => {
    oldTitle = 'Edge of Spider-Verse #3 November 2014 CGC 9.8';
    const { result, old } = await acquireAndAudit();
    expect(old.visualReviewFinalDecision).toBe('match');
    expect(old.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
    expect(old.valuationUse?.use.primaryMarketSales).not.toBe(true);
    expect(result.snapshot.profile.primaryValue).toBe(750);
  });
});
