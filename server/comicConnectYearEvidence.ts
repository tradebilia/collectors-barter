import { collectOriginalMetadataObservations, meaningfulMetadataText } from '../shared/testAiMetadataValues';

export const COMICCONNECT_YEAR_ALIASES = ['publicationYear', 'year', 'originalReleaseYear', 'releaseYear', 'issueYear'] as const;
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
export const isComicConnectYearField = (field: string) => COMICCONNECT_YEAR_ALIASES.some(alias => key(alias) === key(field));

/** The wrapper admits explicit root originals omitted by the generic allowlist,
 * while retaining the existing bounded wrapper traversal and excluding titles. */
export function comicConnectExplicitYears(input: unknown) {
  const ledger = collectOriginalMetadataObservations({ itemDetails: input }, 'candidate');
  const observations = ledger.observations.filter(observation => isComicConnectYearField(observation.originalField)
    && meaningfulMetadataText(observation.rawScalar));
  const years = [...new Set(observations.flatMap(observation =>
    [...String(observation.rawScalar).matchAll(/\b(?:16|17|18|19|20)\d{2}\b/g)].map(match => match[0])))];
  return { observations, years, truncated: ledger.truncated };
}
