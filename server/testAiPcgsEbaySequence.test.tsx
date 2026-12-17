// @vitest-environment jsdom
/**
 * Whole-main-component harness: only authenticated transport and child UI are
 * inert. TestAI's entire actual main, nested buildSearchableItem and required
 * source helpers are extracted by AST, never copied or rewritten. React,
 * TanStack Query, the settled-target hook and UI-stability hooks are real.
 * Dispatch counts below count synthetic queryFns, NOT useQuery calls/renders.
 * No HTTP/server/database/browser/LLM integration is imported or exercised.
 */
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider, onlineManager, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { beforeAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { useTestAiContentState, useTestAiSourceDisplayData } from '../client/src/hooks/useTestAiUiStability';
import { buildSoldCompsApprovalInput } from '../shared/testAiSoldCompsTransport';
import { isCollectionLotItemType, isCoinSetTarget, COIN_SET_WHOLE_PRODUCT_POLICY } from '../shared/testAiItemType';
import { PERMISSION_PENDING_MARKET_SOURCES } from '../shared/permissionPendingMarketSources';
import { SANDBOX_SPECIALIST_SOURCES, isSandboxSpecialistSourceApplicable } from '../shared/sandboxSpecialistSources';
import { VISUAL_DECISION_CONTRACT_VERSION, EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION } from '../shared/testAiVisualDecision';
import { isSandboxSiteBlockedSource } from '../shared/sandboxBlockedSources';

type Side = 'left' | 'right';
type Item = {
  id?: number; title: string; category: string; itemType?: string; grade?: string;
  condition?: string; estimatedValue?: number; certificationCompany?: string;
  itemDetails?: string; primaryPhotoUrl?: string; certId?: string; gradingCompany?: string;
};
type Input = Record<string, unknown>;
type Options = { enabled?: boolean; retry?: boolean; staleTime?: number };
type Deferred = { promise: Promise<any>; resolve: (value: any) => void; reject: (error: Error) => void };
type Dispatch = { route: string; input: Input; options: Options; deferred: Deferred };
type PanelProps = { side: Side; item: Item | null; onItemChange: (item: Item | null) => void; onSourceChange: (sources: Set<string>) => void };
type SelectorProps = { side: Side; enabled: Set<string>; onChange: (sources: Set<string>) => void; item: Item };
type ColumnProps = { side: Side; item: Item; searchItem: Item | null; enabledSources: Set<string>; visualProvider: string; onEvidenceSummary?: unknown; onEbayVisualReview?: unknown; [key: string]: unknown };
const clone = <T,>(value: T): T => structuredClone(value);
const saved: Record<Side, Item> = {
  left: { id: 1530011, title: 'Saved 2015 Silver Eagle PCGS MS68', category: 'coins', itemType: 'single_coin', grade: 'MS68', condition: 'Mint State', estimatedValue: 175,
    certificationCompany: 'PCGS', primaryPhotoUrl: 'https://synthetic.invalid/left-front.jpg', certId: '12345678', gradingCompany: 'PCGS',
    itemDetails: '{"year":"2015","denomination":"$1","variety":"Silver Eagle","country":"United States","isGraded":"Yes","mintMark":"W","savedOnly":"left metadata"}' },
  right: { id: 1530012, title: 'Saved 1902 Morgan PCGS MS63', category: 'coins', itemType: 'single_coin', grade: 'MS63', condition: 'Uncirculated', estimatedValue: 325,
    certificationCompany: 'PCGS', primaryPhotoUrl: 'https://synthetic.invalid/right-front.jpg', certId: '87654321', gradingCompany: 'PCGS',
    itemDetails: '{"year":"1902","denomination":"$1","variety":"Morgan","country":"United States","isGraded":"Yes","mintMark":"O","savedOnly":"right metadata"}' },
};
const good: Record<Side, any> = {
  left: { status: 'success', certNumber: '12345678', data: { certNo: '12345678', name: '2016-W Silver Eagle $1', grade: 'MS70', year: '2016', denomination: '$1', pcgsNo: '601234' } },
  right: { status: 'success', certNumber: '87654321', data: { certNo: '87654321', name: '1903-O Morgan Dollar', grade: 'MS65', year: '1903', denomination: '$1', pcgsNo: '7284' } },
};
// Literal expectations are intentionally independent of hook/builder output.
const settled: Record<Side, Item> = {
  left: { ...saved.left, title: '2016-W Silver Eagle $1 PCGS MS70', grade: 'MS70',
    itemDetails: '{"year":"2016","denomination":"$1","variety":"Silver Eagle","country":"United States","isGraded":"Yes","mintMark":"W","savedOnly":"left metadata","coinName":"2016-W Silver Eagle $1","pcgsNo":"601234","certificateNumber":"12345678"}' },
  right: { ...saved.right, title: '1903-O Morgan Dollar PCGS MS65', grade: 'MS65',
    itemDetails: '{"year":"1903","denomination":"$1","variety":"Morgan","country":"United States","isGraded":"Yes","mintMark":"O","savedOnly":"right metadata","coinName":"1903-O Morgan Dollar","pcgsNo":"7284","certificateNumber":"87654321"}' },
};
const standaloneInputs: Record<Side, Input> = {
  left: { title: '2016-W Silver Eagle $1 PCGS MS70', category: 'coins', itemType: 'single_coin', grade: 'MS70', condition: 'Mint State', certificationCompany: 'PCGS',
    itemDetails: '{"year":"2016","denomination":"$1","variety":"Silver Eagle","country":"United States","isGraded":"Yes","mintMark":"W","savedOnly":"left metadata","coinName":"2016-W Silver Eagle $1","pcgsNo":"601234","certificateNumber":"12345678"}',
    imageUrl: 'https://synthetic.invalid/left-front.jpg', includeVisualReview: true, visualProvider: 'openai', statedTradeValue: 175, coinSetPolicyVersion: undefined, visualReviewVersion: `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7` },
  right: { title: '1903-O Morgan Dollar PCGS MS65', category: 'coins', itemType: 'single_coin', grade: 'MS65', condition: 'Uncirculated', certificationCompany: 'PCGS',
    itemDetails: '{"year":"1903","denomination":"$1","variety":"Morgan","country":"United States","isGraded":"Yes","mintMark":"O","savedOnly":"right metadata","coinName":"1903-O Morgan Dollar","pcgsNo":"7284","certificateNumber":"87654321"}',
    imageUrl: 'https://synthetic.invalid/right-front.jpg', includeVisualReview: true, visualProvider: 'openai', statedTradeValue: 325, coinSetPolicyVersion: undefined, visualReviewVersion: `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7` },
};
const fallbackInputs: Record<Side, Input> = {
  left: { title: 'Saved 2015 Silver Eagle PCGS MS68', category: 'coins', itemType: 'single_coin', grade: 'MS68', condition: 'Mint State', certificationCompany: 'PCGS',
    itemDetails: saved.left.itemDetails, imageUrl: 'https://synthetic.invalid/left-front.jpg', includeVisualReview: true, visualProvider: 'openai', statedTradeValue: 175, coinSetPolicyVersion: undefined, visualReviewVersion: `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7` },
  right: { title: 'Saved 1902 Morgan PCGS MS63', category: 'coins', itemType: 'single_coin', grade: 'MS63', condition: 'Uncirculated', certificationCompany: 'PCGS',
    itemDetails: saved.right.itemDetails, imageUrl: 'https://synthetic.invalid/right-front.jpg', includeVisualReview: true, visualProvider: 'openai', statedTradeValue: 325, coinSetPolicyVersion: undefined, visualReviewVersion: `ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7` },
};
function deferred(): Deferred {
  let fulfill!: Deferred['resolve']; let fail!: Deferred['reject'];
  const promise = new Promise<any>((yes, no) => { fulfill = yes; fail = no; });
  return { promise, resolve: fulfill, reject: fail };
}
let client: QueryClient;
let root: Root;
let container: HTMLDivElement;
let TestAI: React.ComponentType;
let strict = false;
let equivalentWrappers = false;
let dispatches: Dispatch[];
let panels: Partial<Record<Side, PanelProps>>;
let selectors: Partial<Record<Side, SelectorProps>>;
let columns: Partial<Record<Side, ColumnProps>>;
let columnMounts: Array<{ side: Side; target: Item | null }>;
let analysisProps: Record<string, any> | undefined;
let observations: Array<{ route: string; input: Input; options: Options; result: UseQueryResult<any> }>;
const inertResult = Object.freeze({ data: undefined, error: null, status: 'pending', fetchStatus: 'idle', isFetching: false, isLoading: false, isPending: true, isError: false, isSuccess: false, isFetched: false, refetch: () => { throw new Error('Unexpected inert-route refetch'); } });
const routeNames = [
  'getMyInventory', 'getAllSandboxItems', 'getPcgsData', 'getEbayData', 'getHipstampData',
  'getPokemonPriceTrackerData', 'getTheCardApiData', 'getCardsightAiData',
  'getSiriusSportsAuctionData', 'getComicConnectData', 'getPcgsAuctionData', 'getSoldCompsData',
  'getMercariSoldCompsData', 'getTcgplayerSoldCompsData',
] as const;
function queryKey(route: string, input: Input) { return ['testAI', route, input] as const; }
function transportQuery(route: string, input: Input, options: Options) {
  // Pass the page's literal input (without filtering fields or normalizing it)
  // as the query key, and all its options unchanged. Defaults live on client.
  const result = useQuery({ queryKey: queryKey(route, input), queryFn: () => {
    const pending = deferred();
    dispatches.push({ route, input: clone(input), options: { ...options }, deferred: pending });
    return pending.promise;
  }, ...options });
  const exposed = equivalentWrappers && result.data !== undefined ? { ...result, data: clone(result.data) } : { ...result };
  observations.push({ route, input: clone(input), options: { ...options }, result: exposed });
  return exposed;
}
function inertQuery(route: string, _input: unknown, options: Options) {
  if (route === 'getMyInventory' || route === 'getAllSandboxItems') return { ...inertResult, data: [] };
  if (options.enabled !== false) throw new Error(`Unexpected enabled route: ${route}; this fixture selects ONLY eBay Active`);
  return inertResult;
}
function ItemPanel(props: PanelProps) { panels[props.side] = props; return null; }
function SourceSelector(props: SelectorProps) { selectors[props.side] = props; return null; }
function EvidenceNormalizationSummary(props: { side: Side; item: Item; marketItem: Item; enabledSources: Set<string>; onSummaryChange: unknown; children: React.ReactNode }) {
  if (!props.item || !props.marketItem || !(props.enabledSources instanceof Set) || typeof props.onSummaryChange !== 'function') throw new Error('Actual DataColumn evidence-child property contract changed');
  columns[props.side] = { ...props, searchItem: props.marketItem, visualProvider: '' };
  React.useEffect(() => { columnMounts.push({ side: props.side, target: clone(props.marketItem) }); return () => { delete columns[props.side]; }; }, [props.side]);
  return <output data-column={props.side}>{props.children}</output>;
}
function EbayActiveSection(props: { side: Side; item: Item; onVisualReviewData: unknown }) {
  if (!props.item || typeof props.onVisualReviewData !== 'function') throw new Error('Actual DataColumn marketplace-child property contract changed');
  if (columns[props.side]?.searchItem !== props.item) throw new Error('Actual evidence and marketplace children received different target identities');
  return null;
}
function CandidateDisplayProvider(props: { side: string; children: React.ReactNode }) {
  if (!['item_a', 'item_b'].includes(props.side)) throw new Error('Candidate display side contract changed');
  return <>{props.children}</>;
}
function AIAnalysisSection(props: Record<string, any>) {
  if (!props.leftItem || !props.rightItem || !(props.leftSources instanceof Set) || !(props.rightSources instanceof Set)) throw new Error('AIAnalysisSection property contract changed');
  analysisProps = props;
  React.useEffect(() => () => { analysisProps = undefined; }, []);
  return null;
}
const inertUI = () => null;
/** Extract entire main and whole necessary declarations. No substring body,
 * hook-call replacement, copied query expression, or manual sequencing mirror. */
function extractActualMain(text: string, dependencies: Record<string, unknown>) {
  const source = ts.createSourceFile('TestAI.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(['TestAI', 'DataColumn', 'getTestAiSourceLabel', 'testAiDetails', 'useSourceOutcomeData', 'normalizeCoverageCategory', 'DATA_SOURCES', 'PERMISSION_PENDING_SOURCE_REGISTRY', 'EBAY_VISUAL_REVIEW_VERSION', 'SOLD_COMPS_VISUAL_REVIEW_VERSION']);
  const selected = source.statements.filter(node => {
    if (ts.isFunctionDeclaration(node)) return Boolean(node.name && wanted.has(node.name.text));
    return ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && wanted.has(declaration.name.text));
  });
  const names = selected.flatMap(node => ts.isFunctionDeclaration(node) ? [node.name!.text] : (node as ts.VariableStatement).declarationList.declarations.map(declaration => declaration.name.getText(source)));
  // Cache constants may be actual local declarations or actual named imports.
  // An injected value is valid only when the page really imports that binding.
  for (const name of wanted) if (!names.includes(name)) {
    const imported = source.statements.filter(ts.isImportDeclaration).find(node =>
      ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === '@shared/testAiVisualDecision'
      && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)
      && node.importClause.namedBindings.elements.some(element => element.name.text === name
        && (element.propertyName?.text ?? element.name.text) === name));
    if (!imported || !['EBAY_VISUAL_REVIEW_VERSION', 'SOLD_COMPS_VISUAL_REVIEW_VERSION'].includes(name)
      || typeof dependencies[name] !== 'string') throw new Error(`Actual-page extraction missing declaration/import: ${name}`);
  }
  for (const name of ['EBAY_VISUAL_REVIEW_VERSION', 'SOLD_COMPS_VISUAL_REVIEW_VERSION']) {
    if (names.includes(name)) delete dependencies[name];
  }
  const main = selected.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'TestAI') as ts.FunctionDeclaration;
  if (!main.body || !main.body.getText(source).includes('function buildSearchableItem(')) throw new Error('Actual whole main/nested builder absent');
  const printer = ts.createPrinter();
  const stripped = selected.map(node => ts.isFunctionDeclaration(node)
    ? ts.factory.updateFunctionDeclaration(node, node.modifiers?.filter(modifier => modifier.kind !== ts.SyntaxKind.ExportKeyword && modifier.kind !== ts.SyntaxKind.DefaultKeyword), node.asteriskToken, node.name, node.typeParameters, node.parameters, node.type, node.body)
    : ts.isVariableStatement(node) ? ts.factory.updateVariableStatement(node, node.modifiers?.filter(modifier => modifier.kind !== ts.SyntaxKind.ExportKeyword), node.declarationList) : node);
  const extracted = stripped.map(node => printer.printNode(ts.EmitHint.Unspecified, node, source)).join('\n');
  const js = ts.transpileModule(extracted, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React } }).outputText;
  // Binding analysis fails closed for new un-injected dependencies, including
  // unexecuted branches; there is no proxy that silently invents functions.
  const virtualName = '/actual-main.js';
  const checked = `const { ${Object.keys(dependencies).join(', ')} } = __deps;\n${js}`;
  const host = ts.createCompilerHost({ allowJs: true, checkJs: true, noLib: true });
  host.getSourceFile = (name, languageVersion) => name === virtualName ? ts.createSourceFile(name, checked, languageVersion, true, ts.ScriptKind.JS) : undefined;
  host.fileExists = name => name === virtualName; host.readFile = name => name === virtualName ? checked : undefined;
  const program = ts.createProgram([virtualName], { allowJs: true, checkJs: true, noLib: true, noResolve: true }, host);
  const unresolved = program.getSemanticDiagnostics().filter(diagnostic => diagnostic.code === 2304 || diagnostic.code === 2580)
    .map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '))
    .filter(message => !/Cannot find name '(?:__deps|Object|Array|Boolean|Number|String|Set|JSON|RegExp)'/.test(message));
  if (unresolved.length) throw new Error(`Actual-page missing dependencies: ${[...new Set(unresolved)].join('; ')}`);
  return new Function(...Object.keys(dependencies), `${js}\nreturn TestAI;`)(...Object.values(dependencies)) as React.ComponentType;
}
beforeAll(async () => {
  // Baseline replay extracts the archived *actual* main, never injects a
  // substitute missing hook. Current-page replay must import the real hook.
  const pagePath = process.env.PCGS_SEQUENCE_PAGE || resolve(import.meta.dirname, '../client/src/pages/TestAI.tsx');
  const text = readFileSync(pagePath, 'utf8');
  let useTestAiPcgsSearchTarget: unknown;
  if (text.includes('useTestAiPcgsSearchTarget')) {
    ({ useTestAiPcgsSearchTarget } = await import('../client/src/hooks/useTestAiPcgsSearchTarget'));
    if (typeof useTestAiPcgsSearchTarget !== 'function') throw new Error('Real production settled-target hook missing');
  } else if (!process.env.PCGS_SEQUENCE_PAGE) {
    throw new Error('Current actual page must wire real useTestAiPcgsSearchTarget; baseline requires explicit archived page path');
  }
  const trpc = { testAI: Object.fromEntries(routeNames.map(route => [route, { useQuery: (input: Input, options: Options) =>
    route === 'getPcgsData' || route === 'getEbayData' ? transportQuery(route, input, options) : inertQuery(route, input, options) }])) };
  TestAI = extractActualMain(text, {
    React, useState: React.useState, useMemo: React.useMemo, useEffect: React.useEffect, useCallback: React.useCallback,
    useRef: React.useRef, useLayoutEffect: React.useLayoutEffect, useTestAiContentState, useTestAiSourceDisplayData, useTestAiPcgsSearchTarget,
    trpc, useAuth: () => ({ user: { id: 1, role: 'admin' }, loading: false }), useLocation: () => ['/test-ai', () => { throw new Error('Unexpected navigation'); }],
    isCollectionLotItemType, isCoinSetTarget, COIN_SET_WHOLE_PRODUCT_POLICY, buildSoldCompsApprovalInput,
    PERMISSION_PENDING_MARKET_SOURCES, SANDBOX_SPECIALIST_SOURCES, isSandboxSpecialistSourceApplicable, VISUAL_DECISION_CONTRACT_VERSION, EBAY_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, MERCARI_VISUAL_REVIEW_VERSION, isSandboxSiteBlockedSource,
    ItemPanel, SourceSelector, AIAnalysisSection, Spinner: inertUI, TestAiWorkStatus: inertUI, MarketNewsSection: inertUI, SourceCoverageTracker: inertUI,
    EvidenceNormalizationSummary, EbayActiveSection, TestAiCandidateDisplayProvider: CandidateDisplayProvider, QueryTrace: inertUI,
    HipstampSection: inertUI, PokemonPriceTrackerSection: inertUI, TheCardApiSection: inertUI, CardsightAiSection: inertUI,
    AuctionMarketData: inertUI, ComicConnectSection: inertUI, SoldCompsSection: inertUI, AdditionalSoldCompsSection: inertUI,
    PlaceholderSection: inertUI, PcgsSection: inertUI, CertificateImageSection: inertUI,
    TcgDexSection: inertUI, IgdbSection: inertUI, RawgSection: inertUI,
    DiscogsSection: inertUI, WikidataSection: inertUI, SmithsonianSection: inertUI, NumistaSection: inertUI, ComicBookRealmSection: inertUI,
    SandboxSpecialistSection: inertUI,
  });
});
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  strict = false; equivalentWrappers = false; dispatches = []; observations = []; panels = {}; selectors = {}; columns = {}; columnMounts = []; analysisProps = undefined;
  // Explicit test-client policy removes retries and cache timing noise, not
  // the page's options. Page retry/staleTime options override these defaults.
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 0, refetchOnWindowFocus: false } } });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  onlineManager.setOnline(true);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); onlineManager.setOnline(true); });
async function flush() { await act(async () => { await new Promise(yes => setTimeout(yes, 10)); }); }
async function renderPage() {
  await act(async () => root.render(<QueryClientProvider client={client}>{strict ? <StrictMode><TestAI /></StrictMode> : <TestAI />}</QueryClientProvider>));
  await flush();
}
async function twoItems(enabled: boolean) {
  const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
  expect(checkbox).not.toBeNull();
  await act(async () => { if (checkbox!.checked !== enabled) checkbox!.click(); }); await flush();
}
async function choose(side: Side, item: Item | null = saved[side]) {
  expect(panels[side]).toBeDefined(); await act(async () => panels[side]!.onItemChange(item && clone(item))); await flush();
}
async function sources(side: Side, ids: string[] = ['ebay_active']) {
  expect(selectors[side]).toBeDefined(); await act(async () => selectors[side]!.onChange(new Set(ids))); await flush();
}
async function provider(value: 'openai' | 'manus_forge') {
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Visual analysis provider"]'); expect(select).not.toBeNull();
  await act(async () => { select!.value = value; select!.dispatchEvent(new Event('change', { bubbles: true })); }); await flush();
}
function calls(route: string) { return dispatches.filter(dispatch => dispatch.route === route); }
function certCall(side: Side, index = 0) { const call = calls('getPcgsData').filter(call => call.input.certNumber === saved[side].certId)[index]; expect(call).toBeDefined(); return call; }
function marketCalls(side: Side) { return calls('getEbayData').filter(call => call.input.imageUrl === saved[side].primaryPhotoUrl); }
async function respond(call: Dispatch, packet: any) { await act(async () => call.deferred.resolve(clone(packet))); await flush(); }
async function fail(call: Dispatch) { await act(async () => call.deferred.reject(new Error('Synthetic terminal RPC failure'))); await flush(); }
async function start(side: Side) { await renderPage(); if (side === 'right') await twoItems(true); await choose(side); await sources(side); }
function latest(route: string, inputField: string, value: unknown) {
  const observation = [...observations].reverse().find(row => row.route === route && row.input[inputField] === value); expect(observation).toBeDefined(); return observation!;
}
async function certificateRefetch(side: Side) {
  const result = latest('getPcgsData', 'certNumber', saved[side].certId).result;
  await act(async () => { void result.refetch(); }); await flush(); return certCall(side, calls('getPcgsData').filter(call => call.input.certNumber === saved[side].certId).length - 1);
}
function assertMarket(side: Side, expected: Input = standaloneInputs[side], count = 1) {
  const seen = marketCalls(side); expect(seen).toHaveLength(count); expect(seen.at(-1)!.input).toEqual(expected);
  expect(Object.keys(seen.at(-1)!.input).sort()).toEqual(Object.keys(expected).sort());
  expect(seen.at(-1)!.options).toEqual({ enabled: true });
  expect(seen.at(-1)!.input.visualReviewVersion).toBe('ebay-visual-final-v7-sports-audit-sports-season-v4-bbce-box-v7');
  expect(String(seen.at(-1)!.input.visualReviewVersion).length).toBeLessThanOrEqual(80);
}
function assertWaiting(side: Side) {
  expect(marketCalls(side)).toHaveLength(0); expect(columns[side]).toBeUndefined();
  expect(columnMounts.filter(row => row.side === side)).toHaveLength(0);
  expect(container.textContent).toMatch(/PCGS|certificate/i);
  const key = latest('getPcgsData', 'certNumber', saved[side].certId);
  expect(key.input).toEqual({ certNumber: saved[side].certId }); expect(key.options).toEqual({ enabled: true });
  const disabledMarket = observations.filter(row => row.route === 'getEbayData' && row.input.title === '').at(-1);
  expect(disabledMarket?.options).toEqual({ enabled: false });
  expect(disabledMarket?.input.visualReviewVersion).toBe('ebay-visual-final-v7-sports-audit-sports-season-v4-bbce-box-v7');
}

describe('actual entire TestAI PCGS-first eBay sequencing', () => {
  it.each<Side>(['left', 'right'])('%s eBay-only: no pending dispatch/column, then exactly one literal enriched visual request', async side => {
    await start(side); assertWaiting(side);
    expect(calls('getPcgsData')).toHaveLength(1);
    expect(latest('getPcgsData', 'certNumber', saved[side].certId).result.fetchStatus).toBe('fetching');
    await respond(certCall(side), good[side]); assertMarket(side);
    expect(columns[side]!.searchItem).toEqual(settled[side]);
    expect(columns[side]!.item).toEqual(saved[side]);
    expect(dispatches.map(call => call.route)).toEqual(['getPcgsData', 'getEbayData']);
  });

  it.each<Side>(['left', 'right'])('%s drops stale Parse.bot selections without clearing the retained eBay selection', async side => {
    await renderPage(); if (side === 'right') await twoItems(true);
    await choose(side);
    const retired = ['comc_parse', 'lelands', 'pristine_auction', 'collect_auction', 'cgc', 'psa', 'bgs', 'sgc', 'pwcc', 'pricecharting', 'one_thirty_point'];
    await sources(side, [...retired, 'ebay_active']);
    expect(selectors[side]!.enabled).toEqual(new Set(['ebay_active']));
    assertWaiting(side);
    await respond(certCall(side), good[side]);
    assertMarket(side);
    expect(columns[side]!.enabledSources).toEqual(new Set(['ebay_active']));
    expect(dispatches.map(call => call.route)).toEqual(['getPcgsData', 'getEbayData']);
  });

  it.each<Side>(['left', 'right'])('%s unresolved PCGS before any transport dispatch cannot expose the saved target', async side => {
    onlineManager.setOnline(false); await start(side); assertWaiting(side);
    expect(calls('getPcgsData')).toHaveLength(0);
    const pending = latest('getPcgsData', 'certNumber', saved[side].certId).result;
    expect(pending.status).toBe('pending'); expect(pending.fetchStatus).toBe('paused'); expect(pending.isFetching).toBe(false);
    await act(async () => onlineManager.setOnline(true)); await flush();
    expect(calls('getPcgsData')).toHaveLength(1); assertWaiting(side);
    await respond(certCall(side), good[side]); assertMarket(side);
  });

  it('both independent real page columns wait and settle in opposite order without contaminating analysis identity', async () => {
    await renderPage(); await twoItems(true); await choose('left'); await choose('right'); await sources('left'); await sources('right');
    assertWaiting('left'); assertWaiting('right');
    await respond(certCall('right'), good.right); assertMarket('right'); assertWaiting('left');
    expect(analysisProps).toBeUndefined();
    await respond(certCall('left'), good.left); assertMarket('left'); assertMarket('right');
    expect(analysisProps?.leftAnalysisItem).toEqual(settled.left); expect(analysisProps?.rightAnalysisItem).toEqual(settled.right);
  });

  it.each<Side>(['left', 'right'])('%s cached success actively refetching cannot dispatch its stale target', async side => {
    client.setQueryData(queryKey('getPcgsData', { certNumber: saved[side].certId }), { ...good[side], data: { ...good[side].data, name: 'STALE CACHE IDENTITY' } });
    await start(side); assertWaiting(side);
    expect(latest('getPcgsData', 'certNumber', saved[side].certId).result.isFetching).toBe(true);
    await respond(certCall(side), good[side]); assertMarket(side);
    expect(JSON.stringify(calls('getEbayData'))).not.toContain('STALE CACHE IDENTITY');
  });

  it.each<Side>(['left', 'right'])('%s terminal RPC failure without cached data releases exactly one saved-information request', async side => {
    await start(side); assertWaiting(side); await fail(certCall(side)); assertMarket(side, fallbackInputs[side]);
    expect(columns[side]!.searchItem).toEqual(saved[side]); expect(container.textContent).toMatch(/saved|not identity confirmed/i);
  });

  it.each<Side>(['left', 'right'])('%s terminal RPC error with stale data uses saved fallback once, not the stale certificate', async side => {
    client.setQueryData(queryKey('getPcgsData', { certNumber: saved[side].certId }), good[side]);
    await start(side); assertWaiting(side); await fail(certCall(side)); assertMarket(side, fallbackInputs[side]);
    expect(columns[side]!.searchItem).toEqual(saved[side]); expect(container.textContent).toMatch(/unverified|saved|fallback/i);
    const late = await certificateRefetch(side); await respond(late, good[side]); assertMarket(side, fallbackInputs[side]);
    expect(columns[side]!.searchItem).toEqual(saved[side]);
  });

  const terminalPackets = [
    ['domain error with stale-looking data', (side: Side) => ({ ...good[side], status: 'error', message: 'provider denied' })],
    ['not found', (side: Side) => ({ status: 'not_found', certNumber: saved[side].certId, data: null })],
    ['empty/no usable identity', (side: Side) => ({ status: 'success', certNumber: saved[side].certId, data: { certNo: saved[side].certId } })],
    ['null packet', (_side: Side) => null],
    ['wrong outer certificate', (side: Side) => ({ ...good[side], certNumber: '99999999' })],
    ['wrong inner certificate', (side: Side) => ({ ...good[side], data: { ...good[side].data, certNo: '99999999' } })],
    ['object name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: {} } })],
    ['array name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: ['Silver Eagle'] } })],
    ['unknown name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: 'unknown' } })],
    ['absence name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: 'N/A' } })],
    ['boolean name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: false } })],
    ['numeric name overriding usable year/denomination', (side: Side) => ({ ...good[side], data: { ...good[side].data, name: 0 } })],
    ['decimal zero text grade', (side: Side) => ({ ...good[side], data: { ...good[side].data, grade: '0.0' } })],
    ['negative text grade', (side: Side) => ({ ...good[side], data: { ...good[side].data, grade: '-1' } })],
    ['scientific zero text grade', (side: Side) => ({ ...good[side], data: { ...good[side].data, grade: '0e1' } })],
    ['nonfinite text grade', (side: Side) => ({ ...good[side], data: { ...good[side].data, grade: 'Infinity' } })],
    ['NaN text grade', (side: Side) => ({ ...good[side], data: { ...good[side].data, grade: 'NaN' } })],
  ] as const;
  for (const side of ['left', 'right'] as const) {
    it.each(terminalPackets)(`${side} %s releases one saved-information request; later valid success cannot retarget`, async (_label, packet) => {
      await start(side); assertWaiting(side); await respond(certCall(side), packet(side)); assertMarket(side, fallbackInputs[side]);
      expect(columns[side]!.searchItem).toEqual(saved[side]); expect(container.textContent).toMatch(/unverified|saved|fallback/i);
      const late = await certificateRefetch(side); await respond(late, good[side]); assertMarket(side, fallbackInputs[side]);
      expect(columns[side]!.searchItem).toEqual(saved[side]);
    });
  }

  it.each<Side>(['left', 'right'])('%s blank preferred name preserves year/denomination/saved-variety builder precedence', async side => {
    await start(side); assertWaiting(side);
    await respond(certCall(side), { ...good[side], data: { ...good[side].data, name: '   ' } });
    const coinName = side === 'left' ? '2016 $1 Silver Eagle' : '1903 $1 Morgan';
    const title = side === 'left' ? '2016 $1 Silver Eagle PCGS MS70' : '1903 $1 Morgan PCGS MS65';
    const itemDetails = JSON.stringify({ ...JSON.parse(standaloneInputs[side].itemDetails as string), coinName });
    assertMarket(side, { ...standaloneInputs[side], title, itemDetails });
    expect(columns[side]!.searchItem!.title).toBe(title);
    expect(container.textContent).not.toMatch(/PCGS details were unavailable or unusable/);
  });

  it.each<Side>(['left', 'right'])('%s StrictMode and fresh value-equivalent transport/item/source wrappers cause one settled dispatch', async side => {
    strict = true; equivalentWrappers = true;
    await start(side); assertWaiting(side); await respond(certCall(side), good[side]); assertMarket(side);
    for (let index = 0; index < 3; index++) { await choose(side, clone(saved[side])); await sources(side, ['ebay_active']); await renderPage(); }
    assertMarket(side); expect(columns[side]!.searchItem).toEqual(settled[side]);
    expect(calls('getPcgsData')).toHaveLength(1);
  });

  it.each<Side>(['left', 'right'])('%s background certificate changes cannot silently rerun or alter final target; explicit refetch remains possible', async side => {
    await start(side); await respond(certCall(side), good[side]); assertMarket(side);
    await respond(marketCalls(side)[0], { status: 'success', listings: [], metrics: { count: 0 } });
    const background = await certificateRefetch(side);
    await respond(background, { ...good[side], data: { ...good[side].data, name: 'BACKGROUND DIFFERENT COIN', grade: 'PR69', year: '2020' } });
    assertMarket(side); expect(columns[side]!.searchItem).toEqual(settled[side]);
    // Positive control: real query refetch, not an invented UI button. A frozen
    // identity must not be implemented as disabling all later marketplace work.
    const ebay = latest('getEbayData', 'imageUrl', saved[side].primaryPhotoUrl).result;
    await act(async () => { void ebay.refetch(); }); await flush();
    assertMarket(side, standaloneInputs[side], 2);
  });

  it.each<Side>(['left', 'right'])('%s changed selected item/certificate waits; a late old response cannot contaminate new target', async side => {
    await start(side); const old = certCall(side); assertWaiting(side);
    const changed = { ...saved[side], id: 999, certId: '11223344', title: 'Replacement saved coin' };
    await choose(side, changed); expect(marketCalls(side)).toHaveLength(0); expect(columns[side]).toBeUndefined();
    const current = calls('getPcgsData').find(call => call.input.certNumber === '11223344')!; expect(current).toBeDefined();
    await respond(old, good[side]); expect(marketCalls(side)).toHaveLength(0);
    await respond(current, { ...good[side], certNumber: '11223344', data: { ...good[side].data, certNo: '11223344', name: 'Replacement verified coin' } });
    expect(marketCalls(side)).toHaveLength(1); expect(marketCalls(side)[0].input.title).toBe(`Replacement verified coin PCGS ${settled[side].grade}`);
    expect(JSON.parse(marketCalls(side)[0].input.itemDetails as string).certificateNumber).toBe('11223344');
    expect(columns[side]!.searchItem!.id).toBe(999);
  });

  it.each<Side>(['left', 'right'])('%s same-cert changed saved metadata/image creates a fresh scope without retaining old binding', async side => {
    await start(side); await respond(certCall(side), good[side]); assertMarket(side);
    const item = { ...saved[side], estimatedValue: 777, condition: 'Changed holder', primaryPhotoUrl: 'https://synthetic.invalid/new-photo.jpg', itemDetails: '{"year":"2000","denomination":"$1","variety":"Changed Variety","newMetadata":"new"}' };
    await choose(side, item);
    const next = calls('getEbayData').at(-1)!; expect(calls('getEbayData')).toHaveLength(2);
    expect(next.input.imageUrl).toBe(item.primaryPhotoUrl); expect(next.input.statedTradeValue).toBe(777); expect(next.input.condition).toBe('Changed holder');
    expect(JSON.parse(next.input.itemDetails as string)).toEqual({ year: good[side].data.year, denomination: '$1', variety: 'Changed Variety', newMetadata: 'new', coinName: good[side].data.name, pcgsNo: good[side].data.pcgsNo, certificateNumber: saved[side].certId });
    expect(columns[side]!.searchItem!.primaryPhotoUrl).toBe(item.primaryPhotoUrl);
  });

  it.each<Side>(['left', 'right'])('%s source off/on clears latch and intentionally uses a new certificate target', async side => {
    await start(side); await respond(certCall(side), good[side]); assertMarket(side);
    await sources(side, []);
    await act(async () => { client.setQueryData(queryKey('getPcgsData', { certNumber: saved[side].certId }), { ...good[side], data: { ...good[side].data, name: 'New source run coin' } }); }); await flush();
    expect(calls('getEbayData')).toHaveLength(1);
    await sources(side); const secondCert = certCall(side, 1);
    expect(calls('getEbayData')).toHaveLength(1); expect(columns[side]).toBeUndefined();
    await respond(secondCert, { ...good[side], data: { ...good[side].data, name: 'New source run coin' } });
    expect(calls('getEbayData')).toHaveLength(2); expect(calls('getEbayData')[1].input.title).toBe(`New source run coin PCGS ${settled[side].grade}`);
  });

  it('actual visual provider handler intentionally reruns both settled columns while retaining all literal binding fields', async () => {
    await renderPage(); await twoItems(true); await choose('left'); await choose('right'); await sources('left'); await sources('right');
    await respond(certCall('left'), good.left); await respond(certCall('right'), good.right);
    assertMarket('left'); assertMarket('right'); await provider('manus_forge');
    assertMarket('left', { ...standaloneInputs.left, visualProvider: 'manus_forge' }, 2);
    assertMarket('right', { ...standaloneInputs.right, visualProvider: 'manus_forge' }, 2);
    expect(analysisProps?.leftAnalysisItem).toEqual(settled.left); expect(analysisProps?.rightAnalysisItem).toEqual(settled.right);
  });

  it.each<Side>(['left', 'right'])('%s non-PCGS and no-certificate items retain immediate actual page behavior', async side => {
    await renderPage(); if (side === 'right') await twoItems(true);
    const nonPcgs = { ...saved[side], gradingCompany: 'NGC', certificationCompany: 'NGC' };
    await choose(side, nonPcgs); await sources(side);
    expect(calls('getPcgsData')).toHaveLength(0); assertMarket(side, { ...fallbackInputs[side], certificationCompany: 'NGC' });
    await choose(side, { ...saved[side], certId: undefined });
    expect(calls('getPcgsData')).toHaveLength(0); assertMarket(side, fallbackInputs[side], 2);
  });

  it.each<Side>(['left', 'right'])('%s collection/deselect rejects late old response; reselect starts a fresh resolved scope', async side => {
    await start(side); const old = certCall(side);
    await choose(side, { ...saved[side], itemType: 'collection_lot' });
    expect(selectors[side]!.enabled.size).toBe(0); expect(columns[side]).toBeUndefined(); expect(marketCalls(side)).toHaveLength(0);
    await choose(side, null); await respond(old, good[side]); expect(marketCalls(side)).toHaveLength(0);
    await choose(side); await sources(side); expect(marketCalls(side)).toHaveLength(0);
    await respond(certCall(side, 1), good[side]); assertMarket(side);
  });

  it('actual two-item checkbox disables right item/source state and a late right response cannot dispatch', async () => {
    await start('right'); const old = certCall('right'); await twoItems(false); await respond(old, good.right);
    expect(marketCalls('right')).toHaveLength(0); expect(columns.right).toBeUndefined();
    await twoItems(true); expect(panels.right!.item).toBeNull();
  });
});
