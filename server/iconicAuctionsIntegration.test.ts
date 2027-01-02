import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { getEligibleTestAiSources, TEST_AI_SOURCE_APPLICABILITY } from '../shared/testAiSourceApplicability';
import { getSandboxSpecialistSource, isSandboxSpecialistSourceApplicable, SANDBOX_SPECIALIST_SOURCES } from '../shared/sandboxSpecialistSources';
import { PERMISSION_PENDING_MARKET_SOURCES } from '../shared/permissionPendingMarketSources';
import { isSandboxSiteBlockedSource } from '../shared/sandboxBlockedSources';
import { isTestAiSourceExcludedForCategory } from '../shared/testAiRetiredSources';
import { COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isCollectionLotItemType, isCoinSetTarget } from '../shared/testAiItemType';
import { mapNamedSourceEconomics } from './testAiSourceEconomics';
import { normalizeAnalysisMarketSale, normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { buildMarketplaceSearchDefinition, buildMercariPokemonIdentityFallback } from '../shared/marketplaceSearchDefinition';
import { buildMoviesGoldinSearchDefinition } from '../shared/moviesGoldinSearchDefinition';
import { sourceRetrievalRows } from '../shared/testAiSourceDisplay';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

const boundary = vi.hoisted(() => ({
  iconic: vi.fn(), db: vi.fn(() => { throw new Error('Iconic integration forbids database access'); }),
  llm: vi.fn(() => { throw new Error('Autographs must not invoke visual models'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'iconic-integration-synthetic-signing-key', appId: 'iconic-test' } }));
vi.mock('./db', () => ({ getDb: boundary.db, requireDb: boundary.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: boundary.llm }));
vi.mock('./iconicAuctionsMarketData', () => ({
  lookupIconicAuctions: boundary.iconic,
  ICONIC_ARCHIVE_URL: 'https://www.iconicauctions.com/auctionresults.aspx', ICONIC_MAX_RECORDS: 12,
}));
import { testAIRouter } from './testAIRouter';

const KEY = 'iconic-integration-synthetic-signing-key';
const NOW = new Date('2027-01-01T18:00:00Z');
const target = { title: 'Marlon Brando Signed Photograph', category: 'autographs', itemType: 'signed_item',
  certificationCompany: 'JSA', itemDetails: JSON.stringify({ signer: 'Marlon Brando', signedItemType: 'Photograph', authenticationIncluded: 'Yes', authenticationCompany: 'JSA' }) };
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function row(patch: Record<string, unknown> = {}) {
  return { sourceId: 'iconic_auctions', provider: 'Iconic Auctions', title: 'Marlon Brando Signed Photograph JSA LOA',
    description: 'An original photograph signed by Marlon Brando, authenticated by JSA with a full LOA.',
    itemDetails: { authenticationCompany: 'JSA', authenticationIncluded: 'Yes' },
    lotId: '69672', auctionName: 'Archive auction', url: 'https://www.iconicauctions.com/Marlon_Brando_Signed_Photograph-LOT69672.aspx',
    imageUrl: null, completed: true, saleStatus: 'completed', price: 6377.55, currency: 'USD', date: '2026-12-17T00:00:00Z',
    grade: null, certificationCompany: 'JSA', priceBasis: 'closed', buyerPremiumIncluded: true,
    winningBid: null, buyerPremiumPercentage: null, identityMatched: true, matchedTokens: [],
    exclusionReason: null, valuationEligible: false, ...patch };
}
function response(rows: any[]) {
  return { source: 'iconic_auctions', label: 'Iconic Auctions', status: 'success', searchContract: 'automatic_title_search',
    query: 'Marlon Brando signed photograph', plannedFallbackQueries: ['Marlon Brando'], executedQueries: ['Marlon Brando signed photograph'],
    retrievalCoverage: [{ query: 'Marlon Brando signed photograph', executed: true, status: 'success', outcome: 'results', received: rows.length, httpStatus: 200 }],
    sales: [], context: rows, messages: ['Experimental archive retrieval'], recordCap: 12,
    requestUrl: 'https://www.iconicauctions.com/auctionresults.aspx' };
}
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any, req: {} as any, res: {} as any });
const page = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
function ui(withIconic = true) {
  const file = ts.createSourceFile('TestAI.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(['PERMISSION_PENDING_SOURCE_REGISTRY', 'DATA_SOURCES', 'SOURCE_GROUPS', 'SOURCE_TEST_RESULTS',
    'SOURCE_COVERAGE_CONFIRMED_MATCHES', 'SOURCE_COVERAGE_CATEGORY_ORDER', 'SOURCE_COVERAGE_EXCLUDED_PENDING_SOURCE_IDS',
    'normalizeCoverageCategory', 'formatCoverageCategory', 'SourceSelector', 'SourceCoverageTracker', 'queryTraceStrings', 'QueryTrace']);
  const declarations = file.statements.filter(statement => ts.isFunctionDeclaration(statement)
    ? !!statement.name && wanted.has(statement.name.text)
    : ts.isVariableStatement(statement) && statement.declarationList.declarations.some(d => ts.isIdentifier(d.name) && wanted.has(d.name.text)));
  const dependencies = { React, PERMISSION_PENDING_MARKET_SOURCES,
    SANDBOX_SPECIALIST_SOURCES: withIconic ? SANDBOX_SPECIALIST_SOURCES : SANDBOX_SPECIALIST_SOURCES.filter(s => s.id !== 'iconic_auctions'),
    TEST_AI_SOURCE_APPLICABILITY: withIconic ? TEST_AI_SOURCE_APPLICABILITY : TEST_AI_SOURCE_APPLICABILITY.filter(s => s.sourceId !== 'iconic_auctions'),
    isSandboxSiteBlockedSource, getEligibleTestAiSources, isCollectionLotItemType, isCoinSetTarget,
    COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isTestAiSourceExcludedForCategory,
    buildMarketplaceSearchDefinition, buildMercariPokemonIdentityFallback, buildMoviesGoldinSearchDefinition, sourceRetrievalRows };
  const javascript = ts.transpileModule(declarations.map(s => s.getText(file).replace(/^export /, '')).join('\n') + '\nreturn {SourceSelector,SourceCoverageTracker,SOURCE_COVERAGE_CONFIRMED_MATCHES,QueryTrace};',
    { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies));
}
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); boundary.iconic.mockResolvedValue(response([row()])); });
afterEach(() => { expect(boundary.db).not.toHaveBeenCalled(); expect(boundary.llm).not.toHaveBeenCalled(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Iconic Autographs-only source integration', () => {
  it('registers the experimental automatic source once and keeps RR disabled', () => {
    expect(getSandboxSpecialistSource('iconic_auctions')).toMatchObject({ label: 'Iconic Auctions', categories: ['autographs'], searchContract: 'automatic_title_search' });
    expect(TEST_AI_SOURCE_APPLICABILITY.filter(s => s.sourceId === 'iconic_auctions')).toHaveLength(1);
    expect(isSandboxSiteBlockedSource('rr_auction')).toBe(true);
    expect(getEligibleTestAiSources({ category: 'AUTOGRAPHS', hasTitle: true }).map(s => s.sourceId)).toContain('iconic_auctions');
  });
  it.each(['comics', 'movies', 'sports_cards', 'pokemon', 'music', 'coins'])('does not acquire Iconic for %s through the real RPC', async category => {
    expect(isSandboxSpecialistSourceApplicable('iconic_auctions', category)).toBe(false);
    const result = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any, category });
    expect(result.status).toBe('not_applicable'); expect(boundary.iconic).not.toHaveBeenCalled();
  });
  it('rejects ordinary users before acquiring any archive records', async () => {
    await expect(caller('user').getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(boundary.iconic).not.toHaveBeenCalled();
  });
  it('uses real native signer/object scoring without a visual decision and seals exact premium-inclusive cents', async () => {
    const result = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any });
    expect(boundary.iconic).toHaveBeenCalledOnce(); expect(result.sales).toHaveLength(1);
    const sale: any = wire(result.sales[0]);
    expect(sale.metadataMatchScore).toBeGreaterThanOrEqual(70); expect(sale.price).toBe(6377.55);
    expect(sale.visualRequirement).toBe('not_required_autograph_market_context'); expect(sale.visualExecution?.state).not.toBe('completed');
    expect(sale.visualReviewFinalDecision).toBeUndefined(); expect(sale.buyerPremium).toBe('included');
    expect(sale.sourceId).toBe('iconic_auctions');
    const verified = verifyCanonicalObservation(sale, { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true);
    if (!verified.verified) throw new Error('Expected a verified native Iconic observation');
    expect(verified.provenance?.adapterId).toBe('iconic_auctions');
    expect(verified.sale.price).toBe(6377.55);
    const normalized = normalizeAnalysisMarketSale(sale, NOW, { signingKey: KEY, target, category: 'autographs' });
    expect(normalized.valuationEligible).toBe(true);
    expect(result.executedQueries).toEqual(['Marlon Brando signed photograph']);
  });
  it('uses actual archive and exact-lot fixture parsing through native admission and canonical sealing', async () => {
    const adapter = await vi.importActual<typeof import('./iconicAuctionsMarketData')>('./iconicAuctionsMarketData');
    adapter.resetIconicAuctionsCacheForTests();
    const fixture = (name: string) => readFileSync(new URL(`./fixtures/iconic-auctions/${name}`, import.meta.url), 'utf8');
    const archived = adapter.parseIconicArchiveHtml(fixture('marlon-brando-search.html'), 'Marlon Brando').rows.find(r => r.lotId === '69672')!;
    const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const oneRow = `<span id="ResultsInfoLabel">Showing top 1 of 1 results</span><table id="SearchGrid"><tr><td>AuctionName</td><td>LotNumber</td><td>Title</td><td>MinBid</td><td>FinalPrice</td><td>Status</td></tr><tr><td>${escape(archived.auctionName)}</td><td>${archived.lotNumber}</td><td><a href="${escape(archived.url)}">${escape(archived.title)}</a></td><td>$100</td><td>$6,378</td><td>OVER</td></tr></table>`;
    const pages = [fixture('archive-landing.html'), oneRow, fixture('lot-1.html')];
    const fetcher = vi.fn(async () => new Response(pages.shift() ?? 'Unexpected request', { headers: { 'content-type': 'text/html' } }));
    vi.stubGlobal('fetch', fetcher);
    boundary.iconic.mockImplementation(adapter.lookupIconicAuctions);
    const result = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any });
    expect(result.status, JSON.stringify(result.retrievalCoverage)).toBe('success');
    expect(fetcher).toHaveBeenCalledTimes(3); expect(result.sales).toHaveLength(1);
    const sale: any = wire(result.sales[0]);
    expect(sale.price).toBe(6377.55); expect(sale.date).toBe('2017-12-17T00:00:00.000Z');
    expect(sale.priceBasis).toBe('closed'); expect(sale.buyerPremium).toBe('included');
    expect(verifyCanonicalObservation(sale, { signingKey: KEY, now: NOW }).verified).toBe(true);
    expect(normalizeAnalysisMarketSale(sale, NOW, { signingKey: KEY, target, category: 'autographs' }).valuationEligible).toBe(false);
    adapter.resetIconicAuctionsCacheForTests();
  }, 15_000);
  it.each([
    { title: 'Al Pacino Signed Photograph JSA LOA' },
    { title: 'Marlon Brando Signed Baseball JSA LOA' },
    { title: 'Marlon Brando Printed Signature Photograph JSA LOA' },
    { completed: false, saleStatus: 'unknown', date: null },
    { priceBasis: 'unknown', buyerPremiumIncluded: null },
    { date: null }, { date: '2028-01-01' }, { currency: null },
  ])('retains independent identity/economic holds instead of treating an archive hit as a Match: %j', async patch => {
    boundary.iconic.mockResolvedValue(response([row(patch)]));
    const result = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any });
    expect(result.sales).toEqual([]); expect(result.context).toHaveLength(1);
    expect(result.context[0].valuationEligible).toBe(false);
  });
  it('preserves the 365-day current-price boundary on canonically signed older records', async () => {
    boundary.iconic.mockResolvedValue(response([row({ date: '2017-12-17T00:00:00Z' })]));
    const result = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any });
    const record: any = [...result.sales, ...result.context][0];
    const normalized = normalizeAnalysisMarketSale(wire(record), NOW, { signingKey: KEY, target, category: 'autographs' });
    expect(normalized.valuationEligible).toBe(false); expect(normalized.sale.price).toBe(6377.55);
  });
  it('admits Signed Slip as Paper at seventy points but keeps the exact 2013 sale historical through final audit', async () => {
    const paperTarget = { ...target, title: 'Marlon Brando Signed Paper', certificationCompany: 'East Coast Authenticators',
      itemDetails: JSON.stringify({ signer: 'Marlon Brando', signedItemType: 'Paper', autographCategory: 'Entertainment', authenticationIncluded: 'Yes', authenticationCompany: 'East Coast Authenticators', inscription: 'No', quantity: 1 }) };
    boundary.iconic.mockResolvedValue(response([row({ title: 'Marlon Brando Signed Slip (PSA/DNA Encapsulated)', lotId: '31525',
      url: 'https://www.iconicauctions.com/Marlon_Brando_Signed_Slip__PSA_DNA_Encapsulated_-LOT31525.aspx',
      itemDetails: { signedItemType: 'Paper', authenticationCompany: 'PSA/DNA', authenticationIncluded: 'Yes' },
      description: 'Marlon Brando signed a 1 x 2 inch slip, authenticated and encapsulated by PSA/DNA.',
      certificationCompany: 'PSA/DNA', price: 711.73, date: '2013-10-27T00:00:00.000Z' })]));
    const result = await caller().getSpecialistMarketplaceData({ ...paperTarget, sourceId: 'iconic_auctions' as any });
    expect(result.sales).toHaveLength(1);
    const sale: any = wire(result.sales[0]);
    expect(sale.metadataMatchScore).toBe(70);
    expect(sale.metadataFieldComparisons.find((r: any) => r.fieldKey === 'signedItemType')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 25 } });
    expect(verifyCanonicalObservation(sale, { now: NOW, signingKey: KEY }).verified).toBe(true);
    const normalized = normalizeAnalysisMarketSale(sale, NOW, { signingKey: KEY, target: paperTarget, category: 'autographs' });
    expect(normalized.sale.recency).toBe('historical'); expect(normalized.valuationEligible).toBe(false);
    expect(normalized.sale.price).toBe(711.73);
    const audited = await caller().auditItemValuation({ item: paperTarget, sales: [sale] });
    expect(audited.snapshot.profile).toMatchObject({ primaryValue: null, currentWindowSaleCount: 0 });
    expect(audited.snapshot.profile.comparables[0].price).toBe(711.73);
  });
  it('preserves an exact lot cap diagnostic through native RPC and the actual master card without an invented sale price', async () => {
    const diagnostic = { lotId: '31525', executed: false, status: 'skipped', outcome: 'detail_cap', httpStatus: null };
    boundary.iconic.mockResolvedValue(response([row({ title: 'Marlon Brando Signed Slip (PSA/DNA Encapsulated)', lotId: '31525',
      price: null, currency: null, completed: false, date: null, saleStatus: 'unknown', priceBasis: 'unknown',
      buyerPremiumIncluded: null, archivePrice: 712, iconicDetailDiagnostic: diagnostic })]));
    const paperTarget = { ...target, itemDetails: JSON.stringify({ signer: 'Marlon Brando', signedItemType: 'Paper', authenticationIncluded: 'Yes' }) };
    const result = await caller().getSpecialistMarketplaceData({ ...paperTarget, sourceId: 'iconic_auctions' as any });
    expect(result.sales).toEqual([]);
    const retained: any = result.context[0];
    expect(retained.iconicDetailDiagnostic).toEqual(diagnostic);
    expect(retained.price).toBeNull(); expect(retained.completed).toBe(false);
    const html = renderToStaticMarkup(React.createElement(TestAiCandidateMasterList, { listings: [retained], sourceLabel: 'Iconic Auctions', reconciled: true }));
    expect(html).toContain('Detail not fetched—cap reached'); expect(html).not.toContain('USD 712');
  });
  it.each([
    { date: '2026-12-17T00:00:00Z', current: 1, primary: Math.round(6377.55) },
    { date: '2017-12-17T00:00:00Z', current: 0, primary: null },
  ])('passes signed JSON through the actual Item A audit without turning historical prices into current valuation: %j', async ({ date, current, primary }) => {
    boundary.iconic.mockResolvedValue(response([row({ date })]));
    const acquired = await caller().getSpecialistMarketplaceData({ ...target, sourceId: 'iconic_auctions' as any });
    const records: any[] = wire([...acquired.sales, ...acquired.context]);
    const audited = await caller().auditItemValuation({ item: target, sales: records });
    expect(audited.snapshot.profile).toMatchObject({ primaryValue: primary, currentWindowSaleCount: current });
    expect(audited.snapshot.profile.comparables[0].price).toBe(6377.55);
    if (!current) expect(normalizeAnalysisMarketSales(records, NOW, { signingKey: KEY, target, category: 'autographs' })[0].recency).toBe('historical');
  });
  it.each(['fallback', 'error', 'partial'] as const)('renders only actual Iconic search receipts and its own reported fallback plan: %s', kind => {
    const data: any = response([]);
    if (kind === 'fallback') {
      data.executedQueries.push('Marlon Brando');
      data.retrievalCoverage[0].outcome = 'empty';
      data.retrievalCoverage.push({ query: 'Marlon Brando', executed: true, status: 'success', outcome: 'results', received: 2, httpStatus: 200 });
    } else if (kind === 'error') Object.assign(data.retrievalCoverage[0], { status: 'error', outcome: 'error', httpStatus: 403 });
    else Object.assign(data.retrievalCoverage[0], { outcome: 'results', received: 100, total: 473, partial: true });
    const html = renderToStaticMarkup(React.createElement(ui().QueryTrace, { item: target, sources: [{ id: 'iconic_auctions', label: 'Iconic Auctions', data }] }));
    expect(html).toContain('Iconic Auctions');
    expect(html).toMatch(/Primary:<\/span> Marlon Brando signed photograph/);
    expect(html).toContain('1. Marlon Brando');
    expect(html).toContain(kind === 'fallback' ? '2 executed' : '1 executed');
    const executed = html.split('Actually executed:')[1];
    expect(executed).toContain('1. Marlon Brando signed photograph');
    if (kind === 'fallback') expect(executed).toContain('2. Marlon Brando');
    else expect(executed).not.toContain('2. Marlon Brando');
  });
  it('renders the actual selectable Iconic source on both sides but never as confirmed Matching', () => {
    const app = ui();
    for (const side of ['left', 'right']) {
      const html = renderToStaticMarkup(React.createElement(app.SourceSelector, { enabled: new Set(['iconic_auctions']), onChange: () => {}, side, item: target }));
      expect(html).toContain('Iconic Auctions'); expect(html).toContain('Iconic Auctions — applicable to loaded item');
      expect(html).not.toContain('Iconic Auctions — applicable to loaded item — confirmed match');
      expect(html.match(/<button[^>]*aria-label="Iconic Auctions[^>]*>/)?.[0]).not.toMatch(/\sdisabled(?:=|\s|>)/);
    }
    expect(app.SOURCE_COVERAGE_CONFIRMED_MATCHES.has('autographs:iconic_auctions')).toBe(false);
  });
  it('adds exactly one Autographs Pending source with all matching markup and other categories unchanged', () => {
    const markup = renderToStaticMarkup(React.createElement(ui().SourceCoverageTracker));
    const previous = renderToStaticMarkup(React.createElement(ui(false).SourceCoverageTracker));
    expect(markup).toContain('40 matched'); expect(markup).toContain('44 pending'); expect(previous).toContain('43 pending');
    const [matching, pending] = markup.split('Pending sources to check');
    const [oldMatching, oldPending] = previous.split('Pending sources to check'); expect(matching).toBe(oldMatching);
    const section = (html: string, category: string) => html.match(new RegExp(`<h4[^>]*>${category}<\\/h4>([\\s\\S]*?)(?=<h4\\b|$)`))?.[1] ?? '';
    expect(section(pending, 'Autographs')).toContain('Iconic Auctions');
    expect(section(pending, 'Autographs').match(/>Pending<\/span>/g)).toHaveLength(4);
    for (const category of ['Movies', 'Comics', 'Sports Cards', 'Vintage Toys', 'Video Games', 'Stamps', 'Coins', 'Pokemon', 'Music', 'Disney Pins']) expect(section(pending, category)).toBe(section(oldPending, category));
  });
  it('does not permit unsigned browser eligibility flags to establish economic authority', () => {
    const normalized = normalizeAnalysisMarketSale({ ...row(), valuationEligible: true, evidenceDisposition: 'valuation_eligible' } as any, NOW, { signingKey: KEY, target, category: 'autographs' });
    expect(normalized.valuationEligible).toBe(false);
    const held: any = mapNamedSourceEconomics('iconic_auctions' as any, { ...row(), evidenceDisposition: 'context_only', visualRequirement: 'not_required_autograph_market_context' }, { partition: 'context', role: 'signed_item_relevance' });
    expect(held.valuationEligible).toBe(false); expect(held.price).toBe(6377.55);
  });
});
