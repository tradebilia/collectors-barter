import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'pcgs-summary-synthetic-key', appId: 'test' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Model forbidden'); } }));
vi.mock('./apiHealth', () => ({ recordApiFailure: vi.fn(), classifyApiFailure: vi.fn() }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('Database forbidden'); }, requireDb: () => { throw new Error('Database forbidden'); } }));
import { testAIRouter } from './testAIRouter';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiEvidenceReview } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import * as pcgs from './pcgsMarketData';
import observed from './fixtures/pcgs-26778474-summary-facts.json';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { scoreComparable } from './testAiComparableEngine';
const now = new Date('2026-11-25T15:00:00Z');
const item = { title: '1903 Morgan Silver PCGS MS65', category: 'coins', itemType: 'single_coin', grade: 'MS65', certificationCompany: 'PCGS',
  itemDetails: JSON.stringify({ year: '1903', country: 'United States', denomination: '$1', variety: 'Morgan', isGraded: 'Yes' }) };
const identity = { IsValidRequest: true, PCGSNo: '7284', CertNo: '26778474', Name: '1903 $1', Grade: 'MS65', Year: '1903', Denomination: '$1' };
const row = (date: string | null, index: number, grade?: string) => ({ Service: 'PCGS', Date: date, Auctioneer: "Stack's Bowers", LotNo: index, LotNumV2: String(index), CertNo: null, Price: 231.8 + index,
  AuctionLotUrl: `https://auctions.stacksbowers.com/lots/view/synthetic-${index}`, ...(grade ? { Grade: grade } : {}) });
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now);
  vi.stubEnv('PCGS_API_TOKEN', 'synthetic-token'); vi.stubEnv('PCGS_API_TOKEN_SECONDARY', '');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('GetAPRByCertNo')) return new Response(JSON.stringify({ ...identity, Auctions: [row('05-2026', 1), row('05-2024', 2)] }));
    if (url.includes('GetCoinFactsByCertNo')) return new Response(JSON.stringify({ ...identity, PriceGuideValue: 300 }));
    throw new Error('Unexpected provider request');
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const certObservation = (facts: any) => ({ id: 'pcgs', label: 'PCGS CoinFacts', kind: 'certification' as const, status: 'success' as const,
  fields: { title: facts.data.name, grade: facts.data.grade, guideValue: facts.data.priceGuideValue, guideGrade: facts.data.grade } });
describe('PCGS actual Run Summary pipeline', () => {
  it('uses inherited certified grade in signed row titles and records recent/historic final use through the actual audit RPC', async () => {
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 5 });
    expect(packet.data?.auctions.every(a => a.inheritedTargetGrade)).toBe(true);
    expect(packet.data?.auctions[0].title).toBe('1903 $1 PCGS MS65');
    const sources = [{ id: 'pcgs_auction_results', label: 'PCGS APR', kind: 'market_completed', status: 'success', packet }];
    const intake = buildItemAuditSubmission(sources, 'actual-pcgs-summary');
    const result = await caller().auditItemValuation({ item, sales: intake.submitted, evidenceSummary: normalizeTestAiEvidence(item, []) });
    expect(result.snapshot.profile.comparables.map(a => a.valuationUse?.use.code)).toEqual(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']);
    const facts = await caller().getPcgsData({ certNumber: '26778474' });
    const summary = normalizeTestAiEvidence(item, [certObservation(facts)]);
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: { side: 'item_a', requestRunId: 'actual-pcgs-summary', submitted: intake.submitted,
      finalRows: result.snapshot.profile.comparables, analysisRunId: result.analysisRunId } }, createElement(TestAiEvidenceReview, { item, side: 'left', summary, sources: intake.sources, pcgsGuideData: facts } as any)));
    expect(html).toContain('$300');
    expect(html).toContain('Prices use 1 final historic-context candidate');
    expect(html).toContain('Based only on 1 candidate');
    expect(html).not.toContain('No guide-price fields were returned');
  });
  it('shows the actual CoinFacts guide packet after source-summary normalization removes fields, without creating sales', async () => {
    const facts = await caller().getPcgsData({ certNumber: '26778474' });
    const summary = normalizeTestAiEvidence(item, [certObservation(facts)]);
    expect(summary.sources[0]).not.toHaveProperty('fields');
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side: 'left', summary, sources: summary.sources, pcgsGuideData: facts } as any));
    expect(html).toContain('$300'); expect(html).toContain('PCGS CoinFacts');
    expect(html).toContain('not sold comps, do not increase candidate counts');
    expect(html).toContain('Based only on 0 candidates');
  });
  it('characterizes explicit grade conflicts and undated rows without giving them current or historic authority', async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...identity, Auctions: [row('05-2026', 3, 'MS64'), row(null, 4)] })));
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778475', historyQueryVersion: 5 });
    const intake = buildItemAuditSubmission([{ id: 'pcgs_auction_results', label: 'PCGS APR', kind: 'market_completed', packet }], 'pcgs-negatives');
    const result = await caller().auditItemValuation({ item, sales: intake.submitted });
    expect(result.snapshot.profile.comparables.every(a => !['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT'].includes(a.valuationUse?.use.code || ''))).toBe(true);
    expect(result.snapshot.profile.primaryValue).toBeNull();
  });
  it('replays the full 100 retained real-provider rows through adapter, signed route, audit and rendered counts', async () => {
    vi.mocked(fetch).mockImplementation(async (url: any) => new Response(JSON.stringify(String(url).includes('GetAPRByCertNo')
      ? { ...observed.apr, Auctions: observed.apr.auctions } : observed.facts)));
    const data = await pcgs.lookupPcgsAuctionResults('26778474', { PCGS_API_TOKEN: 'synthetic-token' });
    vi.spyOn(pcgs, 'lookupPcgsAuctionResults').mockResolvedValue(data);
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 6 });
    expect(packet.data?.auctions).toHaveLength(100);
    expect(packet.data?.auctions.every(a => a.title === '1903 $1 PCGS MS65')).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'pcgs_auction_results', label: 'PCGS APR', kind: 'market_completed', packet }], 'observed-100');
    const result = await caller().auditItemValuation({ item, sales: intake.submitted });
    const codes = result.snapshot.profile.comparables.map(a => a.valuationUse?.use.code);
    expect(codes.filter(code => code === 'CURRENT_SALES_PRIMARY')).toHaveLength(9);
    expect(codes.filter(code => code === 'HISTORIC_MARKET_CONTEXT')).toHaveLength(91);
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: { side: 'item_a', requestRunId: 'observed-100', submitted: intake.submitted,
      finalRows: result.snapshot.profile.comparables, analysisRunId: result.analysisRunId } }, createElement(TestAiEvidenceReview, { item, side: 'left', summary: normalizeTestAiEvidence(item, []), sources: intake.sources,
        pcgsGuideData: { status: 'success', data: { priceGuideValue: observed.facts.PriceGuideValue } } })));
    expect(html).toContain('Based only on 9 candidates');
    expect(html).toContain('Prices use 91 final historic-context candidates');
    expect(html).toContain('$300');
  });
  it('does not inherit a grade from broad public View All scope', async () => {
    const data = await pcgs.lookupPcgsAuctionResults('26778474', { PCGS_API_TOKEN: 'synthetic-token' });
    if (!data.data) throw new Error('Missing fixture');
    vi.spyOn(pcgs, 'lookupPcgsAuctionResults').mockResolvedValue({ ...data, data: { ...data.data, historyScope: 'pcgs_public_view_all' } });
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 6 });
    expect(packet.data?.auctions.every(a => a.inheritedTargetGrade === false && a.evidenceDisposition === 'context_only')).toBe(true);
    expect(packet.data?.auctions[0].title).toBe('1903 $1 PCGS');
  });
  it('inherits the confirmed grade for exact PCGS-number/grade history, but never when the parent grade is absent', async () => {
    const data = await pcgs.lookupPcgsAuctionResults('26778474', { PCGS_API_TOKEN: 'synthetic-token' });
    if (!data.data) throw new Error('Missing fixture');
    const lookup = vi.spyOn(pcgs, 'lookupPcgsAuctionResults').mockResolvedValue({ ...data, data: { ...data.data, historyScope: 'pcgs_number_grade' } });
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 6 });
    expect(packet.data?.auctions[0].title).toBe('1903 $1 PCGS MS65');
    const intake = buildItemAuditSubmission([{ id: 'pcgs_auction_results', label: 'PCGS APR', kind: 'market_completed', packet }], 'pcgs-exact-grade');
    const result = await caller().auditItemValuation({ item, sales: intake.submitted });
    expect(result.snapshot.profile.comparables.map(a => a.valuationUse?.use.code)).toEqual(['CURRENT_SALES_PRIMARY', 'HISTORIC_MARKET_CONTEXT']);
    lookup.mockResolvedValue({ ...data, data: { ...data.data, grade: null } });
    const missing = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 6 });
    expect(missing.data?.auctions.every(a => a.inheritedTargetGrade === false && a.evidenceDisposition === 'context_only')).toBe(true);
  });
  it('requires private verified normalization, not raw or copied PCGS scope fields, to clear Variety review', async () => {
    const data = await pcgs.lookupPcgsAuctionResults('26778474', { PCGS_API_TOKEN: 'synthetic-token' });
    vi.spyOn(pcgs, 'lookupPcgsAuctionResults').mockResolvedValue(data);
    const packet = await caller().getPcgsAuctionData({ certNumber: '26778474', historyQueryVersion: 6 });
    const signed = packet.data!.auctions[0];
    const normalized = normalizeAnalysisMarketSale(signed, now, { signingKey: 'pcgs-summary-synthetic-key', target: item }).sale;
    expect(scoreComparable(item, normalized).accepted).toBe(true);
    expect(scoreComparable(item, { ...signed, provenanceToken: null }).identityAdmission?.blockerCodes).toContain('CATEGORY_REVIEW_REQUIRED');
    expect(scoreComparable(item, JSON.parse(JSON.stringify(normalized))).identityAdmission?.blockerCodes).toContain('CATEGORY_REVIEW_REQUIRED');
    for (const itemDetails of [JSON.stringify({ year: '1904', variety: 'Morgan' }), JSON.stringify({ year: '1903', denomination: '50c', country: 'United States', variety: 'Morgan' }),
      JSON.stringify({ year: '1903', mintMark: 'O', variety: 'Morgan' })]) {
      const scored = scoreComparable({ ...item, itemDetails }, normalized);
      expect(scored.accepted).toBe(false);
    }
  });
  it.each(['error', 'idle'])('never renders cached CoinFacts guide data when the packet status is %s', status => {
    const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item, side: 'left', summary: normalizeTestAiEvidence(item, []), sources: [], pcgsGuideData: { status, data: { priceGuideValue: 300 } } }));
    expect(html).not.toContain('$300');
    expect(html).toContain('No guide-price fields were returned');
  });
});
