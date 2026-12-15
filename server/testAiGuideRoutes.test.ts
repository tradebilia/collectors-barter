import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComparableTarget } from './testAiComparableEngine';

const mocks = vi.hoisted(() => ({ numista: vi.fn(), recover: vi.fn() }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-stage2-route-signing-key', appId: 'synthetic-test-app' } }));
vi.mock('./db', () => ({ requireDb: () => { throw new Error('DB forbidden in Coin guide route tests'); }, getDb: () => { throw new Error('DB forbidden in Coin guide route tests'); } }));
vi.mock('./numistaMetadata', async (importOriginal) => ({ ...await importOriginal<typeof import('./numistaMetadata')>(), lookupNumistaCoin: mocks.numista }));
vi.mock('./testAiCoinVisualFallback', () => ({ recoverNumistaWithVisualFallback: mocks.recover }));

import { testAIRouter } from './testAIRouter';
import { verifyGuideAnchors } from './testAiGuideEvidence';

const TARGET: ComparableTarget = { title: '1903-S Morgan Dollar', category: 'coins', grade: 'MS65', itemType: 'single_coin', certificationCompany: 'PCGS', itemDetails: JSON.stringify({ country: 'United States', denomination: '$1', year: '1903', mintMark: 'S', variety: 'Morgan Dollar' }) };
const NUMISTA = { status: 'success', data: { id: 12, title: '1903-S Morgan Dollar', sourceUrl: 'https://en.numista.com/catalogue/pieces12.html', imageUrl: null, query: 'United States 1 Dollar Morgan Dollar S · year=1903', matchNote: 'Synthetic source note', guideValue: 430, guideCurrency: 'USD', guideGrade: 'UNC', guideSelectedGrade: 'MS65', guideMatchType: 'mapped', guideIssueId: 34, guideIssueYear: 1903, guideIssueMintMark: 'S', facts: [{ label: 'Issuer', value: 'United States' }, { label: 'Value', value: '1 Dollar' }, { label: 'Year', value: '1878–1921' }, { label: 'Object type', value: 'Coin' }] }, visualFallback: { status: 'not_needed' } };
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any, req: {} as any, res: {} as any });
const VERIFY = { signingKey: 'synthetic-stage2-route-signing-key' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.recover.mockResolvedValue(NUMISTA);
});

describe('actual existing Coin guide route contracts', () => {
  it('cannot use a first S-mint issue price for a blank-mint target, even with a broad year-bearing type title', async () => {
    const target = { ...TARGET, title: '1903 Morgan Dollar', itemDetails: JSON.stringify({ country: 'United States', denomination: '$1', year: '1903', mintMark: '', variety: 'Morgan Dollar' }) };
    mocks.recover.mockResolvedValueOnce({ ...NUMISTA, data: { ...NUMISTA.data, title: '1903 Morgan Dollar', guideIssueMintMark: 'S' } });
    const result = await caller().getNumistaCoinData(target);
    expect(result.guideAnchor).toBeNull();
    expect(result.guideWarnings.join(' ')).toContain('selected issue');
  });

  it('Numista returns a top-level issue-scoped signed guide with existing acquisition behavior', async () => {
    const result = await caller().getNumistaCoinData(TARGET);
    expect(mocks.recover).toHaveBeenCalledTimes(1);
    expect(mocks.recover).toHaveBeenCalledWith(TARGET, mocks.numista);
    expect(result.guideAnchor?.value).toBe(430);
    expect(result.guideWarnings).toEqual([]);
    expect(result.data?.guideIssueId).toBe(34);
    expect(verifyGuideAnchors([result.guideAnchor!], TARGET, VERIFY).trustedAnchors).toHaveLength(1);
  });

  it('does not acquire Numista data for a Coin Set target', async () => {
    const target = { ...TARGET, itemType: 'coin_set', title: '1950 United States Mint Silver 5-Coin Set' };
    const result = await caller().getNumistaCoinData(target);
    expect(mocks.recover).not.toHaveBeenCalled();
    expect(result.status).toBe('not_found');
    expect(result.data).toBeNull();
    expect(result.guideAnchor).toBeNull();
    expect(result.guideWarnings.join(' ')).toContain('single coins only');
  });

  it('rejects incomplete Numista targets', async () => {
    expect((await caller().getNumistaCoinData({ category: 'coins', title: TARGET.title, grade: TARGET.grade })).guideAnchor).toBeNull();
  });

  it('preserves administrator-only admission and never performs acquisition for a denied caller', async () => {
    await expect(caller('user').getNumistaCoinData(TARGET)).rejects.toThrow();
    expect(mocks.recover).not.toHaveBeenCalled();
  });
});
