import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// No provider/model, HTTP or database access is permitted in this domain suite.
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: '' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Historic domain regression: live model forbidden'); }) }));
vi.mock('./db', () => new Proxy({}, { get: (_target, property) => {
  if (property === 'then') return undefined;
  throw new Error(`Historic domain regression: database access forbidden (${String(property)})`);
} }));

import { sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';
import { buildMarketProfile, type ComparableMatch, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { hasVerifiedHistoricSaleEconomics } from './testAiHistoricMarketContext';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import type { CandidateDisplayRow } from '../shared/testAiCandidateLedger';
import { createNotDispatchedVisualExecution, type VisualExecution } from '../shared/testAiVisualExecution';
import { readServerNormalizationReport } from '../shared/testAiValuationUse';

const NOW = new Date('2026-12-30T12:00:00.000Z');
const DAY = 86_400_000;
const KEY = 'synthetic-hakes-historic-domain-key';
const RECENT = '2026-09-15T00:00:00.000Z';
const OLD = '2025-09-15T00:00:00.000Z';
const target: ComparableTarget = {
  title: 'Edge of Spider-Verse #2 November 2014 CGC 9.8', category: 'comics', itemType: 'single_comic',
  grade: '9.8', certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Edge of Spider-Verse', issueNumber: '2', year: '2014', publisher: 'Marvel', printing: '1st Printing' }),
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));

// Synthetic source-stage deciding receipt, not an actual-provider/token replay.
// Hakes' real canonical adapter signs this specialist execution; no generic
// identityApproval is fabricated or issued anywhere in this suite.
function completedMatch(): VisualExecution {
  return { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
    identity: { result: 'match', origin: 'visual', reviewVerdict: 'match', finalDecision: 'match', decidingAttemptOrdinal: 1 },
    attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'usable_review' }] };
}
function raw(id: string, patch: Partial<MarketSale> = {}, effectiveTarget = target): MarketSale {
  return { title: effectiveTarget.title, sourceId: 'hakes', sourceAdapter: 'hakes', marketplace: 'hakes', originMarketplace: 'hakes',
    saleId: `synthetic-hakes-${id}`, url: `https://www.hakes.com/Auction/ItemDetail/${id}/synthetic-domain-fixture`,
    date: OLD, price: 571.56, currency: 'USD', saleStatus: 'completed', priceBasis: 'closed',
    buyerPremium: 'included', shipping: 'excluded', tax: 'excluded',
    evidenceDisposition: 'valuation_eligible', visualRequirement: 'required', visualReviewStatus: 'match',
    visualReviewFinalDecision: 'match', visualExecution: completedMatch(), ...patch };
}
function signed(id: string, patch: Partial<MarketSale> = {}, effectiveTarget = target): MarketSale {
  const sale = raw(id, patch, effectiveTarget);
  const sealed = wire({ ...sale, ...sealCanonicalObservation('hakes', sale, { acquiredAt: NOW, signingKey: KEY }) });
  expect(verifyCanonicalObservation(sealed, { now: NOW, signingKey: KEY }).verified).toBe(true);
  expect(sealed.identityApproval).toBeUndefined();
  return sealed;
}
function normalize(inputs: MarketSale[], effectiveTarget = target) {
  // Exercise the strict current/historic domain owner without opting into the
  // separate no-current-comparables illiquid-extension fallback.
  return wire(inputs).map((input, intakeOrdinal) => normalizeAnalysisMarketSale(input, NOW, { signingKey: KEY,
    target: effectiveTarget, category: effectiveTarget.category, analysisRunId: 'hakes-historic-domain',
    side: 'item_a', intakeOrdinal }).sale);
}
function profile(inputs: MarketSale[], effectiveTarget = target) {
  return buildMarketProfile(effectiveTarget, normalize(inputs, effectiveTarget), null, NOW);
}
function decision(row: ComparableMatch) {
  // The browser receives only JSON, not the normalizer's private WeakMap authority.
  return candidateFinalDecision(wire(row) as unknown as CandidateDisplayRow);
}
function rowById(result: ReturnType<typeof profile>, id: string) {
  const row = result.comparables.find(candidate => candidate.saleId === `synthetic-hakes-${id}`);
  expect(row, id).toBeDefined();
  return row!;
}
function assertNotAdmitted(row: ComparableMatch) {
  expect(row.valuationUse?.use).toMatchObject({ primaryMarketSales: false, currentSaleMedianDiagnostics: false, historicMarketContext: false });
  expect(row.valuationUse?.use.code).not.toBe('HISTORIC_MARKET_CONTEXT');
  expect(row.valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
  expect(decision(row).code).not.toBe('HISTORIC_MARKET_CONTEXT');
  expect(decision(row).code).not.toBe('CURRENT_SALES_PRIMARY');
}
function expectHistoric(row: ComparableMatch, price = 571.56) {
  expect(row.identityAdmission).toMatchObject({ accepted: true, serverFinalApprovalVerified: true, basis: 'server_final_visual' });
  expect(row.identityAdmission?.blockerCodes).not.toContain('REQUIRED_APPROVAL_MISSING');
  expect(row.valuationUse?.sourceAdmission).toMatchObject({ verification: 'verified', verifiedSourceId: 'hakes',
    verifiedSourceDisposition: 'valuation_eligible', normalizationEligible: false, historicMarketContextEligible: true,
    blockerCodes: ['HISTORICAL_DATE'] });
  expect(row.valuationUse?.use).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', historicMarketContext: true,
    historicPrice: price, historicCurrency: 'USD', primaryMarketSales: false, postPolicySaleDiagnostics: false,
    currentSaleMedianDiagnostics: false });
  expect(decision(row)).toMatchObject({ code: 'HISTORIC_MARKET_CONTEXT', label: 'HISTORIC MARKET CONTEXT' });
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Historic domain regression: HTTP forbidden'); }));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('native signed Hakes specialist historic admission', () => {
  it('keeps the $750 current sale primary and the $571.56 old Match historic in the same population', () => {
    const current = signed('current', { date: RECENT, price: 750 });
    const old = signed('old');
    const currentOnly = profile([current]);
    const result = profile([current, old]);
    expect(result).toMatchObject({ primaryValue: 750, saleMedianValue: 750, valuationBasis: 'market_sales',
      authoritativeSaleCount: 1, currentWindowSaleCount: 1 });
    expect(result.primaryValue).toBe(currentOnly.primaryValue);
    expect(result.saleMedianValue).toBe(currentOnly.saleMedianValue);
    expect(result.comparables).toHaveLength(2);
    const recent = rowById(result, 'current');
    expect(recent.identityAdmission).toMatchObject({ accepted: true, serverFinalApprovalVerified: true });
    expect(recent.valuationUse?.use).toMatchObject({ code: 'CURRENT_SALES_PRIMARY', primaryMarketSales: true, historicMarketContext: false });
    expect(decision(recent).code).toBe('CURRENT_SALES_PRIMARY');
    expectHistoric(rowById(result, 'old'));
    expect(result.finalUseReport?.populations.find(population => population.population === 'primary_market_sales')?.count).toBe(1);
    expect(result.finalUseReport?.populations.find(population => population.population === 'historic_market_context')?.count).toBe(1);
  });

  it('does not turn a historic-only population into a current valuation', () => {
    const result = profile([signed('only-old')]);
    expect(result.primaryValue).toBeNull();
    expect(result.currentWindowSaleCount).toBe(0);
    expect(result.authoritativeSaleCount).toBe(0);
    expectHistoric(result.comparables[0]);
  });

  it('uses the same Hakes gate for an unrelated Sports Card collectible', () => {
    const sports: ComparableTarget = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards',
      itemType: 'individual_card', grade: '10', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ year: '1996', manufacturer: 'Topps', player: 'Kobe Bryant', cardNumber: '138' }) };
    const result = profile([signed('sports-current', { date: RECENT, price: 1200 }, sports),
      signed('sports-old', { price: 900 }, sports)], sports);
    expect(result.primaryValue).toBe(1200);
    expect(result.currentWindowSaleCount).toBe(1);
    expectHistoric(rowById(result, 'sports-old'), 900);
  });

  it('preserves the existing Hakes 365-day inclusive boundary and makes day 366 historic', () => {
    // Hakes uses whole elapsed days; do not silently substitute the separate
    // Pokemon Price Tracker millisecond cutoff for this source's existing policy.
    const exact365 = new Date(NOW.getTime() - 365 * DAY).toISOString();
    const day366 = new Date(NOW.getTime() - 366 * DAY).toISOString();
    const inputs = [signed('day365', { date: exact365, price: 750 }), signed('day366', { date: day366 })];
    const sales = normalize(inputs);
    expect(sales.map(sale => sale.recency)).toEqual(['recent', 'historical']);
    expect(readServerNormalizationReport(sales[0])?.sourceAdmission.normalizationEligible).toBe(true);
    expect(hasVerifiedHistoricSaleEconomics(sales[1])).toBe(true);
    const result = buildMarketProfile(target, sales, null, NOW);
    expect(result.primaryValue).toBe(750);
    expect(rowById(result, 'day365').valuationUse?.use.code).toBe('CURRENT_SALES_PRIMARY');
    expectHistoric(rowById(result, 'day366'));
  });

  it('refuses unsigned historic flags and a copied public normalizer report', () => {
    const valid = normalize([signed('authority-control')])[0];
    expect(hasVerifiedHistoricSaleEconomics(valid)).toBe(true);
    const publicCopy = wire(valid);
    expect(publicCopy.analysisIntake?.sourceAdmission.historicMarketContextEligible).toBe(true);
    expect(hasVerifiedHistoricSaleEconomics(publicCopy)).toBe(false);
    expect(readServerNormalizationReport(publicCopy)).toBeUndefined();
    const forged = { ...raw('unsigned'), analysisIntake: publicCopy.analysisIntake, valuationUse: publicCopy.valuationUse };
    expect(hasVerifiedHistoricSaleEconomics(forged)).toBe(false);
    const result = profile([forged]);
    expect(result.comparables[0].valuationUse?.sourceAdmission).toMatchObject({ verification: 'unverified', historicMarketContextEligible: false });
    expect(result.comparables[0].valuationUse?.sourceAdmission.blockerCodes).toContain('PROVENANCE_UNVERIFIED');
    expect(result.comparables[0].identityAdmission?.serverFinalApprovalVerified).toBe(false);
    assertNotAdmitted(result.comparables[0]);
  });

  it.each([
    ['grade', { title: 'Edge of Spider-Verse #2 November 2014 CGC 9.6' }],
    ['company', { title: 'Edge of Spider-Verse #2 November 2014 CBCS 9.8' }],
    ['title/issue', { title: 'Amazing Spider-Man #300 May 1988 CGC 9.8' }],
    ['source', { sourceId: 'sold_comps', sourceAdapter: 'sold_comps' }],
  ] satisfies Array<[string, Partial<MarketSale>]>)('ignores browser mutation of signed %s facts and reconstructs the actual observation', (_label, patch) => {
    const mutated = { ...signed(`mutated-${_label}`), ...patch };
    const verified = verifyCanonicalObservation(mutated, { now: NOW, signingKey: KEY });
    expect(verified.verified).toBe(true);
    expect(verified.sale).toMatchObject({ title: target.title, sourceId: 'hakes' });
    const sale = normalize([mutated])[0];
    expect(sale).toMatchObject({ title: target.title, sourceId: 'hakes' });
    expectHistoric(buildMarketProfile(target, [sale], null, NOW).comparables[0]);
  });

  it.each(['no_match', 'inconclusive'] as const)('keeps an actual final %s out of both price and historic context', finalDecision => {
    const execution = completedMatch();
    execution.identity = { result: finalDecision === 'no_match' ? 'mismatch' : 'manual_unknown', origin: 'visual',
      reviewVerdict: finalDecision === 'no_match' ? 'mismatch' : 'unreadable', finalDecision, decidingAttemptOrdinal: 1 };
    const row = profile([signed(finalDecision, { visualReviewFinalDecision: finalDecision,
      visualReviewStatus: finalDecision === 'no_match' ? 'mismatch' : 'unreadable', visualExecution: execution })]).comparables[0];
    expect(row.visualReviewFinalDecision).toBe(finalDecision);
    expect(row.valuationUse?.sourceAdmission.blockerCodes).toContain(finalDecision === 'no_match' ? 'VISUAL_MISMATCH' : 'REQUIRED_APPROVAL_MISSING');
    assertNotAdmitted(row);
  });

  it.each([
    ['missing execution', undefined],
    ['cap prevented dispatch', createNotDispatchedVisualExecution('selection_excluded')],
    ['failed deciding attempt', { ...completedMatch(), state: 'dispatched_inconclusive', reasonCode: 'provider_error',
      identity: { result: 'not_established', origin: 'none' },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'error', failureCode: 'provider_request_failed' }] }],
  ] as const)('does not treat a public Match label as completed review: %s', (label, execution) => {
    const row = profile([signed(label.replaceAll(' ', '-'), { visualExecution: execution })]).comparables[0];
    expect(row.valuationUse?.sourceAdmission).toMatchObject({ normalizationEligible: false, historicMarketContextEligible: false });
    expect(row.valuationUse?.sourceAdmission.blockerCodes).toContain('REQUIRED_APPROVAL_MISSING');
    expect(row.identityAdmission?.serverFinalApprovalVerified).toBe(false);
    assertNotAdmitted(row);
  });

  it.each([
    ['price', { price: 0 }, 'INVALID_PRICE'],
    ['currency', { currency: 'EUR' }, 'UNSUPPORTED_CURRENCY'],
    ['status', { saleStatus: 'active' }, 'NOT_COMPLETED'],
    ['price basis', { priceBasis: 'unknown' }, 'UNKNOWN_PRICE_BASIS'],
    ['buyer premium', { buyerPremium: 'excluded' }, 'PREMIUM_NOT_INCLUDED'],
    ['lot quantity', { lotQuantity: 2, saleForm: 'lot' }, 'TRANSACTION_LOT_CONFLICT'],
  ] satisfies Array<[string, Partial<MarketSale>, string]>)('preserves independent signed %s safeguards despite a completed Match', (label, patch, blocker) => {
    const row = profile([signed(`economic-${label}`, patch)]).comparables[0];
    expect(row.valuationUse?.sourceAdmission.verification).toBe('verified');
    expect(row.valuationUse?.sourceAdmission.historicMarketContextEligible).toBe(false);
    expect(row.valuationUse?.sourceAdmission.blockerCodes).toContain(blocker);
    assertNotAdmitted(row);
  });

  it('suppresses repeated historic transactions without losing the original historic destination or changing current value', () => {
    const old = signed('duplicate-old');
    const result = profile([signed('duplicate-current', { date: RECENT, price: 750 }), old, wire(old)]);
    expect(result.comparables).toHaveLength(3);
    expect(result.primaryValue).toBe(750);
    expect(result.currentWindowSaleCount).toBe(1);
    const duplicate = result.comparables.find(row => row.valuationUse?.use.code === 'EXACT_DUPLICATE');
    expect(duplicate).toBeDefined();
    assertNotAdmitted(duplicate!);
    const historic = result.comparables.find(row => row.valuationUse?.use.code === 'HISTORIC_MARKET_CONTEXT');
    expect(historic).toBeDefined();
    expectHistoric(historic!);
  });

  it('retains native valuation cap exclusions when specialist current approvals are valid', () => {
    const result = profile(Array.from({ length: 49 }, (_, index) => signed(`cap-${index}`, { date: RECENT, price: 750 })));
    expect(result.selectionDiagnostics).toMatchObject({ selectedForValuation: 48, omittedByCap: 1 });
    expect(result.primaryValue).toBe(750);
    const omitted = result.comparables.filter(row => row.valuationUse?.use.code === 'OMITTED_BY_CAP');
    expect(omitted).toHaveLength(1);
    expect(omitted[0].identityAdmission).toMatchObject({ accepted: true, serverFinalApprovalVerified: true });
    assertNotAdmitted(omitted[0]);
    expect(omitted[0].valuationUse?.use.reasonCodes).toContain('SOURCE_BALANCED_CAP');
  });
});
