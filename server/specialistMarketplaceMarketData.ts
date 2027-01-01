import { JSDOM } from 'jsdom';
import {
  getSandboxSpecialistSource,
  isSandboxSpecialistSourceApplicable,
  type SandboxSpecialistSourceId,
  type SpecialistSourceSearchContract,
} from '../shared/sandboxSpecialistSources';
import { numericGradesEquivalent } from '../shared/publicGradeValues';
import { assessSportsCardGrade, compareComparableGrades, parseComparableGrade, parseSourceGradeFromTitle } from '../shared/testAiGradeComparison';
import { assessSportsCardOfferedProduct } from '../shared/testAiSportsCardOfferedProduct';
import { canonicalSportsCardGradingCompany } from '../shared/testAiSportsCardMetadata';
import { extractIdentityState, extractSignatureNames, identityStateConflicts } from './testAiIdentityState';
import { ENV } from './_core/env';
import { resolveTestAiGradingCompany } from '../shared/testAiCriteria';
import { collectOriginalMetadataObservations, meaningfulMetadataText } from '../shared/testAiMetadataValues';
import { equivalentVideoGameGrader, videoGameGradersEquivalent } from '../shared/videoGameGraderEquivalence';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { buildMoviesGoldinSearchDefinition } from '../shared/moviesGoldinSearchDefinition';
import { lookupHakes } from './hakesMarketData';
import { lookupLcg, LCG_GALLERY_URL, LCG_MAX_RECORDS } from './lcgMarketData';
import { lookupPcgsCertification } from './pcgsMarketData';
import { autographReplicaReasonFromText } from '../shared/testAiAutographEvidence';
import { autographMarketExclusionReason, buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { extractDescriptionMetadata, extractDescriptionMetadataWithSources } from './specialistDescriptionMetadata';
import { itemDescriptionEvidenceView, itemDescriptionForParsing } from '../shared/testAiItemDescription';
import { lookupIconicAuctions, ICONIC_ARCHIVE_URL, ICONIC_MAX_RECORDS } from './iconicAuctionsMarketData';

export type SpecialistMarketplaceLookupInput = {
  sourceId: SandboxSpecialistSourceId;
  title: string;
  category: string;
  grade?: string | null;
  condition?: string | null;
  itemType?: string | null;
  certificationCompany?: string | null;
  itemDetails?: string | null;
  historyWindow?: 'recent_12_months' | 'historical' | 'all';
  /** A public closed auction, catalog, or lot URL pasted by an admin for locator-required sources. */
  sourceUrl?: string | null;
};

export type SpecialistMarketplaceRecord = {
  sourceId: SandboxSpecialistSourceId;
  provider: string;
  title: string;
  description: string | null;
  /** Source candidate metadata, including conservative Theriault's description fallbacks. */
  itemDetails?: Record<string, string>;
  /** Provider originals are distinct from title/description-derived comparison views. */
  rawMetadata?: Record<string, unknown>;
  goldinOriginalObservations?: { search?: Record<string, unknown>; detail?: Record<string, unknown> };
  /** Candidate-owned transaction facts only; missing quantity remains null. */
  saleForm?: 'single' | 'set' | 'lot';
  lotQuantity?: number | null;
  /** Fields populated from free-form marketplace item descriptions. Presentation provenance only. */
  descriptionMetadataFields?: string[];
  lotId: string | null;
  auctionName: string | null;
  url: string | null;
  imageUrl: string | null;
  saleStatus: 'completed' | 'unknown';
  completed: boolean;
  price: number | null;
  currency: 'USD' | null;
  date: string | null;
  grade: string | null;
  certificationCompany: string | null;
  certificateNumber?: string | null;
  priceBasis: 'realized' | 'closed' | 'unknown';
  buyerPremiumIncluded: boolean | null;
  winningBid: number | null;
  buyerPremiumPercentage: number | null;
  identityMatched: boolean;
  matchedTokens: string[];
  exclusionReason: string | null;
  valuationEligible: boolean;
  /** Independent source/metadata restrictions; image review cannot remove these. */
  marketUseHoldReasons?: string[];
};

export type SpecialistMarketplaceLookupResult = {
  source: SandboxSpecialistSourceId;
  label: string;
  status: 'success' | 'not_applicable' | 'setup_required' | 'unsupported' | 'error';
  searchContract: SpecialistSourceSearchContract;
  query: string;
  sales: SpecialistMarketplaceRecord[];
  context: SpecialistMarketplaceRecord[];
  /** Movies Goldin automatic-search diagnostics, never admission authority. */
  plannedFallbackQueries?: string[];
  executedQueries?: string[];
  retrievalCoverage?: Array<{ query: string; executed: boolean; status: 'success' | 'error'; outcome: string; received: number | null; httpStatus: number | null }>;
  /** Already-fetched window/cap omissions; retained diagnostics, not admission authority. */
  retainedListings?: SpecialistMarketplaceRecord[];
  messages: string[];
  requestUrl: string | null;
  recordCap: number;
  historyWindow?: 'recent_12_months' | 'historical' | 'all';
  reefApiAudit?: ReefApiAudit;
  guideRows?: ComicBookRealmGuideRow[];
  guideSummary?: ComicBookRealmGuideSummary;
};

export type ComicBookRealmGuideRow = {
  grade: string;
  population: number | null;
  lastSaleDate: string | null;
  recordedSales: number | null;
  estimatedValue: number | null;
};

export type ComicBookRealmGuideSummary = {
  issueTitle: string | null;
  certifiedCategory: string | null;
  totalRecordedSales: number | null;
};

export type ReefApiAudit = {
  apiCalls: number;
  searchCalls: number;
  detailCalls: number;
  estimatedCredits: number;
  creditBasis: 'one-credit-per-request';
};

type SourceRule = {
  hosts: readonly string[];
  linkPattern: RegExp;
  recordCap: number;
};

export const SPECIALIST_MARKETPLACE_MAX_RECORDS = 12;
export const SPECIALIST_MARKETPLACE_TIMEOUT_MS = 10_000;

const SOURCE_RULES: Partial<Record<SandboxSpecialistSourceId, SourceRule>> = {
  ngc: { hosts: ['ngccoin.com', 'www.ngccoin.com'], linkPattern: /\/auction-central\/us\/.+\/auctions\//i, recordCap: 6 },
  rumsey: { hosts: ['rumseyauctions.com', 'www.rumseyauctions.com'], linkPattern: /\/(?:auctions\/lot|pr\/sale|search)\//i, recordCap: 8 },
  cherrystone: { hosts: ['cherrystoneauctions.com', 'www.cherrystoneauctions.com'], linkPattern: /\/_auction\/(?:pr|results)\.asp/i, recordCap: 8 },
  theriaults: { hosts: ['theriaults.com', 'www.theriaults.com'], linkPattern: /\/events\/(?:event|listing|archive)/i, recordCap: 8 },
  university_archives: { hosts: ['universityarchives.com', 'www.universityarchives.com'], linkPattern: /\/(?:auction-catalog|auction-lot)\//i, recordCap: 8 },
  alexander_historical: { hosts: ['alexautographs.com', 'www.alexautographs.com'], linkPattern: /\/(?:auction-catalog|auction-lot)\//i, recordCap: 8 },
  goldin: { hosts: ['goldin.co', 'www.goldin.co'], linkPattern: /\/item\//i, recordCap: 50 },
  weiss: { hosts: ['api-frontend.nextlot.net'], linkPattern: /\/api\/frontend\/v1\/sites\/2218285\/search\/lots/i, recordCap: 12 },
  nate_sanders: { hosts: ['natedsanders.com', 'www.natedsanders.com'], linkPattern: /\/(?:catalog\.aspx|[^/]+-LOT\d+\.aspx)/i, recordCap: 12 },
  iconic_auctions: { hosts: ['iconicauctions.com', 'www.iconicauctions.com'], linkPattern: /^\/(?:auctionresults\.aspx|[^/]+-LOT\d+\.aspx)$/i, recordCap: ICONIC_MAX_RECORDS },
  tcgplayer_reef: { hosts: ['api.reefapi.com', 'www.tcgplayer.com'], linkPattern: /(?:api\.reefapi\.com\/tcgplayer\/v1|www\.tcgplayer\.com\/product\/\d+)/i, recordCap: 12 },
  comic_book_realm: { hosts: ['comicbookrealm.com', 'www.comicbookrealm.com'], linkPattern: /\/cgc-analyzer\/(?:search-results\/[^/?#]+|comic\/id\/\d+(?:\/[^/?#]+)?)\/?/i, recordCap: 30 },
  hakes: { hosts: ['hakes.com', 'www.hakes.com'], linkPattern: /\/auctions(?:\/past|\/hakes-auctions\/[^/?#]+(?:\/catalog)?|\/)?|\/online-auctions\/hakes-auctions\/[^/?#]+/i, recordCap: 24 },
  lcg: { hosts: ['auction.lcgauctions.com'], linkPattern: /\/Lots\/Gallery|\/bids\/bidplace\.aspx/i, recordCap: LCG_MAX_RECORDS },
};

const GOLDIN_PUBLIC_LOT_ENDPOINT = 'https://lot-retrieval-bidder.api.prod.goldin.com/api/meta_slug/';
const GOLDIN_PUBLIC_SOLD_SEARCH_ENDPOINT = 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2';
const WEISS_PUBLIC_COMPLETED_LOTS_ENDPOINT = 'https://api-frontend.nextlot.net/api/frontend/v1/sites/2218285/search/lots';
const REEF_API_BASE = 'https://api.reefapi.com';
const TCGPLAYER_SEARCH_ENDPOINT = `${REEF_API_BASE}/tcgplayer/v1/search`;
const TCGPLAYER_SALES_ENDPOINT = `${REEF_API_BASE}/tcgplayer/v1/product/sales`;
const COMIC_BOOK_REALM_CGC_ANALYZER_BASE = 'https://comicbookrealm.com/cgc-analyzer/';
const COMIC_BOOK_REALM_CGC_SEARCH_BASE = 'https://comicbookrealm.com/cgc-analyzer/search-results/';
const HAKES_PAST_AUCTIONS_URL = 'https://www.hakes.com/auctions/past';
const THERIAULTS_ARCHIVE_BASE = 'https://www.theriaults.com/events/archive';
const THERIAULTS_MAX_ARCHIVE_YEARS = 5;
const THERIAULTS_MAX_EVENTS = 4;
const THERIAULTS_EVENT_LISTING_SCAN_CAP = 120;

function comicBookRealmSearchQuery(input: SpecialistMarketplaceLookupInput): string {
  const details = parseDetails(input.itemDetails);
  const issue = text(details.issueNumber ?? details.issueNo ?? details.issue ?? details.number ?? input.title.match(/#\s*([0-9A-Za-z-]+)/i)?.[1]);
  const series = text(details.comicTitle ?? details.title) || input.title.replace(/#\s*[0-9A-Za-z-]+.*$/i, '').trim();
  const standard = buildMarketplaceSearchDefinition(input);
  return `${series || standard.baseQuery || input.title} ${issue}`.replace(/\s+/g, ' ').trim().slice(0, 180);
}

/**
 * Resolves the normal public CGC Analyzer search page to one exact issue page.
 * Facsimiles, variants, and foreign editions are rejected before fetching the
 * guide table so a broad title search cannot silently produce the wrong guide.
 */
export function resolveComicBookRealmAnalyzerUrl(html: string, input: SpecialistMarketplaceLookupInput, requestUrl: string): string | null {
  const document = new JSDOM(html, { url: requestUrl }).window.document;
  const details = parseDetails(input.itemDetails);
  const issue = text(details.issueNumber ?? details.issueNo ?? details.issue ?? details.number ?? input.title.match(/#\s*([0-9A-Za-z-]+)/i)?.[1]);
  const seriesName = normalize(text(details.comicTitle ?? details.title) || input.title.replace(/#\s*[0-9A-Za-z-]+.*$/i, ''));
  const publisherTokens = significantTokens(text(details.publisher ?? details.publisherName ?? details.manufacturer ?? ''));
  const issuePattern = issue ? new RegExp(`(?:^|[^0-9A-Za-z])${issue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^0-9A-Za-z])`, 'i') : null;
  const wantedTokens = significantTokens(text(details.title) || input.title).filter(token => token !== issue.toLowerCase());
  const rejected = /facsimile|variant|foreign|french|german|greek|hungarian|dutch|italian|spanish|reprint|multi[ -]?pack|edition/i;
  const candidates = Array.from(document.querySelectorAll('a[href]')).flatMap((anchor, sourceIndex) => {
    const href = anchor.getAttribute('href') ?? '';
    const absolute = new URL(href, requestUrl).toString();
    if (!isAllowedSourceUrl('comic_book_realm', absolute) || !/\/comic\/id\//i.test(absolute)) return [];
    const anchorText = text(anchor.textContent);
    if (!anchorText) return [];
    const haystack = text(`${anchorText} ${absolute}`);
    if (issuePattern && !issuePattern.test(haystack)) return [];
    if (rejected.test(haystack)) return [];
    const normalized = normalize(haystack);
    const normalizedAnchor = normalize(anchorText);
    const normalizedUrl = normalize(absolute);
    const issuePosition = issue ? normalizedAnchor.search(new RegExp(`(?:^|\\s)${issue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`, 'i')) : -1;
    const titleBeforeIssue = issuePosition >= 0 ? normalizedAnchor.slice(0, issuePosition).trim() : '';
    const exactSeriesBeforeIssue = Boolean(seriesName && titleBeforeIssue && (titleBeforeIssue.endsWith(seriesName) || titleBeforeIssue.endsWith(`the ${seriesName}`)));
    const publisherMatches = publisherTokens.length > 0 && publisherTokens.every(token => normalizedUrl.includes(token));
    const matched = wantedTokens.filter(token => normalized.includes(token));
    const score = matched.length * 10 + (exactSeriesBeforeIssue ? 150 : -100) + (issuePattern?.test(haystack) ? 50 : 0) + (publisherTokens.length ? (publisherMatches ? 40 : -80) : 0);
    return [{ absolute, score, matched, sourceIndex }];
  });
  candidates.sort((a, b) => b.score - a.score || b.matched.length - a.matched.length || a.sourceIndex - b.sourceIndex);
  return candidates[0]?.absolute ?? null;
}

function text(value: unknown): string {
  return value == null ? '' : String(value)
    // textContent joins adjacent inline elements without a delimiter. Preserve
    // a word boundary for patterns such as "Lot Sold" + "Sold: $1,080".
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(value: unknown): string {
  return text(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizePreservingSpelling(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function parseDetails(value?: string | null): Record<string, unknown> {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function firstDetail(details: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = text(details[key]).trim();
    if (value) return value;
  }
  return '';
}

function firstDetailPreservingSpelling(details: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = String(details[key] ?? '').replace(/\s+/g, ' ').trim();
    if (value) return value;
  }
  return '';
}

function formatSearchGrade(value: unknown, gradingCompany = ''): string {
  const grade = text(value).trim();
  if (/^(?:raw|ungraded|n\/a|none|null|undefined)$/i.test(grade)) return '';
  if (!/^\d+(?:\.\d+)?$/.test(grade)) return grade;
  const numeric = Number(grade);
  if (!Number.isFinite(numeric) || numeric <= 0) return '';
  if (gradingCompany.trim().toUpperCase() === 'PSA') return String(Math.round(numeric));
  return grade.includes('.') ? numeric.toFixed(1) : String(numeric);
}

type GoldinQueryOptions = {
  includeCertification?: boolean;
  includeGrade?: boolean;
  includeComicYear?: boolean;
  includeSigners?: boolean;
};

/** Goldin query built from structured identity fields; publisher/manufacturer is intentionally excluded. */
export function buildGoldinSearchQuery(input: SpecialistMarketplaceLookupInput, options: GoldinQueryOptions = {}): string {
  const details = parseDetails(input.itemDetails);
  const sharedDefinition = buildMarketplaceSearchDefinition(input);
  const moviesDefinition = buildMoviesGoldinSearchDefinition(input);
  if (moviesDefinition) return options.includeCertification === false && options.includeGrade === false
    ? moviesDefinition.baseQuery : moviesDefinition.query;
  const includeCertification = options.includeCertification !== false;
  const includeGrade = options.includeGrade !== false;
  const includeComicYear = options.includeComicYear !== false;
  const includeSigners = options.includeSigners !== false;
  const category = normalize(input.category).replace(/_/g, ' ');
  const isVideoGameCategory = /^video games?$/.test(category);
  const isVintageToyCategory = category === 'vintage toys';
  const includeGradingCriteria = !isVideoGameCategory && !isVintageToyCategory;
  const parts: string[] = [];
  const add = (...values: string[]) => values.forEach((value) => {
    const cleaned = value.trim();
    if (cleaned && !parts.some((part) => normalize(part) === normalize(cleaned))) parts.push(cleaned);
  });

  if (category === 'comics') {
    add(firstDetailPreservingSpelling(details, ['comicTitle', 'series', 'title']) || input.title);
    add(firstDetail(details, ['issueNumber', 'issueNo', 'issue', 'number']));
    // Comic year is an additional query and verification layer, not a publisher substitute.
    if (includeComicYear) add(firstDetail(details, ['publicationYear', 'year', 'issueYear']));
    if (includeSigners) extractSignatureNames(input).forEach((signer) => add(signer));
  } else if (category === 'sports cards') {
    add(firstDetail(details, ['player', 'athlete', 'subject']) || input.title);
    add(firstDetail(details, ['year']), firstDetail(details, ['setName', 'set', 'cardSet']));
    add(firstDetail(details, ['cardNumber', 'cardNo', 'number']));
  } else if (category === 'pokemon') {
    add(firstDetail(details, ['cardName', 'pokemonName', 'name']) || input.title);
    add(firstDetail(details, ['setName', 'set', 'cardSet']));
    add(firstDetail(details, ['cardNumber', 'cardNo', 'number']));
  } else if (isVideoGameCategory) {
    add(firstDetail(details, ['gameTitle', 'title']) || input.title);
    add(firstDetail(details, ['platform', 'console', 'consoleName']));
    add(firstDetail(details, ['releaseYear', 'year']));
    add(firstDetail(details, ['edition', 'version']));
  } else if (category === 'autographs' || category === 'movies' || category === 'coins') {
    add(sharedDefinition.baseQuery);
  } else if (category === 'vintage toys') {
    add(firstDetail(details, ['brand', 'brandName', 'manufacturer']));
    add(firstDetail(details, ['line', 'franchise']));
    add(firstDetail(details, ['toyName', 'toyNameCharacter', 'vehicleName', 'playsetName', 'gamePuzzleName', 'modelKitName']));
  } else {
    add(input.title);
    add(firstDetail(details, ['year', 'releaseYear', 'issueYear', 'catalogNumber', 'cardNumber', 'edition', 'variant', 'country', 'denomination', 'platform', 'format']));
  }

  const gradingCompany = resolveTestAiGradingCompany(details, input.certificationCompany ?? '');
  // Video-game grading is a post-search identity/admission gate, not a Goldin
  // query criterion. Goldin's game titles often omit or inconsistently label
  // the grader, so sending PSA/WATA and the grade can hide valid candidates.
  if (includeGradingCriteria && includeCertification) add(gradingCompany);
  if (includeGradingCriteria && includeGrade) add(formatSearchGrade(input.grade, gradingCompany));
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 240);
}

export function buildGoldinSearchQueries(input: SpecialistMarketplaceLookupInput): string[] {
  const category = normalize(input.category).replace(/_/g, ' ');
  const moviesDefinition = buildMoviesGoldinSearchDefinition(input);
  if (moviesDefinition) return [moviesDefinition.query, ...moviesDefinition.fallbackQueries].filter(Boolean);
  if (category === 'vintage toys') return [buildGoldinSearchQuery(input)];
  const equivalentGrader = equivalentVideoGameGrader(input.category, input.certificationCompany);
  const equivalentInput = equivalentGrader
    ? { ...input, certificationCompany: equivalentGrader }
    : null;
  const variants = [
    buildGoldinSearchQuery(input),
    ...(equivalentInput ? [buildGoldinSearchQuery(equivalentInput)] : []),
    buildGoldinSearchQuery(input, { includeSigners: false }),
    buildGoldinSearchQuery(input, { includeCertification: false, includeGrade: false }),
    buildGoldinSearchQuery(input, { includeCertification: false, includeGrade: false, includeComicYear: false, includeSigners: false }),
    text(input.title).slice(0, 240),
  ];
  return [...new Set(variants.filter(Boolean))].slice(0, 4);
}

function significantTokens(value: string): string[] {
  const stopWords = new Set(['the', 'and', 'with', 'from', 'for', 'auction', 'auctions', 'lot', 'item', 'vintage', 'collectible', 'collectibles', 'sale', 'sold', 'price', 'realized', 'graded', 'grade']);
  return [...new Set(normalize(value).split(' ').filter((token) => token.length >= 3 && !stopWords.has(token)))];
}

const SPORTS_CARD_VARIATION_TERMS = ['tiffany', 'traded', 'chrome', 'refractor', 'glossy', 'desert shield', 'error', 'uk mini', 'mini'] as const;

function sportsCardVariation(value: string): string | null {
  const normalized = normalize(value);
  return SPORTS_CARD_VARIATION_TERMS.find((term) => normalized.includes(term)) ?? null;
}

function canonicalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function publicGoldinLotSlug(value: string): string | null {
  if (!isAllowedSourceUrl('goldin', value)) return null;
  const slug = new URL(value).pathname.match(/^\/item\/([a-z0-9-]{8,240})\/?$/i)?.[1] ?? null;
  return slug ? decodeURIComponent(slug) : null;
}

function numberValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[$,%\s,]/g, ''));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function isAllowedSourceUrl(sourceId: SandboxSpecialistSourceId, candidate: string): boolean {
  const rule = SOURCE_RULES[sourceId];
  const url = canonicalUrl(candidate);
  if (!rule || !url) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:'
    && rule.hosts.includes(parsed.hostname.toLowerCase())
    && rule.linkPattern.test(`${parsed.pathname}${parsed.search}`);
}

function sourcePriceBasis(sourceId: SandboxSpecialistSourceId): { priceBasis: SpecialistMarketplaceRecord['priceBasis']; buyerPremiumIncluded: boolean | null } {
  const source = getSandboxSpecialistSource(sourceId);
  if (!source) return { priceBasis: 'unknown', buyerPremiumIncluded: null };
  if (source.priceBasis === 'including_buyers_premium') return { priceBasis: 'closed', buyerPremiumIncluded: true };
  if (source.priceBasis === 'hammer') return { priceBasis: 'realized', buyerPremiumIncluded: false };
  return { priceBasis: 'unknown', buyerPremiumIncluded: null };
}

function parseAmount(value: string): number | null {
  const matched = value.match(/(?:US\s*)?\$\s*([\d]{1,3}(?:,[\d]{3})*(?:\.\d{2})?|[\d]+(?:\.\d{2})?)/i);
  if (!matched?.[1]) return null;
  const amount = Number(matched[1].replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function extractRealizedAmount(value: string): number | null {
  const explicit = value.match(/(?:sold(?:\s+for)?|lot\s+sold|price\s+realized|realized\s+price|final\s+price|sold\s*:)\D{0,80}(?:US\s*)?\$\s*([\d]{1,3}(?:,[\d]{3})*(?:\.\d{2})?|[\d]+(?:\.\d{2})?)/i);
  if (explicit?.[1]) {
    const amount = Number(explicit[1].replace(/,/g, ''));
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }
  return null;
}


function hasExplicitCompletedStatus(value: string): boolean {
  const normalized = normalize(value);
  if (/\b(?:upcoming|current bid|starting bid|estimate only|passed|withdrawn|unsold|no bid)\b/i.test(normalized)) return false;
  return /\b(?:sold|price realized|realized price|final price|lot sold|ended)\b/i.test(normalized);
}

function extractDate(value: string): string | null {
  const patterns = [
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}\b/i,
    /\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/,
    /\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern)?.[0];
    if (!match) continue;
    const parsed = Date.parse(match);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function extractGrade(value: string): string | null {
  const match = value.match(/\b(?:NGC|PCGS|CGC|PSA|BGS|SGC|WATA|VGA|AFA)\s*(?:graded?\s*)?([A-Z]{0,8}\s*\d{1,3}(?:\.\d+)?(?:\+|\s*(?:CAMEO|DCAM|UCAM))?)/i);
  if (match?.[1]) {
    const gradeLabel = match[1].replace(/\s+/g, '').toUpperCase();
    if (/^(?:MS|PR|PF|SP|AU|XF|EF|VF|F|G|VG|AG|FR|PO|BN|RB|RD)\d{1,3}(?:\.\d+)?(?:\+|CAMEO|DCAM|UCAM)?$/.test(gradeLabel)) return gradeLabel;
    const numericGrade = match[1].match(/\d{1,3}(?:\.\d+)?/)?.[0];
    if (numericGrade) return numericGrade;
  }

  // Goldin commonly writes comic grades as "CGC Signature Series 9.6".
  // The label between the grader and numeric grade is descriptive, not the
  // grade itself; retain the numeric grade so a 9.6 cannot pass a 9.8 target.
  const labeledMatches = [...value.matchAll(/\b(?:NGC|PCGS|CGC|PSA|BGS|SGC|WATA|VGA|AFA)\b[^\d]{1,48}(\d{1,3}(?:\.\d+)?)(?:\+|\s*(?:CAMEO|DCAM|UCAM))?/gi)];
  const labeledMatch = labeledMatches.at(-1);
  return labeledMatch?.[1] ? labeledMatch[1].trim().toUpperCase() : null;
}

/** Keep every specialist adapter on the same bounded grade determination as Test AI metadata. */
export function resolveSpecialistCandidateGrade(input: SpecialistMarketplaceLookupInput, title: string, description = '', structuredGrade?: string | null): string | null {
  const category = normalize(input.category).replace(/_/g, ' ');
  if (category === 'sports cards') {
    return assessGoldinSportsCardCandidate(input, title, description, { grade: structuredGrade }).grade;
  }
  const titleText = `${title} ${descriptionForEvidence(description)}`.trim();
  const titleClaim = category === 'vintage toys'
    ? parseSourceGradeFromTitle(titleText, { category: 'vintage_toys' })?.grade ?? null
    : extractGrade(titleText);
  // A valid structured value remains authoritative, so a genuine 80-versus-90
  // conflict is preserved. Only invalid/missing structured values fall back to
  // a valid title-derived grade.
  if (structuredGrade && parseComparableGrade(structuredGrade, { allowBareNumeric: true, category: input.category })) return structuredGrade;
  if (titleClaim && parseComparableGrade(titleClaim, { allowBareNumeric: true, category: input.category })) return titleClaim;
  return null;
}

/** Adapter orchestration only: shared modules own physical-grade subjects and offered-unit grammar. */
export function assessGoldinSportsCardCandidate(
  input: SpecialistMarketplaceLookupInput,
  title: string,
  description: string | null,
  original: Record<string, unknown> = {},
  priorOriginal?: Record<string, unknown>,
) {
  const category = 'sports_cards';
  const originals = itemDescriptionEvidenceView({ details: original, rawMetadata: priorOriginal });
  const titleGrade = assessSportsCardGrade({ title, ...originals });
  // Description is a separate original channel, never JSON itemDetails or target metadata.
  const descriptionGrade = assessSportsCardGrade({ title: itemDescriptionForParsing(description ?? '') });
  const originalTextGrades = [original, priorOriginal].flatMap(record => record
    ? ['title', 'description'].flatMap(key => typeof record[key] === 'string'
      ? [assessSportsCardGrade({ title: key === 'description' ? itemDescriptionForParsing(record[key]) : record[key] })] : []) : []);
  const assessments = [titleGrade, descriptionGrade, ...originalTextGrades];
  const comparable = assessments.find(assessment => assessment.comparable)?.comparable ?? null;
  const comparisons = comparable ? assessments.flatMap(assessment => assessment.comparable
    ? [compareComparableGrades(comparable, assessment.comparable, { category })] : []) : [];
  const conflicted = assessments.some(assessment => assessment.state === 'conflicted') || comparisons.includes('different');
  const uncertain = assessments.some(assessment => assessment.truncated) || comparisons.includes('unknown')
    || assessments.some(assessment => assessment.state === 'unknown'
      && assessment.observations.some(observation => observation.subject !== 'autograph'));
  const grade = !conflicted && !uncertain && comparable
    ? `${comparable.designation ?? ''}${comparable.numeric}${comparable.plus ? '+' : ''}${comparable.qualifiers.length ? ` ${comparable.qualifiers.join(' ')}` : ''}` : null;
  const graderLedger = collectOriginalMetadataObservations(originals);
  const graderObservations = graderLedger.observations.filter(observation => /^(?:grader|gradingcompany|certificationcompany)$/.test(observation.normalizedLookupLabel));
  const graders = new Set(graderObservations.map(observation => canonicalSportsCardGradingCompany(observation.rawScalar)).filter(Boolean));
  for (const observation of titleGrade.observations) {
    if (observation.subject === 'card' && observation.grader) graders.add(canonicalSportsCardGradingCompany(observation.grader));
  }
  const product = assessSportsCardOfferedProduct({ title, description: itemDescriptionForParsing(description ?? ''), originalProviderMetadata: itemDescriptionEvidenceView([original, priorOriginal]), category });
  return {
    grade,
    gradeState: conflicted ? 'conflicted' as const : grade ? 'known' as const : 'unknown' as const,
    gradeReason: conflicted ? 'Original physical card grade observations conflict; review is required.' : null,
    graderReason: graders.size > 1 ? 'Original grading company observations conflict; review is required.'
      : graderLedger.truncated ? 'Original grading company observations exceed bounded read; review is required.' : null,
    gradeObservations: [...titleGrade.observations, ...descriptionGrade.observations.map(observation => ({ ...observation, physicalPath: 'description', sourceChannel: 'description' as const })),
      ...originalTextGrades.flatMap(assessment => assessment.observations)],
    product,
    saleForm: product.conflicted ? undefined : product.form === 'single_card' ? 'single' as const
      : product.form === 'card_set' ? 'set' as const : product.multiItem ? 'lot' as const : undefined,
    lotQuantity: product.transactionQuantity,
  };
}

function extractCertificationCompany(value: string): string | null {
  return value.match(/\b(NGC|PCGS|CGC|PSA|BGS|SGC|WATA|VGA|AFA)\b/i)?.[1]?.toUpperCase() ?? null;
}

function extractExplicitItemYears(value: string): string[] {
  return [...value.matchAll(/\b((?:17|18|19|20)\d{2})\b/g)].map((match) => match[1]);
}

function extractCertificationNumber(value: string, company: string | null): string | null {
  if (!company) return null;
  const escapedCompany = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const identifier = '(\\d{6,12}(?:-\\d{1,4})?)';
  const labeled = value.match(new RegExp(`\\b(?:${escapedCompany})\\s*(?:cert(?:ification)?(?:\\s*(?:number|no\\.?|#))?|#)\\s*[:#]?\\s*${identifier}\\b`, 'i'))?.[1];
  if (labeled) return labeled;
  return value.match(/\b(?:cert(?:ification)?(?:\s*(?:number|no\.?|#))?|cert\.?)\s*[:#-]*(\d{6,12}(?:-\d{1,4})?)\b/i)?.[1] ?? null;
}

function extractLotId(value: string, url: string | null): string | null {
  const candidate = value.match(/\b(?:lot(?:\s*(?:number|#|no\.?))?|lotno)\s*[:#]?\s*(\d{1,9})\b/i)?.[1]
    ?? url?.match(/[?&](?:LOT_ID|lotnum|lot|id)=([A-Za-z0-9_-]+)/i)?.[1]
    ?? url?.match(/LOT(\d{3,})/i)?.[1]
    ?? url?.match(/_(\d{4,})(?:\?|$)/)?.[1]
    ?? null;
  return candidate ? String(candidate) : null;
}

function pickTitle(anchorText: string, blockText: string, pageTitle: string): string {
  const cleanAnchor = text(anchorText);
  if (cleanAnchor.length >= 4 && cleanAnchor.length <= 360 && !/^(?:view|details|bid|lot|image|next|previous)$/i.test(cleanAnchor)) return decodeHtml(cleanAnchor);
  const lines = blockText.split(/(?<=\.)\s+(?=[A-Z])/).map(text).filter((line) => line.length >= 5 && line.length <= 360);
  return decodeHtml(lines[0] || pageTitle || 'Untitled public auction record');
}

function findCandidateBlock(anchor: Element): Element {
  let current: Element | null = anchor;
  for (let depth = 0; current && depth < 6; depth += 1, current = current.parentElement) {
    const body = text(current.textContent);
    if (body.length >= 40 && body.length <= 8_000 && (/(?:\$|sold|realized|final price|ended)/i.test(body))) return current;
  }
  return anchor;
}

function collectCandidateBlocks(sourceId: SandboxSpecialistSourceId, document: Document): Array<{ block: Element; url: string | null; anchorText: string }> {
  const rule = SOURCE_RULES[sourceId];
  if (!rule) return [];
  const seen = new Set<string>();
  const candidates: Array<{ block: Element; url: string | null; anchorText: string }> = [];
  for (const anchor of Array.from(document.querySelectorAll('a[href]'))) {
    const href = anchor.getAttribute('href') ?? '';
    const absolute = canonicalUrl(new URL(href, document.URL).toString());
    if (!absolute || !rule.hosts.includes(new URL(absolute).hostname.toLowerCase()) || !rule.linkPattern.test(`${new URL(absolute).pathname}${new URL(absolute).search}`)) continue;
    const block = findCandidateBlock(anchor);
    const key = `${absolute}|${text(block.textContent).slice(0, 140)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ block, url: absolute, anchorText: text(anchor.textContent) });
    if (candidates.length >= rule.recordCap) break;
  }
  if (!candidates.length) {
    const body = document.body;
    if (body && hasExplicitCompletedStatus(text(body.textContent)) && extractRealizedAmount(text(body.textContent)) != null) {
      candidates.push({ block: body, url: canonicalUrl(document.URL), anchorText: document.querySelector('h1')?.textContent ?? document.title });
    }
  }
  return candidates;
}

type TheriaultsListing = {
  id?: unknown;
  lot_number?: unknown;
  title?: unknown;
  description?: unknown;
  description_html?: unknown;
  status?: unknown;
  is_sold?: unknown;
  sold_price?: unknown;
  highest_bid_amount?: unknown;
  end_time?: unknown;
  url?: unknown;
  hero?: unknown;
  hero_md?: unknown;
  thumbnail?: unknown;
  [key: string]: unknown;
};

type TheriaultsEvent = {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  slug?: unknown;
  status?: unknown;
};

function parseTheriaultsDataPage(html: string, requestUrl: string): Record<string, unknown> | null {
  const document = new JSDOM(html, { url: requestUrl }).window.document;
  const raw = document.querySelector('[data-page]')?.getAttribute('data-page');
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function theriaultsPayloadProps(payload: Record<string, unknown>): Record<string, unknown> {
  const props = payload.props;
  return props && typeof props === 'object' && !Array.isArray(props)
    ? props as Record<string, unknown>
    : {};
}

function theriaultsEventUrl(event: TheriaultsEvent): string | null {
  const id = numberValue(event.id);
  const slug = text(event.slug).replace(/^\/+|\/+$/g, '');
  if (id == null || !slug || !/^[a-z0-9][a-z0-9-]{2,240}$/i.test(slug)) return null;
  return canonicalUrl(`https://www.theriaults.com/events/event/${Math.trunc(id)}/${slug}`);
}

function theriaultsDescriptionMetadata(
  listing: TheriaultsListing,
  title: string,
  description: string,
): Record<string, string> {
  return extractDescriptionMetadata({ title, description, provider: listing });
}

function theriaultsSearchTokens(input: SpecialistMarketplaceLookupInput): string[] {
  const details = parseDetails(input.itemDetails);
  const genericObjectTokens = new Set(['action', 'figure', 'figures', 'doll', 'dolls', 'toy', 'toys', 'vintage', 'collectible', 'collectibles', 'sealed', 'boxed', 'loose']);
  return significantTokens([
    input.title,
    firstDetail(details, ['brand', 'brandName', 'manufacturer']),
    firstDetail(details, ['line', 'franchise']),
    firstDetail(details, ['toyName', 'toyNameCharacter', 'vehicleName', 'playsetName', 'gamePuzzleName', 'modelKitName']),
  ].filter(Boolean).join(' ')).filter((token) => !genericObjectTokens.has(token));
}

function theriaultsEventMatches(event: TheriaultsEvent, tokens: string[]): boolean {
  const haystack = normalize(`${text(event.title)} ${descriptionForEvidence(event.description)}`);
  return tokens.length === 0 || tokens.some((token) => haystack.includes(token));
}

function parseTheriaultsEventHtml(
  html: string,
  input: SpecialistMarketplaceLookupInput,
  requestUrl: string,
): SpecialistMarketplaceLookupResult {
  const source = getSandboxSpecialistSource('theriaults')!;
  const base = {
    source: 'theriaults' as const,
    label: source.label,
    searchContract: source.searchContract,
    query: input.title,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    messages: [] as string[],
    requestUrl,
    recordCap: SOURCE_RULES.theriaults!.recordCap,
  };
  const payload = parseTheriaultsDataPage(html, requestUrl);
  const props = payload ? theriaultsPayloadProps(payload) : {};
  const event = props.event && typeof props.event === 'object' && !Array.isArray(props.event)
    ? props.event as Record<string, unknown>
    : {};
  const listingContainer = props.listings;
  const listings = listingContainer && typeof listingContainer === 'object' && !Array.isArray(listingContainer)
    ? (listingContainer as Record<string, unknown>).data
    : null;
  if (!Array.isArray(listings)) {
    return { ...base, status: 'error', messages: ["Theriault's public event did not expose its structured listing payload; no DOM fallback was used."] };
  }
  const records = (listings as TheriaultsListing[]).slice(0, THERIAULTS_EVENT_LISTING_SCAN_CAP).map((listing) => {
    const title = text(listing.title) || 'Untitled Theriault’s lot';
    const description = plainHtml(listing.description_html ?? listing.description);
    const parsingDescription = descriptionForEvidence(listing.description_html ?? listing.description);
    const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: parsingDescription, provider: listing });
    const itemDetails = descriptionMetadata.metadata;
    const soldPrice = numberValue(listing.sold_price);
    const highestBid = numberValue(listing.highest_bid_amount);
    const amount = soldPrice != null && soldPrice > 0 ? soldPrice : highestBid != null && highestBid > 0 ? highestBid : null;
    const completed = (listing.is_sold === true || /^sold$/i.test(text(listing.status))) && amount != null;
    const grade = resolveSpecialistCandidateGrade(input, title, parsingDescription, null);
    const certificationCompany = extractCertificationCompany(`${title} ${parsingDescription}`);
    const identity = identityReview(input, title, parsingDescription, grade, certificationCompany);
    const url = text(listing.url) ? canonicalUrl(new URL(text(listing.url), requestUrl).toString()) : null;
    const imageCandidate = text(listing.hero) || text(listing.hero_md) || text(listing.thumbnail);
    const date = text(listing.end_time) && Number.isFinite(Date.parse(text(listing.end_time)))
      ? new Date(text(listing.end_time)).toISOString()
      : null;
    return {
      sourceId: 'theriaults' as const,
      provider: source.label,
      title,
      description: description.slice(0, 2_000) || null,
      rawMetadata: { ...listing },
      ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
      descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields,
      lotId: text(listing.lot_number) || (listing.id != null ? String(listing.id) : null),
      auctionName: text(event.title) || null,
      url,
      imageUrl: imageCandidate ? canonicalUrl(new URL(imageCandidate, requestUrl).toString()) : null,
      saleStatus: completed ? 'completed' as const : 'unknown' as const,
      completed,
      price: completed ? amount : null,
      currency: completed ? 'USD' as const : null,
      date,
      grade,
      certificationCompany,
      // The archived sold amount is the provider's realized auction amount.
      // No buyer-premium arithmetic is performed here.
      priceBasis: completed ? 'realized' as const : 'unknown' as const,
      buyerPremiumIncluded: null,
      winningBid: completed ? amount : null,
      buyerPremiumPercentage: null,
      identityMatched: identity.matched,
      matchedTokens: identity.matchedTokens,
      exclusionReason: !completed
        ? "Theriault's listing was not explicitly sold with a positive structured realized price; it remains context-only."
        : !identity.matched
          ? identity.reason ?? 'Identity could not be confirmed.'
          : null,
      valuationEligible: completed && identity.matched,
    } satisfies SpecialistMarketplaceRecord;
  });
  const sales = records.filter((record) => record.completed && record.identityMatched);
  return {
    ...base,
    status: 'success',
    sales,
    context: records.filter((record) => !record.completed || !record.identityMatched),
    messages: [`${source.label} decoded ${records.length} structured public lot${records.length === 1 ? '' : 's'} from the event payload; ${sales.length} passed completed-sale and identity checks. Qualified archived sold lots may enter valuation after the normal visual and final-admission checks.`],
  };
}

function limitTheriaultsRecords(results: SpecialistMarketplaceLookupResult[], requestUrl: string): SpecialistMarketplaceLookupResult {
  const all = results.flatMap((result) => [...result.sales, ...result.context]);
  const ranked = [...all].sort((a, b) => Number(b.identityMatched) - Number(a.identityMatched) || Number(b.completed) - Number(a.completed));
  const capped = ranked.slice(0, SOURCE_RULES.theriaults!.recordCap);
  const sales = capped.filter((record) => record.completed && record.identityMatched);
  return {
    source: 'theriaults',
    label: getSandboxSpecialistSource('theriaults')!.label,
    searchContract: getSandboxSpecialistSource('theriaults')!.searchContract,
    query: results[0]?.query ?? '',
    sales,
    context: capped.filter((record) => !sales.includes(record)),
    requestUrl,
    recordCap: SOURCE_RULES.theriaults!.recordCap,
    status: results.some((result) => result.status === 'success') ? 'success' : 'error',
    messages: [`Theriault's searched ${results.length} bounded matching public event${results.length === 1 ? '' : 's'} and retained ${capped.length} lot records. ${sales.length} passed deterministic identity checks and may enter valuation after the normal visual and final-admission checks.`],
  };
}

export function identityReview(input: SpecialistMarketplaceLookupInput, title: string, description: string, grade: string | null, certificationCompany: string | null, original?: Record<string, unknown>, priorOriginal?: Record<string, unknown>) {
  const details = parseDetails(input.itemDetails);
  const targetTokens = significantTokens([normalizePreservingSpelling(input.title), details.year, details.catalogNumber, details.cardNumber, details.issueNumber, details.model, details.edition].map(text).filter(Boolean).join(' '));
  const parsingDescription = descriptionForEvidence(description);
  const candidate = normalize(`${title} ${parsingDescription}`);
  const autographReplicaReason = normalize(input.category).replace(/_/g, ' ') === 'autographs'
    ? autographReplicaReasonFromText(`${title} ${parsingDescription}`)
    : null;
  if (autographReplicaReason) {
    return { matched: false, matchedTokens: [], reason: autographReplicaReason };
  }
  const matchedTokens = targetTokens.filter((token) => candidate.includes(token));
  const normalizedCategory = normalize(input.category).replace(/_/g, ' ');
  const sportsPlayer = firstDetail(details, ['player', 'athlete', 'subject']);
  const sportsYear = firstDetail(details, ['year']);
  const sportsCardNumber = firstDetail(details, ['cardNumber', 'cardNo', 'number']);
  const sportsSet = firstDetail(details, ['setName', 'set', 'cardSet']);
  const candidateCompact = candidate.replace(/\s+/g, '');
  const playerTokens = significantTokens(sportsPlayer);
  const sportsPlayerMatch = Boolean(sportsPlayer) && (candidateCompact.includes(normalize(sportsPlayer).replace(/\s+/g, '')) || playerTokens.every((token) => candidate.includes(token)));
  const sportsCardNumberMatch = Boolean(sportsCardNumber) && candidate.includes(normalize(sportsCardNumber));
  const sportsYearMatch = Boolean(sportsYear) && candidate.includes(normalize(sportsYear));
  const sportsSetMatch = Boolean(sportsSet) && significantTokens(sportsSet).every((token) => candidate.includes(token));
  const structuredSportsMatch = normalizedCategory === 'sports cards' && sportsPlayerMatch && sportsCardNumberMatch && (sportsYearMatch || sportsSetMatch);
  const targetSportsVariation = normalizedCategory === 'sports cards'
    ? sportsCardVariation([input.title, firstDetail(details, ['setName', 'set', 'cardSet']), firstDetail(details, ['variant', 'variation', 'parallel', 'insert', 'edition', 'productFormat'])].filter(Boolean).join(' '))
    : null;
  const candidateSportsVariation = normalizedCategory === 'sports cards' ? sportsCardVariation(`${title} ${parsingDescription}`) : null;
  const variationConflict = normalizedCategory === 'sports cards' && targetSportsVariation !== candidateSportsVariation
    ? `Card variation conflicts with the selected item (${candidateSportsVariation ?? 'regular/base issue'} vs ${targetSportsVariation ?? 'regular/base issue'}).`
    : null;
  // Platform, condition, media, and grading words are shared by many listings.
  // When the selected title has a distinctive long token, require that token rather
  // than allowing a different item through on generic overlap such as "Atari",
  // "sealed", "video game", and a matching Wata grade.
  const genericIdentityTokens = new Set([
    'sealed', 'unopened', 'video', 'game', 'games', 'wata', 'vga', 'cgc', 'psa', 'bgs', 'sgc', 'ngc', 'pcgs',
    // Broad object/media words often overlap across distinct lots and cannot be
    // treated as the subject anchor for an identity match.
    'tractor', 'vehicle', 'vehicles', 'toy', 'toys', 'doll', 'dolls', 'figure', 'figures', 'poster', 'posters',
    'autograph', 'autographs', 'signed', 'signature', 'comic', 'comics', 'coin', 'coins', 'stamp', 'stamps',
    'trading', 'card', 'cards', 'edition', 'original', 'vintage', 'collectible', 'collectibles',
  ]);
  const distinctiveTokens = targetTokens.filter((token) => token.length >= 7 && !genericIdentityTokens.has(token));
  const tokenMatch = targetTokens.length === 0
    || (distinctiveTokens.length > 0
      ? distinctiveTokens.some((token) => matchedTokens.includes(token))
      : matchedTokens.length >= Math.min(2, targetTokens.length));
  const sportsAssessment = normalizedCategory === 'sports cards'
    ? assessGoldinSportsCardCandidate(input, title, description, original ?? { grade }, priorOriginal)
    : null;
  const gradeComparison = sportsAssessment && input.grade && grade
    ? compareComparableGrades(input.grade, grade, { category: input.category, allowBareNumeric: true }) : null;
  const gradeMatch = sportsAssessment ? !input.grade || gradeComparison === 'match' : !input.grade
    || (grade != null && (numericGradesEquivalent(input.grade, grade) || normalize(`${certificationCompany ?? ''} ${grade}`).includes(normalize(input.grade))));
  const targetState = extractIdentityState(input);
  const candidateState = extractIdentityState({ title, grade, certificationCompany, condition: null, itemDetails: original ? JSON.stringify(itemDescriptionEvidenceView(original)) : null });
  const targetProduct = sportsAssessment
    ? assessSportsCardOfferedProduct({ title: input.title, details, category: input.category, itemType: input.itemType }) : null;
  if (sportsAssessment) {
    // Do not let the legacy lot/grade reparse replace shared subject-bound evidence.
    candidateState.grade = sportsAssessment.grade;
    targetState.lot = targetProduct?.multiItem ?? targetState.lot;
    candidateState.lot = sportsAssessment.product.multiItem;
    candidateState.negativeSignals = candidateState.negativeSignals.filter(signal => signal !== 'lot/bundle');
  }
  const stateConflicts = identityStateConflicts(
    targetState,
    candidateState,
    normalize(input.category).replace(/_/g, ' ') === 'comics',
  );
  const equivalentVideoGameGraders = normalizedCategory === 'video games'
    && input.certificationCompany
    && certificationCompany
    && videoGameGradersEquivalent(normalizedCategory, input.certificationCompany, certificationCompany);
  const graderConflict = normalizedCategory === 'video games'
    && input.certificationCompany
    && certificationCompany
    && !videoGameGradersEquivalent(normalizedCategory, input.certificationCompany, certificationCompany);
  const conflict = graderConflict
    ? `Grading company conflicts with the selected video game (${certificationCompany} vs ${input.certificationCompany}); PSA and WATA are equivalent only for video games.`
    : stateConflicts.find((reason) => {
      if (equivalentVideoGameGraders && /grading company differs/i.test(reason)) return false;
      return /raw\/graded|grading company|grade differs|autograph|signed form|signature not declared|signature name|single item versus lot|negative listing/i.test(reason);
    }) ?? null;
  const targetItemYear = text(details.year).match(/^(?:17|18|19|20)\d{2}$/)?.[0] ?? '';
  const candidateItemYears = targetItemYear ? extractExplicitItemYears(title) : [];
  const itemYearConflict = targetItemYear && candidateItemYears.length > 0 && !candidateItemYears.includes(targetItemYear)
    ? `Year conflicts with the selected item (${candidateItemYears.join(', ')} vs ${targetItemYear}).`
    : null;
  const productReason = sportsAssessment?.product.conflicted || sportsAssessment?.product.multiItem
    ? sportsAssessment.product.reason ?? 'Original offered-product observations establish a lot or conflict.'
    : sportsAssessment?.product.form === 'card_set' && targetProduct?.form === 'single_card'
      ? 'single item versus lot/bundle differs (offered card set versus selected single card)'
      : sportsAssessment?.product.form === 'single_card' && targetProduct?.form === 'card_set'
        ? 'single item versus lot/bundle differs (offered single card versus selected card set)'
        : sportsAssessment?.product.form === 'unknown'
          ? 'Original offered product is unresolved; metadata/image review is required.' : null;
  const sportsGradeReason = (sportsAssessment?.graderReason || sportsAssessment?.gradeReason)
    ?? (sportsAssessment && input.grade && gradeComparison !== 'match'
      ? gradeComparison === 'different' ? `Grade conflicts with the selected item (${grade} vs ${input.grade}).`
        : 'Physical card grade is unavailable or unresolved; metadata/image review is required.' : null);
  return {
    matchedTokens,
    matched: (structuredSportsMatch || tokenMatch) && gradeMatch && !conflict && !variationConflict && !itemYearConflict && !productReason && !sportsGradeReason,
    reason: productReason || sportsGradeReason || (variationConflict
      ? variationConflict
      : itemYearConflict
      ? itemYearConflict
      : normalizedCategory === 'sports cards' && !structuredSportsMatch
      ? 'Sports-card player, card number, and year/set identity fields did not match the Goldin title.'
      : !tokenMatch
      ? 'Title/details did not meet the deterministic identity-token threshold.'
      : !gradeMatch
        ? `Grade conflicts with the selected item (${grade ?? 'candidate grade unavailable'} vs ${input.grade}).`
        : conflict && /signed form/i.test(conflict) ? `Autograph ${conflict}` : conflict),
  };
}

function parseGuideMoney(value: string): number | null {
  const match = value.match(/\$\s*([\d,]+(?:\.\d{2})?)/);
  if (!match?.[1]) return null;
  const amount = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function parseGuideCount(value: string): number | null {
  const cleaned = value.replace(/,/g, "").trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const count = Number(cleaned);
  return Number.isSafeInteger(count) ? count : null;
}

function parseComicBookRealmCgcAnalyzerHtml(
  html: string,
  input: SpecialistMarketplaceLookupInput,
  requestUrl: string
): SpecialistMarketplaceLookupResult {
  const source = getSandboxSpecialistSource("comic_book_realm")!;
  const base = {
    source: "comic_book_realm" as const,
    label: source.label,
    searchContract: source.searchContract,
    query: requestUrl,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    messages: [] as string[],
    requestUrl,
    recordCap: SOURCE_RULES.comic_book_realm!.recordCap,
  };
  const document = new JSDOM(html, { url: requestUrl }).window.document;
  const table = Array.from(document.querySelectorAll("table")).find(
    candidate =>
      /grade/i.test(text(candidate.textContent)) &&
      /estimated value/i.test(text(candidate.textContent))
  );
  if (!table)
    return {
      ...base,
      status: "error",
      messages: [
        "Comic Book Realm returned no public CGC grade/value table; no synthetic estimate was created.",
      ],
    };
  const headers = Array.from(
    table.querySelectorAll("tr:first-child th, tr:first-child td")
  ).map(cell => normalize(cell.textContent));
  const indexOf = (name: string) =>
    headers.findIndex(header => header === name || header.includes(name));
  const gradeIndex = indexOf("grade");
  const populationIndex = indexOf("population");
  const lastSaleIndex = indexOf("last sale");
  const recordedIndex = indexOf("recorded sales");
  const estimateIndex = indexOf("estimated value");
  const rows: ComicBookRealmGuideRow[] = [];
  for (const row of Array.from(table.querySelectorAll("tr")).slice(1)) {
    const cells = Array.from(row.querySelectorAll("td, th")).map(cell =>
      text(cell.textContent)
    );
    const grade = gradeIndex >= 0 ? (cells[gradeIndex] ?? "") : "";
    if (!/^\d+(?:\.\d+)?$|^\.\d+$/.test(grade)) continue;
    const lastSaleText = lastSaleIndex >= 0 ? (cells[lastSaleIndex] ?? "") : "";
    rows.push({
      grade,
      population:
        populationIndex >= 0
          ? parseGuideCount(cells[populationIndex] ?? "")
          : null,
      lastSaleDate: extractDate(lastSaleText),
      recordedSales:
        recordedIndex >= 0 ? parseGuideCount(cells[recordedIndex] ?? "") : null,
      estimatedValue:
        estimateIndex >= 0 ? parseGuideMoney(cells[estimateIndex] ?? "") : null,
    });
    if (rows.length >= SOURCE_RULES.comic_book_realm!.recordCap) break;
  }
  if (!rows.length)
    return {
      ...base,
      status: "error",
      messages: [
        "Comic Book Realm returned a CGC table but no grade rows could be parsed deterministically.",
      ],
    };
  const pageText = text(document.body?.textContent);
  const issueTitle =
    text(document.querySelector("h1")?.textContent) ||
    text(document.title) ||
    null;
  const certifiedCategory =
    text(
      Array.from(document.querySelectorAll("tr"))
        .find(row => /certified category/i.test(text(row.textContent)))
        ?.querySelector("td:last-child")?.textContent
    ) || null;
  const totalMatch = pageText.match(/Recorded Sales\s*:?\s*([\d,]+)/i);
  const totalRecordedSales = totalMatch?.[1]
    ? parseGuideCount(totalMatch[1])
    : null;
  const targetGrade = input.grade?.trim() || null;
  const records = rows.map(
    row =>
      ({
        sourceId: "comic_book_realm" as const,
        provider: source.label,
        title: `${issueTitle ?? input.title} · CGC ${row.grade}`,
        description: `Public CGC Analyzer guide row: estimated value ${row.estimatedValue == null ? "unavailable" : `$${row.estimatedValue.toLocaleString()}`}; recorded sales ${row.recordedSales ?? "unavailable"}; last sale ${row.lastSaleDate ?? "unavailable"}.`,
        lotId: null,
        auctionName: "Comic Book Realm CGC Analyzer",
        url: requestUrl,
        imageUrl: null,
        saleStatus: "unknown" as const,
        completed: false,
        price: row.estimatedValue,
        currency: row.estimatedValue != null ? ("USD" as const) : null,
        date: row.lastSaleDate,
        grade: row.grade,
        certificationCompany: "CGC",
        priceBasis: "unknown" as const,
        buyerPremiumIncluded: null,
        winningBid: null,
        buyerPremiumPercentage: null,
        identityMatched:
          !targetGrade || numericGradesEquivalent(targetGrade, row.grade),
        matchedTokens: [],
        exclusionReason:
          "Aggregated guide estimate; not an individual completed sale and never valuation-eligible.",
        valuationEligible: false as const,
      }) satisfies SpecialistMarketplaceRecord
  );
  return {
    ...base,
    status: "success",
    context: records,
    guideRows: rows,
    guideSummary: { issueTitle, certifiedCategory, totalRecordedSales },
    messages: [
      `Comic Book Realm returned ${rows.length} grade rows for ${issueTitle ?? input.title}. Values are grade-specific guide estimates with recorded-sale counts—not individual sold comparables—and cannot affect valuation or the final AI conclusion.`,
    ],
  };
}

export function buildSpecialistMarketplaceRequest(input: SpecialistMarketplaceLookupInput): { url: string | null; error: string | null } {
  const source = getSandboxSpecialistSource(input.sourceId);
  if (!source) return { url: null, error: 'This specialist marketplace source is not registered.' };
  const rule = SOURCE_RULES[input.sourceId];
  if (source.searchContract === 'public_contract_unverified') return { url: null, error: `${source.label} has no verified public completed-sale request contract. Remote lookup is deliberately disabled.` };
  if (source.searchContract === 'price_table_locator_required') return { url: null, error: `${source.label} only exposes a price table/PDF without title-level matching. An exact source lot locator is required before a record can be safely normalized.` };
  if (input.sourceId === 'iconic_auctions') return { url: ICONIC_ARCHIVE_URL, error: null };
  if (input.sourceId === 'goldin' && source.searchContract === 'automatic_title_search') {
    const sourceUrl = text(input.sourceUrl);
    if (!sourceUrl) return { url: GOLDIN_PUBLIC_SOLD_SEARCH_ENDPOINT, error: null };
    return isAllowedSourceUrl(input.sourceId, sourceUrl)
      ? { url: sourceUrl, error: null }
      : { url: null, error: 'That URL is not an allowlisted public Goldin /item/ lot route.' };
  }
  if (input.sourceId === 'weiss' && source.searchContract === 'automatic_title_search') {
    return { url: WEISS_PUBLIC_COMPLETED_LOTS_ENDPOINT, error: null };
  }
  if (input.sourceId === 'hakes' && source.searchContract === 'automatic_title_search') {
    return { url: HAKES_PAST_AUCTIONS_URL, error: null };
  }
  if (input.sourceId === 'theriaults' && source.searchContract === 'automatic_title_search') {
    const sourceUrl = text(input.sourceUrl);
    if (sourceUrl) {
      return isAllowedSourceUrl(input.sourceId, sourceUrl)
        ? { url: sourceUrl, error: null }
        : { url: null, error: "That URL is not an allowlisted public Theriault's event, listing, or archive route." };
    }
    return { url: `${THERIAULTS_ARCHIVE_BASE}/${new Date().getUTCFullYear()}`, error: null };
  }
  if (input.sourceId === 'lcg' && source.searchContract === 'automatic_title_search') {
    return { url: LCG_GALLERY_URL, error: null };
  }
  if (input.sourceId === 'nate_sanders' && source.searchContract === 'automatic_title_search') {
    const query = buildMarketplaceSearchDefinition(input).query.slice(0, 180);
    return { url: `https://natedsanders.com/catalog.aspx?searchby=3&searchvalue=${encodeURIComponent(query)}`, error: null };
  }
  if (input.sourceId === 'tcgplayer_reef' && source.searchContract === 'automatic_title_search') {
    return { url: TCGPLAYER_SEARCH_ENDPOINT, error: null };
  }
  if (input.sourceId === 'comic_book_realm' && source.searchContract === 'automatic_title_search') {
    const sourceUrl = text(input.sourceUrl);
    if (sourceUrl) {
      return isAllowedSourceUrl(input.sourceId, sourceUrl)
        ? { url: sourceUrl, error: null }
        : { url: null, error: 'That URL is not an allowlisted public Comic Book Realm route.' };
    }
    return { url: `${COMIC_BOOK_REALM_CGC_SEARCH_BASE}${encodeURIComponent(comicBookRealmSearchQuery(input))}`, error: null };
  }
  if (input.sourceId === 'comic_book_realm' && source.searchContract === 'public_locator_required') {
    const sourceUrl = text(input.sourceUrl);
    if (!sourceUrl) return { url: null, error: source.searchInstruction };
    return isAllowedSourceUrl(input.sourceId, sourceUrl) ? { url: sourceUrl, error: null } : { url: null, error: 'That URL is not an allowlisted public Comic Book Realm CGC Analyzer route.' };
  }
  if (source.searchContract === 'automatic_title_search') return { url: null, error: `${source.label} is handled by its dedicated adapter rather than this generic specialist route.` };
  const sourceUrl = text(input.sourceUrl);
  if (!sourceUrl) return { url: null, error: source.searchInstruction };
  return isAllowedSourceUrl(input.sourceId, sourceUrl)
    ? { url: sourceUrl, error: null }
    : { url: null, error: `That URL is not an allowlisted public ${source.label} closed-auction, catalog, or lot route.` };
}

export function parseSpecialistMarketplaceHtml(sourceId: SandboxSpecialistSourceId, html: string, input: SpecialistMarketplaceLookupInput, requestUrl: string): SpecialistMarketplaceLookupResult {
  const source = getSandboxSpecialistSource(input.sourceId);
  const base = {
    source: sourceId,
    label: source?.label ?? sourceId,
    searchContract: source?.searchContract ?? 'public_contract_unverified' as SpecialistSourceSearchContract,
    query: input.title,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    messages: [] as string[],
    requestUrl,
    recordCap: SOURCE_RULES[sourceId]?.recordCap ?? SPECIALIST_MARKETPLACE_MAX_RECORDS,
  };
  if (!source) return { ...base, status: 'error', messages: ['This specialist marketplace source is not registered.'] };
  if (!isSandboxSpecialistSourceApplicable(sourceId, input.category, input.itemType)) return { ...base, status: 'not_applicable', messages: [sourceId === 'theriaults' ? `${source.label} is limited to the Vintage Toys Action Figure / Doll item type.` : `${source.label} is not mapped to this item category.`] };
  if (source.searchContract === 'public_contract_unverified' || source.searchContract === 'price_table_locator_required') return { ...base, status: 'unsupported', messages: [source.searchInstruction] };

  if (sourceId === 'comic_book_realm') return parseComicBookRealmCgcAnalyzerHtml(html, input, requestUrl);
  if (sourceId === 'theriaults') return parseTheriaultsEventHtml(html, input, requestUrl);
  const dom = new JSDOM(html, { url: requestUrl });
  const document = dom.window.document;
  const pageText = text(document.body?.textContent);
  const pageDate = extractDate(pageText);
  const pageTitle = text(document.querySelector('h1')?.textContent) || text(document.title);
  const pricePolicy = sourcePriceBasis(sourceId);
  const records = collectCandidateBlocks(sourceId, document).map(({ block, url, anchorText }) => {
    const body = text(block.textContent);
    const title = pickTitle(anchorText, body, pageTitle);
    const parsingDescription = descriptionForEvidence(block.innerHTML);
    const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: parsingDescription });
    const itemDetails = descriptionMetadata.metadata;
    const amount = extractRealizedAmount(body);
    const completed = Boolean(amount && hasExplicitCompletedStatus(body));
    const grade = resolveSpecialistCandidateGrade(input, title, parsingDescription, null);
    const certificationCompany = extractCertificationCompany(parsingDescription);
    const identity = identityReview(input, title, parsingDescription, grade, certificationCompany);
    const record: SpecialistMarketplaceRecord = {
      sourceId,
      provider: source.label,
      title,
      description: body.slice(0, 2_000) || null,
      rawMetadata: { description: block.innerHTML },
      ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
      descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields,
      lotId: extractLotId(body, url),
      auctionName: pageTitle || null,
      url,
      imageUrl: (() => {
        const image = block.querySelector('img[src]')?.getAttribute('src');
        return image ? canonicalUrl(new URL(image, requestUrl).toString()) : null;
      })(),
      saleStatus: completed ? 'completed' : 'unknown',
      completed,
      price: completed ? amount : null,
      currency: completed && /\$/i.test(body) ? 'USD' : null,
      date: extractDate(body) ?? pageDate,
      grade,
      certificationCompany,
      priceBasis: pricePolicy.priceBasis,
      buyerPremiumIncluded: pricePolicy.buyerPremiumIncluded,
      winningBid: null,
      buyerPremiumPercentage: null,
      identityMatched: identity.matched,
      matchedTokens: identity.matchedTokens,
      exclusionReason: !completed
        ? 'No explicit completed-sale wording and realized amount were found in the public record.'
        : !identity.matched
          ? identity.reason ?? 'Identity could not be confirmed.'
          : 'Context-only pending source-specific price-basis and signed-admission validation.',
      valuationEligible: false,
    };
    return record;
  });
  const sales = records.filter((record) => record.completed && record.identityMatched);
  return {
    ...base,
    status: 'success',
    sales,
    context: records.filter((record) => !record.completed || !record.identityMatched),
    messages: [`${source.label} read one bounded public page and found ${records.length} candidate record${records.length === 1 ? '' : 's'}; ${sales.length} passed deterministic completed-sale and identity checks. All results remain context-only and cannot affect valuation or the final AI conclusion.`],
  };
}

type GoldinPublicLotResponse = {
  auction_title?: unknown;
  lot?: {
    title?: unknown;
    description?: unknown;
    grade?: unknown;
    lot_grade?: unknown;
    grading_company?: unknown;
    cert_number?: unknown;
    [key: string]: unknown;
    lot_id?: unknown;
    lot_number?: unknown;
    status?: unknown;
    final_price?: unknown;
    buyer_premium?: unknown;
    end_timestamp?: unknown;
    primary_image_name?: unknown;
    image_url?: unknown;
    imageUrl?: unknown;
    image?: unknown;
    images?: unknown;
  };
};

type GoldinPublicSearchLot = {
  title?: unknown;
  description?: unknown;
  grade?: unknown;
  lot_grade?: unknown;
  grading_company?: unknown;
  cert_number?: unknown;
  [key: string]: unknown;
  lot_id?: unknown;
  lot_number?: unknown;
  meta_slug?: unknown;
  status?: unknown;
  current_price?: unknown;
  buyer_premium?: unknown;
  end_timestamp?: unknown;
  primary_image_name?: unknown;
  image_url?: unknown;
  imageUrl?: unknown;
  image?: unknown;
  images?: unknown;
};

type GoldinPublicSearchResponse = {
  searchalgolia?: {
    lots?: GoldinPublicSearchLot[];
    total?: unknown;
  };
};

type WeissPublicAuction = {
  id?: unknown;
  name?: unknown;
  is_completed?: unknown;
  completes_at?: unknown;
  currency_code?: unknown;
};

type WeissPublicSearchLot = {
  id?: unknown;
  auction_id?: unknown;
  number?: unknown;
  name?: unknown;
  description_html?: unknown;
  focal_media_file_url_thumb_image?: unknown;
  is_completed?: unknown;
  leading_bid_amount_cents?: unknown;
  auction?: WeissPublicAuction;
};

type WeissPublicSearchResponse = {
  data?: WeissPublicSearchLot[];
  total_count?: unknown;
};

function epochSecondsToIso(value: unknown): string | null {
  const seconds = numberValue(value);
  if (seconds == null || seconds <= 0) return null;
  const date = new Date(seconds * 1_000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function plainHtml(value: unknown): string {
  return decodeHtml(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Only parsing views are clipped; provider and display descriptions remain full. */
function descriptionForEvidence(value: unknown): string {
  return plainHtml(itemDescriptionForParsing(typeof value === 'string' ? value : ''));
}

function publicWeissLotUrl(auctionId: unknown, lotId: unknown): string | null {
  const auction = numberValue(auctionId);
  const lot = numberValue(lotId);
  return auction != null && lot != null
    ? canonicalUrl(`https://weiss.auction/auctions/${Math.trunc(auction)}/lots/${Math.trunc(lot)}`)
    : null;
}

function buildWeissCompletedLotSearchUrl(query: string): string {
  const search = new URLSearchParams({
    page_number: '1',
    page_size: String(SOURCE_RULES.weiss!.recordCap),
    filters: `text_search:${query}|auction_completes_at:-1`,
  });
  return `${WEISS_PUBLIC_COMPLETED_LOTS_ENDPOINT}?${search.toString()}`;
}

function autographTargetMetadata(input: SpecialistMarketplaceLookupInput): string {
  return buildVisualTargetMetadata({
    title: input.title,
    category: input.category,
    itemType: 'signed_item',
    fullItemDetails: parseDetails(input.itemDetails),
  });
}

function parseWeissPublicSearchResponse(input: SpecialistMarketplaceLookupInput, requestUrl: string, payload: WeissPublicSearchResponse, query: string): SpecialistMarketplaceLookupResult {
  const source = getSandboxSpecialistSource('weiss')!;
  const lots = Array.isArray(payload.data) ? payload.data.slice(0, SOURCE_RULES.weiss!.recordCap) : [];
  const base = {
    source: 'weiss' as const,
    label: source.label,
    searchContract: source.searchContract,
    query,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl,
    recordCap: SOURCE_RULES.weiss!.recordCap,
  };
  const records = lots.map((lot) => {
    const auction = lot.auction;
    const title = text(lot.name);
    const description = plainHtml(lot.description_html);
    const parsingDescription = descriptionForEvidence(lot.description_html);
    const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: parsingDescription, provider: lot });
    const itemDetails = descriptionMetadata.metadata;
    const date = epochSecondsToIso(auction?.completes_at);
    const winningBidCents = numberValue(lot.leading_bid_amount_cents);
    const winningBid = winningBidCents != null ? winningBidCents / 100 : null;
    const currency = text(auction?.currency_code).toUpperCase() === 'USD' ? 'USD' as const : null;
    // The browser-visible provider record calls this a leading bid. With both
    // the lot and its parent auction marked completed, it is the final hammer
    // bid—not an active-listing current bid. We never add buyer premium.
    const completed = lot.is_completed === true
      && auction?.is_completed === true
      && date != null
      && currency === 'USD'
      && winningBid != null
      && winningBid > 0;
    const grade = resolveSpecialistCandidateGrade(input, title, parsingDescription, null);
    const certificationCompany = extractCertificationCompany(`${title} ${parsingDescription}`);
    const identity = identityReview(input, title, parsingDescription, grade, certificationCompany);
    const sharedAutographExclusion = normalize(input.category).replace(/_/g, ' ') === 'autographs'
      ? autographMarketExclusionReason(autographTargetMetadata(input), { title, description: parsingDescription })
      : null;
    const admittedIdentity = sharedAutographExclusion
      ? { matched: false, matchedTokens: [], reason: sharedAutographExclusion }
      : identity;
    const record: SpecialistMarketplaceRecord = {
      sourceId: 'weiss',
      provider: source.label,
      title: title || 'Untitled public Weiss lot',
      description: description || null,
      rawMetadata: { ...lot },
      ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
      descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields,
      lotId: text(lot.number) || (lot.id != null ? String(lot.id) : null),
      auctionName: text(auction?.name) || null,
      url: publicWeissLotUrl(lot.auction_id, lot.id),
      imageUrl: canonicalUrl(text(lot.focal_media_file_url_thumb_image)) ?? null,
      saleStatus: completed ? 'completed' : 'unknown',
      completed,
      price: completed ? winningBid : null,
      currency: completed ? currency : null,
      date,
      grade,
      certificationCompany,
      priceBasis: completed ? 'closed' : 'unknown',
      buyerPremiumIncluded: completed ? false : null,
      winningBid: completed ? winningBid : null,
      buyerPremiumPercentage: null,
      identityMatched: admittedIdentity.matched,
      matchedTokens: admittedIdentity.matchedTokens,
      exclusionReason: !completed
        ? 'The public Weiss result did not provide completed lot and auction flags, completed date, positive final leading bid, and explicit USD currency together.'
        : !admittedIdentity.matched
          ? admittedIdentity.reason ?? 'Identity could not be confirmed.'
          : null,
      valuationEligible: completed && admittedIdentity.matched,
    };
    return record;
  });
  const sales = records.filter((record) => record.completed && record.identityMatched);
  return {
    ...base,
    status: 'success',
    sales,
    context: records.filter((record) => !record.completed || !record.identityMatched),
    messages: [`Weiss ran one public completed-lot title search capped at ${base.recordCap} candidates and received ${lots.length}. ${sales.length} passed deterministic completed-sale and identity checks and are valuation candidates. Displayed prices are the returned final hammer bids; buyer premium is not added. Incomplete or identity-mismatched records remain context-only and cannot affect valuation.`],
  };
}

function publicGoldinRecordUrl(value: unknown): string | null {
  const slug = text(value);
  return /^[a-z0-9-]{8,240}$/i.test(slug)
    ? canonicalUrl(`https://goldin.co/item/${encodeURIComponent(slug)}`)
    : null;
}

function publicGoldinImageUrl(value: unknown): string | null {
  if (typeof value === 'string') {
    const candidate = canonicalUrl(value.trim());
    return candidate && /^https:\/\//i.test(candidate) ? candidate : null;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = publicGoldinImageUrl(entry);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['url', 'src', 'image_url', 'imageUrl', 'thumbnail', 'thumbnailUrl']) {
      const found = publicGoldinImageUrl(record[key]);
      if (found) return found;
    }
  }
  return null;
}

const GOLDIN_PUBLIC_IMAGE_CDN = 'https://d2tt46f3mh26nl.cloudfront.net';

function publicGoldinLotImageUrl(lotId: unknown, imageName: unknown): string | null {
  const direct = publicGoldinImageUrl(imageName);
  if (direct) return direct;
  const id = text(lotId);
  const name = text(imageName);
  // Goldin's own public JavaScript builds image URLs from the lot ID and
  // primary image name, then appends the responsive @1x suffix.
  if (!id || !name || !/^[a-z0-9-]{6,120}$/i.test(id) || !/^[a-z0-9._-]{6,180}$/i.test(name)) return null;
  return `${GOLDIN_PUBLIC_IMAGE_CDN}/public/Lots/${encodeURIComponent(id)}/${encodeURIComponent(name)}@1x`;
}

function goldinDescription(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

async function fetchGoldinPublicLotDetail(url: string): Promise<{ title: string; description: string | null; original: Record<string, unknown>; imageUrl: string | null } | null> {
  const slug = publicGoldinLotSlug(url);
  if (!slug) return null;
  try {
    const response = await fetch(`${GOLDIN_PUBLIC_LOT_ENDPOINT}${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' },
      redirect: 'error',
      signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
    });
    if (!response.ok || !/json/i.test(response.headers.get('content-type') ?? '')) return null;
    const payload = await response.json() as GoldinPublicLotResponse;
    return {
      title: text(payload.lot?.title),
      description: goldinDescription(payload.lot?.description),
      original: { ...payload.lot },
      imageUrl: publicGoldinLotImageUrl(payload.lot?.lot_id, payload.lot?.primary_image_name)
        ?? publicGoldinImageUrl(payload.lot?.image_url ?? payload.lot?.imageUrl ?? payload.lot?.image ?? payload.lot?.images),
    };
  } catch {
    return null;
  }
}

async function enrichGoldinSearchRecords(input: SpecialistMarketplaceLookupInput, records: SpecialistMarketplaceRecord[]): Promise<{ records: SpecialistMarketplaceRecord[]; detailCount: number; pcgsCount: number }> {
  let detailCount = 0;
  let pcgsCount = 0;
  const enriched = await Promise.all(records.map(async (record, index) => {
    // Normalize every captured row, but do not expand the existing external
    // detail/certification acquisition budget when a provider over-returns.
    if (!record.url || index >= SOURCE_RULES.goldin!.recordCap) return record;
    const detail = await fetchGoldinPublicLotDetail(record.url);
    if (!detail) return record;
    detailCount += 1;
    const combined = `${detail.title} ${descriptionForEvidence(detail.description)}`.trim();
    const company = extractCertificationCompany(combined);
    const certNumber = extractCertificationNumber(combined, company);
    const gradeSource = combined.replace(/\b(?:cert(?:ification)?(?:\s*(?:number|no\.?|#))?|cert\.?)\s*[:#-]*\d{6,12}(?:-\d{1,4})?\b/gi, '');
    let verifiedGrade: string | null = null;
    let verifiedName: string | null = null;
    if (input.category === 'coins' && company === 'PCGS' && certNumber) {
      const pcgs = await lookupPcgsCertification(certNumber);
      if (pcgs.status === 'success' && pcgs.data) {
        pcgsCount += 1;
        verifiedGrade = text(pcgs.data.grade) || null;
        verifiedName = text(pcgs.data.name) || null;
      }
    }
    const title = detail.title || record.title;
    const description = detail.description ?? record.description;
    const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: description ?? '', existing: record.itemDetails });
    const itemDetails = descriptionMetadata.metadata;
    const sportsAssessment = normalize(input.category) === 'sports cards'
      ? assessGoldinSportsCardCandidate(input, title, description, detail.original, record.rawMetadata)
      : null;
    const coinGrade = input.category === 'coins' && (company === 'PCGS' || company === 'NGC')
      ? gradeSource.match(/\b(?:grade(?:d)?\s*)?(MS|PR|PF|AU|XF|EF|VF|F|G|PO|AG|FR|BU|SP)\s*(\d{1,3}(?:\.\d+)?\+?)/i)
      : null;
    const grade = sportsAssessment ? sportsAssessment.grade : verifiedGrade
      || (coinGrade ? `${coinGrade[1].toUpperCase()}${coinGrade[2]}` : null)
      || resolveSpecialistCandidateGrade(input, title, description ?? '', record.grade ?? undefined);
    const certificationCompany = meaningfulMetadataText(detail.original.grading_company) || company || record.certificationCompany;
    const identity = identityReview(input, title, verifiedName ? `${descriptionForEvidence(description)} ${verifiedName}` : description ?? '', grade, certificationCompany, detail.original, record.rawMetadata);
    const normalizedInputGrade = normalize(input.grade ?? '').replace(/\s+/g, '');
    const normalizedCandidateGrade = normalize(grade ?? '').replace(/\s+/g, '');
    const gradeCompatible = sportsAssessment ? compareComparableGrades(input.grade, grade, { category: input.category, allowBareNumeric: true }) !== 'different' : Boolean(input.grade && grade && (
      numericGradesEquivalent(input.grade, grade) || normalizedInputGrade === normalizedCandidateGrade
    ));
    const gradeConflict = input.grade && grade && !gradeCompatible
      ? `Grade conflicts with the selected item (${grade} vs ${input.grade}).`
      : null;
    return {
      ...record,
      title,
      description,
      rawMetadata: { ...record.rawMetadata, ...detail.original },
      goldinOriginalObservations: { ...record.goldinOriginalObservations, detail: detail.original },
      ...(sportsAssessment ? { saleForm: sportsAssessment.saleForm, lotQuantity: sportsAssessment.lotQuantity } : {}),
      ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
      descriptionMetadataFields: [...new Set([...(record.descriptionMetadataFields ?? []), ...descriptionMetadata.descriptionMetadataFields])],
      imageUrl: detail.imageUrl ?? record.imageUrl,
      grade,
      certificationCompany,
      certificateNumber: meaningfulMetadataText(detail.original.cert_number) || certNumber || record.certificateNumber || null,
      identityMatched: identity.matched && !gradeConflict,
      matchedTokens: identity.matchedTokens,
      exclusionReason: gradeConflict || (!identity.matched ? identity.reason ?? 'Identity could not be confirmed.' : record.exclusionReason),
      valuationEligible: Boolean(record.completed && record.date && record.price != null && record.price > 0 && identity.matched && !gradeConflict),
      ...(verifiedName ? { auctionName: record.auctionName || `PCGS verified: ${verifiedName}` } : {}),
    } satisfies SpecialistMarketplaceRecord;
  }));
  return { records: enriched, detailCount, pcgsCount };
}

async function parseGoldinPublicSearchResponse(input: SpecialistMarketplaceLookupInput, payload: GoldinPublicSearchResponse): Promise<SpecialistMarketplaceLookupResult> {
  const source = getSandboxSpecialistSource('goldin')!;
  const lots = Array.isArray(payload.searchalgolia?.lots) ? payload.searchalgolia!.lots : [];
  const base = {
    source: 'goldin' as const,
    label: source.label,
    searchContract: source.searchContract,
    query: buildGoldinSearchQuery(input),
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl: GOLDIN_PUBLIC_SOLD_SEARCH_ENDPOINT,
    recordCap: SOURCE_RULES.goldin!.recordCap,
  };
  const records = lots.map((lot) => {
    const title = text(lot.title);
    // Goldin's public browser result contract supplies dollar-denominated
    // winning-bid amounts (for example, 425000 plus a 20% premium is 510000).
    const winningBid = numberValue(lot.current_price);
    const buyerPremiumPercentage = numberValue(lot.buyer_premium);
    const completed = normalize(lot.status) === 'completed sold' && winningBid != null && buyerPremiumPercentage != null;
    const allInPrice = completed ? Math.round(winningBid * (1 + buyerPremiumPercentage / 100) * 100) / 100 : null;
    const dateText = text(lot.end_timestamp);
    const date = dateText && Number.isFinite(Date.parse(dateText)) ? new Date(dateText).toISOString() : null;
    const description = goldinDescription(lot.description);
    const original = { ...lot };
    const sportsAssessment = normalize(input.category) === 'sports cards' ? assessGoldinSportsCardCandidate(input, title, description, original) : null;
    const grade = sportsAssessment ? sportsAssessment.grade : resolveSpecialistCandidateGrade(input, title, description ?? '', null);
    const certificationCompany = meaningfulMetadataText(lot.grading_company) || extractCertificationCompany(title);
    const identity = identityReview(input, title, description ?? '', grade, certificationCompany, original);
    const lotId = text(lot.lot_id) || (lot.lot_number != null ? String(lot.lot_number) : null);
    const valuationEligible = Boolean(completed && date && allInPrice != null && allInPrice > 0 && identity.matched);
    return {
      sourceId: 'goldin' as const,
      provider: source.label,
      title: title || 'Untitled public Goldin lot',
      description,
      rawMetadata: original,
      goldinOriginalObservations: { search: original },
      ...(sportsAssessment ? { saleForm: sportsAssessment.saleForm, lotQuantity: sportsAssessment.lotQuantity } : {}),
      lotId,
      auctionName: null,
      url: publicGoldinRecordUrl(lot.meta_slug),
      imageUrl: publicGoldinLotImageUrl(lot.lot_id, lot.primary_image_name)
        ?? publicGoldinImageUrl(lot.image_url ?? lot.imageUrl ?? lot.image ?? lot.images),
      saleStatus: completed ? 'completed' as const : 'unknown' as const,
      completed,
      price: allInPrice,
      currency: allInPrice != null ? 'USD' as const : null,
      date,
      grade,
      certificationCompany,
      certificateNumber: meaningfulMetadataText(lot.cert_number) || null,
      priceBasis: completed ? 'closed' as const : 'unknown' as const,
      buyerPremiumIncluded: completed ? true : null,
      winningBid,
      buyerPremiumPercentage,
      identityMatched: identity.matched,
      matchedTokens: identity.matchedTokens,
      exclusionReason: !completed
        ? 'The public Goldin search record did not provide Completed_Sold status, winning bid, and buyer-premium percentage together.'
        : !date
          ? 'Goldin did not provide a valid completed-sale date.'
          : !identity.matched
            ? identity.reason ?? 'Identity could not be confirmed.'
            : !valuationEligible
              ? 'Goldin record did not pass the positive-price admission gate.'
              : null,
      valuationEligible,
    } satisfies SpecialistMarketplaceRecord;
  });
  const enrichment = await enrichGoldinSearchRecords(input, records);
  const enrichedRecords = enrichment.records;
  const sales = enrichedRecords.filter((record) => record.completed && record.identityMatched);
  return {
    ...base,
    status: 'success',
    sales,
    context: enrichedRecords.filter((record) => !record.completed || !record.identityMatched),
    messages: [`Goldin ran one anonymous public sold-lot title search requesting at most ${base.recordCap} candidates and retained all ${lots.length} captured lots. It opened ${enrichment.detailCount} public lot-detail pages within the existing ${base.recordCap}-record enrichment budget for descriptions and certification text${enrichment.pcgsCount ? ` and verified ${enrichment.pcgsCount} PCGS certificate${enrichment.pcgsCount === 1 ? '' : 's'}` : ''}. ${sales.length} passed deterministic completed-sale, dated-price, identity, and admission checks. Goldin’s returned dollar winning bids were combined with the returned buyer-premium percentage for the all-in analyzer price. Non-qualifying records remain context-only.`],
  };
}

function parseGoldinPublicLotResponse(input: SpecialistMarketplaceLookupInput, sourceUrl: string, payload: GoldinPublicLotResponse): SpecialistMarketplaceLookupResult {
  const source = getSandboxSpecialistSource('goldin')!;
  const base = {
    source: 'goldin' as const,
    label: source.label,
    searchContract: source.searchContract,
    query: input.title,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl: sourceUrl,
    recordCap: 1,
  };
  const lot = payload.lot;
  if (!lot) return { ...base, status: 'error' as const, messages: ['Goldin returned a public response without a lot record; it was not interpreted as a sale.'] };

  const title = text(lot.title);
  const description = goldinDescription(lot.description);
  const original = { ...lot };
  const descriptionMetadata = extractDescriptionMetadataWithSources({ title, description: description ?? '', provider: lot });
  const itemDetails = descriptionMetadata.metadata;
  const winningBid = numberValue(lot.final_price);
  const buyerPremiumPercentage = numberValue(lot.buyer_premium);
  const completed = normalize(lot.status) === 'completed sold' && winningBid != null && buyerPremiumPercentage != null;
  const allInPrice = completed ? Math.round(winningBid * (1 + buyerPremiumPercentage / 100) * 100) / 100 : null;
  const dateText = text(lot.end_timestamp);
  const date = dateText && Number.isFinite(Date.parse(dateText)) ? new Date(dateText).toISOString() : null;
  const sportsAssessment = normalize(input.category) === 'sports cards' ? assessGoldinSportsCardCandidate(input, title, description, original) : null;
  const grade = sportsAssessment ? sportsAssessment.grade : resolveSpecialistCandidateGrade(input, title, description ?? '', null);
  const certificationCompany = meaningfulMetadataText(lot.grading_company) || extractCertificationCompany(`${title} ${descriptionForEvidence(description)}`);
  const identity = identityReview(input, title, description ?? '', grade, certificationCompany, original);
  const lotId = text(lot.lot_id) || (lot.lot_number != null ? String(lot.lot_number) : null);
  const valuationEligible = Boolean(completed && date && allInPrice != null && allInPrice > 0 && identity.matched);
  const record: SpecialistMarketplaceRecord = {
    sourceId: 'goldin',
    provider: source.label,
    title: title || 'Untitled public Goldin lot',
    description,
    rawMetadata: original,
    goldinOriginalObservations: { detail: original },
    ...(sportsAssessment ? { saleForm: sportsAssessment.saleForm, lotQuantity: sportsAssessment.lotQuantity } : {}),
    ...(Object.keys(itemDetails).length ? { itemDetails } : {}),
    descriptionMetadataFields: descriptionMetadata.descriptionMetadataFields,
    lotId,
    auctionName: text(payload.auction_title) || null,
    url: canonicalUrl(sourceUrl),
    imageUrl: publicGoldinLotImageUrl(lot.lot_id, lot.primary_image_name)
      ?? publicGoldinImageUrl(lot.image_url ?? lot.imageUrl ?? lot.image ?? lot.images),
    saleStatus: completed ? 'completed' : 'unknown',
    completed,
    price: allInPrice,
    currency: allInPrice != null ? 'USD' : null,
    date,
    grade,
    certificationCompany,
    certificateNumber: meaningfulMetadataText(lot.cert_number) || null,
    priceBasis: completed ? 'closed' : 'unknown',
    buyerPremiumIncluded: completed ? true : null,
    winningBid,
    buyerPremiumPercentage,
    identityMatched: identity.matched,
    matchedTokens: identity.matchedTokens,
    exclusionReason: !completed
      ? 'The public Goldin lot did not provide Completed_Sold status, winning bid, and buyer-premium percentage together.'
      : !date
        ? 'Goldin did not provide a valid completed-sale date.'
      : !identity.matched
        ? identity.reason ?? 'Identity could not be confirmed.'
        : !valuationEligible ? 'Goldin record did not pass the positive-price admission gate.' : null,
    valuationEligible,
  };
  const sales = record.completed && record.identityMatched ? [record] : [];
  return {
    ...base,
    status: 'success',
    sales,
    context: sales.length ? [] : [record],
    messages: [`Goldin read one public supplied lot URL. ${completed ? `Winning bid $${winningBid.toLocaleString()} plus ${buyerPremiumPercentage}% buyer premium equals displayed all-in analyzer price $${allInPrice!.toLocaleString()}.` : 'The lot did not meet the completed-sale field requirement.'} Only records passing the dated-price and identity gates can affect valuation.`],
  };
}

async function lookupGoldinPublicSearch(input: SpecialistMarketplaceLookupInput): Promise<SpecialistMarketplaceLookupResult> {
  const source = getSandboxSpecialistSource('goldin')!;
  const queries = buildGoldinSearchQueries(input);
  const moviesDefinition = buildMoviesGoldinSearchDefinition(input);
  const retrievalCoverage: NonNullable<SpecialistMarketplaceLookupResult['retrievalCoverage']> = [];
  const diagnostics = () => moviesDefinition ? {
    plannedFallbackQueries: queries.slice(1),
    executedQueries: retrievalCoverage.map((receipt) => receipt.query),
    retrievalCoverage,
  } : {};
  const query = queries[0] ?? '';
  const empty = {
    source: 'goldin' as const,
    label: source.label,
    searchContract: source.searchContract,
    query,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl: GOLDIN_PUBLIC_SOLD_SEARCH_ENDPOINT,
    recordCap: SOURCE_RULES.goldin!.recordCap,
  };
  if (!query) return { ...empty, ...diagnostics(), status: 'setup_required' as const, messages: ['Goldin automatic search requires an item title.'] };
  const errors: string[] = [];
  for (const [index, candidateQuery] of queries.entries()) {
    const receipt: (typeof retrievalCoverage)[number] = { query: candidateQuery, executed: true, status: 'error', outcome: 'network_error', received: null, httpStatus: null };
    if (moviesDefinition) retrievalCoverage.push(receipt);
    const body = {
      search: {
        queryType: 'Highest_Bids',
        keyword: candidateQuery,
        size: empty.recordCap,
        from: 0,
        show_only: 'Sold',
        hasAnalyticsConsent: false,
      },
    };
    try {
      const response = await fetch(GOLDIN_PUBLIC_SOLD_SEARCH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
      });
      receipt.httpStatus = response.status;
      if (!response.ok) {
        receipt.outcome = 'http_error';
        errors.push(`${candidateQuery}: HTTP ${response.status}`);
        continue;
      }
      if (!/json/i.test(response.headers.get('content-type') ?? '')) {
        receipt.outcome = 'unsupported_response';
        errors.push(`${candidateQuery}: unsupported response type`);
        continue;
      }
      const payload = await response.json() as GoldinPublicSearchResponse;
      if (moviesDefinition && !Array.isArray(payload?.searchalgolia?.lots)) {
        receipt.outcome = 'invalid_response';
        errors.push(`${candidateQuery}: response did not provide a lots array`);
        continue;
      }
      const returnedLots = Array.isArray(payload.searchalgolia?.lots) ? payload.searchalgolia!.lots : [];
      receipt.status = 'success';
      receipt.received = returnedLots.length;
      receipt.outcome = returnedLots.length ? 'success_records' : 'not_found';
      if (returnedLots.length === 0 && index < queries.length - 1) continue;
      const parsed = await parseGoldinPublicSearchResponse(input, payload);
      return {
        ...parsed,
        ...diagnostics(),
        query: queries.slice(0, index + 1).join(' → '),
        messages: [moviesDefinition
          ? `Goldin attempted ${retrievalCoverage.length} bounded query variant${retrievalCoverage.length === 1 ? '' : 's'}; “${candidateQuery}” returned ${returnedLots.length} lots. Earlier failed requests, if any, are reported separately.`
          : `Goldin checked ${index + 1} bounded query variant${index === 0 ? '' : 's'} and used “${candidateQuery}”${index === 0 ? '' : ' after stricter queries returned zero lots'}.`, ...parsed.messages, ...errors],
      };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      receipt.status = 'error';
      receipt.received = null;
      receipt.outcome = timedOut ? 'timeout' : error instanceof SyntaxError ? 'invalid_response' : 'network_error';
      errors.push(`${candidateQuery}: ${timedOut ? 'timed out' : 'request failed'}`);
    }
  }
  return {
    ...empty,
    ...diagnostics(),
    query: queries.join(' → '),
    status: 'error' as const,
    messages: [moviesDefinition
      ? `Goldin attempted ${retrievalCoverage.length} bounded query variants without a usable final response. Failed requests are not zero-result searches. No pagination, account access, or workaround was attempted.`
      : `Goldin checked ${queries.length} bounded query variants but returned no lots. No pagination, account access, or workaround was attempted.`, ...errors],
  };
}

async function lookupGoldinPublicLot(input: SpecialistMarketplaceLookupInput, sourceUrl: string): Promise<SpecialistMarketplaceLookupResult> {
  const source = getSandboxSpecialistSource('goldin')!;
  const slug = publicGoldinLotSlug(sourceUrl);
  const empty = {
    source: 'goldin' as const,
    label: source.label,
    searchContract: source.searchContract,
    query: input.title,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl: sourceUrl,
    recordCap: 1,
  };
  if (!slug) return { ...empty, status: 'setup_required' as const, messages: ['Paste a public Goldin /item/ lot URL.'] };
  try {
    const response = await fetch(`${GOLDIN_PUBLIC_LOT_ENDPOINT}${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' },
      redirect: 'error',
      signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
    });
    if (!response.ok) return { ...empty, status: 'error' as const, messages: [`Goldin public lot data returned HTTP ${response.status}; no retry or access workaround was attempted.`] };
    if (!/json/i.test(response.headers.get('content-type') ?? '')) return { ...empty, status: 'error' as const, messages: ['Goldin public lot data returned an unsupported response type; it was not parsed.'] };
    return parseGoldinPublicLotResponse(input, sourceUrl, await response.json() as GoldinPublicLotResponse);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ...empty, status: 'error' as const, messages: [timedOut ? 'Goldin public lot data timed out; no retry was attempted.' : 'Goldin public lot data could not be reached; no access workaround was attempted.'] };
  }
}

async function lookupWeissPublicCompletedLots(input: SpecialistMarketplaceLookupInput): Promise<SpecialistMarketplaceLookupResult> {
  const source = getSandboxSpecialistSource('weiss')!;
  const query = buildMarketplaceSearchDefinition(input).query.slice(0, 240);
  const requestUrl = query ? buildWeissCompletedLotSearchUrl(query) : WEISS_PUBLIC_COMPLETED_LOTS_ENDPOINT;
  const empty = {
    source: 'weiss' as const,
    label: source.label,
    searchContract: source.searchContract,
    query,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl,
    recordCap: SOURCE_RULES.weiss!.recordCap,
  };
  if (!query) return { ...empty, status: 'setup_required' as const, messages: ['Weiss automatic search requires an item title.'] };
  try {
    const response = await fetch(requestUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' },
      redirect: 'error',
      signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
    });
    if (!response.ok) return { ...empty, status: 'error' as const, messages: [`Weiss public completed-lot search returned HTTP ${response.status}; no retry, pagination, login, or workaround was attempted.`] };
    if (!isAllowedSourceUrl('weiss', response.url)) return { ...empty, status: 'error' as const, messages: ['Weiss public completed-lot search redirected outside the allowlisted contract; the response was not parsed.'] };
    if (!/json/i.test(response.headers.get('content-type') ?? '')) return { ...empty, status: 'error' as const, messages: ['Weiss public completed-lot search returned an unsupported response type; it was not parsed.'] };
    return parseWeissPublicSearchResponse(input, response.url, await response.json() as WeissPublicSearchResponse, query);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ...empty, status: 'error' as const, messages: [timedOut ? 'Weiss public completed-lot search timed out; no retry was attempted.' : 'Weiss public completed-lot search could not be reached; no access workaround was attempted.'] };
  }
}


function reefNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function newReefApiAudit(): ReefApiAudit {
  return { apiCalls: 0, searchCalls: 0, detailCalls: 0, estimatedCredits: 0, creditBasis: 'one-credit-per-request' };
}

function applyHistoryWindow<T extends { date: string | null }>(records: T[], historyWindow: 'recent_12_months' | 'historical' | 'all'): T[] {
  if (historyWindow === 'all') return records;
  const cutoff = Date.now() - 365 * 24 * 60 * 60 * 1000;
  return records.filter((record) => {
    if (!record.date) return true;
    const timestamp = Date.parse(record.date);
    if (!Number.isFinite(timestamp)) return true;
    return historyWindow === 'recent_12_months' ? timestamp >= cutoff : timestamp < cutoff;
  });
}

function reefBase(sourceId: 'tcgplayer_reef', input: SpecialistMarketplaceLookupInput, requestUrl: string) {
  const source = getSandboxSpecialistSource(sourceId)!;
  return {
    source: sourceId,
    label: source.label,
    searchContract: source.searchContract,
    query: buildMarketplaceSearchDefinition(input).query.slice(0, 180),
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl,
    recordCap: SOURCE_RULES[sourceId]!.recordCap,
    historyWindow: input.historyWindow ?? 'recent_12_months',
    reefApiAudit: newReefApiAudit(),
  };
}

async function reefPost<T>(endpoint: string, body: Record<string, unknown>, audit: ReefApiAudit, kind: 'search' | 'detail'): Promise<T> {
  audit.apiCalls += 1;
  audit.estimatedCredits += 1;
  if (kind === 'search') audit.searchCalls += 1;
  else audit.detailCalls += 1;
  if (!ENV.reefApiKey) throw new Error('ReefAPI is not configured for this sandbox.');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-API-Key': ENV.reefApiKey },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ReefAPI returned HTTP ${response.status}.`);
  const payload = await response.json() as { ok?: boolean; data?: T; error?: { message?: string } };
  if (!payload.ok || payload.data == null) throw new Error(payload.error?.message ?? 'ReefAPI returned no usable data.');
  return payload.data;
}

type TcgSearchData = { results?: Array<Record<string, unknown>> };
type TcgSalesData = { product?: Record<string, unknown>; sales?: Array<Record<string, unknown>> };

function reefRecord(
  sourceId: 'tcgplayer_reef',
  input: SpecialistMarketplaceLookupInput,
  fields: { title: string; description?: string; lotId?: string | null; url?: string | null; imageUrl?: string | null; date?: string | null; price?: number | null; currency?: string | null; completed: boolean; grade?: string | null; certificationCompany?: string | null; detail: string },
): SpecialistMarketplaceRecord {
  const grade = resolveSpecialistCandidateGrade(input, fields.title, fields.description ?? '', fields.grade ?? undefined);
  const identity = identityReview(input, fields.title, `${fields.title} ${fields.description ?? ''}`, grade, fields.certificationCompany ?? null);
  const usdCompleted = fields.completed && fields.currency?.toUpperCase() === 'USD' && Boolean(fields.price);
  return {
    sourceId,
    provider: getSandboxSpecialistSource(sourceId)!.label,
    title: fields.title || 'Untitled ReefAPI record',
    description: fields.description?.slice(0, 2_000) ?? null,
    lotId: fields.lotId ?? null,
    auctionName: null,
    url: fields.url ?? null,
    imageUrl: fields.imageUrl ?? null,
    saleStatus: usdCompleted ? 'completed' : 'unknown',
    completed: usdCompleted,
    price: usdCompleted ? fields.price! : null,
    currency: usdCompleted ? 'USD' : null,
    date: fields.date ?? null,
    grade,
    certificationCompany: fields.certificationCompany ?? null,
    priceBasis: usdCompleted ? 'closed' : 'unknown',
    buyerPremiumIncluded: null,
    winningBid: usdCompleted ? fields.price! : null,
    buyerPremiumPercentage: null,
    identityMatched: identity.matched,
    matchedTokens: identity.matchedTokens,
    exclusionReason: !fields.completed
      ? fields.detail
      : fields.currency?.toUpperCase() !== 'USD'
        ? `Provider returned ${fields.currency ?? 'an unspecified currency'}; only explicit USD records are admitted. ${fields.detail}`
        : !fields.price
          ? 'Provider record did not include a positive completed-sale price.'
          : !identity.matched
            ? identity.reason ?? 'Identity could not be confirmed.'
            : 'Context-only pending source-specific signed-admission validation.',
    valuationEligible: false,
  };
}

async function lookupTcgplayerReef(input: SpecialistMarketplaceLookupInput): Promise<SpecialistMarketplaceLookupResult> {
  const empty = reefBase('tcgplayer_reef', input, TCGPLAYER_SEARCH_ENDPOINT);
  if (!empty.query) return { ...empty, status: 'setup_required', messages: ['TCGplayer search requires an item title.'] };
  try {
    const searched = await reefPost<TcgSearchData>(TCGPLAYER_SEARCH_ENDPOINT, { query: empty.query, per_page: empty.recordCap, page: 1, currency: 'USD' }, empty.reefApiAudit, 'search');
    const products = (searched.results ?? []).slice(0, 4);
    const records: SpecialistMarketplaceRecord[] = [];
    for (const product of products) {
      const productId = String(product.product_id ?? '');
      if (!productId) continue;
      const sales = await reefPost<TcgSalesData>(TCGPLAYER_SALES_ENDPOINT, { product_id: Number(productId), per_page: 5, currency: 'USD' }, empty.reefApiAudit, 'detail');
      for (const sale of (sales.sales ?? []).slice(0, 5)) {
        records.push(reefRecord('tcgplayer_reef', input, {
          title: text(sale.title) || text(product.name),
          description: `${text(product.set)}${product.condition ? ` · ${text(product.condition)}` : ''}`,
          lotId: `${productId}:${text(sale.sold_at)}`,
          url: text(product.url) || `https://www.tcgplayer.com/product/${productId}`,
          imageUrl: text(product.image) || null,
          date: text(sale.sold_at) || null,
          price: reefNumber(sale.price),
          currency: text(sale.currency || product.currency),
          completed: Boolean(text(sale.sold_at) && reefNumber(sale.price)),
          detail: 'This is a provider-confirmed TCGplayer sale record; active listing and market-price fields were not used.',
        }));
      }
    }
    const capped = applyHistoryWindow(records, empty.historyWindow).slice(0, empty.recordCap);
    const sales = capped.filter(record => record.completed && record.identityMatched);
    const retainedListings = records.filter(record => !capped.includes(record));
    return { ...empty, status: 'success', sales, context: capped.filter(record => !record.completed || !record.identityMatched), retainedListings, messages: [`TCGplayer via ReefAPI searched ${products.length} bounded products and read ${capped.length} sale records in the ${empty.historyWindow.replace(/_/g, ' ')} window; ${sales.length} passed USD, price, and identity checks. ${retainedListings.length} already-fetched records outside the selected window or display cap were retained for review. Active listings and guide prices were excluded. All results remain context-only pending source-specific signed admission.`] };
  } catch (error) {
    return { ...empty, status: 'error', messages: [error instanceof Error ? error.message : 'TCGplayer ReefAPI lookup failed; no retry was attempted.'] };
  }
}

export async function lookupSpecialistMarketplace(input: SpecialistMarketplaceLookupInput): Promise<SpecialistMarketplaceLookupResult> {
  const source = getSandboxSpecialistSource(input.sourceId);
  const request = buildSpecialistMarketplaceRequest(input);
  const empty = {
    source: input.sourceId,
    label: source?.label ?? input.sourceId,
    searchContract: source?.searchContract ?? 'public_contract_unverified' as SpecialistSourceSearchContract,
    query: input.title,
    sales: [] as SpecialistMarketplaceRecord[],
    context: [] as SpecialistMarketplaceRecord[],
    requestUrl: request.url,
    recordCap: SOURCE_RULES[input.sourceId]?.recordCap ?? SPECIALIST_MARKETPLACE_MAX_RECORDS,
  };
  if (!source) return { ...empty, status: 'error', messages: ['This specialist marketplace source is not registered.'] };
  if (!isSandboxSpecialistSourceApplicable(input.sourceId, input.category, input.itemType)) return { ...empty, status: 'not_applicable', messages: [input.sourceId === 'theriaults' ? `${source.label} is limited to the Vintage Toys Action Figure / Doll item type.` : `${source.label} is not mapped to this item category.`] };
  if (!request.url) return { ...empty, status: source.searchContract === 'public_contract_unverified' ? 'unsupported' : 'setup_required', messages: [request.error ?? source.searchInstruction] };
  if (input.sourceId === 'iconic_auctions') return lookupIconicAuctions(input);
  if (input.sourceId === 'goldin') return text(input.sourceUrl) ? lookupGoldinPublicLot(input, request.url) : lookupGoldinPublicSearch(input);
  if (input.sourceId === 'weiss') return lookupWeissPublicCompletedLots(input);
  if (input.sourceId === 'hakes') return lookupHakes(input);
  if (input.sourceId === 'lcg') return lookupLcg(input);
  if (input.sourceId === 'tcgplayer_reef') return lookupTcgplayerReef(input);
  if (input.sourceId === 'theriaults') {
    const fetchPage = async (url: string) => {
      const response = await fetch(url, {
        headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      if (!isAllowedSourceUrl('theriaults', response.url)) throw new Error('Theriault\'s redirected outside the allowlisted public contract.');
      if (!/html|xhtml/i.test(response.headers.get('content-type') ?? '')) throw new Error('Theriault\'s returned an unsupported response type.');
      return { html: await response.text(), url: response.url };
    };
    try {
      const suppliedUrl = text(input.sourceUrl);
      if (suppliedUrl && /\/events\/(?:event|listing)\//i.test(suppliedUrl)) {
        const page = await fetchPage(request.url);
        return parseTheriaultsEventHtml(page.html, input, page.url);
      }
      const currentYear = new Date().getUTCFullYear();
      const archivePages: Array<{ html: string; url: string }> = [];
      for (let offset = 0; offset < THERIAULTS_MAX_ARCHIVE_YEARS; offset += 1) {
        const archiveUrl = offset === 0 && !suppliedUrl ? request.url : `${THERIAULTS_ARCHIVE_BASE}/${currentYear - offset}`;
        if (suppliedUrl && offset === 0 && !/\/events\/archive(?:\/\d{4})?\/?$/i.test(suppliedUrl)) continue;
        archivePages.push(await fetchPage(archiveUrl));
      }
      const tokens = theriaultsSearchTokens(input);
      const matchingEvents: TheriaultsEvent[] = [];
      for (const page of archivePages) {
        const payload = parseTheriaultsDataPage(page.html, page.url);
        const props = payload ? theriaultsPayloadProps(payload) : {};
        const events = Array.isArray(props.events) ? props.events as TheriaultsEvent[] : [];
        for (const event of events) {
          if (theriaultsEventMatches(event, tokens) && !matchingEvents.some((existing) => String(existing.id) === String(event.id))) matchingEvents.push(event);
        }
      }
      const eventResults: SpecialistMarketplaceLookupResult[] = [];
      for (const event of matchingEvents.slice(0, THERIAULTS_MAX_EVENTS)) {
        const eventUrl = theriaultsEventUrl(event);
        if (!eventUrl) continue;
        const page = await fetchPage(eventUrl);
        eventResults.push(parseTheriaultsEventHtml(page.html, input, page.url));
      }
      if (!eventResults.length) return { ...empty, status: 'success', messages: [`${source.label} searched ${archivePages.length} bounded public year archives but found no matching event pages for “${input.title}”.`] };
      return limitTheriaultsRecords(eventResults, request.url);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return { ...empty, status: 'error', messages: [timedOut ? `${source.label} timed out; no retry was attempted.` : `${source.label} could not be read safely: ${error instanceof Error ? error.message : 'unknown error'}`] };
    }
  }
  if (input.sourceId === 'comic_book_realm') {
    try {
      const fetchPage = (url: string) => fetch(url, { headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' }, redirect: 'follow', signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS) });
      const searchResponse = await fetchPage(request.url!);
      if (!searchResponse.ok) return { ...empty, status: 'error', messages: [`${source.label} search returned HTTP ${searchResponse.status}; no retry or access workaround was attempted.`] };
      if (!isAllowedSourceUrl(input.sourceId, searchResponse.url)) return { ...empty, status: 'error', messages: [`${source.label} search redirected outside the allowlisted public contract; the response was not parsed.`] };
      const searchHtml = await searchResponse.text();
      const issueUrl = text(input.sourceUrl) && isAllowedSourceUrl(input.sourceId, request.url!)
        ? request.url!
        : resolveComicBookRealmAnalyzerUrl(searchHtml, input, searchResponse.url);
      if (!issueUrl) return { ...empty, status: 'error', messages: [`${source.label} found no exact public CGC Analyzer issue page for “${comicBookRealmSearchQuery(input)}”. Facsimiles, variants, and foreign editions were excluded.`] };
      const issueResponse = issueUrl === searchResponse.url ? searchResponse : await fetchPage(issueUrl);
      if (!issueResponse.ok) return { ...empty, status: 'error', messages: [`${source.label} issue page returned HTTP ${issueResponse.status}; no retry or access workaround was attempted.`] };
      if (!isAllowedSourceUrl(input.sourceId, issueResponse.url) || !/\/comic\/id\//i.test(issueResponse.url)) return { ...empty, status: 'error', messages: [`${source.label} did not resolve to an allowlisted public issue page; the response was not parsed.`] };
      return parseComicBookRealmCgcAnalyzerHtml(issueResponse === searchResponse ? searchHtml : await issueResponse.text(), input, issueResponse.url);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return { ...empty, status: 'error', messages: [timedOut ? `${source.label} timed out; no retry was attempted.` : `${source.label} could not be reached; no access workaround was attempted.`] };
    }
  }
  try {
    const response = await fetch(request.url, {
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Tradebilia Sandbox Read-Only Specialist Adapter/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(SPECIALIST_MARKETPLACE_TIMEOUT_MS),
    });
    if (!response.ok) return { ...empty, status: 'error', messages: [`${source.label} returned HTTP ${response.status}; no retry or access workaround was attempted.`] };
    if (!isAllowedSourceUrl(input.sourceId, response.url)) return { ...empty, status: 'error', messages: [`${source.label} redirected outside the allowlisted public contract; the response was not parsed.`] };
    const contentType = response.headers.get('content-type') ?? '';
    if (!/html|xhtml/i.test(contentType)) return { ...empty, status: 'error', messages: [`${source.label} returned ${contentType || 'an unsupported response type'}; no unsupported parser was used.`] };
    return parseSpecialistMarketplaceHtml(input.sourceId, await response.text(), input, response.url);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ...empty, status: 'error', messages: [timedOut ? `${source.label} timed out; no retry was attempted.` : `${source.label} could not be reached; no access workaround was attempted.`] };
  }
}
