/**
 * Historical English Pokémon TCG release-name compatibility snapshot, checked
 * 2026-12-27. This is vocabulary, not card/species/number identity evidence.
 * Source: PokemonTCG/pokemon-tcg-data, sets/en.json at
 * 90f27d0e14cefe48ccb2b8922a7a356b2fcf0072 (177 release labels).
 * https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/90f27d0e14cefe48ccb2b8922a7a356b2fcf0072/sets/en.json
 * Source SHA-256: 2142042e7f7a497e7ac198694a1d552846e04643842c117fca8b427eb5aa2b23
 * Complete Shiny Vault labels independently checked at:
 * https://www.tcgplayer.com/search/pokemon/shining-fates-shiny-vault
 * https://www.tcgcollector.com/sets/1214/hidden-fates-shiny-vault
 * No runtime catalog/API/network dependency. Unknown/future releases are not
 * covered. Existing negative/reference/multi-offer guards remain authoritative.
 */
export const POKEMON_TITLE_RELEASE_NAMES = [
  'Base', 'Jungle', 'Wizards Black Star Promos', 'Fossil', 'Base Set 2',
  'Team Rocket', 'Gym Heroes', 'Gym Challenge', 'Neo Genesis', 'Neo Discovery',
  'Southern Islands', 'Neo Revelation', 'Neo Destiny', 'Legendary Collection',
  'Expedition Base Set', 'Best of Game', 'Aquapolis', 'Skyridge', 'Ruby & Sapphire',
  'Sandstorm', 'Dragon', 'Nintendo Black Star Promos', 'Team Magma vs Team Aqua',
  'EX Trainer Kit Latias', 'EX Trainer Kit Latios', 'Hidden Legends', 'FireRed & LeafGreen',
  'POP Series 1', 'Team Rocket Returns', 'Deoxys', 'Emerald', 'Unseen Forces',
  'POP Series 2', 'Delta Species', 'Legend Maker', 'EX Trainer Kit 2 Plusle',
  'EX Trainer Kit 2 Minun', 'POP Series 3', 'Holon Phantoms', 'Crystal Guardians',
  'POP Series 4', 'Dragon Frontiers', 'POP Series 5', 'Power Keepers', 'Diamond & Pearl',
  'DP Black Star Promos', 'Mysterious Treasures', 'POP Series 6', 'Secret Wonders',
  'Great Encounters', 'POP Series 7', 'Majestic Dawn', 'Legends Awakened', 'POP Series 8',
  'Stormfront', 'Platinum', 'POP Series 9', 'Rising Rivals', 'Supreme Victors', 'Arceus',
  'Pokémon Rumble', 'HeartGold & SoulSilver', 'HGSS Black Star Promos', 'HS—Unleashed',
  'HS—Undaunted', 'HS—Triumphant', 'Call of Legends', 'BW Black Star Promos', 'Black & White',
  "McDonald's Collection 2011", 'Emerging Powers', 'Noble Victories', 'Next Destinies',
  'Dark Explorers', "McDonald's Collection 2012", 'Dragons Exalted', 'Dragon Vault',
  'Boundaries Crossed', 'Plasma Storm', 'Plasma Freeze', 'Plasma Blast', 'XY Black Star Promos',
  'Legendary Treasures', 'Kalos Starter Set', 'XY', 'Flashfire', "McDonald's Collection 2014",
  'Furious Fists', 'Phantom Forces', 'Primal Clash', 'Double Crisis', 'Roaring Skies',
  'Ancient Origins', 'BREAKthrough', "McDonald's Collection 2015", 'BREAKpoint', 'Generations',
  'Fates Collide', 'Steam Siege', "McDonald's Collection 2016", 'Evolutions', 'Sun & Moon',
  'SM Black Star Promos', 'Guardians Rising', 'Burning Shadows', 'Shining Legends',
  'Crimson Invasion', "McDonald's Collection 2017", 'Ultra Prism', 'Forbidden Light',
  'Celestial Storm', 'Dragon Majesty', "McDonald's Collection 2018", 'Lost Thunder', 'Team Up',
  'Detective Pikachu', 'Unbroken Bonds', 'Unified Minds', 'Hidden Fates', 'Hidden Fates Shiny Vault',
  "McDonald's Collection 2019", 'Cosmic Eclipse', 'SWSH Black Star Promos', 'Sword & Shield',
  'Rebel Clash', 'Darkness Ablaze', 'Pokémon Futsal Collection', "Champion's Path", 'Vivid Voltage',
  'Shining Fates', 'Shining Fates Shiny Vault', 'Battle Styles', 'Chilling Reign', 'Evolving Skies',
  "McDonald's Collection 2021", 'Celebrations', 'Celebrations: Classic Collection', 'Fusion Strike',
  'Brilliant Stars', 'Brilliant Stars Trainer Gallery', 'Astral Radiance', 'Astral Radiance Trainer Gallery',
  'Pokémon GO', "McDonald's Collection 2022", 'Lost Origin', 'Lost Origin Trainer Gallery', 'Silver Tempest',
  'Silver Tempest Trainer Gallery', 'Crown Zenith', 'Crown Zenith Galarian Gallery',
  'Scarlet & Violet Black Star Promos', 'Scarlet & Violet Energies', 'Scarlet & Violet', 'Paldea Evolved',
  'Obsidian Flames', '151', 'Paradox Rift', 'Paldean Fates', 'Temporal Forces', 'Twilight Masquerade',
  'Shrouded Fable', 'Stellar Crown', 'Surging Sparks', 'Prismatic Evolutions', 'Journey Together',
  'Destined Rivals', 'Black Bolt', 'White Flare', 'Mega Evolution', 'Phantasmal Flames', 'Ascended Heroes',
  'Perfect Order', 'Chaos Rising', 'Pitch Black', '30th Celebration', '30th Celebration: Classic Collection',
  'Delta Reign',
] as const;

// Same comparison spelling as canonicalPokemonText, without an import cycle.
const canonical = (text: string) => text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
  .replace(/[’']/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
// Base Set is the established complete presentation alias for the snapshot's Base.
const labels = [...new Set([...POKEMON_TITLE_RELEASE_NAMES, 'Base Set'].map(canonical))]
  .sort((a, b) => b.length - a.length || a.localeCompare(b));
const labelPattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${labels.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
const compoundContinuations = new Map(labels.map(short => [short, labels.filter(long => long.startsWith(`${short} `))
  .map(long => long.slice(short.length + 1).split(' ')[0])]));
const presentationTail = /^(?:(?:vmax|vstar|gx|ex|v|tag team|alternate|alternative|alt|full|art|rainbow|reverse|non|no|holo|holographic|holofoil|foil|nonfoil|regular|english|japanese|pokemon|tcg|wizards|wotc|card|psa|bgs|cgc|sgc|gem|mint|graded|nm|mt|vg|near|clean|special|illustration|shiny|ultra|secret|double|hyper|rare|uncommon|common|first|1st|edition|unlimited|shadowless|shadowed|\d{4}|\d+(?: \d+)?)(?: |$))*$/;

/**
 * Input is one canonical title segment, bounded by the existing number reader.
 * Longest complete labels win (never strip Shining Fates out of its Shiny Vault
 * label). Single-word labels are ambiguous name words: admit them only at the
 * beginning of a segment immediately AFTER a validated card number. Thus Fossil,
 * Dragon, Arceus and Deoxys cannot be cut out of the pre-number card name.
 * Unknown prose after an anchored release is unresolved, not discarded or
 * asserted as a species. This never consults the target or an identity catalog.
 */
export function withoutPokemonTitleReleaseNames(text: string, afterCardNumber = false): { text: string; unresolved: boolean; possibleName?: string } {
  if (text.length > 4096) return { text, unresolved: true };
  const matches = [...text.matchAll(labelPattern)].filter(match => match[0].includes(' ')
    || afterCardNumber && match.index === 0 && /\p{L}/u.test(match[0]));
  if (!matches.length) return { text, unresolved: false };
  // A known shorter label cannot swallow a partial longer label: e.g. Shining
  // Fates Shiny is not either complete release or a complete rarity declaration.
  const partialCompound = matches.some(match => {
    const tail = text.slice(match.index! + match[0].length).trimStart();
    if (/^shiny (?:ultra )?rare(?: |$)/.test(tail)) return false;
    return compoundContinuations.get(match[0])?.some(word => tail === word || tail.startsWith(`${word} `));
  });
  const anchored = afterCardNumber && matches[0].index === 0;
  let remainder = text;
  for (const match of [...matches].reverse()) {
    remainder = remainder.slice(0, match.index) + ' ' + remainder.slice(match.index! + match[0].length);
  }
  remainder = remainder.replace(/\s+/g, ' ').trim();
  // A complete release can itself be a card name (Detective Pikachu). Without
  // any remaining pre-number subject, its role is not independently separated.
  const possibleName = !afterCardNumber && matches.length === 1 && matches[0].index === 0 && presentationTail.test(remainder) ? text : undefined;
  return { text: remainder, unresolved: partialCompound || anchored && !presentationTail.test(remainder), ...(possibleName ? { possibleName } : {}) };
}
