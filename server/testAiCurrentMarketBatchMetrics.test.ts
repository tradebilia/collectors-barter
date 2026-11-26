import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const seams = vi.hoisted(() => ({
  model: vi.fn<(...args: any[]) => Promise<any>>(async () => { throw new Error('Unexpected model call'); }),
  network: vi.fn(() => { throw new Error('Live network forbidden'); }),
  db: vi.fn(() => { throw new Error('Database forbidden'); }),
}));
vi.mock('./_core/llm', () => ({ invokeLLM: seams.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'batch-metric-offline-only', appId: 'offline' } }));
vi.mock('./db', () => ({ getDb: seams.db, requireDb: seams.db }));
import { testAIRouter, computeVisualMatchMetrics } from './testAIRouter';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { createNotDispatchedVisualExecution } from '../shared/testAiVisualExecution';

// Execute the actual page's function declarations, not duplicated predicates.
// This isolates the pure legacy batch helpers from React/auth/provider startup.
const page = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('TestAI.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['countAcceptedVisualMatches', 'computeClientVisualMatchMetrics', 'mergeVisualReviewBatches'];
const definitions = ast.statements.filter((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && names.includes(node.name?.text ?? '')).map(node => node.getText(ast)).join('\n');
const js = ts.transpileModule(definitions, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const client = new Function('currentMarketContextAdmission', 'mergeCandidateDisplayGroups', 'collectEbayCandidateDisplayOccurrences', `${js}\nreturn { ${names.join(', ')} };`)(currentMarketContextAdmission, mergeCandidateDisplayGroups, collectEbayCandidateDisplayOccurrences);
const receipt = (verdict = 'match') => ({ version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
  identity: { origin: 'visual', result: verdict === 'match' ? 'match' : 'manual_unknown', reviewVerdict: verdict },
  attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] });
const matched = (id: string, price: any = 220) => ({ id, title: 'Example collectible', sourceId: 'ebay_active', sourceRole: 'asking_price_context',
  saleStatus: 'active', priceBasis: 'asking', price, currency: 'USD', imageUrl: 'https://example.test/candidate.jpg',
  visualReviewStatus: 'match', visualExecution: receipt(), metadataOriginOccurrenceKey: `ebay_active:batch:${id}` });
const missing = (id: string, price = 180) => ({ ...matched(id, price), imageUrl: undefined, visualReviewStatus: 'not_reviewed',
  visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable') });
afterEach(() => { expect(seams.network).not.toHaveBeenCalled(); expect(seams.db).not.toHaveBeenCalled(); vi.unstubAllGlobals(); seams.model.mockReset(); });

describe('legacy operational stop is separate from Current Market Context admission', () => {
  it('stops after the same first three rough results without admitting them or sending an extra batch', () => {
    const rough = [1, 2, 3].map(i => ({ ...matched(`rough-${i}`), visualReviewStatus: 'rough_match', visualExecution: receipt('rough_match') }));
    expect(client.countAcceptedVisualMatches({ listings: rough })).toBe(3);
    expect(rough.every(row => !currentMarketContextAdmission(row).eligible)).toBe(true);
    const sendBatch = vi.fn();
    for (const batch of [{ listings: rough }, { listings: [matched('next')] }]) {
      sendBatch(batch);
      if (client.countAcceptedVisualMatches(batch) >= 3) break;
    }
    expect(sendBatch).toHaveBeenCalledTimes(1);
  });
  it('does not count a missing-image context exception as an operational image response', () => {
    expect(currentMarketContextAdmission(missing('no-image')).eligible).toBe(true);
    expect(client.countAcceptedVisualMatches({ listings: [missing('no-image')] })).toBe(0);
  });
});

describe('server and legacy client asking metrics use the same retained cohort', () => {
  it.each([220, { value: '220' }])('accepts both supported price DTO shapes without changing global metrics: %j', price => {
    const rows = [matched('yes', price), missing('absent'), { ...matched('rough', 9999), visualReviewStatus: 'rough_match', visualExecution: receipt('rough_match') }];
    expect(computeVisualMatchMetrics(rows)).toMatchObject({ count: 2, avg: 200, median: 200, min: 180, max: 220 });
    expect(client.computeClientVisualMatchMetrics(rows)).toMatchObject({ count: 2, avg: 200, median: 200, min: 180, max: 220 });
  });
  it('includes missing-image context across batches exactly once without changing primary listing membership', () => {
    const first = { listings: [matched('yes')], visualFilter: { contextListings: [missing('first')], status: 'applied' } };
    const second = { listings: [], visualFilter: { contextListings: [missing('second', 200)], status: 'applied' } };
    const merged = client.mergeVisualReviewBatches([first, second]);
    expect(merged.listings).toHaveLength(1);
    expect(merged.visualFilter.contextListings).toHaveLength(2);
    expect(merged.visualMatchMetrics).toMatchObject({ count: 3, avg: 200, min: 180, max: 220 });
    expect(client.countAcceptedVisualMatches(merged)).toBe(1);
  });
  it('merges repeated retained projections without counting the same candidate twice', () => {
    const row = missing('shared');
    const merged = client.mergeVisualReviewBatches([{ listings: [matched('yes')], visualFilter: { contextListings: [row] } }, { listings: [], visualFilter: { contextListings: [{ ...row }] } }]);
    expect(merged.visualFilter.contextListings).toHaveLength(1);
    expect(merged.visualMatchMetrics).toMatchObject({ count: 2, avg: 200, min: 180, max: 220 });
  });
  it('actual review RPC includes executor-produced no-image context beside a matched numeric-price listing with one model call', async () => {
    vi.stubGlobal('fetch', seams.network);
    seams.model.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0, verdict: 'match', confidence: 'high',
      rationale: 'Synthetic exact identity match.', visualDifferences: [], visualEvidence: { identityMatches: true } }] }) } }] });
    const clean = (row: any) => ({ ...row, visualExecution: undefined, visualReviewStatus: undefined });
    const result = await testAIRouter.createCaller({ user: { id: 1, role: 'admin' } } as any).reviewEbayVisualData({
      targetImageUrl: 'https://example.test/target.jpg', targetMetadata: 'title=Example collectible; category=other', visualProvider: 'openai',
      listings: [clean(matched('yes')), clean(missing('absent'))],
    });
    expect(seams.model).toHaveBeenCalledTimes(1);
    expect(result.listings).toHaveLength(1);
    expect(result.visualFilter.contextListings).toHaveLength(1);
    expect(result.visualFilter.contextListings?.[0].visualExecution?.reasonCode).toBe('candidate_image_unavailable');
    expect(result.visualMatchMetrics).toMatchObject({ count: 2, avg: 200, min: 180, max: 220 });
  });
});
