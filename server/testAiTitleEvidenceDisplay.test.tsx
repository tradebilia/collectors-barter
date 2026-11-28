import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// These fixtures are pure. Any accidental model call must fail rather than reach
// a live provider. Parent must run with an isolated config and no live test setup.
vi.mock('./_core/llm', () => ({ invokeLLM: vi.fn(() => { throw new Error('TITLE_DISPLAY_TEST_MUST_NOT_CALL_MODEL'); }) }));
import { invokeLLM } from './_core/llm';
import {
  buildMetadataFieldComparisons, buildVisualTargetMetadata, moviesBoxSetVisualScore,
  autographMarketRelevanceScore, moviesIndividualVisualScore, originalArtMarketRelevanceScore, videoGameAccessoryVisualScore, videoGameGameVisualScore, vintageToyVisualScore, withMetadataFieldComparisons,
  type MetadataFieldComparison, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import {
  MetadataComparisonTable, metadataSelectedScoringEvidence,
} from '../client/src/components/TestAiMetadataComparisonTable';
import type { RankingAward } from '../shared/testAiRankingAwards';

const screenshotTitle = 'Moonlighting: Seasons One and Two Used DVD 1985 TV Bruce Willis Free USA Ship';
function movieTarget(extra: Record<string, unknown> = {}) {
  return buildVisualTargetMetadata({ title: 'Moonlighting Season 1&2', category: 'movies', itemType: 'box_set',
    fullItemDetails: { boxSetName: 'Moonlighting Season 1&2', format: 'DVD', numberOfMovies: 2, sealed: 'no', ...extra } });
}
function gameTarget(details: Record<string, unknown> = {}, top: Record<string, unknown> = {}) {
  return buildVisualTargetMetadata({ title: 'The Legend of Zelda NES', category: 'video_games', itemType: 'game',
    fullItemDetails: { gameTitle: 'The Legend of Zelda', platform: 'NES', ...details }, ...top });
}
function row(rows: MetadataFieldComparison[], key: string): MetadataFieldComparison {
  const found = rows.find(entry => entry.fieldKey === key);
  expect(found, `comparison row ${key}`).toBeDefined();
  return found!;
}
function cells(comparison: MetadataFieldComparison): string[] {
  const html = renderToStaticMarkup(createElement(MetadataComparisonTable, {
    listing: { metadataFieldComparisons: [comparison] },
  }));
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return [...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1]);
}
function visible(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function movieRows(candidate: VisualSourceCandidate, target = movieTarget()) {
  const score = moviesBoxSetVisualScore(candidate, target);
  const listing = { ...candidate, metadataMatchScore: score.score, metadataScoreAwards: score.awards };
  return { score, listing, rows: buildMetadataFieldComparisons(target, listing) };
}

describe('title evidence transparency: screenshot scorer and real rendered witnesses', () => {
  it('treats Authentication Included and Authenticated as one field and rejects title Yes against target No', () => {
    const target = buildVisualTargetMetadata({ title: 'Barry Bonds Autographed Baseball', category: 'autographs', itemType: 'signed_item',
      fullItemDetails: { signer: 'Barry Bonds', signedItemType: 'Baseball', autographCategory: 'Sports', authenticationIncluded: 'no' } });
    const candidate = { title: 'Barry Bonds Autographed Baseball Steiner Sports Memorabilia Original Signed' };
    const score = autographMarketRelevanceScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    const authentication = row(rows, 'authenticationIncluded');
    expect(authentication).toMatchObject({
      targetValue: 'no',
      titleDerivedValue: 'Yes (inferred from title)',
      titleDerivedStatus: 'different',
      status: 'different',
      rankingContribution: { awardedPoints: 0 },
    });
    expect(score.awards.some(award => award.field === 'authenticated')).toBe(false);
    const rendered = visible(renderToStaticMarkup(createElement(MetadataComparisonTable, {
      listing: { metadataFieldComparisons: [authentication] },
    })));
    expect(rendered).toContain('Yes (inferred from title)');
    expect(rendered).toContain('different');
    expect(rendered).not.toContain('Title evidence');
    expect(rendered).not.toContain('(match)');
  });

  it('keeps Autographs title-scored object and category fields from displaying Unknown', () => {
    const target = buildVisualTargetMetadata({ title: 'Barry Bonds Autographed Baseball', category: 'autographs', itemType: 'signed_item',
      fullItemDetails: { signer: 'Barry Bonds', signedItemType: 'Baseball', autographCategory: 'Sports', authenticationCompany: 'Steiner' } });
    const candidate = { title: 'Barry Bonds Autographed Baseball Steiner Sports Memorabilia Original Signed' };
    const score = autographMarketRelevanceScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(score.awards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'signedItemType', source: 'title', awardedPoints: 25 }),
      expect.objectContaining({ field: 'autographCategory', source: 'title', awardedPoints: 10 }),
      expect.objectContaining({ field: 'authenticationCompany', source: 'title', awardedPoints: 10 }),
    ]));
    for (const [field, value] of [['signedItemType', 'Baseball (detected in title)'], ['autographCategory', 'Sports (detected in title)'], ['authenticationCompany', 'Steiner (detected in title)']] as const) {
      expect(row(rows, field)).toMatchObject({ titleDerivedValue: value, titleDerivedStatus: 'match', rankingContribution: { awardedPoints: expect.any(Number) } });
      expect(row(rows, field).titleDerivedValue).not.toBe('Unknown');
    }
    expect(row(rows, 'certificationCompany')).toMatchObject({
      titleDerivedValue: 'Steiner (detected in title)',
      titleDerivedStatus: 'unknown',
    });
    expect(rows.find(entry => entry.fieldKey === 'title')).toBeUndefined();
  });

  it('keeps Original Art title-scored fields from displaying Unknown', () => {
    const target = buildVisualTargetMetadata({ title: 'Batman Original Cover Sketch', category: 'comics', itemType: 'original_art',
      fullItemDetails: { artistName: 'Bob Kane', artworkTitle: 'Batman', artType: 'Original Sketch', comicTitle: 'Batman', issueNumber: '1', publisher: 'DC' } });
    const candidate = { title: 'Bob Kane Batman Original Sketch Batman #1 DC' };
    const score = originalArtMarketRelevanceScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(score.score).toBe(100);
    for (const award of score.awards) {
      const comparison = row(rows, award.field);
      expect(comparison.titleDerivedValue).not.toBe('Unknown');
      expect(comparison.rankingContribution).toMatchObject({ awardedPoints: award.awardedPoints });
    }
  });

  it('keeps the screenshot score 75 and all four exact selected awards, visibly, without filling structured Unknowns', () => {
    const candidate = { title: screenshotTitle };
    const before = JSON.stringify(candidate);
    const { score, listing, rows } = movieRows(candidate);
    expect(score.score).toBe(75);
    expect(score.awards).toEqual([
      { field: 'boxSetName', source: 'title', awardedPoints: 30, evidence: [{ field: 'title', source: 'title', value: screenshotTitle }] },
      { field: 'format', source: 'title', awardedPoints: 20, evidence: [{ field: 'format', source: 'title', value: 'DVD' }] },
      { field: 'numberOfMovies', source: 'title', awardedPoints: 15, evidence: [{ field: 'numberOfMovies', source: 'title', value: '2' }] },
      { field: 'sealed', source: 'title', awardedPoints: 10, evidence: [{ field: 'sealed', source: 'title', value: 'Used' }] },
    ]);
    for (const award of score.awards) {
      const comparison = row(rows, award.field);
      expect(comparison).toMatchObject({ candidateValue: 'Unknown', titleDerivedStatus: 'match',
        rankingContribution: { matched: true, awardedPoints: award.awardedPoints, sources: ['title'] } });
      expect(comparison.status).toBe('match');
      expect(comparison.rankingContribution?.scoringEvidence).toEqual([{
        awardField: award.field, source: award.source, awardedPoints: award.awardedPoints,
        shared: false, evidence: award.evidence,
      }]);
      const rendered = cells(comparison);
      expect(rendered).toHaveLength(8);
      expect(visible(rendered[0])).not.toContain('awarded points');
      expect(visible(rendered[3])).toBe('Unknown');
      expect(visible(rendered[4])).not.toContain('Title evidence');
      expect(visible(rendered[5])).toBe(String(award.awardedPoints));
      expect(visible(rendered[6])).toBe(String(award.awardedPoints));
      expect(visible(rendered[7])).toBe('match');
    }
    expect(row(rows, 'boxSetName')).toMatchObject({ titleDerivedValue: 'Moonlighting', titleDerivedStatus: 'match' });
    expect(row(rows, 'numberOfMovies')).toMatchObject({ titleDerivedValue: '2', titleDerivedStatus: 'match' });
    expect(row(rows, 'sealed')).toMatchObject({ titleDerivedValue: 'No (inferred from title)', titleDerivedStatus: 'match' });
    const projected = withMetadataFieldComparisons(movieTarget(), listing);
    expect(projected.metadataMatchScore).toBe(75);
    expect(projected.metadataScoreAwards).toEqual(score.awards);
    expect(withMetadataFieldComparisons(movieTarget(), projected).metadataFieldComparisons).toEqual(projected.metadataFieldComparisons);
    expect(JSON.stringify(candidate)).toBe(before);
    expect(invokeLLM).not.toHaveBeenCalled();
  });

  it('captures title-derived Movie Edition and CGC numeric grade awards instead of showing MATCH with zero points', () => {
    const target = buildVisualTargetMetadata({ title: 'Pulp Fiction', category: 'movies', itemType: 'individual_movie',
      grade: '9.6', certificationCompany: 'CGC', fullItemDetails: {
        movieTitle: 'Pulp Fiction', format: 'VHS', edition: 'Collectors Edition', isGraded: 'yes', sealed: 'yes',
      } });
    const candidate = { title: 'Pulp Fiction VHS Special Collector’s Edition 1994 CGC Graded 9.6 A+ Seal' };
    const score = moviesIndividualVisualScore(candidate, target);
    expect(score.score).toBe(75);
    expect(score.awards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'edition', source: 'title', awardedPoints: 15 }),
      expect.objectContaining({ field: 'gradingCompany', source: 'title', awardedPoints: 5 }),
      expect.objectContaining({ field: 'grade', source: 'title', awardedPoints: 5 }),
    ]));
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(row(rows, 'edition')).toMatchObject({ titleDerivedValue: 'Collectors Edition (detected in title)', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 15 } });
    expect(row(rows, 'grade')).toMatchObject({ titleDerivedValue: '9.6', titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 5 } });
    const projected = withMetadataFieldComparisons(target, { ...candidate, metadataMatchScore: score.score, metadataScoreAwards: score.awards });
    expect(projected.metadataMatchScore).toBe(75);
    expect(projected.metadataScoreAwards).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'edition', awardedPoints: 15 }),
      expect.objectContaining({ field: 'grade', awardedPoints: 5 }),
    ]));
  });

  it('keeps Video Game and generic Movie title-derived Edition evidence aligned with earned score', () => {
    const gameMetadata = gameTarget({ edition: 'Standard', sealed: 'Yes' });
    const gameCandidate = { title: 'The Legend of Zelda NES Standard Sealed' };
    const gameScore = videoGameGameVisualScore(gameCandidate, gameMetadata);
    expect(gameScore.awards).toContainEqual(expect.objectContaining({ field: 'edition', source: 'title', awardedPoints: 10 }));
    const gameEdition = row(buildMetadataFieldComparisons(gameMetadata, { ...gameCandidate, metadataScoreAwards: gameScore.awards }), 'edition');
    expect(gameEdition).toMatchObject({ titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 10 } });

    const movieTargetMetadata = buildVisualTargetMetadata({ title: 'The Matrix', category: 'movies', itemType: 'individual_movie',
      fullItemDetails: { movieTitle: 'The Matrix', format: 'Blu-ray', edition: 'Standard' } });
    const movieCandidate = { title: 'The Matrix Blu-ray Standard Edition' };
    const movieScore = moviesIndividualVisualScore(movieCandidate, movieTargetMetadata);
    expect(movieScore.awards).toContainEqual(expect.objectContaining({ field: 'edition', source: 'title', awardedPoints: 15 }));
    const movieEdition = row(buildMetadataFieldComparisons(movieTargetMetadata, { ...movieCandidate, metadataScoreAwards: movieScore.awards }), 'edition');
    expect(movieEdition).toMatchObject({ titleDerivedStatus: 'match', rankingContribution: { awardedPoints: 15 } });
  });

  it('preserves structured conflicts and independent title parsing instead of rescuing them with title awards', () => {
    const { score, rows } = movieRows({ title: screenshotTitle,
      fullItemDetails: { boxSetName: 'Different Show', format: 'VHS', numberOfMovies: 3, sealed: 'yes' } });
    for (const key of ['boxSetName', 'format', 'numberOfMovies', 'sealed']) {
      const comparison = row(rows, key);
      expect(comparison.status).toBe('different');
      expect(comparison.rankingContribution?.matched).toBe(false);
      expect(comparison.rankingContribution?.scoringEvidence).toEqual([]);
      expect(cells(comparison)[4]).not.toContain('data-selected-scoring-evidence');
    }
    expect(row(rows, 'format')).toMatchObject({ candidateValue: 'VHS', titleDerivedValue: 'DVD (detected in title)', titleDerivedStatus: 'match' });
    expect(score.awards).toEqual([]);
  });

  it('shows a title-selected identity award without replacing a contradictory structured identity', () => {
    const target = buildVisualTargetMetadata({ title: 'Power Glove NES Controller', category: 'video_games', itemType: 'accessory',
      fullItemDetails: { accessoryName: 'Power Glove' } });
    const candidate = { title: 'PAX Power Glove NES Controller', accessoryName: 'Generic Controller' };
    const score = videoGameAccessoryVisualScore(candidate, target);
    expect(score.awards).toContainEqual({ field: 'accessoryName', source: 'title', awardedPoints: 25,
      evidence: [{ field: 'accessoryName', source: 'title', value: candidate.title }] });
    const listing = { ...candidate, metadataScoreAwards: score.awards };
    const comparison = row(buildMetadataFieldComparisons(target, listing), 'accessoryName');
    expect(comparison).toMatchObject({ candidateValue: 'Generic Controller', status: 'different',
      rankingContribution: { matched: true, structured: false } });
    const rendered = cells(comparison);
    expect(visible(rendered[3])).toBe('Generic Controller');
    expect(rendered[2]).not.toContain('bg-cyan');
    expect(visible(rendered[4])).toContain('Power Glove');
  });

  it('does not invent quantity, grade, shipping, economics or arbitrary fields from target echoes and absence', () => {
    const target = movieTarget({ quantity: 2, grade: '2', professionalGrade: '2', shipping: 'Free USA Ship',
      shippingCost: 'Free', currency: 'USA', randomFlag: 'Used' });
    const rows = buildMetadataFieldComparisons(target, { title: screenshotTitle });
    for (const key of ['quantity', 'grade', 'professionalGrade', 'shipping', 'shippingCost', 'randomFlag']) {
      expect(row(rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown',
        status: 'unknown', titleDerivedStatus: 'unknown', rankingContribution: { matched: false } });
    }
    const absent = movieRows({ title: 'Moonlighting' }, movieTarget({ boxSetName: 'Moonlighting' }));
    for (const key of ['format', 'numberOfMovies', 'sealed']) {
      expect(row(absent.rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown',
        rankingContribution: { matched: false, scoringEvidence: [] } });
    }
  });

  it('displays the selected witness, not an arbitrary title or a matching unselected alias', () => {
    const target = gameTarget({ isGraded: 'Yes' }, { grade: '7.5', certificationCompany: 'PSA' });
    const candidate = { title: 'The Legend of Zelda NES PSA 8.5', grade: '7.50', numericGrade: '8.5', grader: 'PSA' };
    const score = videoGameGameVisualScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    const primary = row(rows, 'grade');
    expect(primary).toMatchObject({ candidateValue: '7.50', status: 'different', titleDerivedValue: '8.5', titleDerivedStatus: 'different',
      rankingContribution: { structured: true, titleDerived: false } });
    expect(primary.rankingContribution?.scoringEvidence?.[0].evidence).toEqual([{ field: 'grade', source: 'structured', value: '7.50' }]);
    const rendered = cells(primary);
    expect(visible(rendered[4])).toContain('8.5');
    expect(visible(rendered[4])).not.toContain('Independent title parse');
    expect(visible(rendered[4])).toContain('8.5');
    expect(visible(rendered[4])).not.toContain(candidate.title);
    expect(rendered[4]).not.toContain('bg-violet');
    // The independent alias has no target value; do not manufacture a conflict.
    expect(row(rows, 'numericGrade')).toMatchObject({ targetValue: 'Unknown', candidateValue: '8.5', status: 'unknown', rankingContribution: { structured: false } });
  });

  it('retains the recorded title witness even if the current independent title source differs', () => {
    const selected = 'Moonlighting: Seasons One and Two Used DVD';
    const rows = buildMetadataFieldComparisons(movieTarget(), { title: 'Unselected title VHS 1999', metadataScoreAwards: [
      { field: 'boxSetName', source: 'title', awardedPoints: 30, evidence: [{ field: 'title', source: 'title', value: selected }] },
    ] });
    const comparison = row(rows, 'boxSetName');
    expect(comparison.titleDerivedValue).toBe('Unknown');
    expect(visible(cells(comparison)[4])).not.toContain('Title evidence');
    expect(visible(cells(comparison)[4])).not.toContain('Unselected title');
  });

  it('keeps a selected structured count alias visible without calling it a structured numberOfMovies value', () => {
    const { score, rows } = movieRows({ title: screenshotTitle, fullItemDetails: { quantity: 2 } });
    expect(score.awards).toContainEqual({ field: 'numberOfMovies', source: 'structured', awardedPoints: 15,
      evidence: [{ field: 'quantity', source: 'structured', value: '2' }] });
    const comparison = row(rows, 'numberOfMovies');
    expect(comparison).toMatchObject({ candidateValue: 'Unknown', status: 'match',
      rankingContribution: { matched: true, structured: false, awardedPoints: 15 } });
    const rendered = cells(comparison);
    expect(visible(rendered[3])).toBe('Unknown');
    expect(visible(rendered[4])).toBe('2');
    expect(rendered[2]).not.toContain('bg-cyan');
  });
});

describe('rule/composite provenance and grading/CIB/Board Game protections', () => {
  it.each(['rule', 'combined'] as const)('visibly explains a %s award with no field witness and no inferred value', source => {
    const listing = { title: 'Moonlighting', metadataScoreAwards: [{ field: 'productForm', source, awardedPoints: 5 }] };
    const comparison = row(buildMetadataFieldComparisons(movieTarget(), listing), 'productForm');
    expect(comparison).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', status: 'unknown',
      rankingContribution: { matched: true, structured: false, titleDerived: false, awardedPoints: 5 } });
    const rendered = cells(comparison);
    expect(visible(rendered[0])).not.toContain('awarded points');
    expect(visible(rendered[4])).toBe('Unknown');
    expect(rendered[2]).not.toContain('bg-cyan');
    expect(rendered[4]).not.toContain('bg-violet');
  });

  it('keeps every awarded term visible even after the normal 40-row display limit', () => {
    const details = Object.fromEntries(Array.from({ length: 45 }, (_, index) => [`unscored${index}`, 'Unknown']));
    const target = movieTarget(details);
    const candidate = { title: 'Moonlighting', metadataScoreAwards: [{ field: 'productForm', source: 'rule', awardedPoints: 5 }] as RankingAward[] };
    for (const rows of [buildMetadataFieldComparisons(target, candidate), withMetadataFieldComparisons(target, candidate).metadataFieldComparisons]) {
      expect(rows).toHaveLength(40);
      expect(row(rows, 'productForm').rankingContribution?.awardedPoints).toBe(5);
    }
  });

  it('shows composite child evidence only for that child, labeling points shared rather than additional', () => {
    const target = movieTarget({ grade: '9.8', gradingCompany: 'CGC' });
    const rows = buildMetadataFieldComparisons(target, { title: 'Moonlighting CGC 9.8', metadataScoreAwards: [
      { field: 'gradingDetails', source: 'title', awardedPoints: 10, evidence: [
        { field: 'grade', source: 'title', value: '9.8' }, { field: 'gradingCompany', source: 'title', value: 'CGC' },
      ] },
    ] });
    expect(row(rows, 'grade').rankingContribution?.scoringEvidence).toEqual([{
      awardField: 'gradingDetails', source: 'title', awardedPoints: 10, shared: true,
      evidence: [{ field: 'grade', source: 'title', value: '9.8' }],
    }]);
    expect(visible(cells(row(rows, 'grade'))[4])).toBe('9.8');
    expect(row(rows, 'gradingDetails').rankingContribution?.scoringEvidence?.[0].evidence).toHaveLength(2);
  });

  it('an Is Graded witness never creates numeric Grade or grader awards', () => {
    const target = gameTarget({ isGraded: 'No' });
    const candidate = { title: 'The Legend of Zelda NES ungraded' };
    const score = videoGameGameVisualScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    const state = row(rows, 'isGraded');
    expect(state.rankingContribution?.matched).toBe(true);
    expect(visible(cells(state)[4])).toContain('No (inferred from title)');
    for (const key of ['grade', 'certificationCompany']) {
      expect(row(rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', rankingContribution: { matched: false } });
    }
    const conflicted = buildMetadataFieldComparisons(target, { title: 'The Legend of Zelda NES PSA 7.5', isGraded: false });
    expect(row(conflicted, 'isGraded').candidateValue).toContain('Conflicted');
    expect(row(conflicted, 'isGraded').titleDerivedStatus).toBe('unknown');
  });

  it('CIB evidence stays separate from sealed and missing numeric grade', () => {
    const target = gameTarget({ completeInBox: 'Yes', sealed: 'No' });
    const rows = buildMetadataFieldComparisons(target, { title: 'The Legend of Zelda NES CIB' });
    expect(row(rows, 'completeInBox')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Yes (inferred from title)', titleDerivedStatus: 'match' });
    for (const key of ['sealed', 'grade']) {
      expect(row(rows, key)).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: 'Unknown', titleDerivedStatus: 'unknown' });
    }
  });

  it('scores a matching Board Game title year while preserving the actual piece-count witness', () => {
    const target = buildVisualTargetMetadata({ title: 'Puzzle', category: 'vintage_toys', itemType: 'board_game___puzzle',
      fullItemDetails: { gamePuzzleName: 'Puzzle', numberOfPieces: '100', year: '2000' } });
    const candidate = { title: 'Puzzle 100 pieces 2000' };
    const score = vintageToyVisualScore(candidate, target);
    const rows = buildMetadataFieldComparisons(target, { ...candidate, metadataScoreAwards: score.awards });
    expect(row(rows, 'year')).toMatchObject({ candidateValue: 'Unknown', titleDerivedValue: '2000',
      status: 'match', titleDerivedStatus: 'match', rankingContribution: { matched: true, awardedPoints: 5, titleDerived: true, structured: false } });
    const pieces = row(rows, 'numberOfPieces');
    expect(pieces.rankingContribution?.matched).toBe(true);
    expect(visible(cells(pieces)[4])).toBe('100');
    expect(score.awards.filter(award => award.field === 'year')).toEqual([expect.objectContaining({ awardedPoints: 5, source: 'title', evidence: [{ field: 'year', source: 'title', path: 'title', value: '2000' }] })]);
    expect(invokeLLM).not.toHaveBeenCalled();
  });

  it('never manufactures selected evidence from legacy reasons, hints or a non-award', () => {
    expect(metadataSelectedScoringEvidence({ matched: true, titleDerived: true, reasons: ['title'], awardedPoints: 30 })).toEqual([]);
    expect(metadataSelectedScoringEvidence({ matched: false, awards: [{ field: 'title', source: 'title', awardedPoints: 30,
      evidence: [{ field: 'title', source: 'title', value: screenshotTitle }] }] })).toEqual([]);
    expect(metadataSelectedScoringEvidence({ matched: true, awards: [{ field: 'sealed', source: 'title', awardedPoints: 10,
      evidence: [{ field: 'sealed', source: 'title', value: 'Used' }] }] })).toEqual([
      { awardField: 'sealed', source: 'title', awardedPoints: 10, evidence: [{ field: 'sealed', source: 'title', value: 'Used' }] },
    ]);
  });
});
