import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Parenthesized BBCE/Wax route regression forbids DB access'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'parenthesized-bbce-unused-key', appId: 'offline-parenthesized-bbce' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { currentMarketContextAdmission, currentMarketContextGradingHold } from '../shared/testAiMarketContext';
import { candidateVisualFinalDecision, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { determineExplicitGradingState, titleCertificationCompany } from '../shared/testAiExplicitGradingState';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
const TITLE = '1987 Topps Baseball Wax Box (BBCE)';
const TARGET_IMAGE = 'https://example.test/parenthesized-bbce/target-box.jpg';
const CANDIDATE_IMAGE = 'https://example.test/parenthesized-bbce/candidate-box.jpg';
const REVIEW_THRESHOLD = 55;
const FALSE_GRADED_TARGET_HOLD = 'Grading status differs: target is graded, but candidate is ungraded.';
function actualClientKey(name: string): string {
  const page = ts.createSourceFile('TestAI.tsx', readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const contracts = ts.createSourceFile('testAiVisualDecision.ts', readFileSync(new URL('../shared/testAiVisualDecision.ts', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const resolve = (ast: ts.SourceFile, binding: string, seen = new Set<string>()): string => {
    const key = `${ast.fileName}:${binding}`;
    if (seen.has(key)) throw new Error(`Circular cache version binding: ${key}`);
    const next = new Set(seen).add(key);
    let initializer: ts.Expression | undefined;
    let imported: string | undefined;
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === binding) {
        if (initializer) throw new Error(`Ambiguous cache version binding: ${key}`);
        initializer = node.initializer;
      }
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
        && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
        const specifier = node.importClause.namedBindings.elements.find(element => element.name.text === binding);
        if (specifier) {
          expect(node.moduleSpecifier.text).toBe('@shared/testAiVisualDecision');
          imported = specifier.propertyName?.text ?? specifier.name.text;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    if (imported) {
      if (initializer || ast === contracts) throw new Error(`Invalid imported cache binding: ${key}`);
      return resolve(contracts, imported, next);
    }
    const evaluate = (expression: ts.Expression): string => {
      if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
      if (ts.isIdentifier(expression)) return resolve(ast, expression.text, next);
      if (ts.isTemplateExpression(expression)) return expression.head.text + expression.templateSpans.map(span =>
        evaluate(span.expression) + span.literal.text).join('');
      throw new Error(`Unsupported actual cache expression: ${expression.getText(ast)}`);
    };
    if (!initializer) throw new Error(`Missing actual cache version binding: ${key}`);
    return evaluate(initializer);
  };
  const value = resolve(page, name);
  expect(value).not.toBe('');
  return value;
}
const TARGET_DETAILS = {
  isGraded: 'Unknown', authenticationCompany: 'BBCE', productFormat: 'Box', productType: 'Wax',
  manufacturer: 'Topps', year: '1987', factorySealed: 'No', fromASealedCase: 'Yes',
};
function targetWithDetails(changes: Row = {}) {
  return { title: TITLE, category: 'sports_cards', itemType: 'unopened_product',
    itemDetails: JSON.stringify({ ...TARGET_DETAILS, ...changes }), includeVisualReview: true,
    imageUrl: TARGET_IMAGE, visualReviewVersion: actualClientKey('EBAY_VISUAL_REVIEW_VERSION') };
}
const PROVIDER = {
  itemId: 'v1|199987001143|0', title: TITLE, itemWebUrl: 'https://www.ebay.com/itm/199987001143',
  price: { value: '143.95', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'],
  image: { imageUrl: CANDIDATE_IMAGE },
  itemDetails: { isGraded: 'No', year: '1987', manufacturer: 'Topps' },
  localizedAspects: [
    { name: 'Year', value: '1987' }, { name: 'Manufacturer', value: 'Topps' },
    { name: 'Sport', value: 'Baseball' }, { name: 'Is Graded', value: 'No' },
  ],
  // Focused fixture: the unrelated descriptive "Upper Deck are not" manufacturer
  // issue is intentionally excluded. Do not broaden the existing title policy.
  description: '<p>1987 Topps Baseball box.</p>',
};
// A controlled external-model JSON response, never a live image assessment.
const AUTHENTICATION_EVIDENCE = {
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  boxIdentityAssessment: 'same_product', rawOrLooseVisible: false,
  slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, gradeMatches: false,
};
const MATCH = {
  candidateIndex: 0, finalDecision: 'match', verdict: 'match', confidence: 'high',
  rationale: 'The images confirm the same 1987 Topps Baseball wax box product and compatible contents. BBCE is box authentication, not numerical grading. Neither box has a grading slab, numerical grade or grading label. Unknown target grading stays unknown; the provider declares the candidate ungraded. Authentication and Wax naming do not establish FASC.',
  visualDifferences: [], visualEvidence: AUTHENTICATION_EVIDENCE,
};
let provider: Row;
let responses: Row[];
let expectedModelCalls: number;
let expectBbceOnlyInstructions: boolean;
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const bare = (value: unknown) => String(value ?? '').replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+(?:target\s+)?(?:title|metadata)\)\s*$/i, '').trim();
const comparison = (row: Row, field: string) => row.metadataFieldComparisons.find((item: Row) => item.fieldKey === field);
function diagnostics(packet: Row, row: Row) {
  return JSON.stringify({ score: row.metadataMatchScore, threshold: REVIEW_THRESHOLD, reasons: row.preVisionExclusionReasons,
    execution: row.visualExecution, comparisons: row.metadataFieldComparisons,
    gradingHold: currentMarketContextGradingHold(row), admission: currentMarketContextAdmission(row), debug: packet.debug });
}
function originalProvider(packet: Row): Row {
  const candidates = [...(packet.visualFilter?.listings ?? []), ...(packet.visualFilter?.contextListings ?? []),
    ...(packet.preVisionFilter?.excludedListings ?? []), ...(packet.listings ?? [])];
  const normalized = candidates.find((item: Row) => item.marketplaceCandidate?.rawMetadata)?.marketplaceCandidate;
  expect(normalized, 'Normalized marketplace candidate must preserve original provider evidence').toBeDefined();
  return normalized.rawMetadata;
}
function assertAuditAndRender(packet: Row) {
  const intake = buildItemAuditSubmission([{ id: 'ebay_active', label: 'eBay Active', kind: 'market_current', packet }]);
  expect(intake.submitted, 'An eBay Active asking price must never become completed-sale valuation evidence').toEqual([]);
  expect(intake.omitted).toBe(0);
  expect(intake.sources[0].role).toBe('asking_price_context');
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
async function route(target = targetWithDetails()) {
  expect(target.visualReviewVersion.length).toBeLessThanOrEqual(80);
  const original = structuredClone(provider), targetOriginal = structuredClone(target);
  const packet = wire(await caller().getEbayData(target)) as Row;
  expect(packet.error).toBeNull();
  expect(packet.sourcePopulation.retainedIngressCount).toBe(1);
  const partitions = [packet.listings, packet.visualReviewListings, packet.visualFilter?.listings,
    packet.visualFilter?.contextListings, packet.preVisionFilter?.excludedListings];
  const comparisonCategory = target.category === 'sports_cards' ? target.category : undefined;
  for (const partition of partitions) for (const candidate of partition ?? []) {
    expect(candidate.comparisonTargetCategory, 'Actual Sports Card target category must survive every retained display projection').toBe(comparisonCategory);
    expect(candidate.comparisonTargetTitle, 'Actual target title must survive independently of candidate title').toBe(comparisonCategory ? target.title : undefined);
  }
  const rows = mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(packet)]);
  expect(rows).toHaveLength(1);
  expect(rows[0].comparisonTargetCategory).toBe(comparisonCategory);
  expect(provider).toEqual(original);
  expect(target).toEqual(targetOriginal);
  return { packet, row: rows[0] as Row, target };
}
function assertTitlePoints(packet: Row, row: Row) {
  const debug = diagnostics(packet, row);
  for (const [field, value, points] of [['authenticationCompany', 'bbce', 10], ['productType', 'wax', 15], ['productFormat', 'box', 20]] as const) {
    const receipt = comparison(row, field);
    expect.soft(receipt, `${field}: ${debug}`).toBeDefined();
    expect.soft(bare(receipt?.titleDerivedValue).toLowerCase(), `${field} title parser: ${debug}`).toBe(value);
    expect.soft(receipt?.rankingContribution, `${field} owner points: ${debug}`).toMatchObject({
      potentialPoints: points, awardedPoints: points, sources: ['title'],
    });
    expect.soft(receipt?.rankingContribution?.awards, `${field} single title award: ${debug}`).toMatchObject([
      { field, source: 'title', awardedPoints: points },
    ]);
  }
  expect.soft(bare(comparison(row, 'authenticationCompany')?.candidateValue), debug).toBe('BBCE');
  expect.soft(bare(comparison(row, 'productType')?.candidateValue), debug).toBe('Wax');
  expect.soft(comparison(row, 'productType')?.status, debug).toBe('match');
}
function assertContextMatch(packet: Row, row: Row) {
  const debug = diagnostics(packet, row);
  assertTitlePoints(packet, row);
  expect.soft(offline.model, debug).toHaveBeenCalledTimes(1);
  expect.soft(row.metadataMatchScore, debug).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
  expect.soft(row.preVisionExclusionReasons ?? [], debug).toEqual([]);
  expect.soft(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
  expect.soft(row.visualExecution?.attempts, debug).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
  expect.soft(row.visualExecution?.identity, debug).toMatchObject({ origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 });
  expect.soft(candidateVisualFinalDecision(row), debug).toBe('match');
  expect.soft(row.visualReviewStatus, debug).toBe('match');
  expect.soft(row.visualEvidence, debug).toMatchObject(AUTHENTICATION_EVIDENCE);
  expect.soft(comparison(row, 'isGraded'), debug).toMatchObject({ targetValue: 'Unknown', candidateValue: 'No', titleDerivedValue: 'Unknown' });
  expect.soft(currentMarketContextGradingHold(row), debug).toBeNull();
  expect.soft(currentMarketContextAdmission(row), debug).toEqual({ eligible: true, basis: 'visual_match' });
  expect.soft(candidateFinalDecision(row).label, debug).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect.soft(candidateFinalDecision(row).reason, debug).not.toMatch(/target is graded.*candidate is ungraded/i);
  const html = assertAuditAndRender(packet);
  expect.soft(html, debug).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  expect.soft(html).not.toContain(FALSE_GRADED_TARGET_HOLD);
  expect.soft(html).not.toMatch(/target is graded.*candidate is ungraded/i);
  expect.soft(html).not.toContain('NOT USED — HARD EXCLUSION');
  expect.soft(Number(typeof row.price === 'object' ? row.price.value : row.price)).toBe(143.95);
  expect.soft(row.currency).toBe('USD');
  expect.soft(row.completed).not.toBe(true);
  const normalized = [...(packet.visualFilter?.listings ?? []), ...(packet.visualFilter?.contextListings ?? [])]
    .find((item: Row) => item.marketplaceCandidate)?.marketplaceCandidate;
  expect.soft(normalized, debug).toMatchObject({ price: 143.95, currency: 'USD', priceBasis: 'asking', saleStatus: 'active' });
}
function assertHardHeld(packet: Row, row: Row) {
  const debug = diagnostics(packet, row);
  expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: true });
  expect(row.visualExecution.attempts.length, debug).toBeGreaterThan(0);
  expect(row.visualExecution.identity.origin, debug).toBe('visual');
  expect(row.visualExecution.attempts.at(-1).outcome, debug).toBe('usable_review');
  expectedModelCalls = row.visualExecution.attempts.length;
  expect(offline.model, debug).toHaveBeenCalledTimes(expectedModelCalls);
  expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: false, basis: 'held' });
  expect(candidateFinalDecision(row).label, debug).toBe('NOT USED — HARD EXCLUSION');
  const html = assertAuditAndRender(packet);
  expect(html).toContain('NOT USED — HARD EXCLUSION');
  expect(html).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0; expectedModelCalls = 0;
  expectBbceOnlyInstructions = true;
  provider = structuredClone(PROVIDER); responses = [structuredClone(MATCH)];
  vi.stubEnv('EBAY_PROD_CLIENT_ID', 'parenthesized-bbce-client');
  vi.stubEnv('EBAY_PROD_CLIENT_SECRET', 'parenthesized-bbce-secret');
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
    offline.denied.push(`unconfigured synthetic eBay HTTP ${url.pathname}`);
    throw new Error('Unconfigured synthetic eBay HTTP');
  });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.ebay.com') {
      if (url.pathname === '/identity/v1/oauth2/token' && init?.method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'parenthesized-bbce-token' }));
      }
      if (new Headers(init?.headers).get('Authorization') === 'Bearer parenthesized-bbce-token') return offline.fetch(url);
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
    expect(text).toContain('SPORTS CARD BOX IDENTITY POLICY');
    for (const instruction of ['BBCE BOX AUTHENTICATION', 'Missing grading state remains unknown, not newly raw']) {
      if (expectBbceOnlyInstructions) expect(text).toContain(instruction);
      else expect(text).not.toContain(instruction);
    }
    expect(request.response_format.type).toMatch(/^json_(?:object|schema)$/);
    const index = text.match(/CANDIDATE (\d+)(?::|\s)/)?.[1];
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

describe('exact USD 143.95 eBay Active parenthesized BBCE Wax box through route, JSON, ledger, audit and SSR', () => {
  it('uses actual sports-audit eBay bbce-box-v7 and Sold ba8 cache keys within unchanged 80-character contracts', () => {
    const ebay = actualClientKey('EBAY_VISUAL_REVIEW_VERSION');
    const sold = actualClientKey('SOLD_COMPS_VISUAL_REVIEW_VERSION');
    expect.soft(ebay).toBe('ebay-visual-final-v8-all-images-sports-season-v4-bbce-box-v7');
    expect.soft(sold).toBe('sold-comps-visual-final-v8-all-images-sports-season-v4-ba8');
    expect(ebay.length).toBeLessThanOrEqual(80);
    expect(sold.length).toBeLessThanOrEqual(80);
  });

  it.each(['Unknown', undefined])('admits exact title with target isGraded %s and original candidate No without a false graded-target hold', async state => {
    expectedModelCalls = 1;
    const { packet, row, target } = await route(targetWithDetails({ isGraded: state }));
    assertContextMatch(packet, row);
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=Yes');
    expect(packet.visualReviewTargetMetadata).not.toContain('isGraded=No');
    const original = originalProvider(packet);
    expect(original.itemDetails).toEqual(PROVIDER.itemDetails);
    expect(original.localizedAspects).toEqual(PROVIDER.localizedAspects);
    expect(original.itemDetails.isGraded).toBe('No');
    for (const field of ['authenticationCompany', 'certificationCompany', 'gradingCompany', 'productType', 'productFormat', 'factorySealed', 'fromASealedCase']) {
      expect(original).not.toHaveProperty(field);
      expect(original.itemDetails).not.toHaveProperty(field);
    }
    expect(original.localizedAspects.some((aspect: Row) => /authentication|certification|product (?:type|format)|sealed case|factory sealed/i.test(aspect.name))).toBe(false);
    expect(JSON.parse(target.itemDetails).factorySealed).toBe('No');
    expect(JSON.parse(target.itemDetails).isGraded).toBe(state);
    expect(packet.visualMatchMetrics, diagnostics(packet, row)).toMatchObject({ count: 1, avg: 144, median: 143.95 });
  });

  it('uses the actual target Box title when optional Product Format is missing, without inventing format points', async () => {
    expectedModelCalls = 1;
    const { packet, row, target } = await route(targetWithDetails({ productFormat: undefined }));
    expect(JSON.parse(target.itemDetails)).not.toHaveProperty('productFormat');
    expect(row.comparisonTargetTitle).toBe(target.title);
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(currentMarketContextGradingHold(row), diagnostics(packet, row)).toBeNull();
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(row).label).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'productFormat')).toEqual([]);
    expect(comparison(row, 'productFormat')).toMatchObject({ targetValue: 'Unknown' });
    expect(comparison(row, 'authenticationCompany')).toMatchObject({ candidateValue: 'BBCE', rankingContribution: { awardedPoints: 10 } });
    expect(comparison(row, 'productType')).toMatchObject({ candidateValue: 'Wax', rankingContribution: { awardedPoints: 15 } });
    expect(packet.visualMatchMetrics).toMatchObject({ count: 1 });
    expect(assertAuditAndRender(packet)).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('permits paired BBCE Factory Sealed Yes/Yes only at comparison, preserving original target No and missing candidate seal/FASC', async () => {
    expectedModelCalls = 1;
    const { packet, row, target } = await route();
    const original = originalProvider(packet);
    const seal = assessSportsCardCertificationSeal(packet.visualReviewTargetMetadata, original);
    expect.soft(seal, diagnostics(packet, row)).toMatchObject({ scoped: true, pairedCertified: true, derived: true,
      companyConflict: false, targetState: 'yes', candidateState: 'yes', originalTargetState: 'no', originalCandidateState: null });
    expect.soft(seal.candidateCompany).toMatchObject({ company: 'bbce', source: 'title', value: TITLE });
    expect.soft(comparison(row, 'factorySealed')).toMatchObject({ targetValue: 'Yes', candidateValue: 'Yes', status: 'match' });
    expect.soft(comparison(row, 'factorySealed')?.scoreExplanation).toMatch(/Original Factory Sealed: target=no, candidate=Unknown/i);
    expect(JSON.parse(target.itemDetails).factorySealed).toBe('No');
    expect(original.itemDetails.isGraded).toBe('No');
    expect(original.itemDetails).not.toHaveProperty('factorySealed');
    expect(original.itemDetails).not.toHaveProperty('fromASealedCase');
    const fasc = comparison(row, 'fromASealedCase');
    expect.soft(fasc).toMatchObject({ targetValue: 'Yes', candidateValue: 'Unknown', titleDerivedValue: 'Unknown',
      rankingContribution: { potentialPoints: 5, awardedPoints: 0 } });
    expect.soft(row.metadataScoreAwards?.filter((award: Row) => award.field === 'fromASealedCase') ?? []).toEqual([]);
    assertContextMatch(packet, row);
  });

  it('does not force Match after controlled actual No Match for independently different identity/contents', async () => {
    expectedModelCalls = 1;
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'The candidate image establishes independently different product identity and contents. BBCE and Wax naming cannot erase this conflict.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    assertTitlePoints(packet, row);
    expect(row.metadataMatchScore, diagnostics(packet, row)).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
    expect(candidateVisualFinalDecision(row), diagnostics(packet, row)).toBe('no_match');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'no_match', decidingAttemptOrdinal: 1 });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(packet.visualMatchMetrics?.count ?? 0).toBe(0);
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('keeps genuinely unresolved Inconclusive through the existing bounded independent retry, never forcing Match', async () => {
    expectedModelCalls = 2;
    responses = [{ ...MATCH, finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'medium',
      rationale: 'Actual product identity and contents remain unreadable in the available images. BBCE authentication and Wax naming cannot resolve missing identity evidence.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'unresolved' } }];
    const { packet, row } = await route();
    assertTitlePoints(packet, row);
    expect(candidateVisualFinalDecision(row), diagnostics(packet, row)).toBe('inconclusive');
    expect(row.visualExecution).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts).toMatchObject([
      { stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' },
    ]);
    expect(row.visualExecution.identity).toMatchObject({ origin: 'visual', finalDecision: 'inconclusive', decidingAttemptOrdinal: 2 });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(packet.visualMatchMetrics?.count ?? 0).toBe(0);
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it.each(['authenticationCompany', 'gradingCompany', 'certificationCompany'])('preserves independent actual PSA in provider %s despite title (BBCE)', async field => {
    provider.itemDetails[field] = 'PSA';
    const { packet, row } = await route();
    assertHardHeld(packet, row);
    expect(originalProvider(packet).itemDetails[field]).toBe('PSA');
  });

  it.each([
    ['actual numeric grade', (item: Row) => { item.itemDetails.grade = '10'; }],
    ['numericGrade alias', (item: Row) => { item.itemDetails.numericGrade = '9'; }],
    ['numeric provider aspect', (item: Row) => { item.localizedAspects.push({ name: 'Grade', value: '10' }); }],
    ['PSA10 title', (item: Row) => { item.title += ' PSA10'; }],
    ['explicit Graded title', (item: Row) => { item.title += ' Graded'; }],
    ['opposing primary graded alias', (item: Row) => { item.itemDetails.graded = 'Yes'; }],
    ['opposing localized Graded Yes', (item: Row) => { item.localizedAspects.push({ name: 'Graded', value: 'Yes' }); }],
    ['opposing nested gradingStatus', (item: Row) => { item.itemDetails.gradingStatus = 'Graded'; }],
  ] as const)('independently holds %s without replacing original candidate No', async (_name, change) => {
    change(provider);
    const { packet, row } = await route();
    assertHardHeld(packet, row);
    expect(originalProvider(packet).itemDetails.isGraded).toBe('No');
  });

  it.each(['PSA', 'iCert', 'Example Independent Authenticator'])('retains explicit non-BBCE target company conflict %s', async company => {
    expectBbceOnlyInstructions = false;
    const { packet, row } = await route(targetWithDetails({ authenticationCompany: company }));
    assertHardHeld(packet, row);
  });

  it.each(['', 'Unknown', undefined])('does not invent a missing/unknown target BBCE company %s from Wax or an unqualified target title', async company => {
    expectBbceOnlyInstructions = false;
    const target = { ...targetWithDetails({ authenticationCompany: company }), title: '1987 Topps Baseball Wax Box' };
    const { packet, row } = await route(target);
    assertHardHeld(packet, row);
    expect(bare(comparison(row, 'authenticationCompany')?.targetValue)).not.toBe('BBCE');
  });

  it.each(['', '(Unknown)', '(not BBCE)', '(BBCE?)', 'maybe (BBCE)',
    'not BBCE authenticated (BBCE)', '(BBCE) unauthenticated'])
  ('does not infer candidate certification or paired sealing from unsupported parenthetical claim %s', async claim => {
    provider.title = `1987 Topps Baseball Wax Box ${claim}`.trim();
    // Wax now independently contributes 15 points. Preserve the existing 55
    // review threshold: unsupported certification is not a new dispatch gate.
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'The actual candidate image establishes independently different product identity and contents. Unsupported BBCE packaging wording cannot supply certification or a Match.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    expectedModelCalls = row.visualExecution.attempts.length;
    expect(expectedModelCalls).toBeLessThanOrEqual(1);
    const debug = diagnostics(packet, row);
    expect.soft(bare(comparison(row, 'productType')?.titleDerivedValue).toLowerCase(), debug).toBe('wax');
    expect.soft(comparison(row, 'productType')?.rankingContribution, debug).toMatchObject({ potentialPoints: 15, awardedPoints: 15 });
    if (expectedModelCalls) {
      expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true });
      expect(candidateVisualFinalDecision(row), debug).toBe('no_match');
    } else expect(row.visualExecution, debug).toMatchObject({ state: 'not_dispatched', selectedForReview: false });
    expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: false, basis: 'held' });
    const company = comparison(row, 'authenticationCompany');
    expect(bare(company?.candidateValue), debug).not.toBe('BBCE');
    expect(bare(company?.titleDerivedValue), debug).not.toBe('BBCE');
    expect(company?.rankingContribution?.awardedPoints, debug).toBe(0);
    const seal = assessSportsCardCertificationSeal(packet.visualReviewTargetMetadata, originalProvider(packet));
    expect(seal, debug).toMatchObject({ pairedCertified: false, derived: false, targetState: 'no', candidateState: null });
    expect(seal.candidateCompany).toBeUndefined();
    expect(bare(comparison(row, 'isGraded')?.titleDerivedValue)).toBe('Unknown');
    expect(bare(comparison(row, 'factorySealed')?.candidateValue)).not.toBe('Yes');
    expect(bare(comparison(row, 'fromASealedCase')?.candidateValue)).not.toBe('Yes');
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('keeps a meaningful provider Product Type as a soft difference despite independent Wax title evidence', async () => {
    expectedModelCalls = 1;
    provider.itemDetails.productType = 'Hobby';
    const { packet, row } = await route();
    expect(comparison(row, 'productType')).toMatchObject({ candidateValue: 'Hobby', status: 'soft_difference',
      titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 0 } });
    expect(row.metadataScoreAwards.filter((award: Row) => award.field === 'productType')).toEqual([]);
    expect(candidateVisualFinalDecision(row)).toBe('match');
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(originalProvider(packet).itemDetails.productType).toBe('Hobby');
    expect(assertAuditAndRender(packet)).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('does not let Wax-only title naming create grading, certification, sealing or FASC evidence', async () => {
    provider.title = '1987 Topps Baseball Wax Box';
    delete provider.itemDetails.isGraded;
    provider.localizedAspects = provider.localizedAspects.filter((aspect: Row) => aspect.name !== 'Is Graded');
    responses = [{ ...MATCH, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'Actual candidate image evidence establishes independently different identity and contents. Wax naming cannot supply grading, certification, a seal, FASC or a Match.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false, boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route();
    expectedModelCalls = row.visualExecution.attempts.length;
    expect(expectedModelCalls).toBeLessThanOrEqual(1);
    const debug = diagnostics(packet, row);
    expect.soft(comparison(row, 'productType')?.rankingContribution, debug).toMatchObject({ potentialPoints: 15, awardedPoints: 15, sources: ['title'] });
    expect(comparison(row, 'isGraded')).toMatchObject({ targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown' });
    for (const field of ['authenticationCompany', 'factorySealed', 'fromASealedCase']) {
      expect(bare(comparison(row, field)?.candidateValue), `${field}: ${debug}`).not.toMatch(/^(?:Yes|BBCE)$/i);
      expect(bare(comparison(row, field)?.titleDerivedValue), `${field}: ${debug}`).not.toMatch(/^(?:Yes|BBCE)$/i);
    }
    expect(assessSportsCardCertificationSeal(packet.visualReviewTargetMetadata, originalProvider(packet))).toMatchObject({ pairedCertified: false, derived: false });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });
});

describe('exact USD 270 eBay Active 1990 Fleer Basketball Wax Box #900 through route, JSON, ledger, audit and SSR', () => {
  const fleerTitle = '1990 FLEER Basketball Wax Box Jordan 36 Sealed Packs #900';
  const fleerDetails = { isGraded: 'Unknown', productFormat: 'Box', productType: 'Wax',
    manufacturer: 'Fleer', year: '1990', sport: 'Basketball' };
  const fleerTarget = (changes: Row = {}) => ({ ...targetWithDetails(), title: '1990 Fleer Basketball Wax Box',
    itemDetails: JSON.stringify({ ...fleerDetails, ...changes }) });
  const fleerMatch = { ...MATCH,
    rationale: 'The controlled images establish the same 1990 Fleer Basketball wax box and compatible 36-pack contents. The seller suffix #900 is not evidence of an individual card. Neither image establishes a numerical grade or a grading slab. No BBCE authentication or FASC claim is required or inferred.' };

  beforeEach(() => {
    expectBbceOnlyInstructions = false;
    provider = { ...structuredClone(PROVIDER), title: fleerTitle,
      price: { value: '270.00', currency: 'USD' },
      itemDetails: { isGraded: 'No', year: '1990', manufacturer: 'Fleer' },
      localizedAspects: [{ name: 'Year', value: '1990' }, { name: 'Manufacturer', value: 'Fleer' },
        { name: 'Sport', value: 'Basketball' }, { name: 'Is Graded', value: 'No' }],
      description: '<p>1990 Fleer Basketball wax box, 36 sealed packs.</p>' };
    responses = [structuredClone(fleerMatch)];
  });

  function assertFleerEvidence(packet: Row, row: Row) {
    const debug = diagnostics(packet, row);
    expect(row.title, debug).toBe(provider.title);
    expect(row.comparisonTargetTitle).toBe('1990 Fleer Basketball Wax Box');
    const original = originalProvider(packet);
    for (const field of ['title', 'itemDetails', 'localizedAspects', 'description', 'image', 'itemId', 'itemWebUrl', 'buyingOptions']) {
      expect(original[field], `Original provider ${field} must survive without rewriting`).toEqual(provider[field]);
    }
    expect(Number(typeof row.price === 'object' ? row.price.value : row.price)).toBe(270);
    expect(row.currency).toBe('USD');
    expect(row.completed).not.toBe(true);
    const normalized = [...(packet.visualFilter?.listings ?? []), ...(packet.visualFilter?.contextListings ?? []),
      ...(packet.preVisionFilter?.excludedListings ?? []), ...(packet.listings ?? [])]
      .find((item: Row) => item.marketplaceCandidate)?.marketplaceCandidate;
    expect(normalized, debug).toMatchObject({ title: provider.title, price: 270, currency: 'USD',
      priceBasis: 'asking', saleStatus: 'active' });
  }

  it('dispatches the exact #900 box to the actual controlled Match and admits only Current Market Context without a hard exclusion', async () => {
    expectedModelCalls = 1;
    const { packet, row, target } = await route(fleerTarget());
    const debug = diagnostics(packet, row);
    expect(row.metadataMatchScore, debug).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
    expect(row.preVisionExclusionReasons ?? [], debug).toEqual([]);
    expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts, debug).toMatchObject([{ stage: 'initial', outcome: 'usable_review' }]);
    expect(row.visualExecution.identity, debug).toMatchObject({ origin: 'visual', finalDecision: 'match', decidingAttemptOrdinal: 1 });
    expect(candidateVisualFinalDecision(row), debug).toBe('match');
    expect(row.visualReviewStatus).toBe('match');
    expect(row.visualEvidence).toMatchObject(AUTHENTICATION_EVIDENCE);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(currentMarketContextGradingHold(row), debug).toBeNull();
    expect(currentMarketContextAdmission(row), debug).toEqual({ eligible: true, basis: 'visual_match' });
    expect(candidateFinalDecision(row).label, debug).toBe('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(comparison(row, 'productType'), debug).toMatchObject({ candidateValue: 'Wax', status: 'match',
      rankingContribution: { potentialPoints: 15, awardedPoints: 15, sources: ['title'] } });
    expect(comparison(row, 'productFormat'), debug).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'box (detected in title)',
      rankingContribution: { potentialPoints: 20, awardedPoints: 20, sources: ['title'] } });
    expect(comparison(row, 'isGraded')).toMatchObject({ targetValue: 'Unknown', candidateValue: 'No' });
    const details = JSON.parse(target.itemDetails);
    expect(details).toEqual(fleerDetails);
    for (const field of ['authenticationCompany', 'certificationCompany', 'gradingCompany', 'fromASealedCase']) {
      expect(details).not.toHaveProperty(field);
      expect(originalProvider(packet).itemDetails).not.toHaveProperty(field);
    }
    expect(assessSportsCardCertificationSeal(packet.visualReviewTargetMetadata, originalProvider(packet)))
      .toMatchObject({ pairedCertified: false, derived: false, targetCompany: undefined, candidateCompany: undefined });
    for (const field of ['authenticationCompany', 'fromASealedCase']) {
      expect(bare(comparison(row, field)?.candidateValue)).not.toMatch(/^(?:BBCE|Yes)$/i);
      expect(bare(comparison(row, field)?.titleDerivedValue)).not.toMatch(/^(?:BBCE|Yes)$/i);
    }
    assertFleerEvidence(packet, row);
    const html = assertAuditAndRender(packet);
    expect(html).toContain(fleerTitle);
    expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
    expect(html).not.toContain('NOT USED — HARD EXCLUSION');
    expect(packet.visualMatchMetrics).toMatchObject({ count: 1, avg: 270, median: 270 });
  });

  it('keeps an actual controlled No Match held despite the affirmative #900 wax-box title', async () => {
    expectedModelCalls = 1;
    responses = [{ ...fleerMatch, finalDecision: 'no_match', verdict: 'mismatch',
      rationale: 'The controlled candidate image establishes different product identity and contents; the wax-box title and #900 do not override that evidence.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false,
        boxIdentityAssessment: 'different_identity_or_contents' } }];
    const { packet, row } = await route(fleerTarget());
    const debug = diagnostics(packet, row);
    expect(row.preVisionExclusionReasons ?? [], debug).toEqual([]);
    expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true });
    expect(row.visualExecution.identity, debug).toMatchObject({ origin: 'visual', finalDecision: 'no_match', decidingAttemptOrdinal: 1 });
    expect(candidateVisualFinalDecision(row), debug).toBe('no_match');
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(packet.visualMatchMetrics?.count ?? 0).toBe(0);
    assertFleerEvidence(packet, row);
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it('keeps actual unresolved #900 product identity held after the existing bounded independent retry', async () => {
    expectedModelCalls = 2;
    responses = [{ ...fleerMatch, finalDecision: 'inconclusive', verdict: 'unreadable', confidence: 'medium',
      rationale: 'The controlled images do not resolve product identity or contents. A wax-box title and #900 cannot supply missing visual evidence.',
      visualEvidence: { ...AUTHENTICATION_EVIDENCE, identityMatches: false, artworkMatches: false,
        boxIdentityAssessment: 'unresolved' } }];
    const { packet, row } = await route(fleerTarget());
    const debug = diagnostics(packet, row);
    expect(row.preVisionExclusionReasons ?? [], debug).toEqual([]);
    expect(row.visualExecution, debug).toMatchObject({ state: 'completed', selectedForReview: true, hardExclusion: false });
    expect(row.visualExecution.attempts, debug).toMatchObject([
      { stage: 'initial', outcome: 'usable_review' }, { stage: 'high_resolution_retry', outcome: 'usable_review' },
    ]);
    expect(row.visualExecution.identity, debug).toMatchObject({ origin: 'visual', finalDecision: 'inconclusive', decidingAttemptOrdinal: 2 });
    expect(candidateVisualFinalDecision(row), debug).toBe('inconclusive');
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(packet.visualMatchMetrics?.count ?? 0).toBe(0);
    assertFleerEvidence(packet, row);
    expect(assertAuditAndRender(packet)).not.toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
  });

  it.each([
    ['single card despite a box mention', '1990 Fleer Basketball Michael Jordan Single Card #900 from Wax Box'],
    ['individual card despite a box mention', '1990 Fleer Basketball Michael Jordan Individual Card #900 Wax Box'],
    ['loose card despite a box mention', '1990 Fleer Basketball Michael Jordan Loose Card #900 Wax Box'],
    ['numeric PSA grade despite a wax-box phrase', `${fleerTitle} PSA 10`],
    ['complete set despite a wax-box phrase', `${fleerTitle} Complete Set`],
    ['partial set despite a wax-box phrase', `${fleerTitle} Partial Set`],
    ['team set despite a wax-box phrase', `${fleerTitle} Team Set`],
    ['lot despite a wax-box phrase', `${fleerTitle} Lot`],
    ['collection despite a wax-box phrase', `${fleerTitle} Collection`],
    ['bare numbered card without candidate product evidence', '1990 Fleer Basketball Michael Jordan #900'],
    ['numbered card from a box, not an actual box offer', '1990 Fleer Basketball Michael Jordan #900 from Wax Box'],
    ['numbered card with only an arbitrary box reference', '1990 Fleer Basketball Michael Jordan #900 (Wax Box pictured for reference)'],
    ['numbered card from a specifically named box', '1990 Fleer Basketball Michael Jordan #900 from a 1990 Fleer wax box'],
    ['negated coordinated box or pack', '1990 Fleer Basketball Michael Jordan #900 not a box or pack'],
    ['packaging-only box offer', '1990 Fleer Basketball Wax Box Packaging Only #900'],
    ['wrapper-only box offer', '1990 Fleer Basketball Wax Box Wrapper Only #900'],
  ])('retains the genuine %s hard hold independently of image comparison', async (_name, title) => {
    provider.title = title;
    const { packet, row } = await route(fleerTarget());
    assertHardHeld(packet, row);
    expect(originalProvider(packet).title).toBe(title);
    expect(packet.visualMatchMetrics?.count ?? 0).toBe(0);
  });

  it('does not borrow target or structured Box evidence to reinterpret a bare numbered candidate card', async () => {
    provider.title = '1990 Fleer Basketball Michael Jordan #900';
    provider.itemDetails.productFormat = 'Box';
    provider.itemDetails.productType = 'Wax';
    const { packet, row } = await route(fleerTarget());
    assertHardHeld(packet, row);
    expect(originalProvider(packet).itemDetails.productFormat).toBe('Box');
  });

  it('preserves a candidate BBCE-versus-non-BBCE-target hard hold even with affirmative #900 box evidence', async () => {
    provider.title = `${fleerTitle} (BBCE)`;
    const { packet, row } = await route(fleerTarget());
    assertHardHeld(packet, row);
    expect(originalProvider(packet).title).toBe(`${fleerTitle} (BBCE)`);
    expect(bare(comparison(row, 'authenticationCompany')?.targetValue)).not.toBe('BBCE');
  });

  it('preserves explicit opposing authentication companies on the #900 box after image comparison', async () => {
    provider.itemDetails.authenticationCompany = 'iCert';
    expectBbceOnlyInstructions = true;
    const { packet, row } = await route(fleerTarget({ authenticationCompany: 'BBCE' }));
    assertHardHeld(packet, row);
    expect(originalProvider(packet).itemDetails.authenticationCompany).toBe('iCert');
  });
});

describe('parenthesized bare BBCE is not a new global company/grade inference', () => {
  it.each([
    ['sports single card', 'sports_cards', 'single_card', 'Card', '1987 Topps Baseball Card (BBCE)'],
    ['sports set', 'sports_cards', 'set', 'Set', '1987 Topps Baseball Set (BBCE)'],
    ['non-sports unopened box', 'pokemon', 'unopened_product', 'Box', '1987 Pokemon Wax Box (BBCE)'],
    ['non-sports collectible box', 'comics', 'single_comic', 'Box', '1987 Comics Box (BBCE)'],
  ] as const)('does not extend parenthesized bare BBCE certification to %s', (_name, category, itemType, productFormat, title) => {
    // Keep these focused scope checks in the same offline suite: the real-route
    // cases above verify all transport layers; the generic parser must not gain
    // an unconditional bare-(BBCE) rule for other item categories/forms.
    expect(titleCertificationCompany(title)).toBe('');
    expect(titleCertificationCompany(title, { category, itemType, productFormat })).toBe('');
    const state = determineExplicitGradingState({}, { category, itemType, productFormat, title });
    expect(state.state).toBe('unknown');
    expect(state.observations.some(observation => observation.kind === 'grader' && observation.value === 'BBCE')).toBe(false);
    const metadata = `title=${title}; category=${category}; itemType=${itemType}; fullItemDetails=${JSON.stringify({ productFormat, authenticationCompany: 'BBCE', factorySealed: 'No' })}`;
    const seal = assessSportsCardCertificationSeal(metadata, { title });
    expect(seal.pairedCertified).toBe(false);
    expect(seal.derived).toBe(false);
    expect(seal.candidateCompany).toBeUndefined();
  });

  it('preserves existing globally contextual BBCE Certified company evidence outside the new box-only parenthetical rule', () => {
    expect(titleCertificationCompany('1987 Topps Baseball Card BBCE Certified')).toBe('BBCE');
    expect(titleCertificationCompany('1987 Comics Box BBCE Certified')).toBe('BBCE');
    expect(determineExplicitGradingState({}, { category: 'comics', itemType: 'single_comic', title: '1987 Comics Box BBCE Certified' }).state).toBe('graded');
  });
});
