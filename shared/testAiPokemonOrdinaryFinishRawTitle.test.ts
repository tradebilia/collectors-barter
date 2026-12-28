import { describe, expect, it } from 'vitest';
import { pokemonFinishTitleIsUnresolved, pokemonFinishTitleValue } from './testAiPokemonTitleFields';

const cards = ['1999 Pokemon Nidoran Male', '2000 Pokemon Chikorita', '1999 Pokemon Oddish'];
describe('Ordinary Pokémon finish with finite physical-state title wrappers', () => {
  it.each(cards.flatMap(card => ['Raw', 'Ungraded'].map(state => ({ card, state }))))(
    'retains complete Normal Finish evidence for $card / $state', ({ card, state }) => {
      const title = `${card} Normal Base Set #55 1st Edition English ${state}`;
      expect(pokemonFinishTitleValue(title)).toBe('Normal');
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
    });
  it.each(['Raw mystery offer', 'Ungraded maybe holo', 'Raw + Charizard', 'Ungraded proxy', 'Raw Normal Holo'])(
    'does not admit arbitrary residual, multi-offer or conflicting title evidence: %s', tail => {
      const title = `1999 Pokemon Nidoran Male Normal Base Set #55 1st Edition English ${tail}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
    });
  it.each(['Raw', 'Ungraded'])('does not manufacture Finish from %s alone', state => {
    expect(pokemonFinishTitleValue(`1999 Pokemon Nidoran Male Base Set #55 1st Edition English ${state}`)).toBeNull();
  });
});
