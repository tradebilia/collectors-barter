import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('RELEASE_NAME_FORBIDS_MODEL'); } }));
vi.mock('./db', () => { throw new Error('RELEASE_NAME_FORBIDS_DATABASE'); });
import { canonicalPokemonText, comparePokemonMetadataField, titleCardName } from '../shared/testAiPokemonSemanticIdentity';
import { POKEMON_TITLE_RELEASE_NAMES, withoutPokemonTitleReleaseNames } from '../shared/testAiPokemonReleaseNames';
import { buildVisualTargetMetadata, pokemonVisualScore, buildMetadataFieldComparisons, buildDeclaredIdentityReviews } from './testAiVisualSourceFilter';

beforeAll(() => vi.stubGlobal('fetch', () => { throw new Error('RELEASE_NAME_FORBIDS_NETWORK'); }));
afterAll(() => vi.unstubAllGlobals());

const points = (score: ReturnType<typeof pokemonVisualScore>, field: string) => score.awards
  .filter(award => award.field === field).reduce((sum, award) => sum + award.awardedPoints, 0);
function assess(title: string, cardName: string, setName = 'Shining Fates Shiny Vault', patch: Record<string, unknown> = {}, targetPatch: Record<string, unknown> = {}) {
  const metadata = buildVisualTargetMetadata({ title: cardName, category: 'pokemon', itemType: 'single_card',
    fullItemDetails: { cardName, cardNumber: 'SV107', cardType: 'VMAX', finish: 'Holo', language: 'English', setName, ...targetPatch } });
  const candidate = { title, cardName: 'Unknown', ...patch };
  const original = JSON.stringify(candidate);
  const score = pokemonVisualScore(candidate, metadata);
  const row = buildMetadataFieldComparisons(metadata, { ...candidate, metadataScoreAwards: score.awards })
    .find(value => value.fieldKey === 'cardName')!;
  expect(JSON.stringify(candidate)).toBe(original);
  return { title, parsedName: titleCardName(title), score, row, metadata, candidate };
}
function expectMatch(actual: ReturnType<typeof assess>) {
  expect(points(actual.score, 'cardName')).toBe(20);
  expect(actual.score.awards.filter(award => award.field === 'cardName')).toHaveLength(1);
  expect(actual.row.status).toBe('match');
  expect(actual.row.titleDerivedStatus).toBe('match');
  expect(actual.row.candidateValue).toBe('Unknown');
  expect(actual.row.rankingContribution?.awardedPoints).toBe(20);
  expect(actual.row.rankingContribution?.structured).toBe(false);
  expect(actual.row.rankingContribution?.titleDerived).toBe(true);
  const witness = actual.score.awards.find(award => award.field === 'cardName')!.evidence![0];
  expect(witness.source).toBe('title');
  expect(witness.value).toBe(actual.parsedName);
  expect(actual.row.titleDerivedValue).toBe(`${witness.value} (detected in title)`);
  expect(actual.row.rankingContribution?.scoringEvidence?.[0].evidence).toEqual([witness]);
}

// Synthetic parser fixtures: these name/release combinations are not assertions
// that these particular cards were printed in these releases or at this number.
const nameReleases = [
  ['Charizard', 'Shining Fates Shiny Vault'], ['Blastoise', 'Hidden Fates Shiny Vault'],
  ['Mr. Mime', 'Crown Zenith Galarian Gallery'], ['Great Tusk', 'Paldea Evolved'],
  ['Iron Hands', 'Paradox Rift'], ['Magikarp & Wailord', 'Brilliant Stars Trainer Gallery'],
  ['Reshiram and Zekrom', 'Astral Radiance Trainer Gallery'], ['Porygon2', 'Lost Origin Trainer Gallery'],
  ['Porygon-Z', 'Silver Tempest Trainer Gallery'], ["Farfetch'd", "Champion's Path"],
  ['Ultra Necrozma', 'Ultra Prism'], ['Rare Candy', 'Twilight Masquerade'],
  ['Mysterious Fossil', 'Mysterious Treasures'], ['Double Dragon Energy', 'Dragon Frontiers'],
  ['Dragonite', 'Dragon Majesty'], ['Professor’s Research', 'Temporal Forces'],
  ['Type: Null', 'Hidden Fates'], ['Ho-Oh', 'Shining Legends'],
  ['Tapu Koko', 'Unified Minds'], ['Aether Paradise Conservation Area', 'Cosmic Eclipse'],
] as const;

describe('complete Pokémon release labels remain separate from candidate-owned names', () => {
  it('repairs the independently named full subrelease in the reported title', () => {
    const actual = assess('Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo', 'Charizard');
    if (process.env.POKEMON_RELEASE_EVIDENCE_PHASE) {
      const directory = '/tmp/pokemon-title-fields-repair/name';
      mkdirSync(directory, { recursive: true });
      writeFileSync(`${directory}/${process.env.POKEMON_RELEASE_EVIDENCE_PHASE}-actual.json`, JSON.stringify(actual, null, 2) + '\n');
    }
    expect(actual.parsedName).toBe('charizard vmax full art holo');
    expectMatch(actual);
  });
  it.each(['Full Art Holo', 'Holo Full Art', 'Full Art Reverse Holo', 'Reverse Holo Full Art', 'Full Art Non-Holo', 'Non-Holo Full Art'])
    ('preserves complete mechanic/artwork/foil wording without rewriting %s', finish => {
      const title = `Mr. Mime VMAX SV107/SV122 Hidden Fates Shiny Vault ${finish}`;
      expect(titleCardName(title)).toBe(`mr mime vmax ${canonicalPokemonText(finish)}`);
    });
  it.each(['Shiny Rare', 'Shiny Ultra Rare'])('keeps complete %s rarity separate from a shorter release label', rarity => {
    const actual = assess(`Charizard VMAX SV107/SV122 Shining Fates ${rarity} Holo`, 'Charizard', 'Shining Fates');
    expect(actual.parsedName).toBe('charizard vmax holo');
    expectMatch(actual);
  });
  for (const [name, release] of nameReleases) {
    it.each(['prefix', 'suffix', 'after-number'])('preserves complete ' + name + ' with ' + release + ' in %s position', position => {
      const subject = `${name} VMAX`;
      const title = position === 'prefix' ? `${release}: ${subject} #SV107/SV122 Full Art Holo`
        : position === 'suffix' ? `${subject} [${release}] #SV107/SV122 Full Art Holo`
        : `${subject} #SV107/SV122 ${release} Full Art Holo`;
      const actual = assess(title, name, release);
      expect(actual.parsedName).toBe(`${canonicalPokemonText(name)} vmax full art holo`);
      expectMatch(actual);
    });
  }
  it.each([
    'SHINING FATES: SHINY VAULT', 'shining-fates (shiny-vault)', 'Shining Fates / Shiny Vault',
    'Hidden Fates: Shiny Vault', 'Crown Zenith — Galarian Gallery', 'Brilliant Stars (Trainer Gallery)',
    'Celebrations: Classic Collection', 'Scarlet & Violet', 'FireRed & LeafGreen', 'HeartGold & SoulSilver',
    'Pokémon GO', 'Team Magma vs Team Aqua', 'Legendary Collection', '30th Celebration: Classic Collection',
  ])('handles complete punctuation/case/paired/collection label %s', release => {
    const actual = assess(`Porygon2 VMAX #SV107/SV122 ${release} Full Art Holo`, 'Porygon2', release);
    expect(actual.parsedName).toBe('porygon2 vmax full art holo');
    expectMatch(actual);
  });
  it('keeps an actual full four-word trainer name without taking any target tokens', () => {
    const title = 'Aether Paradise Conservation Area SV107/SV122 Hidden Fates Shiny Vault Holo';
    expect(titleCardName(title)).toBe('aether paradise conservation area holo');
    expect(comparePokemonMetadataField('cardName', 'Aether Paradise Conservation Area', title, { candidateTitle: title })).toBe('match');
  });
  it.each(['Fossil', 'Dragon', 'Deoxys', 'Arceus', 'Jungle', 'Platinum', 'Aquapolis'])
    ('uses number-bound independent %s release without deleting pre-number name words', release => {
      const actual = assess(`Mysterious Fossil VMAX #SV107/SV122 ${release} Full Art Holo`, 'Mysterious Fossil', release);
      expect(actual.parsedName).toBe('mysterious fossil vmax full art holo');
      expectMatch(actual);
    });
  it.each(['Mysterious Fossil', 'Double Dragon Energy', 'Dragon Claw', 'Arceus', 'Deoxys', 'Rare Candy', 'Ultra Necrozma'])
    ('does not strip actual %s name words as release or rarity', name => {
      expect(titleCardName(`${name} #SV107/SV122 Holo`)).toBe(`${canonicalPokemonText(name)} holo`);
    });
  it.each(['Detective Pikachu', 'Dragon Majesty', 'Mega Evolution'])('preserves a whole %s subject that also equals a release label', name => {
    expect(titleCardName(`${name} #SV107/SV122 Holo`)).toBe(`${canonicalPokemonText(name)} holo`);
  });
  it('does not treat an unanchored one-word release as a safely separated prefix', () => {
    const actual = assess('Fossil Mysterious Fossil VMAX #SV107/SV122 Full Art Holo', 'Mysterious Fossil', 'Fossil');
    expect(actual.parsedName).toContain('fossil mysterious fossil');
    expect(points(actual.score, 'cardName')).toBe(0);
  });
  it('keeps known full labels in actual structured names instead of applying title stripping to names', () => {
    expect(comparePokemonMetadataField('cardName', 'Dragon Majesty', 'Dragon Majesty')).toBe('match');
    expect(comparePokemonMetadataField('cardName', 'Dragon Majesty', 'Dragon')).toBe('conflict');
    expect(comparePokemonMetadataField('cardName', 'Mysterious Fossil', 'Mysterious')).toBe('conflict');
  });
  it('retains raw Call of Legends/CardSight-style original subject and provenance', () => {
    const actual = assess('2011 Pokemon Call of Legends Rayquaza Holo #SL10 BGS 7 English', 'Rayquaza', 'Call of Legends',
      { cardName: 'Rayquaza', cardNumber: 'SL10', setName: 'Call of Legends', cardType: 'Regular', finish: 'Holo', language: 'English', year: '2011', grade: '7', certificationCompany: 'BGS' },
      { cardNumber: 'SL10', cardType: 'Regular', year: '2011' });
    expect(actual.parsedName).toBe('rayquaza holo');
    expect(points(actual.score, 'cardName')).toBe(20);
    expect(actual.row.status).toBe('match');
    expect(actual.row.rankingContribution?.structured).toBe(true);
    expect(actual.row.candidateValue).toBe('Rayquaza');
  });
});

describe('release vocabulary is bounded, independent and never erases opposition', () => {
  it('preserves the exact 177-label public snapshot and consumes compound labels whole', () => {
    expect(POKEMON_TITLE_RELEASE_NAMES).toHaveLength(177);
    expect(new Set(POKEMON_TITLE_RELEASE_NAMES).size).toBe(177);
    for (const release of POKEMON_TITLE_RELEASE_NAMES) {
      const text = canonicalPokemonText(release);
      if (text.includes(' ')) expect(withoutPokemonTitleReleaseNames(`${text} porygon2`).text, release).toBe('porygon2');
    }
    expect(withoutPokemonTitleReleaseNames('shining fates shiny vault full art holo', true)).toEqual({ text: 'full art holo', unresolved: false });
  });
  it.each([
    'Shining Fates Shiny', 'Shining Fates Unknown Vault', 'Shining Fates Shiny Vault Unknown Extension',
    'Hidden Fates Mystery Gallery', 'Crown Zenith Galarian', 'Brilliant Stars Trainer',
    'Astral Radiance Mystery Gallery', 'Lost Origin Trainer Gallery Extended',
    'Shining Fates Shiny Vault free shipping', 'Shining Fates Shiny Vault super cool',
  ])('leaves partial/unknown release or residual prose unresolved: %s', label => {
    const actual = assess(`Charizard VMAX SV107/SV122 ${label} Holo`, 'Charizard');
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('unknown');
    expect(actual.row.titleDerivedStatus).toBe('unknown');
  });
  it.each(['Galactic Fables', 'Unrecognized New Release', 'Future Mystery Vault'])('does not remove unsnapshotted release %s', label => {
    expect(withoutPokemonTitleReleaseNames(canonicalPokemonText(label), true)).toEqual({ text: canonicalPokemonText(label), unresolved: false });
    const actual = assess(`Charizard VMAX SV107/SV122 ${label} Holo`, 'Charizard');
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).not.toBe('match');
  });
  it.each(['not', 'no', 'without', 'maybe', 'possibly', 'reference', 'proxy', 'replica', 'style', 'inspired', 'lot', 'bundle', 'collection', 'choose', 'pick'])
    ('retains original negative/reference/multi-offer guard %s', prefix => {
      const actual = assess(`${prefix} Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo`, 'Charizard');
      expect(actual.parsedName).toBeNull();
      expect(points(actual.score, 'cardName')).toBe(0);
      expect(actual.row.status).not.toBe('match');
    });
  it.each([
    'Charizard VMAX SV107/SV122 SV108/SV122 Shining Fates Shiny Vault Holo',
    'Charizard VMAX SV107/SV122 Shining Fates Shiny Vault 330HP 340HP Holo',
    'Charizard VMAX SV107/SV122 Shining Fates Shiny Vault -330HP Holo',
    'Charizard VMAX SV107/SV122 Shining Fates Shiny Vault 330.5HP Holo',
    'Charizard or Blastoise VMAX SV107/SV122 Shining Fates Shiny Vault Holo',
    'x'.repeat(4097),
  ])('retains number/HP/ambiguity/size bounds: %s', title => {
    const actual = assess(title, 'Charizard');
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).not.toBe('match');
  });
  it.each(['Blastoise', 'Mega Charizard X', 'Charizard Blastoise'])('retains independent actual opposing title name %s', name => {
    const actual = assess(`${name} VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo`, 'Charizard');
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('different');
  });
  it.each(['cardName', 'pokemonName', 'character', 'characterName', 'CARD_NAME', 'customCardName'])
    ('cannot rescue opposing original %s with a release-cleaned title', alias => {
      const actual = assess('Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo', 'Charizard', undefined,
        { fullItemDetails: { [alias]: 'Blastoise' } });
      expect(points(actual.score, 'cardName')).toBe(0);
      expect(actual.row.status).toBe('different');
    });
  it('keeps title mechanic opposition inside the cleaned name witness', () => {
    const actual = assess('Charizard GX SV107/SV122 Shining Fates Shiny Vault Full Art Holo', 'Charizard VMAX');
    expect(actual.parsedName).toBe('charizard gx full art holo');
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('different');
  });
  it.each([{ cardType: 'GX' }, { cardNumber: 'SV108/SV122' }, { setName: 'Brilliant Stars' },
    { finish: 'Reverse Holo' }, { language: 'Japanese' }])('preserves material original restrictions %j', patch => {
    const actual = assess('Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo', 'Charizard', undefined, { fullItemDetails: patch });
    expect(buildDeclaredIdentityReviews([actual.candidate], actual.metadata).length).toBeGreaterThan(0);
  });
  it('keeps bounded-out original metadata unknown despite a clean release label', () => {
    const actual = assess('Charizard VMAX SV107/SV122 Shining Fates Shiny Vault Full Art Holo', 'Charizard', undefined,
      { localizedAspects: Array.from({ length: 257 }, () => ({ name: 'Unrelated', value: 'Unrelated' })) });
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('unknown');
  });
  it.each(['incredible deal', 'free shipping'])('does not suppress independently matching metadata with unresolved %s release tail', prose => {
    const actual = assess(`Charizard VMAX SV107/SV122 Shining Fates Shiny Vault ${prose}`, 'Charizard', undefined, { cardName: 'Charizard' });
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(20);
    expect(actual.row.status).toBe('match');
    expect(actual.row.titleDerivedStatus).toBe('unknown');
    expect(actual.row.rankingContribution?.structured).toBe(true);
  });
});

describe('separated quoted offer prose is unresolved rather than a fabricated opposing name', () => {
  it.each(['Mew', 'Pikachu', 'Blastoise', 'Eevee'])('keeps independent original %s without copying the quoted tail', cardName => {
    const title = `${cardName} VMAX SV107/SV122 English Shining Fates Shiny Vault Holo | "Nickname ${cardName}"`;
    const actual = assess(title, cardName, 'Shining Fates Shiny Vault', { cardName });
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(20);
    expect(actual.row.status).toBe('match');
    expect(actual.row.titleDerivedStatus).toBe('unknown');
    expect(actual.row.rankingContribution?.structured).toBe(true);
  });
  it.each(['Mew', 'Pikachu', 'Blastoise', 'Eevee'])('does not fabricate title-only %s from separated quoted prose', cardName => {
    const title = `${cardName} VMAX SV107/SV122 English Shining Fates Shiny Vault Holo | "Nickname ${cardName}"`;
    const actual = assess(title, cardName);
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.titleDerivedStatus).toBe('unknown');
  });
  it('retains a clean independently quoted opposing offered name', () => {
    const actual = assess('"Blastoise" VMAX SV107/SV122 Shining Fates Shiny Vault Holo', 'Pikachu',
      'Shining Fates Shiny Vault', { cardName: 'Pikachu' });
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('different');
  });
});

describe('an unresolved Shiny prefix is not an independently opposing species', () => {
  it.each(['Rayquaza', 'Charizard', 'Blastoise', 'Pikachu'])('preserves supported original %s without inventing title identity', cardName => {
    const title = `2011 Pokemon Call of Legends Shiny ${cardName} Holo #SL10 BGS 7`;
    const actual = assess(title, cardName, 'Call of Legends', { cardName },
      { cardNumber: 'SL10', cardType: 'Regular' });
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(20);
    expect(actual.row.titleDerivedStatus).toBe('unknown');
    expect(actual.row.rankingContribution?.structured).toBe(true);
  });
  it.each(['Rayquaza', 'Charizard', 'Blastoise', 'Pikachu'])('does not strip Shiny into title-only %s points', cardName => {
    const actual = assess(`2011 Pokemon Call of Legends Shiny ${cardName} Holo #SL10 BGS 7`, cardName,
      'Call of Legends', {}, { cardNumber: 'SL10', cardType: 'Regular' });
    expect(actual.parsedName).toBeNull();
    expect(points(actual.score, 'cardName')).toBe(0);
  });
  it('retains an opposing original despite unresolved prefix wording', () => {
    const actual = assess('2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', 'Rayquaza',
      'Call of Legends', { cardName: 'Blastoise' }, { cardNumber: 'SL10', cardType: 'Regular' });
    expect(points(actual.score, 'cardName')).toBe(0);
    expect(actual.row.status).toBe('different');
  });
});

describe('confirmed HP and separated-annotation name boundaries', () => {
  for (const cardName of ['Charizard', 'Pikachu']) {
    it.each(['1HP', 'HP1', '1 HP', 'HP 1', '9HP', 'HP9'])('retains ' + cardName + ' name evidence with positive one-digit %s', hp => {
      const actual = assess(`${cardName} VMAX SV107/SV122 Shining Fates Shiny Vault Holo ${hp}`, cardName);
      expect(actual.parsedName).toBe(`${canonicalPokemonText(cardName)} vmax holo`);
      expectMatch(actual);
      expect(points(actual.score, 'finish')).toBe(10);
    });
  }
  for (const [target, offered] of [['Pikachu', 'Blastoise'], ['Charizard', 'Mew']]) {
    it.each(['plain', 'quoted'])('retains ' + offered + ' leading %s opposition despite an unrelated terminal quote', presentation => {
      const subject = presentation === 'quoted' ? `"${offered}"` : offered;
      const actual = assess(`${subject} VMAX SV107/SV122 Shining Fates Shiny Vault Holo | "Nickname ${target}"`, target,
        'Shining Fates Shiny Vault', { cardName: target });
      // The full title remains unresolved, never a new title-only Match. The
      // independently clean leading subject may only preserve an opposition.
      expect(actual.parsedName).toBeNull();
      expect(points(actual.score, 'cardName')).toBe(0);
      expect(actual.row.status).toBe('different');
      expect(actual.row.rankingContribution?.awardedPoints).toBe(0);
    });
  }
});
