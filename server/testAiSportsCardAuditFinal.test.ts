import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { QueryClient } from '@tanstack/react-query';
import { EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION } from '../shared/testAiVisualDecision';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { scoreComparable, buildMarketProfile } from './testAiComparableEngine';
import { identityApprovalCandidateFieldsCompatible, canonicalizeIdentityApprovalTarget } from '../shared/testAiIdentityApprovalTarget';
import { filterListingsByGrade, filterListingsByNumber, filterListingsByTargetGradingState, filterSportsCardListingsBySport } from './testAIRouter';
import { currentMarketContextGradingHold } from '../shared/testAiMarketContext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHash, createHmac } from 'node:crypto';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Box route tests forbid database access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'box-route-test-signing-key', appId: 'box-route-test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { buildDeclaredIdentityReviews, buildVisualTargetMetadata, filterVisualSourceCandidates, reconcileStructuredVisualReview, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';

type Row = Record<string, any>;
const NOW = new Date('2026-12-14T03:05:00Z');
const TITLE = '1986-87 O-PEE-CHEE WAX BOX GRETZKY BOX BOTTOM BBCE AUTHENTIC';
const TARGET_IMAGE = 'https://example.test/hockey-target.jpg';
const IMAGE = 'https://example.test/hockey-box-panel.jpg';
const TARGET = { title: '1987 O-Pee-Chee Hockey Box', category: 'sports_cards', itemType: 'unopened_product',
  certificationCompany: 'BBCE', itemDetails: JSON.stringify({ productName: 'O-Pee-Chee', manufacturer: 'O-Pee-Chee', sport: 'Hockey', year: '1987', productFormat: 'Box', isGraded: 'No' }) };
const METADATA = buildVisualTargetMetadata(TARGET);
const providerBase = { title: TITLE, itemId: '176198607001', url: 'https://www.ebay.com/itm/176198607001',
  soldPrice: '3850.00', soldCurrency: 'USD', buyingFormat: 'buyItNow', listingType: 'sold',
  endedAt: '2026-11-30', thumbnailUrl: IMAGE, fullResThumbnailUrl: IMAGE };
const EVIDENCE = { slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
  gradeMatches: true, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  boxIdentityAssessment: 'same_product' };
const DIFFERENCES = [
  { field: 'product form', targetObservation: 'O-Pee-Chee 1987 Hockey box artwork with Patrick Roy and large HOCKEY lettering.',
    candidateObservation: 'The same box artwork described as wax box bottom.', impact: 'Material product-form difference.' },
  { field: 'framing', targetObservation: 'Box panel shown straight on.', candidateObservation: 'Cropped close-up with Select Showcase mark.', impact: 'Presentation-only difference.' },
];
const MATCH = { candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'Both images show the same O-Pee-Chee 1987 Hockey box artwork, Patrick Roy image and large HOCKEY lettering. Neither shows a grading slab or label. Box terminology and close-up framing alone are not evidence of a different collectible.',
  visualDifferences: DIFFERENCES, visualEvidence: EVIDENCE };
const FORM_NO_MATCH = { ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
  rationale: 'Both show the same O-Pee-Chee 1987 hockey box artwork and neither has a grading label. Candidate is wax box bottom versus target box: material product-form difference.',
  visualEvidence: { ...EVIDENCE, boxIdentityAssessment: 'form_or_presentation_only' } };
let provider: Row;
let responses: Row[];
let providerCalls: number;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('SOLD_COMPS_API_KEY', 'box-route-test-api-key'); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  provider = structuredClone(providerBase); responses = [structuredClone(MATCH)]; providerCalls = 0;
  offline.fetch.mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape') {
      return new Response(JSON.stringify({ items: ++providerCalls === 1 ? [provider] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP ${url.origin}${url.pathname}`); throw new Error('Only mocked provider HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Row) => {
    const parts = request.messages[0].content as Row[];
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
    const images = parts.filter(part => part.type === 'image_url');
    expect(images).toHaveLength(2);
    expect(images.map(part => part.image_url.url)).toEqual([TARGET_IMAGE, IMAGE]);
    expect(text).toContain(provider.title);
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    expect(index).toBeDefined();
    const response = responses.length > 1 ? responses.shift()! : responses[0];
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ ...response, candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

async function route() {
  const packet = wire(await caller().getSoldCompsData({ ...TARGET, imageUrl: TARGET_IMAGE, approvalTarget: TARGET,
    approvalTargetImageReference: TARGET_IMAGE, visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4` })) as Row;
  expect(packet.error).toBeNull(); expect(packet.audit.ledger).toHaveLength(1);
  const row = packet.audit.ledger[0] as Row;
  expect(row.visualExecution?.selectedForReview, JSON.stringify(row)).toBe(true);
  const runId = 'box-form-route-regression';
  const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet }], runId);
  const calls = { fetch: offline.fetch.mock.calls.length, model: offline.model.mock.calls.length };
  const audit = await caller().auditItemValuation(wire({ item: { ...TARGET, approvalTargetImageReference: TARGET_IMAGE }, sales: intake.submitted }));
  expect(offline.fetch).toHaveBeenCalledTimes(calls.fetch); expect(offline.model).toHaveBeenCalledTimes(calls.model);
  const profile = audit.snapshot.profile;
  const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
    side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
    children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE }) }));
  return { row, profile, html };
}

// Synthetic model responses reproduce the screenshot's words and decision shape.
// They are not evidence that the external live reviewer has produced a MATCH.
describe('Sports Card box-form policy through the real Sold-Comps route', () => {
  it('does not hard-hold a box versus wax-box classification before visual review', () => {
    for (const productFormat of ['Box', 'Wax Box', 'Hobby Box', 'Retail Box', 'Pack', 'Case']) {
      const listing = { title: TITLE, imageUrl: IMAGE, itemDetails: { productFormat } };
      expect(buildDeclaredIdentityReviews([listing], METADATA)).toEqual([]);
    }
    const waxTarget = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ productFormat: 'Wax Box', year: '1987', manufacturer: 'O-Pee-Chee', sport: 'Hockey' }) });
    const scored = sportsCardUnopenedVisualScore({ title: TITLE, imageUrl: IMAGE, itemDetails: { productFormat: 'Box' } }, waxTarget);
    expect(scored.awards).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'productFormat', awardedPoints: 20, source: 'structured' })]));
  });

  it('preserves the model MATCH and USD 3,850 through signing, normalization, valuation and actual rendered card', async () => {
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(row).toMatchObject({ price: 3850, visualReviewFinalDecision: 'match', visualReviewStatus: 'match', visualExecution: { state: 'completed', hardExclusion: false } });
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(row.visualEvidence.boxIdentityAssessment).toBe('same_product');
    expect(verifyCanonicalObservation(wire(row), { now: NOW, signingKey: 'box-route-test-signing-key' }).verified).toBe(true);
    // Re-sign altered test payloads so this proves strict evidence validation,
    // rather than merely the rejection of an invalid HMAC.
    for (const basis of [undefined, 'invented', 'unresolved', 'form_or_presentation_only', 'different_identity_or_contents']) {
      const payload = JSON.parse(Buffer.from(row.provenanceToken.split('.')[0], 'base64url').toString('utf8'));
      if (basis === undefined) delete payload.identityApproval.decidingEvidence.boxIdentityAssessment;
      else payload.identityApproval.decidingEvidence.boxIdentityAssessment = basis;
      payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: payload.provenance.adapterId,
        facts: payload.facts, acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const provenanceToken = `${encoded}.${createHmac('sha256', 'box-route-test-signing-key').update(encoded).digest('base64url')}`;
      expect(verifyCanonicalObservation({ provenanceToken }, { now: NOW, signingKey: 'box-route-test-signing-key' }).verified).toBe(false);
    }
    const normalized = normalizeAnalysisMarketSales(wire([row]), NOW, { target: { ...TARGET, approvalTargetImageReference: TARGET_IMAGE }, signingKey: 'box-route-test-signing-key' });
    expect(candidateVisualFinalDecision(normalized[0])).toBe('match');
    expect(profile.primaryValue, JSON.stringify({ approvalFailure: row.approvalFailure, identityApproval: row.identityApproval, use: profile.comparables[0]?.valuationUse })).toBe(3850); expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expect(currentMarketContextGradingHold(row)).toBeNull();
    expect(currentMarketContextGradingHold(profile.comparables[0])).toBeNull();
    expect(html, JSON.stringify(row.metadataFieldComparisons.filter((field: Row) => field.fieldKey === 'isGraded'))).toContain('USED IN VALUATION'); expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  });

  it('retries a contradictory form-only NO MATCH; only the actual independent MATCH admits the sale', async () => {
    responses = [FORM_NO_MATCH, MATCH];
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(2);
    for (const [request] of offline.model.mock.calls) {
      const text = request.messages[0].content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('\n');
      expect(text).toContain('SPORTS CARD BOX IDENTITY POLICY'); expect(text).toContain('boxIdentityAssessment');
    }
    expect(row.visualExecution.attempts).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' }]);
    expect(row.visualExecution.identity).toMatchObject({ finalDecision: 'match', decidingAttemptOrdinal: 2 });
    expect(row.visualAudit).toMatchObject({ retryStatus: 'performed', finalPass: 'high_resolution_retry' });
    expect(profile.primaryValue).toBe(3850); expect(html).toContain('USED IN VALUATION');
  });

  it.each(['form_or_presentation_only', 'unresolved', undefined, 'invented_assessment'])('does not hard-exclude or fabricate a match from unsupported box decision basis %s', async basis => {
    responses = [{ ...FORM_NO_MATCH, visualEvidence: { ...EVIDENCE, boxIdentityAssessment: basis } }];
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(row.visualExecution.hardExclusion).toBe(false);
    expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
    expect(html).not.toContain('NOT USED — HARD EXCLUSION'); expect(html).not.toContain('USED IN VALUATION');
  });

  it.each([undefined, 'unresolved'])('does not admit a claimed MATCH without confirmed box identity: %s', async basis => {
    responses = [{ ...MATCH, visualEvidence: { ...EVIDENCE, boxIdentityAssessment: basis } }];
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(profile.primaryValue).toBeNull(); expect(html).not.toContain('USED IN VALUATION');
  });

  it('does not manufacture a MATCH when the independent box retry fails', async () => {
    responses = [FORM_NO_MATCH];
    const implementation = offline.model.getMockImplementation()!;
    offline.model.mockImplementationOnce(implementation).mockRejectedValueOnce(new Error('Offline retry failed'));
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(candidateVisualFinalDecision(row)).toBe('inconclusive');
    expect(profile.primaryValue).toBeNull(); expect(html).not.toContain('USED IN VALUATION');
  });

  it('keeps an approved sale older than 365 days in historic context, not current valuation', async () => {
    provider.endedAt = '2024-11-30';
    const { row, profile, html } = await route();
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(html).toContain('HISTORIC MARKET CONTEXT'); expect(html).not.toContain('USED IN VALUATION');
  });

  it('keeps a BBCE-certified candidate hard-excluded against a non-BBCE target through the actual route', async () => {
    const target = { ...TARGET, certificationCompany: undefined };
    const packet = wire(await caller().getSoldCompsData({ ...target, imageUrl: TARGET_IMAGE,
      approvalTarget: target, approvalTargetImageReference: TARGET_IMAGE,
      visualReviewVersion: `sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4` })) as Row;
    expect(packet.error).toBeNull(); expect(packet.audit.ledger).toHaveLength(1);
    expect(packet.audit.ledger[0].visualExecution.hardExclusion, JSON.stringify(packet.audit.ledger[0])).toBe(true);
    expect(offline.model).not.toHaveBeenCalled();
  });

  it('keeps a visually confirmed different collectible or detached-piece-only sale as NO MATCH', async () => {
    responses = [{ ...FORM_NO_MATCH, rationale: 'The candidate visibly consists only of a detached cut-out card panel, while the target is the complete box product. The same artwork is not proof of matching contents.',
      visualEvidence: { ...EVIDENCE, identityMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { row, profile, html } = await route();
    expect(offline.model).toHaveBeenCalledTimes(1); expect(candidateVisualFinalDecision(row)).toBe('no_match');
    expect(profile.primaryValue).toBeNull(); expect(html).toContain('NOT USED — HARD EXCLUSION');
  });

  it('keeps explicit sealed-state contradictions and different manufacturers blocked before any model dispatch', () => {
    const sealedTarget = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ productFormat: 'Box', factorySealed: 'Yes', manufacturer: 'O-Pee-Chee', year: '1987', sport: 'Hockey' }) });
    expect(buildDeclaredIdentityReviews([{ title: `${TITLE} Opened`, imageUrl: IMAGE }], sealedTarget)[0]?.rationale).toContain('sealed status differs');
    expect(buildDeclaredIdentityReviews([{ title: '1987 Topps Hockey Wax Box', manufacturer: 'Topps', imageUrl: IMAGE }], METADATA)).toHaveLength(1);
    expect(offline.model).not.toHaveBeenCalled();
  });

  it.each(['eBay Active', 'Goldin'])('uses the same box policy for %s without source-specific phrase overrides', async sourceLabel => {
    const result = await filterVisualSourceCandidates<Row>({ sourceRole: 'marketplace', sourceLabel, targetImageUrl: TARGET_IMAGE,
      targetMetadata: METADATA, listings: [{ ...provider, imageUrl: IMAGE }] });
    const row = [...result.listings, ...(result.contextListings ?? [])][0];
    expect(candidateVisualFinalDecision(row)).toBe('match'); expect(row.visualExecution?.hardExclusion).toBe(false);
  });

  it('does not apply the box reconciliation to individual Sports Cards or unrelated categories', () => {
    for (const [category, itemType] of [['sports_cards', 'single_card'], ['comics', 'single_comic']]) {
      const metadata = buildVisualTargetMetadata({ title: '1987 collectible', category, itemType });
      expect(reconcileStructuredVisualReview(FORM_NO_MATCH as any, metadata).finalDecision).toBe('no_match');
    }
  });
});

describe('sports audit actual cache declarations and typed final policy', () => {
  const clientText = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('TestAI.tsx', clientText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function inputSchema(endpoint: string) { return (testAIRouter as any)._def.procedures[endpoint]._def.inputs[0]; }
  function declaration(name: string) {
    let found = '';
    function visit(node: ts.Node) {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer && ts.isTemplateExpression(node.initializer)) {
        found = node.initializer.head.text;
        for (const span of node.initializer.templateSpans) {
          expect(span.expression.getText(ast)).toBe('VISUAL_DECISION_CONTRACT_VERSION');
          found += VISUAL_DECISION_CONTRACT_VERSION + span.literal.text;
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(ast); return found;
  }
  it.each([
    ['getEbayData', EBAY_VISUAL_REVIEW_VERSION, 'ebay-visual-final-decision-v6-sports-box-bottom-sports-season-v4-bbce-box-v6', 'EBAY_VISUAL_REVIEW_VERSION'],
    ['getSoldCompsData', SOLD_COMPS_VISUAL_REVIEW_VERSION, 'sold-comps-visual-final-decision-v6-sports-box-bottom-sports-season-v4-ba7', 'SOLD_COMPS_VISUAL_REVIEW_VERSION'],
    ['getMercariSoldCompsData', MERCARI_VISUAL_REVIEW_VERSION, 'mercari-v4-single-coin-mint-contract', 'mercariVisualReviewVersion'],
    ['getSpecialistMarketplaceData', VISUAL_DECISION_CONTRACT_VERSION, 'visual-final-decision-v6-sports-box-bottom', 'VISUAL_DECISION_CONTRACT_VERSION'],
    ['getTheCardApiData', VISUAL_DECISION_CONTRACT_VERSION, undefined, 'VISUAL_DECISION_CONTRACT_VERSION'],
    ['getCardsightAiData', VISUAL_DECISION_CONTRACT_VERSION, undefined, 'VISUAL_DECISION_CONTRACT_VERSION'],
  ])('separates stale holds for actual %s inputs without exceeding the schema or changing query caps', (endpoint, version, previous, name) => {
    const schema = inputSchema(endpoint);
    const base = { title: '', category: 'sports_cards', ...(endpoint === 'getSpecialistMarketplaceData' ? { sourceId: 'goldin' } : {}) };
    expect(schema.parse({ ...base, visualReviewVersion: version }).visualReviewVersion).toBe(version);
    expect(schema.safeParse({ ...base, visualReviewVersion: 'x'.repeat(81) }).success).toBe(false);
    expect(version.length).toBeLessThanOrEqual(80);
    if (name === 'EBAY_VISUAL_REVIEW_VERSION' || name === 'SOLD_COMPS_VISUAL_REVIEW_VERSION') expect(declaration(name)).toBe(version);
    if (endpoint === 'getMercariSoldCompsData') expect(clientText).toContain('const mercariVisualReviewVersion = MERCARI_VISUAL_REVIEW_VERSION');
    const key = (v: string | undefined) => [['testAI', endpoint], { input: { ...base, ...(v ? { visualReviewVersion: v } : {}) }, type: 'query' }];
    const cache = new QueryClient();
    try { cache.setQueryData(key(previous), { hardExclusion: true }); expect(cache.getQueryData(key(version))).toBeUndefined(); }
    finally { cache.clear(); }
  });
  it('includes both comparison sides and both empty inputs for source-specific keys and Card API/Cardsight', () => {
    expect(clientText.match(/visualReviewVersion: EBAY_VISUAL_REVIEW_VERSION/g)).toHaveLength(4);
    expect(clientText.match(/visualReviewVersion: SOLD_COMPS_VISUAL_REVIEW_VERSION/g)).toHaveLength(4);
    for (const [start, end] of [['const leftTheCardApiQuery', 'const leftCardsightAiQuery'], ['const leftCardsightAiQuery', 'const leftSiriusSportsAuctionQuery']]) {
      const block = clientText.slice(clientText.indexOf(start), clientText.indexOf(end));
      expect(block.match(/visualReviewVersion: VISUAL_DECISION_CONTRACT_VERSION/g)).toHaveLength(4);
    }
    expect(clientText).toContain("displayProtocolVersion: 'cardsight-current-market-context-v5'");
  });
  it('keeps contextual number and physical-grade readers in actual outer filters', () => {
    const titles = ['#12 1989 Topps Ken Griffey Jr. Card Number #482 PSA NM 7', '1989 Topps Ken Griffey Jr Card 1989', '1989 Topps Ken Griffey Jr #482 PSA/DNA GEM MT 10'];
    expect(filterListingsByNumber(titles.map(title => ({ title })), '482', { category: 'sports_cards' })).toHaveLength(3);
    expect(filterListingsByGrade([{ title: titles[0] }, { title: titles[2] }, { title: 'Card #482 PSA 8' }], 7, 'sports_cards')).toHaveLength(2);
    expect(filterListingsByGrade([{ title: 'Card #482 PSA 7.1' }], 7.14, 'sports_cards')).toEqual([]);
    expect(filterListingsByGrade([{ title: 'Card #482 (f5)' }], 7, 'sports_cards')).toHaveLength(1);
  });
  it('preserves typed Unknown set state and genuine legacy box/raw restrictions', () => {
    const set = { title: '1984 Fleer Complete Set', category: 'sports_cards', itemType: 'card_set' };
    expect(extractIdentityState(set).state).toBe('unknown');
    expect(filterListingsByTargetGradingState([{ title: '1984 Fleer Complete Set PSA 7' }], false, { ...set, state: 'unknown' })).toHaveLength(1);
    expect(filterListingsByTargetGradingState([{ title: 'Card PSA 7' }], false)).toEqual([]);
    expect(filterSportsCardListingsBySport([{ title: 'Card', itemDetails: { sport: ['Hockey', 'Basketball'] } }], 'Hockey')).toEqual([]);
    expect(filterSportsCardListingsBySport([{ title: 'NBA Card', itemDetails: { sport: 'Basketball NBA' } }], 'Basketball')).toHaveLength(1);
  });
  it('uses exact recognized Sports grader spellings only at candidate compatibility, without changing target hashes', () => {
    const target = { category: 'sports_cards', certificationCompany: 'PSA', grade: '7', sport: 'Basketball', manufacturer: 'Score', setName: '1979-80 O-Pee-Chee' };
    expect(identityApprovalCandidateFieldsCompatible(target, { certificationCompany: 'Professional Sports Authenticator', grade: '7.00', sport: 'Basketball NBA', manufacturer: 'Score Football', setName: 'O-Pee-Chee' })).toBe(true);
    expect(identityApprovalCandidateFieldsCompatible(target, { certificationCompany: 'PSA/DNA' })).toBe(false);
    expect(identityApprovalCandidateFieldsCompatible(target, { grade: '7 OC', sport: 'Hockey' })).toBe(false);
    expect(canonicalizeIdentityApprovalTarget({ category: 'sports_cards', grade: '7', certificationCompany: 'Professional Sports Authenticator', title: 'Card' }).fields.certificationCompany).not.toBe('PSA');
  });
  it.each(['OS-001', 'OS-015'])('removes final-only universal/negative lot codes from %s without granting review or image authority', fixtureId => {
    const fixture = JSON.parse(readFileSync(new URL('./fixtures/sports-card-audit-confirmed.json', import.meta.url), 'utf8')).records.find((row: Row) => row.fixtureId === fixtureId);
    expect(fixture).toBeDefined();
    const target = { ...fixture.target, itemDetails: JSON.stringify(fixture.target.itemDetails) };
    const source = { ...fixture.candidate, title: fixture.candidate.title, sourceId: 'goldin', sourceAdapter: 'goldin', saleStatus: 'completed', priceBasis: 'realized', currency: 'USD', date: '2020-01-01', visualRequirement: 'required', visualReviewStatus: 'unreadable', visualReviewFinalDecision: 'inconclusive', evidenceDisposition: 'context_only' };
    const state = extractIdentityState({ actualCategory: 'sports_cards', title: source.title });
    expect(state.lot).toBe(false); expect(state.negativeSignals).not.toContain('lot/bundle');
    const match = scoreComparable(target, source as any);
    expect(match.reasons.join(' ')).not.toMatch(/single item versus lot|negative listing signal: lot/);
    expect(match.accepted).toBe(false);
    const normalized = normalizeAnalysisMarketSales(wire([source]), NOW, { target, signingKey: 'box-route-test-signing-key' });
    expect(buildMarketProfile(target, normalized, null, NOW).primaryValue).toBeNull();
    expect(normalized[0].visualReviewFinalDecision).toBe('inconclusive');
  });
  it('retains actual opposing lot/grade/autograph/parallel signals through final identity extraction', () => {
    const target = extractIdentityState({ actualCategory: 'sports_cards', title: '1986 Fleer Michael Jordan #57 PSA 7', itemDetails: JSON.stringify({ autograph: 'No' }) });
    const candidate = extractIdentityState({ actualCategory: 'sports_cards', title: '1986 Fleer Michael Jordan #57 PSA 8 Blue Lot of 2 Signed', itemDetails: JSON.stringify({ quantity: [1, 2] }) });
    expect(identityStateConflicts(target, candidate, false, 'sports_cards').join(' ')).toMatch(/grade differs/);
    expect(candidate.lot).toBe(true); expect(candidate.negativeSignals).toContain('lot/bundle');
  });
});
