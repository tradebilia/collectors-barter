import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'coin-set-scoring-synthetic-key' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Model forbidden'); }) }));
vi.mock('./db', () => ({ getDb: () => { throw new Error('DB forbidden'); }, requireDb: () => { throw new Error('DB forbidden'); } }));
import { buildVisualTargetMetadata, coinsSetVisualScore, buildMetadataFieldComparisons, withMetadataFieldComparisons, applyDeclaredIdentityFilter } from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { rankingAwardFieldKey } from '../shared/testAiRankingAwards';

const TITLE = '1950 MINT SILVER SET of U.S. COINS LUSTROUS CHOICE/GEM BRILLIANT UNCIRCULATED';
const DETAILS = { setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set', numberOfCoins: 5, originalPackagingIncluded: 'No', quantity: 1 };
const target = (details: Record<string, unknown> = DETAILS) => buildVisualTargetMetadata({ title: TITLE, category: 'coins', itemType: 'coin_set', condition: 'mint', fullItemDetails: details });
const row = (overrides: Record<string, any> = {}) => ({ title: TITLE, imageUrl: 'https://example.test/coin-set.jpg', price: 220, currency: 'USD', endedAt: '2026-11-18', ...overrides });
const project = (candidate = row(), metadata = target()) => {
  const score = coinsSetVisualScore(candidate, metadata);
  return withMetadataFieldComparisons(metadata, { ...candidate, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
};
const field = (listing: ReturnType<typeof project>, key: string) => listing.metadataFieldComparisons.filter(r => rankingAwardFieldKey(r.fieldKey ?? r.targetField, 'coins', 'coin_set') === key);

describe('Coin Set score and comparison share actual evidence', () => {
  it('reproduces the reported title as 25 + 20 + 15 + 15, without inventing count or packaging', () => {
    const score = coinsSetVisualScore(row(), target());
    expect(score.score).toBe(75);
    expect(score.awards.map(a => [a.field, a.awardedPoints])).toEqual([['setNameSeries', 25], ['yearDate', 20], ['countryIssuingAuthority', 15], ['setType', 15]]);
    expect(score.awards.every(a => a.source === 'title' && a.evidence?.length === 1)).toBe(true);
    expect(score.unknown).toEqual(expect.arrayContaining(['numberOfCoins', 'originalPackagingIncluded']));
  });
  it.each([['setname', 'Silver Set', 25], ['year', '1950', 20], ['country', 'United States', 15], ['settype', 'Mint Set', 15]] as const)('one %s row has the target, title witness and its actual points', (key, value, points) => {
    const listing = project();
    const rows = field(listing, key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ targetValue: value, candidateValue: 'Unknown', status: 'match', titleDerivedStatus: 'match', rankingContribution: { potentialPoints: points, awardedPoints: points, titleDerived: true, structured: false } });
    expect(rows[0].titleDerivedValue).not.toBe('Unknown');
    expect(rows[0].rankingContribution?.scoringEvidence?.[0].evidence[0].source).toBe('title');
  });
  it('direct builder and repeated final projection have canonical rows, total potential 100 and total award 75', () => {
    const score = coinsSetVisualScore(row(), target());
    const direct = buildMetadataFieldComparisons(target(), { ...row(), metadataScoreAwards: score.awards });
    let listing = project();
    for (let repeat = 0; repeat < 3; repeat++) listing = withMetadataFieldComparisons(target(), listing);
    for (const rows of [direct, listing.metadataFieldComparisons]) {
      expect(rows.reduce((n, r) => n + (r.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
      expect(rows.reduce((n, r) => n + (r.rankingContribution?.awardedPoints ?? 0), 0)).toBe(75);
      expect(rows.filter(r => (r.rankingContribution?.awardedPoints ?? 0) > 0).every(r => r.targetValue !== 'Unknown' && r.titleDerivedValue !== 'Unknown')).toBe(true);
      expect(rows.some(r => ['setNameSeries', 'yearDate', 'countryIssuingAuthority'].includes(r.fieldKey ?? ''))).toBe(false);
    }
  });
  it('renders the actual matched country/year/set type and set name rows, not Unknown scored aliases', () => {
    const markup = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: project() }));
    expect(markup).toContain('potential 100/100');
    expect(markup).toContain('data-ranking-score-total="true">75');
    expect(markup).not.toContain('Set Name Series'); expect(markup).not.toContain('Year Date'); expect(markup).not.toContain('Country Issuing Authority');
    expect(markup).toContain('United States (detected in title)'); expect(markup).toContain('Mint Set (detected in title)');
  });
  it.each(['United States', 'US', 'U.S.', 'USA', 'U.S.A.', 'United States of America'])('country title alias %s is the same U.S. country evidence', (country) => {
    const listing = project(row({ title: `1950 ${country} Silver Mint Set` }));
    expect(field(listing, 'country')[0]).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 15, titleDerived: true } });
    expect(field(listing, 'country')[0].titleDerivedValue).toBe('United States (detected in title)');
  });
  it.each(['United States', 'US', 'U.S.', 'USA', 'U.S.A.'])('structured %s country is normalized without a fabricated title claim', (country) => {
    const listing = project(row({ title: 'Silver Set', itemDetails: { country, year: '1950', setType: 'Mint Set', setName: 'Silver Set' } }));
    expect(listing.metadataMatchScore).toBe(75);
    expect(field(listing, 'country')[0]).toMatchObject({ candidateValue: country, titleDerivedValue: 'Unknown', status: 'match', rankingContribution: { awardedPoints: 15, structured: true, titleDerived: false } });
  });
  it('scores provider set name evidence even when the title is sparse and selects only structured witnesses', () => {
    const listing = project(row({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set' } }));
    expect(listing.metadataMatchScore).toBe(75);
    expect(listing.metadataScoreAwards.every(a => a.source === 'structured')).toBe(true);
    expect(field(listing, 'setname')[0]).toMatchObject({ candidateValue: 'Silver Set', status: 'match', rankingContribution: { awardedPoints: 25, structured: true } });
  });
  it('resolves meaningful target and provider aliases without a second scored row', () => {
    const metadata = target({ setNameSeries: 'Silver Set', yearDate: '1950', countryIssuingAuthority: 'United States', setType: 'Mint Set', numberOfCoinsInSet: 5, originalPackagingIncluded: 'No' });
    const listing = project(row({ title: 'Collector item', itemDetails: { setName: 'Unknown', series: 'Silver Set', year: 'Unknown', issueYear: '1950', country: 'Unknown', issuingCountry: 'US', setType: 'Mint Set' } }), metadata);
    expect(listing.metadataMatchScore).toBe(75);
    expect(field(listing, 'setname')).toHaveLength(1); expect(field(listing, 'year')).toHaveLength(1); expect(field(listing, 'country')).toHaveLength(1);
    expect(field(listing, 'year')[0]).toMatchObject({ targetValue: '1950', candidateValue: '1950', rankingContribution: { awardedPoints: 20 } });
  });
  it('never treats provider end date or price as the coin year', () => {
    const listing = project(row({ title: 'Silver Set', endedAt: '1950-11-18', date: '1950', price: 1950, itemDetails: { endedAt: '1950', date: '1950' } }));
    expect(field(listing, 'year')[0]).toMatchObject({ targetValue: '1950', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown', rankingContribution: { awardedPoints: 0 } });
  });
  it('Unknown field values remain neutral and do not earn points', () => {
    const score = coinsSetVisualScore(row({ title: 'Collector item' }), target());
    expect(score.score).toBe(0); expect(score.awards).toEqual([]);
    const emptyTarget = target({ setName: 'Unknown', year: 'Unknown', country: 'Unknown', setType: 'Unknown' });
    expect(coinsSetVisualScore(row(), emptyTarget).score).toBe(0);
  });
  it.each([
    ['Proof instead of Mint', { title: '1950 United States Silver Proof Set' }, 'settype'],
    ['wrong country', { title: '1950 Canada Silver Mint Set' }, 'country'],
    ['wrong year', { title: '1951 United States Silver Mint Set' }, 'year'],
    ['known structured Proof despite Mint title', { itemDetails: { setType: 'Proof Set' } }, 'settype'],
    ['known structured Canadian despite US title', { itemDetails: { country: 'Canada' } }, 'country'],
  ])('does not award %s and retains the genuine identity exclusion', (_name, overrides, key) => {
    const listing = project(row(overrides as any));
    expect(field(listing, key as string)[0].rankingContribution?.awardedPoints).toBe(0);
    expect(field(listing, key as string)[0].status).toBe('different');
    const prepared = applyDeclaredIdentityFilter([row(overrides as any)], target());
    expect(prepared.listings).toEqual([]);
    expect(prepared.declaredReviews[0].rationale).toMatch(/differs/i);
  });
  it.each(['1950 United States Silver Set', '1950 United States Set in Mint Condition', '1950 United States Mint Medal'])('does not infer Mint Set from generic set or mint condition: %s', (title) => {
    const listing = project(row({ title }));
    expect(field(listing, 'settype')[0]).toMatchObject({ titleDerivedValue: 'Unknown', rankingContribution: { awardedPoints: 0 } });
  });
});

describe('Coin Set comparison refresh and scope safeguards', () => {
  it.each([false, true])('replaces stale synthetic alias rows in either order: %s', (reverse) => {
    const scored = project();
    const stale = [
      { targetField: 'Set Name Series', targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' },
      { targetField: 'Year Date', targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' },
      { targetField: 'Country Issuing Authority', targetValue: 'Unknown', candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown' },
      ...scored.metadataFieldComparisons,
    ];
    const refreshed = withMetadataFieldComparisons(target(), { ...scored, metadataFieldComparisons: reverse ? stale.reverse() : stale });
    expect(refreshed.metadataMatchScore).toBe(75);
    expect(refreshed.metadataFieldComparisons).toEqual(scored.metadataFieldComparisons);
    expect(withMetadataFieldComparisons(target(), refreshed).metadataFieldComparisons).toEqual(refreshed.metadataFieldComparisons);
  });
  it('does not rewrite an old combined Set Name award as a fabricated selected title witness', () => {
    const old = { ...row(), metadataMatchScore: 45, metadataScoreAwards: [
      { field: 'setNameSeries', awardedPoints: 25, source: 'combined' as const },
      { field: 'yearDate', awardedPoints: 20, source: 'title' as const, evidence: [{ field: 'year', source: 'title' as const, value: '1950' }] },
    ] };
    const refreshed = withMetadataFieldComparisons(target(), old);
    expect(refreshed.metadataMatchScore).toBe(45);
    expect(refreshed.metadataScoreAwards).toEqual(old.metadataScoreAwards);
    const name = field(refreshed, 'setname')[0];
    expect(name.rankingContribution).toMatchObject({ awardedPoints: 25, titleDerived: false, sources: ['combined'] });
    expect(name.rankingContribution?.scoringEvidence?.[0].evidence).toEqual([]);
    expect(field(refreshed, 'country')[0].rankingContribution?.awardedPoints).toBe(0);
  });
  it.each(['set_name_series', 'Set Name Series'])('punctuation/case aliases %s use one canonical populated row', (key) => {
    const metadata = target({ ...DETAILS, setName: undefined, [key]: 'Silver Set', year: undefined, 'Year Date': '1950', country: undefined, country_issuing_authority: 'United States' });
    const listing = project(row(), metadata);
    expect(listing.metadataMatchScore).toBe(75);
    expect(field(listing, 'setname')).toHaveLength(1); expect(field(listing, 'year')).toHaveLength(1); expect(field(listing, 'country')).toHaveLength(1);
    expect(field(listing, 'year')[0].targetValue).toBe('1950');
  });
  it.each(['1950 U.S. Silver Proof Set and Mint Set', '1950 U.S. Silver Mint Set and Proof Set'])('ambiguity is not a title score or permission to erase a Proof conflict: %s', title => {
    const candidate = row({ title });
    expect(coinsSetVisualScore(candidate, target()).awards.some(a => a.field === 'setType')).toBe(false);
    const filtered = applyDeclaredIdentityFilter([candidate], target());
    expect(filtered.listings).toEqual([]);
    expect(filtered.declaredReviews[0].rationale).toMatch(/set type differs/i);
  });
  it.each(['single_coin', 'paper_money'])('does not change comparison alias policy for Coins/%s', itemType => {
    const metadata = buildVisualTargetMetadata({ title: TITLE, category: 'coins', itemType, fullItemDetails: DETAILS });
    const before = buildMetadataFieldComparisons(metadata, row());
    // Single Coin now has its own authorized canonical component projection;
    // Paper Money still does not inherit Coin Set (or Single Coin) aliases.
    expect(before.some(r => r.fieldKey === 'yearDate')).toBe(itemType === 'paper_money');
    if (itemType === 'single_coin') {
      expect(before.filter(r => r.fieldKey === 'year')).toHaveLength(1);
      expect(before.find(r => r.fieldKey === 'year')).toMatchObject({ scoreComponent: 'yearDate', targetValue: '1950', rankingContribution: { potentialPoints: 15 } });
    }
  });
});

describe('independent-review regressions', () => {
  it.each([
    ['setType', { setForm: 'Mint Set', type: 'Proof Set' }, 'settype', /set type/i],
    ['country', { countryIssuingAuthority: 'United States', issuingCountry: 'Canada' }, 'country', /country/i],
  ])('a matching new %s alias cannot hide the existing known contradiction', (_name, extra, key, reason) => {
    const candidate = row({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', ...extra } });
    const listing = project(candidate);
    expect(field(listing, key as string)[0]).toMatchObject({ status: 'different', rankingContribution: { awardedPoints: 0 } });
    const filtered = applyDeclaredIdentityFilter([candidate], target());
    expect(filtered.listings).toEqual([]); expect(filtered.declaredReviews[0].rationale).toMatch(reason);
  });
  it.each(['US', 'U.S.', 'USA', 'U.S.A.', 'United States of America'])('structured %s country equivalence survives the real material and declared gates', country => {
    const candidate = row({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', country, setType: 'Mint Set' } });
    expect(coinsSetVisualScore(candidate, target()).score).toBe(75);
    expect(applyDeclaredIdentityFilter([candidate], target()).listings).toHaveLength(1);
    expect(applyDeclaredIdentityFilter([row({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Set' } })], target({ ...DETAILS, country })).listings).toHaveLength(1);
  });
  it('structured Mint Silver Set is equivalent in scorer, comparison and material gate', () => {
    const candidate = row({ title: 'Collector item', itemDetails: { setName: 'Silver Set', year: '1950', country: 'United States', setType: 'Mint Silver Set' } });
    expect(project(candidate).metadataMatchScore).toBe(75);
    expect(applyDeclaredIdentityFilter([candidate], target()).listings).toHaveLength(1);
  });
  it.each([
    ['series', 'Silver Set', 'setname', 25], ['coinSeries', 'Silver Set', 'setname', 25], ['coinType', 'Silver Set', 'setname', 25],
    ['setForm', 'Mint Set', 'settype', 15], ['type', 'Mint Set', 'settype', 15],
  ])('selected structured %s witness lights only its actual canonical source column', (alias, value, key, points) => {
    const candidate = row({ title: 'Collector item', itemDetails: { [alias as string]: value } });
    const listing = project(candidate);
    const compared = field(listing, key as string)[0];
    expect(compared).toMatchObject({ candidateValue: value, titleDerivedValue: 'Unknown', status: 'match', rankingContribution: { awardedPoints: points, structured: true, titleDerived: false } });
    expect(compared.rankingContribution?.scoringEvidence?.[0].evidence).toEqual([{ field: alias, source: 'structured', value }]);
  });
  it.each(['NOT', 'NO', 'WITHOUT', 'not a', 'not the'])('does not award or display an affirmative Set Name governed by %s', negation => {
    const candidate = row({ title: `1950 United States Gold Mint Set, ${negation} Silver Set` });
    const listing = project(candidate);
    expect(listing.metadataScoreAwards.some(a => a.field === 'setNameSeries')).toBe(false);
    expect(field(listing, 'setname')[0]).toMatchObject({ titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown', rankingContribution: { awardedPoints: 0 } });
  });
  it('negated Proof Set wording is not a contradictory affirmative type when Mint Set is observed', () => {
    const candidate = row({ title: '1950 United States Silver Mint Set, NOT Proof Set' });
    expect(project(candidate).metadataMatchScore).toBe(75);
    expect(applyDeclaredIdentityFilter([candidate], target()).listings).toHaveLength(1);
  });
});
