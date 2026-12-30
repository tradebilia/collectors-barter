import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Comic distribution transport tests forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-comic-distribution-transport-key', appId: 'synthetic-comic-distribution-transport' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { analysisMarketSaleTransportSchema, testAIRouter } from './testAIRouter';
import { auditItemValuation } from './testAiItemAudit';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeComicDistributionVisualAssessment } from '../shared/testAiComicDistributionVisual';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { reconcileCandidateFinalUse, type CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

type Row = Record<string, any>;
const KEY = 'synthetic-comic-distribution-transport-key';
const NOW = new Date('2026-12-14T03:05:00Z');
const TARGET_IMAGE = 'https://example.test/comic-distribution-target.jpg';
const TITLE = '1987 Marvel The Uncanny X-Men #221 CGC 9.8';
const DETAILS = { comicTitle: 'The Uncanny X-Men', issueNumber: '221', grade: '9.8', gradingCompany: 'CGC',
  isGraded: 'Yes', publisher: 'Marvel', publicationYear: '1987', printing: '1st Printing', quantity: '1' };
// Prices intentionally sit near the $100 synthetic target: this fixture tests
// transport/admission, not the unrelated high-value price-ratio safety gate.
const ITEM = { title: TITLE, category: 'comics', itemType: 'single_comic', grade: '9.8',
  certificationCompany: 'CGC', estimatedValue: 100, itemDetails: JSON.stringify({ ...DETAILS, certificationNumber: 'TARGET-111111' }) };
const AUDIT_ITEM = { ...ITEM, approvalTargetImageReference: TARGET_IMAGE };
const newsstand = { distribution: 'newsstand', indicator: 'uncrossed_upc',
  observation: 'Actual target lower-left cover box has a normal uncrossed UPC; CGC holder barcode is separate.' };
const candidateNewsstand = { ...newsstand,
  observation: 'Independently inspected candidate lower-left cover box has a clear uncrossed UPC; holder tracking ID differs.' };
const direct = { distribution: 'direct', indicator: 'art_box',
  observation: 'Actual candidate cover lower-left box contains the Spider-Man art logo instead of a cover UPC.' };
const unknown = { distribution: 'unknown', indicator: 'unreadable',
  observation: 'Actual candidate cover box is obscured by glare; its grading-holder barcode does not establish distribution.' };
const pair = (target: Row = newsstand, candidate: Row = candidateNewsstand) => ({ target: { ...target }, candidate: { ...candidate } });
const EVIDENCE = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true,
  gradeMatches: true, rawOrLooseVisible: false, identityMatches: true, artworkMatches: true,
  dateMatches: true, denominationMatches: false, mintMarkMatches: false, varietyMatches: true };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any,
  req: { headers: {} } as any, res: {} as any });
const saleWith = (assessment: unknown) => ({ title: TITLE, price: 100, currency: 'USD',
  visualEvidence: { ...EVIDENCE, comicDistributionAssessment: assessment } });

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', 'synthetic-comic-distribution-provider-key');
  vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  offline.fetch.mockImplementation(() => { offline.denied.push('unexpected fetch'); throw new Error('External HTTP forbidden'); });
  offline.model.mockImplementation(() => { offline.denied.push('unexpected model'); throw new Error('External model forbidden'); });
  vi.stubGlobal('fetch', offline.fetch);
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

const malformed: Array<[string, unknown]> = [
  ['missing target', { candidate: candidateNewsstand }],
  ['missing candidate', { target: newsstand }],
  ['missing distribution', { target: newsstand, candidate: { indicator: 'uncrossed_upc', observation: 'Visible cover UPC.' } }],
  ['missing indicator', { target: newsstand, candidate: { distribution: 'newsstand', observation: 'Visible cover UPC.' } }],
  ['missing observation', { target: newsstand, candidate: { distribution: 'newsstand', indicator: 'uncrossed_upc' } }],
  ['wrong distribution enum', pair(newsstand, { ...candidateNewsstand, distribution: 'Newsstand' })],
  ['wrong indicator enum', pair(newsstand, { ...candidateNewsstand, indicator: 'UPC' })],
  ['extra pair key', { ...pair(), extra: true }],
  ['extra target key', pair({ ...newsstand, extra: true })],
  ['extra candidate key', pair(newsstand, { ...candidateNewsstand, extra: true })],
  ['raw observation over 400 before trimming', pair(newsstand, { ...candidateNewsstand, observation: ` ${'x'.repeat(400)}` })],
  ['target observation over 400', pair({ ...newsstand, observation: 'x'.repeat(401) })],
  ['empty observation', pair(newsstand, { ...candidateNewsstand, observation: '' })],
  ['blank observation', pair(newsstand, { ...candidateNewsstand, observation: ' \t\n ' })],
  ['non-string observation', pair(newsstand, { ...candidateNewsstand, observation: 42 })],
  ['null pair', null], ['array pair', [newsstand, candidateNewsstand]], ['boolean pair', true],
];

describe('actual exported comic distribution sale transport', () => {
  it('preserves the complete independent pair, ordinary evidence and input through JSON', () => {
    const input = wire(saleWith(pair())); const before = structuredClone(input);
    const parsed = analysisMarketSaleTransportSchema.parse(input);
    expect(parsed.visualEvidence).toEqual(input.visualEvidence);
    expect(parsed.visualEvidence?.comicDistributionAssessment).toEqual(pair());
    expect(input).toEqual(before);
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });

  it('uses native trimming semantics and accepts exactly 400 raw observation characters', () => {
    const assessment = pair({ ...newsstand, observation: '  Independently read target cover UPC.  ' },
      { ...candidateNewsstand, observation: 'x'.repeat(400) });
    const parsed = analysisMarketSaleTransportSchema.parse(wire(saleWith(assessment)));
    expect(parsed.visualEvidence?.comicDistributionAssessment).toEqual(normalizeComicDistributionVisualAssessment(assessment));
    expect((parsed.visualEvidence?.comicDistributionAssessment as Row).target.observation).toBe('Independently read target cover UPC.');
  });

  it.each([
    ['confirmed opposition', pair(newsstand, direct)], ['unresolved', pair(newsstand, unknown)],
    ['no distinct editions', pair({ distribution: 'not_applicable', indicator: 'no_distinct_editions', observation: 'Target issue predates distinct distribution editions.' },
      { distribution: 'not_applicable', indicator: 'no_distinct_editions', observation: 'Candidate issue independently predates distinct distribution editions.' })],
    ...['direct_marked_upc', 'struck_upc', 'blank_box', 'other'].map(indicator => [indicator, pair(newsstand, { ...direct, indicator })]),
  ])('transports literal %s evidence without inventing an agreement', (_label, assessment) => {
    const parsed = analysisMarketSaleTransportSchema.parse(wire(saleWith(assessment)));
    expect(parsed.visualEvidence?.comicDistributionAssessment).toEqual(normalizeComicDistributionVisualAssessment(assessment));
  });

  it.each(malformed)('rejects exact-contract malformed %s at the actual exported field', (_label, assessment) => {
    expect(normalizeComicDistributionVisualAssessment(assessment)).toBeUndefined();
    const parsed = analysisMarketSaleTransportSchema.safeParse(wire(saleWith(assessment)));
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: expect.arrayContaining(['visualEvidence', 'comicDistributionAssessment']) }),
    ]));
  });

  it('preserves existing boolean catchall, box and autograph fields with and without comics evidence', () => {
    const autographAssessment = { target: { signature: 'hand_signed', label: 'autograph_authenticated', labelText: 'Authenticated autograph', observation: 'Actual target signature and authentication label inspected.' },
      candidate: { signature: 'hand_signed', label: 'autograph_authenticated', labelText: 'Authenticated autograph', observation: 'Actual candidate signature and authentication label inspected independently.' } };
    for (const comics of [{}, { comicDistributionAssessment: pair() }]) {
      const visualEvidence = { ...EVIDENCE, legacyBooleanEvidence: false, boxIdentityAssessment: 'same_product', autographAssessment, ...comics };
      expect(analysisMarketSaleTransportSchema.parse(wire({ title: TITLE, visualEvidence })).visualEvidence).toEqual(visualEvidence);
    }
    expect(analysisMarketSaleTransportSchema.parse({ title: TITLE }).visualEvidence).toBeUndefined();
    expect(analysisMarketSaleTransportSchema.parse({ title: TITLE, visualEvidence: null }).visualEvidence).toBeNull();
  });

  it.each([['unrelated object', { otherAssessment: pair() }], ['unrelated array', { otherAssessment: [] }],
    ['unrelated string', { otherAssessment: 'match' }], ['non-boolean ordinary field', { gradeMatches: { value: true } }]])
  ('retains restrictive boolean catchall for %s', (_label, visualEvidence) => {
    expect(analysisMarketSaleTransportSchema.safeParse(wire({ title: TITLE, visualEvidence })).success).toBe(false);
  });
});

describe('actual protected Item A RPC comic evidence validation', () => {
  it('accepts multiple $100-target rows carrying Match, No Match and Inconclusive evidence without external work', async () => {
    const sales = [
      { ...saleWith(pair()), visualReviewFinalDecision: 'match', visualReviewStatus: 'match' },
      { ...saleWith(pair(newsstand, direct)), visualReviewFinalDecision: 'no_match', visualReviewStatus: 'mismatch' },
      { ...saleWith(pair(newsstand, unknown)), visualReviewFinalDecision: 'inconclusive', visualReviewStatus: 'unreadable' },
    ];
    const result = await caller().auditItemValuation(wire({ item: AUDIT_ITEM, sales }));
    expect(result.side).toBe('item_a'); expect(result.snapshot.profile.comparables).toHaveLength(3);
    // Browser-carried Match cannot mint a private source approval or manufacture use.
    expect(result.snapshot.profile.authoritativeSaleCount).toBe(0);
    expect(result.snapshot.profile.comparables.every(row => row.valuationUse?.use.code !== 'CURRENT_SALES_PRIMARY')).toBe(true);
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });

  it('accepts the unchanged 120-row cap with complete pairs and rejects 121 before audit work', async () => {
    const sales = Array.from({ length: 120 }, (_, index) => ({ ...saleWith(pair()), saleId: `unsigned-cap-${index}` }));
    const result = await caller().auditItemValuation(wire({ item: AUDIT_ITEM, sales }));
    expect(result.snapshot.profile.comparables).toHaveLength(120);
    await expect(caller().auditItemValuation(wire({ item: AUDIT_ITEM, sales: [...sales, sales[0]] }))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });

  it.each(malformed)('rejects malformed %s via protected RPC without external work', async (_label, assessment) => {
    await expect(caller().auditItemValuation(wire({ item: AUDIT_ITEM, sales: [saleWith(assessment)] }))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  });
});

// Controlled provider/model fixtures exercise actual source review, private signing,
// JSON transport and final rendering. They do not claim any real image was reviewed
// by a live external provider, and no textual identity match is substituted for one.
async function sourceFixture() {
  const specs = [
    { tag: 'match-a', price: 95, assessment: pair(), decision: 'match' },
    { tag: 'match-b', price: 105, assessment: pair(), decision: 'match' },
    { tag: 'opposition', price: 100, assessment: pair(newsstand, direct), decision: 'match' },
    { tag: 'unresolved', price: 100, assessment: pair(newsstand, unknown), decision: 'inconclusive' },
    { tag: 'source-lot-hold', price: 100, assessment: pair(), decision: 'match', lotQuantity: 2 },
  ];
  const providers = specs.map((spec, index) => ({ title: TITLE, saleId: `synthetic-comic-${spec.tag}`, id: `synthetic-comic-${spec.tag}`,
    soldPrice: String(spec.price), soldCurrency: 'USD', endedAt: new Date(NOW.getTime() - (index + 1) * 86400000).toISOString(),
    condition: 'Graded', url: `https://www.ebay.com/itm/synthetic-comic-${spec.tag}`,
    imageUrl: `https://example.test/comic-${spec.tag}.jpg`, saleForm: 'single_comic', lotQuantity: spec.lotQuantity ?? 1,
    itemSpecifics: { ...DETAILS, 'Series Title': DETAILS.comicTitle, 'Issue Number': '221', Grade: '9.8',
      'Professional Grader': 'CGC', 'Publication Year': '1987', Publisher: 'Marvel', 'Certification Number': `CANDIDATE-${index}` },
    buyerPremium: 'included' }));
  let providerCalls = 0;
  offline.fetch.mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape')
      return new Response(JSON.stringify({ items: ++providerCalls === 1 ? providers : [] }), { status: 200 });
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`); throw new Error('Only synthetic Sold-Comps HTTP is allowed');
  });
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = parts.filter(part => part.type === 'image_url').map(part => part.image_url.url);
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    const providerIndex = providers.findIndex(row => images.includes(row.imageUrl));
    if (index === undefined || providerIndex < 0 || !text.includes('strict visual identity reviewer')) {
      offline.denied.push('unexpected model request'); throw new Error('Unexpected model boundary');
    }
    expect(images).toEqual([TARGET_IMAGE, providers[providerIndex].imageUrl]);
    expect(text).toContain('comicDistributionAssessment');
    const spec = specs[providerIndex];
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index),
      finalDecision: spec.decision, verdict: spec.decision === 'inconclusive' ? 'unreadable' : 'match', confidence: 'high',
      rationale: spec.decision === 'inconclusive' ? 'Actual candidate cover box cannot be independently resolved because of glare.'
        : 'Synthetic deciding images confirm comic identity, cover artwork, CGC grading company and numeric grade 9.8 on both labels.',
      visualDifferences: [], visualEvidence: { ...EVIDENCE, comicDistributionAssessment: spec.assessment } }] }) } }] };
  });
  const packet = wire(await caller().getSoldCompsData({ ...ITEM, imageUrl: TARGET_IMAGE, approvalTarget: ITEM,
    approvalTargetImageReference: TARGET_IMAGE }));
  expect(packet.error).toBeNull();
  const originals = packet.audit.ledger.filter((row: Row) => providers.some(provider => provider.saleId === row.saleId));
  expect(originals).toHaveLength(5);
  const rowByTag = (tag: string) => originals.find((row: Row) => row.saleId === `synthetic-comic-${tag}`) as Row;
  for (const tag of ['match-a', 'match-b']) {
    const row = rowByTag(tag);
    expect(row).toMatchObject({ visualReviewFinalDecision: 'match', visualReviewStatus: 'match',
      visualEvidence: { ...EVIDENCE, comicDistributionAssessment: pair() } });
    expect(row.identityApproval).toBeDefined(); expect(row.provenanceToken).toBeTruthy();
    expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: KEY }).verified).toBe(true);
  }
  expect(rowByTag('opposition')).toMatchObject({ visualReviewFinalDecision: 'no_match', visualReviewStatus: 'mismatch',
    valuationEligible: false, visualExecution: { hardExclusion: true } });
  expect(rowByTag('opposition').identityApproval).toBeUndefined();
  expect(rowByTag('unresolved')).toMatchObject({ visualReviewFinalDecision: 'inconclusive', visualReviewStatus: 'unreadable' });
  expect(rowByTag('unresolved').valuationEligible).not.toBe(true);
  expect(rowByTag('unresolved').identityApproval).toBeUndefined();
  expect(rowByTag('source-lot-hold').valuationEligible).toBe(false);
  const runId = 'synthetic-comic-distribution-final-audit';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', status: 'success', packet }], runId);
  expect(intake.submitted).toHaveLength(5);
  return { originals, intake, runId };
}

function assertFinalPipeline(fixture: Awaited<ReturnType<typeof sourceFixture>>, result: ReturnType<typeof auditItemValuation>) {
  const { originals, intake, runId } = fixture;
  expect(result.snapshot.profile.authoritativeSaleCount).toBe(2);
  expect(result.snapshot.profile.primaryValue).toBeGreaterThan(0);
  const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted),
    analysisRunId: result.analysisRunId, finalRows: result.snapshot.profile.comparables };
  const reconciled = reconcileCandidateFinalUse(originals, outcome, { side: 'item_a', sourceId: 'sold_comps' });
  expect(reconciled.every(row => row.candidatePricingLink === 'resolved')).toBe(true);
  for (const row of reconciled) {
    const decision = candidateFinalDecision(row);
    if (['synthetic-comic-match-a', 'synthetic-comic-match-b'].includes(row.saleId)) {
      expect(row.valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
      expect(decision.code).toBe('CURRENT_SALES_PRIMARY');
    } else {
      expect(row.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
      expect(decision.code).not.toMatch(/^(?:CURRENT_SALES_PRIMARY|MATCH_BEFORE_ANALYSIS|AWAITING_FINAL_VALUATION_USE)$/);
      if (row.saleId === 'synthetic-comic-opposition') expect(decision.code).toBe('VISUAL_MATERIAL_CONFLICT');
    }
  }
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
    children: createElement(TestAiCandidateMasterList, { listings: originals, sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }) }));
  expect(html).not.toContain('VALUATION NOT RUN');
  expect(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g)).toHaveLength(2);
  expect(html).toContain('NOT USED — HARD EXCLUSION');
}

describe('actual comic Sold-Comps source-to-final-valuation behavior', () => {
  it('proves native audit admission and rendering from actual privately signed source rows, independent of transport', async () => {
    const fixture = await sourceFixture();
    const before = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const result = auditItemValuation(wire({ item: AUDIT_ITEM, sales: fixture.intake.submitted }), { now: NOW, signingKey: KEY });
    assertFinalPipeline(fixture, result);
    expect(offline.fetch).toHaveBeenCalledTimes(before.fetch); expect(offline.model).toHaveBeenCalledTimes(before.model);
  });

  it('carries actual source -> JSON -> submission -> protected RPC -> final-use reconciliation -> SSR', async () => {
    const fixture = await sourceFixture();
    const before = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
    const result = await caller().auditItemValuation(wire({ item: AUDIT_ITEM, sales: fixture.intake.submitted }));
    assertFinalPipeline(fixture, result);
    expect(offline.fetch).toHaveBeenCalledTimes(before.fetch); expect(offline.model).toHaveBeenCalledTimes(before.model);
  });
});
