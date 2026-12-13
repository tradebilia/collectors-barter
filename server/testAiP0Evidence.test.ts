import { describe, expect, it } from 'vitest';
import { buildP0EvidenceSufficiency, buildTestAiP0Identity, evidenceRoleForSourceKind } from '../shared/testAiP0Evidence';

describe('Test AI P0 evidence contract', () => {
  it('requires category-critical Pokémon identity before market records can be valuation candidates', () => {
    const limited = buildTestAiP0Identity({
      title: 'Charizard', category: 'pokemon', itemType: 'Single Card',
      itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set' }),
    });
    const ready = buildTestAiP0Identity({
      title: 'Charizard', category: 'pokemon', itemType: 'Single Card',
      grade: '9', certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set', cardNumber: '4', variant: 'Shadowless' }),
    });

    expect(limited.readiness).toBe('limited');
    expect(limited.missingCriticalFields).toEqual(['Card #']);
    expect(ready.readiness).toBe('ready');
  });

  it('uses set identity instead of player identity for Sports Card itemType set', () => {
    const factorySet = buildTestAiP0Identity({
      title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
      itemDetails: JSON.stringify({ setName: 'Topps Traded Set', year: '1985', setType: 'Factory Set', cardNumberRange: '1-T through 132-T' }),
    });
    const incompleteSet = buildTestAiP0Identity({
      title: '1985 Topps Traded Factory Set', category: 'sports_cards', itemType: 'set',
      itemDetails: JSON.stringify({ year: '1985', setType: 'Factory Set' }),
    });
    const individualCard = buildTestAiP0Identity({
      title: '1985 Topps Mark McGwire #401', category: 'sports_cards', itemType: 'individual_card',
      itemDetails: JSON.stringify({ year: '1985', manufacturer: 'Topps', cardNumber: '401' }),
    });

    expect(factorySet.readiness).toBe('ready');
    expect(factorySet.missingCriticalFields).toEqual([]);
    expect(factorySet.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'setName', value: 'Topps Traded Set' }),
      expect.objectContaining({ key: 'setType', value: 'Factory Set' }),
      expect.objectContaining({ key: 'cardNumberRange', value: '1-T through 132-T' }),
    ]));
    expect(incompleteSet.readiness).toBe('limited');
    expect(incompleteSet.missingCriticalFields).toEqual(['Set']);
    expect(individualCard.readiness).toBe('limited');
    expect(individualCard.missingCriticalFields).toEqual(['Player']);
  });

  it('keeps raw hinged stamp format identity visible rather than treating a block as a generic stamp', () => {
    const identity = buildTestAiP0Identity({
      title: 'US Scott 572 raw hinged block', category: 'stamps', itemType: 'Stamp Block',
      itemDetails: JSON.stringify({ country: 'United States', scottNumber: '572', issueYear: '1923', hinged: 'Yes' }),
    });

    expect(identity.readiness).toBe('ready');
    expect(identity.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Scott #', value: '572' }),
      expect.objectContaining({ label: 'Hinged', value: 'Yes' }),
    ]));
  });

  it('accepts titled movie memorabilia without a media format and retains supplied poster provenance', () => {
    const identity = buildTestAiP0Identity({
      title: 'Star Wars 1977 Original One Sheet Poster', category: 'movies', itemType: 'Poster',
      itemDetails: JSON.stringify({ title: 'Star Wars', collectibleType: 'Poster', posterFormat: 'One Sheet', posterSize: '27 x 40' }),
    });

    expect(identity.readiness).toBe('ready');
    expect(identity.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Poster format', value: 'One Sheet' }),
      expect.objectContaining({ label: 'Poster size', value: '27 x 40' }),
    ]));
  });

  it('recognizes toy character aliases and subtype fields as P0 identity evidence', () => {
    const identity = buildTestAiP0Identity({
      title: '1984 Kenner Star Wars Luke Skywalker First Release Action Figure', category: 'vintage_toys', itemType: 'Action Figure',
      itemDetails: JSON.stringify({ toyNameCharacter: 'Luke Skywalker', brand: 'Kenner', objectType: 'Action Figure', releaseType: 'First Release' }),
    });

    expect(identity.readiness).toBe('ready');
    expect(identity.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Toy name', value: 'Luke Skywalker' }),
      expect.objectContaining({ label: 'Toy form', value: 'Action Figure' }),
      expect.objectContaining({ label: 'Variant / release', value: 'First Release' }),
    ]));
  });

  it('separates valuation candidates from all contextual evidence roles', () => {
    expect(evidenceRoleForSourceKind('market_completed')).toBe('valuation_candidate');
    expect(evidenceRoleForSourceKind('market_current')).toBe('asking_price_context');
    expect(evidenceRoleForSourceKind('market_historical')).toBe('historical_context');
    expect(evidenceRoleForSourceKind('certification')).toBe('certification_context');
    expect(evidenceRoleForSourceKind('reference')).toBe('reference_context');
  });

  it('requires multiple completed-sale records for a sufficient market-evidence state', () => {
    expect(buildP0EvidenceSufficiency({ completedSaleCount: 0, askingListingCount: 20, historicalRecordCount: 8 }).status).toBe('unavailable');
    expect(buildP0EvidenceSufficiency({ completedSaleCount: 1 }).status).toBe('limited');
    expect(buildP0EvidenceSufficiency({ completedSaleCount: 3 }).status).toBe('sufficient');
  });
});
