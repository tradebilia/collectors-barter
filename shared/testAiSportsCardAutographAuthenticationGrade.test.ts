import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assessSportsCardGrade, compareComparableGrades, parseComparableGrade,
  parseSourceGradeFromTitle, parseSportsCardGradeFromTitle, readSportsCardGradeObservationsFromTitle,
} from './testAiGradeComparison';
import { determineExplicitGradingState } from './testAiExplicitGradingState';

const exact = '1980 Topps - Rickey Henderson #482 (RC) PSA 7 Auto Authentic';
const sports = { category: 'sports_cards', allowBareNumeric: true };
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('Authentication-grade tests forbid external calls'); }));
afterAll(() => vi.unstubAllGlobals());

// Field mapping: physical Grade -> grade; Is Graded -> isGraded;
// numeric Autograph Grade -> autographGrade. Authentication wording is not a numeric grade.
describe('independent card grade and autograph authentication wording', () => {
  it.each([
    exact, 'PSA 7 Auto Authentic', 'PSA7 AUTO AUTHENTIC', 'PSA 7 Autograph Authentic',
    'PSA 7 Signature Authentic', 'PSA 7 Auto Authenticated', 'PSA 7 Autograph Authenticated',
    'PSA 7 Signature Authentication', 'PSA 7 Auto Authentication',
    'PSA 7 / Auto Authentic', 'PSA 7 - Auto Authentic', 'PSA 7, Auto Authentic',
    'PSA 7; Auto Authentic', 'PSA 7: Auto Authentic', 'PSA 7 (Auto Authentic)',
    'PSA7(Auto Authentic)', 'PSA 7 (Autograph Authenticated)', 'PSA 7 Auto Authentic.',
    'PSA NM 7 Auto Authentic', 'PSA 7 NM Auto Authentic', 'PSA 7.00 Auto Authentic',
    'BGS 7 Auto Authentic', 'SGC 7 Auto Authentic', 'CGC 7 Auto Authentic',
    '1980 Topps PSA 7 Auto Authentic Rickey Henderson #482',
    'PSA 7 Auto Authentic. Rickey Henderson #482',
  ])('retains the independently graded physical card in %s', title => {
    const source = Object.freeze({ title });
    const before = JSON.stringify(source);
    const assessment = assessSportsCardGrade(source);
    expect(assessment.state).toBe('known');
    expect(assessment.comparable?.numeric).toBe('7');
    expect(assessment.observations).toHaveLength(1);
    expect(assessment.observations[0].subject).toBe('card');
    expect(assessment.observations[0].comparable?.qualifierUncertain).toBe(false);
    expect(parseSportsCardGradeFromTitle(title)).toBe('7');
    expect(compareComparableGrades('7.00', parseSourceGradeFromTitle(title, sports)?.comparable, sports)).toBe('match');
    expect(determineExplicitGradingState(source, { category: 'sports_cards', itemType: 'single_card' }).state).toBe('graded');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('keeps the exact original title witness and does not manufacture authentication or autograph-grade facts', () => {
    const source = Object.freeze({ title: exact });
    const rows = readSportsCardGradeObservationsFromTitle(source.title);
    expect(rows).toEqual([expect.objectContaining({ raw: 'PSA 7', grade: '7', grader: 'PSA',
      subject: 'card', sourceChannel: 'title', physicalPath: 'title', start: 40, end: 45 })]);
    for (const row of rows) expect(source.title.slice(row.start, row.end)).toBe(row.raw);
    expect(source).toEqual({ title: exact });
    expect(rows.some(row => row.subject === 'autograph')).toBe(false);
  });

  it.each([
    'PSA 10 Auto', 'PSA 10 Autograph', 'PSA 10 Signature', 'AUTO 10',
    'PSA AUTO 10', 'PSA Autograph 7 Auto Authentic', 'PSA Signature 7 Auto Authentic',
    'AUTO 7 Auto Authentic', 'Autograph Grade 7 Auto Authentic',
    'Auto Grade PSA 7 Auto Authentic', 'PSA/DNA 7 Auto Authentic', 'PSA/DNA AUTO 10',
    'Auto Authentic', 'PSA Auto Authentic', '1980 Topps #482 Auto Authentic',
    'PSA Auto Grade: 7 Auto Authentic', 'PSA Autograph Grade: 7 Auto Authentic',
    'PSA Signature Grade=7 Auto Authentic', 'PSA Auto Grade-7 Auto Authentic',
    'PSA Auto Grade: (7) Auto Authentic', 'PSA AUTOGrade7 Auto Authentic',
    'PSA 7 Auto Authenticity', 'PSA 7 Auto AuthenticXYZ', 'PSA 7 Auto Authentic10',
  ])('never manufactures a physical grade from autograph-only or unrecognized wording: %s', title => {
    expect(assessSportsCardGrade({ title }).state).not.toBe('known');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
  });

  it.each([
    'PSA (7 (Auto Authentic)', 'PSA 7 (Auto Authentic', 'PSA 7 (Auto Authentic XYZ)',
    'PSA 7 (XYZ) Auto Authentic', 'PSA 7-XYZ Auto Authentic',
    'PSA 7 qualifier unknown Auto Authentic', 'PSA 7 (unknown) Auto Authentic',
    'PSA 7 Auto Authentic / Card Grade unknown', 'Not PSA 7 Auto Authentic',
    'PSA 7 Auto Authentic but ungraded', 'PSA7XYZ Auto Authentic',
    'PSA 7 (Auto Authentic) qualifier unknown', 'PSA 7 (Auto Authentic) (unknown)',
    'PSA 7 (Auto Authentic) )', 'PSA 7 (Auto Authentic) (',
    'PSA 7 (Auto Authentic))', 'PSA 7 Auto Authentic / qualifier unknown',
    'PSA 7 Auto Authentic unreadable', 'PSA 7 Auto Authentic - (unknown)',
    'PSA 7 (Auto Authentic). qualifier unknown', 'PSA 7 (Auto Authentic). (unknown)',
    'PSA 7 (Auto Authentic). (', 'PSA 7 (Auto Authentic). )',
    'PSA 7 (Auto Authentic); / qualifier unknown',
    'PSA 7 (Auto Authentic) qualifier N/A', 'PSA 7 Auto Authentic N/A',
    'PSA 7 Auto Authentic qualifier XYZ', 'PSA 7 Auto Authentic OC',
    'PSA 7 Auto Authentic; / unreadable', 'PSA 7 Auto Authentic . / (unknown)',
    'PSA 7 Auto Grade unknown',
  ])('retains malformed, negative and unresolved physical-grade restrictions: %s', title => {
    expect(assessSportsCardGrade({ title }).state).not.toBe('known');
    const parsed = parseSourceGradeFromTitle(title, sports);
    expect(compareComparableGrades('7.00', parsed?.comparable, sports)).not.toBe('match');
  });

  it.each([
    ['PSA 8 Auto Authentic', 'different'], ['PSA 7.5 Auto Authentic', 'different'],
    ['PSA 7.5000000000000001 Auto Authentic', 'different'], ['PSA 7+ Auto Authentic', 'different'],
    ['PSA 7 OC Auto Authentic', 'unknown'], ['PSA 7 (OC) Auto Authentic', 'unknown'],
    ['PSA 7 MC Auto Authentic', 'unknown'],
  ])('keeps exact grade, plus and qualifier semantics: %s', (title, comparison) => {
    const parsed = parseSourceGradeFromTitle(title, sports);
    expect(parsed).not.toBeNull();
    expect(compareComparableGrades('7.00', parsed?.comparable, sports)).toBe(comparison);
  });

  it.each([
    { title: exact, grade: '8', gradingCompany: 'PSA' },
    { title: exact, grade: '7', raw: { numericGrade: '8' } },
    { title: `${exact} / PSA 8` },
  ])('does not erase an independent conflicting physical grade: %j', source => {
    const before = JSON.stringify(source);
    expect(assessSportsCardGrade(source).state).toBe('conflicted');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('retains the original qualitative autograph grade separately from the physical grade', () => {
    const source = Object.freeze({ title: exact, autographGrade: 'Authentic' });
    const assessment = assessSportsCardGrade(source);
    expect(assessment.state).toBe('known');
    expect(assessment.grade).toBe('7');
    expect(assessment.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: 'autograph', sourceChannel: 'structured', grade: 'Authentic', comparable: null }),
    ]));
    expect(source).toEqual({ title: exact, autographGrade: 'Authentic' });
  });

  it.each(['PSA 7 Auto Authentic', 'PSA 7 - Auto Authentic', 'PSA 7 (Auto Authentic)'])('does not relax structured-field grammar for %s', value => {
    const structured = parseComparableGrade(value, sports);
    expect(compareComparableGrades('7.00', structured, sports)).toBe('unknown');
    if (value === 'PSA 7 Auto Authentic') expect(structured).toBeNull();
    else expect(structured?.qualifierUncertain).toBe(true);
  });

  it('does not reinterpret another category or plain numeric grade syntax', () => {
    expect(parseSourceGradeFromTitle(exact, { category: 'coins' })?.grade).toBe('7');
    expect(parseComparableGrade('7 Auto Authentic', sports)).toBeNull();
    expect(parseComparableGrade('7', sports)?.numeric).toBe('7');
  });
});
