import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assessSportsCardGrade, compareComparableGrades, parseComparableGrade,
  parseSourceGradeFromTitle, parseSportsCardGradeFromTitle, readSportsCardGradeObservationsFromTitle,
} from './testAiGradeComparison';
import { determineExplicitGradingState } from './testAiExplicitGradingState';

const exact = 'Topps 1980 Topps Rickey Henderson Athletics #482 Signed Auto 10/PSA 7(115013135)';
const sports = { category: 'sports_cards', allowBareNumeric: true };
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('Grade identifier tests forbid external requests'); }));
afterAll(() => vi.unstubAllGlobals());

describe('Sports Card title grade followed by an opaque numeric identifier', () => {
  it.each([
    exact, 'AUTO 10/PSA 7(115013135)', 'PSA7(115013135)', 'PSA NM 7 (115013135)',
    'PSA 7 ( 115013135 )', 'PSA 7(123456)', 'PSA 7(123456789012)',
    'BGS 7(115013135)', 'SGC 7(115013135)', 'PSA 7.00(115013135)',
  ])('retains explicit physical grade 7 without treating the terminal identifier as a qualifier: %s', title => {
    const assessment = assessSportsCardGrade({ title });
    expect(assessment.state).toBe('known');
    expect(assessment.comparable).toMatchObject({ numeric: '7', qualifierUncertain: false, qualifiers: [] });
    expect(parseSportsCardGradeFromTitle(title)).toBe('7');
    expect(compareComparableGrades('7.00', parseSourceGradeFromTitle(title, sports)?.comparable, sports)).toBe('match');
    expect(determineExplicitGradingState({ title }, { category: 'sports_cards', itemType: 'single_card' }).state).toBe('graded');
  });

  it('keeps both subjects, original evidence spans, and source facts without claiming certificate authentication', () => {
    const input = Object.freeze({ title: exact });
    const before = JSON.stringify(input);
    const rows = readSportsCardGradeObservationsFromTitle(input.title);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual([
      expect.objectContaining({ raw: 'Auto 10', grade: '10', subject: 'autograph', grader: null }),
      expect.objectContaining({ raw: 'PSA 7', grade: '7', subject: 'card', grader: 'PSA' }),
    ]);
    for (const row of rows) expect(exact.slice(row.start, row.end)).toBe(row.raw);
    expect(rows.every(row => !row.raw.includes('115013135'))).toBe(true);
    expect(assessSportsCardGrade(input).state).toBe('known');
    expect(input).not.toHaveProperty('certificationNumber');
    expect(input).not.toHaveProperty('autographAuthenticationNumber');
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each([
    'PSA 7(f5)', 'PSA 7(XYZ)', 'PSA 7(?)', 'PSA 7(unknown)', 'PSA 7(8)',
    'PSA 7(1980)', 'PSA 7(12345)', 'PSA 7(1234567890123)', 'PSA 7(115013135X)',
    'PSA 7(115013135', 'PSA 7((115013135))', 'PSA 7(115013135)(OC)',
    'PSA 7(115013135) qualifier unknown', 'PSA 7(115013135) (f5)',
    'PSA 7(115013135) AUTO 10', 'Grade 7(115013135)',
    'PSA (7(115013135)', 'Auto 10/PSA (7(115013135)',
  ])('does not ignore meaningful, malformed, ambiguous, nonterminal or unlabeled parentheses: %s', title => {
    expect(assessSportsCardGrade({ title }).state).not.toBe('known');
    expect(compareComparableGrades('7.00', parseSourceGradeFromTitle(title, sports)?.comparable, sports)).not.toBe('match');
  });

  it.each(['OC', 'MK', 'ST', 'PD'])('retains a genuine %s qualifier before an identifier', qualifier => {
    const parsed = parseSourceGradeFromTitle(`PSA 7 (${qualifier})(115013135)`, sports);
    expect(parsed?.comparable.qualifiers).toContain(qualifier);
    expect(compareComparableGrades('7.00', parsed?.comparable, sports)).not.toBe('match');
  });

  it.each([
    ['PSA 8(115013135)', 'different'], ['PSA 7.5(115013135)', 'different'],
    ['PSA 7+(115013135)', 'different'], ['PSA 7.0000000000000001(115013135)', 'different'],
  ])('does not change numeric/plus semantics for %s', (title, status) => {
    expect(compareComparableGrades('7.00', parseSourceGradeFromTitle(title, sports)?.comparable, sports)).toBe(status);
  });

  it.each(['AUTO 10(115013135)', 'PSA/DNA 10(115013135)', 'PSA 10 Auto(115013135)'])('never promotes autograph-only title %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('unknown');
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
  });

  it('preserves original structured conflicts and explicit negative/unknown claims', () => {
    expect(assessSportsCardGrade({ title: exact, grade: '8' }).state).toBe('conflicted');
    expect(assessSportsCardGrade({ title: exact, grade: '7 (f5)' }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: `Not PSA 7(115013135)` }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: `Ungraded ${exact}` }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: `Grade unknown ${exact}` }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: `PSA 8 / ${exact}` }).state).toBe('conflicted');
  });

  it.each(['PSA 7(115013135)', 'AUTO 10/PSA 7(115013135)'])('keeps the grader-prefixed structured fallback conservative: %s', value => {
    expect(parseSourceGradeFromTitle(value, sports)?.comparable.qualifierUncertain).toBe(false);
    for (const allowBareNumeric of [true, false]) {
      expect(parseComparableGrade(value, { ...sports, allowBareNumeric })?.qualifierUncertain).toBe(true);
      expect(compareComparableGrades('7.00', value, { ...sports, allowBareNumeric })).toBe('unknown');
    }
    expect(assessSportsCardGrade({ grade: value }).state).toBe('unknown');
  });

  it('does not relax other categories, bare/structured grade syntax, or bounded inputs', () => {
    for (const category of ['coins', 'vintage_toys', 'comics', 'video_games']) {
      const parsed = parseSourceGradeFromTitle('PSA 7(115013135)', { category });
      expect(compareComparableGrades('7', parsed?.comparable, { category, allowBareNumeric: true })).not.toBe('match');
    }
    expect(parseComparableGrade('7(115013135)', sports)).toBeNull();
    expect(assessSportsCardGrade({ grade: '7(115013135)' }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: `${'x'.repeat(20000)} ${exact}` }).state).toBe('unknown');
  });
});
