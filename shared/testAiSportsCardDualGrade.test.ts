import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assessSportsCardGrade, compareComparableGrades, parseSourceGradeFromTitle,
  parseSportsCardGradeFromTitle, readSportsCardGradeObservationsFromTitle,
} from './testAiGradeComparison';
import { determineExplicitGradingState } from './testAiExplicitGradingState';

const exact = '1980 Topps #482 Rickey Henderson Signed Rookie Card RC NM NR-MINT PSA 7 AUTO 10';
const sports = { category: 'sports_cards', allowBareNumeric: true };
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('Dual-grade unit tests forbid external calls'); }));
afterAll(() => vi.unstubAllGlobals());

describe('separate physical-card and autograph title grades', () => {
  it.each([
    exact, 'PSA 7 AUTO 10', 'PSA 7 AUTO10', 'PSA7 AUTO 10', 'PSA 7 Auto Grade 10',
    'PSA 7 Autograph 10', 'PSA 7 Signature 10', 'PSA 7 / AUTO 10', 'PSA 7 - AUTO 10',
    'PSA 7 (AUTO 10)', 'PSA 7, AUTO 10', 'PSA 7; AUTO 10', 'AUTO 10 PSA 7',
    'PSA NM 7 AUTO 10', 'PSA 7.00 AUTO 10', 'Card Grade 7 AUTO 10',
  ])('keeps the independent card grade in %s', title => {
    const assessment = assessSportsCardGrade({ title });
    expect(assessment.state).toBe('known');
    expect(assessment.comparable?.numeric).toBe('7');
    expect(assessment.observations.filter(row => row.subject === 'card')).toHaveLength(1);
    expect(assessment.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: 'autograph', comparable: expect.objectContaining({ numeric: '10' }) }),
    ]));
    expect(parseSportsCardGradeFromTitle(title)).toBe('7');
    expect(compareComparableGrades('7.00', parseSourceGradeFromTitle(title, sports)?.comparable, sports)).toBe('match');
    expect(determineExplicitGradingState({ title }, { category: 'sports_cards', itemType: 'single_card' }).state).toBe('graded');
  });
  it('retains original spans and does not invent a grader for a standalone autograph claim', () => {
    const rows = readSportsCardGradeObservationsFromTitle(exact);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ raw: 'PSA 7', grade: '7', grader: 'PSA', subject: 'card', sourceChannel: 'title' });
    expect(rows[1]).toMatchObject({ raw: 'AUTO 10', grade: '10', grader: null, subject: 'autograph', sourceChannel: 'title' });
    for (const row of rows) expect(exact.slice(row.start, row.end)).toBe(row.raw);
  });
  it.each(['AUTO 10', 'AUTO10', 'Autograph 10', 'Signature 10', 'PSA AUTO 10', 'PSA/DNA AUTO 10',
    'PSA/DNA GEM MT 10', 'PSA 10 Auto', 'PSA 10 Autograph', 'PSA 10 Signature', 'PSA 10 Auto (1980 Topps)',
    '1980 Topps #482 AUTO 10'])('never promotes autograph-only evidence to physical grade: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('unknown');
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
    expect(determineExplicitGradingState({ title }, { category: 'sports_cards', itemType: 'single_card' }).state).not.toBe('graded');
  });
  it.each([
    ['PSA 8 AUTO 10', '8', 'different'], ['PSA 7.5 AUTO 10', '7.5', 'different'],
    ['PSA 7.5000000000000001 AUTO 10', '7.5000000000000001', 'different'],
    ['PSA 7+ AUTO 10', '7', 'different'], ['PSA 7 OC AUTO 10', '7', 'unknown'],
    ['BGS 7 AUTO 10', '7', 'match'], ['SGC 7 AUTO 10', '7', 'match'],
  ])('keeps exact card-grade semantics for %s', (title, numeric, comparison) => {
    const parsed = parseSourceGradeFromTitle(title, sports);
    expect(parsed?.comparable.numeric).toBe(numeric);
    expect(compareComparableGrades('7.00', parsed?.comparable, sports)).toBe(comparison);
  });
  it.each(['PSA 7 AUTO 10 / PSA 8', 'PSA 7+ AUTO 10 / PSA 7', 'PSA 7 OC AUTO 10 / PSA 7 MC'])('does not erase opposing physical grades: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('conflicted');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
  });
  it.each(['PSA 7 (XYZ) AUTO 10', 'PSA 7-XYZ AUTO 10', 'PSA 7 qualifier unknown AUTO 10',
    'PSA 7 AUTO 10 / Grade unknown', 'Autograph and card Grade 10', 'Not PSA 7 AUTO 10',
    'PSA 7 AUTO 10 but ungraded', 'PSA7XYZ AUTO 10', 'PSA 10 Auto 10th Anniversary',
    'PSA 10 Auto 10XYZ', 'PSA 7 - AUTO 10XYZ'])('keeps uncertain/negative card claims unresolved: %s', title => {
    expect(assessSportsCardGrade({ title }).state).not.toBe('known');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
  });
  it('preserves opposing structured physical claims without changing the source', () => {
    const source = Object.freeze({ title: exact, grade: '8', autographGrade: '10', gradingCompany: 'PSA' });
    const original = JSON.stringify(source);
    const assessment = assessSportsCardGrade(source);
    expect(assessment.state).toBe('conflicted');
    expect(assessment.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: 'card', sourceChannel: 'title', grade: '7' }),
      expect.objectContaining({ subject: 'card', sourceChannel: 'structured', grade: '8' }),
      expect.objectContaining({ subject: 'autograph', sourceChannel: 'structured', grade: '10' }),
    ]));
    expect(JSON.stringify(source)).toBe(original);
  });
  it('retains separate subjects without relaxing explicit unknown grading claims', () => {
    const assessment = assessSportsCardGrade({ title: 'PSA 7 AUTO grade unknown' });
    expect(assessment.state).toBe('unknown');
    expect(assessment.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: 'card', comparable: expect.objectContaining({ numeric: '7' }) }),
      expect.objectContaining({ subject: 'autograph', comparable: null }),
    ]));
  });
});
