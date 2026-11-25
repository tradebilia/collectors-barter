import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ fetch: vi.fn(), db: vi.fn(() => { throw new Error('No DB access in coin-set Mercari test'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-set-mercari-synthetic-key', appId: 'coin-set-mercari-synthetic' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('No model access in coin-set Mercari finalizer test'); } }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { lookupMercariSoldComps } from './soldCompsAdditionalMarketData';
import { finalizeMercariContextResult, testAIRouter } from './testAIRouter';
import { buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';

const image = 'https://example.test/coin-set-mercari/target.jpg';
const target = { title: '1950 United States Silver 5-Coin Set', category: 'coins', itemType: 'coin_set', condition: 'raw',
  itemDetails: JSON.stringify({ year: '1950', country: 'United States', numberOfCoins: 5, isGraded: 'No' }), approvalTargetImageReference: image };
const evidence = { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false };
const audit = { imageCount: 1, initialVerdict: 'match' as const, initialConfidence: 'high' as const,
  initialRationale: 'Synthetic complete set match.', initialEvidence: evidence, finalEvidence: evidence,
  finalPass: 'initial' as const, retryStatus: 'not_needed' as const };
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
beforeEach(() => {
  vi.clearAllMocks();
  for (const method of ['log', 'warn', 'info', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => { expect(offline.db).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function observed(overrides: Record<string, unknown> = {}, effectiveTarget = target) {
  const original = { title: target.title, price: '600', currency: 'USD', marketplace: 'mercari', status: 'sold',
    imageUrl: 'https://example.test/coin-set-mercari/candidate.jpg', lotQuantity: 5, saleForm: 'bundle', ...overrides };
  offline.fetch.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://api.sold-comps.com');
    expect(url.pathname).toBe('/v1/mercari');
    expect(url.searchParams.get('sold')).toBe('true');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer coin-set-mercari-synthetic-provider-key');
    return new Response(JSON.stringify({ items: [original], hasNextPage: false }));
  });
  vi.stubGlobal('fetch', offline.fetch);
  const source = await lookupMercariSoldComps(effectiveTarget, offline.fetch, { apiKey: 'coin-set-mercari-synthetic-provider-key' });
  expect(source.listings).toHaveLength(1);
  const providerRow = source.listings[0];
  const row = { ...providerRow, visualReviewStatus: 'match', visualReviewRationale: 'Synthetic complete set match.',
    visualAudit: audit, visualEvidence: evidence, metadataMatchScore: 75 };
  return finalizeMercariContextResult({ listings: [row], visualFilter: { listings: [row], contextListings: [] }, audit: { ledger: [row] } }, [providerRow],
    { input: effectiveTarget, effectiveTarget, targetMetadata: buildVisualTargetMetadata(effectiveTarget), targetImageReference: image, approvalImageReference: image });
}
function intake(packet: any) {
  return buildItemAuditSubmission([{ id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet }]);
}

describe('original Mercari Coin Set transaction guard', () => {
  it('retains the original complete-set bundle quantity and total through two real final audits', async () => {
    const source = await observed();
    const row = source.audit.ledger[0];
    expect(row.valuationEligible, JSON.stringify(row.approvalFailure)).toBe(true);
    expect(row.price).toBe(600);
    expect(row.lotQuantity).toBe(5);
    expect(row.saleForm).toBe('bundle');
    expect(row.identityApproval.targetFields.numberOfCoins).toBe('5');
    expect(verifyCanonicalObservation(JSON.parse(JSON.stringify(row))).verified).toBe(true);
    for (let run = 0; run < 2; run++) {
      const result = await caller().auditItemValuation({ item: target, sales: JSON.parse(JSON.stringify(intake(source).submitted)) });
      expect(result.snapshot.profile.primaryValue).toBe(600);
      expect(result.snapshot.profile.comparables[0].valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
      expect(result.snapshot.profile.comparables[0]).toMatchObject({ price: 600, lotQuantity: 5, saleForm: 'bundle' });
    }
  });
  it.each([{ saleForm: 'box-only' }, { currency: 'CAD' }, { cancelled: true }])('retains original partial-product, currency and cancellation safeguards: %j', async overrides => {
    const source = await observed(overrides);
    expect(source.audit.ledger[0].identityApproval).toBeUndefined();
    const result = await caller().auditItemValuation({ item: target, sales: intake(source).submitted });
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });
  it('does not grant the whole-set exception to a Single Coin target', async () => {
    const single = { ...target, itemType: 'single_coin' };
    const source = await observed({}, single);
    expect(source.audit.ledger[0].mercariAdmissionBlockers).toContain('MERCARI_TRANSACTION_LOT_CONFLICT: this transaction is an explicit lot, bundle or partial product, not one comparable item.');
    expect(source.audit.ledger[0].identityApproval).toBeUndefined();
  });
});
