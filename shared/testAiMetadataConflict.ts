import { titleContainsValue } from "./testAiTitleEvidence";
import { extractCandidateStructuredMetadata, meaningfulMetadataText, readMetadataValue, metadataBooleanState, collectOriginalMetadataObservations, STRUCTURED_GRADE_ALIASES } from './testAiMetadataValues';
import { compareComparableGrades, findStructuredGradeConflict, parseSourceGradeFromTitle } from './testAiGradeComparison';
import { comparePokemonCardNumbers, parsePokemonCardNumber, readPokemonCardNumbersFromTitle } from './testAiPokemonCardNumber';
import { parseToyNumericValue, extractToyNumericTitleEvidence, type ToyNumericField } from './testAiToyNumericEvidence';
import { autographAuthenticatorsEquivalent } from './testAiAutographAuthentication';
import { resolveVideoGameConsole, videoGameConsoleFromTitle } from './testAiVideoGameConsoleRegistry';
import { stampDenominationsEquivalent } from './testAiStampDenomination';
import { stampCertificateMetadataFieldText, stampCertificateMetadataText } from './testAiStampCertificateDate';
import { normalizeStampHingeFamily, stampHingeFamilyFromText, normalizeStampStatus as stampMintComparable } from './testAiStampStatus';
import { attachedStampPairAssessment } from './testAiStampPair';
import { compareCoinMintMarks, isUsCoinMintContext } from './testAiCoinMint';
import { coinDenominationObservations, isUsCoinHalfDollarDenomination, isUsCoinOneCentDenomination } from './testAiCoinDenomination';
import { assessSingleCoinIdentity, parseCoinCoreIdentities, coinSubtypeValues, COIN_IDENTITY_ALIASES } from './testAiCoinIdentity';
import { assessVintageToyFieldEvidence, VINTAGE_TOY_FIELD_ALIASES, type VintageToyEvidenceField } from './testAiVintageToyFieldEvidence';
import { isExplicitMultiItemListing, isSportsCardSerialOrParallelNotation } from './testAiMarketplaceCandidate';
import { titleCertificationCompany } from './testAiExplicitGradingState';
import { assessSportsCardCertificationSeal } from './testAiSportsCardCertificationSeal';
import { canonicalSportsCardGradingCompany, canonicalSportsCardSport, sportsCardSportsAgree, canonicalSportsCardManufacturer, canonicalSportsCardSetName, canonicalSportsCardPlayer, assessSportsCardMetadataField } from './testAiSportsCardMetadata';
import { assessSportsCardAutograph, assessSportsCardSeal } from './testAiSportsCardSubjectEvidence';
import { assessSportsCardNumber, sportsCardSeasonSpans } from './testAiSportsCardTitleEvidence';
import { assessSportsCardOfferedProduct } from './testAiSportsCardOfferedProduct';
import { pokemonSemanticFieldSupported, pokemonSemanticMetadataConflicts } from './testAiPokemonSemanticIdentity';
import { pokemonOriginalNumberGradeConflicts } from './testAiPokemonOriginalEvidence';
export type MetadataConflict = {
  field: string;
  targetValue: string;
  candidateValue: string;
  reason: string;
};

type MetadataRecord = Record<string, unknown>;

const FIELD_ALIASES: Record<string, string[]> = {
  grade: [...STRUCTURED_GRADE_ALIASES],
  manufacturer: ['manufacturer', 'brand', 'maker'],
  brand: ['brand', 'manufacturer', 'maker'],
  series: ['series', 'setName', 'set', 'toyLine'],
  setName: ['setName', 'series', 'set'],
  edition: ['edition', 'editionEra', 'releaseType'],
  variant: ['variant', 'parallel', 'finish', 'holoType', 'printing'],
  parallel: ['parallel', 'parallelVariation', 'variant', 'finish', 'printing'],
  parallelVariation: ['parallelVariation', 'parallel', 'variant', 'finish', 'printing'],
  gradeQualifier: ['gradeQualifier', 'qualifier', 'gradeDesignation', 'labelDesignation'],
  certificationLabelStatus: ['certificationLabelStatus', 'labelStatus', 'labelColor', 'cgcLabel'],
  labelNotation: ['labelNotation', 'restorationDetail', 'labelNote'],
  designation: ['designation', 'coinDesignation'],
  upc: ['upc', 'UPC', 'barcode', 'barCode', 'ean', 'gtin', 'productUpc'],
  perforation: ['perforation', 'perf'],
  watermark: ['watermark', 'watermarkType'],
  overprintSurcharge: ['overprintSurcharge', 'overprint', 'surcharge'],
  pressingDetails: ['pressingDetails', 'matrixRunout', 'runout', 'pressing'],
  serialNumber: ['serialNumber', 'serial', 'printRun'],
  packaging: ['packagingType', 'packageType', 'sealedStatus', 'completeness'],
  sealedStatus: ['sealedStatus', 'packageStatus'],
  gradingCompany: ['gradingCompany', 'certificationCompany', 'grader'],
  cardNumber: ['cardNumber', 'number'],
  issueNumber: ['issueNumber', 'number'],
  catalogNumber: ['catalogNumber', 'catalogNo', 'catalog'],
  platform: ['platform', 'console'],
  releaseYear: ['releaseYear', 'year'],
  issueYear: ['issueYear', 'year'],
  hinged: ['hinged', 'hingeStatus'],
  hingeStatus: ['hingeStatus', 'hinged'],
};

const CATEGORY_FIELDS: Record<string, string[]> = {
  sports_cards: ['player', 'year', 'manufacturer', 'brand', 'series', 'setName', 'sport', 'team', 'league', 'cardNumber', 'rookieStatus', 'parallel', 'serialNumber', 'variant', 'gradeQualifier', 'gradingCompany', 'grade'],
  pokemon: ['cardName', 'setName', 'series', 'cardNumber', 'rarity', 'language', 'finish', 'finishVariant', 'cardType', 'mechanic', 'holoType', 'variant', 'year', 'gradeQualifier', 'gradingCompany', 'grade', 'sealedStatus'],
  coins: ['country', 'denomination', 'year', 'mintMark', 'variety', 'series', 'metal', 'strike', 'designation', 'gradingCompany', 'grade'],
  comics: ['publisher', 'series', 'issueNumber', 'volume', 'variant', 'edition', 'printing', 'certificationLabelStatus', 'labelNotation', 'gradingCompany', 'grade', 'distributionType'],
  video_games: ['gameTitle', 'platform', 'edition', 'region', 'releaseType', 'sealedStatus', 'publisher', 'catalogNumber', 'upc', 'gradingCompany', 'grade'],
  stamps: ['country', 'catalogNumber', 'denomination', 'issueYear', 'year', 'perforation', 'watermark', 'overprintSurcharge', 'variety', 'gradingCompany', 'grade'],
  movies: ['title', 'format', 'releaseYear', 'edition', 'releaseType', 'gradingCompany', 'grade'],
  autographs: ['signer', 'signedItemType', 'authenticationCompany', 'certificationNumber', 'year', 'edition'],
  disney_pins: ['character', 'pinName', 'series', 'releaseEvent', 'editionSize', 'limitedEdition', 'year'],
  vintage_toys: ['brand', 'manufacturer', 'toyLine', 'character', 'productType', 'year', 'version', 'packagingType', 'sealedStatus', 'completeness', 'gradingCompany', 'grade'],
  music: ['artist', 'releaseTitle', 'format', 'recordLabel', 'catalogNumber', 'country', 'pressing', 'pressingDetails', 'year'],
};

function key(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[’']/g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function compact(value: unknown): string {
  return key(value).replace(/[^a-z0-9]+/g, '');
}
function comicPublisherComparable(value: unknown): string {
  const normalized = key(value);
  const aliases: Array<[RegExp, string]> = [
    [/^marvel(?: comics)?$/, 'marvel'],
    [/^dc(?: comics)?$/, 'dc'],
    [/^image(?: comics)?$/, 'image'],
    [/^idw(?: publishing)?$/, 'idw'],
    [/^dark horse(?: comics)?$/, 'dark horse'],
  ];
  return aliases.find(([pattern]) => pattern.test(normalized))?.[1] ?? normalized;
}
function identityTokens(value: unknown): Set<string> {
  return key(value).replace(/\bscratch\s+(?:the\s+)?cat\b/g, 'scratch cat').replace(/[^a-z0-9]+/g, ' ').split(/\s+/)
    .filter(token => token && !/^(?:the|of|a|an|and|at)$/i.test(token))
    .reduce((tokens, token) => tokens.add(token), new Set<string>());
}
function toyIdentityConfirmedByTitle(targetValue: string, candidateValue: string, title: string): boolean {
  const target = identityTokens(targetValue), candidate = identityTokens(candidateValue), titleTokens = identityTokens(title);
  const scratchCatTitleMatch = /\bscratch\s+(?:the\s+)?cat\b/i.test(targetValue)
    && /\bscratch\s+(?:the\s+)?cat\b/i.test(title);
  return scratchCatTitleMatch || target.size > 0 && candidate.size > 0
    && [...target].every(token => candidate.has(token))
    && [...target].every(token => titleTokens.has(token));
}

/**
 * A transported marketplace conflict summary is not a new Franchise fact.
 * Keep this equivalence deliberately narrow: Batman and its related Animated
 * Series label, plus Masters of the Universe/MOTU/He-Man, are compatible;
 * unrelated values such as Marvel remain genuine contradictions.
 */
export function vintageToyFranchiseConflictIsBenign(targetValue: unknown, candidateValue: unknown): boolean {
  const target = compact(targetValue);
  const rawCandidate = String(candidateValue ?? '');
  const observed = [...rawCandidate.matchAll(/(?:franchise|series|title)\.value\s*=\s*([^;)]+)/gi)]
    .map(match => compact(match[1]))
    .filter(Boolean);
  const candidates = observed.length ? observed : [compact(candidateValue)];
  const batman = new Set(['batman', 'theanimatedseries']);
  const mastersUniverse = new Set(['mastersoftheuniverse', 'motu', 'heman']);
  const compatible = target === 'batman' ? batman : target === 'mastersoftheuniverse' ? mastersUniverse : null;
  return Boolean(compatible && candidates.length > 0 && candidates.every(value => compatible.has(value)));
}

/** U.S. inventory convention: bare 1 and Dollar labels are one dollar. */
export function usCoinOneDollarEquivalent(value: unknown): boolean {
  const text = String(value ?? '').trim().toLowerCase().replace(/[-‐‑‒–—―]+/g, ' ').replace(/\s+/g, ' ');
  return /^(?:\$\s*1(?:\.0+)?|1(?:\.0+)?(?:\s+dollars?)?|1d|one\s+dollars?|dollar)$/.test(text);
}
/** Mexico-specific bullion convention: inventory denomination `1` may mean one Onza. */
export function mexicanCoinOneOnzaEquivalent(value: unknown): boolean {
  const text = String(value ?? '').trim().toLowerCase().replace(/[-‐‑‒–—―]+/g, ' ').replace(/\s+/g, ' ');
  return /^(?:1(?:\.0+)?|one|1\s*(?:oz|ounce|ounces|onza|onzas)|one\s*(?:oz|ounce|ounces|onza|onzas))$/.test(text);
}
function isUnitedStatesCountry(value: unknown): boolean {
  return /^(?:us|u s|usa|u s a|united states|united states of america)$/.test(key(value));
}

function isBroadSingleStampFormat(value: unknown): boolean {
  if (/^(?:single|single(?:hinged|unhinged)|singlestamp|singlestamp(?:hinged|unhinged|mnh)|rawstamp|rawsinglestamp|stamp)$/.test(compact(value))) return true;
  // A known hinge detail does not turn a generic single-stamp category into
  // an explicit count. Do not admit arbitrary suffixes or other product forms.
  const detail = key(value).match(/^(?:raw )?single(?: stamp)? (.+)$/)?.[1];
  return Boolean(detail && normalizeStampHingeFamily(detail));
}

const VIDEO_GAME_PLATFORM_ALIASES: Record<string, string[]> = {
	nes: ['nes', 'nintendo', 'nintendones', 'nintendoentertainmentsystem'],
	snes: ['snes', 'supernintendo', 'supernintendoentertainmentsystem'],
	n64: ['n64', 'nintendo64'],
	gamecube: ['gamecube', 'gcn', 'ngc', 'nintendogamecube'],
	wii_u: ['wiiu', 'nintendowiiu'],
	wii: ['wii', 'nintendowii'],
	switch: ['switch', 'ns', 'nintendoswitch'],
	switch_2: ['switch2', 'ns2', 'nintendoswitch2'],
	gb: ['gb', 'gameboy', 'nintendogameboy'],
	gbc: ['gbc', 'gameboycolor', 'nintendogameboycolor'],
	gba: ['gba', 'gameboyadvance', 'nintendogameboyadvance'],
	ds: ['ds', 'nds', 'nintendods'],
	'3ds': ['3ds', 'nintendo3ds'],
	ps1: ['ps', 'ps1', 'psone', 'playstation', 'playstation1', 'sonyplaystation', 'sonyplaystation1'],
	ps2: ['ps2', 'playstation2', 'sonyplaystation2'],
	ps3: ['ps3', 'playstation3', 'sonyplaystation3'],
	ps4: ['ps4', 'playstation4', 'sonyplaystation4'],
	ps5: ['ps5', 'playstation5', 'sonyplaystation5'],
	psp: ['psp', 'playstationportable', 'sonyplaystationportable'],
	ps_vita: ['psvita', 'vita', 'psv', 'playstationvita', 'sonyplaystationvita'],
	xbox: ['xbox', 'microsoftxbox'],
	xbox_360: ['xbox360', 'x360', 'microsoftxbox360'],
	xbox_one: ['xboxone', 'xb1', 'xone', 'microsoftxboxone'],
	xbox_series: ['xboxseries', 'xboxseriesxs', 'xboxseriesx', 'xss', 'microsoftxboxseries', 'microsoftxboxseriesxs', 'microsoftxboxseriesx'],
	genesis: ['genesis', 'segagenesis', 'megadrive', 'segamegadrive'],
  saturn: ['saturn', 'segasaturn'],
	dreamcast: ['dreamcast', 'dc', 'segadreamcast'],
  game_gear: ['gamegear', 'segagamegear'],
  atari_2600: ['atari2600'],
};

const VIDEO_GAME_PLATFORM_LABELS: Record<string, string> = {
	nes: 'NES', snes: 'SNES', n64: 'Nintendo 64', gamecube: 'GameCube', wii_u: 'Wii U', wii: 'Wii',
	switch: 'Nintendo Switch', switch_2: 'Nintendo Switch 2', gb: 'Game Boy', gbc: 'Game Boy Color', gba: 'Game Boy Advance', ds: 'Nintendo DS', '3ds': 'Nintendo 3DS',
	ps1: 'PlayStation', ps2: 'PlayStation 2', ps3: 'PlayStation 3', ps4: 'PlayStation 4', ps5: 'PlayStation 5',
	psp: 'PSP', ps_vita: 'PS Vita', xbox: 'Xbox', xbox_360: 'Xbox 360', xbox_one: 'Xbox One', xbox_series: 'Xbox Series', genesis: 'Sega Genesis',
  saturn: 'Sega Saturn', dreamcast: 'Dreamcast', game_gear: 'Game Gear', atari_2600: 'Atari 2600',
};

function titlePlatformMatches(value: unknown): string[] {
  const normalized = compact(value);
  if (!normalized) return [];
  return Object.entries(VIDEO_GAME_PLATFORM_ALIASES)
    .flatMap(([canonical, aliases]) => aliases
      .filter(alias => alias !== 'nintendo' && normalized.includes(alias))
      .map(alias => ({ canonical, alias })))
    .sort((left, right) => right.alias.length - left.alias.length)
    .map(({ canonical }) => canonical);
}

/** Resolves the platform actually stated by a Video Games title. Parenthetical platform text wins over series/branding text. */
export function videoGamePlatformFromTitle(title: unknown): string | null {
  const raw = String(title ?? '');
  if (/\b(?:unidentified|unknown|mystery|unbranded)\b/i.test(raw)) return null;
  const registryEntry = videoGameConsoleFromTitle(raw);
  if (registryEntry) {
    if (compact(registryEntry.shortName) === 'nes') return 'NES';
    return registryEntry.fullName.replace(/^(?:Nintendo|Sony|Microsoft|Sega|Atari|NEC|SNK|Panasonic|Philips|Commodore)\s+/i, '');
  }
  const parenthetical = [...raw.matchAll(/\(([^)]*)\)/g)].flatMap(match => titlePlatformMatches(match[1]));
  const canonical = parenthetical[0] ?? titlePlatformMatches(raw)[0];
  return canonical ? VIDEO_GAME_PLATFORM_LABELS[canonical] ?? canonical : null;
}

export function videoGamePlatformComparable(value: unknown): string {
  const registryEntry = resolveVideoGameConsole(value);
  if (registryEntry) {
    if (compact(registryEntry.shortName) === 'nes') return 'nes';
    const registryLabel = registryEntry.fullName.replace(/^(?:Nintendo|Sony|Microsoft|Sega|Atari|NEC|SNK|Panasonic|Philips|Commodore)\s+/i, '');
    const canonicalKey = Object.entries(VIDEO_GAME_PLATFORM_ALIASES).find(([, aliases]) =>
      aliases.includes(compact(registryEntry.shortName)) || aliases.includes(compact(registryLabel)),
    )?.[0];
    return canonicalKey ?? compact(registryLabel);
  }
  const normalized = compact(value);
  for (const [canonical, aliases] of Object.entries(VIDEO_GAME_PLATFORM_ALIASES)) {
    if (aliases.includes(normalized)) return canonical;
  }
  return normalized;
}

function musicFormatComparable(value: unknown): string {
  const normalized = compact(value);
  if (['cassette', 'cassettetape', 'audiocassette'].includes(normalized)) return 'cassettetape';
  if (['cd', 'compactdisc', 'compactdisk'].includes(normalized)) return 'compactdisc';
  if (['vinyl', 'vinylrecord', 'record', 'lp', 'ep'].includes(normalized)) return 'vinylrecord';
  if (['8track', '8tracktape', 'eighttrack', 'eighttracktape'].includes(normalized)) return '8tracktape';
  return normalized;
}
function musicRecordSizeComparable(value: unknown): string {
  const raw = key(value).replace(/″/g, '"');
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)$/i);
  return match ? `${Number(match[1])}inch` : compact(value);
}

function musicRecordLabelComparable(value: unknown): string {
  const normalized = key(value);
  // eBay Active can return an expanded label string such as
  // "Geffen Records, Gef". The trailing provider abbreviation is not a
  // second label; it is duplicate marketplace metadata for Geffen.
  if (/\b(?:dgc|dgcc|geffen(?:\s+records?)?)\b/i.test(normalized)) return 'geffenrecords';
  if (/\bcapital\s+records?\b/i.test(normalized)) return 'capitolrecords';
  return compact(value);
}
function musicEditionComparable(value: unknown): string {
  const normalized = compact(value);
  const hasFirstEditionOrPressing = /(?:1stedition|firstedition|1stpressing|firstpressing)/.test(normalized);
  const hasCompetingPressing = /(?:2nd|second|3rd|third|4th|fourth|5th|fifth|reissue|later)pressing/.test(normalized);
  if (hasFirstEditionOrPressing && !hasCompetingPressing) return 'firstpressing';
  return normalized;
}
function musicArtistComparable(value: unknown): string {
  // Marketplace metadata may qualify an artist with a release region, such
  // as “Nirvana (US)”. That suffix is not a different artist identity.
  const withoutRegion = key(value).replace(/\s*\((?:us|usa|uk|gb|ca|canada|au|australia|jp|japan|de|germany|fr|france|it|italy|es|spain|eu|europe|nl|netherlands)\)\s*$/i, '');
  return compact(withoutRegion);
}

/** Compare exact normalized Autographs authentication-company aliases. */
export function autographAuthenticationCompaniesEquivalent(left: unknown, right: unknown): boolean {
  return autographAuthenticatorsEquivalent(left, right);
}

function fieldComparable(field: string, value: string): string {
  if (/^(?:sealed|factorySealed|sealedStatus|sealStatus|complete|isComplete|completeness|completeInBox|originalPackaging|originalBoxIncluded|isGraded|graded)$/i.test(field)) {
    const state = metadataBooleanState(value);
    if (state) return state;
  }
  // Grade qualifiers carry punctuation facts (A+ is not A++ outside games).
  return /^(?:gradeQualifier|qualifier|gradeDesignation|labelDesignation|designation|coinDesignation)$/i.test(field)
    ? key(value).replace(/[^a-z0-9+]+/g, '')
    : compact(value);
}

/**
 * Marketplace sports-card set values often repeat the release year, e.g.
 * "1985 Topps" while inventory stores the set as "Topps". The year is a
 * separate identity field, so that prefix must not create a second set.
 * Keep this normalization narrow: "Topps Stadium Club" remains distinct
 * from "Topps" and genuine manufacturer/set conflicts still fail closed.
 */
function sportsCardSetComparable(value: string, allowGenericSetSuffix = false): string {
  return canonicalSportsCardSetName(value) ?? '';
}

function sportsCardSetValuesEquivalent(left: string, right: string, allowGenericSetSuffix = false): boolean {
  const normalizedLeft = sportsCardSetComparable(left, allowGenericSetSuffix);
  const normalizedRight = sportsCardSetComparable(right, allowGenericSetSuffix);
  return Boolean(normalizedLeft && normalizedRight && normalizedLeft === normalizedRight);
}

/** Sports Card manufacturer aliases are scoped here, not global metadata aliases. */
function sportsCardManufacturerComparable(value: unknown): string {
  return canonicalSportsCardManufacturer(value) ?? '';
}

function sportsCardManufacturerValuesEquivalent(left: unknown, right: unknown): boolean {
  const normalizedLeft = sportsCardManufacturerComparable(left);
  const normalizedRight = sportsCardManufacturerComparable(right);
  return Boolean(normalizedLeft && normalizedRight && normalizedLeft === normalizedRight);
}

function sportsCardManufacturerTitleMatches(targetValue: string, candidateTitle: string): boolean {
  const titleManufacturer = candidateTitle.match(/\b(?:UD|Upper Deck|OPC|O[- ]?Pee[- ]?Chee|Topps|The Topps Company|Panini(?: America)?|Fleer(?: Corporation| Corp)?|Don ?Russ|Bowman(?: Gum(?: Company)?)?|ITG|In[- ]The[- ]Game|Press ?Pass|Action ?Packed|SPA|SP Auth(?:entic)?|Pro ?Set|Sky ?Box)\b/i)?.[0];
  return Boolean(titleManufacturer && sportsCardManufacturerValuesEquivalent(targetValue, titleManufacturer));
}

function movieMaterialCondition(value: string): 'sealed' | 'for_parts' | 'damaged' | 'incomplete' | null {
  const normalized = key(value);
  if (/\b(?:sealed|factory sealed|unopened)\b/.test(normalized)) return 'sealed';
  if (/\b(?:for parts|parts only)\b/.test(normalized)) return 'for_parts';
  if (/\b(?:damaged|broken|unplayable)\b/.test(normalized)) return 'damaged';
  if (/\b(?:incomplete|missing (?:disc|disk|manual|insert|component|part)|disc only|disk only|case only)\b/.test(normalized)) return 'incomplete';
  return null;
}

function parseDetails(value: unknown): MetadataRecord {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as MetadataRecord;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as MetadataRecord : {};
  } catch {
    return {};
  }
}

function metadataValue(metadata: string, field: string): string {
  return metadata.match(new RegExp(`(?:^|;)\\s*${field}=([^;]*)`, 'i'))?.[1]?.trim() ?? '';
}

function targetDetails(metadata: string): MetadataRecord {
  return parseDetails(metadataValue(metadata, 'fullItemDetails') || metadataValue(metadata, 'itemDetails') || metadataValue(metadata, 'details'));
}

function firstValue(record: MetadataRecord, field: string): string {
  return readMetadataValue(record, FIELD_ALIASES[field] ?? [field]);
}

function sportsCardSeasonYears(value: string): number[] {
  return [...new Set(sportsCardSeasonSpans(value).flatMap(span => span.years))];
}

export function sportsCardSeasonYearMatch(targetSport: string, targetYear: string, candidateText: string): boolean {
  // Marketplace providers commonly transport Hockey as Ice Hockey or NHL.
  // Use the same narrow sport equivalence as the ordinary Sports Card field
  // comparison, while still limiting the season exception to Hockey or
  // Basketball and a single four-digit target year.
  if (!['basketball', 'hockey'].includes(sportsCardSportComparable(targetSport))
    || !/^\s*(?:18|19|20)\d{2}\s*$/.test(targetYear)) return false;
  return sportsCardSeasonYears(candidateText).includes(Number(targetYear.trim()));
}

/** Preserve a separately declared issue year or season, not only a first scalar. */
export function sportsCardOriginalYearConflicts(sport: string, targetYear: string, observation: string, title: string): boolean {
  if (!/^\d{4}$/.test(targetYear)) return false;
  if (/^\d{4}$/.test(observation)) {
    return observation !== targetYear && !(sportsCardSeasonYearMatch(sport, targetYear, title)
      && sportsCardSeasonYearMatch(sport, observation, title));
  }
  const declaresRange = /\b(?:18|19|20)\d{2}\s*(?:[-/–—]|to)\s*(?:18|19|20)?\d{2}\b/i.test(observation);
  if (!declaresRange) return false;
  if (!sportsCardSeasonYearMatch(sport, targetYear, observation)) return true;
  // When the title establishes a season, an original must not introduce a
  // different endpoint, even if the two ranges share the target year.
  return sportsCardSeasonYears(title).length > 0 && sportsCardSeasonYears(observation)
    .some(year => !sportsCardSeasonYearMatch(sport, String(year), title));
}

export function sportsCardSeasonSportContext(targetMetadata: string, candidateTitle: string, explicitSport: string): string {
  // A known explicit sport is authoritative, including sports that do not
  // qualify for the season exception. Only missing sport uses title fallback.
  if (meaningfulMetadataText(explicitSport)) return sportsCardSportComparable(explicitSport);
  const targetTitle = metadataValue(targetMetadata, 'title');
  const targetTitleSport = targetTitle.match(/\b(basketball|hockey)\b/i)?.[1];
  if (targetTitleSport) return targetTitleSport;
  return candidateTitle.match(/\b(basketball|hockey)\b/i)?.[1] ?? '';
}

/** Marketplace sport labels that name the same Sports Card sport. */
function sportsCardSportComparable(value: unknown): string {
  return (canonicalSportsCardSport(value) ?? '').toLowerCase();
}

function normalizeCategory(value: string): string {
  return key(value).replace(/ /g, '_');
}

function canonicalFields(metadata: string): MetadataRecord {
  const details = targetDetails(metadata);
  const fields: MetadataRecord = { ...details };
  for (const field of new Set(Object.values(FIELD_ALIASES).flat())) {
    const direct = meaningfulMetadataText(metadataValue(metadata, field));
    if (direct) fields[field] = direct;
  }
  fields.title = metadataValue(metadata, 'title');
  fields.category = metadataValue(metadata, 'category');
  fields.itemType = metadataValue(metadata, 'itemType');
  fields.grade = meaningfulMetadataText(metadataValue(metadata, 'grade')) || fields.grade;
  fields.certificationCompany = meaningfulMetadataText(metadataValue(metadata, 'certificationCompany')) || fields.certificationCompany;
  return { ...extractCandidateStructuredMetadata({ itemDetails: fields }), title: fields.title };
}

function candidateFields(candidate: MetadataRecord): MetadataRecord {
  return extractCandidateStructuredMetadata(candidate);
}

function isPokemonNumberField(field: string): boolean {
  return ['cardnumber', 'cardno', 'number'].includes(field.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/** Keep independent aliases/array observations; placeholders never become numbers. */
function declaredNumericValues(record: MetadataRecord, isField: (field: string) => boolean,
  parseValue: (value: unknown) => { raw: string } | null): string[] {
  const values: string[] = [];
  const seen = new WeakSet<object>();
  let remaining = 2048;
  const wrappers = new Set(['normalizedstructuredmetadata', 'structuredmetadata', 'soldcompsmetadata',
    'fullitemdetails', 'itemdetails', 'details', 'itemspecifics', 'specifics', 'aspects', 'metadata', 'rawmetadata']);
  const add = (value: unknown) => {
    for (const observation of Array.isArray(value) ? value.slice(0, 256) : [value]) {
      const parsed = parseValue(observation);
      if (parsed) values.push(parsed.raw);
    }
  };
  const visit = (value: unknown, depth: number): void => {
    if (depth > 6 || remaining-- <= 0) return;
    if (typeof value === 'string') {
      if (value.length <= 200000 && /^\s*[\[{]/.test(value)) {
        try { visit(JSON.parse(value), depth + 1); } catch { /* malformed wrapper is unknown */ }
      }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.slice(0, 256).forEach(child => visit(child, depth + 1));
      return;
    }
    const fields = value as MetadataRecord;
    const aspect = readMetadataValue(fields, ['name', 'key', 'label', 'propertyName']);
    if (isField(aspect)) {
      Object.entries(fields).filter(([field]) => /^(?:value|values|propertyvalue)$/i.test(field)).forEach(([, child]) => add(child));
    }
    for (const [field, child] of Object.entries(fields).slice(0, 512)) {
      if (isField(field)) add(child);
      if (wrappers.has(field.toLowerCase().replace(/[^a-z0-9]/g, ''))) visit(child, depth + 1);
    }
  };
  visit(record, 0);
  return [...new Set(values)];
}

function pokemonNumberValues(record: MetadataRecord): string[] {
  return declaredNumericValues(record, isPokemonNumberField, parsePokemonCardNumber);
}

const TOY_NUMERIC_ALIASES: Readonly<Record<'setNumber' | 'pieceCount', readonly string[]>> = {
  setNumber: ['setNumber', 'setNo', 'number'],
  pieceCount: ['pieceCount', 'pieces', 'numberOfPieces'],
};

function isToyNumericField(field: string): boolean {
  return Object.values(TOY_NUMERIC_ALIASES).flat().some(alias => compact(alias) === compact(field));
}

function toyNumericConflicts(targetMetadata: string, target: MetadataRecord, candidate: MetadataRecord,
  candidateRecord: MetadataRecord, candidateTitle: string): MetadataConflict[] {
  const conflicts: MetadataConflict[] = [];
  for (const [field, aliases] of Object.entries(TOY_NUMERIC_ALIASES)) {
    // Piece counts are supporting metadata, not item identity. Marketplace
    // feeds and manual entry frequently contain transcription errors, so a
    // count mismatch must remain visible to comparison/scoring but must not
    // prevent visual review or create a hard exclusion. LEGO set numbers are
    // still handled below as genuine identity evidence.
    if (field === 'pieceCount') continue;
    const numericField = field as ToyNumericField;
    const parse = (value: unknown) => parseToyNumericValue(value, numericField);
    const isField = (value: string) => aliases.some(alias => compact(alias) === compact(value));
    const targetTitle = extractToyNumericTitleEvidence(String(target.title ?? ''), numericField);
    const sourceTitle = extractToyNumericTitleEvidence(candidateTitle, numericField);
    const targetValues = [...new Set([
      ...declaredNumericValues(target, isField, parse),
      ...declaredNumericValues(targetDetails(targetMetadata), isField, parse),
      ...aliases.flatMap(alias => {
        const value = parse(metadataValue(targetMetadata, alias));
        return value ? [value.raw] : [];
      }),
      ...targetTitle.observations.map(value => value.raw),
    ])];
    const candidateValues = [...new Set([
      ...declaredNumericValues(candidateRecord, isField, parse),
      ...declaredNumericValues(candidate, isField, parse),
      ...sourceTitle.observations.map(value => value.raw),
    ])];
    const add = (targetValue: string, candidateValue: string, reason: string) => {
      if (!conflicts.some(conflict => conflict.field === field && conflict.targetValue === targetValue && conflict.candidateValue === candidateValue)) {
        conflicts.push({ field, targetValue, candidateValue, reason });
      }
    };
    const different = (left: string, right: string) => parse(left)?.value !== parse(right)?.value;
    targetValues.forEach(expected => candidateValues.forEach(observed => {
      if (different(expected, observed)) add(expected, observed, `${field} differs in explicit toy numeric evidence`);
    }));
    for (const values of [targetValues, candidateValues]) {
      values.forEach((value, index) => values.slice(index + 1).forEach(other => {
        if (different(value, other)) add(value, other, `${field} title or structured aliases declare contradictory values`);
      }));
    }
    if ((targetTitle.ambiguous || sourceTitle.ambiguous) && !conflicts.some(conflict => conflict.field === field)) {
      add(targetValues[0] ?? '', candidateValues.join(', '), `${field} title evidence is ambiguous; no numeric winner is selected`);
    }
  }
  return conflicts;
}

function pokemonNumberConflicts(targetValues: string[], candidateValues: string[], ambiguous: boolean): MetadataConflict[] {
  const conflicts: MetadataConflict[] = [];
  const add = (targetValue: string, candidateValue: string, reason: string) => {
    if (!conflicts.some(conflict => conflict.targetValue === targetValue && conflict.candidateValue === candidateValue)) {
      conflicts.push({ field: 'cardNumber', targetValue, candidateValue, reason });
    }
  };
  for (const targetValue of targetValues) {
    for (const candidateValue of candidateValues) {
      if (comparePokemonCardNumbers(targetValue, candidateValue) === 'different') {
        add(targetValue, candidateValue, 'Card/catalog number differs: candidate declares a different Pokémon card number, denominator or namespace');
      }
    }
  }
  for (const values of [targetValues, candidateValues]) {
    values.forEach((value, index) => values.slice(index + 1).forEach(other => {
      if (comparePokemonCardNumbers(value, other) === 'different') {
        add(value, other, 'Pokémon card-number title or structured aliases declare contradictory identities');
      }
    }));
  }
  if (ambiguous && !conflicts.length) {
    add(targetValues[0] ?? '', candidateValues.join(', '), 'candidate title has ambiguous opposed Pokémon card-number observations');
  }
  return conflicts;
}

function valueMatchesEvidence(value: string, evidence: string): boolean {
  const wanted = compact(value);
  const haystack = compact(evidence);
  return wanted.length >= 2 && (haystack.includes(wanted) || titleContainsValue(evidence, value));
}

function explicitNumberEvidence(field: string, value: string, title: string): boolean {
  const normalized = String(value).match(/\d+[A-Za-z]?/)?.[0];
  if (!normalized) return false;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (field === 'issueNumber') return new RegExp(`(?:issue|no\\.?|number|#)\\s*#?${escaped}\\b`, 'i').test(title);
  if (field === 'cardNumber' || field === 'catalogNumber') return new RegExp(`(?:card|card\\s*no\\.?|catalog|cat\\.?|#)\\s*#?${escaped}\\b`, 'i').test(title);
  return false;
}

function explicitGradeConflict(target: string, candidateTitle: string, category: string): string | null {
  const observed = parseSourceGradeFromTitle(candidateTitle, { category });
  return observed && compareComparableGrades(target, observed.comparable, { allowBareNumeric: true, category }) === 'different'
    ? observed.grade : null;
}

function isTitleEchoForIdentityField(field: string, candidateValue: string, candidateTitle: string): boolean {
  const normalizedField = field.toLowerCase().replace(/[_-]+/g, '');
  if (!['brand', 'manufacturer', 'maker'].includes(normalizedField)) return false;
  return Boolean(candidateValue && candidateTitle && compact(candidateValue) === compact(candidateTitle));
}

function isAmbiguousYearDeclaration(value: string): boolean {
  return new Set(value.match(/\b(?:17|18|19|20)\d{2}\b/g) ?? []).size > 1;
}

function isGradingCompanyField(field: string): boolean {
  return ['gradingcompany', 'certificationcompany', 'grader'].includes(field.toLowerCase().replace(/[_-]+/g, ''));
}

function printRunDenominator(value: string): string {
  return String(value).match(/\d+\s*\/\s*(\d{1,7})/)?.[1] ?? '';
}

function isIndividualCertificateOrHolderIdentifier(field: string): boolean {
  const normalized = field.toLowerCase().replace(/[_-]+/g, '');
  return /^(?:certification|certificate|cert|authentication|auth|coa)(?:number|id|identifier|code)?$/.test(normalized)
    || /^(?:holder|slab)(?:id|number|identifier|serial|barcode|qrcode|qr|tracking)?$/.test(normalized)
    || /^(?:grading|slab|holder)(?:barcode|qrcode|qr|tracking|serial)(?:id|number|code)?$/.test(normalized)
    || /^(?:(?:certification|certificate|cert|authentication|auth|coa|holder|slab|grading)?tracking)(?:id|number|identifier|code)?$/.test(normalized);
}


export type SportsCardNamedField = 'manufacturer' | 'setName' | 'player' | 'sport' | 'gradingCompany';
const SPORTS_NAMED_ALIASES: Record<SportsCardNamedField, string[]> = {
  manufacturer: ['manufacturer','brand','maker','Card Manufacturer','Brand Name'], setName: ['setName','set','cardSet','series'],
  player: ['player','athlete','subject','playerName','athleteName','Player/Athlete'], sport: ['sport','typedSport','Sport Type','league'],
  gradingCompany: ['gradingCompany','certificationCompany','grader','Professional Grader'],
};
/** A comparison view only: field labels, generic set form and player roles are not identity. */
export function compareSportsCardNamedValues(field: SportsCardNamedField, left: unknown, right: unknown): 'match'|'different'|'unknown' {
  if (field === 'sport') { const agrees = sportsCardSportsAgree(left,right); return agrees === null ? 'unknown' : agrees ? 'match' : 'different'; }
  const canonical = field === 'manufacturer' ? canonicalSportsCardManufacturer : field === 'setName' ? canonicalSportsCardSetName
    : field === 'player' ? canonicalSportsCardPlayer : canonicalSportsCardGradingCompany;
  const a=canonical(left), b=canonical(right);
  if(field==='gradingCompany'&&(a==='PSA/DNA'||b==='PSA/DNA'))return 'unknown';
  return !a || !b ? 'unknown' : a===b ? 'match' : 'different';
}
export function assessSportsCardOriginalNamedField(targetMetadata: string, candidate: MetadataRecord, field: SportsCardNamedField) {
  const aliases=SPORTS_NAMED_ALIASES[field];
  const targetInput={ fullItemDetails:targetDetails(targetMetadata), category:'sports_cards',
    ...Object.fromEntries(aliases.map(alias=>[alias,metadataValue(targetMetadata,alias)])),
    ...(field==='gradingCompany'?{certificationCompany:metadataValue(targetMetadata,'certificationCompany')}:{}) };
  const title=String(candidate.title??candidate.itemTitle??candidate.listingTitle??'');
  const assessment=assessSportsCardMetadataField({field,target:targetInput,candidate,
    targetTitle:metadataValue(targetMetadata,'title'),candidateTitle:title,category:'sports_cards'});
  const targetLedger=collectOriginalMetadataObservations(targetInput,'target'),candidateLedger=collectOriginalMetadataObservations(candidate,'candidate');
  const labels=aliases.flatMap(alias=>[compact(alias),`custom${compact(alias)}`]);
  const select=(ledger:typeof targetLedger)=>ledger.observations.filter(o=>labels.includes(o.normalizedLookupLabel)&&meaningfulMetadataText(o.rawScalar));
  const targetObservations=select(targetLedger),candidateObservations=select(candidateLedger);
  // Sports-only root aliases are admitted by the typed reader, not the generic registry.
  for (const [originals, typed] of [[targetObservations, assessment.targetObservations], [candidateObservations, assessment.candidateObservations]] as const) {
    for (const o of typed) if (o.sourceChannel === 'structured' && meaningfulMetadataText(o.raw)
      && !originals.some(original => original.physicalPath === o.physicalPath)) originals.push({
        inputSide: o.inputSide, originalField: o.originalField, normalizedLookupLabel: compact(o.originalField),
        rawScalar: o.raw as string, physicalPath: o.physicalPath, sourceChannel: 'structured', wrapperPriority: 0 });
  }
  let status=assessment.status;
  // A named unknown physical grader remains distinct; authentication-only PSA/DNA is not a card grader.
  if(field==='gradingCompany') {
    const physical=(value:unknown)=>{const canonical=canonicalSportsCardGradingCompany(value);return canonical==='PSA/DNA'?null:canonical;};
    const a=targetObservations.map(o=>physical(o.rawScalar)).filter(Boolean),b=candidateObservations.map(o=>physical(o.rawScalar)).filter(Boolean);
    if(new Set(a).size>1||new Set(b).size>1||a.some(x=>b.some(y=>x!==y)))status='different';
  }
  const witness=assessment.witness?.sourceChannel==='structured'?candidateObservations.find(o=>o.physicalPath===assessment.witness?.physicalPath):field==='sport'&&status==='match'?candidateObservations[0]:undefined;
  return {status,targetObservations,candidateObservations,witness,titleWitness:assessment.witness?.sourceChannel==='title'?assessment.witness:undefined,
    truncated:assessment.truncated||targetLedger.truncated||candidateLedger.truncated,assessment};
}

/** Legacy omitted-type cards retain explicit original identity, never set/box members. */
export function sportsCardPlayerComparisonScoped(targetMetadata: string, candidate: MetadataRecord): boolean {
  const type = normalizeCategory(metadataValue(targetMetadata, 'itemType'));
  if (/^(?:single_card|single|individual_card)$/.test(type)) return true;
  if (type) return false;
  const target = { fullItemDetails: targetDetails(targetMetadata), title: metadataValue(targetMetadata, 'title'), category: 'sports_cards' };
  const source = { ...candidate, category: 'sports_cards' };
  if ([target, source].some(input => {
    const offered = assessSportsCardOfferedProduct(input);
    return offered.conflicted || ['card_set', 'unopened_product', 'multi_item'].includes(offered.form);
  })) return false;
  const player = assessSportsCardOriginalNamedField(targetMetadata, candidate, 'player');
  return Boolean(assessSportsCardNumber(target).number && assessSportsCardNumber(candidate).number
    && player.targetObservations.length && player.candidateObservations.length);
}

/**
 * Returns only explicit, material conflicts. An absent candidate field is not
 * a conflict; this keeps provider omissions reviewable instead of fail-open or
 * fail-closed by guesswork.
 */
export function findMaterialMetadataConflicts(
  targetMetadata: string,
  candidate: MetadataRecord,
  options: { ignoreSubjectiveConditionDifferences?: boolean } = {},
): MetadataConflict[] {
  const target = canonicalFields(targetMetadata);
  const candidateRecord = candidateFields(candidate);
  const category = normalizeCategory(String(target.category ?? ''));
  const originalArtTarget = category === 'comics'
    && normalizeCategory(String(target.itemType ?? '')) === 'original_art';
  const boardGameTarget = category === 'vintage_toys'
    && /^(?:board_game(?:[_/].*)?|puzzle)$/.test(normalizeCategory(String(target.itemType ?? '')));
  const targetCondition = firstValue(target, 'condition');
  const targetIsGraded = /^(?:yes|true|graded)$/i.test(String(target.isGraded ?? '').trim())
    || (Boolean(firstValue(target, 'grade')) && !/^(?:unknown|n ?a|none|raw|ungraded|0(?:\.0+)?)$/i.test(firstValue(target, 'grade')) && Boolean(firstValue(target, 'gradingCompany')));
  const targetHasMaterialCondition = /\b(?:sealed|factory\s+sealed|for\s+parts|parts\s+only|unopened)\b/i.test(targetCondition);
  const targetHasExplicitSealedState = Boolean(firstValue(target, 'sealedStatus')) || targetHasMaterialCondition;
  const fields = [...new Set([
    ...(CATEGORY_FIELDS[category] ?? []),
    ...Object.keys(target).map(field => STRUCTURED_GRADE_ALIASES.some(alias => alias === field) ? 'grade' : field),
  ])].filter(field => ![
    'title',
    'category',
    'itemType',
    'isGraded',
    'fullItemDetails',
    'itemDetails',
    'details',
  ].includes(field)
    && !isGradingCompanyField(field)
    && !(category === 'disney_pins' && ['grade', 'gradingCompany', 'certificationCompany', 'grader'].includes(field))
    && !((options.ignoreSubjectiveConditionDifferences || targetIsGraded) && ['condition', 'mediaCondition'].includes(field))
    // Original Art value is anchored by artist and comic identity. Condition
    // is market context for the artwork, not a material identity conflict.
    && !(originalArtTarget && ['condition', 'mediaCondition'].includes(field))
    && !((options.ignoreSubjectiveConditionDifferences || targetIsGraded) && field === 'sealedStatus' && !targetHasExplicitSealedState)
    && !(category === 'music' && ['condition', 'mediaCondition'].includes(field))
    // Genre labels are broad marketplace classifications (for example Rock
    // versus Grunge), not exact release identity. Keep them informational.
    && !(category === 'music' && field === 'genre')
    // Sports Card product-form labels are scored/displayed descriptions, not
    // independent hard identity exclusions. Actual contents remain mandatory.
    && !(category === 'sports_cards' && /^(?:productformat|format|producttype)$/.test(compact(field)))
    // Disney Pins are identity-matched by the pin itself, character, series,
    // year, and edition facts; marketplace condition is informational only.
    && !(category === 'disney_pins' && ['condition', 'mediaCondition'].includes(field))
    // Working-feature status is optional operational context for Vintage Toys,
    // not a hard identity discriminator for visual matching.
    && !(category === 'vintage_toys' && /^(?:workingfeatures|features)$/.test(compact(field)))
    // Vehicle Type is descriptive marketplace metadata for Vintage Toys, not a
    // hard identity discriminator. It remains available to the category scorer
    // and metadata comparison builder, but never enters the shared hard-conflict
    // stream that can suppress visual review.
    && !(category === 'vintage_toys' && compact(field) === 'vehicletype')
    // Stamp perforation varies across listings. Keep its comparison and score,
    // but neither the canonical field nor its provider alias can veto identity.
    && !(category === 'stamps' && /^(?:perforation|perf)$/i.test(field))
    && !isIndividualCertificateOrHolderIdentifier(field));
  const originalCandidateTitle = String(
    candidate.title
      ?? candidate.itemTitle
      ?? candidate.listingTitle
      ?? candidate.name
      ?? candidate.productName
      ?? candidateRecord.title
      ?? candidateRecord.itemTitle
      ?? candidateRecord.listingTitle
      ?? '',
  );
  const candidateTitle = stampCertificateMetadataText(originalCandidateTitle, category);
  const sportsCardNotationSingle = isSportsCardSerialOrParallelNotation(originalCandidateTitle, targetMetadata)
    && !isExplicitMultiItemListing(candidate, targetMetadata);
  const sportsCardOriginalYears = category === 'sports_cards'
    ? collectOriginalMetadataObservations(candidate, 'candidate').observations
      .filter(observation => ['year', 'releaseyear', 'issueyear'].includes(observation.normalizedLookupLabel))
      .map(observation => meaningfulMetadataText(observation.rawScalar))
      .filter(Boolean) : [];
  const certificationSeal = assessSportsCardCertificationSeal(targetMetadata, candidate);
  const conflicts: MetadataConflict[] = [];
  if (category === 'sports_cards') {
    for (const field of Object.keys(SPORTS_NAMED_ALIASES) as SportsCardNamedField[]) {
      if (field === 'gradingCompany' && certificationSeal.scoped) continue;
      if (field === 'player' && !sportsCardPlayerComparisonScoped(targetMetadata, candidate)) continue;
      const assessment=assessSportsCardOriginalNamedField(targetMetadata,candidate,field);
      const manufacturerTitleFacts = field === 'manufacturer' ? assessment.assessment.candidateObservations
        .filter(observation => observation.sourceChannel === 'title' && observation.canonical)
        .map(observation => `title=${observation.raw}`).join('; ') : '';
      if (assessment.status==='different') conflicts.push({field,targetValue:String(assessment.targetObservations[0]?.rawScalar
        ?? (field === 'manufacturer' ? assessment.assessment.targetValue ?? 'Unknown' : '')),
        candidateValue:field==='player'&&!target.itemType&&assessment.candidateObservations.length===1
          ? String(assessment.candidateObservations[0].rawScalar??'')
          : assessment.candidateObservations.map(o=>`${o.physicalPath}=${o.rawScalar}`).join('; ')
            || (field === 'manufacturer' ? assessment.assessment.candidateValue || manufacturerTitleFacts || 'Unknown' : ''),
        reason:`${field} differs in independent original Sports Card evidence`});
    }
    const targetInput={...target,fullItemDetails:targetDetails(targetMetadata),title:String(target.title??''),category,itemType:target.itemType};
    const sourceInput={title:candidateTitle,description:candidate.description??candidate.shortDescription,raw:candidate,category};
    for(const [field,assess] of [['autograph',assessSportsCardAutograph],['factorySealed',assessSportsCardSeal]] as const) {
      if(field==='factorySealed' && certificationSeal.scoped)continue;
      const a=assess(targetInput),b=assess(sourceInput);
      if(a.state==='conflicted'||b.state==='conflicted'||(['yes','no'].includes(a.state)&&['yes','no'].includes(b.state)&&a.state!==b.state))conflicts.push({field,targetValue:a.state,candidateValue:b.state,reason:`${field} differs in original offered-item evidence`});
    }
    if(normalizeCategory(String(target.itemType??''))==='single_card') {
      const a=assessSportsCardNumber(targetInput),b=assessSportsCardNumber({...candidate,title:candidateTitle});
      if(a.state==='conflicted'||b.state==='conflicted'||(a.number&&b.number&&a.number!==b.number))conflicts.push({field:'cardNumber',targetValue:a.number??'',candidateValue:b.number??'Conflicting original card numbers',reason:'cardNumber differs in contextual original card identity evidence'});
    }
  }
  if (certificationSeal.negativeConflict && certificationSeal.pairedCertified) {
    conflicts.push({ field: 'factorySealed', targetValue: 'Yes (paired certification policy)',
      candidateValue: certificationSeal.negativeConflict, reason: 'explicit opened/unsealed or contents evidence conflicts with the certified unopened-product comparison' });
  }
  if (certificationSeal.companyConflict) {
    conflicts.push({ field: 'authenticationCompany', targetValue: certificationSeal.targetCompany?.value ?? 'Unknown',
      candidateValue: certificationSeal.candidateCompany?.value ?? 'Conflicting company aliases', reason: 'explicit authentication-company evidence differs independently of sealing' });
  }
  if (category === 'sports_cards') {
    const targetCompany = certificationSeal.scoped ? certificationSeal.targetCompany?.company ?? '' : firstValue(target, 'gradingCompany');
    const candidateCompany = certificationSeal.scoped ? certificationSeal.candidateCompany?.company ?? '' : firstValue(candidateRecord, 'gradingCompany') || titleCertificationCompany(candidateTitle);
    if (/^bbce$/i.test(candidateCompany) && (!targetCompany || !/^(?:bbce)$/i.test(targetCompany))) {
      conflicts.push({ field: certificationSeal.scoped ? 'authenticationCompany' : 'certificationCompany',
        targetValue: targetCompany || 'None / ungraded', candidateValue: 'BBCE',
        reason: certificationSeal.scoped
          ? 'candidate explicitly declares BBCE authentication-company evidence while the target is not BBCE-authenticated'
          : 'candidate explicitly declares BBCE certification/company evidence while the target is ungraded or not BBCE-certified' });
    }
  }
  const centCountry = readMetadataValue(target, ['country', 'issuingCountry']);
  const centTarget = readMetadataValue(target, ['denomination', 'coinDenomination']);
  const singleCoin = category === 'coins' && (!normalizeCategory(String(target.itemType ?? '')) || normalizeCategory(String(target.itemType ?? '')) === 'single_coin');
  const coinIdentity = singleCoin ? assessSingleCoinIdentity(target, target.title, candidate, originalCandidateTitle, centCountry) : null;
  if (category === 'coins' && isUsCoinOneCentDenomination(centTarget, centCountry)) {
    for (const value of coinDenominationObservations(candidate)) {
      if (!isUsCoinOneCentDenomination(value, centCountry)) conflicts.push({ field: 'denomination',
        targetValue: centTarget, candidateValue: value, reason: 'denomination differs in explicit provider metadata' });
    }
  }
  if (category === 'pokemon') {
    const targetTitleNumbers = readPokemonCardNumbersFromTitle(String(target.title ?? ''));
    const candidateTitleNumbers = readPokemonCardNumbersFromTitle(candidateTitle);
    const targetNumbers = [...new Set([
      ...pokemonNumberValues(target),
      ...pokemonNumberValues(targetDetails(targetMetadata)),
      ...['cardNumber', 'cardNo', 'number'].flatMap(field => {
        const parsed = parsePokemonCardNumber(metadataValue(targetMetadata, field));
        return parsed ? [parsed.raw] : [];
      }),
      ...targetTitleNumbers.observations.map(observation => observation.raw),
    ])];
    const candidateNumbers = [...new Set([
      ...pokemonNumberValues(candidateRecord),
      ...pokemonNumberValues(candidate),
      ...candidateTitleNumbers.observations.map(observation => observation.raw),
    ])];
    conflicts.push(...pokemonNumberConflicts(targetNumbers, candidateNumbers,
      targetTitleNumbers.ambiguous || candidateTitleNumbers.ambiguous));
    // Compare each original observation before projection priority or array
    // joining can hide aliases or turn equivalent duplicates into a conflict.
    // The helper checks independent dimensions as well as same-field values;
    // independent is not identity agreement, scoring or visual authority.
    const directFields = Object.fromEntries([...new Set([
      ...Object.values(FIELD_ALIASES).flat(), ...CATEGORY_FIELDS.pokemon,
      'pokemonName', 'character', 'cardSet', 'manufactureYear', 'Year Manufactured', 'condition',
    ])].flatMap(field => {
      const value = meaningfulMetadataText(metadataValue(targetMetadata, field));
      return value ? [[field, value]] : [];
    }));
    conflicts.push(...pokemonOriginalNumberGradeConflicts({
      ...directFields, fullItemDetails: targetDetails(targetMetadata),
    }, candidate, String(target.title ?? ''), originalCandidateTitle).conflicts);
    conflicts.push(...pokemonSemanticMetadataConflicts({
      ...directFields, fullItemDetails: targetDetails(targetMetadata),
      title: String(target.title ?? ''), category, itemType: target.itemType,
    }, candidate, originalCandidateTitle).filter(conflict => conflict.field !== 'condition'
      || !(options.ignoreSubjectiveConditionDifferences || targetIsGraded)
      || /\b(?:damaged|damage|opened|unsealed|resealed|broken seal|damaged seal)\b/i.test(`${conflict.targetValue} ${conflict.candidateValue}`)));
  }
  if (category === 'vintage_toys') {
    conflicts.push(...toyNumericConflicts(targetMetadata, target, candidate, candidateRecord, candidateTitle));
  }

  const stampPair = attachedStampPairAssessment(targetMetadata, candidate);
  if (stampPair.targetPair) {
    const targetHinge = readMetadataValue(target, ['hinged', 'hingeStatus']);
    const targetFamily = normalizeStampHingeFamily(targetHinge);
    for (const formatField of ['format', 'stampFormat', 'itemFormat']) {
      const candidateFormat = readMetadataValue(candidate, [formatField]) || readMetadataValue(candidateRecord, [formatField]);
      const candidateFamily = stampHingeFamilyFromText(candidateFormat);
      if (targetFamily && candidateFamily && targetFamily !== candidateFamily) {
        conflicts.push({ field: 'hingeStatus', targetValue: targetHinge, candidateValue: candidateFormat,
          reason: 'hinged versus unhinged differs in explicit provider format metadata' });
      }
    }
  }
  for (const field of fields) {
    if (category==='sports_cards' && /^(?:manufacturer|brand|maker|setName|set|cardSet|series|player|athlete|subject|playerName|athleteName|sport|typedSport|athleteRole|autograph|autographed|isAutographed|autographStatus|signed|isSigned|factorySealed|sealed|sealedStatus|sealStatus|opened|open|isOpened)$/i.test(field)) continue;
    if(category==='sports_cards' && /^(?:cardNumber|cardNo|number)$/i.test(field))continue;
    // Only the comparison state is reinterpreted; provider and target facts stay intact.
    if (certificationSeal.derived && /^(?:sealed|factorySealed|sealedStatus|sealStatus|packageStatus)$/i.test(field)) continue;
    // The scoped assessment validates company evidence once, including every
    // independent alias. A raw manufacturer in Authentication Company must not
    // reappear as a second company veto after that assessment rejected it.
    if (certificationSeal.scoped && /^(?:custom)?(?:authenticationCompany|certificationCompany|gradingCompany|grader)$/i.test(field)) continue;
    // Preserve provider facts for display, but availability aliases are not
    // material card identity for the authorized single-card notation case.
    if (sportsCardNotationSingle && /^(?:quantity|lotquantity|itemcount|numberofitems|numberofpins)$/.test(compact(field))) continue;
    // Pokémon collector identities are compared above, not punctuation-stripped
    // exact fields or a first-digit title regex. Other categories keep that path.
    if (category === 'pokemon' && isPokemonNumberField(field)) continue;
    // Grade aliases were compared as physical scalar originals above, not a
    // first-channel projection (which can hide opposing named siblings).
    if (category === 'pokemon' && STRUCTURED_GRADE_ALIASES.some(alias => compact(alias) === compact(field))) continue;
    // Every supported original was assessed above, including opposing siblings
    // and title dimensions. Do not reintroduce joined/first-value string vetoes.
    if (category === 'pokemon' && pokemonSemanticFieldSupported(field)) continue;
    if (category === 'vintage_toys' && isToyNumericField(field)) continue;
    const targetValue = firstValue(target, field);
    if (!targetValue || /^(unknown|n ?a|none|raw|ungraded)$/i.test(targetValue)) continue;
    if (category === 'vintage_toys') {
      if (/^(?:toyNameCharacter|toyName|character|name)$/i.test(field)) {
        const candidateIdentity = firstValue(candidateRecord, field);
        if (candidateIdentity && toyIdentityConfirmedByTitle(targetValue, candidateIdentity, candidateTitle)) continue;
      }
      const semantic = (Object.keys(VINTAGE_TOY_FIELD_ALIASES) as VintageToyEvidenceField[])
        .find(name => VINTAGE_TOY_FIELD_ALIASES[name].some(alias => compact(alias) === compact(field)));
      if (semantic) {
        const structuredOnlyYear = boardGameTarget && (semantic === 'year' || semantic === 'releaseYear');
        const observed = assessVintageToyFieldEvidence({ field: semantic,
          target: { ...target, fullItemDetails: targetDetails(targetMetadata) }, candidate,
          targetTitle: structuredOnlyYear ? '' : String(target.title ?? ''),
          candidateTitle: structuredOnlyYear ? '' : candidateTitle,
          itemType: String(target.itemType ?? '') });
        // Same bounded aliases, semantic equivalence and original contradictions
        // as the scorer/table. Unknown cannot become a guessed hard difference.
        if (observed.status === 'different') {
          const rawCandidateValue = firstValue(candidateRecord, field);
          const observedCandidateValue = observed.candidateValue !== 'Unknown'
            ? observed.candidateValue : observed.titleDerivedValue;
          // Keep the collector source-owned: the assessment may explain a
          // contradiction with title evidence, but consumers still need the
          // actual structured value (for example, Hasbro).
          const candidateValue = /^Conflicted\s*\(/i.test(observedCandidateValue)
            && rawCandidateValue ? rawCandidateValue : observedCandidateValue;
          conflicts.push({ field, targetValue: observed.targetValue, candidateValue,
            reason: `${field} differs in explicit toy field evidence` });
        }
        continue;
      }
    }
    const rawCandidateValue = category === 'sports_cards' && /^(?:year|releaseYear|issueYear)$/.test(field)
      ? readMetadataValue(candidateRecord, ['year', 'releaseYear', 'issueYear']) : firstValue(candidateRecord, field);
    // Some marketplace adapters expose a convenience `brand`/`manufacturer`
    // property that is actually a copy of the listing title when no structured
    // aspect was supplied. That is title evidence, not explicit field evidence;
    // treating it as a brand would create false hard conflicts.
    const directCandidateValue = isTitleEchoForIdentityField(field, rawCandidateValue, originalCandidateTitle)
      ? ''
      : stampCertificateMetadataFieldText(rawCandidateValue, category, field);
    // Review eligibility is not permission to ignore an explicit unrelated form.
    // Only missing unit facts and broad single-stamp labels defer to vision;
    // real count/attachment conflicts remain authoritative in the pair assessor.
    if (stampPair.eligibleForVisual) {
      const unitField = compact(field);
      if (/^(?:quantity|stampcount|numberofstamps|itemcount|numberofitems|lotquantity|stampsattached)$/.test(unitField)) continue;
      if (/^(?:format|stampformat|itemformat)$/.test(unitField)
        && isBroadSingleStampFormat(directCandidateValue)) continue;
    }
    if (category === 'video_games' && /^(?:gradeQualifier|qualifier|gradeDesignation|labelDesignation)$/i.test(field)
      && /^A\+{0,3}$/i.test(targetValue) && (!directCandidateValue || /^A\+{0,3}$/i.test(directCandidateValue))) continue;
    if (field === 'grade') {
      const structuredGrade = findStructuredGradeConflict(targetValue, candidateRecord, { category });
      const titleGrade = explicitGradeConflict(targetValue, candidateTitle, category);
      const differentGrade = structuredGrade ?? titleGrade;
      if (differentGrade) conflicts.push({ field, targetValue, candidateValue: differentGrade, reason: 'candidate declares a different numeric grade, plus, designation or qualifier' });
      continue;
    }
    if (field === 'serialNumber') {
      const targetPrintRun = printRunDenominator(targetValue);
      const candidatePrintRun = printRunDenominator(directCandidateValue);
      if (targetPrintRun && candidatePrintRun && targetPrintRun !== candidatePrintRun) {
        conflicts.push({ field, targetValue, candidateValue: directCandidateValue, reason: 'candidate metadata declares a different serial-number print-run denominator' });
      }
      continue;
    }
    if (category === 'movies' && /^(?:condition|mediaCondition)$/i.test(field)) {
      // Marketplace labels such as Excellent, Good, Fair, Used, and Pre-Owned
      // are subjective quality descriptions. They must reach visual review,
      // not become hard identity exclusions. Only material product-state
      // declarations remain hard: sealed/opened, for-parts, damaged, or
      // incomplete/missing-component forms.
      const targetMaterial = movieMaterialCondition(targetValue);
      const candidateMaterial = movieMaterialCondition(directCandidateValue);
      if (targetMaterial && candidateMaterial && targetMaterial === candidateMaterial) continue;
      if (targetMaterial || candidateMaterial) {
        conflicts.push({ field, targetValue, candidateValue: directCandidateValue, reason: 'Movie material condition declares a hard product-state conflict' });
      }
      continue;
    }
    if (category === 'autographs' && /^(?:authenticationCompany|customAuthenticationCompany|authCompany|authenticator)$/i.test(field)
      && directCandidateValue && autographAuthenticationCompaniesEquivalent(targetValue, directCandidateValue)) continue;
    if (category === 'music' && field === 'format'
      && musicFormatComparable(targetValue) && musicFormatComparable(targetValue) === musicFormatComparable(directCandidateValue)) continue;
    if (category === 'music' && /^(?:recordSize|record_size|size)$/i.test(field)
      && musicRecordSizeComparable(targetValue) && musicRecordSizeComparable(targetValue) === musicRecordSizeComparable(directCandidateValue)) continue;
    if (category === 'music' && field === 'recordLabel'
      && musicRecordLabelComparable(targetValue) === 'geffenrecords'
      && musicRecordLabelComparable(directCandidateValue) === 'geffenrecords') continue;
    if (category === 'music' && field === 'recordLabel'
      && musicRecordLabelComparable(targetValue) === 'capitolrecords'
      && musicRecordLabelComparable(directCandidateValue) === 'capitolrecords') continue;
    if (category === 'music' && field === 'edition'
      && musicEditionComparable(targetValue)
      && musicEditionComparable(targetValue) === musicEditionComparable(directCandidateValue)) continue;
    if (category === 'music' && field === 'artist'
      && musicArtistComparable(targetValue)
      && musicArtistComparable(targetValue) === musicArtistComparable(directCandidateValue)) continue;
    if (category === 'stamps' && field === 'mintOrUsed'
      && stampMintComparable(targetValue)
      && stampMintComparable(targetValue) === stampMintComparable(directCandidateValue)) continue;
    if (category === 'stamps' && /^(?:hinged|hingeStatus)$/i.test(field)) {
      const targetFamily = normalizeStampHingeFamily(targetValue);
      const candidateFamily = normalizeStampHingeFamily(directCandidateValue);
      if (targetFamily && candidateFamily && targetFamily !== candidateFamily) {
        conflicts.push({ field, targetValue, candidateValue: directCandidateValue, reason: 'hinged versus unhinged differs in explicit provider metadata' });
      }
      // Unknown and same-family details must not fall through to exact-text rejection.
      continue;
    }
    if (category === 'stamps' && /^(?:denomination|faceValue)$/i.test(field)
      && stampDenominationsEquivalent(targetValue, directCandidateValue)) continue;
    if (category === 'coins' && /^(?:mintMark|mint)$/i.test(field)
      && isUsCoinMintContext(readMetadataValue(target, ['country', 'issuingCountry']))) {
      const context = { country: readMetadataValue(target, ['country', 'issuingCountry']), year: readMetadataValue(target, ['year', 'issueYear', 'mintYear']) };
      const candidateYear = readMetadataValue(candidateRecord, ['year', 'issueYear', 'mintYear'])
        || candidateTitle.match(/\b(?:16|17|18|19|20)\d{2}\b/)?.[0];
      for (const alias of ['mintMark', 'mint']) {
        const observed = firstValue(candidateRecord, alias);
        if (compareCoinMintMarks(targetValue, observed, context, { country: context.country, year: candidateYear }) === 'different') {
          conflicts.push({ field, targetValue, candidateValue: observed, reason: 'coin mint identity differs in explicit provider metadata' });
        }
      }
      continue;
    }
    if (category === 'coins' && /^(?:denomination|coinDenomination)$/i.test(field)
      && isUsCoinOneCentDenomination(targetValue, readMetadataValue(target, ['country', 'issuingCountry']))
      && isUsCoinOneCentDenomination(directCandidateValue, readMetadataValue(target, ['country', 'issuingCountry']))) continue;
    if (category === 'coins' && /^(?:denomination|coinDenomination)$/i.test(field)
      && isUnitedStatesCountry(readMetadataValue(target, ['country', 'issuingCountry']))
      && isUsCoinHalfDollarDenomination(targetValue)
      && isUsCoinHalfDollarDenomination(directCandidateValue)) continue;
    if (category === 'coins' && field === 'denomination'
      && isUnitedStatesCountry(target.country)
      && usCoinOneDollarEquivalent(targetValue)
      && usCoinOneDollarEquivalent(directCandidateValue)) continue;
    // The shared assessment retains all known family, form, VAM/material and
    // Type contradictions. Unknown structured names/varieties keep the old
    // conservative gate; recognizing only the target cannot erase a contrary
    // unrecognized candidate identity.
    if (coinIdentity && ([...COIN_IDENTITY_ALIASES, 'variety', 'varietyName', 'coinSubtype', 'subtype', 'typeNumber'] as readonly string[]).includes(field)
      && (/^(?:coinSubtype|subtype|typeNumber)$/.test(field)
        || (coinSubtypeValues(targetValue).length && !parseCoinCoreIdentities(targetValue, '', centCountry).length
          && (!directCandidateValue || (coinSubtypeValues(directCandidateValue).length && !parseCoinCoreIdentities(directCandidateValue, '', centCountry).length)))
        || (parseCoinCoreIdentities(targetValue, centTarget, centCountry).some(core => !core.generic)
          && (!directCandidateValue || parseCoinCoreIdentities(directCandidateValue, '', centCountry).some(core => !core.generic))))) continue;
    if (category === 'video_games' && field === 'platform'
      && videoGamePlatformComparable(targetValue)
      && videoGamePlatformComparable(targetValue) === videoGamePlatformComparable(directCandidateValue)) continue;
    if (category === 'comics' && field === 'publisher'
      && comicPublisherComparable(targetValue) === comicPublisherComparable(directCandidateValue)) continue;
    if (category === 'sports_cards' && field === 'sport'
      && sportsCardSportComparable(targetValue) === sportsCardSportComparable(directCandidateValue)) continue;
    const sportsCardSetAlias = category === 'sports_cards' && ['series', 'setName'].includes(field);
    const sportsCardSetTarget = sportsCardSetAlias
      && (normalizeCategory(String(target.itemType ?? '')) === 'set'
        || /(?:^|\s)set$/i.test(targetValue)
        || /(?:^|\s)set$/i.test(directCandidateValue));
    const seasonSport = sportsCardSeasonSportContext(targetMetadata, candidateTitle,
      firstValue(target, 'sport') || firstValue(targetDetails(targetMetadata), 'sport') || metadataValue(targetMetadata, 'sport')
        || firstValue(candidateRecord, 'sport'));
    if (category === 'sports_cards' && /^(?:year|releaseYear|issueYear)$/.test(field)) {
      const outsideSeason = sportsCardOriginalYears.find(value => sportsCardOriginalYearConflicts(seasonSport, targetValue, value, candidateTitle));
      if (outsideSeason) {
        conflicts.push({ field, targetValue, candidateValue: outsideSeason, reason: 'year differs in explicit provider metadata' });
        continue;
      }
    }
    const sportsCardSeasonMatch = category === 'sports_cards'
      && /^(?:year|releaseYear|issueYear)$/.test(field)
      && sportsCardSeasonYearMatch(seasonSport, targetValue, `${candidateTitle} ${directCandidateValue}`)
      && (!/^(?:18|19|20)\d{2}$/.test(directCandidateValue)
        || directCandidateValue === targetValue
        || sportsCardSeasonYearMatch(seasonSport, directCandidateValue, candidateTitle));
    // The same season determination owns BOTH provider-field and title-only
    // evidence. A missing Year aspect must not fall into the scalar-title gate
    // that sees only 1986 in a compatible 1986-87 Hockey season.
    if (sportsCardSeasonMatch) continue;
    const sportsCardManufacturerField = category === 'sports_cards'
      && /^(?:manufacturer|brand|maker)$/i.test(field);
    const sportsCardManufacturerAlias = sportsCardManufacturerField
      && sportsCardManufacturerValuesEquivalent(targetValue, directCandidateValue);
    const sportsCardManufacturerTitleMatch = sportsCardManufacturerField
      && sportsCardManufacturerTitleMatches(targetValue, candidateTitle);
    const valuesDiffer = sportsCardSetAlias
      ? !sportsCardSetValuesEquivalent(targetValue, directCandidateValue, sportsCardSetTarget)
      : sportsCardManufacturerAlias
        ? false
        : fieldComparable(field, directCandidateValue) !== fieldComparable(field, targetValue);
    if (directCandidateValue && valuesDiffer) {
      if (sportsCardManufacturerTitleMatch) continue;
      // A candidate title such as "1976/1977" explicitly gives multiple
      // possible years. It is unknown for scoring, not proof of a different
      // year, even when a transport layer summarizes it as Conflicted(...).
      if (category === 'vintage_toys' && (field === 'year' || field === 'releaseYear')
        && isAmbiguousYearDeclaration(directCandidateValue)) continue;
      const videoGameSpecializedStateField = category === 'video_games'
        && ['workingCondition', 'originalPackaging', 'originalBoxIncluded'].includes(field);
      // Video Game identity logic understands equivalent provider wording such
      // as Tested Working/Working and Boxed/Yes. Do not let the generic layer
      // reject those values before the category-specific rule evaluates them.
      if (videoGameSpecializedStateField) continue;
      const videoGameAccessoryTitleMatch = category === 'video_games'
        && normalizeCategory(String(target.itemType ?? '')) === 'accessory'
        && ['accessoryName', 'accessoryType'].includes(field)
        && titleContainsValue(candidateTitle, targetValue);
      if (videoGameAccessoryTitleMatch) continue;
      conflicts.push({ field, targetValue, candidateValue: directCandidateValue, reason: `${field} differs in explicit provider metadata` });
      continue;
    }
    if (field === 'year' || field === 'releaseYear' || field === 'issueYear') {
      // Board Game years are optional structured metadata. A year appearing
      // only in a marketplace title can describe an edition or listing and
      // must not become a hard metadata conflict.
      if (boardGameTarget && !directCandidateValue) continue;
      const targetYear = targetValue.match(/\b\d{4}\b/)?.[0];
      const candidateYears = [...candidateTitle.matchAll(/\b(?:18|19|20)\d{2}\b/g)].map(match => match[0]);
      if (targetYear && candidateYears.length && !candidateYears.includes(targetYear)) conflicts.push({ field, targetValue, candidateValue: candidateYears[0], reason: 'candidate title declares a different year' });
      continue;
    }
    if (field === 'issueNumber' || field === 'cardNumber' || field === 'catalogNumber' || field === 'upc') {
      if (explicitNumberEvidence(field, targetValue, candidateTitle)) continue;
      const numberLabel = field === 'upc' ? '(?:upc|ean|barcode)' : '(?:issue|no\.?|number|card\s*(?:no\.?)?|catalog|cat\.?|#)';
      const hasDifferentExplicitNumber = new RegExp(`${numberLabel}\\s*#?\\d+[A-Za-z]?`, 'i').test(candidateTitle) && !valueMatchesEvidence(targetValue, candidateTitle);
      if (hasDifferentExplicitNumber) conflicts.push({ field, targetValue, candidateValue: candidateTitle, reason: field === 'upc' ? 'candidate title declares a different UPC/EAN/barcode' : 'candidate title declares a different issue/card/catalog number' });
      continue;
    }
    if (field === 'platform' || field === 'language' || field === 'country' || field === 'sport' || field === 'publisher' || field === 'manufacturer' || field === 'brand') {
      if (!valueMatchesEvidence(targetValue, candidateTitle)
        && !(category === 'sports_cards' && /^(?:manufacturer|brand|maker)$/i.test(field) && sportsCardManufacturerTitleMatches(targetValue, candidateTitle))
        && directCandidateValue
        && !(category === 'sports_cards' && /^(?:manufacturer|brand|maker)$/i.test(field) && sportsCardManufacturerValuesEquivalent(targetValue, directCandidateValue))
        && compact(directCandidateValue) !== compact(targetValue)) {
        conflicts.push({ field, targetValue, candidateValue: directCandidateValue, reason: `${field} differs in explicit provider metadata` });
      }
    }
  }
  if (coinIdentity?.conflict) conflicts.push(coinIdentity.conflict);
  return conflicts;
}

export function metadataConflictReviewReason(conflicts: MetadataConflict[]): string {
  return conflicts.map(conflict => `Metadata conflict: ${conflict.reason} (target ${conflict.field}=${conflict.targetValue}; candidate=${conflict.candidateValue}). Candidate retained for manual review.`).join(' ');
}
