// @vitest-environment jsdom
/** Offline regression: execute the actual whole marketplace component and its
 * actual batching declarations, not a copied loop. Only mutation transport and
 * child UI are inert. No router, database, provider, browser or model is loaded. */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { buildEbayVisualReviewListings, sortMetadataRankedCandidates } from '../shared/testAiRankingDisplay';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups, mergeEbayCandidateDisplayData, mergeVisualReviewDisplayBatches } from '../shared/testAiCandidateLedger';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { buildStructuredItemQuery, normalizeTestAiGrade, resolveTestAiGradingCompany } from '../shared/testAiCriteria';

type Row = Record<string, any>;
type Pending = { input: Row; resolve: (value: any) => void; reject: (error: Error) => void };
const text = readFileSync(resolve(import.meta.dirname, '../client/src/pages/TestAI.tsx'), 'utf8');
const source = ts.createSourceFile('TestAI.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const wanted = new Set(['EbayActiveSection', 'VISUAL_REVIEW_CLIENT_BATCH_SIZE', 'VISUAL_REVIEW_CLIENT_MAX_BATCHES',
  'VISUAL_REVIEW_CLIENT_TARGET_MATCHES', 'countAcceptedVisualMatches', 'computeClientVisualMatchMetrics',
  'mergeVisualReviewBatches', 'mergeEbayVisualReviewDisplayData', 'mergeMasterCandidates']);
const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node)
  ? Boolean(node.name && wanted.has(node.name.text))
  : ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && wanted.has(declaration.name.text)));
const names = declarations.flatMap(node => ts.isFunctionDeclaration(node) ? [node.name!.text]
  : (node as ts.VariableStatement).declarationList.declarations.map(declaration => declaration.name.getText(source)));
if ([...wanted].some(name => !names.includes(name))) throw new Error('Actual page cap declarations missing');
const printer = ts.createPrinter();
const js = ts.transpileModule(declarations.map(node => printer.printNode(ts.EmitHint.Unspecified, node, source)).join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React },
}).outputText;
let root: Root;
let container: HTMLDivElement;
let calls: Pending[];
let observed: Array<Row | null>;
let masterRows: Row[];
let oversizedDto: Row[] | undefined;
const inert = () => null;
const passChildren = ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children);
const dependencies = {
  React, useState: React.useState, useMemo: React.useMemo, useEffect: React.useEffect, useRef: React.useRef,
  trpc: { testAI: { reviewEbayVisualData: { useMutation: () => ({ mutateAsync: (input: Row) => new Promise((resolve, reject) => calls.push({ input, resolve, reject })) }) } } },
  // Normal cases use the real DTO. One explicit oversize seam independently
  // exercises the five-batch fail-safe even though normal DTOs stop at 30 rows.
  buildEbayVisualReviewListings: (data: Row) => oversizedDto ?? buildEbayVisualReviewListings(data),
  buildStructuredItemQuery, normalizeTestAiGrade, resolveTestAiGradingCompany,
  collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups, mergeEbayCandidateDisplayData,
  mergeVisualReviewDisplayBatches, currentMarketContextAdmission, sortRankedCandidates: sortMetadataRankedCandidates,
  formatCandidateDisplayPrice: () => 'Synthetic price', sourceRetainedEmptyMessage: () => 'No rows',
  Spinner: inert, TestAiSafeImage: inert, ProcessCompleteNotice: inert, TestAiSourcePopulationSummary: inert,
  TestAiSourceMetricSummary: inert, MarketplaceVisualReview: inert, TestAiDecisionSection: passChildren,
  CandidateMasterList: ({ listings }: { listings: Row[] }) => { masterRows = listings; return null; },
};
const EbayActiveSection = new Function(...Object.keys(dependencies), `${js}\nreturn EbayActiveSection;`)(...Object.values(dependencies)) as React.ComponentType<any>;
const item = { id: 1, title: 'Synthetic target', category: 'coins', primaryPhotoUrl: 'https://synthetic.invalid/target.jpg' };
const rows = (length: number): Row[] => Array.from({ length }, (_, index) => ({
  id: String(index), title: `Synthetic candidate ${index}`, imageUrl: `https://synthetic.invalid/${index}.jpg`, price: 100,
  imageUrls: Array.from({ length: 5 }, (_, photo) => `https://synthetic.invalid/${index}/${photo}.jpg`),
  metadataRanking: { populationId: 'full', sourceId: 'ebay_active', occurrenceKey: `full/${index}`, rank: index + 1, populationSize: length },
  metadataMatchRank: index + 1,
}));
const onVisualReviewData = (value: Row | null) => { observed.push(value); };
async function render(data: Row, side: 'left' | 'right' = 'left', target: Row = item) {
  await act(async () => root.render(React.createElement(EbayActiveSection, { data, item: target, side, isLoading: false, onVisualReviewData })));
}
async function respond(index: number, statuses: string[] = []) {
  const pending = calls[index]; expect(pending).toBeDefined();
  await act(async () => pending.resolve({ listings: pending.input.listings.map((row: Row, offset: number) => ({ ...row,
    visualReviewStatus: statuses[offset] ?? 'mismatch',
    visualReviewFinalDecision: statuses[offset] === 'match' ? 'match' : statuses[offset] === 'unreadable' ? 'inconclusive' : 'no_match',
  })), visualFilter: { status: 'completed', contextListings: [] } }));
}
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls = []; observed = []; masterRows = []; oversizedDto = undefined;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden'); }));
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  expect(fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('actual bounded legacy client visual queue', () => {
  it.each(['left', 'right'] as const)('%s dispatches only the first 30 rows in tens, retaining the complete display ledger', async side => {
    const population = rows(75); const data = { listings: population, visualReviewTargetMetadata: 'Synthetic target metadata' };
    await render(data, side);
    for (let index = 0; index < 3; index++) {
      expect(calls).toHaveLength(index + 1);
      expect(calls[index].input.listings).toHaveLength(10);
      expect(calls[index].input.reviewDeadlineAt).toBe(1_120_000);
      expect(calls[index].input.listings[0].id).toBe(String(index * 10));
      expect(calls[index].input.listings.every((row: Row) => row.imageUrls.length <= 3)).toBe(true);
      await respond(index);
    }
    expect(calls).toHaveLength(3);
    expect(masterRows).toHaveLength(75);
    expect(masterRows.at(-1)?.metadataMatchRank).toBe(75);
    expect(data.listings[74].imageUrls).toHaveLength(5);
    expect(observed.at(-1)?.visualMatchMetrics).toBeNull();
  });

  it('independently stops after at most five batches even if a transport DTO is oversized', async () => {
    oversizedDto = rows(75);
    await render({ listings: oversizedDto, visualReviewTargetMetadata: 'Synthetic metadata' });
    for (let index = 0; index < 5; index++) await respond(index);
    expect(calls).toHaveLength(5);
    expect(calls.flatMap(call => call.input.listings)).toHaveLength(50);
    expect(masterRows).toHaveLength(75);
  });

  it('stops at three legacy accepted results across batches, without granting rough/unreceipted matches pricing admission', async () => {
    await render({ listings: rows(30), visualReviewTargetMetadata: 'Synthetic metadata' });
    await respond(0, ['match', 'rough_match']); expect(calls).toHaveLength(2);
    await respond(1, ['match']); expect(calls).toHaveLength(2);
    expect(observed.at(-1)?.listings.filter((row: Row) => ['match', 'rough_match'].includes(row.visualReviewStatus))).toHaveLength(3);
    expect(observed.at(-1)?.visualMatchMetrics).toBeNull();
    expect(masterRows).toHaveLength(30);
  });

  it('reuses one 120-second deadline and stops starting batches at the exact budget boundary', async () => {
    await render({ listings: rows(30), visualReviewTargetMetadata: 'Synthetic metadata' });
    vi.mocked(Date.now).mockReturnValue(1_119_999);
    await respond(0); expect(calls).toHaveLength(2);
    expect(calls[1].input.reviewDeadlineAt).toBe(1_120_000);
    vi.mocked(Date.now).mockReturnValue(1_120_000);
    await respond(1); expect(calls).toHaveLength(2);
    expect(masterRows).toHaveLength(30);
    expect(observed.at(-1)?.visualMatchMetrics).toBeNull();
  });

  it.each([0, 1])('stops on a terminal failure after %i successful batches, retaining all unfinished rows', async completed => {
    await render({ listings: rows(30), visualReviewTargetMetadata: 'Synthetic metadata' });
    for (let index = 0; index < completed; index++) await respond(index);
    await act(async () => calls[completed].reject(new Error('Synthetic terminal failure')));
    expect(calls).toHaveLength(completed + 1);
    expect(masterRows).toHaveLength(30);
    expect(container.textContent).toContain('Synthetic terminal failure');
  });

  it('suppresses legacy mutation dispatch for completed server review or missing target images', async () => {
    const population = rows(30);
    await render({ listings: population, visualReviewTargetMetadata: 'Synthetic metadata', visualFilter: { status: 'completed' } });
    expect(calls).toHaveLength(0);
    await render({ listings: population, visualReviewTargetMetadata: 'Synthetic metadata' }, 'left', { ...item, primaryPhotoUrl: undefined });
    expect(calls).toHaveLength(0);
  });

  it('ignores a stale in-flight result after the legacy run is disabled', async () => {
    const data = { listings: rows(30), visualReviewTargetMetadata: 'Synthetic metadata' };
    await render(data); expect(calls).toHaveLength(1);
    await render({ ...data, visualFilter: { status: 'completed' } });
    await respond(0, ['match', 'match', 'match']);
    expect(calls).toHaveLength(1);
    expect(observed.at(-1)?.candidateDisplayBatch).toBeUndefined();
  });
});
