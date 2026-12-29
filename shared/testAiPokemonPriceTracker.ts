import { comparePokemonMetadataField } from './testAiPokemonSemanticIdentity';

/** Separate dated-sale contract; query versions never grant market-use approval. */
export const POKEMON_PRICE_TRACKER_QUERY_VERSION = 'ppt-general-identity-v9';

function catalogText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Expansion equality, never just a shared mechanic/era such as EX. */
export function pokemonPriceTrackerSetMatches(targetSet: string, catalogSet: string): boolean {
  // Documented provider labels only: an arbitrary code or an opposing named
  // release is never erased. Series-level names do not become expansion aliases.
  const releaseCodes: Record<string, string> = {
    SWSH01: 'sword and shield', SWSH02: 'rebel clash', SWSH03: 'darkness ablaze',
    SWSH04: 'vivid voltage', SWSH05: 'battle styles', SWSH06: 'chilling reign',
    SWSH07: 'evolving skies', SWSH08: 'fusion strike', SWSH09: 'brilliant stars',
    SWSH10: 'astral radiance', SWSH11: 'lost origin', SWSH12: 'silver tempest',
  };
  const expansion = (value: string) => {
    const coded = value.trim().match(/^(SWSH\d{2})\s*:\s*(.+)$/i);
    const named = coded && releaseCodes[coded[1].toUpperCase()];
    const normalized = named && catalogText(coded![2].replace(/&/g, ' and ')) === named
      ? named : catalogText(value.replace(/&/g, ' and '));
    if (/^scarlet and violet(?: base set)?$/.test(normalized)) return 'scarlet and violet base set';
    if (/^(?:scarlet and violet )?stellar crown$/.test(normalized)) return 'stellar crown';
    if (/^(?:sword and shield )?shining fates(?: shiny vault)?$/.test(normalized)) return 'shining fates shiny vault';
    if (/^base(?: set)?$/.test(normalized)) return 'base set';
    // Preserve the printing qualification; never reduce this to ordinary Base Set.
    if (/^(?:shadowless|base set shadowless)$/.test(normalized)) return 'base set shadowless';
    return normalized;
  };
  const left = expansion(targetSet), right = expansion(catalogSet);
  return Boolean(left && right && left === right);
}

/** Source catalog label compatibility, not a general species/variant matcher. */
export function pokemonPriceTrackerNameMatches(targetName: string, catalogName: string, targetTitle: string): boolean {
  const left = catalogText(targetName), right = catalogText(catalogName);
  if (!left || !right) return false;
  if (left === right) return true;
  const suffix = catalogName.match(/^(.+?)\s+\(Shiny\)$/i);
  if (!suffix) return false;
  const base = catalogText(suffix[1]);
  if (left !== base && left !== `shiny ${base}`) return false;
  const title = catalogText(targetTitle);
  // Conservative: reference, uncertainty and negation cannot establish Shiny.
  if (/\b(?:not|no|non|without|maybe|possibly|style|inspired|reference|proxy|replica)\b/.test(title)) return false;
  return (` ${title} `).includes(` shiny ${base} `) || (` ${title} `).includes(` ${base} shiny `);
}

/** Display diagnostics only; independent mechanic/artwork opposition stays material. */
export function pokemonPriceTrackerReferenceNameMatches(targetName: string, catalogName: string, targetTitle: string,
  targetMechanic: string, targetArtwork: string): boolean {
  const parse = (value: string) => value.trim().match(/^([^()]+?)(?:\s+(V|VMAX|VSTAR|GX|ex))?(?:\s+\((Shiny|Full Art|Alternate Full Art|Rainbow Rare)\))?$/i);
  const candidate = parse(catalogName), target = parse(targetName);
  if (!candidate || !target) return pokemonPriceTrackerNameMatches(targetName, catalogName, targetTitle);
  const mechanics = [targetMechanic, target[2]].filter((value): value is string => Boolean(value));
  if (candidate[2] && (!mechanics.length || mechanics.some(mechanic => comparePokemonMetadataField('cardType', mechanic, candidate[2]) !== 'match'))) return false;
  for (const artwork of [targetArtwork, target[3]].filter((value): value is string => Boolean(value))) {
    if (candidate[3] && !/^shiny$/i.test(candidate[3])) {
      const narrowerFullArt = catalogText(artwork) === 'full art' && catalogText(candidate[3]) === 'alternate full art';
      const comparison = comparePokemonMetadataField('finish', artwork, candidate[3]);
      if (!narrowerFullArt && comparison !== 'match' && comparison !== 'independent') return false;
    }
  }
  // The established Shiny rule still needs affirmative target evidence.
  const targetSubject = target[3] && /^shiny$/i.test(target[3]) ? `${target[1]} (Shiny)` : target[1];
  const candidateSubject = candidate[3] && /^shiny$/i.test(candidate[3]) ? `${candidate[1]} (Shiny)` : candidate[1];
  return pokemonPriceTrackerNameMatches(targetSubject, candidateSubject, targetTitle);
}

/** Comparison fields only. Counts/prices/approval tokens never enter reference intake. */
export function pokemonPriceTrackerReferenceFields(packet: any): Record<string, unknown> {
  if (!packet?.selected?.exactIdentity) return {};
  const card = packet.detail ?? packet.selected.card;
  return {
    cardName: card?.name,
    set: card?.setName,
    cardNumber: card?.cardNumber,
    finish: card?.prices?.primaryPrinting,
  };
}
