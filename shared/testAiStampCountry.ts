import { COUNTRIES_LIST } from './countries';

const normalizedCountryText = (value: unknown): string => String(value ?? '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const countries = [
  ...COUNTRIES_LIST.map(country => ({ country, alias: normalizedCountryText(country) })),
  ...['US', 'USA', 'U.S.', 'U.S.A.', 'United States of America'].map(alias => ({ country: 'United States', alias: normalizedCountryText(alias) })),
  ...['UK', 'U.K.', 'Great Britain', 'England'].map(alias => ({ country: 'United Kingdom', alias: normalizedCountryText(alias) })),
].sort((left, right) => right.alias.length - left.alias.length);

/** Use complete country words/phrases, longest first; never borrow the target's country. */
export function stampCountryFromTitle(title: unknown): string {
  const text = ` ${normalizedCountryText(title)} `;
  return countries.find(({ alias }) => text.includes(` ${alias} `))?.country ?? '';
}

export function stampCountriesEquivalent(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown) => {
    const normalized = normalizedCountryText(value);
    return countries.find(({ alias }) => alias === normalized)?.country.toLowerCase() ?? normalized;
  };
  const a = canonical(left), b = canonical(right);
  return Boolean(a && b && a === b);
}
