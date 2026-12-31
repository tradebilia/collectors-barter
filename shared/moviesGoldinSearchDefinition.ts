import { buildMarketplaceSearchDefinition, type MarketplaceSearchDefinition, type MarketplaceSearchDefinitionInput } from './marketplaceSearchDefinition';
import { parseTestAiDetails, resolveTestAiDetailValue } from './testAiCriteria';

function usableTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  const title = value.trim().replace(/\s+/g, ' ');
  return /^(?:unknown|unverified|n\/?a|none|null|undefined|other|-)$/i.test(title) ? '' : title;
}

/** Discovery only. Never modifies inventory, candidate metadata or admission. */
export function buildMoviesGoldinSearchDefinition(input: MarketplaceSearchDefinitionInput): MarketplaceSearchDefinition | null {
  if (input.category.trim().toLowerCase().replace(/[ -]+/g, '_') !== 'movies') return null;
  const details = parseTestAiDetails(input.itemDetails);
  const structuredTitle = ['title', 'movieTitle', 'name']
    .map((key) => usableTitle(resolveTestAiDetailValue(details, key))).find(Boolean);
  // Only recognizable trailing inventory metadata is removed from the raw
  // fallback. Do not strip all numbers/years: 1917 and 2001 are film identities.
  const movieTitle = structuredTitle || usableTitle(input.title)
    .replace(/\s*[,;-]?\s*(?:CGC|Beckett|BGS|PSA|VGA|IGS|WATA)\s+(?:(?:graded?|certified)\s+)?\d+(?:\.\d+)?(?:\s+[A-Z+/-]+)?\s*$/i, '')
    .replace(/\s*\((?:(?:VHS|DVD|Blu[ -]?ray|4K(?:\s+UHD)?|UHD|LaserDisc|Betamax)\b[^)]*|(?:19|20)\d{2})\)\s*$/i, '')
    .replace(/\s+[,;-]?\s*(?:VHS|DVD|Blu[ -]?ray|4K\s+UHD|LaserDisc|Betamax)(?:\s+(?:19|20)\d{2})?\s*$/i, '')
    .trim();
  const definition = buildMarketplaceSearchDefinition({ ...input, title: movieTitle, itemDetails: { ...details, title: movieTitle } });
  if (!movieTitle || movieTitle.length > 240) return { ...definition, query: '', baseQuery: '', fallbackQueries: [] };
  const queries = [definition.query, definition.baseQuery, movieTitle]
    .map((query) => query.trim()).filter(Boolean)
    .filter((query, index, all) => all.findIndex((other) => other.toLowerCase() === query.toLowerCase()) === index);
  return { ...definition, query: queries[0] ?? '', fallbackQueries: queries.slice(1) };
}
