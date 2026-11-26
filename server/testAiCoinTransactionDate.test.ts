import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), db: vi.fn(() => { throw new Error('Real database forbidden in Coin date regression'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-date-synthetic-signing-key', appId: 'offline-coin-date' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ requireDb: offline.db, getDb: offline.db }));

import { buildDeclaredIdentityReviews, buildVisualTargetMetadata, coinsSingleVisualScore, coinsSetVisualScore,
  paperMoneyVisualScore, buildMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import { testAIRouter } from './testAIRouter';
import { buildSoldCompsApprovalInput } from '../shared/testAiSoldCompsTransport';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { verifyCanonicalObservation, FINAL_VISUAL_ACCEPTANCE_POLICY } from './testAiCanonicalObservation';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

// Exact reported candidate title/date/price and target year. Grade and target
// title below are supplemental synthetic inputs, not a recovered live payload.
const ENDED_AT = '2026-10-31';
const TITLE = '1888-O Morgan Silver Dollar MS66';
const TARGET_IMAGE = 'https://example.test/coin-date/target.png';
const IMAGE = 'https://example.test/coin-date/candidate.jpg';
const TARGET = { title: '1888 Morgan Silver Dollar', category: 'coins', itemType: 'single_coin', grade: 'MS66',
  itemDetails: JSON.stringify({ year: '1888', country: 'United States', variety: 'Morgan', composition: 'silver', denomination: '1', isGraded: 'yes' }),
  approvalTargetImageReference: TARGET_IMAGE };
const metadata = buildVisualTargetMetadata(TARGET);
const SOURCE = { title: TITLE, saleId: '123456789012', id: '123456789012', url: 'https://www.ebay.com/itm/123456789012',
  soldPrice: '325', soldCurrency: 'USD', endedAt: ENDED_AT, thumbnailUrl: IMAGE, imageUrl: IMAGE,
  listingType: 'sold', condition: 'New (Other)', conditionId: '1500', buyingFormat: 'buyItNow', bestOfferAccepted: false };
const CONTRARY_TITLE_UNITS = ['Half-Dollar', 'Quarter-Dollar', '2-Dollar', '10-Dollar', '1/2-Dollar', '1 1/2 Dollars', '1½ Dollar',
  'Hong Kong Dollar', 'New Zealand Dollar', 'Jamaican Dollar', 'Canadian Dollar', 'Australian Dollar', 'Hong-Kong-Dollar', '2–Dollar',
  'Hong Kong 1 Dollar', 'New Zealand One-Dollar', 'Jamaican 1-Dollar', 'Hong Kong 1/2 Dollar', 'New Zealand 1 1/2 Dollars',
  'Jamaican $1 Dollar', 'Hong Kong Fifty Dollars'];
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-23T23:00:00Z'));
  vi.stubEnv('SOLD_COMPS_API_KEY', 'coin-date-synthetic-provider-key'); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  offline.fetch.mockImplementation(async (url: string | URL) => {
    const parsed = new URL(String(url));
    if (parsed.origin !== 'https://api.sold-comps.com' || parsed.pathname !== '/v1/scrape') throw new Error('Unconfigured HTTP forbidden');
    return { ok: true, status: 200, json: async () => ({ items: wire([SOURCE]) }) };
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: any) => {
    const content = request.messages?.[0]?.content;
    const text = Array.isArray(content) ? content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n') : '';
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    if (index === undefined || !text.includes('strict visual identity reviewer')) throw new Error('Unconfigured model boundary');
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: Number(index), verdict: 'match', confidence: 'high',
      rationale: 'Synthetic deciding image result confirms the same Coin.', visualDifferences: [],
      visualEvidence: { identityMatches: true, artworkMatches: true, slabVisible: true, gradingLabelVisible: true,
        graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false, mintMarkMatches: true } }] }) } }] };
  });
});
afterEach(() => { expect(offline.db).not.toHaveBeenCalled(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Coin issue year is independent of marketplace transaction dates', () => {
  it('reproduces the eBay endedAt to date adapter shape without rejecting the reported 1888 Coin', () => {
    const normalized = normalizeEbayMarketplaceCandidate(SOURCE);
    expect(normalized.date).toBe(ENDED_AT);
    expect(buildDeclaredIdentityReviews([{ ...SOURCE, ...normalized }], metadata)).toEqual([]);
    expect(normalized.title).toBe(TITLE);
    expect(SOURCE.endedAt).toBe(ENDED_AT);
  });

  it.each(['date', 'endedAt', 'soldAt', 'saleDate', 'itemEndDate'])('does not use %s as Coin-year evidence', key => {
    const candidate = { title: TITLE, [key]: ENDED_AT };
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(coinsSingleVisualScore(candidate, metadata).awards).toEqual(coinsSingleVisualScore({ title: TITLE }, metadata).awards);
    expect(coinsSingleVisualScore(candidate, metadata).score).toBe(70);
  });

  it.each(['2026-10-31', '1888-10-31', '1888', '2099-01-01', 'not-a-date'])('does not invent a Coin year from date=%s when the title omits year', date => {
    const candidate = { title: 'Morgan Silver Dollar MS66', date };
    expect(buildDeclaredIdentityReviews([candidate], metadata)).toEqual([]);
    expect(coinsSingleVisualScore(candidate, metadata).awards?.some(award => award.field === 'yearDate')).toBe(false);
    expect(coinsSingleVisualScore(candidate, metadata).unknown).toContain('yearDate');
  });

  it.each(['year', 'issueYear', 'mintYear'])('uses genuine %s even when a transaction date is present', key => {
    const candidate = { title: 'Morgan Silver Dollar MS66', date: ENDED_AT, [key]: '1888' };
    const award = coinsSingleVisualScore(candidate, metadata).awards?.find(value => value.field === 'yearDate');
    expect(award).toMatchObject({ awardedPoints: 20, source: 'structured', evidence: [{ field: key, value: '1888', source: 'structured' }] });
  });

  it.each(['itemDetails', 'fullItemDetails', 'normalizedStructuredMetadata', 'details'])('preserves explicit wrong year in %s despite matching title and end date', wrapper => {
    const reviews = buildDeclaredIdentityReviews([{ title: TITLE, date: ENDED_AT, [wrapper]: { year: '1889' } }], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('candidate explicitly declares 1889');
    expect(reviews[0].rationale).not.toContain(ENDED_AT);
  });

  it('still rejects a genuinely different title year instead of substituting a matching transaction date', () => {
    const reviews = buildDeclaredIdentityReviews([{ title: '1889-O Morgan Silver Dollar MS66', date: '1888' }], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('candidate explicitly declares 1889');
  });

  it('retains genuine country, composition, and mint-mark conflicts', () => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ year: '1888', country: 'United States', composition: 'Silver', mintMark: 'O' }) });
    for (const facts of [{ country: 'Canada' }, { composition: 'Gold' }, { mintMark: 'S' }]) {
      expect(buildDeclaredIdentityReviews([{ title: TITLE, date: ENDED_AT, itemDetails: facts }], target)).toHaveLength(1);
    }
  });

  it.each(['coin_set', 'paper_money'])('keeps the same date separation for %s', itemType => {
    const target = buildVisualTargetMetadata({ title: '1888 Test Issue', category: 'coins', itemType, fullItemDetails: { year: '1888' } });
    const title = itemType === 'coin_set' ? '1888 Mint Set' : '1888 Banknote';
    const candidate = { title, date: ENDED_AT };
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const scorer = itemType === 'coin_set' ? coinsSetVisualScore : paperMoneyVisualScore;
    expect(scorer(candidate, target).awards).toEqual(scorer({ title }, target).awards);
    const unknown = { title: itemType === 'coin_set' ? 'Mint Set' : 'Banknote', date: '1888' };
    expect(scorer(unknown, target).awards?.some(award => award.field === 'yearDate')).toBe(false);
    expect(buildDeclaredIdentityReviews([{ title: title.replace('1888', '1889'), date: '1888' }], target)).toHaveLength(1);
  });

  it('keeps the real Ended At row separate from title-derived Year', () => {
    const comparisons = buildMetadataFieldComparisons(metadata, { ...SOURCE, date: ENDED_AT, rawMetadata: SOURCE });
    expect(comparisons.find(field => field.fieldKey === 'year')).toMatchObject({ targetValue: '1888', titleDerivedValue: '1888', status: 'match' });
    expect(comparisons.find(field => field.fieldKey === 'endedAt')).toMatchObject({ candidateValue: ENDED_AT });
  });

  it.each(['single_coin', 'coin_set', 'paper_money'])('does not infer target issue year from a generic target date for %s', itemType => {
    const target = buildVisualTargetMetadata({ title: 'Test Issue', category: 'coins', itemType, itemDetails: JSON.stringify({ date: '1888' }) });
    const candidate = { title: itemType === 'single_coin' ? TITLE : itemType === 'coin_set' ? '1889 Mint Set' : '1889 Banknote' };
    const scorer = itemType === 'single_coin' ? coinsSingleVisualScore : itemType === 'coin_set' ? coinsSetVisualScore : paperMoneyVisualScore;
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(scorer(candidate, target).awards?.some(award => award.field === 'yearDate')).toBe(false);
  });
});

describe('U.S. one-dollar inventory convention is exact, not a global numeric shortcut', () => {
  it.each(['1', '1.0', '1.00', '1d', '$1', '$ 1.00', '1 Dollar', 'one dollar', 'Dollar'])('recognizes U.S. denomination %s against the reported Dollar title', denomination => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country: 'United States', year: '1888', denomination }) });
    expect(buildDeclaredIdentityReviews([{ title: TITLE, date: ENDED_AT }], target)).toEqual([]);
  });
  it('treats structured Dollar and target 1 as equivalent in comparison and identity gates', () => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country: 'United States', year: '1888', denomination: '1' }) });
    const candidate = { title: TITLE, date: ENDED_AT, itemDetails: { denomination: 'Dollar' } };
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(buildMetadataFieldComparisons(target, candidate).find(field => field.fieldKey === 'denomination')).toMatchObject({
      targetValue: '1',
      candidateValue: 'Dollar',
      titleDerivedValue: 'Dollar (detected in title)',
      status: 'match',
      titleDerivedStatus: 'match',
    });
  });
  it.each(['1', '1.00', '1d'])('uses Dollar and $1 title evidence for target alias %s in comparison and scoring', denomination => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country: 'United States', year: '1888', denomination }) });
    for (const [title, observed] of [['1888 Morgan Silver Dollar MS66', 'Dollar'], ['1888 Morgan Silver $1 MS66', '$1'], ['1888 Morgan Silver 1 Dollar MS66', '1 Dollar']]) {
      const candidate = { title, date: ENDED_AT };
      expect(buildMetadataFieldComparisons(target, candidate).find(field => field.fieldKey === 'denomination')).toMatchObject({
        targetValue: denomination,
        titleDerivedValue: `${observed} (detected in title)`,
        status: 'match',
        titleDerivedStatus: 'match',
      });
      expect(coinsSingleVisualScore(candidate, target).awards?.find(award => award.field === 'denomination')).toMatchObject({ awardedPoints: 15 });
    }
  });
  it('maps legacy Morgan coin values to the canonical Variety comparison row', () => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country: 'United States', year: '1888', denomination: '1', coin: 'Morgan' }) });
    const comparisons = buildMetadataFieldComparisons(target, { title: TITLE, itemDetails: JSON.stringify({ coin: 'Morgan' }) });
    expect(comparisons.find(field => field.fieldKey === 'variety')).toMatchObject({
      targetField: 'Variety',
      targetValue: 'Morgan',
      candidateValue: 'Morgan',
      titleDerivedValue: 'Morgan (detected in title)',
      status: 'match',
    });
    expect(comparisons.some(field => field.targetField === 'Coin')).toBe(false);
  });
  it('shows Silver from the candidate title as composition evidence', () => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country: 'United States', year: '1888', denomination: '1', composition: 'Silver' }) });
    const comparisons = buildMetadataFieldComparisons(target, { title: TITLE });
    expect(comparisons.find(field => field.fieldKey === 'composition')).toMatchObject({
      targetField: 'Composition',
      targetValue: 'Silver',
      candidateValue: 'Unknown',
      titleDerivedValue: 'Silver (detected in title)',
      status: 'match',
    });
  });
  it.each(['2', '2 Dollar', '10 Dollar', 'Half Dollar', 'Quarter Dollar', '1 Cent', '1 Pound', '1½ Dollar', '1¼ Dollar', '1/2 Dollar', '1 1/2 Dollars'])('does not normalize explicit denomination %s to one dollar', denomination => {
    const reviews = buildDeclaredIdentityReviews([{ title: TITLE, denomination, date: ENDED_AT }], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('denomination differs');
    expect(reviews[0].rationale).toContain(`candidate explicitly declares ${denomination}`);
  });
  it.each(['2 Dollar', '10 Dollars', 'Two Dollars', 'Half Dollar', 'Quarter Dollar'])('retains complete contrary title denomination %s', denomination => {
    const reviews = buildDeclaredIdentityReviews([{ title: `1888 Morgan Silver ${denomination} MS66`, date: ENDED_AT }], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('denomination differs');
    expect(reviews[0].rationale.toLowerCase()).toContain(denomination.toLowerCase());
  });
  it.each(CONTRARY_TITLE_UNITS)('preserves the full qualified title unit %s instead of truncating it to Dollar', denomination => {
    const reviews = buildDeclaredIdentityReviews([{ title: `1888-O Morgan Silver ${denomination} MS66`, date: ENDED_AT }], metadata);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('denomination differs');
    expect(reviews[0].rationale).toContain(`candidate explicitly declares ${denomination}`);
  });
  it.each(['One-Dollar', '1-Dollar', 'One–Dollar'])('keeps the legitimate U.S. title spelling %s compatible', denomination => {
    expect(buildDeclaredIdentityReviews([{ title: `1888-O Morgan Silver ${denomination} MS66`, date: ENDED_AT }], metadata)).toEqual([]);
  });
  it.each(['Canada', undefined])('does not guess numeric units for target country %s', country => {
    const target = buildVisualTargetMetadata({ ...TARGET, itemDetails: JSON.stringify({ country, denomination: '1', year: '1888' }) });
    expect(buildDeclaredIdentityReviews([{ title: TITLE, date: ENDED_AT }], target)[0]?.rationale).toContain('denomination differs');
  });
});

describe('Actual eBay Sold-Comps source, signed transport, and final-use boundaries', () => {
  async function sourceRun(rows: Record<string, unknown>[] = [SOURCE]) {
    offline.fetch.mockImplementation(async (url: string | URL) => {
      const parsed = new URL(String(url));
      if (parsed.origin !== 'https://api.sold-comps.com' || parsed.pathname !== '/v1/scrape') throw new Error('Unconfigured HTTP forbidden');
      return { ok: true, status: 200, json: async () => ({ items: wire(rows) }) };
    });
    return await caller().getSoldCompsData(buildSoldCompsApprovalInput({ ...TARGET, imageUrl: TARGET_IMAGE, statedTradeValue: 325 }, TARGET)) as any;
  }

  it('passes the exact reported candidate to one visual review, preserves date and score, and reaches final valuation after a mocked image match', async () => {
    const result = await sourceRun();
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(result.listings).toHaveLength(1);
    const row = result.listings[0];
    expect(row).toMatchObject({ title: TITLE, price: 325, date: ENDED_AT, endedAt: ENDED_AT, metadataMatchScore: 70, metadataMatchRank: 1, visualReviewStatus: 'match' });
    expect(row.identityApproval?.policyVersion).toBe(FINAL_VISUAL_ACCEPTANCE_POLICY);
    const verified = verifyCanonicalObservation(row);
    expect(verified.verified).toBe(true);
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const payload = wire(intake.submitted);
    const audit = await caller().auditItemValuation({ item: TARGET, sales: payload });
    const comparable = audit.snapshot.profile.comparables.find((value: any) => value.title === TITLE);
    expect(comparable).toBeDefined();
    expect(comparable.valuationUse?.sourceAdmission.blockerCodes).toEqual([]);
    expect(candidateFinalDecision({ ...row, valuationUse: comparable.valuationUse }).label).toBe('USED IN VALUATION');
    const markup = renderToStaticMarkup(createElement(TestAiCandidateMasterList, { listings: [{ ...row, valuationUse: comparable.valuationUse }], sourceLabel: 'eBay Sold-Comps', reconciled: true }));
    expect(markup).toContain('USED IN VALUATION');
    expect(markup).toContain('Rank #1');
    expect(markup).toContain('Score 70/100');
    expect(markup).not.toContain('Coin year/date differs');
    expect(row.rawMetadata).toEqual(SOURCE);
    expect(row.metadataRanking.score).toBe(70);
    expect(row.metadataScoreAwards.find((award: any) => award.field === 'yearDate')).toMatchObject({ source: 'title', awardedPoints: 20 });
    expect(audit.snapshot.profile.primaryValue).toBe(325);
    const repeated = await caller().auditItemValuation({ item: TARGET, sales: payload });
    expect(repeated.snapshot.profile.primaryValue).toBe(325);
    expect(offline.model).toHaveBeenCalledTimes(1);
  });

  it('does not send a real 1889 Coin to visual review despite a date containing target year', async () => {
    const result = await sourceRun([{ ...SOURCE, title: TITLE.replace('1888', '1889'), endedAt: '1888-10-31' }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.listings).toHaveLength(0);
    expect(JSON.stringify(result.audit.ledger)).toContain('1889');
  });

  it('also preserves a title-derived award when the provider directly supplies date', async () => {
    const result = await sourceRun([{ ...SOURCE, date: ENDED_AT }]);
    expect(result.listings[0]).toMatchObject({ metadataMatchScore: 70, visualReviewStatus: 'match', date: ENDED_AT });
    expect(result.listings[0].metadataScoreAwards.find((award: any) => award.field === 'yearDate')).toMatchObject({ source: 'title', awardedPoints: 20 });
    expect(verifyCanonicalObservation(result.listings[0]).verified).toBe(true);
  });
  it.each(['year', 'issueYear', 'mintYear'])('keeps a real provider %s conflict through outer source preparation', async key => {
    const result = await sourceRun([{ ...SOURCE, itemDetails: { [key]: '1889' } }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.listings).toHaveLength(0);
    expect(JSON.stringify(result.audit.ledger)).toContain('1889');
  });
  it.each(CONTRARY_TITLE_UNITS)('blocks actual source title unit %s before model dispatch, keeping the sale date intact', async denomination => {
    const title = `1888-O Morgan Silver ${denomination} MS66`;
    const result = await sourceRun([{ ...SOURCE, title }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.listings).toHaveLength(0);
    expect(JSON.stringify(result.audit.ledger)).toContain('denomination differs');
    expect(JSON.stringify(result.audit.ledger)).not.toContain('Coin year/date differs');
    expect(result.audit.ledger.some((row: any) => row.title === title && row.endedAt === ENDED_AT)).toBe(true);
  });
  it.each(['', 'not-a-date', '2099-01-01'])('preserves economic rejection of missing/invalid/future endedAt=%s', async endedAt => {
    const result = await sourceRun([{ ...SOURCE, endedAt }]);
    const rows = [...result.listings, ...result.audit.ledger];
    expect(JSON.stringify(rows)).not.toContain('Coin year/date differs');
    expect(rows.some(row => row.endedAt === endedAt)).toBe(true);
    // A signed observation may faithfully report invalid economics; signature
    // validity does not grant financial admission or a final visual approval.
    expect(result.listings[0]?.identityApproval).toBeUndefined();
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const audit = await caller().auditItemValuation({ item: TARGET, sales: wire(intake.submitted) });
    expect(audit.snapshot.profile.comparables[0]?.valuationUse?.sourceAdmission.blockerCodes).toContain('INVALID_DATE');
    expect(audit.snapshot.profile.primaryValue).toBeNull();
  });
  it.each(['unsigned', 'price', 'targetImage'])('does not turn a date repair into authority for %s input', async mode => {
    const result = await sourceRun();
    const intake = buildItemAuditSubmission([{ id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', packet: result }]);
    const payload: any[] = wire(intake.submitted);
    if (mode === 'unsigned') for (const row of payload) { delete row.provenanceToken; delete row.identityApproval; expect(verifyCanonicalObservation(row).verified).toBe(false); }
    if (mode === 'price') for (const row of payload) row.price = 999;
    const item = mode === 'targetImage' ? { ...TARGET, approvalTargetImageReference: 'https://example.test/coin-date/changed.png' } : TARGET;
    const audit = await caller().auditItemValuation({ item, sales: payload });
    if (mode === 'price') expect(audit.snapshot.profile.primaryValue).not.toBe(999);
    else expect(audit.snapshot.profile.primaryValue).toBeNull();
  });
  it('keeps a genuine multi-coin lot out of single-coin visual admission', async () => {
    const result = await sourceRun([{ ...SOURCE, title: `${TITLE} Lot of 2 Coins`, lotQuantity: 2, saleForm: 'lot' }]);
    expect(offline.model).not.toHaveBeenCalled();
    expect(result.listings).toHaveLength(0);
    expect(JSON.stringify(result.audit.ledger)).toMatch(/lot|bundle/i);
  });
});

describe('Mexico 1 Onza denomination convention', () => {
  const target = buildVisualTargetMetadata({
    title: '1982 Mexico Silver Libertad', category: 'coins', itemType: 'single_coin',
    fullItemDetails: { country: 'Mexico', year: '1982', denomination: '1', composition: 'Silver' },
  });
  const title = '1982-MO Mexico Silver Libertad .999 Fine Silver 1 Onza BU Mexico City Mint Coin';

  it('parses 1 Onza from the candidate title, compares it to target 1, and awards denomination points', () => {
    expect(buildDeclaredIdentityReviews([{ title }], target)).toEqual([]);
    const comparison = buildMetadataFieldComparisons(target, { title }).find(field => field.fieldKey === 'denomination');
    expect(comparison).toMatchObject({ targetValue: '1', candidateValue: 'Unknown', titleDerivedValue: '1 Onza (detected in title)', status: 'match', titleDerivedStatus: 'match' });
    expect(coinsSingleVisualScore({ title }, target).awards?.find(award => award.field === 'denomination')).toMatchObject({ awardedPoints: 15, source: 'title' });
  });

  it.each(['1 Peso', '2 Onzas', '1 Dollar'])('does not treat Mexican denomination %s as target 1 Onza', denomination => {
    const reviews = buildDeclaredIdentityReviews([{ title: `1982 Mexico Silver Libertad ${denomination}`, itemDetails: { denomination } }], target);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toContain('denomination differs');
  });

  it('does not apply the Mexican Onza convention to another country', () => {
    const otherCountry = buildVisualTargetMetadata({ title: '1982 Silver Libertad', category: 'coins', itemType: 'single_coin', fullItemDetails: { country: 'United States', year: '1982', denomination: '1' } });
    const candidate = { title: '1982 Silver Libertad 1 Onza' };
    const comparison = buildMetadataFieldComparisons(otherCountry, candidate).find(field => field.fieldKey === 'denomination');
    expect(comparison).toMatchObject({ titleDerivedValue: '1 Onza (detected in title)', titleDerivedStatus: 'different', status: 'different' });
    expect(buildDeclaredIdentityReviews([candidate], otherCountry)[0]?.rationale).toContain('denomination differs');
    expect(coinsSingleVisualScore(candidate, otherCountry).awards?.some(award => award.field === 'denomination')).toBe(false);
  });
});
