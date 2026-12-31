import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEligibleTestAiSources, TEST_AI_SOURCE_APPLICABILITY } from '../shared/testAiSourceApplicability';
import { SANDBOX_SPECIALIST_SOURCES } from '../shared/sandboxSpecialistSources';
import { PERMISSION_PENDING_MARKET_SOURCES } from '../shared/permissionPendingMarketSources';
import { isSandboxSiteBlockedSource } from '../shared/sandboxBlockedSources';
import { COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isCollectionLotItemType, isCoinSetTarget } from '../shared/testAiItemType';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { containsRetiredTestAiSourceReference, excludeRetiredTestAiIdentityGate, isRetiredTestAiSource, isTestAiSourceExcludedForCategory } from '../shared/testAiRetiredSources';

const forbidden = vi.hoisted(() => ({ db: vi.fn(() => { throw new Error('Wikidata removal tests prohibit database access'); }) }));
vi.mock('./db', () => ({ getDb: forbidden.db, requireDb: forbidden.db }));
import { testAIRouter, testAiEvidenceSummarySchema } from './testAIRouter';

const source = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');

/** Execute unchanged app definitions and both existing registered-source memo owners. */
function actualSourceRuntime() {
  const file = ts.createSourceFile('TestAI.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(['PERMISSION_PENDING_SOURCE_REGISTRY', 'DATA_SOURCES', 'SOURCE_GROUPS', 'SOURCE_TEST_RESULTS',
    'SOURCE_COVERAGE_CONFIRMED_MATCHES', 'normalizeCoverageCategory', 'SourceSelector']);
  const definitions = file.statements.filter(statement => ts.isFunctionDeclaration(statement)
    ? !!statement.name && wanted.has(statement.name.text)
    : ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && wanted.has(declaration.name.text)));
  const enabledMemoOwners: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && ['leftSourcesEnabled', 'rightSourcesEnabled'].includes(node.name.text)) {
      enabledMemoOwners.push(`const ${node.getText(file)};`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  expect(enabledMemoOwners).toHaveLength(2);
  const extracted = definitions.map(statement => statement.getText(file)).join('\n')
    + `\nfunction registeredSelections(leftSources, rightSources) {
      const leftIsCollectionLot = false, rightIsCollectionLot = false;
      const leftItem = { category: 'movies' }, rightItem = { category: 'autographs' };
      const useMemo = calculate => calculate();
      ${enabledMemoOwners.join('\n')}
      return [leftSourcesEnabled, rightSourcesEnabled];
    }\nreturn { DATA_SOURCES, SourceSelector, registeredSelections };`;
  const javascript = ts.transpileModule(extracted, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
  const dependencies = { React, PERMISSION_PENDING_MARKET_SOURCES, SANDBOX_SPECIALIST_SOURCES, isSandboxSiteBlockedSource,
    getEligibleTestAiSources, isCollectionLotItemType, isCoinSetTarget, COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isTestAiSourceExcludedForCategory };
  return new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies)) as {
    DATA_SOURCES: Record<string, { label: string }>;
    SourceSelector: React.ComponentType<any>;
    registeredSelections: (left: Set<string>, right: Set<string>) => Set<string>[];
  };
}

afterEach(() => {
  expect(forbidden.db).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Wikidata removal from Movies and Autographs Trade AI', () => {
  it.each(['movies', 'Movies', ' autographs ', 'Autographs'])('removes source eligibility for %s, preserving its marketplaces', category => {
    const ids = getEligibleTestAiSources({ category, hasTitle: true }).map(row => row.sourceId);
    expect(ids).not.toContain('wikidata');
    expect(ids).toEqual(expect.arrayContaining(['ebay_active', 'sold_comps', 'mercari_sold_comps', 'goldin']));
  });

  it.each(['movies', 'autographs'])('renders the actual %s selector without Wikidata even if an old tab selected it', category => {
    const runtime = actualSourceRuntime();
    const markup = renderToStaticMarkup(React.createElement(runtime.SourceSelector, {
      enabled: new Set(['wikidata', 'goldin']), onChange: () => {}, side: 'left', item: { title: 'Collectible', category },
    }));
    expect(markup).not.toMatch(/wikidata/i);
    expect(markup).toContain('Goldin Auction Results');
    expect(markup).toContain('confirmed match');
    expect(markup).toContain('Smithsonian Stamp Reference');
    expect(runtime.DATA_SOURCES).not.toHaveProperty('wikidata');
  });

  it('filters stale selected IDs on both actual Item A and Item B owners without removing a retained source', () => {
    const runtime = actualSourceRuntime();
    const left = new Set(['wikidata', 'goldin', 'ebay_active']);
    const right = new Set(['wikidata', 'sold_comps']);
    expect(runtime.registeredSelections(left, right).map(set => [...set])).toEqual([['goldin', 'ebay_active'], ['sold_comps']]);
    expect([...left]).toEqual(['wikidata', 'goldin', 'ebay_active']);
    expect([...right]).toEqual(['wikidata', 'sold_comps']);
  });

  it('has no remaining Trade AI query hook, panel, packet, factual field or loading projection', () => {
    expect(source).not.toMatch(/wikidata/i);
    expect(TEST_AI_SOURCE_APPLICABILITY.some(row => String(row.sourceId) === 'wikidata')).toBe(false);
    expect(source).toContain('trpc.testAI.getSmithsonianStampReference.useQuery');
    expect(source).toContain('trpc.testAI.getIgdbGameMetadata.useQuery');
  });

  it.each(['movies', 'autographs'])('rejects old direct %s Wikidata RPC calls before any HTTP or DB lookup', async category => {
    const fetch = vi.fn(() => { throw new Error('Removed endpoint must not fetch'); });
    vi.stubGlobal('fetch', fetch);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: {} as any, res: {} as any });
    await expect((caller as any).getWikidataMetadata({ query: 'Collectible', category })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(fetch).not.toHaveBeenCalled();
    expect(Object.keys(testAIRouter._def.procedures)).not.toContain('getWikidataMetadata');
    expect(Object.keys(testAIRouter._def.procedures)).toEqual(expect.arrayContaining(['getSmithsonianStampReference', 'getNumistaCoinData', 'getSpecialistMarketplaceData']));
  });

  it.each(['movies', 'autographs'])('excludes stale Wikidata fields from real %s evidence normalization', category => {
    const summary = normalizeTestAiEvidence({ title: 'Collectible', category }, [
      { id: 'wikidata', label: 'Wikidata Metadata', kind: 'reference', status: 'success', fields: { title: 'Unrelated factual title' } },
      { id: 'goldin', label: 'Goldin', kind: 'market_historical', status: 'not_found' },
    ]);
    expect(summary.sources.map(row => row.id)).toEqual(['goldin']);
    expect(JSON.stringify(summary)).not.toMatch(/wikidata|Unrelated factual title/i);
  });

  it.each(['movies', 'autographs'])('sanitizes stale %s evidence through the real server transport schema', category => {
    const retained = normalizeTestAiEvidence({ title: 'Collectible', category }, [
      { id: 'goldin', label: 'Goldin', kind: 'market_historical', status: 'not_found' },
    ]);
    const stale = { ...retained,
      sources: [...retained.sources, { id: 'wikidata', label: 'Wikidata Metadata', kind: 'reference', role: 'reference_context', status: 'success' }],
      alignedSources: [...retained.alignedSources, { id: 'wikidata', label: 'Wikidata Metadata', fields: ['title'] }],
      reviewFlags: [...retained.reviewFlags, { kind: 'material', sourceId: 'wikidata', sourceLabel: 'Wikidata Metadata', message: 'Wikidata: title conflict' }],
      marketEvidence: [...retained.marketEvidence, 'Source: Wikidata Metadata'],
    };
    const received = testAiEvidenceSummarySchema.parse(stale);
    expect(received.sources.map(row => row.id)).toEqual(['goldin']);
    expect(JSON.stringify(received)).not.toMatch(/wikidata/i);
    expect(received.reviewFlags).toEqual(retained.reviewFlags);
  });

  it('reuses existing stale-source material-flag sanitation without suppressing genuine retained-source conflicts', () => {
    expect(excludeRetiredTestAiIdentityGate({ materialFlags: ['Wikidata Metadata: title conflict', 'Goldin: grade conflict'],
      materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' })).toEqual({ materialFlags: ['Goldin: grade conflict'],
      materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' });
    expect(excludeRetiredTestAiIdentityGate({ materialFlags: ['Wikidata: title conflict'], materialReviewRequired: true,
      sourceAlignmentStatus: 'conflicted' })).toEqual({ materialFlags: [], materialReviewRequired: false, sourceAlignmentStatus: 'unavailable' });
    for (const id of ['wikidata', 'Wikidata Metadata', ' wikidata_metadata ']) expect(isRetiredTestAiSource(id)).toBe(true);
    for (const id of ['goldin', 'smithsonian', 'hipstamp', 'wikidatabase']) expect(isRetiredTestAiSource(id)).toBe(false);
    expect(isRetiredTestAiSource('hipstamp_sold')).toBe(true);
    expect(containsRetiredTestAiSourceReference('Source: Wikidata Metadata')).toBe(true);
    expect(containsRetiredTestAiSourceReference('wikidatabase record')).toBe(false);
  });
});
