// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: { auditItemValuation: {
  useMutation: () => ({ mutate: mocks.mutate, isPending: false }),
} } } }));
import { lookupHipstampListings, lookupHipstampSoldListings, normalizeHipstampResponse } from './hipstampMarketData';
import { TestAiItemAudit, buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiEvidenceReview, evidenceReviewCandidates, summarizeCurrentMarketPrices, summarizeUsedValuationPrices } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { reconcileCandidateFinalUse } from '../shared/testAiCandidateLedger';
import { isCurrentMarketContextSource } from '../shared/testAiMarketContext';

const title = 'US Stamp, Scott #75 - Thomas Jefferson 5c Used Nicely Centered 1862, CV $425.00';
const target = { title: 'US Scott #75 1862 Thomas Jefferson 5c Used', category: 'stamps', itemType: 'single_stamp',
  itemDetails: JSON.stringify({ scottNumber: '75', country: 'United States', year: '1862', denomination: '5c', isGraded: 'No' }) };
const providerRow = { id: 'hip-active-75', name: title, current_price: '141.94', currency: 'USD', username: 'test-store',
  images: ['https://example.test/stamp-75.jpg'], url: 'https://www.hipstamp.com/listing/test-stamp/75',
  item_specifics_01_country: 'United States', item_specifics_02_catalog_number: '75' };
const receipt = (verdict = 'match'): any => ({ version: 1, state: 'completed', reasonCode: 'review_returned',
  hardExclusion: false, selectedForReview: true,
  identity: { origin: 'visual', result: verdict, reviewVerdict: verdict },
  attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] });
const candidate = (patch: Record<string, any> = {}): any => ({
  ...normalizeHipstampResponse({ results: [providerRow] })[0],
  metadataOriginOccurrenceKey: 'hipstamp:context-regression:occ:0', metadataMatchRank: 1, metadataMatchScore: 80,
  visualReviewStatus: 'match', visualExecution: receipt(),
  metadataFieldComparisons: [{ fieldKey: 'isGraded', targetField: 'Is Graded', targetValue: 'No', candidateValue: 'No', status: 'match' }],
  ...patch,
});
const source = (rows = [candidate()]): any => ({ id: 'hipstamp', label: 'HIPStamp Active Listings', kind: 'market_current',
  role: 'asking_price_context', status: 'success', packet: { listings: rows } });
const summary = normalizeTestAiEvidence(target, [{ id: 'hipstamp', label: 'HIPStamp Active Listings', kind: 'market_current',
  status: 'success', market: { returnedRecordCount: 1, currentListingCount: 1 } }]);
const afterAudit = (input = source()) => {
  const intake = buildItemAuditSubmission([input], 'hipstamp-context-test');
  const rows = reconcileCandidateFinalUse(intake.sources[0].rows, { side: 'item_a', requestRunId: 'hipstamp-context-test',
    submitted: intake.submitted, finalRows: [] }, { side: 'item_a', sourceId: input.id });
  return { intake, rows };
};
const mockProvider = () => {
  vi.stubEnv('HIPSTAMP_API_KEY', 'synthetic-key');
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify({ results: [
    url.includes('/listings/closed') ? { ...providerRow, id: 'hip-sold-75', end_time: '2026-10-01T12:00:00Z' } : providerRow,
  ] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); mocks.mutate.mockClear(); });

describe('HIPStamp Active real source-to-row Current Market Context handoff', () => {
  it('recognizes the actual HIPStamp active source ID without treating HIPStamp sold as active', () => {
    expect(isCurrentMarketContextSource({ sourceId: 'hipstamp' })).toBe(true);
    expect(isCurrentMarketContextSource({ sourceId: 'hipstamp_sold' })).toBe(false);
  });
  it('tags retained active endpoint rows without stamping the common active/sold normalizer', async () => {
    const fetch = mockProvider();
    const raw = normalizeHipstampResponse({ results: [providerRow] })[0];
    expect(raw).not.toHaveProperty('sourceRole');
    expect(raw).not.toHaveProperty('saleStatus');
    const result = await lookupHipstampListings(target);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.executedQueries).toEqual([result.query, '1862 United States', '75']);
    expect(result.listings).toHaveLength(1);
    expect(result.error).toBeNull();
    expect(result.listings[0]).toMatchObject({ sourceId: 'hipstamp', sourceRole: 'asking_price_context', saleStatus: 'active',
      priceBasis: 'asking', price: 141.94, currency: 'USD', catalogNumber: '75' });
    const { intake, rows } = afterAudit(source([{ ...candidate(), ...result.listings[0] }]));
    expect(intake.submitted).toEqual([]);
    expect(candidateFinalDecision(rows[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 1, low: 141.94, high: 141.94, average: 141.94 });
  });
  it('does not copy active tags from store-discovery rows onto newly fetched sold records', async () => {
    const fetch = mockProvider();
    const result = await lookupHipstampSoldListings(target);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(result.listings).toHaveLength(1);
    expect(result.error).toBeNull();
    expect(result.listings[0].saleStatus).toBe('sold');
    expect(result.listings[0]).not.toHaveProperty('sourceRole');
    expect(result.listings[0]).not.toHaveProperty('priceBasis');
    const intake = buildItemAuditSubmission([{ id: 'hipstamp_sold', label: 'HIPStamp Sold / Closed', kind: 'market_historical',
      packet: { listings: result.listings } }]);
    expect(intake.submitted).toHaveLength(1);
    expect(summarizeCurrentMarketPrices(intake.submitted)).toEqual({ count: 0, low: null, high: null, average: null });
  });
  it('recognizes cached rows with no active markers before either Item A or Item B audit', () => {
    const packet = source();
    for (const side of ['left', 'right'] as const) {
      const rows = evidenceReviewCandidates(packet);
      expect(rows[0].sourceId).toBe('hipstamp');
      expect(candidateFinalDecision(rows[0]).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
      const html = renderToStaticMarkup(createElement(TestAiEvidenceReview, { item: target, side, summary, sources: [packet] }));
      expect(html).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
      expect(html).toContain('Based on 1 active listing');
      expect(html).toContain('$141.94');
      expect(html).not.toContain('This eBay active listing');
    }
  });
  it('preserves explicit row source IDs and does not guess active roles from arbitrary source labels', () => {
    const explicit = candidate({ sourceId: 'hipstamp_sold', saleStatus: 'sold' });
    const rows = evidenceReviewCandidates(source([explicit]));
    expect(rows[0].sourceId).toBe('hipstamp_sold');
    expect(candidateFinalDecision(rows[0]).code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices(rows).count).toBe(0);
    expect(isCurrentMarketContextSource({ sourceId: 'hipstamp_active' })).toBe(false);
    expect(isCurrentMarketContextSource({ sourceId: 'hipstamp_sold', kind: 'market_current' })).toBe(false);
  });
  it('retains the screenshot match as asking context despite intentional not-submitted sold pricing', () => {
    const { intake, rows } = afterAudit();
    expect(intake.submitted).toEqual([]);
    expect(rows[0].candidatePricingLink).toBe('not_submitted');
    expect(rows[0].metadataMatchScore).toBe(80);
    expect(rows[0].metadataMatchRank).toBe(1);
    expect(rows[0].visualExecution).toEqual(receipt());
    expect(candidateFinalDecision(rows[0])).toMatchObject({ label: 'MATCH CONFIRMED — CURRENT MARKET CONTEXT', code: 'ACTIVE_MARKET_CONTEXT_MATCH' });
    expect(candidateFinalDecision(rows[0]).reason).toContain('not a completed sale');
    expect(candidateFinalDecision(rows[0]).reason).not.toContain('This eBay active listing');
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 1, low: 141.94, high: 141.94, average: 141.94 });
    expect(summarizeUsedValuationPrices(rows)).toEqual({ count: 0, low: null, high: null, average: null });
  });
  it('merges the same retained visual projection once without altering rank, score, or review receipt', () => {
    const original = candidate();
    const packet = { ...source([original]), packet: { listings: [original], visualFilter: { listings: [{ ...original }] } } };
    const { rows } = afterAudit(packet);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ metadataMatchRank: 1, metadataMatchScore: 80, visualExecution: receipt() });
    expect(summarizeCurrentMarketPrices(rows).count).toBe(1);
  });
  it('uses the same eligible HIPStamp cohort for card membership and asking-price low/high/average', () => {
    const first = candidate();
    const second = candidate({ id: 'second', price: 200, metadataOriginOccurrenceKey: 'hipstamp:context-regression:occ:1' });
    const rejected = candidate({ id: 'mismatch', price: 999, metadataOriginOccurrenceKey: 'hipstamp:context-regression:occ:2',
      visualReviewStatus: 'mismatch', visualExecution: receipt('mismatch') });
    const { intake, rows } = afterAudit(source([first, second, rejected]));
    expect(intake.submitted).toEqual([]);
    expect(rows.filter(row => candidateFinalDecision(row).code === 'ACTIVE_MARKET_CONTEXT_MATCH')).toHaveLength(2);
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 2, low: 141.94, high: 200, average: (141.94 + 200) / 2 });
    expect(summarizeUsedValuationPrices(rows).count).toBe(0);
  });
  it.each([
    ['visual mismatch', { visualReviewStatus: 'mismatch', visualExecution: receipt('mismatch') }],
    ['hard lot exclusion', { evidenceDisposition: 'rejected_objective_conflict', evidenceReasons: ['Listing is a lot of 4 stamps.'],
      visualExecution: { ...receipt(), hardExclusion: true } }],
    ['Used versus Unused', { evidenceDisposition: 'rejected_objective_conflict',
      evidenceReasons: ['Stamp mint/used status differs: target explicitly declares Unused, but the candidate explicitly declares Used.'] }],
    ['graded versus raw', { metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'No', candidateValue: 'Yes', status: 'different' }] }],
    ['grade mismatch', { metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'Yes', status: 'match' },
      { fieldKey: 'grade', targetValue: '90', candidateValue: '95', status: 'different' }] }],
    ['grading company mismatch', { metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'Yes', status: 'match' },
      { fieldKey: 'certificationCompany', targetValue: 'PSE', candidateValue: 'PSA', status: 'different' }] }],
    ['required grading unknown', { metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'No', candidateValue: 'Unknown', status: 'unknown' }] }],
    ['unreadable required grading', { visualReviewStatus: 'unreadable', visualExecution: receipt('unreadable'),
      metadataFieldComparisons: [{ fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'Unknown', status: 'unknown' }] }],
    ['PSE date without a numeric grade', { title: `${title} PSE (09/13)`, metadataFieldComparisons: [
      { fieldKey: 'isGraded', targetValue: 'Yes', candidateValue: 'Unknown', status: 'unknown' },
      { fieldKey: 'grade', targetValue: '90', candidateValue: 'Unknown', status: 'unknown' },
      { fieldKey: 'certificationCompany', targetValue: 'PSE', candidateValue: 'PSE', status: 'match' },
    ] }],
    ['below minimum', { evidenceDisposition: 'pre_vision_score_excluded', metadataMatchScore: 40,
      visualReviewStatus: 'not_reviewed', visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'score_below_minimum', attempts: [] } }],
  ])('still excludes %s from the actual HIPStamp asking-price summary', (_name, patch) => {
    const { rows } = afterAudit(source([candidate(patch)]));
    expect(candidateFinalDecision(rows[0]).code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 0, low: null, high: null, average: null });
  });
  it('keeps non-USD asking amounts out of the USD summary', () => {
    const { rows } = afterAudit(source([candidate({ currency: 'CAD' })]));
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 0, low: null, high: null, average: null });
    expect(summarizeUsedValuationPrices(rows).count).toBe(0);
  });
  it('does not manufacture a confirmed image match from a legacy match flag without a usable execution receipt', () => {
    const { rows } = afterAudit(source([candidate({ visualExecution: undefined })]));
    expect(candidateFinalDecision(rows[0]).code).not.toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeUsedValuationPrices(rows).count).toBe(0);
  });
  it('keeps an unreviewed but otherwise eligible active row contextual without inventing an image match', () => {
    const { rows } = afterAudit(source([candidate({ visualReviewStatus: 'not_reviewed', visualExecution: {
      version: 1, state: 'not_dispatched', reasonCode: 'candidate_image_unavailable', attempts: [],
    } })]));
    expect(candidateFinalDecision(rows[0]).label).toBe('CURRENT MARKET CONTEXT — NOT VISUALLY REVIEWED');
    expect(summarizeCurrentMarketPrices(rows).count).toBe(1);
    expect(summarizeUsedValuationPrices(rows).count).toBe(0);
  });
  it('shows the actual Item A card and $141.94 summary before, after, and on repeated final audits without an additional image call', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    const container = document.createElement('div'); document.body.appendChild(container);
    const root = createRoot(container);
    const fetch = vi.fn(() => { throw new Error('No HTTP or image calls allowed during audit UI regression'); });
    vi.stubGlobal('fetch', fetch);
    try {
      await act(async () => root.render(createElement(TestAiItemAudit, { item: target, summary, sources: [source()] })));
      const check = () => {
        expect(container.querySelector('[data-final-decision-code]')?.getAttribute('data-final-decision-code')).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
        expect(container.textContent).toContain('Based on 1 active listing');
        expect(container.textContent).toContain('$141.94');
        expect(container.textContent).not.toContain('NOT USED — NOT ASSESSED');
        expect(container.textContent).not.toContain('This eBay active listing');
        expect(container.textContent).toContain('Based only on 0 candidates');
      };
      check();
      await act(async () => { vi.advanceTimersByTime(350); });
      expect(mocks.mutate).toHaveBeenCalledTimes(1);
      const respond = async (ordinal: number) => {
        const [input, callbacks] = mocks.mutate.mock.calls[ordinal];
        expect(input.sales).toEqual([]);
        expect(input.item).not.toHaveProperty('imageUrl');
        await act(async () => callbacks.onSuccess({ side: 'item_a', analysisRunId: `hip-audit-${ordinal}`, snapshot: {
          profile: { primaryValue: null, valuationBasis: 'unavailable', valuationBasisReason: 'No completed-sale support.', comparables: [] },
        } }));
        expect(container.textContent).toContain('Final Item A audit completed');
        check();
      };
      await respond(0);
      await act(async () => container.querySelector('button')!.click());
      expect(mocks.mutate).toHaveBeenCalledTimes(2);
      await respond(1);
      expect(fetch).not.toHaveBeenCalled();
    } finally { await act(async () => root.unmount()); container.remove(); }
  });
});
