/** Catalog/provider context only; this version does not grant market-use approval. */
export const POKEMON_PRICE_TRACKER_QUERY_VERSION = 'ppt-name-number-v2';

function catalogText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Expansion equality, never just a shared mechanic/era such as EX. */
export function pokemonPriceTrackerSetMatches(targetSet: string, catalogSet: string): boolean {
  const expansion = (value: string) => {
    const normalized = catalogText(value.replace(/&/g, ' and '));
    if (/^scarlet and violet(?: base set)?$/.test(normalized)) return 'scarlet and violet base set';
    if (/^(?:scarlet and violet )?stellar crown$/.test(normalized)) return 'stellar crown';
    if (/^(?:sword and shield )?shining fates(?: shiny vault)?$/.test(normalized)) return 'shining fates shiny vault';
    if (/^base(?: set)?$/.test(normalized)) return 'base set';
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
