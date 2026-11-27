import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Synthetic-only: use the external env-i/unshare --net harness, never app startup.
const boundaries = vi.hoisted(() => ({
  model: vi.fn(() => { throw new Error('Variety title tests forbid model calls'); }),
  db: vi.fn(() => { throw new Error('Variety title tests forbid database calls'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'offline-variety-title-synthetic-only' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: boundaries.model }));
vi.mock('./db', () => ({ getDb: boundaries.db, requireDb: boundaries.db }));
import {
  buildVisualTargetMetadata, coinsSingleVisualScore, coinsSingleVisualCap,
  coinsSetVisualScore, paperMoneyVisualScore, buildMetadataFieldComparisons,
  withMetadataFieldComparisons, prepareVisualSourceReviewOpportunity,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { MetadataComparisonTable } from '../client/src/components/TestAiMetadataComparisonTable';
import type { RankingAward } from '../shared/testAiRankingAwards';

afterEach(() => {
  expect(boundaries.model).not.toHaveBeenCalled();
  expect(boundaries.db).not.toHaveBeenCalled();
});

const names = ['Indian Head', 'Franklin', 'Liberty'] as const;
const screenshotTitle = '1886 1C INDIAN HEAD CENT PENNY EARLY US TYPE COIN RAW-4470';
const screenshotTargetTitle = 'Antique 1886 Type 2 Indian Head Cent';
const screenshotDetails = { variety: 'Indian Head', year: '1886', denomination: '1c',
  isGraded: 'No', country: 'United States', composition: 'Bronze' };
const target = (details: Record<string, unknown>, title = 'Collector target', itemType = 'single_coin') =>
  buildVisualTargetMetadata({ title, category: 'coins', itemType, fullItemDetails: details });
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
const awardKey = (award: RankingAward) => JSON.stringify([award.field, award.source, award.awardedPoints, award.evidence]);
function field(rows: MetadataFieldComparison[], key: string) {
  const found = rows.filter(row => row.fieldKey === key);
  expect(found, `exactly one canonical ${key} row`).toHaveLength(1);
  return found[0]!;
}
function render(listing: Record<string, unknown>) {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, { listing }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const cells = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(match =>
    [...match[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]!));
  return { html, cells };
}
function accounting(rows: MetadataFieldComparison[], score: number, awards: RankingAward[]) {
  expect(score).toBeGreaterThanOrEqual(0); expect(score).toBeLessThanOrEqual(100);
  expect(new Set(rows.map(row => row.fieldKey)).size).toBe(rows.length);
  expect(rows.length).toBeLessThanOrEqual(40);
  expect(rows.reduce((sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0), 0)).toBe(100);
  expect(rows.reduce((sum, row) => sum + (row.rankingContribution?.awardedPoints ?? 0), 0)).toBe(score);
  for (const row of rows) expect(row.rankingContribution?.awardedPoints ?? 0, `${row.fieldKey}: award <= potential`)
    .toBeLessThanOrEqual(row.rankingContribution?.potentialPoints ?? 0);
  const owned = rows.flatMap(row => row.rankingContribution?.awards ?? []);
  expect(new Set(owned.map(awardKey)).size, 'every award has one owner').toBe(owned.length);
  expect(owned.map(awardKey).sort()).toEqual(awards.map(awardKey).sort());
}
function pipeline(details: Record<string, unknown>, input: VisualSourceCandidate, title = 'Collector target') {
  const before = structuredClone(input), beforeDetails = structuredClone(details);
  const metadata = target(details, title);
  const score = coinsSingleVisualScore(input, metadata);
  const scoreBefore = structuredClone(score);
  const scored = { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
  const scoredBefore = structuredClone(scored);
  const direct = buildMetadataFieldComparisons(metadata, scored);
  const transported = { ...scored, metadataFieldComparisons: direct };
  const transportedBefore = structuredClone(transported);
  const output = withMetadataFieldComparisons(metadata, transported);
  const rows = output.metadataFieldComparisons;
  for (const snapshot of [direct, rows]) accounting(snapshot, score.score, score.awards);
  expect(output.metadataMatchScore).toBe(score.score); expect(output.metadataScoreAwards).toEqual(score.awards);
  expect(withMetadataFieldComparisons(metadata, output)).toEqual(output);
  expect(input).toEqual(before); expect(details).toEqual(beforeDetails);
  expect(score).toEqual(scoreBefore); expect(scored).toEqual(scoredBefore); expect(transported).toEqual(transportedBefore);
  const rendered = render(output);
  expect(rendered.cells).toHaveLength(rows.length);
  expect(rendered.cells.every(cells => cells.length === 8)).toBe(true);
  expect(rendered.cells.reduce((sum, cells) => sum + Number(plain(cells[5]!)), 0)).toBe(100);
  expect(rendered.cells.reduce((sum, cells) => sum + Number(plain(cells[6]!)), 0)).toBe(score.score);
  expect(rendered.html).toContain(`data-ranking-score-total="true">${score.score}<`);
  return { metadata, score, direct, output, rows, ...rendered,
    row: (key: string) => field(rows, key),
    cellsFor: (key: string) => rendered.cells[rows.indexOf(field(rows, key))]!,
  };
}
function varietyAward(result: ReturnType<typeof pipeline>, witness: string, source: 'title' | 'structured', evidenceField = 'variety') {
  const awards = result.score.awards.filter(award => award.field === 'variety');
  expect(awards).toEqual([{ field: 'variety', source, awardedPoints: 20,
    evidence: [{ field: evidenceField, source, value: witness }] }]);
  for (const rows of [result.direct, result.rows]) {
    const row = field(rows, 'variety');
    expect(row.rankingContribution).toMatchObject({ potentialPoints: 20, awardedPoints: 20, matched: true,
      titleDerived: source === 'title', structured: source === 'structured', awards });
    expect(row.rankingContribution?.scoringEvidence).toEqual([{ awardField: 'variety', source,
      awardedPoints: 20, shared: false, evidence: awards[0]!.evidence }]);
    expect(row.scoreExplanation).toBeUndefined();
  }
  expect(plain(result.cellsFor('variety')[5]!)).toBe('20');
  expect(plain(result.cellsFor('variety')[6]!)).toBe('20');
  expect(result.cellsFor('variety')[source === 'title' ? 4 : 2]).toContain(source === 'title' ? 'bg-violet' : 'bg-cyan');
  expect(result.cellsFor('variety')[source === 'title' ? 2 : 4]).not.toContain(source === 'title' ? 'bg-cyan' : 'bg-violet');
}
function noVarietyAward(result: ReturnType<typeof pipeline>) {
  expect(result.score.awards.filter(award => award.field === 'variety')).toEqual([]);
  for (const rows of [result.direct, result.rows]) expect(field(rows, 'variety').rankingContribution)
    .toMatchObject({ potentialPoints: 20, awardedPoints: 0, titleDerived: false, structured: false });
  expect(result.cellsFor('variety')[4]).not.toContain('bg-violet');
  expect(plain(result.cellsFor('variety')[6]!)).toBe('0');
}
function opportunity(details: Record<string, unknown>, listings: VisualSourceCandidate[], title = 'Collector target') {
  const before = structuredClone(listings), detailsBefore = structuredClone(details);
  const result = prepareVisualSourceReviewOpportunity({ targetMetadata: target(details, title), listings });
  expect(listings).toEqual(before); expect(details).toEqual(detailsBefore);
  expect(result.supported).toBe(true); expect(result.minimumMetadataScore).toBe(60);
  return result;
}
const image = 'https://example.test/offline-synthetic-coin.jpg'; // Reference only; never fetched.

describe('Single Coin requested finite title Variety names earn their real 20', () => {
  it.each(names)('%s title-only earns once, preserves exact witness, canonical row, MATCH and violet source', variety => {
    const result = pipeline({ variety }, { title: `Collector ${variety}` });
    expect(result.score.score).toBe(20); varietyAward(result, variety, 'title');
    for (const rows of [result.direct, result.rows]) expect(field(rows, 'variety')).toMatchObject({
      candidateValue: 'Unknown', titleDerivedValue: `${variety} (detected in title)`,
      titleDerivedStatus: 'match', status: 'match',
    });
    expect(plain(result.cellsFor('variety')[7]!)).toBe('match');
    expect(result.html).not.toContain('Metadata match only; no ranking points awarded.');
  });
  it.each(names)('%s uppercase title keeps actual selected spelling, not target reconstruction', variety => {
    const observed = variety.toUpperCase();
    const result = pipeline({ variety }, { title: `Collector ${observed}` });
    expect(result.score.score).toBe(20); varietyAward(result, observed, 'title');
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: `${observed} (detected in title)`, status: 'match' });
  });
  it('Lincoln Wheat title wording earns20 from the exact complete-series witness', () => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title: 'Uncirculated 1920 Philadelphia Mint Copper Lincoln Wheat Cent' });
    expect(result.score.score).toBe(20);
    varietyAward(result, 'Lincoln Wheat', 'title');
    expect(result.row('variety')).toMatchObject({
      candidateValue: 'Unknown',
      titleDerivedValue: 'Lincoln Wheat (detected in title)',
      titleDerivedStatus: 'match',
      status: 'match',
    });
  });
  it.each(['Wheat Cent', 'Wheat Penny', 'Wheatie'])('%s is a bounded standalone alias for Lincoln Wheat', alias => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title: `1920 ${alias}` });
    expect(result.score.score).toBe(20);
    varietyAward(result, alias, 'title');
    expect(result.row('variety')).toMatchObject({
      candidateValue: 'Unknown',
      titleDerivedValue: `${alias} (detected in title)`,
      titleDerivedStatus: 'match',
      status: 'match',
    });
  });
  it('does not let a contrary Lincoln Memorial title use the Wheatie alias', () => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title: '1920 Lincoln Memorial Cent, not a Wheatie' });
    expect(result.score.score).toBe(0);
    noVarietyAward(result);
  });
  it('generic Lincoln Cent does not receive Lincoln Wheat points', () => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title: '1920 Philadelphia Lincoln Cent' });
    expect(result.score.score).toBe(0);
    noVarietyAward(result);
  });
  it.each(['Lincoln Memorial Cent', 'Lincoln Shield Cent'])('contrary Lincoln series %s does not receive Lincoln Wheat points', title => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title });
    expect(result.score.score).toBe(0);
    noVarietyAward(result);
  });
  it.each(['Indian Head Wheat Cent', 'Franklin Wheat Penny'])('mixed-family title %s does not receive Lincoln Wheat points', title => {
    const result = pipeline({ variety: 'Lincoln Wheat' }, { title });
    expect(result.score.score).toBe(0);
    noVarietyAward(result);
  });
  it('unspaced IndianHead is not silently introduced as a new complete-target alias', () => {
    const result = pipeline({ variety: 'IndianHead' }, { title: 'Collector INDIAN HEAD' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
    expect(result.row('variety')).toMatchObject({ targetValue: 'IndianHead', status: 'different' });
  });
  it.each(names)('%s structured still earns20 once with matching title and structured source highlight', variety => {
    const result = pipeline({ variety }, { title: `Collector ${variety}`, variety });
    expect(result.score.score).toBe(20); varietyAward(result, variety, 'structured');
    expect(result.row('variety').status).toBe('match');
    expect(plain(result.cellsFor('variety')[7]!)).toBe('match');
  });
  it('compact structured IndianHead retains its actual20 without inventing a spaced-title alias', () => {
    const result = pipeline({ variety: 'IndianHead' }, { title: 'Collector INDIAN HEAD', variety: 'IndianHead' });
    expect(result.score.score).toBe(20); varietyAward(result, 'IndianHead', 'structured');
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'INDIAN HEAD (detected in title)', status: 'different' });
  });
  it('duplicate transported Variety awards are owned once; projection refreshes from the real selected title', () => {
    const metadata = target({ variety: 'Indian Head' });
    const listing = { title: 'Collector INDIAN HEAD' };
    const score = coinsSingleVisualScore(listing, metadata);
    expect(score.score).toBe(20);
    const transported = { ...listing, metadataMatchScore: 20, metadataScoreAwards: [...score.awards, ...structuredClone(score.awards)] };
    const before = structuredClone(transported);
    const direct = buildMetadataFieldComparisons(metadata, transported);
    accounting(direct, 20, score.awards);
    expect(field(direct, 'variety').rankingContribution?.awards).toEqual(score.awards);
    const output = withMetadataFieldComparisons(metadata, { ...transported, metadataFieldComparisons: direct });
    accounting(output.metadataFieldComparisons, 20, score.awards);
    expect(output.metadataScoreAwards).toEqual(score.awards);
    expect(transported).toEqual(before);
  });
  it('stale contrary title witness retains reported20 but cannot borrow the visible name for violet attribution', () => {
    const metadata = target({ variety: 'Indian Head' });
    const award: RankingAward = { field: 'variety', source: 'title', awardedPoints: 20,
      evidence: [{ field: 'variety', source: 'title', value: 'Franklin' }] };
    const listing = { title: 'Collector INDIAN HEAD', metadataMatchScore: 20, metadataScoreAwards: [award] };
    const direct = buildMetadataFieldComparisons(metadata, listing);
    accounting(direct, 20, [award]);
    expect(field(direct, 'variety').rankingContribution?.titleDerived).toBe(false);
    const rendered = render({ ...listing, metadataFieldComparisons: direct });
    expect(rendered.cells[direct.indexOf(field(direct, 'variety'))]![4]).not.toContain('bg-violet');
    const output = withMetadataFieldComparisons(metadata, { ...listing, metadataFieldComparisons: direct });
    expect(output.metadataScoreAwards).toEqual([{ field: 'variety', source: 'title', awardedPoints: 20,
      evidence: [{ field: 'variety', source: 'title', value: 'INDIAN HEAD' }] }]);
    expect(field(output.metadataFieldComparisons, 'variety').rankingContribution?.titleDerived).toBe(true);
  });
  it.each(names)('%s nested structured witness keeps existing precedence and earns only one20', variety => {
    const result = pipeline({ variety }, { title: `Collector ${variety}`, itemDetails: { variety } });
    expect(result.score.score).toBe(20); varietyAward(result, variety, 'structured');
  });
  it.each(['varietyName', 'coin', 'series', 'coinSeries', 'coinType'])('accepted structured alias %s owns the exact Indian Head witness once', alias => {
    const result = pipeline({ variety: 'Indian Head' }, { title: 'Collector Indian Head', [alias]: 'Indian Head' });
    expect(result.score.score).toBe(20); varietyAward(result, 'Indian Head', 'structured', alias);
    expect(result.rows.filter(row => row.scoreComponent === 'variety')).toHaveLength(1);
  });
  it.each(['itemTitle', 'listingTitle', 'name', 'productName'])('actual title alias %s is title provenance, never invented structured variety', alias => {
    const result = pipeline({ variety: 'Indian Head' }, { [alias]: 'Collector Indian Head' });
    expect(result.score.score).toBe(20); varietyAward(result, 'Indian Head', 'title');
    expect(result.row('variety').candidateValue).toBe('Unknown');
  });
  it('normalized selected title wins; an opposed unused title cannot supply the award', () => {
    const result = pipeline({ variety: 'Indian Head' }, { normalizedListingTitle: 'Collector INDIAN HEAD', title: 'Collector Franklin' });
    expect(result.score.score).toBe(20); varietyAward(result, 'INDIAN HEAD', 'title');
  });
  it('unused matching alternate title cannot rescue an opposed selected normalized title', () => {
    const result = pipeline({ variety: 'Indian Head' }, { normalizedListingTitle: 'Collector Franklin', title: 'Collector Indian Head' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'Franklin (detected in title)', status: 'different' });
  });
});

describe('No new Variety20 for negated, partial, unknown or contrary observations', () => {
  it.each(names.flatMap(variety => ['not', 'no', 'without', 'excluding', 'except'].map(negation => [variety, negation] as const)))
   ('%s title immediately negated by %s gets no new20', (variety, negation) => {
      const result = pipeline({ variety }, { title: `Collector ${negation} ${variety}` });
      expect(result.score.score).toBe(0); noVarietyAward(result);
      expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown', status: 'unknown' });
    });
  it.each(names.flatMap(variety => [`pre${variety}`, `${variety}ish`, `x${variety}x`].map(observed => [variety, observed] as const)))
   ('%s is not a complete match inside %s', (variety, observed) => {
      const result = pipeline({ variety }, { title: `Collector ${observed}` });
      expect(result.score.score).toBe(0); noVarietyAward(result);
    });
  it.each(['Indian', 'Head'])('partial target %s cannot acquire the new complete Indian Head title award', variety => {
    const result = pipeline({ variety }, { title: 'Collector Indian Head' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
  });
  it.each([undefined, 'Unknown', 'N/A', 'Uncatalogued Novel Variety'])('unknown/unsupported target %s does not borrow a title name', variety => {
    const result = pipeline(variety === undefined ? {} : { variety }, { title: 'Collector Indian Head' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
  });
  it.each(['Collector coin', '', 'Unknown'])('unknown candidate title %s does not fabricate variety from target', title => {
    const result = pipeline({ variety: 'Indian Head' }, { title });
    expect(result.score.score).toBe(0); noVarietyAward(result);
  });
  it.each(names)('%s title cannot override a wrong selected structured Morgan variety', variety => {
    const result = pipeline({ variety }, { title: `Collector ${variety}`, variety: 'Morgan' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
    expect(result.row('variety')).toMatchObject({ candidateValue: 'Morgan', titleDerivedStatus: 'match', status: 'different' });
  });
  it.each(['Walking Liberty', 'Liberty Walking'])('generic Liberty does not newly alias complete %s title', observed => {
    const result = pipeline({ variety: 'Liberty' }, { title: `Collector ${observed} Half Dollar` });
    expect(result.score.score).toBe(0); noVarietyAward(result);
  });
  it.each(['Walking Liberty', 'Liberty Walking'])('%s target does not alias generic Liberty title or structured value', variety => {
    const result = pipeline({ variety }, { title: 'Collector Liberty', variety: 'Liberty' });
    expect(result.score.score).toBe(0); noVarietyAward(result);
    expect(result.row('variety').status).toBe('different');
  });
  it.each([
    ['Indian Head', 'Indian Head Cent / Lincoln Cent'],
    ['Franklin', 'Franklin Half Dollar / Kennedy Half Dollar'],
    ['Liberty', 'Liberty / Standing Liberty Quarter'],
    ['Liberty', 'Standing Liberty Quarter'],
    ['Liberty', 'Seated Liberty Dime'],
    ['Liberty', 'Seated-Liberty Dime'],
    ['Liberty', 'Capped Liberty Half Dollar'],
    ['Liberty', 'Draped Liberty Cent'],
    ['Liberty', 'Flowing Liberty Dollar'],
    ['Liberty', 'American Liberty Gold Coin'],
    ['Liberty', 'Statue of Liberty Commemorative Coin'],
  ])('new target %s cannot receive a partial or mixed-family title award from %s', (variety, title) => {
    const result = pipeline({ variety }, { title });
    expect(result.score.score).toBe(0); noVarietyAward(result);
    expect(result.row('variety').status).not.toBe('match');
  });
  it.each(['Walking', 'Standing', 'Seated', 'Capped', 'Draped', 'Flowing', 'American', 'Statue of']
    .flatMap(prefix => [`Liberty coin / ${prefix} Liberty coin`, `${prefix} Liberty coin / Liberty coin`]))
    ('standalone Liberty cannot hide an affirmative contrary compound anywhere in %s', title => {
      const result = pipeline({ variety: 'Liberty' }, { title, valuationEligible: false });
      expect(result.score.score).toBe(0); noVarietyAward(result);
      expect(result.row('variety').status).not.toBe('match');
      expect((result.output as Record<string, unknown>).valuationEligible).toBe(false);
    });
  it.each(['Walking', 'Standing', 'Seated', 'Capped', 'Draped', 'Flowing', 'American', 'Statue of']
    .flatMap(prefix => names.map(variety => [variety, `${variety} coin / not a ${prefix} Liberty coin`])))
    ('affirmative %s keeps20 when the contrary compound is explicitly negated in %s', (variety, title) => {
      const result = pipeline({ variety }, { title });
      expect(result.score.score).toBe(20); varietyAward(result, variety, 'title');
      expect(result.row('variety').status).toBe('match');
    });
});

describe('Existing explicit Variety precedence and real conflicts remain honest', () => {
  it.each(names.flatMap(series => ['VAM 2', 'overdate', 'doubled die'].flatMap(variety => [
    [variety, `Collector ${series} ${variety}`],
    [variety, `Collector ${variety} ${series}`],
  ])))('explicit target %s remains scored from the actual witness in %s', (variety, title) => {
    const result = pipeline({ variety }, { title });
    expect(result.score.score).toBe(20); varietyAward(result, variety, 'title');
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: `${variety} (detected in title)`, status: 'match' });
  });
  it.each(['VAM 2', 'overdate', 'doubled die'])('selected structured %s still wins once over an independently contrary Indian Head title', variety => {
    const result = pipeline({ variety }, { title: 'Collector Indian Head', variety });
    expect(result.score.score).toBe(20); varietyAward(result, variety, 'structured');
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'Indian Head (detected in title)', status: 'different' });
    expect(plain(result.cellsFor('variety')[7]!)).toBe('different');
  });
  it.each([['VAM 2', 'VAM 3'], ['overdate', 'doubled die'], ['doubled die', 'overdate']] as const)
   ('wrong structured %s vs observed %s remains no award and a deterministic conflict', (variety, observed) => {
      const metadata = { variety };
      const listing = { title: 'Collector coin', variety: observed, imageUrl: image };
      const result = pipeline(metadata, listing);
      expect(result.score.score).toBe(0); noVarietyAward(result); expect(result.row('variety').status).toBe('different');
      const selected = opportunity(metadata, [listing]);
      expect(selected.selectedCandidates).toEqual([]);
      expect(selected.declaredReviews).toHaveLength(1);
      expect(selected.heldCandidates[0]?.reasonCode).toBe('declared_identity_conflict');
    });
  it('structured Indian Head keeps20 but cannot hide contrary Franklin title or authorize its image', () => {
    const result = pipeline({ variety: 'Indian Head' }, { title: 'Collector Franklin', variety: 'Indian Head' });
    expect(result.score.score).toBe(20); varietyAward(result, 'Indian Head', 'structured');
    expect(result.row('variety')).toMatchObject({ titleDerivedValue: 'Franklin (detected in title)', status: 'different' });
    expect(plain(result.cellsFor('variety')[7]!)).toBe('different');
    const selected = opportunity({ variety: 'Indian Head', denomination: '1c', country: 'United States' },
      [{ title: 'Franklin Cent', variety: 'Indian Head', imageUrl: image }], 'Indian Head Cent');
    expect(selected.selectedCandidates).toEqual([]); expect(selected.declaredReviews).toHaveLength(1);
  });
  it.each(['Walking Liberty', 'Liberty Walking'])('existing complete Walking series alias %s retains its real20', observed => {
    const result = pipeline({ variety: 'Walking Liberty' }, { title: `Collector ${observed} Half Dollar` });
    expect(result.score.score).toBe(20); varietyAward(result, observed, 'title'); expect(result.row('variety').status).toBe('match');
  });
  it('treats American Silver Eagle and American Eagle as the same U.S. variety while retaining composition as its own field', () => {
    const result = pipeline(
      { variety: 'American Silver Eagle', country: 'United States', composition: 'Silver' },
      { title: '1986 American Eagle Dollar', variety: 'American Eagle', composition: 'Silver' },
    );
    expect(result.score.score).toBe(23);
    expect(result.score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['variety', 20], ['compositionMetal', 3],
    ]);
    expect(result.row('variety')).toMatchObject({
      targetValue: 'American Silver Eagle', candidateValue: 'American Eagle',
      titleDerivedValue: 'Eagle (detected in title)', titleDerivedStatus: 'match', status: 'match',
    });
    expect(result.row('composition')).toMatchObject({ status: 'match' });
  });
  // Existing Morgan-before-VAM first capture is intentionally not repaired here.
});

describe('Reported screenshot, min60 selection and authority invariants', () => {
  it('reported visible title and spaced target details earn75, not55, without adding missing composition/country/mint/type facts', () => {
    const input = { title: screenshotTitle, valuationEligible: false, visualReviewStatus: 'pending',
      price: 24.5, currency: 'USD', saleStatus: 'active', priceBasis: 'asking', rawMetadata: { synthetic: true } };
    const result = pipeline(screenshotDetails, input, screenshotTargetTitle);
    expect(result.score.score).toBe(75); varietyAward(result, 'INDIAN HEAD', 'title');
    expect(result.score.awards.map(award => [award.field, award.awardedPoints])).toEqual([
      ['yearDate', 20], ['denomination', 15], ['variety', 20], ['isGraded', 20],
    ]);
    expect(result.row('variety')).toMatchObject({ targetValue: 'Indian Head', candidateValue: 'Unknown',
      titleDerivedValue: 'INDIAN HEAD (detected in title)', status: 'match' });
    expect(result.row('isGraded').rankingContribution).toMatchObject({ potentialPoints: 20, awardedPoints: 20 });
    expect(result.row('grade').rankingContribution?.potentialPoints).toBe(0);
    expect(result.row('certificationCompany').rankingContribution?.potentialPoints).toBe(0);
    for (const key of ['composition', 'country', 'mintMark', 'coinSubtype']) expect(result.row(key).rankingContribution?.awardedPoints ?? 0).toBe(0);
    for (const key of ['valuationEligible', 'visualReviewStatus', 'price', 'currency', 'saleStatus', 'priceBasis', 'rawMetadata'])
      expect((result.output as Record<string, unknown>)[key]).toEqual(input[key as keyof typeof input]);
    expect(result.output.visualExecution).toBeUndefined();
    expect(plain(result.cellsFor('variety')[7]!)).toBe('match');
  });
  it('unrecognized compact country retains its old cent behavior; this repair changes only Variety20', () => {
    const result = pipeline({ ...screenshotDetails, country: 'UnitedStates' }, { title: screenshotTitle }, screenshotTargetTitle);
    expect(result.score.score).toBe(60); varietyAward(result, 'INDIAN HEAD', 'title');
    expect(result.row('denomination').rankingContribution?.awardedPoints).toBe(0);
    expect(result.score.awards.find(award => award.field === 'denomination')).toBeUndefined();
    expect(result.row('denomination').status).toBe('different');
    expect(result.row('country').rankingContribution?.awardedPoints).toBe(0);
  });
  it('recognized spaced country allows the existing denomination15 without inventing a country award', () => {
    const result = pipeline({ ...screenshotDetails, country: 'United States' }, { title: screenshotTitle }, screenshotTargetTitle);
    expect(result.score.score).toBe(75); varietyAward(result, 'INDIAN HEAD', 'title');
    expect(result.row('denomination').rankingContribution?.awardedPoints).toBe(15);
    expect(result.row('country').rankingContribution?.awardedPoints).toBe(0);
  });
  it('actual safe previsual selector selects the reported75 image-bearing candidate without approval or model dispatch', () => {
    const listings = [{ title: screenshotTitle, imageUrl: image, valuationEligible: false, saleStatus: 'active', priceBasis: 'asking' }];
    const result = opportunity(screenshotDetails, listings, screenshotTargetTitle);
    expect(result.eligibleCount).toBe(1); expect(result.cap).toBe(4); expect(result.declaredReviews).toEqual([]);
    expect(result.selectedCandidates.map(candidate => candidate.candidateIndex)).toEqual([0]);
    const selected = result.selectedCandidates[0]!.item;
    expect(selected.metadataMatchScore).toBe(75);
    expect(field(selected.metadataFieldComparisons!, 'variety').rankingContribution?.awardedPoints).toBe(20);
    expect(selected.valuationEligible).toBe(false); expect(selected.saleStatus).toBe('active'); expect(selected.priceBasis).toBe('asking');
    expect(selected.visualExecution).toBeUndefined();
    expect(selected.visualReviewStatus).not.toBe('match');
  });
  it('actual selector keeps an otherwise identical55 candidate below60 while the new title20 makes75 selectable', () => {
    const result = opportunity(screenshotDetails, [
      { title: screenshotTitle, imageUrl: image },
      { title: '1886 1C CENT PENNY EARLY US TYPE COIN RAW-4471', imageUrl: image },
    ], screenshotTargetTitle);
    expect(result.preparedListings.map(listing => listing.metadataMatchScore)).toEqual([75, 55]);
    expect(result.selectedCandidates.map(candidate => candidate.candidateIndex)).toEqual([0]);
    expect(result.heldCandidates).toEqual([expect.objectContaining({ candidateIndex: 1, reasonCode: 'selection_excluded',
      reason: expect.stringContaining('minimum of 60') })]);
  });
  it('exact60 remains selectable; the comparable50 remains below the unchanged minimum', () => {
    const details = { variety: 'Indian Head', year: '1886', isGraded: 'No', designation: 'Proof', composition: 'Bronze', country: 'United States' };
    const result = opportunity(details, [
      { title: 'Collector Indian Head 1886 raw', imageUrl: image },
      { title: 'Collector Indian Head raw Proof Bronze United States', imageUrl: image },
    ]);
    expect(result.preparedListings.map(listing => listing.metadataMatchScore)).toEqual([60, 50]);
    expect(result.selectedCandidates.map(candidate => candidate.candidateIndex)).toEqual([0]);
  });
  it('75 without an image is retained but never selected or granted valuation', () => {
    const result = opportunity(screenshotDetails, [{ title: screenshotTitle, valuationEligible: false }], screenshotTargetTitle);
    expect(result.eligibleCount).toBe(0); expect(result.selectedCandidates).toEqual([]);
    expect(result.preparedListings[0]?.metadataMatchScore).toBe(75);
    expect(result.preparedListings[0]?.valuationEligible).toBe(false);
  });
  it.each(['raw', 'graded'] as const)('fully populated %s scoring remains100 with title Variety only once', state => {
    const details = { variety: 'Indian Head', year: '1886', denomination: '1c', mintMark: 'S',
      designation: 'First Strike', composition: 'Bronze', country: 'United States',
      ...(state === 'raw' ? { isGraded: 'No' } : { isGraded: 'Yes', grade: 'MS63', certificationCompany: 'PCGS' }) };
    const { variety: _variety, ...candidateDetails } = details;
    const result = pipeline(details, { title: 'Collector Indian Head', itemDetails: candidateDetails });
    expect(result.score.score).toBe(100); varietyAward(result, 'Indian Head', 'title');
    expect(result.score.awards.filter(award => ['isGraded', 'numericGrade', 'gradingCompany'].includes(award.field))
      .reduce((sum, award) => sum + award.awardedPoints, 0)).toBe(20);
  });
  it.each([[59, 0], [60, 4], [75, 4], [80, 6], [90, 8], [100, 8]])('unchanged cap at score%i is%i', (score, cap) => {
    expect(coinsSingleVisualCap(score)).toBe(cap);
  });
});

describe('Coin Set and Paper Money remain outside Single Coin title-variety repair', () => {
  it.each(names)('Coin Set does not acquire the new %s Variety20', variety => {
    const metadata = target({ variety }, 'Collector target', 'coin_set');
    const input = { title: `Collector ${variety}` }, before = structuredClone(input);
    const score = coinsSetVisualScore(input, metadata);
    expect(score.score).toBe(0); expect(score.awards).toEqual([]);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
    expect(output.metadataMatchScore).toBe(0); expect(output.metadataScoreAwards).toEqual([]);
    expect(output.metadataFieldComparisons.some(row => row.scoreComponent || row.scoreExplanation || row.fieldKey === 'coinSubtype')).toBe(false);
    expect(input).toEqual(before);
  });
  it.each(names)('actual Coins/Paper Money subtype does not acquire the new %s Variety20', variety => {
    const metadata = target({ variety }, 'Collector target', 'paper_money');
    const input = { title: `Collector ${variety}` }, before = structuredClone(input);
    const score = paperMoneyVisualScore(input, metadata);
    expect(score.score).toBe(0); expect(score.awards).toEqual([]);
    const output = withMetadataFieldComparisons(metadata, { ...input, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
    expect(output.metadataMatchScore).toBe(0); expect(output.metadataScoreAwards).toEqual([]);
    expect(output.metadataFieldComparisons.some(row => row.scoreComponent || row.scoreExplanation || row.fieldKey === 'coinSubtype')).toBe(false);
    expect(input).toEqual(before);
  });
});
