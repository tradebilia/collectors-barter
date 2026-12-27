import { describe, expect, it } from 'vitest';
import { pokemonFinishTitleValue, pokemonRarityTitleValue,
  pokemonFinishTitleIsUnresolved, pokemonRarityTitleIsUnresolved } from '../shared/testAiPokemonTitleFields';

const finishCases: Array<[string, string | null]> = [
  ['Charizard V Full Art Holo #154/172', 'Full Art Holo'],
  ['Blastoise Holo Full Art #4/102', 'Full Art Holo'],
  ['Mew ex Alternate Full Art Holo #232/091', 'Alternate Full Art Holo'],
  ['Gengar Holo Alt Full Art #271/264', 'Alternate Full Art Holo'],
  ['Umbreon Reverse Holo Full Art #215/203', 'Full Art Reverse Holo'],
  ['Pikachu Full Art Reverse Holo #160/181', 'Full Art Reverse Holo'],
  ['Eevee Non Holo #50/82', 'Non Holo'],
  ['Snorlax Non-Holo Full Art', 'Full Art Non Holo'],
  ['Magikarp Full Art Nonfoil', 'Full Art Non Holo'],
  ['Charizard Full Art', 'Full Art'],
  ['Gardevoir Alt Art Holo', 'Alternate Art Holo'],
  ['Dragonite Holographic', 'Holo'],
  ['Lugia Holofoil', 'Holo'],
  ['Ho-Oh Foil', 'Holo'],
  ['Squirtle Reverse Foil', 'Reverse Holo'],
  ['Bulbasaur Non Foil', 'Non Holo'],
  ['Charmander Normal', 'Normal'],
  ['Rayquaza Rainbow', 'Rainbow'],
  ['Arceus Gold', 'Gold'],
  ['Mew Gold Holo', 'Gold Holo'],
  ['Charizard [Full Art] (Holo) PSA 10', 'Full Art Holo'],
  ['Charizard Full-Art / Holo', 'Full Art Holo'],
  ['Charizard Holo + Full Art', 'Full Art Holo'],
  ['Charizard full art and holo', 'Full Art Holo'],
  ['Ｐｉｋａｃｈｕ Ｆｕｌｌ Ａｒｔ Ｈｏｌｏ', 'Full Art Holo'],
  ['Pokemon Magikarp & Wailord GX Full Art Holo #161/181', 'Full Art Holo'],
  ['Charizard Ultra Rare Holo', 'Holo'],
  ['Mew Rainbow Rare Holo', 'Rainbow Holo'],
  ['Charizard Holo Holofoil', 'Holo'],
  ['Finish: Full Art Holo', 'Full Art Holo'],
  ['Holo', 'Holo'],
  ['Charizard #4/102 PSA 10', null],
  ['Holo Energy #1', null],
  ['Gold Potion #140/149', null],
  ['Normal Rod #1', null],
  ['Rainbow Energy #95/109', null],
  ['Charizard Holo Reverse Holo', null],
  ['Charizard Reverse Holo Holo', null],
  ['Charizard Non Holo Holo', null],
  ['Charizard Full Art Alternate Art Holo', null],
  ['Charizard Rainbow Full Art Holo', null],
  ['Charizard Normal Holo', null],
  ['Charizard Full/Art Holo', null],
  ['Charizard Reverse/Holo', null],
  ['Charizard Holoish', null],
  ['Charizard Holo finish poster', null],
];

const rarityCases: Array<[string, string | null]> = [
  ['Pikachu Common', 'Common'],
  ['Eevee Uncommon #50/82', 'Uncommon'],
  ['Snorlax Rare', 'Rare'],
  ['Charizard Holo Rare', 'Holo Rare'],
  ['Rare Holo Charizard #4/102', 'Holo Rare'],
  ['Blastoise Rare Holo #2/102', 'Holo Rare'],
  ['Mew Ultra Rare Holo', 'Ultra Rare'],
  ['Charizard Secret Rare', 'Secret Rare'],
  ['Rayquaza Rainbow Rare', 'Rainbow Rare'],
  ['Gardevoir Double Rare', 'Double Rare'],
  ['Arceus Hyper Rare', 'Hyper Rare'],
  ['Pikachu Illustration Rare', 'Illustration Rare'],
  ['Mew Special Illustration Rare', 'Special Illustration Rare'],
  ['Ditto Shiny Rare', 'Shiny Rare'],
  ['Mew Shiny Ultra Rare', 'Shiny Ultra Rare'],
  ['Charizard Rare Secret', 'Secret Rare'],
  ['Mew Rare Ultra', 'Ultra Rare'],
  ['Lugia Rare Holo EX', 'Holo Rare EX'],
  ['Rayquaza Rare Holo GX', 'Holo Rare GX'],
  ['Charizard Rare Holo V', 'Holo Rare V'],
  ['Charizard Rare Holo VMAX', 'Holo Rare VMAX'],
  ['Charizard Rare Holo VSTAR', 'Holo Rare VSTAR'],
  ['Darkrai Rare Holo LV.X', 'Holo Rare LV.X'],
  ['Charizard [Ultra Rare] (Holo) PSA 10', 'Ultra Rare'],
  ['Charizard Ultra-Rare Full Art Holo English', 'Ultra Rare'],
  ['Ultra Rare Charizard V #154/172', 'Ultra Rare'],
  ['Rarity: Common', 'Common'],
  ['Pokemon Magikarp & Wailord GX Ultra Rare #161/181', 'Ultra Rare'],
  ['Charizard Common Common', 'Common'],
  ['Charizard Full Art Holo', null],
  ['Charizard Holo', null],
  ['Holo', null],
  ['Ultra Necrozma #164/236', null],
  ['Rare Candy #191/202', null],
  ['Rare Candy Holo #191/202', null],
  ['Rare Candy Ultra Rare Holo #191/202', 'Ultra Rare'],
  ['Common', null],
  ['Pokemon Common', null],
  ['Ultra Rare', null],
  ['Charizard Uncommonly', null],
  ['Charizard UltraRare', null],
  ['Charizard Rare Candy', null],
  ['Charizard Common deal', null],
  ['Charizard Ultra Rare Secret Rare', null],
  ['Charizard Rare Holo Ultra Rare', null],
  ['Charizard Holo Rare / Common', null],
  ['Charizard Ultra/Rare Holo', null],
];

const unresolvedTitles = [
  '', '   ', 'Charizard not Full Art Holo Ultra Rare',
  'Charizard no Holo Ultra Rare', 'Charizard without Holo Ultra Rare',
  'Charizard maybe Full Art Holo Ultra Rare', 'Charizard possibly Holo Ultra Rare',
  'Charizard Holo Ultra Rare?', 'Charizard Holo Ultra Rare style',
  'Charizard Holo Ultra Rare reference', 'Charizard Holo Ultra Rare inspired',
  'Charizard Holo Ultra Rare proxy', 'Charizard Holo Ultra Rare replica',
  'Charizard Holo Ultra Rare or Blastoise', 'Choose Charizard Holo Ultra Rare',
  'Pick your Charizard Full Art Holo Ultra Rare', 'Charizard Holo Ultra Rare lot',
  'Charizard Holo Ultra Rare bundle', '2 cards Charizard Holo Ultra Rare',
  'Charizard Holo Ultra Rare + Blastoise Holo Ultra Rare',
  'Charizard Holo Ultra Rare / Blastoise Holo Ultra Rare',
  'Charizard Holo Ultra Rare and Blastoise Holo Ultra Rare',
  'Charizard [Full Art Holo Ultra Rare', 'Charizard Holo Ultra Rare\nBlastoise',
  '{"title":"Charizard Holo Ultra Rare"}', '<b>Charizard Holo Ultra Rare</b>',
  'Charizard Holo Ultra Rare\u200b', `Charizard Holo Ultra Rare ${'x'.repeat(4096)}`,
];

describe('independent bounded Pokémon title finish reader', () => {
  it.each(finishCases)('reads %s as %j', (title, expected) => {
    expect(pokemonFinishTitleValue(title)).toBe(expected);
  });
});

describe('independent whole Pokémon title rarity reader', () => {
  it.each(rarityCases)('reads %s as %j', (title, expected) => {
    expect(pokemonRarityTitleValue(title)).toBe(expected);
  });
});

describe('unresolved title safety', () => {
  it.each(unresolvedTitles)('leaves both readers unresolved for %s', title => {
    expect(pokemonFinishTitleValue(title)).toBeNull();
    expect(pokemonRarityTitleValue(title)).toBeNull();
  });
  it('reads exactly 4096 code units without truncating a longer title into evidence', () => {
    const atLimit = 'Charizard Holo Ultra Rare'.padEnd(4096, ' ');
    expect(pokemonFinishTitleValue(atLimit)).toBe('Holo');
    expect(pokemonRarityTitleValue(atLimit)).toBe('Ultra Rare');
    expect(pokemonFinishTitleValue(`${atLimit} `)).toBeNull();
    expect(pokemonRarityTitleValue(`${atLimit} `)).toBeNull();
  });
  it('is deterministic and needs no candidate, target, score or card identity', () => {
    for (const subject of ['Charizard', 'Blastoise', 'Mew', 'Uncatalogued Subject']) {
      const title = `${subject} Full Art Holo Ultra Rare`;
      expect(pokemonFinishTitleValue(title)).toBe('Full Art Holo');
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
    }
  });
});

describe('absent versus unresolved title declarations', () => {
  it.each(['Charizard', 'Rare Candy', 'Ultra Necrozma', 'Pokemon Common', 'Common', ''])('has no rarity claim for %s', title => {
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(false);
  });
  it.each(['Charizard', 'Rare Candy', 'Ultra Necrozma', 'Rainbow Energy', 'Gold Potion', ''])('has no finish claim for %s', title => {
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
  });
  it.each(['Charizard Holo Reverse Holo', 'Charizard Non Holo Holo', 'Charizard Normal Holo',
    'Charizard Full Art Alternate Art Holo', 'Charizard Full/Art Holo', 'Charizard maybe Holo',
    'Charizard Holo / Blastoise Holo', 'Charizard Reverse/Holo', 'x'.repeat(4097)])('has unresolved finish claims for %s', title => {
    expect(pokemonFinishTitleValue(title)).toBeNull();
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
  });
  it.each(['Charizard Ultra Rare Secret Rare', 'Charizard Holo Rare Ultra Rare',
    'Charizard Ultra/Rare', 'Charizard maybe Common', 'Charizard Rare?',
    'Charizard Common / Blastoise Common', 'x'.repeat(4097)])('has unresolved rarity claims for %s', title => {
    expect(pokemonRarityTitleValue(title)).toBeNull();
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
  });
  it.each(['Charizard Full Art Holo Ultra Rare', 'Mew Non Holo Common'])('has resolved declarations for %s', title => {
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(false);
  });
});

describe('claim ownership and suffix closure', () => {
  it.each(['Charizard Full Art deal', 'Charizard Full Art Holo bargain',
    'Charizard + Blastoise Full Art Holo', 'Charizard / Blastoise Full Art Holo',
    'Charizard and Blastoise Full Art Holo', 'Charizard Full Art Holo 2x',
    'Charizard Full Art Holo may be authentic'])('does not assert an unsafe finish for %s', title => {
    expect(pokemonFinishTitleValue(title)).toBeNull();
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
  });
  it.each(['Charizard + Blastoise Ultra Rare', 'Charizard / Blastoise Ultra Rare',
    'Charizard and Blastoise Ultra Rare', 'Charizard Ultra Rare 2x',
    'Charizard Ultra Rare may be authentic'])('does not assert an unsafe rarity for %s', title => {
    expect(pokemonRarityTitleValue(title)).toBeNull();
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
  });
  it.each(['Pokemon Rainbow Energy Holo', 'Pokemon Gold Potion Holo'])('retains actual suffix foil without treating a named prefix as artwork: %s', title => {
    expect(pokemonFinishTitleValue(title)).toBe('Holo');
  });
  it('does not treat Rare Candy as a second rarity beside the actual declaration', () => {
    expect(pokemonRarityTitleValue('Pokemon Rare Candy Ultra Rare Holo')).toBe('Ultra Rare');
    expect(pokemonRarityTitleIsUnresolved('Pokemon Rare Candy Ultra Rare Holo')).toBe(false);
  });
  it('retains a complete prefix descriptor with a subject after it', () => {
    expect(pokemonFinishTitleValue('Full Art Holo Charizard V #154/172')).toBe('Full Art Holo');
    expect(pokemonRarityTitleValue('Rare Holo Charizard V #154/172')).toBe('Holo Rare');
  });
});

describe('complete grammar edges', () => {
  it.each(['Charizard -Holo', 'Charizard -Full Art Holo', 'Finish: -Holo'])('rejects attached negative finish %s', title => {
    expect(pokemonFinishTitleValue(title)).toBeNull();
    expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
  });
  it.each(['Charizard -Ultra Rare', 'Charizard -Common', 'Rarity: -Rare'])('rejects attached negative rarity %s', title => {
    expect(pokemonRarityTitleValue(title)).toBeNull();
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
  });
  it.each([['Pikachu Amazing Rare', 'Amazing Rare'], ['Jirachi Radiant Rare', 'Radiant Rare'],
    ['Trainer ACE SPEC Rare', 'ACE SPEC Rare'], ['Charizard Promo', 'Promo'],
    ['Charizard Rare Holo', 'Holo Rare'], ['Rare Holo Charizard', 'Holo Rare']])('reads additional whole rarity %s', (title, value) => {
    expect(pokemonRarityTitleValue(title)).toBe(value);
  });
  it.each(['Charizard Holo/Rare', 'Charizard Ultra_Rare'])('does not repair malformed rarity %s into an affirmative declaration', title => {
    expect(pokemonRarityTitleValue(title)).toBeNull();
    expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
  });
});

describe('bounded HP presentation is not unknown suffix prose', () => {
  for (const subject of ['Charizard VMAX SV107/SV122', 'Pikachu VMAX 044/185', 'Mew ex 232/091']) {
    it.each(['330HP', '330 HP', 'HP330', 'HP 330'])('retains both actual declarations for ' + subject + ' %s', hp => {
      const title = `${subject} Ultra Rare Holo English 2021 ${hp}`;
      expect(pokemonFinishTitleValue(title)).toBe('Holo');
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
      expect(pokemonRarityTitleIsUnresolved(title)).toBe(false);
    });
  }
  it.each(['330HPdeal', 'HP330deal', '330.5HP', 'HP330.5', '3300HP', 'HP3300', '330HP unknown prose'])
    ('does not erase malformed HP or prose %s', hp => {
      const title = `Pikachu VMAX 044/185 Ultra Rare Holo ${hp}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
});

describe('shared release and collector namespace context closure', () => {
  for (const release of ['Team Magma vs Team Aqua', 'Legendary Collection', 'Celebrations: Classic Collection',
    'McDonald’s Collection 2021', 'Pokémon Futsal Collection', 'Shining Fates Shiny Vault',
    'Brilliant Stars Trainer Gallery', 'Crown Zenith Galarian Gallery', 'Scarlet & Violet', 'Vivid Voltage']) {
    it.each(['prefix', 'between', 'suffix'])('retains whole release ' + release + ' in %s position', position => {
      const subject = 'Uncatalogued Subject VMAX #SV107/SV122';
      const fields = 'Full Art Holo Ultra Rare';
      const title = position === 'prefix' ? `${release} ${subject} ${fields}`
        : position === 'between' ? `${subject} ${release} ${fields}` : `${subject} ${fields} ${release}`;
      expect(pokemonFinishTitleValue(title)).toBe('Full Art Holo');
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(false);
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
      expect(pokemonRarityTitleIsUnresolved(title)).toBe(false);
    });
  }
  it.each(['#SV107/SV122', 'SV107/SV122', '#TG05/TG30', '#GG35/GG70', '#107/122'])
    ('retains suffix collector number %s without changing its namespace', number => {
      const title = `Mew Full Art Holo Ultra Rare ${number}`;
      expect(pokemonFinishTitleValue(title)).toBe('Full Art Holo');
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
    });
  it.each(['Shining Fates Shiny', 'Brilliant Stars Trainer', 'Crown Zenith Galarian',
    'Unverified Future Release', 'Legendary Collection extraordinary prose',
    'Shining Fates Shiny Vault unknown prose', 'Team Magma vs Team Aqua collection',
    'Team Magma vs Team Aqua vs Blastoise', 'Legendary Collection reference'])
    ('retains restrictive incomplete, unknown or unsafe release tail %s', tail => {
      const title = `Mew #SV107/SV122 Full Art Holo Ultra Rare ${tail}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
      expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
    });
  it.each(['#SV107/SV122/2', '#SV107/SV123 #SV108/SV123', '#SV107/unknown',
    '#SV107/SV122deal', '#SV107_SV122', 'SV107/SV122 unknown prose'])
    ('does not salvage malformed/conflicting namespace or prose %s', number => {
      const title = `Mew Full Art Holo Ultra Rare ${number}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
  it.each(['Rare Candy', 'Detective Pikachu', 'Rainbow Energy', 'Gold Potion', 'Holo Energy', 'Arceus', 'Deoxys'])
    ('preserves actual named subject ownership for %s', subject => {
      const title = `${subject} #107/122 Full Art Holo Ultra Rare`;
      expect(pokemonFinishTitleValue(title)).toBe('Full Art Holo');
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
    });
  it('does not infer rarity from a release that contains a rarity-looking label', () => {
    expect(pokemonRarityTitleValue('Mew #107/122 Celebrations: Classic Collection Holo')).toBeNull();
  });
  it.each(['Charizard Legendary Collection collection Holo Ultra Rare',
    'Charizard Legendary Collection vs Blastoise Holo Ultra Rare',
    'not Legendary Collection Charizard Holo Ultra Rare',
    'Team Magma <vs> Team Aqua Charizard Holo Ultra Rare'])
    ('does not erase actual unsafe grammar around a complete release %s', title => {
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
});

describe('complete terminal presentation clauses do not fabricate a subject', () => {
  for (const clause of ['incredible deal', 'great deal', 'free shipping']) {
    it.each(['Charizard', 'Mew', 'Uncatalogued Subject', 'Magikarp & Wailord GX'])
      ('preserves complete suffix fields for %s with ' + clause, subject => {
        const title = `${subject} Full Art Holo Ultra Rare ${clause}`;
        expect(pokemonFinishTitleValue(title)).toBe('Full Art Holo');
        expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
      });
    it('retains direct complete fields with ' + clause, () => {
      expect(pokemonFinishTitleValue(`Holo ${clause}`)).toBe('Holo');
      expect(pokemonRarityTitleValue(`Ultra Rare ${clause}`)).toBe('Ultra Rare');
    });
    it.each([`Mew Full Art Holo Ultra Rare unknown ${clause}`, `Mew Full Art Holo Ultra Rare ${clause} today`,
      `Mew Full Art Holo Ultra Rare may be authentic ${clause}`])
      ('retains unknown or unsafe prose adjacent to a terminal clause: %s', title => {
        expect(pokemonFinishTitleValue(title)).toBeNull();
        expect(pokemonRarityTitleValue(title)).toBeNull();
      });
  }
  it.each(['deal', 'shipping', 'bargain', 'discount', 'extraordinary shipping', 'may be authentic',
    'incredible bargain', 'great shipping', 'free deal'])('does not allow individual or unrecognized presentation prose %s', prose => {
      expect(pokemonFinishTitleValue(`Charizard Holo ${prose}`)).toBeNull();
      expect(pokemonRarityTitleValue(`Charizard Ultra Rare ${prose}`)).toBeNull();
      expect(pokemonRarityTitleValue(`Ultra Rare Charizard ${prose}`)).toBeNull();
    });
  it.each(['Ultra Rare Tapu Koko #SV107/SV122', 'Ultra Rare Mr. Mime #107/122',
    'Ultra Rare Magikarp & Wailord GX #161/181', 'Rare Holo Charizard V #4/102'])
    ('retains legitimate multiword or paired prefix-rarity subject %s', title => {
      expect(pokemonRarityTitleValue(title)).toBe(title.startsWith('Rare Holo') ? 'Holo Rare' : 'Ultra Rare');
    });
});

describe('explicit labels and split HP remain fully bounded', () => {
  it.each(['Finish: Holo unknown prose', 'Finish: Full Art Holo shipping', 'Finish: Holo great deal today'])
    ('does not allow an explicit label to bypass finish suffix closure: %s', title => {
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonFinishTitleIsUnresolved(title)).toBe(true);
    });
  it.each(['Rarity: Ultra Rare unknown prose', 'Rarity: Common shipping', 'Rarity: Ultra Rare great deal today'])
    ('does not allow an explicit label to bypass rarity suffix closure: %s', title => {
      expect(pokemonRarityTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleIsUnresolved(title)).toBe(true);
    });
  it.each(['HP 3300', '3300 HP', 'HP 330.5', '330.5 HP', '+330 HP', '-330 HP', 'HP +330', 'HP -330', '0 HP', 'HP 0'])
    ('does not repair a malformed split HP descriptor: %s', hp => {
      const title = `Mew Holo Ultra Rare ${hp}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
  it.each(['1HP', 'HP1', '1 HP', 'HP 1', '99HP', 'HP99', '999 HP', 'HP 999'])
    ('retains exact one-to-three-digit positive HP: %s', hp => {
      const title = `Mew Holo Ultra Rare ${hp}`;
      expect(pokemonFinishTitleValue(title)).toBe('Holo');
      expect(pokemonRarityTitleValue(title)).toBe('Ultra Rare');
    });
});

describe('original HP and terminal-clause boundaries are not compacted', () => {
  it.each(['+330HP', '-330HP', 'HP+330', 'HP-330', '1.330HP', 'HP1.330'])
    ('does not salvage malformed joined HP spelling %s', hp => {
      const title = `Mew Holo Ultra Rare ${hp}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
  it.each(['great deal #SV107/SV122', 'free shipping Legendary Collection', 'incredible deal Vivid Voltage'])
    ('does not turn a non-terminal clause into terminal presentation after masking %s', tail => {
      const title = `Mew Holo Ultra Rare ${tail}`;
      expect(pokemonFinishTitleValue(title)).toBeNull();
      expect(pokemonRarityTitleValue(title)).toBeNull();
    });
});
