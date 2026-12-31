import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Synthetic HTTP/model boundaries only: real HTML adapter, native visual executor,
// metadata scorer, private approval/signing, JSON intake, protected audit and SSR.
const offline = vi.hoisted(() => {
  vi.stubEnv('TRADEBILIA_COMICCONNECT_QUERY_LEARNING_PATH', '/tmp/comicconnect-integration-fix/query-learning.json');
  return { fetch: vi.fn(), model: vi.fn(), denied: [] as string[], requests: [] as string[],
    db: vi.fn(() => { throw new Error('ComicConnect integration tests forbid database access'); }) };
});
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'comicconnect-native-offline-test-key', appId: 'comicconnect-native-offline-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { buildComicConnectSearchQueries, COMICCONNECT_MAX_RESULTS, resetComicConnectQueryLearningForTests } from './comicConnectMarketData';
import { comicsSingleVisualCap } from './testAiVisualSourceFilter';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { evidenceReviewCandidates } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { reconcileCandidateFinalUse, type CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
type Spec = { id: string; title: string; grade: string; description: string; price: number; date: string;
  image: boolean; decision: Decision; opposition?: boolean; lazy?: boolean; gallery?: boolean };
const KEY = 'comicconnect-native-offline-test-key';
const NOW = new Date('2026-12-30T22:00:00.000Z');
const TARGET_IMAGE = 'https://www.comicconnect.com/images/target-uncanny-221.jpg';
const OTHER_IMAGE = 'https://www.comicconnect.com/images/target-spiderverse-2.jpg';
const IMAGE = (id: string) => `https://www.comicconnect.com/images/lot-${id}.jpg`;
const LARGE_IMAGE = (id: string) => `https://www.comicconnect.com/coverimages/gallery800/lot-${id}.jpg`;
const URL_FOR = (id: string) => `https://www.comicconnect.com/item/${id}`;
const TITLE = 'The Uncanny X-Men #221 1987 CGC 9.8';
const ITEM = { title: TITLE, category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC', estimatedValue: 100,
  itemDetails: JSON.stringify({ comicTitle: 'The Uncanny X-Men', issueNumber: '221', publicationYear: '1987', year: '1987',
    publisher: 'Marvel', grade: '9.8', gradingCompany: 'CGC', isGraded: 'Yes', printing: '1st Printing', quantity: '1', autograph: 'No' }) };
const SECOND = { ...ITEM, title: 'Edge of Spider-Verse #2 2014 CGC 9.8', itemDetails: JSON.stringify({
  comicTitle: 'Edge of Spider-Verse', issueNumber: '2', publicationYear: '2014', year: '2014', publisher: 'Marvel',
  grade: '9.8', gradingCompany: 'CGC', isGraded: 'Yes', printing: '1st Printing', quantity: '1', autograph: 'No' }) };
const direct = (side: string) => ({ distribution: 'direct', indicator: 'direct_marked_upc',
  observation: `Controlled fixture independently inspected ${side} cover box and read the Direct Edition marking, separate from the holder barcode.` });
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
let specs: Spec[];
let target: typeof ITEM;
let targetImage: string;
const spec = (id: string, changes: Partial<Spec> = {}): Spec => ({ id, title: 'THE UNCANNY X-MEN (1987) #221',
  grade: 'Marvel CGC NM/M: 9.8', description: 'Marvel. Publication year: 1987. Issue Number: 221. 1st Printing. Single comic.',
  price: 100, date: 'September 15, 2026', image: true, decision: 'match', ...changes });
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function archiveHtml(rows: Spec[]) {
  return `<html><body>${rows.map(row => `<div class="itempreview"><a href="/item/${row.id}">View lot</a>
    ${row.image ? `<img ${row.lazy ? 'data-src' : 'src'}="${IMAGE(row.id)}" alt="Actual lot photo" />` : ''}
    ${row.image && row.gallery ? `<div class="preview"><img src="${LARGE_IMAGE(row.id)}" alt="Actual larger same-lot photo" /></div>` : ''}
    <div class="titleline">${escape(row.title)}</div><div class="grade">${escape(row.grade)}</div>
    <div class="comments wrap">${escape(row.description)}</div><div class="endednotice">Sold on ${row.date}</div>
    <div class="pricing"><span class="val prc">$${row.price}</span></div></div>`).join('\n')}</body></html>`;
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; offline.requests.length = 0;
  target = ITEM; targetImage = TARGET_IMAGE;
  specs = [spec('900001'), spec('900002', { date: 'September 15, 2025', price: 90 })];
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', ''); vi.stubEnv('TRADEBILIA_COMICCONNECT_QUERY_LEARNING_PATH', '/tmp/comicconnect-integration-fix/query-learning.json');
  resetComicConnectQueryLearningForTests();
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    offline.requests.push(url.toString());
    if (url.origin === 'https://www.comicconnect.com') {
      if (url.pathname === '/browse/' && url.searchParams.get('filtertype') === 'Sold'
        && url.searchParams.get('page') === '1' && url.searchParams.get('show_sold_search') === '1'
        && url.searchParams.get('perpage') === String(COMICCONNECT_MAX_RESULTS)
        && buildComicConnectSearchQueries(target).includes(url.searchParams.get('search') ?? '')) {
        return new Response(archiveHtml(specs), { headers: { 'content-type': 'text/html' } });
      }
      // Exact known image-less lot only. No invented image, unrelated page, generic
      // Jina endpoint, thumbnail HTTP or model invocation is implicitly authorized.
      const missing = specs.find(row => !row.image && url.pathname === `/item/${row.id}`);
      if (missing) return new Response('<html><body>This exact lot has no public photo.</body></html>', { headers: { 'content-type': 'text/html' } });
    }
    offline.denied.push(url.toString()); throw new Error(`Unconfigured HTTP forbidden: ${url.origin}${url.pathname}`);
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
    const images = parts.filter((part: Row) => part.type === 'image_url').map((part: Row) => part.image_url.url);
    const text = parts.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
    const row = specs.find(row => images.includes(row.gallery ? LARGE_IMAGE(row.id) : IMAGE(row.id)));
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    if (!row || index === undefined || !text.includes('strict visual identity reviewer')) {
      offline.denied.push('unexpected native model request'); throw new Error('Only configured paired native reviews are allowed');
    }
    expect(request.provider ?? 'manus_forge').toBe('manus_forge');
    expect(images).toEqual([targetImage, row.gallery ? LARGE_IMAGE(row.id) : IMAGE(row.id)]);
    expect(text).toContain('comicDistributionAssessment');
    expect(text).toContain('COMICCONNECT TITLE-YEAR POLICY');
    const candidate = row.opposition || row.decision === 'no_match'
      ? { distribution: 'newsstand', indicator: 'uncrossed_upc', observation: 'Controlled candidate cover independently shows an uncrossed newsstand UPC, unlike the Direct target.' }
      : row.decision === 'inconclusive'
        ? { distribution: 'unknown', indicator: 'unreadable', observation: 'Controlled candidate cover box is obscured by glare and cannot be independently read.' }
        : direct('candidate');
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), finalDecision: row.decision,
      verdict: row.decision === 'match' ? 'match' : row.decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: row.decision === 'match' ? 'Controlled independent deciding images confirm comic issue identity, artwork, CGC company, grade 9.8, and the independently read cover distribution box.'
        : row.decision === 'no_match' ? 'Controlled deciding images show materially opposing Direct and Newsstand cover distribution editions.'
          : 'Controlled candidate image cannot resolve the cover distribution box; the independent review remains inconclusive.',
      visualDifferences: row.decision === 'match' && !row.opposition ? [] : [{ field: 'comic_distribution_edition',
        targetObservation: direct('target').observation, candidateObservation: candidate.observation, impact: 'Distribution identity differs or is unresolved.' }],
      visualEvidence: { ...EVIDENCE, comicDistributionAssessment: { target: direct('target'), candidate } },
    }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied, `Unauthorized requests: ${JSON.stringify(offline.requests)}`).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

async function acquire(imageUrl: string | null = targetImage) {
  const packet = wire(await caller().getComicConnectData({ ...target, imageUrl: imageUrl ?? undefined, visualProvider: 'manus_forge',
    comicConnectQueryVersion: 'comicconnect-native-v2-no-title-year' } as any)) as Row;
  expect(packet.status).toBe('success');
  expect(packet.visualFilter, 'ComicConnect must execute its real native visual source pipeline').toBeDefined();
  const rows = [...packet.sales, ...packet.context] as Row[];
  expect(rows).toHaveLength(Math.min(specs.length, COMICCONNECT_MAX_RESULTS));
  expect(new Set(rows.map(row => row.lotId ?? row.saleId ?? row.url)).size).toBe(rows.length);
  const visualRows = [...packet.visualFilter.listings, ...(packet.visualFilter.contextListings ?? [])];
  expect(visualRows).toHaveLength(rows.length);
  expect(new Set(visualRows.map((row: Row) => row.lotId ?? row.saleId ?? row.url)).size).toBe(rows.length);
  expect(offline.requests.filter(url => new URL(url).pathname === '/browse/').length).toBeLessThanOrEqual(buildComicConnectSearchQueries(target).length);
  return { packet, rows };
}
async function finalAudit(packet: Row) {
  const runId = 'comicconnect-native-final-audit';
  const source = { id: 'comicconnect', label: 'ComicConnect', kind: 'market_completed', status: 'success', packet };
  const originals = evidenceReviewCandidates(source);
  const intake = buildItemAuditSubmission([source], runId);
  expect(originals).toHaveLength(Math.min(specs.length, COMICCONNECT_MAX_RESULTS));
  expect(intake.omitted).toBe(0);
  const unchanged = wire(intake.submitted);
  const before = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const result = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: targetImage }, sales: intake.submitted }));
  expect(intake.submitted).toEqual(unchanged);
  expect(offline.fetch).toHaveBeenCalledTimes(before.http); expect(offline.model).toHaveBeenCalledTimes(before.model);
  const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
    finalRows: result.snapshot.profile.comparables, analysisRunId: result.analysisRunId };
  const reconciled = reconcileCandidateFinalUse(originals, outcome, { side: 'item_a', sourceId: 'comicconnect' });
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: originals, sourceLabel: 'ComicConnect', targetImageUrl: targetImage }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(originals.length);
  expect(html).toContain(targetImage);
  return { intake, result, reconciled, html, originals };
}
function notAuthorized(row: Row) {
  expect(row.identityApproval).toBeUndefined();
  expect(row.valuationEligible).not.toBe(true);
  expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']).not.toContain(row.valuationUse?.use.code);
  expect(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']).not.toContain(candidateFinalDecision(row).code);
}

describe('ComicConnect native source -> JSON -> protected Item A final audit -> candidate SSR', { timeout: 30_000 }, () => {
  it('scores real grade/company/issue metadata, approves current Match and admits older Match only as historic context', async () => {
    const { packet, rows } = await acquire();
    expect(offline.model).toHaveBeenCalledTimes(2);
    for (const row of rows) {
      expect(row.grade).toBe('9.8'); expect(row.reportedGrade).toBe('Marvel CGC NM/M: 9.8');
      expect(row.gradingCompany ?? row.certificationCompany ?? row.itemDetails?.gradingCompany).toBe('CGC');
      expect(row.metadataMatchScore).toBeGreaterThan(0); expect(row.metadataMatchRank).toBeGreaterThan(0);
      expect(row.metadataScoreAwards.length).toBeGreaterThan(0);
      expect(row.metadataFieldComparisons).toEqual(expect.arrayContaining([
        expect.objectContaining({ fieldKey: 'grade', candidateValue: '9.8', status: 'match' }),
        expect.objectContaining({ fieldKey: 'certificationCompany', candidateValue: 'CGC', status: 'match' }),
      ]));
      expect(row.visualReviewFinalDecision).toBe('match'); expect(row.visualExecution.state).toBe('completed');
      expect(row.visualEvidence.comicDistributionAssessment).toEqual({ target: direct('target'), candidate: direct('candidate') });
      expect(row.identityApproval, JSON.stringify({ disposition: row.evidenceDisposition, eligible: row.valuationEligible,
        reasons: row.evidenceReasons, validationErrors: row.validationErrors, sourceId: row.sourceId, sourceAdapter: row.sourceAdapter,
        finalDecision: row.visualReviewFinalDecision, execution: row.visualExecution })).toMatchObject({ adapterId: 'comicconnect', originMarketplace: 'comicconnect', origin: 'server_final_visual', verdict: 'match' });
      expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    }
    expect(new Set(rows.map(row => row.metadataMatchRank)).size).toBe(2);
    const { result, reconciled, html } = await finalAudit(packet);
    const current = reconciled.find(row => row.url === URL_FOR('900001'))!;
    const old = reconciled.find(row => row.url === URL_FOR('900002'))!;
    expect(current.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(old.valuationUse?.use).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 90, primaryMarketSales: false });
    expect(old.valuationUse?.identityAdmission.serverFinalApprovalVerified).toBe(true);
    expect(result.snapshot.profile.primaryValue).toBe(100); expect(result.snapshot.profile.authoritativeSaleCount).toBe(1);
    expect(reconciled.every(row => row.candidatePricingLink === 'resolved')).toBe(true);
    expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(1);
    expect(html.match(/data-final-decision-code="HISTORIC_MARKET_CONTEXT"/g)).toHaveLength(1);
    expect(html).toContain('Total ranking score'); expect(html).toContain('Potential Points');
    expect(html).not.toContain('Score unavailable'); expect(html).not.toContain('VALUATION NOT RUN');
  });

  it('extracts actual lazy data-src lot photos without spending any photo HTTP', async () => {
    specs.forEach(row => { row.lazy = true; });
    const { rows } = await acquire();
    expect(rows.map(row => row.imageUrl).sort()).toEqual(specs.map(row => IMAGE(row.id)).sort());
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(offline.requests.every(url => new URL(url).pathname === '/browse/')).toBe(true);
  });

  it('uses the captured larger gallery photo for deciding review and retains alternatives through signed final audit', async () => {
    specs.forEach(row => { row.gallery = true; });
    const { packet, rows } = await acquire();
    expect(offline.model).toHaveBeenCalledTimes(2);
    for (const row of rows) {
      expect(row.imageUrl).toBe(LARGE_IMAGE(row.lotId));
      expect(row.imageUrls).toEqual([LARGE_IMAGE(row.lotId), IMAGE(row.lotId)]);
      expect(row.visualReviewFinalDecision).toBe('match');
      expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    }
    const { result, reconciled, html, intake } = await finalAudit(packet);
    for (const row of rows) {
      expect(intake.submitted.find(candidate => candidate.lotId === row.lotId)?.imageUrls).toEqual(row.imageUrls);
      expect(reconciled.find(candidate => candidate.lotId === row.lotId)?.imageUrls).toEqual(row.imageUrls);
      expect(html).toContain(`src="/api/test-ai/comicconnect-thumbnail?src=${encodeURIComponent(LARGE_IMAGE(row.lotId))}"`);
    }
    expect(html).not.toContain('Candidate image unavailable');
    expect(result.snapshot.profile.primaryValue).toBe(100);
    expect(reconciled.find(row => row.lotId === '900002')?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(offline.requests.every(url => new URL(url).pathname === '/browse/')).toBe(true);
  });

  it.each(['THE UNCANNY X-MEN (1963-2011) #221', 'THE UNCANNY X-MEN (2016-17) #221', 'THE UNCANNY X-MEN 2016 #221'])('ignores only title years and keeps actual candidate photos through review, signed final audit and SSR: %s', async title => {
    target = { ...ITEM, itemDetails: JSON.stringify({ ...JSON.parse(ITEM.itemDetails), distributionType: 'Direct' }) };
    specs.forEach(row => { row.title = title; row.description = 'Marvel. Issue Number: 221. 1st Printing. Single comic.'; });
    const { packet, rows } = await acquire();
    expect(offline.model, JSON.stringify(rows.map(row => ({ lot: row.lotId, reason: row.exclusionReason, reasons: row.evidenceReasons, score: row.metadataMatchScore, fields: row.metadataFieldComparisons, execution: row.visualExecution })))).toHaveBeenCalledTimes(2);
    for (const row of rows) {
      expect(row.title).toBe(title);
      expect(row.itemDetails?.year).toBeUndefined();
      expect(row.publicationYears).toEqual([]);
      expect(row.metadataFieldComparisons).toEqual(expect.arrayContaining([
        expect.objectContaining({ fieldKey: 'publicationYear', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' }),
      ]));
      expect(row.visualReviewFinalDecision).toBe('match');
      expect(row.identityApproval?.adapterId).toBe('comicconnect');
    }
    const { result, reconciled, html, intake } = await finalAudit(packet);
    for (const row of rows) {
      const retained = reconciled.find(candidate => candidate.lotId === row.lotId)!;
      expect(retained.imageUrl).toBe(IMAGE(row.lotId));
      expect(intake.submitted.find(candidate => candidate.lotId === row.lotId)?.imageUrl).toBe(IMAGE(row.lotId));
      expect(html).toContain(`src="${IMAGE(row.lotId)}"`);
    }
    expect(html).not.toContain('Candidate image unavailable');
    expect(reconciled.find(row => row.lotId === '900001')?.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(reconciled.find(row => row.lotId === '900002')?.valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.snapshot.profile.primaryValue).toBe(100);
    expect(JSON.stringify(result.snapshot.profile.comparables)).not.toContain('sale title contains a different year');
  });

  it.each(['no_match', 'inconclusive'] as const)('retains old actual %s without false historic approval', async decision => {
    specs[1].decision = decision;
    const { packet, rows } = await acquire();
    const held = rows.find(row => row.lotId === '900002')!;
    expect(held.visualReviewFinalDecision).toBe(decision); notAuthorized(held);
    const { result, reconciled } = await finalAudit(packet);
    notAuthorized(reconciled.find(row => row.url === URL_FOR('900002'))!);
    expect(result.snapshot.profile.primaryValue).toBe(100); expect(result.snapshot.profile.authoritativeSaleCount).toBe(1);
  });

  it('honors paired distribution opposition even when model incorrectly labels the pair Match', async () => {
    specs[1].opposition = true;
    const { packet, rows } = await acquire();
    const held = rows.find(row => row.lotId === '900002')!;
    expect(held.visualReviewFinalDecision).toBe('no_match'); notAuthorized(held);
    const { reconciled } = await finalAudit(packet);
    expect(candidateFinalDecision(reconciled.find(row => row.url === URL_FOR('900002'))!).code).toBe('VISUAL_MATERIAL_CONFLICT');
  });

  it.each([
    ['publication year', { title: 'THE UNCANNY X-MEN (2015) #221', description: 'Publication year: 2015. Issue Number: 221. Single comic.' }],
    ['issue number', { title: 'THE UNCANNY X-MEN (1987) #222', description: 'Publication year: 1987. Issue Number: 222. Single comic.' }],
    ['grade', { grade: 'Marvel CGC NM/M: 9.6' }],
    ['signature', { description: 'Publication year: 1987. Issue Number: 221. Signed by Stan Lee. Autographed single comic.' }],
    ['lot quantity', { description: 'Publication year: 1987. Issue Number: 221. Lot of 2 comics; two copies.' }],
  ] as Array<[string, Partial<Spec>]>)('preserves independent %s source hold without visual approval escalation', async (_label, changes) => {
    specs[1] = { ...specs[1], ...changes, decision: 'match' };
    const { packet, rows } = await acquire();
    const held = rows.find(row => row.lotId === '900002')!;
    expect(packet.context.some((row: Row) => row.lotId === '900002')).toBe(true);
    notAuthorized(held);
    const { result, reconciled } = await finalAudit(packet);
    notAuthorized(reconciled.find(row => row.url === URL_FOR('900002'))!);
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(1); expect(result.snapshot.profile.primaryValue).toBe(100);
  });

  it('keeps a missing exact lot photo unused and does not authorize generic recovery or a second fetch', async () => {
    specs[1].image = false;
    const { packet, rows } = await acquire();
    const held = rows.find(row => row.lotId === '900002')!;
    expect(held.imageUrl).toBeNull(); expect(held.visualReviewFinalDecision).not.toBe('match'); notAuthorized(held);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(offline.requests.filter(url => new URL(url).pathname === '/item/900002').length).toBeLessThanOrEqual(1);
    const { result, reconciled } = await finalAudit(packet);
    notAuthorized(reconciled.find(row => row.url === URL_FOR('900002'))!);
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(1);
  });

  it('does not substitute textual identity or price for the missing original target image', async () => {
    const { packet, rows } = await acquire(null);
    expect(offline.model).not.toHaveBeenCalled(); rows.forEach(notAuthorized);
    const { result, reconciled } = await finalAudit(packet);
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(0); reconciled.forEach(notAuthorized);
  });

  it('preserves the full 20-row display population while only the native capped queue can obtain approval', async () => {
    specs = Array.from({ length: 25 }, (_, index) => spec(String(910000 + index)));
    const { packet, rows } = await acquire();
    expect(rows).toHaveLength(20);
    const cap = comicsSingleVisualCap(Math.max(...rows.map(row => Number(row.metadataMatchScore))));
    expect(cap).toBeGreaterThan(0); expect(cap).toBeLessThan(20);
    expect(offline.model.mock.calls.length).toBeLessThanOrEqual(cap);
    expect(offline.model.mock.calls.length).toBeGreaterThan(0);
    const untouched = rows.filter(row => row.visualExecution?.state !== 'completed');
    expect(untouched.length).toBeGreaterThan(0); untouched.forEach(notAuthorized);
    const { result, reconciled, html } = await finalAudit(packet);
    expect(reconciled).toHaveLength(20); expect(html.match(/data-candidate-card="true"/g)).toHaveLength(20);
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(offline.model.mock.calls.length);
    expect(reconciled.filter(row => row.valuationUse?.use.primaryMarketSales === true)).toHaveLength(offline.model.mock.calls.length);
  });

  it('generalizes to a second comic and preserves its original target photo on both display sides', async () => {
    target = SECOND; targetImage = OTHER_IMAGE;
    specs = [spec('920001', { title: 'EDGE OF SPIDER-VERSE (2014) #2',
      description: 'Marvel. Publication year: 2014. Issue Number: 2. 1st Printing. Single comic.' })];
    const { packet, rows } = await acquire();
    expect(rows[0].metadataMatchScore).toBeGreaterThan(0); expect(rows[0].identityApproval?.adapterId).toBe('comicconnect');
    const { result, originals, html } = await finalAudit(packet);
    expect(result.snapshot.profile.primaryValue).toBe(100); expect(result.snapshot.profile.authoritativeSaleCount).toBe(1);
    expect(html).toContain(OTHER_IMAGE); expect(html).toContain(IMAGE('920001')); expect(html).not.toContain(TARGET_IMAGE);
    const otherSide = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_b',
      children: createElement(TestAiCandidateMasterList, { listings: originals, sourceLabel: 'ComicConnect', targetImageUrl: OTHER_IMAGE }) }));
    expect(otherSide).toContain('Item B'); expect(otherSide).toContain(OTHER_IMAGE); expect(otherSide).toContain(IMAGE('920001'));
    expect(otherSide.match(/data-candidate-card="true"/g)).toHaveLength(1);
  });

  it('binds real source approval to the reviewed target and original target image, denying replay without external work', async () => {
    const { packet } = await acquire();
    const intake = buildItemAuditSubmission([{ id: 'comicconnect', label: 'ComicConnect', kind: 'market_completed', status: 'success', packet }]);
    expect(intake.submitted.some(row => row.identityApproval?.adapterId === 'comicconnect')).toBe(true);
    const before = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    for (const item of [{ ...target, approvalTargetImageReference: OTHER_IMAGE },
      { ...SECOND, approvalTargetImageReference: TARGET_IMAGE }]) {
      const result = await caller().auditItemValuation(wire({ item, sales: intake.submitted }));
      expect(result.snapshot.profile.authoritativeSaleCount).toBe(0);
      expect(result.snapshot.profile.comparables.every(row => !row.valuationUse?.use.primaryMarketSales && !row.valuationUse?.use.historicMarketContext)).toBe(true);
    }
    expect(offline.fetch).toHaveBeenCalledTimes(before.http); expect(offline.model).toHaveBeenCalledTimes(before.model);
  });

  it.each(['price', 'source', 'approval', 'unsigned'] as const)('denies unsigned browser %s receipt mutation instead of minting approval at final audit', async mutation => {
    const { packet } = await acquire();
    const current = wire(packet.sales.find((row: Row) => row.lotId === '900001')) as Row;
    expect(current.identityApproval?.adapterId).toBe('comicconnect');
    if (mutation === 'unsigned') { delete current.provenanceToken; delete current.provenance; }
    else {
      // An adversarial browser cannot re-sign a privately sealed source receipt.
      // Mutate the carried receipt payload while retaining its original signature.
      const [encoded, signature] = current.provenanceToken.split('.');
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (mutation === 'price') { current.price = 110; payload.facts.price = 110; }
      if (mutation === 'source') {
        current.sourceId = 'sold_comps'; current.sourceAdapter = 'sold_comps'; current.originMarketplace = 'ebay';
        payload.provenance.adapterId = 'sold_comps'; payload.facts.originMarketplace = 'ebay';
      }
      if (mutation === 'approval') {
        current.identityApproval.targetFingerprint = '0'.repeat(64);
        payload.identityApproval.targetFingerprint = '0'.repeat(64);
      }
      current.provenanceToken = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    }
    const before = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const result = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: targetImage }, sales: [current] }));
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(result.snapshot.profile.comparables[0].valuationUse?.use.primaryMarketSales).not.toBe(true);
    expect(offline.fetch).toHaveBeenCalledTimes(before.http); expect(offline.model).toHaveBeenCalledTimes(before.model);
  });

  it('denies top-level browser economics/source/approval authority by reconstructing only signed facts', async () => {
    const { packet } = await acquire();
    const current = wire(packet.sales.find((row: Row) => row.lotId === '900001')) as Row;
    expect(current.identityApproval?.adapterId).toBe('comicconnect');
    current.price = 999; current.sourceId = 'sold_comps'; current.sourceAdapter = 'sold_comps'; current.originMarketplace = 'ebay';
    current.identityApproval.targetFingerprint = '0'.repeat(64);
    const before = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const result = await caller().auditItemValuation(wire({ item: { ...target, approvalTargetImageReference: targetImage }, sales: [current] }));
    expect(result.snapshot.profile.primaryValue).toBe(100);
    expect(result.snapshot.profile.comparables[0]).toMatchObject({ sourceId: 'comicconnect', price: 100 });
    expect(offline.fetch).toHaveBeenCalledTimes(before.http); expect(offline.model).toHaveBeenCalledTimes(before.model);
  });

  it('rejects an undeclared visual provider before HTTP or model work', async () => {
    await expect(caller().getComicConnectData({ ...target, imageUrl: targetImage, visualProvider: 'unapproved-provider',
      comicConnectQueryVersion: 'comicconnect-native-v2-no-title-year' } as any)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
});
