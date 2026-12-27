import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('CARD_NAME_FORBIDS_MODEL'); } }));
vi.mock('./db', () => { throw new Error('CARD_NAME_FORBIDS_DATABASE'); });
import { buildVisualTargetMetadata, pokemonVisualScore, buildMetadataFieldComparisons,
  buildDeclaredIdentityReviews, withMetadataFieldComparisons, type VisualSourceCandidate } from './testAiVisualSourceFilter';
import { comparePokemonMetadataField } from '../shared/testAiPokemonSemanticIdentity';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

const reportedTitle = 'Charizard VMAX SV107/SV122 Sword & Shield Ultra Rare Holo English 2021 330HP';
const targetDetails = { cardName: 'Charizard', setName: 'Shining Fates Shiny Vault', cardNumber: 'SV107',
  language: 'English', finish: 'Holo', cardType: 'VMAX', rarity: 'Holo Rare', editionEra: 'Sword & Shield',
  year: '2021', isGraded: 'no', quantity: '1', condition: 'mint' };
const target = (patch: Record<string, unknown> = {}) => buildVisualTargetMetadata({ title: 'Charizard',
  category: 'pokemon', itemType: 'single_card', fullItemDetails: { ...targetDetails, ...patch } });
const points = (score: ReturnType<typeof pokemonVisualScore>, field: string) => score.awards
  .filter(award => award.field === field).reduce((sum, award) => sum + award.awardedPoints, 0);
function assessed(candidate: VisualSourceCandidate, metadata = target()) {
  const original = JSON.stringify(candidate);
  const score = pokemonVisualScore(candidate, metadata);
  const row = buildMetadataFieldComparisons(metadata, { ...candidate, metadataScoreAwards: score.awards })
    .find(value => value.fieldKey === 'cardName')!;
  expect(JSON.stringify(candidate)).toBe(original);
  return { score, row };
}
function expectTitleMatch(candidate: VisualSourceCandidate, metadata = target()) {
  const { score, row } = assessed(candidate, metadata);
  expect(points(score, 'cardName')).toBe(20);
  expect(score.awards.filter(award => award.field === 'cardName')).toHaveLength(1);
  expect(row.status).toBe('match');
  expect(row.titleDerivedStatus).toBe('match');
  expect(row.rankingContribution?.awardedPoints).toBe(20);
  expect(row.rankingContribution?.titleDerived).toBe(true);
  expect(row.rankingContribution?.structured).toBe(false);
  const witness = score.awards.find(award => award.field === 'cardName')!.evidence![0];
  expect(witness.source).toBe('title');
  expect(witness.value).not.toBe(candidate.title);
  expect(row.titleDerivedValue).toBe(`${witness.value} (detected in title)`);
  expect(row.rankingContribution?.scoringEvidence?.[0].evidence).toEqual([witness]);
  return { score, row };
}

beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('CARD_NAME_FORBIDS_NETWORK'); }));
afterAll(() => vi.unstubAllGlobals());

describe('reported Pokémon Card Name: one independent witness, existing twenty points', () => {
  it('repairs the exact fifty-point screenshot to seventy, Match/highlight and no invented visual Match', () => {
    const candidate = { title: reportedTitle, cardName: 'Unknown', visualReviewStatus: 'not_reviewed',
      visualRequirement: 'required', valuationEligible: false };
    const { score, row } = expectTitleMatch(candidate);
    expect(score.score).toBe(70);
    expect(row.candidateValue).toBe('Unknown');
    expect(points(score, 'rarity')).toBe(0);
    expect(points(score, 'finish')).toBe(10);
    expect(buildDeclaredIdentityReviews([candidate], target())).toEqual([]);
    expect(candidateFinalDecision(withMetadataFieldComparisons(target(), candidate)).label).not.toMatch(/^MATCH CONFIRMED/);
  });
  it.each([undefined, 'Unknown', 'N/A', 'Not provided', 'Other', ''])('accepts independent title evidence with provider name %j', cardName => {
    const candidate = { title: reportedTitle, ...(cardName === undefined ? {} : { cardName }) };
    expect(expectTitleMatch(candidate).score.score).toBe(70);
  });
  it.each([
    reportedTitle.replace(' Ultra Rare', ''), reportedTitle.replace(' 330HP', ''),
    reportedTitle.replace(' Ultra Rare', '').replace(' 330HP', ''),
  ])('does not require jointly deleting rarity and HP: %s', title => {
    expect(expectTitleMatch({ title }).score.score).toBe(70);
  });
  it('prefers an agreeing original supported name and never pays structured plus title twice', () => {
    const candidate = { title: reportedTitle, cardName: 'Charizard VMAX',
      itemSpecifics: [{ name: 'Character', value: 'Charizard', values: ['Charizard VMAX'] }] };
    const { score, row } = assessed(candidate);
    expect(score.score).toBe(70);
    expect(points(score, 'cardName')).toBe(20);
    expect(score.awards.filter(award => award.field === 'cardName')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'cardName')?.source).toBe('structured');
    expect(row.status).toBe('match');
    expect(row.rankingContribution?.structured).toBe(true);
    expect(row.rankingContribution?.titleDerived).toBe(false);
  });
  it('does not require any affirmative title when a supported original independently matches', () => {
    const { score, row } = assessed({ title: 'Pokémon card', cardName: 'Charizard' });
    expect(points(score, 'cardName')).toBe(20); expect(row.status).toBe('match');
  });
  it.each(['330HP', '330 HP', 'HP330', 'HP 330'])('strips only the bounded HP descriptor %s', hp => {
    expect(expectTitleMatch({ title: reportedTitle.replace('330HP', hp) }).score.score).toBe(70);
  });
  it.each(['Ultra Rare', 'Holo Rare', 'Secret Rare', 'Rainbow Rare', 'Illustration Rare',
    'Special Illustration Rare', 'Double Rare', 'Hyper Rare', 'Shiny Rare', 'Shiny Ultra Rare',
    'Rare', 'Common', 'Uncommon', 'Rare Holo'])('separates recognized rarity %s without extra rarity or finish points', rarity => {
    const title = reportedTitle.replace('Ultra Rare', rarity);
    const { score } = expectTitleMatch({ title });
    const supportedOriginal = assessed({ title, cardName: 'Charizard' }).score;
    // Complete Holo Rare / Rare Holo declarations share the existing five points.
    // Rainbow artwork alone does not oppose a target declaring only Holo foil;
    // the complete title retains Holo under the approved follow-up field repair.
    expect(points(score, 'rarity')).toBe(points(supportedOriginal, 'rarity'));
    expect(points(score, 'finish')).toBe(points(supportedOriginal, 'finish'));
    expect(points(score, 'rarity')).toBe(['Rare', 'Holo Rare', 'Rare Holo'].includes(rarity) ? 5 : 0);
    expect(points(score, 'finish')).toBe(10);
  });
  it.each(['Ultra Necrozma', 'Rare Candy', 'Mr. Mime', 'Great Tusk', 'Magikarp & Wailord', "Farfetch'd", 'Porygon2'])
    ('does not take actual name words from %s', cardName => {
      const metadata = target({ cardName });
      expectTitleMatch({ title: reportedTitle.replace('Charizard', cardName) }, metadata);
    });
  it('does not pay duplicate transported copies of the same validated witness twice', () => {
    const candidate = { title: reportedTitle, cardName: 'Unknown' };
    const score = pokemonVisualScore(candidate, target());
    const nameAward = score.awards.find(award => award.field === 'cardName')!;
    const row = buildMetadataFieldComparisons(target(), { ...candidate,
      metadataScoreAwards: [...score.awards, structuredClone(nameAward)] }).find(row => row.fieldKey === 'cardName')!;
    expect(row.status).toBe('match'); expect(row.rankingContribution?.awardedPoints).toBe(20);
    expect(row.rankingContribution?.awards).toHaveLength(1);
  });
  it('retains mechanics in the independently parsed name comparison', () => {
    const title = reportedTitle.replace('VMAX', 'GX');
    expect(comparePokemonMetadataField('cardName', 'Charizard VMAX', title, { candidateTitle: title })).toBe('conflict');
    expect(points(assessed({ title }, target({ cardName: 'Charizard VMAX' })).score, 'cardName')).toBe(0);
  });
});

describe('Card Name original opposition and unsafe independent title evidence', () => {
  it.each(['cardName', 'pokemonName', 'character', 'characterName', 'CARD_NAME', 'customCardName'])
    ('retains opposing original alias %s instead of rescuing with the title', alias => {
      const { score, row } = assessed({ title: reportedTitle, fullItemDetails: { [alias]: 'Blastoise' } });
      expect(points(score, 'cardName')).toBe(0); expect(row.status).toBe('different');
    });
  it.each([
    { title: reportedTitle, cardName: 'Blastoise' },
    { title: reportedTitle.replace('Charizard', 'Blastoise'), cardName: 'Charizard' },
    { title: reportedTitle.replace('Charizard', 'Blastoise Charizard') },
    { title: reportedTitle.replace('Charizard', 'Mega Charizard X') },
    { title: reportedTitle, cardName: 'Blastoise Charizard' },
  ])('does not override independent wrong-name evidence even with a Charizard substring: %j', candidate => {
    const { score, row } = assessed(candidate);
    expect(points(score, 'cardName')).toBe(0); expect(row.status).toBe('different');
    expect(row.rankingContribution?.matched).toBe(false);
    expect(row.rankingContribution?.structured).toBe(false);
    expect(row.rankingContribution?.titleDerived).toBe(false);
  });
  for (const names of [['Charizard', 'Blastoise'], ['Blastoise', 'Charizard']]) {
    for (const channel of ['value', 'values', 'propertyValue']) {
      it(`keeps opposing originals in ${names.join('/')} order and nested ${channel} carrier`, () => {
        const named = { name: 'Character', [channel]: channel === 'values' ? names : names[0],
          details: { cardName: names[1] } };
        const candidate = { title: reportedTitle, itemSpecifics: [named] };
        const { score, row } = assessed(candidate);
        expect(points(score, 'cardName')).toBe(0); expect(row.status).toBe('different');
        expect(row.rankingContribution?.matched).toBe(false);
        expect(row.scoreExplanation).toContain('itemSpecifics[0]');
      });
    }
    it(`keeps opposing target originals in ${names.join('/')} order`, () => {
      const metadata = target({ cardName: names[0], localizedAspects: [{ name: 'Character', value: names[1] }] });
      const { score, row } = assessed({ title: reportedTitle, cardName: 'Charizard' }, metadata);
      expect(points(score, 'cardName')).toBe(0); expect(row.status).toBe('different');
    });
  }
  it.each(['NOT ', 'no ', 'without ', 'maybe ', 'possibly ', 'reference ', 'proxy ', 'replica ',
    'style ', 'inspired ', 'lot of 2 ', 'bundle ', 'collection ', 'choose ', 'pick '])
    ('does not use the display token as evidence in %s wording', prefix => {
      const { score, row } = assessed({ title: prefix + reportedTitle, cardName: 'Unknown' });
      expect(points(score, 'cardName')).toBe(0); expect(row.status).not.toBe('match');
      expect(row.titleDerivedStatus).not.toBe('match'); expect(row.titleDerivedValue).toBe('Unknown');
      expect(row.rankingContribution?.titleDerived).toBe(false);
    });
  it.each(['Charizard incredible deal', 'Charizard ultra powerful rare', 'Charizard super cool',
    'Blastoise similar to Charizard', 'Charizard or Blastoise', 'Charizard and Blastoise',
    'Charizard / Blastoise', 'Charizard 330HPish', 'Charizard 1330HP', 'Charizard -330HP',
    'Charizard 330.5HP', 'Charizard HP3300', 'Charizard 330 HP 340 HP',
    'Charizard SV107/SV122 SV108/SV122', 'Unknown', 'Other', '', 'Pokémon card', 'x'.repeat(4097)])
    ('leaves unrelated, residual, malformed, multiple or bounded-out evidence unawarded: %s', title => {
      const { score, row } = assessed({ title, cardName: 'Unknown' });
      expect(points(score, 'cardName')).toBe(0); expect(row.status).not.toBe('match');
      expect(row.rankingContribution?.matched).toBe(false);
    });
  it('does not read display rows, transported awards or arbitrary objects as original name evidence', () => {
    const candidate = { title: 'Unknown', arbitrary: { cardName: 'Charizard' },
      metadataFieldComparisons: [{ fieldKey: 'cardName', targetField: 'Card Name', targetValue: 'Charizard',
        candidateField: 'Card Name', candidateValue: 'Charizard', status: 'match' as const,
        titleDerivedField: 'Card Name', titleDerivedValue: 'Charizard', titleDerivedStatus: 'match' as const }],
      metadataScoreAwards: [{ field: 'cardName', awardedPoints: 20, source: 'title' as const,
        evidence: [{ field: 'cardName', value: 'Charizard', source: 'title' as const }] }] };
    expect(points(pokemonVisualScore(candidate, target()), 'cardName')).toBe(0);
    const rows = buildMetadataFieldComparisons(target(), candidate);
    expect(rows.find(row => row.fieldKey === 'cardName')?.status).not.toBe('match');
  });
  it('leaves malformed originals unknown and does not permit bounded-out originals to claim agreement', () => {
    expect(points(assessed({ title: 'Unknown', fullItemDetails: '{malformed' }).score, 'cardName')).toBe(0);
    const candidate = { title: reportedTitle, localizedAspects: Array.from({ length: 257 },
      () => ({ name: 'Unrelated aspect', value: 'Unrelated' })) };
    const { score, row } = assessed(candidate);
    expect(points(score, 'cardName')).toBe(0); expect(row.status).toBe('unknown');
  });
  it.each([{ cardType: 'GX' }, { cardNumber: 'SV108/SV122' }, { setName: 'Brilliant Stars' },
    { finish: 'Reverse Holo' }, { language: 'Japanese' }])('keeps independent material restriction %j', patch => {
    const candidate = { title: reportedTitle, fullItemDetails: patch };
    expect(findMaterialMetadataConflicts(target(), candidate).length).toBeGreaterThan(0);
    expect(buildDeclaredIdentityReviews([candidate], target()).length).toBeGreaterThan(0);
  });
});

describe('confirmed closure: unknown promotion is not a competing species', () => {
  it.each(['incredible deal', 'great deal', 'free shipping'])('keeps supported matching metadata with unvalidated %s title prose', prose => {
    const candidate = { title: `${reportedTitle} ${prose}`, cardName: 'Charizard' };
    const { score, row } = assessed(candidate);
    expect(score.score).toBe(70);
    expect(points(score, 'cardName')).toBe(20);
    expect(score.awards.filter(award => award.field === 'cardName')).toHaveLength(1);
    expect(score.awards.find(award => award.field === 'cardName')?.source).toBe('structured');
    expect(row.status).toBe('match');
    expect(row.titleDerivedStatus).toBe('unknown');
    expect(row.rankingContribution?.awardedPoints).toBe(20);
    expect(row.rankingContribution?.structured).toBe(true);
  });
  it.each(['incredible deal', 'great deal', 'free shipping'])('does not turn unvalidated %s title prose into title-only points', prose => {
    const { score, row } = assessed({ title: `${reportedTitle} ${prose}` });
    expect(points(score, 'cardName')).toBe(0);
    expect(row.status).toBe('unknown');
    expect(row.titleDerivedStatus).toBe('unknown');
    expect(row.rankingContribution?.awardedPoints).toBe(0);
  });
  it.each(['incredible deal', 'great deal', 'free shipping'])('retains an opposing original species despite unknown %s prose', prose => {
    const { score, row } = assessed({ title: `${reportedTitle} ${prose}`, cardName: 'Blastoise' });
    expect(points(score, 'cardName')).toBe(0);
    expect(row.status).toBe('different');
  });
  it('retains independently valid clean-title species opposition', () => {
    const { score, row } = assessed({ title: reportedTitle.replace('Charizard', 'Blastoise'), cardName: 'Charizard' });
    expect(points(score, 'cardName')).toBe(0);
    expect(row.status).toBe('different');
  });
  it('preserves the established raw Call of Legends Rayquaza structured-name witness', () => {
    const details = { cardName: 'Rayquaza', cardNumber: 'SL10', cardType: 'Regular', setName: 'Call of Legends',
      editionEra: 'Other', customEditionEra: 'Call of Legends', finish: 'Holo', language: 'English', year: '2011', isGraded: 'No' };
    const metadata = buildVisualTargetMetadata({ title: '2011 Pokemon Call of Legends Rayquaza Holo #SL10 English',
      category: 'pokemon', itemType: 'single_card', fullItemDetails: details });
    const { score, row } = assessed({ title: '2011 Pokemon Call of Legends Rayquaza Holo #SL10 English',
      cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', finish: 'Holo', language: 'English', year: '2011' }, metadata);
    expect(points(score, 'cardName')).toBe(20);
    expect(row.status).toBe('match');
    expect(row.rankingContribution?.awardedPoints).toBe(20);
  });
  it('preserves the existing Regular/Wizards matching original-name ranking fixture', () => {
    const title = 'Charizard Base Set #4/102 English Holo Regular Holo Rare Wizards PSA 10';
    const details = { cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', language: 'English',
      finish: 'Holo', cardType: 'Regular', rarity: 'Holo Rare', editionEra: 'Wizards' };
    const metadata = buildVisualTargetMetadata({ title, category: 'pokemon', itemType: 'single_card',
      grade: '10', certificationCompany: 'PSA', fullItemDetails: details });
    const { score, row } = assessed({ title, fullItemDetails: details, grade: '10', certificationCompany: 'PSA' }, metadata);
    expect(points(score, 'cardName')).toBe(20);
    expect(row.status).toBe('match');
  });
});
