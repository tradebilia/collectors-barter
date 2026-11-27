import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { lookupNumistaCoin, mapNumistaGradeToCatalogueBand } from './numistaMetadata';
import type { ComparableTarget } from './testAiComparableEngine';
import {
  GUIDE_TOKEN_MAX_AGE_MS,
  isVerifiedGuideAnchor,
  numistaCoinGuideQuote,
  priceChartingCoinGuideQuote,
  priceChartingVideoGameGuideQuote,
  verifyGuideAnchors,
} from './testAiGuideEvidence';
import { buildAnalysisSnapshot, buildCashAwareTradeTerms } from './testAiAnalysisSnapshot';
import {
  guideAnchorFields,
  normalizeTestAiEvidence,
  type GuideValueAnchor,
} from '../shared/testAiEvidenceNormalization';
import {
  TestAiNumistaGuideReference,
  numistaReferencePrices,
  type NumistaGuideReferencePacket,
} from '../client/src/components/test-ai/TestAiNumistaGuideReference';

// All provider requests are handled by this five-response fixture. Never use
// ambient fetch, credentials, signing configuration, a browser, or a database.
const NOW = new Date('2026-11-26T20:00:00.000Z');
const OPTIONS = { signingKey: 'synthetic-numista-good-regression-key-not-production', now: NOW };
const ENV = {
  NUMISTA_API_KEY: 'synthetic-good-api-key',
  NUMISTA_CLIENT_ID: 'synthetic-good-client',
  NUMISTA_CLIENT_NAME: 'Synthetic Good Regression',
};
const DETAILS = {
  country: 'United States', denomination: '1 Cent', year: '1886', mintMark: '',
  variety: 'Indian Head', itemType: 'SingleCoin', isGraded: 'No', condition: 'good',
};
const TARGET: ComparableTarget = {
  title: '1886 Indian Head Cent', category: 'coins', itemType: 'single_coin',
  grade: 'ungraded', condition: 'good', itemDetails: JSON.stringify(DETAILS),
};
const PRICES = [
  { grade: 'G', price: 4.12 }, { grade: 'VG', price: 4.27 },
  { grade: 'F', price: 5.37 }, { grade: 'VF', price: 5.37 },
  { grade: 'XF', price: 17.38 },
];
const PRICE_PAYLOAD = { currency: 'USD', prices: PRICES };
const TYPE_DETAIL = {
  id: 1886001, title: '1 Cent Indian Head',
  url: 'https://en.numista.com/catalogue/pieces1886001.html',
  object_type: { name: 'Coin' }, issuer: { name: 'United States' },
  min_year: 1859, max_year: 1909, value: { text: '1 Cent' },
  composition: { text: 'Bronze' },
};
const ISSUE = { id: 1886002, year: 1886, mint_letter: '' };

function changedDetails(fields: Record<string, unknown>, base = TARGET): ComparableTarget {
  return { ...base, itemDetails: JSON.stringify({ ...JSON.parse(base.itemDetails!), ...fields }) };
}
function wire(anchor: GuideValueAnchor): GuideValueAnchor {
  return JSON.parse(JSON.stringify(anchor)) as GuideValueAnchor;
}
function syntheticFetch(pricePayload: unknown = PRICE_PAYLOAD, issues: unknown = [ISSUE]) {
  const bodies = [
    { access_token: 'synthetic-good-token', expires_in: 3600 },
    { count: 1, types: [TYPE_DETAIL] }, TYPE_DETAIL, issues, pricePayload,
  ];
  let index = 0;
  return vi.fn(async () => {
    if (index >= bodies.length) throw new Error('Unexpected extra synthetic Numista request');
    const body = bodies[index++];
    return { ok: true, status: 200, json: async () => body };
  });
}
async function acquire(target = TARGET, pricePayload: unknown = PRICE_PAYLOAD, issues: unknown = [ISSUE]) {
  const fetchMock = syntheticFetch(pricePayload, issues);
  const result = await lookupNumistaCoin(target, fetchMock as unknown as typeof fetch, ENV);
  expect(fetchMock).toHaveBeenCalledTimes(5);
  expect(result.status).toBe('success');
  return { result, quote: numistaCoinGuideQuote(result, target, OPTIONS), fetchMock };
}
function markup(packet: NumistaGuideReferencePacket): string {
  return renderToStaticMarkup(createElement(TestAiNumistaGuideReference, { packet }));
}
function selectedGrades(html: string): string[] {
  return [...html.matchAll(/data-guide-grade="([^"]+)" data-guide-selected="true"/g)].map(match => match[1]);
}
function summaryFor(target: ComparableTarget, anchor: GuideValueAnchor | null) {
  return normalizeTestAiEvidence(target, [{
    id: 'numista', label: 'Numista Coin Catalog', kind: 'reference', status: 'success',
    fields: guideAnchorFields(anchor),
  }]);
}
function snapshotFor(target: ComparableTarget, anchor: GuideValueAnchor | null, now = NOW) {
  return buildAnalysisSnapshot({ target, sales: [], evidenceSummary: summaryFor(target, anchor), now }, OPTIONS);
}
async function expectGoodPath(target: ComparableTarget) {
  const { result, quote } = await acquire(target);
  expect(result.data).toMatchObject({
    guideIssueId: ISSUE.id, guideIssueYear: 1886, guideIssueMintMark: '',
    guideValue: 4.12, guideCurrency: 'USD', guideGrade: 'G',
    guideSelectedGrade: 'GOOD', guideMatchType: 'mapped',
  });
  expect(result.data?.guidePrices).toEqual(PRICES.map(row => ({ grade: row.grade, value: row.price, currency: 'USD' })));
  expect(quote.guideWarnings).toEqual([]);
  expect(quote.guideAnchor).toMatchObject({
    sourceId: 'numista', grade: 'G', selectedGrade: 'GOOD', value: 4.12,
    currency: 'USD', matchType: 'mapped', form: 'single_coin',
    recordedSales: null, totalRecordedSales: null, lastSaleDate: null,
  });
  expect(quote.guideAnchor?.provenanceToken).toBeTruthy();
  const verified = verifyGuideAnchors([wire(quote.guideAnchor!)], target, OPTIONS);
  expect(verified.warnings).toEqual([]);
  expect(verified.trustedAnchors).toHaveLength(1);
  expect(isVerifiedGuideAnchor(verified.trustedAnchors[0], target, NOW)).toBe(true);
  const summary = summaryFor(target, quote.guideAnchor);
  expect(summary.guideAnchors).toHaveLength(1);
  expect(summary.guideAnchors[0].value).toBe(4.12);
  expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
  const profile = snapshotFor(target, quote.guideAnchor).profile;
  expect(profile.primaryValue).toBe(4);
  expect(profile.guideAnchorValue).toBe(4);
  expect(profile.valuationBasis).toBe('guide_fallback');
  expect(profile.authoritativeSaleCount).toBe(0);
  const html = markup({ ...result, ...quote });
  expect(selectedGrades(html)).toEqual(['G']);
  expect(html).toContain('data-guide-grade="G" data-guide-selected="true"');
  expect(html).toContain('bg-emerald-950');
  expect(html).toContain('GOOD → G');
  expect(html).toContain('$4.12');
  expect(html).toContain('Server-verified guide candidate');
  expect(html).not.toContain('used in valuation');
  return { result, quote, profile, html };
}

// Small, finite controls intentionally protect only this raw Good regression;
// this is not a new grading scale or a change to guide/sale admission policy.
describe('saved ungraded SingleCoin Good selects the real Numista G reference end to end', () => {
  it.each(['good', 'Good', 'GOOD', 'gOoD', '  Good  '])('selects and signs G for saved condition %j', async condition => {
    await expectGoodPath(changedDetails({ condition }, { ...TARGET, condition }));
  });

  it.each(['ungraded', '0.00'])('uses Good despite the top-level inventory grade sentinel %j', async grade => {
    await expectGoodPath({ ...TARGET, grade });
  });

  it('uses Good with no grade field and an explicit saved isGraded No', async () => {
    const { grade: _omitted, ...target } = TARGET;
    await expectGoodPath(target);
  });

  it.each(['ungraded', '0.00'])('falls back to itemDetails Good even when itemDetails.grade is %j', async grade => {
    const target = changedDetails({ grade, condition: 'Good' }, { ...TARGET, condition: undefined });
    await expectGoodPath(target);
  });

  it('binds the actual signed target as UNGRADED plus GOOD rather than globally changing its grade', async () => {
    const { quote } = await expectGoodPath(TARGET);
    const payload = JSON.parse(Buffer.from(quote.guideAnchor!.provenanceToken!.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.target).toMatchObject({ grade: 'UNGRADED', condition: 'GOOD', form: 'single_coin' });
    expect(payload.anchor).toMatchObject({ grade: 'G', selectedGrade: 'GOOD', value: 4.12 });
    expect(payload.providerIdentity).toMatchObject({ year: '1886', mintMark: '', form: 'single_coin' });
  });

  it('uses the real OAuth, structured search, type detail, selected issue and USD price request shapes', async () => {
    const { fetchMock, result } = await acquire();
    const calls = fetchMock.mock.calls as unknown as Array<[string, { headers: Record<string, string> }]>;
    expect(new URL(calls[0][0]).pathname).toBe('/api/v3/oauth_token');
    const search = new URL(calls[1][0]);
    expect(search.pathname).toBe('/api/v3/types');
    expect(search.searchParams.get('year')).toBe('1886');
    expect(search.searchParams.get('q')).toContain('1 Cent');
    expect(search.searchParams.get('q')).not.toContain('ungraded');
    expect(new URL(calls[2][0]).pathname).toBe(`/api/v3/types/${TYPE_DETAIL.id}`);
    expect(new URL(calls[3][0]).pathname).toBe(`/api/v3/types/${TYPE_DETAIL.id}/issues`);
    expect(new URL(calls[4][0]).pathname).toBe(`/api/v3/types/${TYPE_DETAIL.id}/issues/${ISSUE.id}/prices`);
    expect(new URL(calls[4][0]).searchParams.get('currency')).toBe('USD');
    expect(calls[4][1].headers.Authorization).toBe('Bearer synthetic-good-token');
    expect(result.data?.guideIssueMintMark).toBe('');
  });

  it.each(['very_good', 'Very Good', 'VERYGOOD', 'VeryGood'])('keeps %j distinct from Good and selects VG at 4.27', async condition => {
    const target = changedDetails({ condition }, { ...TARGET, condition });
    const { result, quote } = await acquire(target);
    expect(mapNumistaGradeToCatalogueBand(condition)).toBe('VG');
    expect(result.data).toMatchObject({ guideGrade: 'VG', guideSelectedGrade: 'VERYGOOD', guideValue: 4.27, guideMatchType: 'mapped' });
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ grade: 'VG', selectedGrade: 'VERYGOOD', value: 4.27 });
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], target, OPTIONS).trustedAnchors).toHaveLength(1);
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual(['VG']);
  });

  it('keeps a known MS65 grade ahead of generic Good and uses the returned UNC band', async () => {
    const target = { ...TARGET, grade: 'MS65', certificationCompany: 'PCGS', title: '1886 Indian Head Cent PCGS MS65' };
    const { result, quote } = await acquire(target, { currency: 'USD', prices: [...PRICES, { grade: 'UNC', price: 125 }] });
    expect(result.data).toMatchObject({ guideGrade: 'UNC', guideSelectedGrade: 'MS65', guideValue: 125, guideMatchType: 'mapped' });
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ grade: 'UNC', selectedGrade: 'MS65', value: 125 });
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], target, OPTIONS).trustedAnchors).toHaveLength(1);
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual(['UNC']);
  });

  it('does not substitute Good G when known MS65 has no returned MS65 or UNC reference', async () => {
    const target = { ...TARGET, grade: 'MS65', certificationCompany: 'PCGS', title: '1886 Indian Head Cent PCGS MS65' };
    const { result, quote } = await acquire(target);
    expect(result.data?.guideValue).toBeNull();
    expect(quote.guideAnchor).toBeNull();
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual([]);
  });
});

describe('saved ungraded SingleCoin Mint selects the real Numista UNC reference end to end', () => {
  const MINT_PRICES = [
    ...PRICES.map(row => ({ ...row })),
    { grade: 'AU', price: 8.08 }, { grade: 'UNC', price: 34.01 },
  ];

  it.each(['mint', 'Mint', 'MINT', 'Mint State', 'Uncirculated'])('maps %j to UNC without changing the raw target binding', async condition => {
    const target = changedDetails({ condition }, { ...TARGET, condition });
    const normalizedCondition = condition.replace(/\s+/g, '').toUpperCase();
    const { result, quote } = await acquire(target, { currency: 'USD', prices: MINT_PRICES });
    expect(mapNumistaGradeToCatalogueBand(condition)).toBe('UNC');
    expect(result.data).toMatchObject({
      guideGrade: 'UNC', guideSelectedGrade: normalizedCondition,
      guideValue: 34.01, guideCurrency: 'USD', guideMatchType: 'mapped',
    });
    expect(result.data?.guidePrices).toEqual(MINT_PRICES.map(row => ({ grade: row.grade, value: row.price, currency: 'USD' })));
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ sourceId: 'numista', grade: 'UNC', value: 34.01, matchType: 'mapped' });
    expect(quote.guideAnchor?.selectedGrade).toBe(normalizedCondition);
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], target, OPTIONS).trustedAnchors).toHaveLength(1);
    expect(snapshotFor(target, quote.guideAnchor).profile).toMatchObject({
      primaryValue: 34, guideAnchorValue: 34, valuationBasis: 'guide_fallback', authoritativeSaleCount: 0,
    });
    const html = markup({ ...result, ...quote });
    expect(selectedGrades(html)).toEqual(['UNC']);
    expect(html).toContain('data-guide-grade="UNC" data-guide-selected="true"');
    expect(html).toContain(normalizedCondition);
    expect(html).toContain(`${normalizedCondition} → UNC`);
    expect(html).toContain('$34.01');
    expect(html).toContain('$4.12');
    expect(html).not.toContain('used in valuation');
  });

  it('does not broaden an unsupported condition into the UNC band', () => {
    expect(mapNumistaGradeToCatalogueBand('Minted')).toBeNull();
    expect(mapNumistaGradeToCatalogueBand('MS')).toBeNull();
  });
});

describe('Good does not invent a Numista band, mint, currency or neighboring price', () => {
  it.each([
    ['G missing', PRICES.filter(row => row.grade !== 'G')],
    ['only VG even at the G amount', [{ grade: 'VG', price: 4.12 }]],
    ['equal F and VF amounts without G', [{ grade: 'F', price: 4.12 }, { grade: 'VF', price: 4.12 }]],
  ])('does not choose a substitute when %s', async (_label, prices) => {
    const { result, quote } = await acquire(TARGET, { currency: 'USD', prices });
    expect(mapNumistaGradeToCatalogueBand('Good')).toBe('G');
    expect(result.data).toMatchObject({ guideValue: null, guideGrade: null, guideSelectedGrade: null, guideMatchType: null });
    expect(result.data?.guidePrices).toHaveLength(prices.length);
    expect(quote.guideAnchor).toBeNull();
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual([]);
    expect(snapshotFor(TARGET, quote.guideAnchor).profile.primaryValue).toBeNull();
  });

  it('highlights only the selected G grade even if other grades return exactly the same amount', async () => {
    const { result, quote } = await acquire(TARGET, { currency: 'USD', prices: PRICES.map(row => ({ ...row, price: 4.12 })) });
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ grade: 'G', selectedGrade: 'GOOD', value: 4.12 });
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual(['G']);
  });

  it.each(['unknown', 'fair', 'poor'])('does not give unsupported saved condition %j a new mapped band', async condition => {
    const target = changedDetails({ condition }, { ...TARGET, condition });
    const { result, quote } = await acquire(target);
    expect(mapNumistaGradeToCatalogueBand(condition)).toBeNull();
    expect(result.data?.guideValue).toBeNull();
    expect(quote.guideAnchor).toBeNull();
    expect(selectedGrades(markup({ ...result, ...quote }))).toEqual([]);
    expect(snapshotFor(target, quote.guideAnchor).profile.primaryValue).toBeNull();
  });

  it.each([
    ['EUR', { currency: 'EUR', prices: PRICES }],
    ['CAD', { currency: 'CAD', prices: PRICES }],
    ['missing currency', { prices: PRICES }],
    ['malformed price list', { currency: 'USD', prices: { G: 4.12 } }],
    ['malformed amount', { currency: 'USD', prices: [{ grade: 'G', price: 'not-a-price' }] }],
    ['negative amount', { currency: 'USD', prices: [{ grade: 'G', price: -4.12 }] }],
    ['missing payload', null],
  ])('does not produce a USD Good guide from %s', async (_label, payload) => {
    const { result, quote } = await acquire(TARGET, payload);
    expect(result.data?.guideValue).toBeNull();
    expect(result.data?.guidePrices).toEqual([]);
    expect(quote.guideAnchor).toBeNull();
    expect(numistaReferencePrices({ ...result, ...quote })).toEqual([]);
    expect(markup({ ...result, ...quote })).toBe('');
    expect(snapshotFor(TARGET, quote.guideAnchor).profile.primaryValue).toBeNull();
  });

  it.each([
    ['missing mint fact', [{ id: ISSUE.id, year: 1886 }], null],
    ['a returned S mint', [{ ...ISSUE, mint_letter: 'S' }], 'S'],
  ])('does not sign a broad catalogue match with %s for a blank-mint target', async (_label, issues, expectedMint) => {
    const { result, quote } = await acquire(TARGET, PRICE_PAYLOAD, issues);
    expect(result.data?.guideIssueMintMark).toBe(expectedMint);
    expect(result.data?.guideValue).toBe(4.12);
    expect(quote.guideAnchor).toBeNull();
    expect(quote.guideWarnings.join(' ')).toContain('selected issue does not independently confirm');
    const html = markup({ ...result, ...quote });
    expect(selectedGrades(html)).toEqual(['G']);
    expect(html).toContain('bg-amber-950');
    expect(html).not.toContain('Server-verified guide candidate');
    expect(snapshotFor(TARGET, quote.guideAnchor).profile.primaryValue).toBeNull();
  });
});

describe('actual Good guide proof binds the ungraded target and immutable acquisition facts', () => {
  it.each([
    ['condition VeryGood', { ...TARGET, condition: 'VeryGood' }],
    ['title', { ...TARGET, title: '1886 Indian Head Cent different specimen title' }],
    ['year', changedDetails({ year: '1887' })],
    ['mint', changedDetails({ mintMark: 'S' })],
    ['form', { ...TARGET, itemType: 'coin_set' }],
  ])('rejects authentic proof reused after changing target %s', async (_label, changed) => {
    const { quote } = await acquire();
    expect(quote.guideAnchor).not.toBeNull();
    const checked = verifyGuideAnchors([wire(quote.guideAnchor!)], changed, OPTIONS);
    expect(checked.trustedAnchors).toEqual([]);
    expect(checked.warnings.length).toBeGreaterThan(0);
    expect(isVerifiedGuideAnchor(quote.guideAnchor, changed, NOW)).toBe(false);
    expect(snapshotFor(changed, quote.guideAnchor).profile.primaryValue).toBeNull();
  });

  it('also rejects a changed itemDetails-only condition with no top-level condition', async () => {
    const target = changedDetails({ grade: 'ungraded', condition: 'good' }, { ...TARGET, condition: undefined });
    const { quote } = await acquire(target);
    expect(quote.guideAnchor).not.toBeNull();
    const changed = changedDetails({ condition: 'VeryGood' }, target);
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], changed, OPTIONS).trustedAnchors).toEqual([]);
    expect(snapshotFor(changed, quote.guideAnchor).profile.primaryValue).toBeNull();
  });

  it.each([
    ['currency', { currency: 'EUR' }], ['value', { value: 4.27 }],
    ['selectedGrade', { selectedGrade: 'VERYGOOD' }], ['catalogue grade', { grade: 'VG' }],
    ['form', { form: 'coin_set' }], ['expiry', { expiresAt: '2030-01-01T00:00:00.000Z' }],
    ['sold count', { recordedSales: 5 }], ['source', { sourceId: 'pricecharting' }],
  ])('rejects browser alteration of signed Good guide %s', async (_label, fields) => {
    const { quote } = await acquire();
    expect(quote.guideAnchor).not.toBeNull();
    const altered = { ...wire(quote.guideAnchor!), ...fields };
    const checked = verifyGuideAnchors([altered], TARGET, OPTIONS);
    expect(checked.trustedAnchors).toEqual([]);
    expect(checked.warnings.join(' ')).toContain('altered');
    // Flattened fields intentionally use the observation's source ID. Preserve
    // the altered nested browser object to exercise source changes as well.
    const summary = normalizeTestAiEvidence(TARGET, [{
      id: 'numista', label: 'Numista Coin Catalog', kind: 'reference', status: 'success',
      fields: { guideAnchor: altered },
    }]);
    expect(buildAnalysisSnapshot({ target: TARGET, sales: [], evidenceSummary: summary, now: NOW }, OPTIONS).profile.primaryValue).toBeNull();
  });

  it('accepts the actual Good proof just before expiry and rejects it at the exact TTL boundary', async () => {
    const { quote } = await acquire();
    expect(quote.guideAnchor).not.toBeNull();
    const expiry = new Date(NOW.getTime() + GUIDE_TOKEN_MAX_AGE_MS);
    const before = new Date(expiry.getTime() - 1);
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], TARGET, { ...OPTIONS, now: before }).trustedAnchors).toHaveLength(1);
    expect(snapshotFor(TARGET, quote.guideAnchor, before).profile.primaryValue).toBe(4);
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], TARGET, { ...OPTIONS, now: expiry }).trustedAnchors).toEqual([]);
    expect(isVerifiedGuideAnchor(quote.guideAnchor, TARGET, expiry)).toBe(false);
    expect(snapshotFor(TARGET, quote.guideAnchor, expiry).profile.primaryValue).toBeNull();
  });

  it('does not turn browser trust flags, absent proof, or another synthetic signing key into Good authority', async () => {
    const { quote } = await acquire();
    expect(quote.guideAnchor).not.toBeNull();
    const unsigned = { ...wire(quote.guideAnchor!), provenanceToken: null, trusted: true };
    expect(verifyGuideAnchors([unsigned], TARGET, OPTIONS).trustedAnchors).toEqual([]);
    expect(snapshotFor(TARGET, unsigned).profile.primaryValue).toBeNull();
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], TARGET, { ...OPTIONS, signingKey: 'different-synthetic-key' }).trustedAnchors).toEqual([]);
  });
});

describe('Good remains a raw provisional guide, never sold evidence or a cash basis', () => {
  it('preserves signed cents and lossless transport while existing profile rounding remains four dollars', async () => {
    const { quote, profile } = await expectGoodPath(TARGET);
    const fields = guideAnchorFields(quote.guideAnchor);
    expect(fields).toMatchObject({ guideValue: 4.12, guideGrade: 'G', guideSelectedGrade: 'GOOD', guideCurrency: 'USD' });
    const summary = summaryFor(TARGET, quote.guideAnchor);
    expect(summary.guideAnchors).toEqual([wire(quote.guideAnchor!)]);
    expect(isVerifiedGuideAnchor(summary.guideAnchors[0], TARGET, NOW)).toBe(false);
    expect(verifyGuideAnchors(summary.guideAnchors, TARGET, OPTIONS).trustedAnchors[0]?.value).toBe(4.12);
    expect(profile.primaryValue).toBe(4);
    expect(profile.guideAnchorValue).toBe(4);
    expect(profile.guideAnchorGrade).toBe('G');
    expect(profile.guideAnchorSourceId).toBe('numista');
    expect(profile.guideProvisional).toBe(true);
    expect(profile.valuationBasis).toBe('guide_fallback');
  });

  it('awards zero sales and withholds cash suggestions for the usable Good guide fallback', async () => {
    const { quote, profile } = await expectGoodPath(TARGET);
    const summary = summaryFor(TARGET, quote.guideAnchor);
    expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
    expect(summary.sourceDecisions?.[0]).toMatchObject({ completed: 0, accepted: 0, currentValue: 0, historicalTrend: 0, analyzerWeightPct: 0 });
    expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.currentWindowSaleCount).toBe(0);
    expect(profile.recentSaleCount).toBe(0);
    expect(profile.comparableCount).toBe(0);
    expect(profile.saleMedianValue).toBeNull();
    expect(profile.salesVelocity).toEqual({ sevenDay: 0, thirtyDay: 0, ninetyDay: 0 });
    expect(profile.marketRange).toEqual({ low: null, mid: null, high: null, supported: false });
    const terms = buildCashAwareTradeTerms(profile, profile);
    expect(terms).toMatchObject({ termsStatus: 'insufficient_evidence', evidenceStrength: 'unavailable', cashAdjustment: null, suggestedCashRange: null, rawMidpointDifference: null, adjustedMidpointDifference: null });
    expect(terms.summary).toContain('do not authorize cash suggestions');
  });

  it('shows the genuine Good raw reference without claiming a certified-grade price or a guide sale', async () => {
    const { html, result } = await expectGoodPath(TARGET);
    expect(html).toContain('raw / ungraded');
    expect(html).toContain('Good');
    expect(html).toContain('Approx. US condition: G-4');
    expect(html).toContain('Selected raw-condition reference: GOOD → G');
    expect(html).toContain('not certified-grade prices');
    expect(html).toContain('No certification premium is added');
    expect(html).toContain('provisional fallback');
    expect(html).not.toContain('Target-grade reference');
    expect(html).not.toMatch(/(?:5 completed sales|5 recorded sales|guide is a completed sale)/i);
    expect(result.data?.matchNote).toContain('not a certified-grade price');
    expect(result.data?.matchNote).toContain('not a completed sale');
  });

  it.each([
    ['explicit ungraded', TARGET],
    ['absent grade plus isGraded No', { ...TARGET, grade: undefined }],
  ])('leaves PriceCharting %s at UNGRADED 51.71, not Good G 4.12', async (_label, target) => {
    const pc = priceChartingCoinGuideQuote({
      status: 'success', query: '1886 Indian Head Cent', data: {
        name: '1886 Indian Head Cent', year: '1886', mint: 'Philadelphia',
        url: 'https://pricecharting.com/coin/1886-indian-head-cent',
        source: 'US coin price-guide context', currency: 'USD',
        prices: { ungraded: 51.71, g: 4.12, g4: 4.12, ms65: 125 },
      },
    }, target, { year: '1886', variety: 'Indian Head', mintMark: '' }, OPTIONS);
    expect(pc.guideWarnings).toEqual([]);
    expect(pc.guideAnchor).toMatchObject({ sourceId: 'pricecharting', grade: 'UNGRADED', selectedGrade: 'UNGRADED', value: 51.71, matchType: 'exact' });
    const { quote } = await acquire(target);
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ sourceId: 'numista', grade: 'G', selectedGrade: 'GOOD', value: 4.12 });
    const checked = verifyGuideAnchors([wire(pc.guideAnchor!), wire(quote.guideAnchor!)], target, OPTIONS);
    expect(checked.warnings).toEqual([]);
    expect(checked.trustedAnchors).toHaveLength(2);
    const summary = normalizeTestAiEvidence(target, [
      { id: 'numista', label: 'Numista Coin Catalog', kind: 'reference', status: 'success', fields: guideAnchorFields(quote.guideAnchor) },
      { id: 'pricecharting', label: 'PriceCharting Coin Guide', kind: 'reference', status: 'success', fields: guideAnchorFields(pc.guideAnchor) },
    ]);
    const profile = buildAnalysisSnapshot({ target, sales: [], evidenceSummary: summary, now: NOW }, OPTIONS).profile;
    expect(profile.guideAnchorSourceId).toBe('pricecharting');
    expect(profile.guideAnchorGrade).toBe('UNGRADED');
    expect(profile.guideAnchorValue).toBe(52);
    expect(profile.primaryValue).toBe(52);
    expect(profile.authoritativeSaleCount).toBe(0);
    expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
  });
});

describe('independent review corrective safeguards', () => {
  it('preserves the preexisting Video Game guide without a grade or condition', () => {
    const target = { title: 'Super Mario Bros NES', category: 'video_games', itemType: 'single_game', itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros', platform: 'NES' }) };
    const quote = priceChartingVideoGameGuideQuote({ status: 'success', query: 'Super Mario Bros NES', data: {
      title: 'Super Mario Bros', platform: 'NES', priceChartingId: 123, prices: { loose: 12.34, cib: 25, new: 40, graded: 125 },
    } }, target, OPTIONS);
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor?.value).toBe(12.34);
    expect(quote.guideAnchor?.selectedGrade).toBe('');
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], target, OPTIONS).trustedAnchors).toHaveLength(1);
  });
  it.each([
    ['isGraded', 'Yes'], ['isGraded', true], ['isGraded', 1], ['graded', 'true'], ['gradingStatus', 'graded'], ['gradingState', 'certified'],
  ])('does not issue a newly raw-condition Numista proof against affirmative %s=%j', async (alias, value) => {
    const target = changedDetails({ [String(alias)]: value });
    const { result, quote } = await acquire(target);
    expect(result.data?.guideValue).toBe(4.12);
    expect(quote.guideAnchor).toBeNull();
    expect(quote.guideWarnings.join(' ')).toContain('conflicts with declared grading facts');
    const html = markup({ ...result, ...quote });
    expect(selectedGrades(html)).toEqual(['G']); expect(html).toContain('Reference only — not verified for valuation');
  });
  it.each([
    ['0', 'MS65'], ['ungraded', 'MS65'], ['0.00', 'MS65+'], ['ungraded', 'MS65DMPL'],
  ])('does not let detail grade %s hide meaningful certifiedGrade %s', async (grade, certifiedGrade) => {
    const { result, quote } = await acquire(changedDetails({ grade, certifiedGrade }));
    expect(result.data?.guideValue).toBe(4.12); expect(quote.guideAnchor).toBeNull();
    expect(quote.guideWarnings.join(' ')).toContain('conflicts with declared grading facts');
  });
  it.each([
    { isGraded: 'Yes' }, { grade: '0', certifiedGrade: 'MS65' },
  ])('rejects both transported and in-memory Good proof after a grading-only target change: %j', async fields => {
    const { quote } = await acquire(); expect(quote.guideAnchor).not.toBeNull();
    const changed = changedDetails(fields);
    expect(verifyGuideAnchors([wire(quote.guideAnchor!)], changed, OPTIONS).trustedAnchors).toEqual([]);
    expect(isVerifiedGuideAnchor(quote.guideAnchor, changed, NOW)).toBe(false);
    expect(snapshotFor(changed, quote.guideAnchor).profile.primaryValue).toBeNull();
  });
});
