import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('Unexpected live model invocation'); }) }));
import { invokeLLM } from './_core/llm';
import { stampDenominationFromTitle, normalizeStampDenomination } from '../shared/testAiStampDenomination';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { assessComparableCategoryIdentity } from './testAiComparableEngine';
import { annotatePreVisualComparableScores, buildDeclaredIdentityReviews, buildMetadataFieldComparisons,
  buildVisualTargetMetadata, stampsSingleVisualScore, withMetadataFieldComparisons, filterVisualSourceCandidates } from './testAiVisualSourceFilter';

const reportedTitle = 'US Scott 582 Fine - Very Fine Mint Never Hinged, Perforated 10, SCV $13.00';
const details = { country: 'United States', scottNumber: '582', year: '1925', denomination: '1.5c',
  mintOrUsed: 'Unused', hinged: 'Never Hinged', gum: 'Original Gum', stampGrade: 'Superb',
  isGraded: 'Yes', certificationNumber: '01105980' };
const target = buildVisualTargetMetadata({ title: 'US Scott #582 1925 1.5c', category: 'stamps',
  itemType: 'single_stamp', condition: 'Mint', fullItemDetails: details });
const listing = { title: reportedTitle, sourceId: 'ebay_active', price: 7, currency: 'USD',
  saleStatus: 'active', priceBasis: 'asking' };
function projected(candidate: Record<string, any> = listing, metadata = target) {
  const row = annotatePreVisualComparableScores([candidate], metadata)[0];
  return { ...row, metadataFieldComparisons: buildMetadataFieldComparisons(metadata, row) };
}
function field(key: string, candidate = projected()) {
  return candidate.metadataFieldComparisons.find(row => row.fieldKey === key)!;
}
function tableRows(candidate = projected()) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing: candidate }));
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(match => match[1]);
}

describe('Scott #582 Stamp denomination/status/hinge repair', () => {
  it('ignores the reported SCV $13.00 across title evidence, scoring, display, and declared identity', () => {
    expect(stampDenominationFromTitle(reportedTitle)).toBe('');
    const row = projected();
    expect(field('denomination', row)).toMatchObject({ status: 'unknown', titleDerivedStatus: 'unknown', titleDerivedValue: 'Unknown' });
    expect(field('denomination', row).rankingContribution?.awardedPoints).toBe(0);
    expect(stampsSingleVisualScore(listing, target).unknown).toContain('denomination');
    expect(buildDeclaredIdentityReviews([listing], target)).toEqual([]);
  });
  it('compares Mint with Unused as a scored match in the actual table', () => {
    const row = projected();
    expect(field('mintOrUsed', row)).toMatchObject({ targetValue: 'Unused', status: 'match', titleDerivedStatus: 'match',
      rankingContribution: { awardedPoints: 10, potentialPoints: 10, titleDerived: true } });
    const rendered = tableRows(row).find(html => html.includes('Stamp Status'))!;
    expect(rendered).toContain('match');
    expect(rendered).not.toContain('different');
    expect(rendered).toContain('10');
  });
  it('shows one canonical Never Hinged row with the actual target and all 3 hinge points', () => {
    const row = projected();
    const hinges = row.metadataFieldComparisons.filter(value => /^(?:hinged|hingeStatus)$/.test(value.fieldKey ?? ''));
    expect(hinges).toHaveLength(1);
    expect(hinges[0]).toMatchObject({ fieldKey: 'hingeStatus', targetValue: 'Never Hinged',
      titleDerivedValue: 'Never Hinged (detected in title)', status: 'match', titleDerivedStatus: 'match',
      rankingContribution: { awardedPoints: 3, potentialPoints: 3, titleDerived: true } });
    expect(row.metadataMatchScore).toBe(63);
    expect(row.metadataFieldComparisons.reduce((sum, value) => sum + (value.rankingContribution?.awardedPoints ?? 0), 0)).toBe(63);
    expect(row.metadataFieldComparisons.reduce((sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
    const rendered = tableRows(row).find(html => html.includes('Hinge Status'))!;
    expect(rendered).toContain('Never Hinged');
    expect(rendered).not.toContain('Mint Never Hinged');
    expect(rendered).not.toContain('different');
  });
  it.each(['hinged', 'hingeStatus'])('canonicalizes structured Mint Never Hinged under %s without hiding raw provider metadata', alias => {
    const row = projected({ ...listing, itemDetails: JSON.stringify({ [alias]: 'Mint Never Hinged', mintOrUsed: 'Mint' }) });
    expect(field('hingeStatus', row)).toMatchObject({ targetValue: 'Never Hinged', candidateValue: 'Mint Never Hinged',
      status: 'match', titleDerivedValue: 'Never Hinged (detected in title)', rankingContribution: { awardedPoints: 3 } });
    expect(field('mintOrUsed', row).status).toBe('match');
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
  });
  it.each(['Mint Never Hinged', 'MNH', 'NH', 'Never Hinged', 'VLH'])('recognizes %s hinge evidence consistently', hinge => {
    const candidate = { title: `US Scott #582 1.5c Mint ${hinge}` };
    const hingeTarget = hinge === 'VLH'
      ? buildVisualTargetMetadata({ title: 'US Scott #582 1925 1.5c', category: 'stamps', itemType: 'single_stamp',
          fullItemDetails: { ...details, hinged: 'Lightly Hinged' } })
      : target;
    expect(stampsSingleVisualScore(candidate, hingeTarget).matched).toContain('hingeStatus');
    expect(buildDeclaredIdentityReviews([candidate], hingeTarget)).toEqual([]);
    expect(buildMetadataFieldComparisons(hingeTarget, annotatePreVisualComparableScores([candidate], hingeTarget)[0])
      .find(value => value.fieldKey === 'hingeStatus')).toMatchObject({ status: 'match' });
  });
  it('recognizes MNG as the existing No Gum field value', () => {
    const noGumTarget = buildVisualTargetMetadata({ title: 'US Scott #582 1925 1.5c', category: 'stamps',
      itemType: 'single_stamp', fullItemDetails: { ...details, gum: undefined, gumCondition: 'No Gum' } });
    const candidate = { title: 'US Scott #582 1.5c Mint MNG' };
    const score = stampsSingleVisualScore(candidate, noGumTarget);
    expect(score.matched).toContain('gumType');
    expect(score.awards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'gumType', source: 'title', awardedPoints: 2,
        evidence: [expect.objectContaining({ field: 'gum', value: 'MNG' })] }),
    ]));
    expect(buildDeclaredIdentityReviews([candidate], noGumTarget)).toEqual([]);
  });
  it.each(['Hinged', 'Lightly Hinged', 'Heavily Hinged', 'Hinge Remnant'])('retains genuine %s hinge exclusions', hinge => {
    const candidate = { title: `US Scott #582 1.5c Mint ${hinge}` };
    const reviews = buildDeclaredIdentityReviews([candidate], target);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].rationale).toMatch(/hinge|hinged|unhinged/i);
    expect(stampsSingleVisualScore(candidate, target).matched).not.toContain('hingeStatus');
    expect(field('hingeStatus', projected(candidate)).status).toBe('different');
  });
  it.each(['Used', 'CTO'])('retains the genuine Unused-versus-%s exclusion', status => {
    const candidate = { title: `US Scott #582 1.5c ${status} Never Hinged` };
    expect(buildDeclaredIdentityReviews([candidate], target)[0]?.rationale).toContain('mint/used status differs');
    expect(field('mintOrUsed', projected(candidate)).status).toBe('different');
  });
  it.each(['$10.01', '$13.00', '$99', '13 USD', '13 dollars'])('ignores over-$10 U.S. title amount %s in every comparison path', amount => {
    const title = `US Scott #582 Mint Never Hinged ${amount}`;
    const candidate = { title };
    expect(stampDenominationFromTitle(title)).toBe('');
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    expect(field('denomination', projected(candidate)).status).toBe('unknown');
    expect(assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      details, title, null).conflicts.join(' ')).not.toContain('Denomination');
  });
  it.each(['$10', '10 USD', '13c', '1.5c', '1 cent', '£13'])('preserves valid amount %s', amount => {
    expect(stampDenominationFromTitle(`US Scott #582 ${amount}`)).toBe(normalizeStampDenomination(amount));
  });
  it('leaves international dollar title parsing and structured dollar equivalence unchanged', () => {
    expect(stampDenominationFromTitle('Canada Scott #582 $13')).toBe('dollar:13');
    expect(normalizeStampDenomination('$13')).toBe('dollar:13');
  });
  it.each(['SCV $5', 'CV $5', 'SCV$13.00', 'Catalog Value: $5', 'Catalogue Value $5'])('ignores catalog annotation %s even below $10', catalog => {
    const title = `US Scott #582 Mint Never Hinged ${catalog}`;
    expect(stampDenominationFromTitle(title)).toBe('');
    expect(buildDeclaredIdentityReviews([{ title }], target)).toEqual([]);
    expect(field('denomination', projected({ title })).status).toBe('unknown');
  });
  it('finds legitimate face evidence after rejecting an earlier catalog value', () => {
    const title = 'US Scott #582 SCV $13.00 1.5c Mint Never Hinged';
    expect(stampDenominationFromTitle(title)).toBe('cent:1.5');
    expect(field('denomination', projected({ title }))).toMatchObject({ status: 'match', titleDerivedValue: '1.5c (detected in title)' });
    expect(buildDeclaredIdentityReviews([{ title }], target)).toEqual([]);
  });
  it.each(['$1,000', '1,000c', '1,000 USD', '£1,000'])('retains the complete comma-amount guard for %s in final comparison', amount => {
    const title = `US Scott #582 Mint Never Hinged ${amount}`;
    expect(stampDenominationFromTitle(title)).toBe('');
    expect(field('denomination', projected({ title })).status).toBe('unknown');
    expect(assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      details, title, null).conflicts.join(' ')).not.toContain('Denomination');
  });
  it('preserves a true denomination conflict and cent-to-cent equivalence in the display', () => {
    const wrong = { title: 'US Scott #582 2c Mint Never Hinged' };
    expect(buildDeclaredIdentityReviews([wrong], target)[0]?.rationale).toContain('denomination differs');
    expect(field('denomination', projected(wrong)).status).toBe('different');
    const oneCentTarget = buildVisualTargetMetadata({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { ...details, denomination: '1c' } });
    expect(field('denomination', projected({ title: 'US Scott #582 1 cent Mint Never Hinged' }, oneCentTarget)).status).toBe('match');
  });
  it('recognizes Unused as Mint in final comparable diagnostics without denomination noise', () => {
    const identity = assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      { ...details, year: undefined }, reportedTitle, null);
    expect(identity.conflicts).toEqual([]);
    expect(identity.confirmedFields).toContain('Mint / used state');
    expect(identity.confirmedFields).toContain('Hinge state');
  });
  it('does not turn removal of false metadata exclusions into approval of unknown required grading', () => {
    const row = projected();
    const decision = candidateFinalDecision({ ...row, visualReviewStatus: 'not_reviewed' });
    expect(decision.code).not.toMatch(/^ACTIVE_MARKET_CONTEXT/);
    expect(decision.reason).toMatch(/grad/i);
    expect(decision.reason).not.toMatch(/hinge status differs|denomination differs/);
  });
});

describe('Stamp title atomic-token and transport controls', () => {
  it.each(['CV $100.00USD', 'SCV $100.01USD', 'CV $1,000.00USD', '$11000.00USD', '$11000.01USD', '1,000.00USD',
    '$5 SCV', '$5 CV', 'SCV: $5', 'Scott catalog value $5', 'CV $2,250.00'])('skips the whole %s token and preserves a later face value', price => {
    const title = `US Scott #582 ${price} 1.5c Mint Never Hinged`;
    expect(stampDenominationFromTitle(title)).toBe('cent:1.5');
    expect(buildDeclaredIdentityReviews([{ title }], target)).toEqual([]);
    const row = projected({ title });
    expect(field('denomination', row)).toMatchObject({ titleDerivedValue: '1.5c (detected in title)', status: 'match',
      rankingContribution: { awardedPoints: 10, titleDerived: true } });
    expect(assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      details, title, null).conflicts).toEqual([]);
  });
  it.each(['CV $100.00USD', 'SCV $100.01USD', '$1,000.00USD', '$11000.01USD', '$5 SCV'])('does not invent a numeric suffix when %s has no face evidence', price => {
    const title = `US Scott #582 ${price} Mint Never Hinged`;
    expect(stampDenominationFromTitle(title)).toBe('');
    expect(field('denomination', projected({ title })).status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([{ title }], target)).toEqual([]);
  });
  it.each(['1.5 cents', '1.5¢', '13 cents', '13¢'])('keeps the complete minor-currency unit in %s', value => {
    expect(stampDenominationFromTitle(`US Scott #582 ${value} CV $5`)).toBe(normalizeStampDenomination(value));
  });
  it('retains $2 face value before a CV prefix for the next dollar amount', () => {
    expect(stampDenominationFromTitle('US Scott #582 $2 CV $5 Mint Never Hinged')).toBe('dollar:2');
  });
  it.each(['U.S.', 'U.S.A.', 'US', 'USA', 'United States'])('applies candidate %s country evidence rather than a Canadian target policy', country => {
    const title = `${country} Scott #582 Mint Never Hinged $13.00`;
    const identity = assessComparableCategoryIdentity({ title: 'Canada Scott #582', category: 'stamps', itemType: 'single_stamp' },
      { ...details, country: 'Canada' }, title, null);
    expect(identity.conflicts.join(' ')).toContain('Country');
    expect(identity.conflicts.join(' ')).not.toContain('Denomination');
    const noCountry = assessComparableCategoryIdentity({ title: 'Scott #582', category: 'stamps', itemType: 'single_stamp' },
      { ...details, country: undefined }, title, null);
    expect(noCountry.conflicts.join(' ')).not.toContain('Denomination');
  });
  it('uses target country only for a sparse title and keeps known international evidence', () => {
    const sparse = { title: 'Scott #582 $13 Mint Never Hinged' };
    expect(field('denomination', projected(sparse)).status).toBe('unknown');
    expect(buildDeclaredIdentityReviews([sparse], target)).toEqual([]);
    const canadian = { title: 'Canada Scott #582 $13 Mint Never Hinged' };
    expect(field('denomination', projected(canadian)).status).toBe('different');
    expect(buildDeclaredIdentityReviews([canadian], target)[0]?.rationale).toContain('country differs');
  });
  it.each(['denomination', 'faceValue'])('keeps authoritative structured %s despite skipped title price', alias => {
    const row = projected({ ...listing, [alias]: '1.5 cents' });
    expect(stampsSingleVisualScore(row, target).matched).toContain('denomination');
    expect(buildDeclaredIdentityReviews([row], target)).toEqual([]);
  });
  it('does not apply the U.S. title limit to an explicit structured dollar value', () => {
    const candidate = { ...listing, denomination: '$13' };
    expect(stampsSingleVisualScore(candidate, target).matched).not.toContain('denomination');
    expect(buildDeclaredIdentityReviews([candidate], target)[0]?.rationale).toContain('denomination differs');
    expect(field('denomination', projected(candidate)).status).toBe('different');
  });
  it('refreshes cached duplicate hinge rows into one canonical scored match', () => {
    const row = projected();
    const stale = { ...row, metadataFieldComparisons: [
      { fieldKey: 'hinged', targetField: 'Hinged', candidateField: 'Hinged', targetValue: 'Never Hinged', candidateValue: 'Unknown',
        titleDerivedValue: 'Mint Never Hinged (detected in title)', status: 'different' as const, titleDerivedStatus: 'different' as const },
      { fieldKey: 'hingeStatus', targetField: 'Hinge Status', candidateField: 'Hinge Status', targetValue: 'Unknown', candidateValue: 'Unknown',
        titleDerivedValue: 'Mint Never Hinged (detected in title)', status: 'unknown' as const, titleDerivedStatus: 'unknown' as const },
    ] };
    const refreshed = withMetadataFieldComparisons(target, stale);
    const hingeRows = refreshed.metadataFieldComparisons.filter(value => /^(?:hinged|hingeStatus)$/.test(value.fieldKey ?? ''));
    expect(hingeRows).toHaveLength(1);
    expect(hingeRows[0]).toMatchObject({ fieldKey: 'hingeStatus', targetValue: 'Never Hinged', status: 'match',
      titleDerivedValue: 'Never Hinged (detected in title)', rankingContribution: { awardedPoints: 3, potentialPoints: 3 } });
  });
  it('preserves an unscored declared hinge field on Stamp sets', () => {
    const setTarget = buildVisualTargetMetadata({ title: 'US Stamp Set', category: 'stamps', itemType: 'stamp_set___sheet',
      fullItemDetails: { hinged: 'Never Hinged' } });
    const rows = buildMetadataFieldComparisons(setTarget, { title: 'US Stamp Set Mint Never Hinged' });
    expect(rows.find(row => row.fieldKey === 'hingeStatus')).toMatchObject({ targetValue: 'Never Hinged', status: 'match' });
    expect(rows.some(row => row.fieldKey === 'hinged')).toBe(false);
    expect(rows.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  });
  it('actually dispatches a compatible ungraded Scott #582 candidate once and preserves the successful execution receipt', async () => {
    const metadata = buildVisualTargetMetadata({ title: 'US Scott #582 1.5c', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { ...details, isGraded: 'No', stampGrade: undefined, certificationNumber: undefined } });
    const mock = vi.mocked(invokeLLM);
    mock.mockClear();
    mock.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ reviews: [{ candidateIndex: 0,
      verdict: 'match', confidence: 'high', rationale: 'The Scott #582 stamp design and identifying features match.',
      visualEvidence: { identityMatches: true, artworkMatches: true } }] }) } }] } as never);
    const result = await filterVisualSourceCandidates({ sourceRole: 'ebay', sourceLabel: 'eBay Active',
      targetImageUrl: 'https://example.test/stamp582-target.jpg', targetMetadata: metadata,
      listings: [{ ...listing, isGraded: 'No', imageUrl: 'https://example.test/stamp582-candidate.jpg' }] });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(result.listings[0]).toMatchObject({ metadataMatchScore: 63, visualReviewStatus: 'match',
      visualExecution: { state: 'completed', hardExclusion: false, identity: { origin: 'visual', result: 'match' } } });
    expect(result.listings[0].metadataFieldComparisons?.find(row => row.fieldKey === 'hingeStatus')).toMatchObject({ status: 'match' });
  });
});

describe('Final independent-review country and hinge alias controls', () => {
  it.each(['New Zealand', 'Hong Kong', 'United Kingdom', 'UK', 'Italy', 'Spain', 'Costa Rica'])('never applies a U.S. target ceiling to explicit %s title evidence', country => {
    const title = `${country} Scott #582 $20 Mint NH`;
    expect(stampDenominationFromTitle(title)).toBe('dollar:20');
    const row = projected({ title });
    expect(field('denomination', row)).toMatchObject({ titleDerivedValue: '$20 (detected in title)', status: 'different' });
    expect(stampsSingleVisualScore(row, target).unknown).not.toContain('denomination');
    expect(buildDeclaredIdentityReviews([{ title }], target)).toHaveLength(1);
    expect(assessComparableCategoryIdentity({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp' },
      details, title, null).conflicts.join(' ')).toContain('Denomination');
  });
  it.each(['direct', 'details', 'aspects'])('shows the actual authoritative hinge alias in %s provider metadata', wrapper => {
    for (const [hinged, hingeStatus, status, points] of [
      ['Hinged', 'Never Hinged', 'different', 0], ['Never Hinged', 'Hinged', 'match', 3],
    ] as const) {
      const values = { hinged, hingeStatus };
      const candidate = { title: 'US Scott #582 1.5c Mint Never Hinged',
        ...(wrapper === 'direct' ? values : wrapper === 'details' ? { itemDetails: JSON.stringify(values) }
          : { rawMetadata: { aspects: { Hinged: [hinged], 'Hinge Status': [hingeStatus] } } }) };
      const row = projected(candidate);
      const hinges = row.metadataFieldComparisons.filter(value => /^(?:hinged|hingeStatus)$/.test(value.fieldKey ?? ''));
      expect(hinges).toHaveLength(1);
      expect(hinges[0]).toMatchObject({ candidateValue: hinged, status, rankingContribution: { awardedPoints: points } });
      const reviews = buildDeclaredIdentityReviews([candidate], target);
      expect(reviews).toHaveLength(points === 0 ? 1 : 0);
      if (points === 0) expect(reviews[0].rationale).toMatch(/hinge|hinged/i);
    }
  });
  it('uses the same legacy-first hinge precedence on the target side', () => {
    const metadata = buildVisualTargetMetadata({ title: 'US Scott #582', category: 'stamps', itemType: 'single_stamp',
      fullItemDetails: { ...details, hinged: 'Hinged', hingeStatus: 'Never Hinged' } });
    const row = projected({ title: 'US Scott #582 1.5c Mint Hinged' }, metadata);
    expect(field('hingeStatus', row)).toMatchObject({ targetValue: 'Hinged', status: 'match', rankingContribution: { awardedPoints: 3 } });
  });
});
