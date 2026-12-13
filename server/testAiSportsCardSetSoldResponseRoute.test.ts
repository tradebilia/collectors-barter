import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const offline = vi.hoisted(() => ({
  fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Database access is forbidden in the factory-set sold route regression'); }),
}));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'factory-set-sold-route-signing-key', appId: 'factory-set-sold-route',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildMarketProfile } from './testAiComparableEngine';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

const API_KEY = 'factory-set-sold-route-api-key';
const TARGET_IMAGE = 'https://example.test/factory-set/target.jpg';
const CANDIDATE_IMAGE = 'https://example.test/factory-set/candidate.jpg';
const TARGET = {
  title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
  itemDetails: JSON.stringify({ itemType: 'set', setName: 'Topps Traded Set', series: 'Topps Traded Set', year: '1985', setType: 'Factory Set', cardNumberRange: '1-T through 132-T', missingCards: 'No', isGraded: 'No' }),
};
const TARGET_INPUT = { ...TARGET, approvalTargetImageReference: TARGET_IMAGE };
const CANDIDATE_TITLE = '1985 Topps Traded Baseball Factory Sealed Set 1-T through 132-T Unopened';
const SET_EVIDENCE = {
  identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true,
  setIdentityMatches: true, setDesignMatches: true, rawOrLooseVisible: true,
  slabVisible: false, gradingLabelVisible: false, graderVisible: false,
  numericGradeVisible: false, gradeMatches: false,
};
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubEnv('SOLD_COMPS_API_KEY', API_KEY); vi.stubEnv('SOLID_COMPS_API_KEY', ''); vi.stubEnv('DATABASE_URL', '');
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (url.origin === 'https://api.sold-comps.com' && url.pathname === '/v1/scrape'
      && new Headers(init?.headers).get('Authorization') === `Bearer ${API_KEY}`) {
      const first = !offline.fetch.mock.results.some((result) => result.type === 'return');
      return new Response(JSON.stringify({ items: first ? [{
        title: CANDIDATE_TITLE, soldPrice: '185', soldCurrency: 'USD',
        endedAt: '2026-11-18T17:00:00.000Z',
        itemUrl: 'https://www.ebay.com/itm/factory-set-1985-topps-traded',
        imageUrl: CANDIDATE_IMAGE,
        itemDetails: { itemType: 'set', setName: 'Topps Traded Set', year: '1985', setType: 'Factory Set', cardNumberRange: '1-T through 132-T', missingCards: 'No', isGraded: 'No' },
        itemSpecifics: { itemType: 'set', setName: 'Topps Traded Set', year: '1985', setType: 'Factory Set', cardNumberRange: '1-T through 132-T', missingCards: 'No', isGraded: 'No' },
      }] : [] }), { status: 200 });
    }
    offline.denied.push(`unconfigured HTTP: ${url.origin}${url.pathname}`);
    throw new Error('Only exact synthetic Sold-Comps HTTP is allowed');
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: Record<string, any>) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n') : '';
    const images = Array.isArray(content) ? content.filter((part: any) => part.type === 'image_url') : [];
    if (!text.includes('strict visual identity reviewer') || !text.includes(TARGET.title)
      || !text.includes(CANDIDATE_TITLE) || images.length !== 2
      || images.some((part: any) => ![TARGET_IMAGE, CANDIDATE_IMAGE].includes(part.image_url?.url))) {
      offline.denied.push('unconfigured model request');
      throw new Error('Only exact synthetic factory-set review is allowed');
    }
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, verdict: 'match', confidence: 'high', finalDecision: 'match',
      rationale: 'Both images show the same 1985 Topps Traded factory-set box and the same 1-T through 132-T card-number range; elevated angle, tape, framing, and box wear are presentation differences only.',
      visualDifferences: [{ field: 'packaging presentation', targetObservation: 'Factory-set box shown from a lower angle.', candidateObservation: 'Factory-set box shown from above with tape and more worn edges.', impact: 'Non-material presentation difference; set identity and card-number range correspond.' }],
      visualEvidence: SET_EVIDENCE,
    }] }) } }] };
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.fetch).toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

describe('actual eBay Sold-Comps factory-set route through final valuation', () => {
  it('preserves a confirmed factory-set MATCH as signed valuation evidence', async () => {
    const packet = wire(await caller().getSoldCompsData({
      ...TARGET, imageUrl: TARGET_IMAGE, approvalTarget: TARGET,
      // Reproduce the legacy/live payload that had a validated visual image
      // but omitted the redundant explicit final-approval binding.
      statedTradeValue: 150,
      visualReviewVersion: 'sold-comps-factory-set-regression',
    })) as any;
    const row = packet.audit.ledger[0];
    const diagnostic = JSON.stringify({ approvalFailure: row.approvalFailure, evidenceDisposition: row.evidenceDisposition, evidenceReasons: row.evidenceReasons, validationErrors: row.validationErrors });
    expect(row, diagnostic).toMatchObject({
      title: CANDIDATE_TITLE, price: 185, currency: 'USD', saleStatus: 'completed', priceBasis: 'sold',
      visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [], validationErrors: [],
      identityApproval: { status: 'approved', origin: 'server_final_visual', policyVersion: 'visual-acceptance-final-v2' },
    });
    expect(row.approvalFailure, diagnostic).toBeUndefined();
    expect(row.provenanceToken, diagnostic).toEqual(expect.any(String));
    const verification = verifyCanonicalObservation(row, { now: new Date(), signingKey: 'factory-set-sold-route-signing-key' });
    expect(verification, JSON.stringify({ diagnostic, verification })).toMatchObject({ verified: true });

    const analysisNow = new Date();
    const normalized = normalizeAnalysisMarketSales([row], analysisNow, { target: TARGET_INPUT as any, signingKey: 'factory-set-sold-route-signing-key' });
    const profile = buildMarketProfile(TARGET_INPUT as any, normalized, null, analysisNow);
    expect(profile.primaryValue, diagnostic).toBe(185);
    expect(profile.authoritativeSaleCount, diagnostic).toBe(1);
    const decision = candidateFinalDecision({ ...row, valuationUse: profile.comparables[0]?.valuationUse });
    expect(decision.label, JSON.stringify({ diagnostic, decision })).toBe('USED IN VALUATION');
    expect(decision.code).toBe('CURRENT_SALES_PRIMARY');
  });
});
