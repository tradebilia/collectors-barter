import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Offline only: no setupFiles/.env, database, real HTTP or model invocation.
// The actual visual executor/parser, display ledger, decisions and React render
// remain real. Only explicit synthetic model replies may cross the model seam.
const offline = vi.hoisted(() => ({
  model: vi.fn<(...args: any[]) => Promise<any>>(async () => { throw new Error('Unconfigured model call forbidden'); }),
  fetch: vi.fn(() => { throw new Error('Network forbidden'); }),
  db: vi.fn(() => { throw new Error('Database forbidden'); }),
}));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'visual-admission-offline-key', appId: 'offline' } }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { currentMarketContextAdmission, isPositiveOriginalArtSoldContextPrice } from '../shared/testAiMarketContext';
import {
  TestAiEvidenceReview, evidenceReviewCandidates, summarizeCurrentMarketPrices,
  summarizeHistoricMarketContext, summarizeUsedValuationPrices,
} from '../client/src/components/test-ai/TestAiEvidenceReview';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { stampCandidateDisplayIntake } from '../shared/testAiCandidateLedger';
import { candidateExecutionReceipt, hasActualVisualResponse } from '../shared/testAiCandidateStatus';
import { normalizeMarketplaceCandidate } from '../shared/testAiMarketplaceCandidate';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { createNotDispatchedVisualExecution, type VisualExecution, type VisualExecutionReasonCode } from '../shared/testAiVisualExecution';
import { buildMetadataFieldComparisons, buildVisualTargetMetadata, filterVisualSourceCandidates } from './testAiVisualSourceFilter';
import { assessSoldCompsPreVisionCandidates } from './testAIRouter';

type Row = Record<string, any>;
const TITLE = '1950 MINT SILVER SET of U.S. COINS LUSTROUS CHOICE/GEM BRILLIANT UNCIRCULATED';
const IMAGE = 'https://example.test/current-market/candidate.jpg';
const TARGET_IMAGE = 'https://example.test/current-market/target.jpg';
const ITEM = { id: 1, title: TITLE, category: 'coins', itemType: 'coin_set', primaryPhotoUrl: TARGET_IMAGE };
const EMPTY = { count: 0, low: null, high: null, average: null };
const NO_IMAGE_LABEL = 'CURRENT MARKET CONTEXT — CANDIDATE IMAGE UNAVAILABLE';
const clone = <T,>(value: T): T => structuredClone(value);
describe('Original Art sold-context price eligibility', () => {
  it('accepts only positively evidenced priced context rows, never rejected or non-positive rows', () => {
    const positive = {
      sourceId: 'sold_comps', evidenceDisposition: 'context_only', metadataRanking: { scorerRole: 'original_art_relevance' },
      evidenceReasons: ['Original Art market-range context only; not an exact comparable and not sent to visual analysis.'], price: 1250,
    } as any;
    expect(isPositiveOriginalArtSoldContextPrice(positive)).toBe(true);
    expect(isPositiveOriginalArtSoldContextPrice({ ...positive, evidenceDisposition: 'rejected_objective_conflict', price: 900 })).toBe(false);
    expect(isPositiveOriginalArtSoldContextPrice({ ...positive, evidenceReasons: ['Original Art evidence is unproven'], price: 900 })).toBe(false);
    expect(isPositiveOriginalArtSoldContextPrice({ ...positive, price: 0 })).toBe(false);
  });
});
const attempt = (stage: 'initial' | 'high_resolution_retry' = 'initial', outcome: 'usable_review' | 'error' | 'started' | 'no_decision' | 'timed_out' = 'usable_review') => ({
  ordinal: stage === 'initial' ? 1 : 2, stage, format: 'json_schema' as const, outcome,
});
const receipt = (verdict: 'match' | 'rough_match' | 'unreadable' | 'mismatch' = 'match'): VisualExecution => ({
  version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
  identity: { origin: 'visual', result: verdict === 'match' ? 'match' : verdict === 'mismatch' ? 'mismatch' : 'manual_unknown', reviewVerdict: verdict },
  attempts: [attempt()],
});
const active = (name: string, patch: Row = {}): Row => ({
  sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking',
  title: name, itemId: `offline-${name}`, metadataOriginOccurrenceKey: `ebay_active:offline:${name}`,
  price: 200, currency: 'USD', imageUrl: IMAGE, metadataMatchScore: 75, metadataMatchRank: 1,
  evidenceDisposition: 'context_only', visualReviewStatus: 'match', visualExecution: receipt(), ...patch,
});
const imageLess = (name = 'Genuine image-less candidate', patch: Row = {}) => active(name, {
  imageUrl: undefined, visualReviewStatus: 'not_reviewed',
  visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable'), ...patch,
});
const source = (rows: Row[], id = 'ebay_active') => ({ id, label: id === 'ebay_active' ? 'eBay Active' : id, packet: { listings: rows } });

function render(rows: Row[], side: 'left' | 'right', outcome?: any, sources = [source(rows)]): string {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: side === 'left' ? 'item_a' : 'item_b', outcome,
    children: createElement(TestAiEvidenceReview, { item: ITEM, side, summary: normalizeTestAiEvidence(ITEM, []), sources }),
  }));
}
function block(html: string, label: string): string {
  const start = html.indexOf(`aria-label="${label}"`);
  expect(start, `Rendered ${label} section`).toBeGreaterThanOrEqual(0);
  const next = html.indexOf('aria-label=', start + label.length + 15);
  return html.slice(start, next < 0 ? undefined : next);
}
function stat(html: string, label: string): string | undefined {
  return html.match(new RegExp(`<p[^>]*>([^<]+)</p><p[^>]*>${label}</p>`))?.[1];
}
function cards(html: string): string[] {
  return html.split(/<li[^>]*data-candidate-card="true"[^>]*>/).slice(1);
}
function expectAskingSummary(html: string, expected: { count: number; low: string; high: string; average: string }) {
  const prices = block(html, 'Prices from current market context');
  expect(stat(prices, 'Low Asking Price')).toBe(expected.low);
  expect(stat(prices, 'High Asking Price')).toBe(expected.high);
  expect(stat(prices, 'Average Asking Price')).toBe(expected.average);
  expect(prices).toContain(`Based on ${expected.count} active listing`);
  expect(prices).toContain('do not set the primary sold-comps value');
}
function expectHeld(row: Row) {
  expect(candidateFinalDecision(row).code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
  expect(summarizeCurrentMarketPrices([row])).toEqual(EMPTY);
  for (const side of ['left', 'right'] as const) {
    const html = render([row], side);
    expect(html).toContain(`aria-label="${side === 'left' ? 'Item A' : 'Item B'} evidence review"`);
    expect(stat(html, 'Candidates')).toBe('1');
    expect(stat(html, 'Current market context')).toBe('0');
    expect(stat(html, 'Used in valuation')).toBe('0');
    expect(cards(html)).toHaveLength(1);
    expect(cards(html)[0]).toContain(row.title);
    expect(cards(html)[0]).not.toMatch(/data-final-decision-code="ACTIVE_MARKET_CONTEXT/);
    expectAskingSummary(html, { count: 0, low: 'Not available', high: 'Not available', average: 'Not available' });
  }
}

beforeEach(() => { offline.model.mockReset(); offline.model.mockImplementation(() => { throw new Error('Unconfigured model call forbidden'); }); offline.fetch.mockClear(); offline.db.mockClear(); vi.stubGlobal('fetch', offline.fetch); });
afterEach(() => { expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('actual Item A/B CoinSet Current Market Context visual admission', () => {
  it.each(['left', 'right'] as const)('%s retains screenshot rank 5/6 score 50 images but excludes not_reviewed rows from counts, prices and context cards', side => {
    const rows = [5, 6].map(rank => active(`${TITLE} — retained rank ${rank}`, {
      metadataMatchRank: rank, metadataMatchScore: 50, price: rank === 5 ? 1 : 999,
      visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded'),
    }));
    const packet = { listings: rows, visualFilter: { contextListings: clone(rows) } };
    const retained = evidenceReviewCandidates({ id: 'ebay_active', label: 'eBay Active', packet });
    expect(retained).toHaveLength(2);
    expect(retained.map(row => [row.metadataMatchRank, row.metadataMatchScore, row.imageUrl])).toEqual([[5, 50, IMAGE], [6, 50, IMAGE]]);
    const html = render(retained, side);
    expect(stat(html, 'Candidates')).toBe('2'); expect(stat(html, 'Not used')).toBe('2');
    expect(cards(html)).toHaveLength(2);
    expect(html).toContain('Rank #5'); expect(html).toContain('Rank #6');
    expect(html.match(/Score 50\/100/g)).toHaveLength(2);
    expect(html.match(/alt="Candidate item"/g)).toHaveLength(2);
    expect(stat(html, 'Current market context')).toBe('0');
    expect(html).not.toMatch(/data-final-decision-code="ACTIVE_MARKET_CONTEXT/);
    expectAskingSummary(html, { count: 0, low: 'Not available', high: 'Not available', average: 'Not available' });
  });

  it('uses the actual executor/parser completed receipt for an exact match, asking-only on both item sides', async () => {
    offline.model.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic comparison confirms the same complete raw set.',
      visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false },
    }] }) } }] });
    const metadata = buildVisualTargetMetadata({ title: TITLE, category: 'coins', itemType: 'coin_set', fullItemDetails: {
      setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set', numberOfCoins: 5, isGraded: 'No',
    } });
    const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'Offline CoinSet',
      targetImageUrl: TARGET_IMAGE, targetMetadata: metadata, visualProvider: 'openai',
      listings: [active(TITLE, { visualExecution: undefined, visualReviewStatus: undefined, price: 220 })] });
    expect(offline.model).toHaveBeenCalledTimes(1);
    const row = result.listings[0];
    expect(candidateExecutionReceipt(row)).toMatchObject({ state: 'completed', identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' } });
    expect(hasActualVisualResponse(row)).toBe(true);
    expect(row.visualExecution?.attempts.at(-1)?.outcome).toBe('usable_review');
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 220, high: 220, average: 220 });
    expect(summarizeUsedValuationPrices([row])).toEqual(EMPTY);
    for (const side of ['left', 'right'] as const) {
      const html = render([row], side);
      expect(stat(html, 'Candidates')).toBe('1'); expect(stat(html, 'Current market context')).toBe('1');
      expect(stat(html, 'Used in valuation')).toBe('0');
      expect(cards(html)[0]).toContain('data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"');
      expect(cards(html)[0]).toContain('MATCH CONFIRMED — CURRENT MARKET CONTEXT');
      expectAskingSummary(html, { count: 1, low: '$220', high: '$220', average: '$220' });
      expect(block(html, 'Prices from items used in valuation')).toContain('Based only on 0 candidates');
    }
  });
});

const heldCases: Array<[string, Row]> = [
  ['raw match flags without a receipt', { visualExecution: undefined, visualIdentityResult: 'match', visualMatchConfirmed: true }],
  ['audit match and required flags without dispatch', { visualExecution: undefined, visualRequirement: 'required', visualAudit: { finalPass: 'initial', initialVerdict: 'match' } }],
  ['legacy unknown receipt with stale match', { visualExecution: { ...receipt(), state: 'unknown', attempts: [] } }],
  ['not reviewed with available image', { visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('workflow_context_only') }],
  ['rough match response', { visualReviewStatus: 'rough_match', visualExecution: receipt('rough_match') }],
  ['unreadable response', { visualReviewStatus: 'unreadable', visualExecution: receipt('unreadable') }],
  ['mismatch response', { visualReviewStatus: 'mismatch', visualExecution: receipt('mismatch') }],
  ['rough receipt despite raw match flags', { visualReviewStatus: 'match', visualExecution: receipt('rough_match'), visualIdentityResult: 'match' }],
  ['unreadable receipt despite raw match flags', { visualReviewStatus: 'match', visualExecution: receipt('unreadable') }],
  ['mismatch receipt despite raw match flags', { visualReviewStatus: 'match', visualExecution: receipt('mismatch') }],
  ['contrary raw rough verdict despite completed match receipt', { visualReviewStatus: 'rough_match' }],
  ['contrary raw unreadable verdict despite completed match receipt', { visualReviewStatus: 'unreadable' }],
  ['contrary raw mismatch verdict despite completed match receipt', { visualReviewStatus: 'mismatch' }],
  ['provider failed before any usable review', { visualExecution: { ...receipt(), state: 'dispatched_inconclusive', reasonCode: 'provider_error', attempts: [attempt('initial', 'error')] } }],
  ['timed out before any usable review', { visualExecution: { ...receipt(), state: 'timed_out', reasonCode: 'candidate_timeout', attempts: [attempt('initial', 'timed_out')] } }],
  ['pending initial call', { visualExecution: { ...receipt(), state: 'selected_pending', attempts: [attempt('initial', 'started')] } }],
  ['selected but not dispatched', { visualExecution: { ...createNotDispatchedVisualExecution('selected_not_dispatched'), state: 'selected_pending', selectedForReview: true } }],
  ['review cap', { visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded') }],
  ['adaptive review window skip', { visualExecution: createNotDispatchedVisualExecution('adaptive_window_limit') }],
  ['adaptive match-target skip', { visualExecution: createNotDispatchedVisualExecution('adaptive_match_target') }],
  ['overall deadline skip', { visualExecution: createNotDispatchedVisualExecution('overall_deadline') }],
  ['pre-vision score exclusion even without images', { imageUrl: undefined, visualReviewStatus: 'not_reviewed', evidenceDisposition: 'pre_vision_score_excluded', visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable') }],
  ['usable retry without actual initial dispatch', { visualExecution: { ...receipt(), attempts: [attempt('high_resolution_retry')] } }],
  ['non-visual identity origin', { visualExecution: { ...receipt(), identity: { origin: 'unknown', result: 'match', reviewVerdict: 'match' } } }],
  ['missing exact receipt verdict', { visualExecution: { ...receipt(), identity: { origin: 'visual', result: 'match' } } }],
  ['noncompleted state despite retained usable attempt', { visualExecution: { ...receipt(), state: 'dispatched_inconclusive' } }],
  ['stale initial match with deciding retry rough', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', retryVerdict: 'rough_match' }, visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] } }],
  ['stale initial match with deciding retry unreadable', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', retryVerdict: 'unreadable' }, visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] } }],
  ['stale initial match with deciding retry mismatch', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', retryVerdict: 'mismatch' }, visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] } }],
  ['failed final retry cannot borrow a usable initial match', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'failed', initialVerdict: 'match' }, visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry', 'error')] } }],
  ['pending final retry cannot borrow a usable initial match', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match' }, visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry', 'started')] } }],
  ['deciding initial unreadable despite stale receipt', { visualAudit: { finalPass: 'initial', initialVerdict: 'unreadable', retryStatus: 'not_needed' } }],
  ['deciding retry match without a dispatched retry', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', retryVerdict: 'match' } }],
  ['failed retry status despite stale matching final projection', { visualAudit: { finalPass: 'initial', initialVerdict: 'match', retryStatus: 'failed' } }],
  ['unavailable adjudication despite stale matching projection', { visualAudit: { finalPass: 'initial', initialVerdict: 'match', adjudicationStatus: 'unavailable' } }],
  ['contrary visualIdentityResult rough flag', { visualIdentityResult: 'rough_match' }],
  ['contrary visualIdentityResult unreadable flag', { visualIdentityResult: 'unreadable' }],
  ['contrary visualIdentityResult mismatch flag', { visualIdentityResult: 'mismatch' }],
];
describe('unconfirmed, unavailable, skipped and stale receipts stay visible outside Current Market Context', () => {
  it.each(heldCases)('%s', (name, patch) => expectHeld(active(name, clone(patch))));
  it('admits a successful actual deciding retry without counting it as another candidate', () => {
    const row = active('Successful deciding retry', { visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'unreadable', retryVerdict: 'match' },
      visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] } });
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 200, high: 200, average: 200 });
  });
});

describe('Comics / Original Art current-market context does not require visual confirmation', () => {
  it('admits an image-bearing Original Art listing with no visual review', () => {
    const row = active('Original Art with candidate image', {
      category: 'comics', itemType: 'original_art', visualReviewStatus: 'not_reviewed',
      visualExecution: createNotDispatchedVisualExecution('workflow_context_only'),
      visualRequirement: 'not_required_original_art',
    });

    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'original_art_context' });
    expect(candidateFinalDecision(row)).toMatchObject({
      code: 'ACTIVE_ORIGINAL_ART_CONTEXT',
      label: 'CURRENT MARKET CONTEXT — ORIGINAL ART (VISUAL NOT REQUIRED)',
    });
    expect(summarizeCurrentMarketPrices([row])).toEqual({ count: 1, low: 200, high: 200, average: 200 });
  });

  it('keeps an image-less Original Art listing in context under the same non-visual policy', () => {
    const row = imageLess('Original Art without candidate image', {
      category: 'comics', itemType: 'original_art', visualRequirement: 'not_required_original_art',
    });

    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'original_art_context' });
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_ORIGINAL_ART_CONTEXT');
  });

  it('does not relabel an admitted Original Art Sold-Comps valuation as a hard exclusion when a stale execution hold is present', () => {
    const row = active('X-Men / Jim Lee Original Art Sketch Autograph Custom Label CGC 9.8', {
      category: 'comics', itemType: 'original_art', sourceId: 'sold_comps', sourceRole: 'completed_sale',
      saleStatus: 'completed', priceBasis: 'sold', evidenceDisposition: 'valuation_eligible', valuationEligible: true,
      visualRequirement: 'not_required_original_art', metadataRanking: { scorerRole: 'original_art_relevance' },
      visualExecution: createNotDispatchedVisualExecution('workflow_context_only', { hardExclusion: true }),
      valuationUse: {
        sourceAdmission: { verification: 'verified', blockerCodes: [], reasonDetails: [] },
        identityAdmission: { accepted: true, basis: 'server_original_art_market_relevance', categoryIdentity: { conflicts: [] } },
        use: { code: 'CURRENT_SALES_PRIMARY', reasonCodes: [] },
      },
      evidenceReasons: ['Original Art evidence verified from the completed Sold-Comps listing.'],
    });

    expect(candidateFinalDecision(row)).toMatchObject({
      label: 'USED IN VALUATION', code: 'CURRENT_SALES_PRIMARY',
      reason: expect.stringContaining('visual comparison is not required'),
    });
    const submitted = stampCandidateDisplayIntake([row], 'item_a', 'request-art');
    const finalRows = submitted.map((submittedRow, intakeOrdinal) => ({ ...submittedRow, valuationUse: {
      ...row.valuationUse,
      auditRef: { side: 'item_a', analysisRunId: 'analysis-art', intakeOrdinal,
        displayCorrelation: submittedRow.displayCorrelation,
        sourceCorrelation: { metadataOriginOccurrenceKey: submittedRow.metadataOriginOccurrenceKey } },
    } }));
    const html = render([], 'left', {
      side: 'item_a', requestRunId: 'request-art', submitted, finalRows, analysisRunId: 'analysis-art',
    }, [source(submitted, 'sold_comps')]);
    expect(html).toContain('USED IN VALUATION');
    expect(html).toContain('visual comparison is not required');
    expect(html).not.toContain('NOT USED — HARD EXCLUSION');
  });

  it('does not relax unresolved visual review for an ordinary Single Comic', () => {
    const row = active('Ordinary comic with candidate image', {
      category: 'comics', itemType: 'single_comic', visualReviewStatus: 'not_reviewed',
      visualExecution: createNotDispatchedVisualExecution('workflow_context_only'),
    });

    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(candidateFinalDecision(row).code).toBe('ACTIVE_VISUAL_CONFIRMATION_REQUIRED');
  });

  it('keeps a material Original Art identity conflict excluded', () => {
    const row = active('Original Art with material identity conflict', {
      category: 'comics', itemType: 'original_art', evidenceDisposition: 'rejected_objective_conflict',
      evidenceReasons: ['Original Art artist count differs: candidate title identifies an additional artist while the target has one artist.'],
      visualRequirement: 'not_required_original_art', visualReviewStatus: 'not_reviewed',
      visualExecution: createNotDispatchedVisualExecution('workflow_context_only'),
    });

    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(candidateFinalDecision(row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
  });

  it('hard-excludes an Original Art candidate whose artist is unknown', async () => {
    const targetMetadata = buildVisualTargetMetadata({
      title: 'The Spectacular Spider-Man #222 Original Art', category: 'comics', itemType: 'original_art',
      fullItemDetails: { artistName: 'Sal Buscema', comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' },
    });
    const result = await filterVisualSourceCandidates({
      sourceRole: 'ebay', sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE, targetMetadata,
      listings: [
        active('The Spectacular Spider-Man #222 (199) Carnage Marvel VF-', {
          category: 'comics', itemType: 'original_art',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' }),
        }),
        active('Sal Buscema The Spectacular Spider-Man #222 Original Art', {
          category: 'comics', itemType: 'original_art',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' }),
        }),
        active('The Spectacular Spider-Man #222 Production Art by Sal Buscema', {
          category: 'comics', itemType: 'original_art',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' }),
        }),
        active('Sal Buscema 1991 X-MEN #1 JIM LEE PROMOTIONAL ART COVER MARVEL COMICS', {
          category: 'comics', itemType: 'original_art', type: 'Production Art',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' }),
        }),
        active('The Spectacular Spider-Man #222 Original Art by Sal Buscema', {
          category: 'comics', itemType: 'original_art',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222', artType: 'Licensed Reproduction' }),
        }),
        active('Sal Buscema The Spectacular Spider-Man #222 Original Art', {
          category: 'comics', itemType: 'original_art',
          originalLicensedReproduction: 'Licensed Reproduction',
          itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' }),
        }),
      ],
    });
    const unknownArtist = result.contextListings?.find((candidate) => candidate.title?.startsWith('The Spectacular')) as Row | undefined;
    const knownArtist = result.contextListings?.find((candidate) => candidate.title?.startsWith('Sal Buscema')) as Row | undefined;
    const productionArt = result.contextListings?.find((candidate) => candidate.title?.includes('Production Art')) as Row | undefined;
    const productionArtTypeField = result.contextListings?.find((candidate) => candidate.type === 'Production Art') as Row | undefined;
    const licensedReproduction = result.contextListings?.find((candidate) => candidate.itemDetails?.includes('Licensed Reproduction')) as Row | undefined;
    const rootLicensedReproduction = result.contextListings?.find((candidate) => candidate.originalLicensedReproduction === 'Licensed Reproduction') as Row | undefined;
    expect(unknownArtist).toBeDefined();
    expect(unknownArtist).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(unknownArtist?.evidenceReasons?.join(' ')).toContain('Original Art artist is unknown');
    expect(candidateExecutionReceipt(unknownArtist as Row)).toMatchObject({ hardExclusion: true, reasonCode: 'declared_identity_conflict' });
    expect(currentMarketContextAdmission(unknownArtist as Row).eligible).toBe(false);
    expect(candidateFinalDecision(unknownArtist as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(knownArtist).toMatchObject({ evidenceDisposition: 'context_only', visualReviewStatus: 'not_reviewed' });
    expect(currentMarketContextAdmission(knownArtist as Row)).toEqual({ eligible: true, basis: 'original_art_context' });
    expect(productionArt).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(productionArt?.evidenceReasons?.join(' ')).toContain('Production Art');
    expect(currentMarketContextAdmission(productionArt as Row).eligible).toBe(false);
    expect(candidateFinalDecision(productionArt as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(productionArtTypeField).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(productionArtTypeField?.evidenceReasons?.join(' ')).toContain('Production Art');
    expect(candidateExecutionReceipt(productionArtTypeField as Row)).toMatchObject({ hardExclusion: true, reasonCode: 'declared_identity_conflict' });
    expect(currentMarketContextAdmission(productionArtTypeField as Row).eligible).toBe(false);
    expect(candidateFinalDecision(productionArtTypeField as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(licensedReproduction).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(licensedReproduction?.evidenceReasons?.join(' ')).toMatch(/Licensed Reproduction|not original artwork/i);
    expect(candidateExecutionReceipt(licensedReproduction as Row)).toMatchObject({ hardExclusion: true, reasonCode: 'declared_identity_conflict' });
    expect(currentMarketContextAdmission(licensedReproduction as Row).eligible).toBe(false);
    expect(candidateFinalDecision(licensedReproduction as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(rootLicensedReproduction).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(rootLicensedReproduction?.evidenceReasons?.join(' ')).toMatch(/Licensed Reproduction|not original artwork/i);
    expect(candidateExecutionReceipt(rootLicensedReproduction as Row)).toMatchObject({ hardExclusion: true, reasonCode: 'declared_identity_conflict' });
    expect(currentMarketContextAdmission(rootLicensedReproduction as Row).eligible).toBe(false);
    expect(candidateFinalDecision(rootLicensedReproduction as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
  });

  it('hard-excludes a printed comic when Original Art physical evidence is unproven', async () => {
    const targetMetadata = buildVisualTargetMetadata({
      title: 'The Spectacular Spider-Man #222 Original Art', category: 'comics', itemType: 'original_art',
      fullItemDetails: { artistName: 'Sal Buscema', comicSeries: 'The Spectacular Spider-Man', issueNumber: '222' },
    });
    const result = await filterVisualSourceCandidates({
      sourceRole: 'ebay', sourceLabel: 'eBay Active', targetImageUrl: TARGET_IMAGE, targetMetadata,
      listings: [active('Sal Buscema The Spectacular Spider-Man #222 CGC 9.8 Blank Cover Marvel Comics', {
        category: 'comics', itemType: 'original_art',
        itemDetails: JSON.stringify({ comicSeries: 'The Spectacular Spider-Man', issueNumber: '222', publisher: 'Marvel', artType: 'Cover' }),
      })],
    });
    const candidate = result.contextListings?.[0] as Row | undefined;
    expect(candidate).toMatchObject({ evidenceDisposition: 'rejected_objective_conflict', visualReviewStatus: 'mismatch' });
    expect(candidate?.evidenceReasons?.join(' ')).toContain('Original Art evidence is unproven');
    expect(candidateExecutionReceipt(candidate as Row)).toMatchObject({ hardExclusion: true, reasonCode: 'declared_identity_conflict' });
    expect(currentMarketContextAdmission(candidate as Row).eligible).toBe(false);
    expect(candidateFinalDecision(candidate as Row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
  });
});

describe('candidate image genuinely unavailable is the narrow nonvisual exception', () => {
  it.each(['candidate_image_unavailable', 'workflow_context_only', 'legacy_no_receipt'])('allows genuine missing images under %s with an explicit label and asking-only prices', reason => {
    const row = imageLess(`Missing image ${reason}`, { visualExecution: reason === 'legacy_no_receipt' ? undefined : createNotDispatchedVisualExecution(reason as VisualExecutionReasonCode) });
    expect(normalizeMarketplaceCandidate(row)).toMatchObject({ imageUrl: null, imageUrls: [], imageAvailability: 'missing' });
    const decision = candidateFinalDecision(row);
    expect(decision.code).toMatch(/^ACTIVE_MARKET_CONTEXT/); expect(decision.label).toBe(NO_IMAGE_LABEL);
    expect(summarizeUsedValuationPrices([row])).toEqual(EMPTY);
    for (const side of ['left', 'right'] as const) {
      const html = render([row], side);
      expect(stat(html, 'Current market context')).toBe('1'); expect(cards(html)).toHaveLength(1);
      expect(cards(html)[0]).toContain(NO_IMAGE_LABEL); expect(cards(html)[0]).toContain('Candidate image unavailable');
      expectAskingSummary(html, { count: 1, low: '$200', high: '$200', average: '$200' });
    }
  });
  it.each([
    ['imageUrl', { imageUrl: IMAGE }], ['thumbnailUrl', { thumbnailUrl: IMAGE }],
    ['imageUrls gallery', { imageUrls: [IMAGE] }], ['images string gallery', { images: [IMAGE] }],
    ['images URL objects', { images: [{ url: IMAGE }] }], ['images SRC objects', { images: [{ src: IMAGE }] }],
  ] as Array<[string, Row]>)('does not trust unavailable receipt when canonical %s contains an image', (name, fields) => {
    const row = imageLess(`Unavailable receipt but ${name}`, fields);
    expect(normalizeMarketplaceCandidate(row).imageUrls).toEqual([IMAGE]);
    expectHeld(row);
  });
  // Existing visual preparation accepts these transport/presentation aliases.
  // A missing-image receipt must not bypass an image supplied in another shape.
  it.each([
    ['nested image.imageUrl', { image: { imageUrl: IMAGE } }],
    ['image_url', { image_url: IMAGE }],
    ['galleryImages', { galleryImages: [{ url: IMAGE }] }],
    ['itemDetails images', { itemDetails: { images: [IMAGE] } }],
    ['JSON fullItemDetails gallery', { fullItemDetails: JSON.stringify({ imageUrls: [IMAGE] }) }],
    ['normalizedStructuredMetadata thumbnail', { normalizedStructuredMetadata: { thumbnailUrl: IMAGE } }],
  ] as Array<[string, Row]>)('does not use the missing-image exception for available %s', (name, fields) => {
    expectHeld(imageLess(`Available alias ${name}`, fields));
  });
  it.each([
    ['target_image_unavailable', { visualExecution: createNotDispatchedVisualExecution('target_image_unavailable') }],
    ['pending', { visualExecution: { ...createNotDispatchedVisualExecution('candidate_image_unavailable'), state: 'selected_pending', selectedForReview: true } }],
    ['review cap', { visualExecution: createNotDispatchedVisualExecution('selection_excluded') }],
    ['provider error', { visualExecution: createNotDispatchedVisualExecution('provider_error') }],
    ['timeout', { visualExecution: createNotDispatchedVisualExecution('candidate_timeout') }],
    ['failure attempts', { visualExecution: { ...createNotDispatchedVisualExecution('candidate_image_unavailable'), attempts: [attempt('initial', 'error')] } }],
    ['contrary rough verdict', { visualReviewStatus: 'rough_match' }],
    ['contrary unreadable verdict', { visualReviewStatus: 'unreadable' }],
    ['contrary mismatch verdict', { visualReviewStatus: 'mismatch' }],
    ['deterministic mismatch', { visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable', { identity: { origin: 'deterministic', result: 'mismatch' } }) }],
    ['hard exclusion', { visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable', { hardExclusion: true }) }],
    ['objective identity conflict', { evidenceDisposition: 'rejected_objective_conflict', evidenceReasons: ['Known set identity differs.'] }],
    ['malformed missing-image receipt', { visualExecution: { version: 1, state: 'not_dispatched', reasonCode: 'candidate_image_unavailable', attempts: null } }],
    ['stale review audit', { visualAudit: { finalPass: 'initial', initialVerdict: 'match' } }],
  ] as Array<[string, Row]>)('no-image exception does not clear %s', (name, patch) => expectHeld(imageLess(`No image but ${name}`, patch)));

  it.each(['conflicting raw/graded', 'unknown required grading'])('no-image exception does not clear %s comparisons', kind => {
    const metadata = buildVisualTargetMetadata({ title: TITLE, category: 'coins', itemType: 'coin_set', isGraded: 'Yes', grade: 'MS65', certificationCompany: 'PCGS', fullItemDetails: { isGraded: 'Yes' } });
    const row = imageLess(`No image ${kind}`, kind === 'conflicting raw/graded' ? { isGraded: 'No' } : { isGraded: 'Unknown' });
    row.metadataFieldComparisons = buildMetadataFieldComparisons(metadata, row);
    expectHeld(row);
  });

  it('does not let a high metadata score override a required graded-target hold', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Vintage toy', category: 'vintage_toys', itemType: 'action_figure', isGraded: 'Yes', grade: '85', certificationCompany: 'AFA', fullItemDetails: { isGraded: 'Yes' } });
    const row = active('Vintage toy — visibly raw candidate', {
      category: 'vintage_toys', itemType: 'action_figure', metadataMatchScore: 80,
      visualReviewStatus: 'unreadable', isGraded: 'Unknown',
      visualEvidence: { rawOrLooseVisible: true, slabVisible: false, gradingLabelVisible: false, graderVisible: false },
    });
    row.metadataFieldComparisons = buildMetadataFieldComparisons(metadata, row);
    expectHeld(row);
  });

  it('hard-excludes the screenshot-shaped grading difference even when booleans are incomplete', () => {
    const metadata = buildVisualTargetMetadata({ title: 'Vintage toy', category: 'vintage_toys', itemType: 'action_figure', isGraded: 'Yes', grade: '80', certificationCompany: 'AFA', fullItemDetails: { isGraded: 'Yes' } });
    const row = active('1984 Transformers G1 Megatron PRE-RUB Complete Box Foam Accessories Instructions', {
      category: 'vintage_toys', itemType: 'action_figure', metadataMatchScore: 80,
      visualReviewStatus: 'unreadable', visualEvidence: undefined,
      visualReviewRationale: 'Target: clear protective holder surrounds the boxed item. Candidate: no grading slab or grading label is visible; the box and toy are shown outside any graded holder. Major condition and grading-presentation difference.',
      visualDifferences: [{ field: 'holder_and_grade', targetObservation: 'Clear protective holder', candidateObservation: 'No grading slab or grading label; outside any graded holder', impact: 'Major condition and grading-presentation difference.' }],
    });
    row.metadataFieldComparisons = buildMetadataFieldComparisons(metadata, row);
    expectHeld(row);
  });

  it('produces genuine candidate-missing and target-missing receipts with the actual executor without any model call', async () => {
    const run = (listings: Row[], targetImageUrl: string | null) => filterVisualSourceCandidates({
      sourceRole: 'marketplace', sourceLabel: 'Offline missing-image receipt', targetMetadata: 'title=Example collectible; category=other',
      targetImageUrl, visualProvider: 'openai', listings,
    });
    const candidateMissing = await run([imageLess('Example collectible')], TARGET_IMAGE);
    const candidateRow = [...candidateMissing.listings, ...(candidateMissing.contextListings ?? [])][0];
    expect(candidateRow.visualExecution).toMatchObject({ state: 'not_dispatched', reasonCode: 'candidate_image_unavailable', attempts: [] });
    expect(candidateFinalDecision(candidateRow).label).toBe(NO_IMAGE_LABEL);
    const targetMissing = await run([active('Example collectible', { visualExecution: undefined, visualReviewStatus: undefined })], null);
    const targetRow = [...targetMissing.listings, ...(targetMissing.contextListings ?? [])][0];
    expect(targetRow.visualExecution).toMatchObject({ reasonCode: 'target_image_unavailable', attempts: [] });
    expectHeld(targetRow); expect(offline.model).not.toHaveBeenCalled();
  });
});

describe('rendered price cohorts and final receipt controls', () => {
  it.each(['left', 'right'] as const)('%s excludes held extreme prices without changing valid context low/high/average', side => {
    const rows = [active('Exact matched ask', { price: 220 }), imageLess('Allowed no image ask', { price: 180 }),
      active('Held cheap rough', { price: 1, visualReviewStatus: 'rough_match', visualExecution: receipt('rough_match') }),
      active('Held expensive cap', { price: 10000, visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded') })];
    const html = render(rows, side);
    expect(stat(html, 'Candidates')).toBe('4'); expect(stat(html, 'Current market context')).toBe('2');
    expect(cards(html)).toHaveLength(4); expect(stat(html, 'Used in valuation')).toBe('0');
    expectAskingSummary(html, { count: 2, low: '$180', high: '$220', average: '$200' });
  });

  it.each(['left', 'right'] as const)('%s keeps actual current-request final sold and historic reports in separate cohorts', side => {
    const scopeSide = side === 'left' ? 'item_a' : 'item_b';
    const sold = active('Final primary sold control', { sourceId: 'sold_comps', sourceRole: 'completed_sale', saleStatus: 'completed', priceBasis: 'sold', price: 300 });
    const historic = active('Final historic sold control', { sourceId: 'sold_comps', sourceRole: 'completed_sale', saleStatus: 'completed', priceBasis: 'sold', price: 120 });
    const submitted = stampCandidateDisplayIntake([sold, historic], scopeSide, `request-${scopeSide}`);
    const finalRows = submitted.map((row, intakeOrdinal) => ({ ...row, valuationUse: {
      identityAdmission: { accepted: true },
      use: intakeOrdinal === 0 ? { code: 'CURRENT_SALES_PRIMARY' } : { code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 120, historicCurrency: 'USD', historicSaleDate: '2024-02-03' },
      auditRef: { side: scopeSide, analysisRunId: 'actual-current-display-run', intakeOrdinal, displayCorrelation: row.displayCorrelation,
        sourceCorrelation: { metadataOriginOccurrenceKey: row.metadataOriginOccurrenceKey } },
    } }));
    const outcome = { side: scopeSide, requestRunId: `request-${scopeSide}`, submitted, finalRows, analysisRunId: 'actual-current-display-run' };
    const activeRows = [active('Independent asking control', { price: 220 })];
    const html = render([], side, outcome, [source(submitted, 'sold_comps'), source(activeRows)]);
    expect(stat(html, 'Candidates')).toBe('3'); expect(stat(html, 'Used in valuation')).toBe('1');
    expect(stat(html, 'Historic market context')).toBe('1'); expect(stat(html, 'Current market context')).toBe('1');
    expect(cards(html)).toHaveLength(3);
    expect(html).toContain('data-final-decision-code="CURRENT_SALES_PRIMARY"');
    expect(html).toContain('data-final-decision-code="HISTORIC_MARKET_CONTEXT"');
    expectAskingSummary(html, { count: 1, low: '$220', high: '$220', average: '$220' });
    const used = block(html, 'Prices from items used in valuation');
    expect(stat(used, 'Low Price')).toBe('$300'); expect(stat(used, 'Average Price')).toBe('$300');
    const history = block(html, 'Historic market context sold prices and sale dates');
    expect(stat(history, 'Low Sold Price')).toBe('$120'); expect(history).toContain('2024-02-03');
    expect(summarizeHistoricMarketContext(finalRows)).toMatchObject({ count: 1, low: 120, high: 120, average: 120 });
  });

  it('non-USD or unknown currencies never contaminate the USD asking-price cohort', () => {
    const rows = [active('USD ask', { price: 220 }), active('CAD ask', { price: 5000, currency: 'CAD' }), active('Unknown currency ask', { price: 1, currency: undefined })];
    expect(summarizeCurrentMarketPrices(rows)).toEqual({ count: 1, low: 220, high: 220, average: 220 });
    for (const side of ['left', 'right'] as const) {
      const html = render(rows, side); expect(cards(html)).toHaveLength(3);
      expectAskingSummary(html, { count: 1, low: '$220', high: '$220', average: '$220' });
    }
  });
  it('non-USD sold and historic amounts stay outside USD summaries and do not become asking prices', () => {
    const sold = active('CAD sold', { sourceId: 'sold_comps', sourceRole: 'completed_sale', saleStatus: 'completed', priceBasis: 'sold', currency: 'CAD', valuationUse: { use: { code: 'UNSUPPORTED_CURRENCY' } } });
    const historic = { ...sold, valuationUse: { use: { code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 999, historicCurrency: 'CAD', historicSaleDate: '2024-02-03' } } };
    expect(candidateFinalDecision(sold).code).toBe('UNSUPPORTED_CURRENCY');
    expect(candidateFinalDecision(historic).code).toBe('HISTORIC_MARKET_CONTEXT');
    expect(summarizeCurrentMarketPrices([sold, historic])).toEqual(EMPTY);
    expect(summarizeUsedValuationPrices([sold, historic])).toEqual(EMPTY);
    expect(summarizeHistoricMarketContext([historic]).count).toBe(0);
  });

  it('shows hard exclusion before historic context when both signals are present', () => {
    const gradingConflict = active('Darth Vader CAS 80+', {
      sourceId: 'sold_comps', sourceRole: 'completed_sale', saleStatus: 'completed', priceBasis: 'sold',
      valuationUse: { use: { code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 120, historicCurrency: 'USD', historicSaleDate: '2024-02-03' } },
      visualReviewStatus: 'mismatch',
      visualReviewRationale: 'Grading state differs: target is explicitly raw, but the candidate explicitly declares graded.',
      visualExecution: { ...receipt('mismatch'), state: 'not_dispatched', hardExclusion: true, reasonCode: 'universal_pre_visual_hold' },
    });
    const decision = candidateFinalDecision(gradingConflict);
    expect(decision.code).toBe('HARD_EXCLUDED');
    expect(decision.label).toBe('NOT USED — HARD EXCLUSION');
    expect(decision.reason).toContain('Grading state differs');
  });

  it('places an older completed auction in Historic Market Context when age is the only blocker', () => {
    const oldGoldinSale = active('1983 Marvel Amazing Spider-Man #238 — Goldin', {
      sourceId: 'goldin', sourceRole: 'completed_sale', saleStatus: 'completed', priceBasis: 'closed',
      completed: true, price: 872.40,
      evidenceDisposition: 'context_only',
      evidenceReasons: ['sale date is older than one year'],
      valuationUse: {
        sourceAdmission: {
          verification: 'verified',
          blockerCodes: ['HISTORICAL_DATE'], sourceBlockers: [],
        },
        use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: ['HISTORICAL_DATE'] },
      },
    });
    const decision = candidateFinalDecision(oldGoldinSale);
    expect(decision).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', label: 'HISTORIC MARKET CONTEXT' });
    expect(decision.reason).toContain('older than 365 days');
    expect(decision.reason).not.toContain('HARD EXCLUSION');
  });
});

describe('Vintage Toys LEGO Piece Count remains informational end to end', () => {
  it('retains 4853 with Piece Count 79 versus 73 for visual review and final display', async () => {
    const metadata = buildVisualTargetMetadata({
      title: 'LEGO Spider-Man Spider-Man\'s Street Chase', category: 'vintage_toys', itemType: 'lego',
      grade: '8.0', certificationCompany: 'AFA', isGraded: 'Yes',
      fullItemDetails: { setNumber: '4853', pieceCount: '79', releaseYear: '2004', theme: 'Spider-Man', complete: 'Yes', packagingType: 'sealed', minifiguresIncluded: 'Yes', retiredStatus: 'Yes', grade: '8.0', certificationCompany: 'AFA', isGraded: 'Yes' },
    });
    const candidate = {
      title: 'LEGO Spider-Man 2 Spider-Man\'s Street Chase 4853 (2004) AFA Graded 8.0 New',
      itemDetails: JSON.stringify({ setNumber: '4853', pieceCount: '73', releaseYear: '2004', theme: 'Spider-Man', complete: 'Yes', packagingType: 'sealed', minifiguresIncluded: 'Yes', retiredStatus: 'Yes', grade: '8.0', certificationCompany: 'AFA', isGraded: 'Yes' }),
      imageUrl: IMAGE, imageUrls: [IMAGE], price: 220, currency: 'USD',
      sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking',
    };

    const routeAssessment = assessSoldCompsPreVisionCandidates({
      category: 'vintage_toys', targetMetadata: metadata, listings: [candidate], targetIsGraded: true,
      ignoreSubjectiveConditionDifferences: true,
    });
    expect(routeAssessment.excluded).toHaveLength(0);
    expect(routeAssessment.eligible).toHaveLength(1);

    offline.model.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ reviews: [{
      candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic visual review confirms the same LEGO set.',
      visualDifferences: [], visualEvidence: { identityMatches: true, artworkMatches: true, rawOrLooseVisible: false, slabVisible: true },
    }] }) } }] });
    const result = await filterVisualSourceCandidates({
      sourceRole: 'marketplace', sourceLabel: 'Offline eBay Active LEGO', targetImageUrl: TARGET_IMAGE,
      targetMetadata: metadata, visualProvider: 'openai', listings: [candidate],
    });
    const row: any = result.listings[0];
    const pieceRow = row.metadataFieldComparisons.find((comparison: any) => comparison.fieldKey === 'pieceCount');
    expect(pieceRow).toMatchObject({ targetValue: '79', candidateValue: '73', status: 'different' });
    expect(row.evidenceDisposition).not.toBe('rejected_objective_conflict');
    expect(row.visualExecution?.hardExclusion).not.toBe(true);
    expect(row.visualExecution?.identity).toMatchObject({ origin: 'visual', result: 'match' });

    const decision = candidateFinalDecision({ ...row, sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking', price: 220, currency: 'USD' });
    expect(decision.label).not.toBe('NOT USED — HARD EXCLUSION');
    expect(decision.code).toBe('ACTIVE_MARKET_CONTEXT_MATCH');
  });

  it('still hard-rejects a genuine LEGO set-number mismatch before visual review', () => {
    const metadata = buildVisualTargetMetadata({
      title: 'LEGO Spider-Man Spider-Man\'s Street Chase', category: 'vintage_toys', itemType: 'lego',
      fullItemDetails: { setNumber: '4853', pieceCount: '79', releaseYear: '2004', theme: 'Spider-Man', complete: 'Yes', packagingType: 'sealed' },
    });
    const mismatch = {
      title: 'LEGO Spider-Man 2 Spider-Man\'s Street Chase 4854 (2004)',
      itemDetails: JSON.stringify({ setNumber: '4854', pieceCount: '79', releaseYear: '2004', theme: 'Spider-Man', complete: 'Yes', packagingType: 'sealed' }),
      imageUrl: IMAGE, imageUrls: [IMAGE], price: 220, currency: 'USD',
    };
    const assessment = assessSoldCompsPreVisionCandidates({ category: 'vintage_toys', targetMetadata: metadata, listings: [mismatch] });
    expect(assessment.eligible).toHaveLength(0);
    expect(assessment.excluded).toHaveLength(1);
    expect(assessment.excluded[0].reasons.join(' ')).toMatch(/set(?:Number| number) differs/i);
  });

  it('does not treat an arbitrary LEGO listing title as candidate completeness', () => {
    const metadata = buildVisualTargetMetadata({
      title: 'LEGO Spider-Man Spider-Man\'s Street Chase', category: 'vintage_toys', itemType: 'lego',
      fullItemDetails: { setNumber: '4853', pieceCount: '79', releaseYear: '2004', theme: 'Spider-Man 2', complete: 'Yes', packagingType: 'sealed' },
    });
    const candidate = {
      title: 'LEGO Spider-Man 2 Spider-Man\'s Street Chase 4853 (2004) AFA Graded 8.0 New',
      itemDetails: JSON.stringify({ setNumber: '4853', pieceCount: '73', releaseYear: '2004', theme: 'Spider-Man 2', packagingType: 'Box' }),
      imageUrl: IMAGE, imageUrls: [IMAGE], price: 220, currency: 'USD',
    };
    const assessment = assessSoldCompsPreVisionCandidates({ category: 'vintage_toys', targetMetadata: metadata, listings: [candidate] });
    expect(assessment.excluded).toHaveLength(0);
    expect(assessment.eligible).toHaveLength(1);
    expect(assessment.eligible[0].metadataFieldComparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'complete', candidateValue: 'Unknown', status: 'unknown' }),
    ]));
  });

  it('keeps a Board Game publisher mismatch visible without creating an outer hard exclusion', () => {
    const metadata = buildVisualTargetMetadata({
      title: 'Monopoly', category: 'vintage_toys', itemType: 'board_game___puzzle',
      fullItemDetails: { gamePuzzleName: 'Monopoly', publisherBrand: 'Parker Brothers', year: '1965', complete: 'Yes', instructionsIncluded: 'Yes', boxIncluded: 'Yes' },
    });
    const candidate = {
      title: 'MONOPOLY 1965 Complete Board Game',
      itemDetails: JSON.stringify({ gamePuzzleName: 'Monopoly', publisherBrand: 'MONOPOLY', year: '1965', complete: 'Yes', instructionsIncluded: 'Yes', boxIncluded: 'Yes' }),
      imageUrl: IMAGE, imageUrls: [IMAGE], price: 40, currency: 'USD',
      sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking',
    };

    const assessment = assessSoldCompsPreVisionCandidates({ category: 'vintage_toys', targetMetadata: metadata, listings: [candidate] });
    expect(assessment.excluded).toHaveLength(0);
    expect(assessment.eligible).toHaveLength(1);
    expect(assessment.eligible[0].metadataFieldComparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'publisherBrand', targetValue: 'Parker Brothers', candidateValue: 'MONOPOLY', status: 'different' }),
    ]));
  });
});
