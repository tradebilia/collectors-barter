import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEligibleTestAiSources, TEST_AI_SOURCE_APPLICABILITY } from '../shared/testAiSourceApplicability';
import { isSandboxSpecialistSourceApplicable, SANDBOX_SPECIALIST_SOURCES } from '../shared/sandboxSpecialistSources';
import { PERMISSION_PENDING_MARKET_SOURCES } from '../shared/permissionPendingMarketSources';
import { isSandboxSiteBlockedSource } from '../shared/sandboxBlockedSources';
import { COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isCollectionLotItemType, isCoinSetTarget } from '../shared/testAiItemType';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import * as retirement from '../shared/testAiRetiredSources';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';

const forbidden = vi.hoisted(() => ({ db: vi.fn(() => { throw new Error('Movies exclusions prohibit database access'); }) }));
vi.mock('./db', () => ({ getDb: forbidden.db, requireDb: forbidden.db }));
import { testAIRouter, testAiEvidenceSummarySchema } from './testAIRouter';

const page = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
function runtime(restoreMovies = false) {
  const file = ts.createSourceFile('TestAI.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(['PERMISSION_PENDING_SOURCE_REGISTRY', 'DATA_SOURCES', 'SOURCE_GROUPS', 'SOURCE_TEST_RESULTS',
    'SOURCE_COVERAGE_CONFIRMED_MATCHES', 'SOURCE_COVERAGE_CATEGORY_ORDER', 'SOURCE_COVERAGE_EXCLUDED_PENDING_SOURCE_IDS',
    'normalizeCoverageCategory', 'formatCoverageCategory', 'SourceSelector', 'SourceCoverageTracker']);
  const definitions = file.statements.filter(statement => ts.isFunctionDeclaration(statement)
    ? !!statement.name && wanted.has(statement.name.text)
    : ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && wanted.has(declaration.name.text)));
  const memos: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && ['leftSourcesEnabled', 'rightSourcesEnabled'].includes(node.name.text)) memos.push(`const ${node.getText(file)};`);
    ts.forEachChild(node, visit);
  };
  visit(file); expect(memos).toHaveLength(2);
  const code = definitions.map(statement => statement.getText(file)).join('\n') + `
    function enabled(leftSources, rightSources, leftCategory, rightCategory) {
      const leftItem = { category: leftCategory }, rightItem = { category: rightCategory };
      const leftIsCollectionLot = false, rightIsCollectionLot = false, useMemo = calculate => calculate();
      ${memos.join('\n')}
      return [leftSourcesEnabled, rightSourcesEnabled];
    }
    return { SourceSelector, SourceCoverageTracker, enabled };`;
  const restore = <T extends { categories: '*' | readonly string[] }>(row: T) => ({ ...row, categories: row.categories === '*' ? '*' : [...row.categories, 'movies'] });
  const applicability = restoreMovies ? TEST_AI_SOURCE_APPLICABILITY.map(row => ['hakes', 'weiss'].includes(row.sourceId) ? restore(row) : row) : TEST_AI_SOURCE_APPLICABILITY;
  const specialists = restoreMovies ? SANDBOX_SPECIALIST_SOURCES.map(row => ['hakes', 'weiss'].includes(row.id) ? restore(row) : row) : SANDBOX_SPECIALIST_SOURCES;
  const dependencies = { React, PERMISSION_PENDING_MARKET_SOURCES, SANDBOX_SPECIALIST_SOURCES: specialists,
    TEST_AI_SOURCE_APPLICABILITY: applicability, isSandboxSiteBlockedSource, getEligibleTestAiSources, isCollectionLotItemType,
    isCoinSetTarget, COLLECTION_LOT_NOT_COMPARABLE_MESSAGE, isTestAiSourceExcludedForCategory: (retirement as any).isTestAiSourceExcludedForCategory };
  const javascript = ts.transpileModule(code, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies)) as {
    SourceSelector: React.ComponentType<any>; SourceCoverageTracker: React.ComponentType;
    enabled: (left: Set<string>, right: Set<string>, leftCategory: string, rightCategory: string) => Set<string>[];
  };
}

afterEach(() => { expect(forbidden.db).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Movies-only Hake’s and Weiss exclusions', () => {
  it.each(['movies', ' Movies ', 'MOVIES'])('removes both registries for %s without losing Goldin', category => {
    const ids = getEligibleTestAiSources({ category, hasTitle: true }).map(row => row.sourceId);
    expect(ids).not.toContain('hakes'); expect(ids).not.toContain('weiss'); expect(ids).toContain('goldin');
    for (const id of ['hakes', 'weiss']) expect(isSandboxSpecialistSourceApplicable(id, category)).toBe(false);
  });

  it.each(['autographs', 'comics', 'sports_cards', 'pokemon', 'music', 'vintage_toys', 'disney_pins'])('retains both providers for %s', category => {
    const ids = getEligibleTestAiSources({ category, hasTitle: true }).map(row => row.sourceId);
    for (const id of ['hakes', 'weiss']) { expect(ids).toContain(id); expect(isSandboxSpecialistSourceApplicable(id, category)).toBe(true); }
  });

  it('renders the actual Movies selector without either source, preserving them for Autographs', () => {
    const app = runtime();
    const selector = (category: string) => renderToStaticMarkup(React.createElement(app.SourceSelector, {
      enabled: new Set(['hakes', 'weiss', 'goldin']), onChange: () => {}, side: 'left', item: { title: 'Collectible', category },
    }));
    expect(selector('movies')).not.toMatch(/Hake&#x27;s Auction Results|Weiss Auctions/);
    expect(selector('movies')).toContain('Goldin Auction Results'); expect(selector('movies')).toContain('confirmed match');
    expect(selector('autographs')).toContain('Hake&#x27;s Auction Results'); expect(selector('autographs')).toContain('Weiss Auctions');
  });

  it('filters both real source memo owners by item category, retaining the same saved selections for other categories', () => {
    const selected = new Set(['hakes', 'weiss', 'goldin', 'ebay_active']);
    const app = runtime();
    expect(app.enabled(selected, selected, 'movies', 'autographs').map(value => [...value])).toEqual([
      ['goldin', 'ebay_active'], ['hakes', 'weiss', 'goldin', 'ebay_active'],
    ]);
    expect(app.enabled(selected, selected, 'comics', 'MOVIES').map(value => [...value])).toEqual([
      ['hakes', 'weiss', 'goldin', 'ebay_active'], ['goldin', 'ebay_active'],
    ]);
    expect([...selected]).toEqual(['hakes', 'weiss', 'goldin', 'ebay_active']);
  });

  it.each(['hakes', 'weiss'])('rejects stale Movies %s requests through the actual RPC before HTTP or DB access', async sourceId => {
    const fetch = vi.fn(() => { throw new Error('Excluded Movies source must not fetch'); }); vi.stubGlobal('fetch', fetch);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: {} as any, res: {} as any });
    const result = await caller.getSpecialistMarketplaceData({ sourceId: sourceId as 'hakes' | 'weiss', title: 'Rambo', category: 'movies' });
    expect(result.status).not.toBe('success'); expect(result.sales).toEqual([]); expect(result.context).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('removes exactly two Movies pending sources from real coverage with all other sections unchanged', () => {
    const app = runtime(), before = runtime(true);
    const markup = renderToStaticMarkup(React.createElement(app.SourceCoverageTracker));
    const previous = renderToStaticMarkup(React.createElement(before.SourceCoverageTracker));
    expect(markup).toContain('40 matched'); expect(markup).toContain('44 pending'); expect(previous).toContain('46 pending');
    const [matching, pending] = markup.split('Pending sources to check'); const [oldMatching, oldPending] = previous.split('Pending sources to check');
    expect(matching).toBe(oldMatching);
    const section = (html: string, category: string) => html.match(new RegExp(`<h4[^>]*>${category}<\\/h4>([\\s\\S]*?)(?=<h4\\b|$)`))?.[1] ?? '';
    expect(section(matching, 'Movies').match(/>Matched<\/span>/g)).toHaveLength(4);
    expect(section(pending, 'Movies').match(/>Pending<\/span>/g)).toHaveLength(1);
    expect(section(pending, 'Movies')).not.toMatch(/Hake|Weiss/); expect(section(pending, 'Movies')).toContain('Poster Auctions International');
    for (const category of ['Comics', 'Sports Cards', 'Vintage Toys', 'Video Games', 'Stamps', 'Coins', 'Pokemon', 'Music', 'Autographs', 'Disney Pins']) expect(section(pending, category)).toBe(section(oldPending, category));
  });

  it.each(['movies', 'autographs'])('applies the category boundary in real %s evidence normalization and server transport', category => {
    const sources = [
      { id: 'hakes', label: "Hake's Auction Results", kind: 'market_historical' as const, status: 'not_found' as const },
      { id: 'weiss', label: 'Weiss Auctions', kind: 'market_historical' as const, status: 'not_found' as const },
      { id: 'goldin', label: 'Goldin', kind: 'market_historical' as const, status: 'not_found' as const },
    ];
    const expected = category === 'movies' ? ['goldin'] : ['hakes', 'weiss', 'goldin'];
    const summary = normalizeTestAiEvidence({ title: 'Collectible', category }, sources);
    expect(summary.sources.map(row => row.id)).toEqual(expected);
    const stale = { ...normalizeTestAiEvidence({ title: 'Collectible', category }, []),
      sources: sources.map(row => ({ ...row, role: 'historical_context' })),
      alignedSources: [{ id: 'weiss', label: 'Weiss Auctions', fields: ['title'] }],
      reviewFlags: [{ kind: 'material', sourceId: 'hakes', sourceLabel: "Hake's Auction Results", message: "Hake's Auction Results: title conflict" }],
      marketEvidence: ['Weiss Auctions: old context', 'Goldin: retained context'],
    };
    const received = testAiEvidenceSummarySchema.parse(stale);
    expect(received.sources.map(row => row.id)).toEqual(expected);
    if (category === 'movies') { expect(received.alignedSources).toEqual([]); expect(received.reviewFlags).toEqual([]); expect(received.marketEvidence).toEqual(['Goldin: retained context']); }
    else { expect(received.alignedSources).toHaveLength(1); expect(received.reviewFlags).toHaveLength(1); expect(received.marketEvidence).toHaveLength(2); }
  });

  it.each(['hakes', 'weiss'] as const)('excludes both raw and canonically signed %s rows only for Movies, including forged source labels', sourceId => {
    const now = new Date('2026-12-31T12:00:00Z'), signingKey = 'movies-marketplace-exclusion-test-signing-key';
    const observation = { title: 'Collectible', price: 100, currency: 'USD', date: '2026-12-01', sourceId,
      saleId: `${sourceId}-test-lot`, saleStatus: 'completed' as const, priceBasis: 'hammer' as const };
    const sealed = sealCanonicalObservation(sourceId, observation, { acquiredAt: now, signingKey });
    const signed = { ...observation, provenanceToken: sealed.provenanceToken };
    expect(verifyCanonicalObservation(signed, { now, signingKey }).verified).toBe(true);
    const disguised = { ...signed, sourceId: 'sold_comps', marketplace: 'eBay', sourceLabel: 'eBay Sold-Comps' };
    for (const row of [observation, signed, disguised]) {
      expect(normalizeAnalysisMarketSales([row], now, { category: 'movies', signingKey })).toEqual([]);
      expect(normalizeAnalysisMarketSales([row], now, { category: 'autographs', signingKey })).toHaveLength(1);
      expect(normalizeAnalysisMarketSales([row], now, { category: 'comics', signingKey })).toHaveLength(1);
    }
  });

  it('binds the real Item A audit to Movies even when a stale summary claims Autographs', async () => {
    const old = normalizeTestAiEvidence({ title: 'Collectible', category: 'autographs' }, [
      { id: 'hakes', label: "Hake's Auction Results", kind: 'market_historical', status: 'not_found' },
      { id: 'weiss', label: 'Weiss Auctions', kind: 'market_historical', status: 'not_found' },
    ]);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: {} as any, res: {} as any });
    const result = await caller.auditItemValuation({ item: { title: 'Collectible', category: 'movies' }, sales: [], evidenceSummary: old });
    expect(JSON.stringify(result)).not.toMatch(/hakes|hake['’]s|weiss/i);
    expect(result.snapshot.profile.comparables).toEqual([]);
    expect(retirement.excludeRetiredTestAiIdentityGate({ materialFlags: ['Weiss Auctions: title conflict', 'Goldin: grade conflict'],
      materialReviewRequired: true, sourceAlignmentStatus: 'conflicted' }, 'movies').materialFlags).toEqual(['Goldin: grade conflict']);
    expect(retirement.excludeRetiredTestAiIdentityGate({ materialFlags: ['Weiss Auctions: title conflict'], materialReviewRequired: true },
      'autographs').materialFlags).toEqual(['Weiss Auctions: title conflict']);
  });

  it('recognizes exact source labels but never globally retires either marketplace', () => {
    const exclude = (retirement as any).isTestAiSourceExcludedForCategory;
    for (const id of ['hakes', "Hake's Auction Results", 'Hake’s Auction Results', 'weiss', 'Weiss Auctions']) {
      expect(exclude(id, 'Movies')).toBe(true); expect(exclude(id, 'autographs')).toBe(false); expect(retirement.isRetiredTestAiSource(id)).toBe(false);
    }
    for (const id of ['goldin', 'poster_auctions', 'weissman', 'hakes_custom']) expect(exclude(id, 'movies')).toBe(false);
    expect(exclude('wikidata', 'movies')).toBe(true); expect(exclude('wikidata', 'autographs')).toBe(true);
  });
});
