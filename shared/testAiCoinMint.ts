import { meaningfulMetadataText } from './testAiMetadataValues';

/** User-supplied mint spelling reference. D has two distinct mint identities. */
export const US_COIN_MINT_REFERENCES = [
  { letter: 'P', fullName: 'Philadelphia Mint', shortName: 'Philadelphia', id: 'philadelphia' },
  { letter: 'D', fullName: 'Denver Mint', shortName: 'Denver', id: 'denver' },
  { letter: 'S', fullName: 'San Francisco Mint', shortName: 'San Francisco', id: 'san_francisco' },
  { letter: 'W', fullName: 'West Point Mint', shortName: 'West Point', id: 'west_point' },
  { letter: 'O', fullName: 'New Orleans Mint', shortName: 'New Orleans', id: 'new_orleans' },
  { letter: 'CC', fullName: 'Carson City Mint', shortName: 'Carson City', id: 'carson_city' },
  { letter: 'C', fullName: 'Charlotte Mint', shortName: 'Charlotte', id: 'charlotte' },
  { letter: 'D', fullName: 'Dahlonega Mint', shortName: 'Dahlonega', id: 'dahlonega' },
  { letter: 'M', fullName: 'Manila Mint', shortName: 'Manila', id: 'manila' },
] as const;
export type CoinMintContext = { country?: unknown; year?: unknown };
export type CoinMintComparison = 'match' | 'different' | 'unknown';

function normalized(value: unknown): string {
  return meaningfulMetadataText(value).replace(/\s*\((?:detected|inferred)\s+(?:in|from)\s+title\)\s*$/i, '')
    .normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
export function isUsCoinMintContext(country: unknown): boolean {
  return /^(?:us|u s|usa|u s a|united states|united states of america)$/.test(normalized(country));
}
function mintText(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = normalized(value);
  return /^(?:no|none|0|unmarked|no mint mark|not applicable)$/.test(text) ? '' : text;
}
function mintIdentities(value: unknown, context: CoinMintContext): string[] {
  const text = mintText(value);
  if (!text) return [];
  if (!isUsCoinMintContext(context.country)) return [text];
  const named = US_COIN_MINT_REFERENCES.filter(mint => [mint.fullName, mint.shortName,
    `${mint.letter} ${mint.shortName}`, `${mint.shortName} ${mint.letter}`, `${mint.letter} ${mint.fullName}`, `${mint.fullName} ${mint.letter}`]
    .some(alias => normalized(alias) === text));
  if (named.length) return named.map(mint => mint.id);
  const marked = US_COIN_MINT_REFERENCES.filter(mint => normalized(mint.letter) === text);
  if (text === 'd') {
    // U.S. Mint: Dahlonega D, 1838–1861; Denver D, 1906–present.
    // These are D disambiguation windows, not general mint/date validity gates.
    const yearText = String(context.year ?? '').trim();
    if (/^\d{4}$/.test(yearText)) {
      const year = Number(yearText);
      if (year >= 1838 && year <= 1861) return ['dahlonega'];
      if (year >= 1906) return ['denver'];
    }
  }
  return marked.length ? marked.map(mint => mint.id) : [text];
}
/** Exact identity equality only. Unknown D/name comparisons never earn points. */
export function compareCoinMintMarks(left: unknown, right: unknown, target: CoinMintContext = {}, candidate: CoinMintContext = target): CoinMintComparison {
  const a = mintIdentities(left, target), b = mintIdentities(right, candidate);
  if (!a.length || !b.length) return 'unknown';
  if (!a.some(id => b.includes(id))) return 'different';
  if (a.length === 1 && b.length === 1) return 'match';
  // Two identical unresolved D letters still establish the same declared mark,
  // but a D letter and a named mint need year evidence to identify that mint.
  return mintText(left) === mintText(right) && a.join('|') === b.join('|') ? 'match' : 'unknown';
}

/** Read only explicit year/mark syntax or a U.S.-scoped mint name, not bare letters in prose. */
export function coinMintMarksFromTitle(title: unknown, country?: unknown): string[] {
  const text = typeof title === 'string' ? title.slice(0, 10000) : '';
  const witnesses: string[] = [];
  const negated = (index: number) => /\b(?:not|no|without)\s*(?:a\s+|the\s+)?$/i.test(text.slice(0, index));
  for (const pattern of [/\b(?:16|17|18|19|20)\d{2}\s*[-\s\u2010-\u2015]\s*(CC|[PDSOWCM])\b/gi,
    /\bmint\s*mark\s*[:=-]?\s*(CC|[PDSOWCM])\b/gi]) {
    for (const match of text.matchAll(pattern)) if (!negated(match.index!)) witnesses.push(match[1].toUpperCase());
  }
  if (isUsCoinMintContext(country)) for (const mint of US_COIN_MINT_REFERENCES) {
    const name = mint.shortName.replace(/ /g, '[-\\s]+');
    for (const match of text.matchAll(new RegExp(`\\b${name}(?:\\s+Mint)?\\b`, 'gi'))) {
      if (!negated(match.index!)) witnesses.push(match[0]);
    }
  }
  return [...new Set(witnesses)];
}
export function coinMintMarkFromTitle(title: unknown, country?: unknown): string {
  return coinMintMarksFromTitle(title, country)[0] ?? '';
}
