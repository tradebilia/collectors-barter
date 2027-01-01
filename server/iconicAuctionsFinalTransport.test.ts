// @vitest-environment jsdom
import React, { act, useCallback, useMemo } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTestAiContentState } from '../client/src/hooks/useTestAiUiStability';
import { stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { testAiAnalysisLifecycleKey, isCurrentTestAiFinalRequest } from '../shared/testAiAnalysisLifecycle';
import { buildApprovalTargetImageInput, buildSoldCompsAnalysisSales } from '../shared/testAiSoldCompsTransport';
import { buildMercariAnalysisSales } from '../shared/testAiMercariTransport';
import { candidateVisualFinalDecision } from '../shared/testAiVisualDecision';

// The page itself is never imported: that would initialize its network hooks.
// Only production AST nodes are transpiled. Synthetic signing is real; external
// acquisition, database access and models are forbidden rather than exercised.
const external = vi.hoisted(() => ({
  db: vi.fn(() => { throw new Error('Final transport tests forbid database access'); }),
  llm: vi.fn(() => { throw new Error('Final transport tests forbid model invocation'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'iconic-final-transport-offline-key', appId: 'iconic-final-transport' } }));
vi.mock('./db', () => ({ getDb: external.db, requireDb: external.db }));
vi.mock('./_core/llm', () => ({ invokeLLM: external.llm }));
import { sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';

type Sale = Record<string, any>;
type Side = 'left' | 'right';
const KEY = 'iconic-final-transport-offline-key';
const NOW = new Date('2027-01-01T18:00:00.000Z');
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const pageText = readFileSync(resolve(import.meta.dirname, '../client/src/pages/TestAI.tsx'), 'utf8');
const page = ts.createSourceFile('TestAI.tsx', pageText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function findFunction(name: string) {
  const node = page.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  if (!node?.body) throw new Error(`Missing production function ${name}`);
  return node;
}
const pageComponent = findFunction('TestAI');
const analysisComponent = findFunction('AIAnalysisSection');
function declaration(component: ts.FunctionDeclaration, name: string): ts.VariableDeclaration {
  for (const statement of component.body!.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const value of statement.declarationList.declarations) {
      const names = ts.isIdentifier(value.name) ? [value.name.text]
        : ts.isArrayBindingPattern(value.name) ? value.name.elements.flatMap(element =>
          ts.isBindingElement(element) && ts.isIdentifier(element.name) ? [element.name.text] : []) : [];
      if (names.includes(name)) return value;
    }
  }
  throw new Error(`Missing production declaration ${component.name?.text}.${name}`);
}
function code(component: ts.FunctionDeclaration, names: string[]) {
  return names.map(name => `const ${declaration(component, name).getText(page)};`).join('\n');
}
function compile(source: string, dependencies: Record<string, any>) {
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  return new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies));
}
function jsxNodes(tag: string): Array<ts.JsxSelfClosingElement | ts.JsxOpeningElement> {
  const result: Array<ts.JsxSelfClosingElement | ts.JsxOpeningElement> = [];
  const visit = (node: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(page) === tag) result.push(node);
    ts.forEachChild(node, visit);
  };
  visit(pageComponent);
  return result;
}
function jsxExpression(node: ts.JsxSelfClosingElement | ts.JsxOpeningElement, name: string) {
  const attributes = node.attributes.properties.filter((attribute): attribute is ts.JsxAttribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(page) === name);
  if (attributes.length !== 1) throw new Error(`Expected exactly one ${node.tagName.getText(page)}.${name}`);
  const initializer = attributes[0].initializer;
  if (!initializer) throw new Error(`Missing JSX value ${name}`);
  if (ts.isJsxExpression(initializer) && initializer.expression) return initializer.expression.getText(page);
  return initializer.getText(page);
}
function jsxProps(node: ts.JsxSelfClosingElement | ts.JsxOpeningElement, names: string[]) {
  return `{${names.map(name => `${name}: ${jsxExpression(node, name)}`).join(',')}}`;
}
const analysisTags = jsxNodes('AIAnalysisSection');
if (analysisTags.length !== 1) throw new Error('Expected the actual single AIAnalysisSection JSX boundary');
const analysisTag = analysisTags[0];
const columns = jsxNodes('DataColumn');
const column = (side: Side) => {
  const nodes = columns.filter(node => jsxExpression(node, 'side') === JSON.stringify(side));
  if (nodes.length !== 1) throw new Error(`Expected actual ${side} DataColumn`);
  return nodes[0];
};
const stateNames = ['leftGoldinSales', 'rightGoldinSales', 'leftHakesSales', 'rightHakesSales', 'leftIconicSales', 'rightIconicSales'];
const callbackNames = ['onLeftSpecialistSales', 'onRightSpecialistSales'];
const transportPropNames = ['leftItem', 'rightItem', 'leftSources', 'rightSources', ...stateNames];

/** Real page scope/state/callback nodes, executed inside a real React render. */
const pageState = compile(`return function productionPageState(input: any) {
  const {leftItem,rightItem,leftSources,rightSources,visualProvider} = input;
  // Surrounding source filtering is outside this regression; supply its result.
  const leftSourcesEnabled = leftSources, rightSourcesEnabled = rightSources;
  ${code(pageComponent, ['leftSourceKey', 'rightSourceKey', 'leftEvidenceScope', 'rightEvidenceScope', ...stateNames, ...callbackNames])}
  return {${[...stateNames, ...callbackNames, 'leftEvidenceScope', 'rightEvidenceScope'].join(',')},
    analysisProps: ${jsxProps(analysisTag, transportPropNames)},
    leftColumn: ${jsxProps(column('left'), ['side', 'onSpecialistSales', 'enabledSources'])},
    rightColumn: ${jsxProps(column('right'), ['side', 'onSpecialistSales', 'enabledSources'])}};
}`, { useCallback, useMemo, useTestAiContentState });

// This helper is another real pure production transport function, not a fake.
const pokemonText = readFileSync(resolve(import.meta.dirname, '../client/src/components/test-ai/TestAiPokemonPriceTrackerSales.tsx'), 'utf8');
const pokemonFile = ts.createSourceFile('TestAiPokemonPriceTrackerSales.tsx', pokemonText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const pokemonNodes = pokemonFile.statements.filter(statement => ts.isVariableStatement(statement)
  ? statement.declarationList.declarations.some(value => ts.isIdentifier(value.name) && value.name.text === 'ownRows')
  : ts.isFunctionDeclaration(statement) && statement.name?.text === 'pokemonPriceTrackerAnalysisSales');
if (pokemonNodes.length !== 2) throw new Error('Missing real Pokémon analysis transport dependencies');
const pokemonPriceTrackerAnalysisSales = compile(pokemonNodes.map(node => node.getText(pokemonFile).replace(/^export /, '')).join('\n')
  + '\nreturn pokemonPriceTrackerAnalysisSales;', {});

function target(side: Side) {
  return { title: 'Marlon Brando Signed Photograph', category: 'autographs', itemType: 'signed_item', certificationCompany: 'JSA',
    primaryPhotoUrl: `https://example.test/${side}/target.jpg`,
    itemDetails: JSON.stringify({ signer: 'Marlon Brando', signedItemType: 'Photograph', authenticationIncluded: 'Yes', authenticationCompany: 'JSA' }) };
}
function iconic(side: Side, ordinal = 0, patch: Sale = {}): Sale {
  const raw: Sale = {
    title: 'Marlon Brando Signed Photograph JSA LOA', description: 'Original photograph signed by Marlon Brando; JSA full LOA.',
    itemDetails: { authenticationCompany: 'JSA', authenticationIncluded: 'Yes' }, certificationCompany: 'JSA',
    price: side === 'left' ? 6377.55 : 1234.56, currency: 'USD', date: '2026-12-17T00:00:00.000Z',
    sourceId: 'iconic_auctions', sourceAdapter: 'iconic_auctions', sourceLabel: 'Iconic Auctions',
    marketplace: 'Iconic Auctions', originMarketplace: 'iconic_auctions', saleId: `${side}-iconic-${ordinal}`, lotId: `${side}-${ordinal}`,
    url: `https://www.iconicauctions.com/Synthetic_${side}_Photograph-LOT${ordinal + 69672}.aspx`,
    completed: true, saleStatus: 'completed', completedStatusBasis: 'Iconic exact lot closed final result',
    priceBasis: 'closed', buyerPremium: 'included', shipping: 'unknown', tax: 'unknown',
    visualRequirement: 'not_required_autograph_market_context', visualReviewStatus: 'not_reviewed',
    evidenceDisposition: 'valuation_eligible', evidenceReasons: ['Synthetic source admission receipt'],
    saleForm: 'single_item', lotQuantity: 1, metadataOriginOccurrenceKey: `iconic_auctions:${side}-source-run:occ:${ordinal}`, ...patch,
  };
  const sealed = clone({ ...raw, ...sealCanonicalObservation('iconic_auctions', raw, { acquiredAt: NOW, signingKey: KEY }) });
  expect(sealed.provenanceToken).toEqual(expect.any(String));
  expect(verifyCanonicalObservation(sealed, { now: NOW, signingKey: KEY }).verified).toBe(true);
  return Object.freeze(sealed);
}
function initialInputs(patch: Record<string, any> = {}) {
  return { leftItem: target('left'), rightItem: target('right'), leftSources: new Set(['iconic_auctions']),
    rightSources: new Set(['iconic_auctions']), visualProvider: 'openai', ...patch };
}

/** Execute the complete actual handleAnalyze, with only external mutation faked. */
function finalTransport(patch: Record<string, any> = {}) {
  const dependencies: Record<string, any> = {
    ...initialInputs(), leftAnalysisItem: undefined, rightAnalysisItem: undefined,
    leftEvidenceSummary: undefined, rightEvidenceSummary: undefined,
    useImageAnalyzer: false, useVisualFieldCompletion: true, cashAmount: '', cashPaidBy: 'item_a',
    marketNewsQuery: { data: undefined }, finalRequestCounter: { current: 0 }, currentFinalRequest: { current: null },
    issuedFinalRequests: { current: new WeakMap() }, setResult: vi.fn(), onFinalDisplayOutcome: vi.fn(),
    analyzeMutation: { mutate: vi.fn() }, stampCandidateDisplayIntake, testAiAnalysisLifecycleKey,
    buildApprovalTargetImageInput, buildSoldCompsAnalysisSales, buildMercariAnalysisSales,
    candidateVisualFinalDecision, pokemonPriceTrackerAnalysisSales,
  };
  for (const side of ['left', 'right']) {
    for (const suffix of ['EbayData', 'HipstampData', 'SoldCompsData', 'MercariSoldCompsData', 'PokemonPriceTrackerData',
      'TheCardApiData', 'CardsightAiData', 'SiriusSportsAuctionData', 'PcgsAuctionData', 'ComicConnectData']) dependencies[`${side}${suffix}`] = undefined;
    for (const source of ['Goldin', 'Hakes', 'Iconic']) dependencies[`${side}${source}Sales`] = [];
  }
  Object.assign(dependencies, patch);
  const booleans = analysisComponent.body!.statements.flatMap(statement => ts.isVariableStatement(statement)
    ? statement.declarationList.declarations.flatMap(value => ts.isIdentifier(value.name)
      && /^(left|right)Has/.test(value.name.text) ? [value.name.text] : []) : []);
  const production = compile(code(analysisComponent, ['effectiveLeftItem', 'effectiveRightItem', 'lifecycleKey', ...booleans,
    'normalizeComparableSale', 'balanceSaleGroups', 'handleAnalyze'])
    + '\nreturn {handleAnalyze,normalizeComparableSale,balanceSaleGroups,lifecycleKey};', dependencies);
  return { ...production, dependencies, mutate: dependencies.analyzeMutation.mutate,
    run() {
      production.handleAnalyze();
      expect(dependencies.analyzeMutation.mutate).toHaveBeenCalled();
      return dependencies.analyzeMutation.mutate.mock.calls.at(-1)![0];
    } };
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;
let noFetch: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  noFetch = vi.fn(() => { throw new Error('Final transport tests forbid fetch'); });
  vi.stubGlobal('fetch', noFetch);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove(); root = undefined; container = undefined;
  expect(noFetch).not.toHaveBeenCalled();
  expect(external.db).not.toHaveBeenCalled(); expect(external.llm).not.toHaveBeenCalled();
  vi.useRealTimers(); vi.unstubAllGlobals();
});

 describe('Iconic callback → scoped state → actual JSX analysis boundary', () => {
  it.each(['left', 'right'] as const)('routes %s Iconic arrays unchanged and preserves Goldin/Hakes/unknown-source dispatch', side => {
    const setters = Object.fromEntries(['Left', 'Right'].flatMap(name => ['Goldin', 'Hakes', 'Iconic'].map(source => [`set${name}${source}Sales`, vi.fn()])));
    const callbacks = compile(code(pageComponent, callbackNames) + '\nreturn {onLeftSpecialistSales,onRightSpecialistSales};',
      { ...setters, useCallback: (callback: any) => callback });
    const callback = callbacks[side === 'left' ? 'onLeftSpecialistSales' : 'onRightSpecialistSales'];
    const capital = side === 'left' ? 'Left' : 'Right';
    const rows = Object.freeze([iconic(side)]);
    for (const [sourceId, name] of [['iconic_auctions', 'Iconic'], ['goldin', 'Goldin'], ['hakes', 'Hakes']]) {
      Object.values(setters).forEach(setter => setter.mockClear());
      callback(sourceId, rows);
      expect(setters[`set${capital}${name}Sales`]).toHaveBeenCalledOnce();
      expect(setters[`set${capital}${name}Sales`]).toHaveBeenCalledWith(rows);
      expect(setters[`set${capital}${name}Sales`].mock.calls[0][0]).toBe(rows);
      for (const [setterName, setter] of Object.entries(setters)) if (setterName !== `set${capital}${name}Sales`) expect(setter).not.toHaveBeenCalled();
    }
    Object.values(setters).forEach(setter => setter.mockClear());
    callback('unrelated_source', rows);
    Object.values(setters).forEach(setter => expect(setter).not.toHaveBeenCalled());
  });

  it('binds actual state hook initializers, callback dependencies and JSX props to their own side', () => {
    const binding = analysisComponent.parameters[0].name;
    expect(ts.isObjectBindingPattern(binding)).toBe(true);
    for (const side of ['left', 'right'] as const) {
      const name = `${side}IconicSales`;
      const initializer = declaration(pageComponent, name).initializer!;
      expect(ts.isCallExpression(initializer)).toBe(true);
      const call = initializer as ts.CallExpression;
      expect(call.expression.getText(page)).toBe('useTestAiContentState');
      expect(ts.isArrayLiteralExpression(call.arguments[0])).toBe(true);
      expect((call.arguments[0] as ts.ArrayLiteralExpression).elements).toHaveLength(0);
      expect(call.arguments[1].getText(page)).toBe(`${side}EvidenceScope`);
      expect(jsxExpression(analysisTag, name)).toBe(name);
      expect((binding as ts.ObjectBindingPattern).elements.some(element => element.name.getText(page) === name)).toBe(true);
      const callback = declaration(pageComponent, side === 'left' ? callbackNames[0] : callbackNames[1]).initializer as ts.CallExpression;
      expect((callback.arguments[1] as ts.ArrayLiteralExpression).elements.map(element => element.getText(page)))
        .toContain(`set${side === 'left' ? 'Left' : 'Right'}IconicSales`);
      expect(jsxExpression(column(side), 'onSpecialistSales')).toBe(side === 'left' ? callbackNames[0] : callbackNames[1]);
    }
  });

  it('uses real scoped hooks through callback → JSX → final payload and prevents stale callbacks refilling changed/disabled sides', async () => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    let state: any;
    function Probe({ input }: { input: any }) { state = pageState(input); return null; }
    const input = initialInputs();
    const left = Object.freeze([iconic('left')]); const right = Object.freeze([iconic('right')]);
    await act(async () => root!.render(React.createElement(Probe, { input })));
    const staleLeft = state.leftColumn.onSpecialistSales;
    await act(async () => { state.leftColumn.onSpecialistSales('iconic_auctions', left); state.rightColumn.onSpecialistSales('iconic_auctions', right); });
    expect(state.leftIconicSales).toBe(left); expect(state.rightIconicSales).toBe(right);
    expect(state.analysisProps.leftIconicSales).toBe(left); expect(state.analysisProps.rightIconicSales).toBe(right);
    expect(state.analysisProps.leftSources).toBe(input.leftSources); expect(state.analysisProps.rightSources).toBe(input.rightSources);
    const payload = finalTransport(state.analysisProps).run();
    expect(payload.leftHistoricalTrendSales[0].provenanceToken).toBe(left[0].provenanceToken);
    expect(payload.rightHistoricalTrendSales[0].provenanceToken).toBe(right[0].provenanceToken);
    await act(async () => state.leftColumn.onSpecialistSales('iconic_auctions', clone(left)));
    expect(state.leftIconicSales).toBe(left);
    await act(async () => root!.render(React.createElement(Probe, { input: { ...input, leftItem: { ...input.leftItem, title: 'Changed selected item' } } })));
    expect(state.leftIconicSales).toEqual([]); expect(state.rightIconicSales).toBe(right);
    await act(async () => staleLeft('iconic_auctions', left));
    expect(state.leftIconicSales).toEqual([]);
    await act(async () => state.leftColumn.onSpecialistSales('iconic_auctions', left));
    expect(state.leftIconicSales).toBe(left);
    const staleRight = state.rightColumn.onSpecialistSales;
    await act(async () => root!.render(React.createElement(Probe, { input: { ...input, rightSources: new Set() } })));
    expect(state.rightIconicSales).toEqual([]); expect(state.leftIconicSales).toEqual([]);
    await act(async () => staleRight('iconic_auctions', right));
    expect(state.rightIconicSales).toEqual([]);
    expect(finalTransport(state.analysisProps).run().rightHistoricalTrendSales).toEqual([]);
  });
});

describe('Actual balanced handleAnalyze Iconic final transport', () => {
  it('preserves signed cents/date/disposition/provenance on both sides and stamps only final selected intake', () => {
    const left = iconic('left');
    const right = iconic('right', 0, { date: '2017-12-17T00:00:00.000Z', evidenceDisposition: 'context_only', evidenceReasons: ['Historical archive context only'] });
    const transport = finalTransport({ leftIconicSales: Object.freeze([left]), rightIconicSales: Object.freeze([right]) });
    const payload = transport.run();
    for (const [side, row, expectedSide] of [['left', left, 'item_a'], ['right', right, 'item_b']] as const) {
      const sent = payload[`${side}HistoricalTrendSales`];
      expect(sent).toHaveLength(1);
      const { displayCorrelation, ...sourceFields } = sent[0];
      expect(sourceFields).toEqual(row);
      for (const field of ['price', 'date', 'evidenceDisposition', 'sourceId', 'sourceAdapter', 'provenanceToken']) expect(sent[0][field]).toBe(row[field]);
      expect(sent[0].provenance).toBe(row.provenance);
      expect(displayCorrelation).toMatchObject({ side: expectedSide, sourceId: 'iconic_auctions',
        requestOccurrenceRef: `client-analysis-1:${expectedSide}:intake:0` });
      expect(verifyCanonicalObservation(clone(sent[0]), { now: NOW, signingKey: KEY }).verified).toBe(true);
      expect(row).not.toHaveProperty('displayCorrelation');
    }
    expect(payload.leftHistoricalTrendSales[0].price).toBe(6377.55);
    expect(payload.rightHistoricalTrendSales[0].price).toBe(1234.56);
    const { primaryPhotoUrl, ...declaredTarget } = target('left');
    expect(payload.leftItem).toMatchObject({ ...declaredTarget, imageUrl: undefined, approvalTargetImageReference: primaryPhotoUrl });
    expect(payload.useVisualFieldCompletion).toBe(false);
    expect(transport.dependencies.currentFinalRequest.current.left).toBe(payload.leftHistoricalTrendSales);
    expect(transport.dependencies.currentFinalRequest.current.right).toBe(payload.rightHistoricalTrendSales);
    expect(transport.dependencies.issuedFinalRequests.current.get(payload)).toBe('client-analysis-1');
    const second = transport.run();
    expect(second.leftHistoricalTrendSales[0].displayCorrelation.requestOccurrenceRef).toBe('client-analysis-2:item_a:intake:0');
  });

  it.each([[true, true], [true, false], [false, true], [false, false]])('includes only selected Iconic sides (left=%s, right=%s), never stale deselected rows', (leftSelected, rightSelected) => {
    const left = iconic('left'); const right = iconic('right');
    const payload = finalTransport({ leftSources: new Set(leftSelected ? ['iconic_auctions'] : []),
      rightSources: new Set(rightSelected ? ['iconic_auctions'] : []), leftIconicSales: [left], rightIconicSales: [right] }).run();
    expect(payload.leftHistoricalTrendSales.map((row: Sale) => row.provenanceToken)).toEqual(leftSelected ? [left.provenanceToken] : []);
    expect(payload.rightHistoricalTrendSales.map((row: Sale) => row.provenanceToken)).toEqual(rightSelected ? [right.provenanceToken] : []);
  });

  it('round-robins before the existing 120 cap so a large earlier source cannot drop either Iconic group', () => {
    const left = Object.freeze(Array.from({ length: 12 }, (_, index) => iconic('left', index)));
    const right = Object.freeze(Array.from({ length: 12 }, (_, index) => iconic('right', index)));
    const earlier = (side: Side) => Array.from({ length: 180 }, (_, index) => ({ title: `${side} Other source ${index}`,
      sourceId: 'the_card_api', price: 10.25, date: '2026-12-20', saleId: `${side}-other-${index}` }));
    const transport = finalTransport({ leftSources: new Set(['iconic_auctions', 'the_card_api']), rightSources: new Set(['iconic_auctions', 'the_card_api']),
      leftIconicSales: left, rightIconicSales: right, leftTheCardApiData: { sales: earlier('left') }, rightTheCardApiData: { sales: earlier('right') } });
    const payload = transport.run();
    for (const [side, iconicRows] of [['left', left], ['right', right]] as const) {
      const sent: Sale[] = payload[`${side}HistoricalTrendSales`];
      expect(sent).toHaveLength(120);
      expect(sent.filter(row => row.sourceId === 'iconic_auctions').map(row => row.provenanceToken)).toEqual(iconicRows.map(row => row.provenanceToken));
      expect(sent.filter(row => row.sourceId === 'the_card_api')).toHaveLength(120 - iconicRows.length);
      iconicRows.forEach((row, index) => {
        expect(sent[index * 2].saleId).toBe(`${side}-other-${index}`);
        expect(sent[index * 2 + 1].provenanceToken).toBe(row.provenanceToken);
        const { displayCorrelation: _receipt, ...fields } = sent[index * 2 + 1];
        expect(fields).toEqual(row);
      });
      expect(new Set(sent.map(row => row.displayCorrelation.requestOccurrenceRef)).size).toBe(120);
    }
    const balanced = transport.balanceSaleGroups([[], left, []]);
    expect(balanced).toEqual(left); balanced.forEach((row: Sale, index: number) => expect(row).toBe(left[index]));
  });

  it('runs the extracted normalizer while retaining the established Goldin/Hakes and real Sold-Comps/Mercari handoffs', () => {
    const goldin = { title: 'Goldin retained', price: 77.25, sourceId: 'goldin', date: '2026-12-20', provenanceToken: 'opaque-goldin-token' };
    const hakes = Object.freeze({ title: 'Hakes retained', price: 88.75, sourceId: 'hakes', evidenceDisposition: 'warning_review' });
    const sold = { title: 'Sold retained', price: 99.50, endedAt: '2026-12-21', itemId: 'sold-id', currency: 'USD' };
    const mercari = { title: 'Mercari context', price: 55.25, sourceId: 'mercari_sold_comps', requestedMode: 'sold' };
    const transport = finalTransport({ leftSources: new Set(['iconic_auctions', 'sold_comps', 'mercari_sold_comps']),
      leftIconicSales: [iconic('left')], leftGoldinSales: [goldin], leftHakesSales: [hakes],
      leftSoldCompsData: { listings: [sold] }, leftMercariSoldCompsData: { listings: [mercari] } });
    const sent: Sale[] = transport.run().leftHistoricalTrendSales;
    expect(sent.map(row => row.sourceId)).toEqual(['goldin', 'hakes', 'iconic_auctions', 'sold_comps', 'mercari_sold_comps']);
    expect(sent[0]).toMatchObject(transport.normalizeComparableSale(goldin, { sourceId: 'goldin', sourceLabel: 'Goldin Auction Results', marketplace: 'Goldin', priceBasis: 'sold' }));
    expect(sent[1]).toMatchObject(hakes);
    expect(sent[3]).toMatchObject(buildSoldCompsAnalysisSales({ listings: [sold] }, true)[0]);
    expect(sent[4]).toMatchObject(buildMercariAnalysisSales({ listings: [mercari] }, true)[0]);
  });

  it('retains native whole-dollar final profile rounding without rounding exact transported source cents', () => {
    const row = iconic('left');
    const payload = finalTransport({ leftIconicSales: [row] }).run();
    const normalized = normalizeAnalysisMarketSales(clone(payload.leftHistoricalTrendSales), NOW,
      { signingKey: KEY, target: target('left'), category: 'autographs', side: 'item_a' });
    const profile = buildMarketProfile(target('left'), normalized, null, NOW);
    expect(profile.primaryValue).toBe(Math.round(row.price));
    expect(profile.currentWindowSaleCount).toBe(1);
    expect(profile.comparables[0].price).toBe(6377.55);
    expect(payload.leftHistoricalTrendSales[0].price).toBe(6377.55);
  });
});

describe('Actual analysis lifecycle expressions retain both Iconic source inputs', () => {
  it.each(['left', 'right'] as const)('invalidates a selected %s Iconic price/date/disposition/token change, not an equivalent or deselected projection', side => {
    const left = iconic('left'); const right = iconic('right');
    const inputs = { leftIconicSales: [left], rightIconicSales: [right] };
    const original = finalTransport(inputs);
    const parsed = JSON.parse(original.lifecycleKey);
    expect(parsed.leftSourceInputs.iconic_auctions[0].provenanceToken).toBe(left.provenanceToken);
    expect(parsed.rightSourceInputs.iconic_auctions[0].provenanceToken).toBe(right.provenanceToken);
    expect(finalTransport(clone(inputs)).lifecycleKey).toBe(original.lifecycleKey);
    for (const change of [{ price: 1.01 }, { date: '2017-12-17T00:00:00.000Z' }, { evidenceDisposition: 'warning_review' }, { provenanceToken: 'changed-token' }]) {
      const next = finalTransport({ ...inputs, [`${side}IconicSales`]: [{ ...(side === 'left' ? left : right), ...change }] });
      expect(next.lifecycleKey).not.toBe(original.lifecycleKey);
      expect(isCurrentTestAiFinalRequest({ runId: 'request-1', lifecycleKey: original.lifecycleKey }, 'request-1', next.lifecycleKey)).toBe(false);
      const deselected = { ...inputs, [`${side}Sources`]: new Set() };
      expect(finalTransport({ ...deselected, [`${side}IconicSales`]: [{ price: 1.01 }] }).lifecycleKey).toBe(finalTransport(deselected).lifecycleKey);
    }
    const swapped = finalTransport({ leftIconicSales: [right], rightIconicSales: [left] });
    expect(swapped.lifecycleKey).not.toBe(original.lifecycleKey);
  });
});
