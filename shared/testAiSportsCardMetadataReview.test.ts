import { describe, expect, it } from 'vitest';
import { assessSportsCardMetadataField } from './testAiSportsCardMetadata';

const playerTarget = { player: 'Rickey Henderson' };
const assessPlayer = (candidate: unknown) => assessSportsCardMetadataField({ field: 'player', target: playerTarget, candidate, category: 'sports_cards' });

describe('CORE-1 original athlete alias review', () => {
  for (const alias of ['playerName', 'athleteName', 'Player/Athlete']) {
    it.each([
      [alias, { [alias]: 'Nolan Ryan' }],
      [`itemDetails.${alias}`, { itemDetails: { [alias]: 'Nolan Ryan' } }],
      ['localizedAspects[0].value', { localizedAspects: [{ name: alias, value: 'Nolan Ryan' }] }],
      [`raw.details.${alias}`, { raw: { details: { [alias]: 'Nolan Ryan' } } }],
    ])(`retains opposing ${alias} at %s`, (path, original) => {
      const candidate = { title: '1980 Topps Rickey Henderson #482 PSA 7', ...original };
      const before = JSON.stringify(candidate);
      const result = assessPlayer(candidate);
      expect(result.status).toBe('different');
      expect(result.candidateObservations).toEqual(expect.arrayContaining([expect.objectContaining({ raw: 'Nolan Ryan', physicalPath: path })]));
      expect(JSON.stringify(candidate)).toBe(before);
    });
    it(`accepts explicit matching ${alias} without erasing an opposing original`, () => {
      expect(assessPlayer({ [alias]: 'Rickey Henderson' }).status).toBe('match');
      expect(assessPlayer({ [alias]: 'Rickey Henderson', details: { player: 'Nolan Ryan' } }).status).toBe('different');
    });
  }
  it.each(['Unknown', 'N/A', 'See details', 'Other'])('keeps placeholder %s unknown', value => {
    expect(assessPlayer({ athleteName: value }).status).toBe('unknown');
  });
  it('does not turn mixed player descriptors into positive named identity', () => {
    expect(assessPlayer({ playerName: 'Rickey Henderson Rookie' }).status).toBe('unknown');
    expect(assessPlayer({ playerName: 'Nolan Ryan Rookie' }).status).toBe('different');
  });
});

describe('CORE-2 original title sport review', () => {
  const assess = (candidate: unknown, target: unknown = { sport: 'Hockey' }) => assessSportsCardMetadataField({ field: 'sport', target, candidate, category: 'sports_cards' });
  it.each(['1980 Topps Field Hockey Complete Set', '1980 Topps Hockey Basketball Complete Set', '1980 Topps NHL NBA Complete Set'])('retains every independent title sport: %s', title => {
    const result = assess({ title });
    expect(result.status).toBe('different');
    expect(result.candidateObservations.some(o => o.sourceChannel === 'title')).toBe(true);
    if (title.includes('Field Hockey')) expect(result.candidateObservations.flatMap(o => o.entities)).toEqual(['Field Hockey']);
    else expect(new Set(result.candidateObservations.flatMap(o => o.entities)).size).toBe(2);
  });
  it.each(['1980 Topps Hockey Complete Set', '1980 Topps Ice Hockey NHL Complete Set', '1980 Topps National Hockey League Complete Set'])('accepts known whole-title Hockey evidence %s', title => {
    expect(assess({ title }).status).toBe('match');
  });
  it.each(['1980 Topps Mystery Sport Complete Set', '1980 Topps not Hockey Complete Set', 'Hockey? Complete Set', 'Hockey '.repeat(4000)])('does not establish title sport from unknown/unsafe/bounded-out text', title => {
    expect(assess({ title }).status).toBe('unknown');
  });
  it('retains known opposing structured aliases and does not rescue meaningful unknown evidence', () => {
    expect(assess({ sport: ['Hockey', 'Basketball'], title: 'Hockey Complete Set' }).status).toBe('different');
    expect(assess({ sport: 'Mystery', title: 'Hockey Complete Set' }).status).toBe('unknown');
    expect(assess({ sport: 'Unknown', title: 'Hockey Complete Set' }).status).toBe('match');
  });
});
