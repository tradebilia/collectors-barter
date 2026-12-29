import {
  AUTOGRAPH_SEARCH_DESIGNATION,
  buildComicsOriginalArtQueries,
  buildSportsCardTestAiCriteria,
  buildSportsCardTestAiQueries,
  buildStructuredItemQuery,
  buildVideoGameTestAiCriteria,
  normalizeTestAiGrade,
  parseTestAiDetails,
  resolveTestAiDetailValue,
  resolveTestAiGradingCompany,
  resolveTestAiYear,
} from './testAiCriteria';
import { isCertificationOnlyUnopenedProduct } from './testAiUnopenedProductCertification';

export type MarketplaceSearchDefinitionInput = {
  title: string;
  category: string;
  itemType?: string | null;
  grade?: string | null;
  condition?: string | null;
  certificationCompany?: string | null;
  itemDetails?: unknown;
};

export type MarketplaceSearchDefinition = {
  category: string;
  itemType: string;
  query: string;
  baseQuery: string;
  fallbackQueries: string[];
  designation: string | null;
  fieldsUsed: string[];
  marketContextOnly: boolean;
};

export type PokemonSoldCompsIdentityQueryInput = {
  category: string;
  itemType?: string;
  details: Record<string, unknown>;
  certificationCompany?: string;
  grade?: string;
};

const usablePokemonIdentityScalar = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  const text = String(value).trim().replace(/\s+/g, ' ');
  return !text || /^(?:unknown|other|n\/?a|none|null|undefined|nan|[-+]?infinity|raw|ungraded|unspecified|not specified|-)$/i.test(text)
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ? '' : text;
};

/** Original-card discovery only; never matching, visual or sale authority. */
export function buildPokemonSoldCompsIdentityQuery(input: PokemonSoldCompsIdentityQueryInput): string | null {
  const itemType = typeof input.itemType === 'string'
    ? input.itemType.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  if (input.category !== 'pokemon' || !['single_card', 'individual_card'].includes(itemType)
    || !input.details || typeof input.details !== 'object' || Array.isArray(input.details)) return null;
  const value = (...keys: string[]): string => {
    for (const key of keys) {
      const original = input.details[key];
      if (typeof original === 'number' && !Number.isFinite(original)) continue;
      const text = usablePokemonIdentityScalar(resolveTestAiDetailValue(input.details, key));
      if (text) return text;
    }
    return '';
  };
  const cardName = value('cardName', 'pokemonName', 'name');
  const cardNumber = value('cardNumber', 'cardNo', 'number');
  if (!cardName || !cardNumber) return null;
  const setName = value('setName', 'set', 'cardSet');
  const grade = usablePokemonIdentityScalar(input.grade);
  const company = usablePokemonIdentityScalar(input.certificationCompany);
  const gradingContext = grade ? [company, grade].filter(Boolean) : [];
  const query = [cardName, cardNumber, setName, ...gradingContext].filter(Boolean).join(' ');
  // Refuse oversized identities rather than truncating them into another card.
  return query.length <= 240 ? query : null;
}

/** Conditional Mercari Sold plan, separate from the source-neutral token ladder. */
export function buildMercariPokemonIdentityFallback(input: MarketplaceSearchDefinitionInput): string | null {
  const category = categoryName(input.category);
  const details = parseTestAiDetails(input.itemDetails);
  const certificationCompany = resolveTestAiGradingCompany(details, input.certificationCompany ?? '');
  const grade = normalizeTestAiGrade(input.grade, certificationCompany, category);
  const query = buildPokemonSoldCompsIdentityQuery({ category, itemType: input.itemType ?? undefined,
    details, certificationCompany, grade });
  const primary = buildMarketplaceSearchDefinition(input).query;
  return query && query.toLowerCase() !== primary.trim().toLowerCase() ? query : null;
}

function categoryName(category: string): string {
  return category.trim().toLowerCase().replace(/[- ]+/g, '_');
}

function itemTypeName(itemType: string | null | undefined): string {
  return String(itemType ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function normalizeVintageToyYear(value: unknown): string {
  const year = text(value);
  return /^\d{2}$/.test(year) ? `'${year}` : year;
}

function isVintageToyBoardGame(itemType: string): boolean {
  return /board_game|puzzle/.test(itemType);
}

function removeStandaloneYears(value: string): string {
  return value.replace(/\b(?:19|20)\d{2}\b/g, ' ').replace(/\s+/g, ' ').trim();
}

function unique(values: string[]): string[] {
  return [...new Set(values.map(text).filter(Boolean))];
}
function searchTokens(value: string): Set<string> {
  return new Set(value.toLowerCase().match(/[a-z0-9]+/g) ?? []);
}
/** Keep fallback tiers monotonic: every later query must remove criteria. */
export function filterMonotonicSearchFallbacks(primary: string, candidates: string[]): string[] {
  const result: string[] = [];
  let previous = text(primary);
  for (const rawCandidate of candidates) {
    const candidate = text(rawCandidate);
    if (!candidate || candidate === previous || result.includes(candidate)) continue;
    const previousTokens = searchTokens(previous), candidateTokens = searchTokens(candidate);
    const isStrictSubset = candidateTokens.size < previousTokens.size
      && [...candidateTokens].every((token) => previousTokens.has(token));
    if (!isStrictSubset) continue;
    result.push(candidate);
    previous = candidate;
  }
  return result;
}
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function removeSearchTerm(query: string, term: string): string {
  if (!term) return query;
  return query.replace(new RegExp(`\\s*${escapeRegExp(term)}\\s*`, 'gi'), ' ').replace(/\s+/g, ' ').trim();
}
function moveSearchTermToEnd(query: string, term: string): string {
  const withoutTerm = removeSearchTerm(query, term);
  return unique([withoutTerm, term]).join(' ').slice(0, 240).trim();
}
const NON_IDENTITY_TITLE_TOKENS = new Set([
  'new', 'used', 'mint', 'near', 'excellent', 'good', 'fair', 'poor', 'sealed', 'open', 'opened',
  'unopened', 'like', 'condition', 'blu', 'ray', 'dvd', 'vhs', 'cd', 'box', 'set', 'raw', 'graded',
  'authentic', 'authenticated', 'signed', 'autograph', 'psa', 'bgs', 'cgc', 'sgc', 'pcgs', 'ngc',
  'wata', 'afa', 'jsa', 'coa', 'holo', 'holofoil', 'english', 'japanese', 'german', 'french',
  'disney', 'pin', 'pins', 'movie', 'film', 'game', 'video',
]);
function meaningfulTitleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\b/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !NON_IDENTITY_TITLE_TOKENS.has(token));
}
function ensureIdentityAnchor(baseQuery: string, title: string): string {
  const normalizedBase = baseQuery.toLowerCase();
  const identityTokens = meaningfulTitleTokens(title);
  if (!identityTokens.length || identityTokens.some((token) => new RegExp(`\\b${token.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'i').test(normalizedBase))) return baseQuery;
  return unique([title, baseQuery]).join(' ').slice(0, 240).trim();
}

function appendSearchContext(baseQuery: string, input: MarketplaceSearchDefinitionInput, details: Record<string, any>): string {
  const cert = resolveTestAiGradingCompany(details, input.certificationCompany ?? '');
  const category = categoryName(input.category);
  const certificationOnly = isCertificationOnlyUnopenedProduct(input.itemType);
  const grade = certificationOnly ? '' : normalizeTestAiGrade(input.grade, cert, category);
  // Cosmetic condition is never a marketplace search term. Keep it available
  // to downstream candidate matching and valuation, but do not use it to
  // narrow retrieval. Unopened products retain certification, not numeric grade.
  const context = certificationOnly ? [cert] : cert && grade ? [cert, grade] : grade ? [grade] : [];
  return unique([baseQuery, ...context]).join(' ').slice(0, 240).trim();
}

/**
 * The single source-neutral marketplace search contract.
 * Providers may translate the resulting query into their own URL/API format,
 * but they must start with this same category/item-type identity definition.
 */
export function buildMarketplaceSearchDefinition(input: MarketplaceSearchDefinitionInput): MarketplaceSearchDefinition {
  const category = categoryName(input.category);
  const itemType = itemTypeName(input.itemType);
  const details = parseTestAiDetails(input.itemDetails);
  const value = (...keys: string[]) => keys.map((key) => resolveTestAiDetailValue(details, key)).find(Boolean) ?? '';
  const cert = resolveTestAiGradingCompany(details, input.certificationCompany ?? '');
  const grade = isCertificationOnlyUnopenedProduct(input.itemType) ? '' : text(input.grade);
  const fieldsUsed: string[] = [];
  let designation: string | null = null;
  let marketContextOnly = false;
  let baseTerms: string[] = [];
  let fallbackQueries: string[] = [];
  let vintageToyModelNumber = '';

  if (category === 'cert_direct') {
    baseTerms = [input.title];
    fieldsUsed.push('prebuilt certificate query');
  } else if (category === 'comics' && itemType === 'original_art') {
    const queries = buildComicsOriginalArtQueries(input.itemDetails, input.title);
    baseTerms = [queries[0] ?? input.title];
    fallbackQueries = queries.slice(1);
    marketContextOnly = true;
    fieldsUsed.push('artist', 'artwork title / character', 'art type', 'comic title', 'issue number');
  } else if (category === 'sports_cards') {
    baseTerms = [buildSportsCardTestAiCriteria(details, input.itemType ?? '')];
    fieldsUsed.push('year', 'manufacturer', 'sport', 'player/card identity', 'card number or product identity');
    fallbackQueries = buildSportsCardTestAiQueries(details, input.title, cert, grade, input.itemType ?? '');
  } else if (category === 'comics') {
    const comicTitle = value('comicTitle', 'series', 'title') || input.title;
    const issueNumber = value('issueNumber', 'issueNo', 'issue');
    baseTerms = [comicTitle, issueNumber ? issueNumber.replace(/^#/, '') : '', value('year', 'publicationYear', 'issueYear'), value('publisher'), value('variant')];
    fieldsUsed.push('comic title', 'issue number', 'year', 'publisher', 'variant');
  } else if (category === 'video_games') {
    baseTerms = [buildVideoGameTestAiCriteria(details, input.title)];
    fieldsUsed.push('release year', 'game title', 'platform');
  } else if (category === 'movies') {
    baseTerms = [value('title', 'movieTitle', 'name') || input.title, value('format')];
    fieldsUsed.push('movie title', 'format');
  } else if (category === 'autographs') {
    designation = AUTOGRAPH_SEARCH_DESIGNATION;
    baseTerms = [designation, value('signer') || input.title, value('signedItemType'), value('authenticationCompany', 'customAuthenticationCompany'), value('inscription', 'inscriptionText', 'personalization')];
    fieldsUsed.push('signer', 'signed item type', 'authentication company', 'inscription');
    marketContextOnly = true;
  } else if (category === 'pokemon') {
    baseTerms = [value('year'), value('editionEra'), value('cardName', 'pokemonName', 'name'), value('cardNumber', 'cardNo', 'number'), value('finish', 'finishVariant'), value('cardType', 'mechanic'), value('language')];
    fieldsUsed.push('year', 'edition/era', 'card name', 'card number', 'finish', 'card type/mechanic', 'language');
  } else if (category === 'vintage_toys') {
    const boardGame = isVintageToyBoardGame(itemType);
    vintageToyModelNumber = value('setNumber', 'modelNumber', 'catalogNumber');
    baseTerms = [boardGame ? '' : normalizeVintageToyYear(value('year')), value('toyName', 'toyNameCharacter', 'vehicleName', 'playsetName', 'gamePuzzleName', 'modelKitName') || input.title, value('brand', 'franchise'), value('line'), value('version', 'variant'), vintageToyModelNumber];
    fieldsUsed.push(...(boardGame ? [] : ['year']), 'toy identity', 'brand/franchise', 'line', 'version/variant', 'model/item number');
  } else if (category === 'disney_pins') {
    baseTerms = ['Disney Pins', value('character'), value('pinName', 'name'), value('edition', 'variant')];
    fieldsUsed.push('character', 'pin name', 'edition/variant');
  } else if (category === 'stamps') {
    baseTerms = [value('year'), value('scottNumber', 'catalogNumber'), value('denomination'), value('country'), value('series'), value('perforation'), value('watermark'), value('overprintSurcharge')];
    fieldsUsed.push('year', 'catalog/Scott number', 'denomination', 'country', 'series', 'perforation', 'watermark', 'overprint/surcharge');
  } else if (category === 'music') {
    baseTerms = [value('releaseTitle', 'album'), value('artist', 'performer'), value('releaseYear'), value('catalogNumber'), value('pressingDetails')];
    fieldsUsed.push('release title', 'artist', 'release year', 'catalog number', 'pressing details');
  } else if (category === 'coins') {
    baseTerms = [value('year'), value('denomination'), value('series', 'coinSeries', 'name', 'subject'), value('mintMark', 'mint'), value('country'), value('variety'), value('designation')];
    fieldsUsed.push('year', 'denomination', 'series', 'mint mark', 'country', 'variety', 'designation');
  } else {
    baseTerms = [buildStructuredItemQuery(category, details, [], input.itemType ?? '') || input.title];
    fieldsUsed.push('category-defined structured identity fields');
  }

  const searchTitle = category === 'vintage_toys' && isVintageToyBoardGame(itemType)
    ? removeStandaloneYears(input.title.trim())
    : input.title.trim();
  const structuredBaseQuery = unique(baseTerms).join(' ').trim() || searchTitle;
  const baseQuery = ensureIdentityAnchor(structuredBaseQuery, searchTitle);
  const builtQuery = category === 'cert_direct'
    ? input.title.trim()
    : appendSearchContext(baseQuery, input, details);
  const query = category === 'vintage_toys' && vintageToyModelNumber
    ? moveSearchTermToEnd(builtQuery, vintageToyModelNumber)
    : builtQuery;
  const autographFallbacks = category === 'autographs'
    ? [
      unique([
        designation ?? AUTOGRAPH_SEARCH_DESIGNATION,
        value('signer') || input.title,
        value('signedItemType'),
        value('authenticationCompany', 'customAuthenticationCompany'),
      ]).join(' '),
      unique([
        designation ?? AUTOGRAPH_SEARCH_DESIGNATION,
        value('signer') || input.title,
        value('signedItemType'),
      ]).join(' '),
    ]
    : [];
  const vintageToyModelFallback = category === 'vintage_toys' && vintageToyModelNumber
    ? removeSearchTerm(query, vintageToyModelNumber)
    : '';
  const noiseFreeTitle = searchTitle.replace(/\bnew\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const standardFallbacks = category === 'autographs' ? [] : unique([vintageToyModelFallback, query, noiseFreeTitle, searchTitle, baseQuery]);
  // The primary query is returned separately as `query`. Keep this list to
  // distinct fallback forms only so adapters and the UI never label the
  // primary query as “Fallback 1”.
  const explicitOriginalArtLadder = category === 'comics' && itemType === 'original_art';
  const mergedFallbacks = (explicitOriginalArtLadder
    ? unique(fallbackQueries)
    : filterMonotonicSearchFallbacks(query, unique([...fallbackQueries, ...autographFallbacks, ...standardFallbacks])))
    .slice(0, 10);

  return {
    category,
    itemType,
    query,
    baseQuery,
    fallbackQueries: mergedFallbacks,
    designation,
    fieldsUsed,
    marketContextOnly,
  };
}
