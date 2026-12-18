import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(),
  model: vi.fn(),
  denied: [] as string[],
  db: vi.fn(() => { throw new Error('Rookie route fixtures forbid DB access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'rookie-route-synthetic-signing-key', appId: 'rookie-route-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { lookupTheCardApi } from './theCardApi';
import { testAIRouter } from './testAIRouter';
import { getVerifiedIdentityApproval, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildVisualTargetMetadata, sportsCardAdmissionInstruction, sportsCardSingleVisualScore } from './testAiVisualSourceFilter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';

type Row = Record<string, any>;
type Decision = 'match' | 'no_match' | 'inconclusive';
const TITLE = 'Upper Deck 2024-25 Series 2 Young Guns #451 Macklin Celebrini RC Sharks';
const DETAILS = {
  year: '2024', sport: 'Hockey', manufacturer: 'Upper Deck', player: 'Macklin Celebrini',
  cardNumber: '451', rookieCard: 'yes', isGraded: 'no', autograph: 'no', serialNumbered: 'no',
};
const NOW = new Date('2026-12-17T02:00:00Z');
const KEY = 'rookie-route-synthetic-signing-key';
const PROVIDER_KEY = 'rookie-route-synthetic-provider-key';
const TARGET_IMAGE = 'https://example.test/rookie-route-target.jpg';
const IMAGE = 'https://example.test/rookie-route-candidate.jpg';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
let raw: Row;
let target: Row;
let decisions: Decision[];

function promptParts(request: Row): Row[] {
  return request.messages.flatMap((message: Row) => Array.isArray(message.content) ? message.content : []);
}
function promptText(request: Row): string {
  return promptParts(request).filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
}
function rookieRow(row: Row): Row {
  const rows = row.metadataFieldComparisons.filter((entry: Row) => entry.fieldKey === 'rookieCard');
  expect(rows).toHaveLength(1);
  return rows[0];
}
function assertRookieAward(row: Row) {
  expect(row.metadataMatchScore).toBe(73);
  expect(rookieRow(row)).toMatchObject({
    candidateValue: 'Yes', status: 'match', titleDerivedValue: 'Yes (inferred from title)',
    titleDerivedStatus: 'match', scoreComponent: 'rookieStatus',
    rankingContribution: { awardedPoints: 3, potentialPoints: 3, structured: false, titleDerived: true },
  });
  expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'rookieStatus')).toEqual([
    { field: 'rookieStatus', source: 'title', awardedPoints: 3, evidence: [{ field: 'rookieCard', source: 'title', value: 'RC' }] },
  ]);
  expect(row.metadataFieldComparisons.reduce((sum: number, entry: Row) => sum + (entry.rankingContribution?.awardedPoints ?? 0), 0)).toBe(73);
}
function assertPromptDiagnostics(expectedState: 'yes' | 'no' | 'conflicted', requests = offline.model.mock.calls) {
  expect(requests.length).toBeGreaterThan(0);
  for (const [request] of requests) {
    const policy = promptParts(request).find((part: Row) => part.type === 'text' && part.text.startsWith(' SPORTS CARD ORIGINAL-EVIDENCE POLICY:'));
    expect(policy, promptText(request)).toBeDefined();
    const marker = ' Candidate-owned assessment diagnostics (not pixel evidence or verdict): ';
    const diagnostics = JSON.parse(policy!.text.split(marker)[1]);
    expect(diagnostics.title).toBe(raw.title);
    expect(diagnostics.rookie.state).toBe(expectedState);
    expect(policy!.text).toContain('no title or parser forces Match');
    if (expectedState === 'yes') expect(diagnostics.rookie.witness).toMatchObject({ state: 'yes', source: 'title', raw: 'RC' });
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('THE_CARD_API_KEY', PROVIDER_KEY);
  vi.stubEnv('DATABASE_URL', '');
  target = { title: TITLE, category: 'sports_cards', itemType: 'single_card', itemDetails: JSON.stringify(DETAILS) };
  // Native provider fields only: features is not a manufactured rookieCard alias.
  raw = {
    id: '176202404451', listing_id: '176202404451', listing_url: 'https://www.ebay.com/itm/176202404451',
    title: TITLE, features: ['Rookie'], player: 'Macklin Celebrini', year: 2024, manufacturer: 'Upper Deck',
    card_number: '451', sport: 'Hockey', platform: 'eBay', listing_type: 'auction',
    price: 125, price_usd: 125, price_confirmed: true, currency: 'USD',
    sold_at: '2026-11-30T00:00:00Z', sale_date: '2026-11-30T00:00:00Z', image_url: IMAGE,
  };
  decisions = ['inconclusive'];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const headers = new Headers(init?.headers);
    const get = init?.method === undefined || init.method === 'GET';
    if (get && url.origin === 'https://thecardapi.com' && url.pathname === '/api/v1/market/sales'
      && headers.get('x-market-api-key') === PROVIDER_KEY && url.searchParams.get('limit') === '20'
      && url.searchParams.get('sort') === 'date_desc') {
      return new Response(JSON.stringify({ data: [wire(raw)] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (get && url.origin === 'https://www.thecardapi.com' && url.pathname === '/api/v1/catalog'
      && headers.get('x-api-key') === PROVIDER_KEY && url.searchParams.get('limit') === '5') {
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (!raw.image_url && get && [raw.listing_url, `https://r.jina.ai/${raw.listing_url}`].includes(url.href)) {
      return new Response('Fixture has no recoverable image', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
    offline.denied.push(`Unconfigured HTTP: ${url.origin}${url.pathname}`);
    throw new Error('Only native fixture CardAPI requests are allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = promptParts(request), text = promptText(request);
    const images = parts.filter((part: Row) => part.type === 'image_url');
    if (!text.includes('CANDIDATE 0') || !images.some((part: Row) => part.image_url?.url === TARGET_IMAGE)
      || !images.some((part: Row) => part.image_url?.url === IMAGE)) {
      offline.denied.push('Unconfigured model request');
      throw new Error('Only this one synthetic target/candidate review is allowed');
    }
    const decision = decisions[Math.min(offline.model.mock.calls.length - 1, decisions.length - 1)];
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, finalDecision: decision,
      verdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable', confidence: 'high',
      rationale: decision === 'match'
        ? 'Controlled fixture pixels confirm the same Macklin Celebrini #451 card, artwork, year, and raw presentation.'
        : decision === 'no_match'
          ? 'Controlled fixture review identifies different card artwork; retain the material identity conflict.'
          : 'Controlled fixture images cannot confirm the required physical-card identity; retain manual review.',
      visualDifferences: [],
      visualEvidence: { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
        gradeMatches: false, rawOrLooseVisible: true, identityMatches: decision === 'match', artworkMatches: decision === 'match',
        dateMatches: true, varietyMatches: true,
        autographAssessment: {
          target: { signature: 'unsigned', label: 'not_applicable', labelText: '',
            observation: 'Controlled raw target card has no added autograph.' },
          candidate: { signature: 'unsigned', label: 'not_applicable', labelText: '',
            observation: 'Controlled raw candidate card has no added autograph.' },
        } },
    }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

async function run(options: { targetImage?: string | null } = {}) {
  const original = wire(raw), originalTarget = wire(target);
  const image = options.targetImage === undefined ? TARGET_IMAGE : options.targetImage;
  const packet = wire(await caller().getTheCardApiData({ ...target,
    ...(image ? { imageUrl: image } : {}), visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION,
  } as any));
  expect(packet.error ?? null).toBeNull();
  expect(packet.raw.sales.data).toEqual([original]);
  const runId = 'rookie-route-offline';
  const intake = buildItemAuditSubmission([
    { id: 'the_card_api', label: 'The Card API', kind: 'market_completed', packet },
  ], runId);
  const rows = intake.sources[0].rows as Row[];
  expect(rows, JSON.stringify(packet)).toHaveLength(1);
  const row = rows[0];
  expect(row.title).toBe(raw.title);
  const auditTarget = { ...target, ...(image ? { approvalTargetImageReference: image } : {}) };
  const calls = { http: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
  expect(offline.fetch).toHaveBeenCalledTimes(calls.http);
  expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const normalized = normalizeAnalysisMarketSales(wire(intake.submitted), NOW, { target: auditTarget as any, signingKey: KEY });
  expect(normalized).toHaveLength(intake.submitted.length);
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables,
  }, children: createElement(TestAiCandidateMasterList, { listings: rows, sourceLabel: 'The Card API', targetImageUrl: image ?? undefined }) }));
  expect(html.match(/data-candidate-card="true"/g)).toHaveLength(1);
  expect(raw).toEqual(original);
  expect(target).toEqual(originalTarget);
  return { packet, row, intake, normalized, profile, html, auditTarget };
}
function held(result: Awaited<ReturnType<typeof run>>) {
  expect(result.profile.primaryValue).toBeNull();
  expect(result.profile.authoritativeSaleCount).toBe(0);
  expect(result.html).not.toContain('USED IN VALUATION');
  for (const row of result.profile.comparables) expect(row.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
}
function unapproved(result: Awaited<ReturnType<typeof run>>) {
  held(result);
  expect(result.row.identityApproval).toBeUndefined();
  expect(result.html).not.toContain('MATCH CONFIRMED');
  for (const sale of result.normalized) expect(getVerifiedIdentityApproval(sale, result.auditTarget as any)).toBeNull();
}

describe('native CardAPI rookie evidence through the actual route, signed transport, valuation and SSR', () => {
  it('preserves the exact native fixture and awards one title RC correction without promoting Inconclusive', async () => {
    const before = wire(raw);
    const native = wire(await lookupTheCardApi(target as any));
    expect(native.raw.sales?.data).toEqual([before]);
    expect(native.sales[0]).toMatchObject({ title: TITLE, features: ['Rookie'], player: 'Macklin Celebrini', year: 2024,
      manufacturer: 'Upper Deck', card_number: '451', url: before.listing_url });
    expect(native.sales[0]).not.toHaveProperty('rookieCard');
    const result = await run();
    assertRookieAward(result.row);
    expect(result.row.visualReviewFinalDecision).toBe('inconclusive');
    unapproved(result);
    assertPromptDiagnostics('yes');
    const metadata = buildVisualTargetMetadata(target as any);
    expect(sportsCardSingleVisualScore({ ...native.sales[0], title: TITLE.replace(' RC ', ' '), features: [] }, metadata).score).toBe(70);
    expect(promptText(offline.model.mock.calls[0][0])).toContain(sportsCardAdmissionInstruction(metadata, native.sales[0]));
    const table = renderToStaticMarkup(createElement(MetadataComparisonTable, {
      listing: { ...result.row, metadataFieldComparisons: [rookieRow(result.row)] },
    }));
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
    const cells = [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1].replace(/<[^>]+>/g, ''));
    expect(cells).toHaveLength(8);
    expect(cells[3]).toBe('Yes');
    expect(cells[4]).toContain('Yes (inferred from title)');
    expect(cells[7]).toBe('match');
    expect(result.html).toContain('Yes (inferred from title)');
    expect(result.packet.raw.sales.data[0]).not.toHaveProperty('rookieCard');
  });

  it('keeps missing native price held despite the corrected rookie row', async () => {
    raw.price = null; raw.price_usd = null;
    decisions = ['match'];
    const result = await run();
    assertRookieAward(result.row);
    unapproved(result);
    expect(result.row.price == null || Number(result.row.price) <= 0).toBe(true);
    expect(result.profile.primaryValue).not.toBe(125);
  });

  it('does not award rookie points for a genuine native No declaration', async () => {
    raw.title = TITLE.replace(' RC ', ' '); raw.features = []; raw.rookieCard = 'no';
    const result = await run();
    expect(result.row.metadataMatchScore).toBe(70);
    expect(rookieRow(result.row)).toMatchObject({ candidateValue: 'no', status: 'different', rankingContribution: { awardedPoints: 0 } });
    expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'rookieStatus')).toEqual([]);
    unapproved(result);
  });

  it('retains opposing original rookie aliases as conflict rather than borrowing title points', async () => {
    raw.itemSpecifics = [{ name: 'Rookie Card', value: 'Yes' }]; raw.rookieStatus = 'no';
    const result = await run();
    expect(result.row.metadataMatchScore).toBe(70);
    expect(rookieRow(result.row)).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
    expect(result.row.metadataScoreAwards.filter((award: Row) => award.field === 'rookieStatus')).toEqual([]);
    unapproved(result);
    if (offline.model.mock.calls.length) assertPromptDiagnostics('conflicted');
  });

  it('admits a supported recent controlled Match only after actual signing, verification and valuation', async () => {
    decisions = ['match'];
    const result = await run();
    assertRookieAward(result.row);
    assertPromptDiagnostics('yes');
    expect(result.row.visualReviewFinalDecision).toBe('match');
    expect(result.intake.submitted).toHaveLength(1);
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    expect(result.profile.primaryValue, JSON.stringify(result.profile.comparables[0])).toBe(125);
    expect(result.profile.authoritativeSaleCount).toBe(1);
    expect(result.html).toContain('USED IN VALUATION');
  });

  it('keeps a supported historical controlled Match signed but outside current valuation', async () => {
    decisions = ['match']; raw.sold_at = raw.sale_date = '2024-11-30T00:00:00Z';
    const result = await run();
    assertRookieAward(result.row);
    expect(result.row.visualReviewFinalDecision).toBe('match');
    expect(verifyCanonicalObservation(wire(result.row), { now: NOW, signingKey: KEY }).verified).toBe(true);
    expect(getVerifiedIdentityApproval(result.normalized[0], result.auditTarget as any)).not.toBeNull();
    held(result);
    expect(result.profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(result.html).toContain('HISTORIC MARKET CONTEXT');
  });

  it('preserves a controlled No Match even when title rookie evidence agrees', async () => {
    decisions = ['no_match'];
    const result = await run();
    assertRookieAward(result.row);
    assertPromptDiagnostics('yes');
    expect(result.row.visualReviewFinalDecision).toBe('no_match');
    unapproved(result);
  });

  it('carries rookie diagnostics into a genuinely rebuilt independent grading prompt and retains deciding Inconclusive', async () => {
    // A controlled graded variant is needed to enter the actual rebuilt-prompt branch.
    target = { ...target, grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ ...DETAILS, isGraded: 'yes' }) };
    raw.grader = 'PSA'; raw.grade = '10'; decisions = ['no_match', 'inconclusive'];
    const result = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(promptText(offline.model.mock.calls[0][0])).toContain('strict visual identity reviewer');
    expect(promptText(offline.model.mock.calls[1][0])).toContain('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION');
    expect(promptText(offline.model.mock.calls[1][0])).not.toContain('strict visual identity reviewer');
    assertPromptDiagnostics('yes');
    expect(rookieRow(result.row).rankingContribution.awardedPoints).toBe(3);
    expect(result.row.visualReviewFinalDecision).toBe('inconclusive');
    expect(result.row.visualAudit.finalPass).toBe('high_resolution_retry');
    unapproved(result);
  });

  it('keeps missing target image held without model dispatch or rookie-based approval', async () => {
    decisions = ['match'];
    const result = await run({ targetImage: null });
    assertRookieAward(result.row);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.packet.visualFilter.status).toBe('skipped_no_target_image');
    unapproved(result);
  });

  it('keeps missing candidate image held without invented pixels or rookie-based approval', async () => {
    decisions = ['match']; delete raw.image_url;
    const result = await run();
    assertRookieAward(result.row);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.row.imageUrl ?? null).toBeNull();
    unapproved(result);
  });
});
