import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assessSportsCardGrade, compareComparableGrades, findStructuredGradeConflict,
  parseComparableGrade, parseSourceGradeFromTitle, parseSportsCardGradeFromTitle,
  readSourceGradeClaimsFromTitle,
} from './testAiGradeComparison';

const manifest = JSON.parse(readFileSync('/home/ubuntu/sports-card-audit-fixes-2026-12-16/tests/confirmed-occurrences.json', 'utf8'));
const exact: any[] = manifest.records.filter((row: any) => row.primaryRootCauseId === 'G');
const sports = { category: 'sports_cards', allowBareNumeric: true };
beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('Unexpected external network call'); }));
afterAll(() => vi.unstubAllGlobals());

function freeze(value: any): any {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

describe('title-evidence exact physical grade occurrences (not route approval)', () => {
  it('retains ten distinct source-bound original fixtures and actual targets', () => {
    expect(exact).toHaveLength(10);
    expect(new Set(exact.map((row: any) => row.occurrenceKey)).size).toBe(10);
    expect(exact.every((row: any) => row.evidenceRef && row.target.category === 'sports_cards')).toBe(true);
  });
  it.each(exact)('$fixtureId uses only its original title and actual normalized target', row => {
    const original = JSON.stringify(row);
    freeze(row);
    const assessment = assessSportsCardGrade({ title: row.candidate.title });
    if (/^SC-18[0-5]$|^SC-17[89]$/.test(row.fixtureId)) {
      expect(row.target.grade).toBe('7.00');
      expect(assessment.state).toBe('known');
      expect(assessment.comparable?.numeric).toBe('7');
      expect(assessment.witness?.sourceChannel).toBe('title');
      expect(assessment.witness?.descriptiveLabel).toBe('NM');
      expect(compareComparableGrades(row.target.grade, assessment.comparable, sports)).toBe('match');
      expect(parseSportsCardGradeFromTitle(row.candidate.title)).toBe('7');
    } else {
      expect(assessment.state).toBe('unknown');
      expect(assessment.comparable).toBeNull();
      expect(parseSportsCardGradeFromTitle(row.candidate.title)).toBeNull();
      expect(parseSourceGradeFromTitle(row.candidate.title, sports)).toBeNull();
      if (row.fixtureId === 'OS-011') {
        expect(assessment.observations).toEqual([expect.objectContaining({ subject: 'autograph', grade: 'GEM MT 10' })]);
        const provider = row.candidate.providerFacts[0].fields;
        expect(provider.grade).toBeNull();
        expect(provider.lot_grade).toBeNull();
        expect(assessSportsCardGrade({ title: row.candidate.title, raw: provider }).comparable).toBeNull();
      } else expect(row.candidate.title).toContain('(f5)');
    }
    expect(JSON.stringify(row)).toBe(original);
  });
});

// Each case is independent candidate evidence; no target value chooses a claim.
const controls: Array<[string, string, string]> = [
  ['PSA 5', '5', 'different'], ['PSA 6', '6', 'different'], ['PSA 8', '8', 'different'], ['PSA 9', '9', 'different'],
  ['PSA 7.5', '7.5', 'different'], ['PSA 7.50', '7.5', 'different'], ['PSA 7.5000000000000001', '7.5000000000000001', 'different'],
  ['PSA 7+', '7', 'different'], ['PSA 7 MC', '7', 'unknown'], ['PSA 7 OC', '7', 'unknown'],
  ['PSA NM 7', '7', 'match'], ['PSA NM7', '7', 'match'], ['PSA -NM 7', '7', 'match'], ['PSA 7 NM', '7', 'match'],
  ['PSA F 5', '5', 'different'], ['Grade 5', '5', 'different'], ['PSA NM 8', '8', 'different'],
];
describe('title-evidence grade controls', () => {
  it.each(controls)('keeps exact numerical/qualifier semantics: %s', (title, numeric, comparison) => {
    const claims = readSourceGradeClaimsFromTitle(title, sports);
    expect(claims[0]?.comparable.numeric).toBe(numeric);
    expect(compareComparableGrades('7', claims[0]?.comparable, sports)).toBe(comparison);
  });
  it.each(['Card (f5)', 'PSA/DNA GEM MT 10', 'PSA/DNA 10 Auto', 'Autograph Grade 10', 'Signature grade 10', 'PSA AUTO 10', 'PSA 10 Auto', 'Not PSA 7', 'PSA ready 7', 'PSA style 7', 'Card 1989', 'PSA10XYZ', 'PSA10++'])('keeps physical grade unknown: %s', title => {
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
  });
  it.each(['PSA 7 / PSA/DNA GEM MT 10', 'PSA/DNA GEM MT 10 / PSA 7', 'PSA 7 / Autograph Grade 10'])('keeps independent physical and autograph subjects: %s', title => {
    const result = assessSportsCardGrade({ title });
    expect(result.state).toBe('known');
    expect(result.comparable?.numeric).toBe('7');
    expect(result.observations.map(observation => observation.subject).sort()).toEqual(['autograph', 'card']);
  });
  it.each(['PSA 7 / PSA 8', 'PSA 7 MC / PSA 7 OC', 'PSA 7+ / PSA 7', 'PSA 7.5 / PSA 7.5000000000000001'])('does not choose among genuine physical conflicts: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('conflicted');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
  });
  it.each(['PSA 7 (XYZ)', 'PSA 7 / PSA 7 OC', 'PSA NM 8', 'PSA 7 qualifier unknown', 'PSA 7-XYZ', 'PSA 7 (OC XYZ)'])('does not confirm incomplete/inconsistent grade labels: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('unknown');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
  });
  it.each(['PSA 7 / PSA 8XYZ', 'PSA 7 / Grade unknown', 'Autograph and card Grade 10', 'PSA 7 but ungraded'])('does not select a neighboring readable grade over unresolved evidence: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('unknown');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
    expect(parseSourceGradeFromTitle(title, sports)).toBeNull();
  });
  it('preserves opposing physical original aliases and paths including arrays and specialist lot_grade', () => {
    const candidate = freeze({ title: 'PSA/DNA GEM MT 10', grade: '7', details: { numericGrade: ['7', '8'], finalGrade: '7' }, raw: { lot_grade: '9', autograph_grade: 10 } });
    const original = JSON.stringify(candidate);
    const result = assessSportsCardGrade(candidate);
    expect(result.state).toBe('conflicted');
    expect(result.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ physicalPath: 'details.numericGrade[1]', grade: '8', subject: 'card' }),
      expect.objectContaining({ physicalPath: 'raw.lot_grade', grade: '9', subject: 'card' }),
      expect.objectContaining({ physicalPath: 'raw.autograph_grade', grade: '10', subject: 'autograph' }),
    ]));
    expect(findStructuredGradeConflict('7', candidate, sports)).toBe('8');
    expect(JSON.stringify(candidate)).toBe(original);
  });
  it('does not erase structured grade 8 or 5 beside f5/autograph-only titles', () => {
    expect(assessSportsCardGrade({ title: 'PSA/DNA GEM MT 10', grade: 8 }).comparable?.numeric).toBe('8');
    expect(assessSportsCardGrade({ title: 'Card (f5)', grade: 5 }).comparable?.numeric).toBe('5');
    expect(assessSportsCardGrade({ autographGrade: 10 }).comparable).toBeNull();
  });
  it('handles named aspects, JSON wrappers, meaningful malformed grades and bounded arrays conservatively', () => {
    expect(assessSportsCardGrade({ details: JSON.stringify({ localizedAspects: [{ name: 'Grade', value: ['7', '8'] }] }) }).state).toBe('conflicted');
    expect(assessSportsCardGrade({ grade: '7', details: { grade: 'Unreadable suffix XYZ' } }).state).toBe('unknown');
    expect(assessSportsCardGrade({ grade: { value: 8 } }).state).toBe('unknown');
    expect(assessSportsCardGrade({ grade: Array(257).fill('7') }).state).toBe('unknown');
    expect(assessSportsCardGrade({ title: 'x'.repeat(20001) + ' PSA 7' }).state).toBe('unknown');
  });
  it('uses PSA descriptions only in an actual PSA card context', () => {
    expect(compareComparableGrades('7', 'NM 7', { ...sports, grader: 'PSA' })).toBe('match');
    expect(compareComparableGrades('7', 'NM 7', sports)).toBe('unknown');
    expect(compareComparableGrades('7', 'NM 7', { ...sports, grader: 'SGC' })).toBe('unknown');
    expect(assessSportsCardGrade({ grade: 'NM 7', gradingCompany: ['PSA', 'SGC'] }).comparable?.designation).toBe('NM');
  });
  it('retains unrelated-category coin/toy/stamp/video-game and categoryless behavior', () => {
    expect(parseSourceGradeFromTitle('Card (f5)')?.comparable.designation).toBe('F');
    expect(parseSourceGradeFromTitle('AFA NM 80', { category: 'vintage_toys' })?.comparable.designation).toBe('NM');
    expect(compareComparableGrades('MS65', 'PF65', { category: 'coins', allowBareNumeric: true })).toBe('different');
    expect(compareComparableGrades('9.8-A+', '9.8-A++', { category: 'video_games', allowBareNumeric: true })).toBe('match');
    expect(parseComparableGrade('PSA NM 7', sports)?.designation).toBeNull();
    expect(parseComparableGrade('NM7', { category: 'stamps', allowBareNumeric: true })?.designation).toBe('NM');
  });
});
