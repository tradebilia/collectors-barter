import { describe, expect, it } from 'vitest';
import { assessSportsCardGrade, parseSportsCardGradeFromTitle, readSportsCardGradeObservationsFromTitle } from './testAiGradeComparison';

describe('Sports Cards grade sentence punctuation and independent subjects', () => {
  it.each([
    'The offered card is graded PSA 8.',
    'Physical card grade PSA 8. The autograph is authenticated separately.',
    'PSA NM 7.',
  ])('reads a terminal sentence period as punctuation: %s', title => {
    const assessment = assessSportsCardGrade({ title });
    expect(assessment.state).toBe('known');
    expect(assessment.comparable?.numeric).toBe(title.includes('NM 7') ? '7' : '8');
    expect(assessment.observations.every(observation => observation.subject === 'card')).toBe(true);
  });

  it.each(['PSA 7..', 'PSA 7.unknown', 'PSA 7.00.42', 'PSA 7++'])('does not select a numeric prefix from malformed continuation: %s', title => {
    expect(assessSportsCardGrade({ title }).state).toBe('unknown');
    expect(parseSportsCardGradeFromTitle(title)).toBeNull();
  });

  it('retains two genuinely opposing physical-grade statements ending in periods', () => {
    const title = 'PSA 7. The offered card is graded PSA 8.';
    const observations = readSportsCardGradeObservationsFromTitle(title);
    expect(observations.map(observation => observation.comparable?.numeric)).toEqual(['7', '8']);
    expect(assessSportsCardGrade({ title }).state).toBe('conflicted');
  });

  it('does not turn a sentence-ending autograph grade into physical card grade', () => {
    const assessment = assessSportsCardGrade({ title: 'Rickey Henderson signed card PSA/DNA GEM MT 10.' });
    expect(assessment.observations).toEqual(expect.arrayContaining([expect.objectContaining({ subject: 'autograph' })]));
    expect(assessment.comparable).toBeNull();
    expect(assessment.state).toBe('unknown');
  });

  it('keeps independent physical and autograph grades distinct', () => {
    const assessment = assessSportsCardGrade({ title: 'PSA 7. Autograph grade PSA/DNA GEM MT 10.' });
    expect(assessment.state).toBe('known');
    expect(assessment.comparable?.numeric).toBe('7');
    expect(assessment.observations.some(observation => observation.subject === 'autograph')).toBe(true);
  });

  it('preserves exact decimal and plus grades instead of rounding', () => {
    expect(assessSportsCardGrade({ title: 'PSA 7.5000000000000001.' }).comparable?.numeric).toBe('7.5000000000000001');
    expect(assessSportsCardGrade({ title: 'PSA 7+.' }).comparable?.plus).toBe(true);
  });
});
