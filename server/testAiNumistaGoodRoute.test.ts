import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ calls: [] as string[], priceGrade: 'G' }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-good-route-key', appId: 'synthetic-app' } }));
vi.mock('./db', () => ({ requireDb: () => { throw new Error('DB forbidden'); }, getDb: () => { throw new Error('DB forbidden'); } }));
vi.mock('./numistaMetadata', async importOriginal => {
  const original = await importOriginal<typeof import('./numistaMetadata')>();
  return { ...original, lookupNumistaCoin: (input: Parameters<typeof original.lookupNumistaCoin>[0]) => original.lookupNumistaCoin(input, (async (url: RequestInfo | URL) => {
    const address = String(url); mocks.calls.push(address);
    const detail = { id: 100, title: '1 Cent Indian Head', object_type: { name: 'Coin' }, issuer: { name: 'United States' }, value: { text: '1 Cent' }, min_year: 1859, max_year: 1909 };
    const body = address.includes('oauth_token') ? { access_token: 'synthetic-token' }
      : address.includes('/prices') ? { currency: 'USD', prices: [{ grade: mocks.priceGrade, price: 4.12 }, { grade: 'VG', price: 4.27 }] }
      : address.endsWith('/issues') ? [{ id: 200, year: 1886, mint_letter: '' }]
      : address.includes('/types/100') ? detail : { types: [detail] };
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as typeof fetch, { NUMISTA_API_KEY: 'synthetic-api-key', NUMISTA_CLIENT_ID: 'synthetic-id', NUMISTA_CLIENT_NAME: 'Synthetic Route Test' }) };
});
import { testAIRouter } from './testAIRouter';
import { verifyGuideAnchors } from './testAiGuideEvidence';
const target = { title: 'Antique 1886 Type 2 Indian Head Cent', category: 'coins', itemType: 'single_coin', grade: '0.00', condition: 'good',
  itemDetails: JSON.stringify({ year: '1886', denomination: '1 Cent', country: 'United States', variety: 'Indian Head', mintMark: '', isGraded: 'No' }) };
const caller = (role = 'admin') => testAIRouter.createCaller({ user: { id: 1, role } as any, req: {} as any, res: {} as any });
beforeEach(() => { mocks.calls.length = 0; mocks.priceGrade = 'G'; });
describe('actual Numista administrator route for raw Good condition', () => {
  it('acquires and signs Good G $4.12 through unchanged recovery and route wrappers', async () => {
    const result = await caller().getNumistaCoinData(target);
    expect(mocks.calls).toHaveLength(5);
    expect(result.data).toMatchObject({ guideValue: 4.12, guideGrade: 'G', guideSelectedGrade: 'GOOD', guideCurrency: 'USD', guideMatchType: 'mapped' });
    expect(result.guideAnchor).toMatchObject({ value: 4.12, grade: 'G', selectedGrade: 'GOOD' });
    expect(result.guideWarnings).toEqual([]);
    expect(verifyGuideAnchors([result.guideAnchor!], target, { signingKey: 'synthetic-good-route-key' }).trustedAnchors).toHaveLength(1);
  });
  it('does not invent a Good quote if only a neighboring grade was returned', async () => {
    mocks.priceGrade = 'F';
    const result = await caller().getNumistaCoinData(target);
    expect(mocks.calls).toHaveLength(5); expect(result.data?.guideValue).toBeNull(); expect(result.guideAnchor).toBeNull();
  });
  it('preserves administrator-only access without acquiring data for a denied user', async () => {
    await expect(caller('user').getNumistaCoinData(target)).rejects.toThrow(); expect(mocks.calls).toEqual([]);
  });
  it('does not acquire or sign a Numista guide for Coin Set', async () => {
    const result = await caller().getNumistaCoinData({ ...target, itemType: 'coin_set' });
    expect(mocks.calls).toEqual([]); expect(result.guideAnchor).toBeNull(); expect(result.data).toBeNull();
  });
});
