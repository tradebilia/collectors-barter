import { isSportsCardBoxProduct, normalizeSportsCardBoxIdentityAssessment } from '../shared/testAiSportsCardBoxPolicy';
import { candidateVisualFinalDecision, type VisualFinalDecision } from '../shared/testAiVisualDecision';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ENV } from './_core/env';
import type { MarketSale } from './testAiComparableEngine';
import { hasVerifiedHistoricSaleEconomics } from './testAiHistoricMarketContext';
import { canonicalizeIdentityApprovalTarget, canonicalizeIdentityApprovalCandidateFields, collectIdentityApprovalUnopenedCompanies, identityApprovalCandidateFieldsCompatible, canonicalIdentityApprovalGrade, identityApprovalTargetsEquivalent, IDENTITY_APPROVAL_TARGET_VERSION, type IdentityApprovalTargetInput } from '../shared/testAiIdentityApprovalTarget';
import { videoGameGradersEquivalent } from '../shared/videoGameGraderEquivalence';
import { hasMeaningfulTransactionIdentity, transactionIdentity } from './testAiEconomicIntegrity';
import {
  decidingVisualEvidence, gradedVisualEvidenceIsConfirmed, conservativeGradedVisualReviews,
  hasCompletedCoinAdjudication, disneyPinsEvidenceIsExact,
  buildVisualTargetMetadata, sportsCardBoxTarget, coinCandidateMintMark, coinCandidateMintYear, coinMintMarkVisualAssessment, isSingleCoinMintMetadata,
  normalizeVisualSourceCandidate,
  type VisualEvidence, type VisualSourceReview, type VisualSourceCandidate,
} from './testAiVisualSourceFilter';
import { readServerNormalizationReport, boundedDiagnosticVisualExecution } from '../shared/testAiValuationUse';
import type { VisualExecution } from '../shared/testAiVisualExecution';
import { isCoinSetTarget } from '../shared/testAiItemType';
import { compareCoinMintMarks, isUsCoinMintContext } from '../shared/testAiCoinMint';
import { assessSingleCoinIdentity } from '../shared/testAiCoinIdentity';
import { parseTestAiDetails } from '../shared/testAiCriteria';
import { assessSportsCardAutograph } from '../shared/testAiSportsCardSubjectEvidence';
import {
  isSportsCardAutographVisualScope, normalizeSportsCardAutographVisualAssessment,
  sportsCardAutographVisualStatus,
} from '../shared/testAiSportsCardAutographVisual';
import { isCertificationOnlyUnopenedProduct, isUnopenedProductNumericGradingField } from '../shared/testAiUnopenedProductCertification';
import { assessSportsCardCertificationSeal } from '../shared/testAiSportsCardCertificationSeal';
import { hasCandidateImageReference } from '../shared/testAiCandidateImages';

/**
 * Server-owned observation contract for the Test AI sandbox.
 *
 * A browser may render a marketplace row, but it may not establish the source,
 * price, currency, completed-sale state, or price basis used by valuation. Known
 * server adapters issue a short-lived signed reference for each normalized row.
 * The analysis route verifies that reference and reconstructs the observation
 * from its signed facts.
 */
export const CANONICAL_OBSERVATION_VERSION = '2.9.0';
export const CANONICAL_OBSERVATION_POLICY_VERSION = '2.9.0';
export const OBSERVATION_TOKEN_MAX_AGE_MS = 20 * 60 * 1_000;

export const MERCARI_UNDATED_SALE_POLICY = 'mercari_undated_sold_v1' as const;
export const MERCARI_REPORTED_SOLD_PRICE_BASIS = 'Sold-Comps Mercari sold=true reported sold price' as const;
type FinalIdentityAdapterId = 'sold_comps' | 'goldin' | 'mercari_sold_comps' | 'the_card_api' | 'cardsight_ai' | 'pokemon_price_tracker' | 'comicconnect';
type AdapterId =
  | 'sold_comps'
  | 'mercari_sold_comps'
  | 'the_card_api'
  | 'cardsight_ai'
  | 'pokemon_price_tracker'
  | 'lelands'
  | 'pristine_auction'
  | 'collect_auction'
  | 'sirius_sports_auctions'
  | 'pcgs_auction_results'
  | '130point'
  | 'ngc'
  | 'rumsey'
  | 'cherrystone'
  | 'raritan'
  | 'theriaults'
  | 'poster_auctions'
  | 'comicconnect'
  | 'university_archives'
  | 'swann'
  | 'rr_auction'
  | 'alexander_historical'
  | 'goldin'
  | 'weiss'
  | 'nate_sanders'
  | 'iconic_auctions'
  | 'tcgplayer_reef'
  | 'comic_book_realm'
  | 'heritage'
  | 'hakes'
  | 'lcg';

export type VisualRequirement = 'not_required' | 'required';
export type DuplicateStatus = 'unique' | 'exact_duplicate' | 'probable_duplicate' | 'possible_duplicate';
export type PriceInclusionFlag = 'included' | 'excluded' | 'unknown';

export type CanonicalAdapterDefinition = {
  id: AdapterId;
  label: string;
  version: string;
  defaultOriginMarketplace: string;
  defaultPriceBasis: NonNullable<MarketSale['priceBasis']>;
  completedStatusBasis: string;
};

export const CANONICAL_ADAPTER_REGISTRY: Record<AdapterId, CanonicalAdapterDefinition> = {
  sold_comps: {
    id: 'sold_comps',
    label: 'eBay Sold-Comps',
    version: '1.0.0',
    defaultOriginMarketplace: 'ebay',
    defaultPriceBasis: 'sold',
    completedStatusBasis: 'Sold-Comps completed-sale endpoint',
  },
  mercari_sold_comps: {
    id: 'mercari_sold_comps', label: 'Mercari Sold-Comps', version: '1.0.0',
    defaultOriginMarketplace: 'mercari', defaultPriceBasis: 'sold',
    completedStatusBasis: MERCARI_REPORTED_SOLD_PRICE_BASIS,
  },
  the_card_api: {
    id: 'the_card_api',
    label: 'The Card API',
    version: '1.0.0',
    defaultOriginMarketplace: 'unknown_marketplace',
    defaultPriceBasis: 'sold',
    completedStatusBasis: 'The Card API provider-confirmed final sale',
  },
  cardsight_ai: {
    id: 'cardsight_ai',
    label: 'Cardsight.ai',
    version: '1.0.0',
    defaultOriginMarketplace: 'unknown_marketplace',
    defaultPriceBasis: 'sold',
    completedStatusBasis: 'Cardsight.ai completed auction record',
  },
  pokemon_price_tracker: {
    id: 'pokemon_price_tracker', label: 'Pokémon Price Tracker', version: '1.0.0',
    defaultOriginMarketplace: 'unknown_marketplace', defaultPriceBasis: 'unknown',
    completedStatusBasis: 'Pokémon Price Tracker individual soldListings record',
  },
  lelands: {
    id: 'lelands',
    label: 'Lelands',
    version: '1.0.0',
    defaultOriginMarketplace: 'lelands',
    defaultPriceBasis: 'realized',
    completedStatusBasis: 'Lelands realized-auction archive',
  },
  pristine_auction: {
    id: 'pristine_auction',
    label: 'Pristine Auction',
    version: '1.0.0',
    defaultOriginMarketplace: 'pristine_auction',
    defaultPriceBasis: 'realized',
    completedStatusBasis: 'Pristine Auction realized-auction archive',
  },
  collect_auction: { id: 'collect_auction', label: 'Collect Auctions via Parse.bot', version: '1.0.0', defaultOriginMarketplace: 'collect_auction', defaultPriceBasis: 'realized', completedStatusBasis: 'Collect Auctions completed-sale archive via Parse.bot' },
  sirius_sports_auctions: { id: 'sirius_sports_auctions', label: 'Sirius Sports Auctions', version: '1.0.0', defaultOriginMarketplace: 'sirius_sports_auctions', defaultPriceBasis: 'realized', completedStatusBasis: 'Sirius closed-lot prices-realized archive' },
  pcgs_auction_results: {
    id: 'pcgs_auction_results',
    label: 'PCGS Auction Prices Realized',
    version: '1.0.0',
    defaultOriginMarketplace: 'pcgs_auction_results',
    defaultPriceBasis: 'realized',
    completedStatusBasis: 'PCGS auction-prices-realized endpoint',
  },
  '130point': {
    id: '130point',
    label: '130point',
    version: '1.0.0',
    defaultOriginMarketplace: 'unknown_marketplace',
    defaultPriceBasis: 'sold',
    completedStatusBasis: '130point completed-sale search result',
  },
  ngc: { id: 'ngc', label: 'NGC Auction Central', version: '1.0.0', defaultOriginMarketplace: 'ngc', defaultPriceBasis: 'closed', completedStatusBasis: 'NGC Prices Realized context' },
  rumsey: { id: 'rumsey', label: 'Rumsey Auction Results', version: '1.0.0', defaultOriginMarketplace: 'rumsey', defaultPriceBasis: 'closed', completedStatusBasis: 'Rumsey Prices Realized lot join' },
  cherrystone: { id: 'cherrystone', label: 'Cherrystone Realizations', version: '1.0.0', defaultOriginMarketplace: 'cherrystone', defaultPriceBasis: 'unknown', completedStatusBasis: 'Cherrystone Price Realized result' },
  raritan: { id: 'raritan', label: 'Raritan Past Auctions', version: '1.0.0', defaultOriginMarketplace: 'raritan', defaultPriceBasis: 'closed', completedStatusBasis: 'Raritan Prices Realized auction table' },
  theriaults: { id: 'theriaults', label: "Theriault's Archive", version: '1.0.0', defaultOriginMarketplace: 'theriaults', defaultPriceBasis: 'realized', completedStatusBasis: "Theriault's archived Sold listing" },
  poster_auctions: { id: 'poster_auctions', label: 'Poster Auctions International', version: '1.0.0', defaultOriginMarketplace: 'poster_auctions', defaultPriceBasis: 'closed', completedStatusBasis: 'Poster Auctions completed lot result' },
  comicconnect: { id: 'comicconnect', label: 'ComicConnect Sold Archive', version: '1.1.0', defaultOriginMarketplace: 'comicconnect', defaultPriceBasis: 'sold', completedStatusBasis: 'ComicConnect sold archive record with explicit sold amount and date' },
  university_archives: { id: 'university_archives', label: 'University Archives', version: '1.0.0', defaultOriginMarketplace: 'university_archives', defaultPriceBasis: 'unknown', completedStatusBasis: 'University Archives sold lot' },
  swann: { id: 'swann', label: 'Swann Galleries', version: '1.0.0', defaultOriginMarketplace: 'swann', defaultPriceBasis: 'closed', completedStatusBasis: 'Swann closed lot result' },
  rr_auction: { id: 'rr_auction', label: 'RR Auction', version: '1.0.0', defaultOriginMarketplace: 'rr_auction', defaultPriceBasis: 'closed', completedStatusBasis: 'RR Auction closed lot result' },
  alexander_historical: { id: 'alexander_historical', label: 'Alexander Historical Auctions', version: '1.0.0', defaultOriginMarketplace: 'alexander_historical', defaultPriceBasis: 'unknown', completedStatusBasis: 'Alexander Historical completed lot' },
  goldin: { id: 'goldin', label: 'Goldin Video Game Auctions', version: '1.0.0', defaultOriginMarketplace: 'goldin', defaultPriceBasis: 'unknown', completedStatusBasis: 'Goldin Lot Sold record' },
  weiss: { id: 'weiss', label: 'Weiss Auctions', version: '1.0.0', defaultOriginMarketplace: 'weiss', defaultPriceBasis: 'realized', completedStatusBasis: 'Weiss completed-webcast final leading bid' },
  nate_sanders: { id: 'nate_sanders', label: 'Nate D. Sanders Auctions', version: '1.0.0', defaultOriginMarketplace: 'nate_sanders', defaultPriceBasis: 'closed', completedStatusBasis: 'Nate D. Sanders closed lot with final price including buyer premium' },
  iconic_auctions: { id: 'iconic_auctions', label: 'Iconic Auctions', version: '1.0.0', defaultOriginMarketplace: 'iconic_auctions', defaultPriceBasis: 'unknown', completedStatusBasis: 'Iconic exact-lot closed bidding, actual ended date, positive bids and final price including buyer premium' },
  tcgplayer_reef: { id: 'tcgplayer_reef', label: 'TCGplayer via ReefAPI', version: '1.0.0', defaultOriginMarketplace: 'tcgplayer', defaultPriceBasis: 'sold', completedStatusBasis: 'TCGplayer latest-sale record returned by ReefAPI' },
  comic_book_realm: { id: 'comic_book_realm', label: 'Comic Book Realm CGC Analyzer', version: '1.0.0', defaultOriginMarketplace: 'comic_book_realm', defaultPriceBasis: 'unknown', completedStatusBasis: 'Aggregated CGC guide estimate; never an individual completed sale' },
  heritage: { id: 'heritage', label: 'Heritage Auction Archives', version: '1.0.0', defaultOriginMarketplace: 'heritage', defaultPriceBasis: 'unknown', completedStatusBasis: 'Heritage completed lot result' },
  hakes: { id: 'hakes', label: "Hake's Auction Results", version: '1.0.0', defaultOriginMarketplace: 'hakes', defaultPriceBasis: 'unknown', completedStatusBasis: "Hake's completed lot result" },
  lcg: { id: 'lcg', label: 'LCG Auctions', version: '1.0.0', defaultOriginMarketplace: 'lcg', defaultPriceBasis: 'unknown', completedStatusBasis: 'LCG public gallery sold lot result' },
};

export type CanonicalObservationFacts = {
  title: string | null;
  price: number | null;
  currency: string | null;
  date: string | null;
  /** Additive signed exception; omitted entirely from legacy adapter payloads. */
  saleDatePolicy?: typeof MERCARI_UNDATED_SALE_POLICY;
  /** Additive signed PCGS lookup scope; omitted for every other adapter. */
  pcgsIdentityScope?: 'certificate' | 'pcgs_number_grade' | 'pcgs_public_view_all';
  sourceRecordId: string | null;
  canonicalUrl: string | null;
  originMarketplace: string;
  saleStatus: NonNullable<MarketSale['saleStatus']>;
  completedStatusBasis: string | null;
  sourceEndpoint?: 'pricing' | 'marketplace' | 'soldListings';
  listingType?: string | null;
  priceBasis: NonNullable<MarketSale['priceBasis']>;
  visualRequirement: VisualRequirement;
  visualReviewStatus: NonNullable<MarketSale['visualReviewStatus']>;
  /** Signed when present; legacy payloads retain their original hashes. */
  visualReviewFinalDecision?: VisualFinalDecision;
  /** Actual bounded executor receipt, signed only for the new decision contract. */
  finalVisualExecution?: VisualExecution;
  /** ComicConnect-only offered-lot photos; absent from every legacy source hash. */
  candidateImageUrls?: string[];
  /** Hake's server-owned completed visual receipt state, when present. */
  visualExecutionState?: 'completed';
  visualReviewRationale: string | null;
  evidenceDisposition: NonNullable<MarketSale['evidenceDisposition']> | null;
  evidenceReasons: string[];
  buyerPremium: PriceInclusionFlag;
  shipping: PriceInclusionFlag;
  tax: PriceInclusionFlag;
  saleForm: string | null;
  lotQuantity: number | null;
  validationErrors: string[];
};

export type CanonicalObservationProvenance = {
  version: typeof CANONICAL_OBSERVATION_VERSION;
  policyVersion: typeof CANONICAL_OBSERVATION_POLICY_VERSION;
  adapterId: AdapterId;
  adapterVersion: string;
  originMarketplace: string;
  acquiredAt: string;
  queryFingerprint: string;
  payloadHash: string;
  canonicalTransactionId: string | null;
};

type SignedObservationPayload = {
  version: typeof CANONICAL_OBSERVATION_VERSION;
  provenance: CanonicalObservationProvenance;
  facts: CanonicalObservationFacts;
  identityApproval?: IdentityApprovalV1;
};

export const IDENTITY_APPROVAL_VERSION = 'identity-approval-v1' as const;
export const IDENTITY_APPROVAL_POLICY = 'sold-comps-final-visual-v1' as const;
export const FINAL_VISUAL_ACCEPTANCE_POLICY = 'visual-acceptance-final-v2' as const;
export type IdentityApprovalV1 = {
  version: typeof IDENTITY_APPROVAL_VERSION;
  policyVersion: typeof IDENTITY_APPROVAL_POLICY | typeof FINAL_VISUAL_ACCEPTANCE_POLICY;
  /** Omitted on completed-sale approvals to retain their original signed hashes. */
  purpose?: 'current_market_context';
  status: 'approved';
  origin: 'server_final_visual';
  verdict: 'match';
  confidence: 'high' | 'medium';
  decidingPass: 'initial' | 'high_resolution_retry';
  requiredAdjudication: boolean;
  adjudicationCompleted: boolean;
  targetVersion: typeof IDENTITY_APPROVAL_TARGET_VERSION;
  targetFields: Readonly<Record<string, string>>;
  targetFingerprint: string;
  targetImageReferenceFingerprint: string;
  adapterId: FinalIdentityAdapterId;
  adapterVersion: string;
  originMarketplace: string;
  sourceRecordId: string | null;
  canonicalTransactionId: string;
  sourceFactsHash: string;
  acquiredAt: string;
  decidingEvidence: VisualEvidence;
  decidingRationale: string;
  visualDifferences: NonNullable<VisualSourceReview['visualDifferences']>;
  /** Canonical subset of actual server-parsed provider facts, never copied from the target. */
  candidateIdentityFields?: Readonly<Record<string, string>>;
  /** Required on final-v2 Single Coin tokens: known mark or signed empty string
   * attesting no declared candidate mint. Never general metadata authority. */
  candidateMintMark?: string;
  /** Optional four-digit provider issue year used only to resolve a deciding D
   * mint observation when the signed title does not carry the same year. */
  candidateMintYear?: string;
};
/** An opaque mint handle. Only this module's WeakMap establishes its brand. */
export type ServerFinalIdentityApproval = Readonly<{ readonly kind: 'server-final-identity-approval' }>;
type MintedApproval = { sale: MarketSale; facts: CanonicalObservationFacts; approval: IdentityApprovalV1 };
type VerifiedApproval = { facts: CanonicalObservationFacts; provenance: CanonicalObservationProvenance; approval: IdentityApprovalV1;
  verifiedAtWallMs: number; remainingAgeMs: number };
const mintedIdentityApprovals = new WeakMap<ServerFinalIdentityApproval, MintedApproval>();
const verifiedIdentityApprovals = new WeakMap<MarketSale, VerifiedApproval>();

export type SealedMarketObservation = {
  provenanceToken: string | null;
  provenance: CanonicalObservationProvenance | null;
  validationErrors: string[];
  identityApproval?: IdentityApprovalV1;
};

export type VerifiedMarketObservation =
  | { verified: true; sale: MarketSale; provenance: CanonicalObservationProvenance; reasons: string[] }
  | { verified: false; sale: MarketSale; reasons: string[] };

function clip(value: unknown, maximum: number): string | null {
  const text = typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim();
  return text ? text.slice(0, maximum) : null;
}

function normalizeKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function normalizeMarketplace(value: unknown, fallback: string): string {
  const normalized = normalizeKey(value);
  return normalized || fallback;
}

function normalizeCurrency(value: unknown): string | null {
  const currency = clip(value, 12)?.toUpperCase() ?? null;
  return currency && /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function normalizeDate(value: unknown): string | null {
  const text = clip(value, 120);
  if (!text) return null;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function normalizePrice(value: unknown): number | null {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function normalizeSaleStatus(value: unknown): NonNullable<MarketSale['saleStatus']> {
  return value === 'completed' || value === 'closed' ? 'completed' : value === 'active' ? 'active' : 'unknown';
}

function normalizePriceBasis(value: unknown, fallback: NonNullable<MarketSale['priceBasis']>): NonNullable<MarketSale['priceBasis']> {
  return value === 'sold' || value === 'closed' || value === 'realized' ? value : fallback;
}

function normalizeVisualStatus(value: unknown): NonNullable<MarketSale['visualReviewStatus']> {
  return value === 'match' || value === 'rough_match' || value === 'mismatch' || value === 'unreadable' || value === 'not_reviewed'
    ? value
    : 'not_reviewed';
}

function normalizeDisposition(value: unknown): NonNullable<MarketSale['evidenceDisposition']> | null {
  return value === 'valuation_eligible' || value === 'warning_review' || value === 'context_only' || value === 'rejected_objective_conflict' || value === 'omitted_by_cap' || value === 'not_visually_reviewed_window'
    ? value
    : null;
}

function normalizeInclusion(value: unknown): PriceInclusionFlag {
  return value === 'included' || value === 'excluded' ? value : 'unknown';
}

function normalizedReasons(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.map((reason) => clip(reason, 300)).filter((reason): reason is string => Boolean(reason)))].slice(0, 20)
    : [];
}

function canonicalUrl(value: unknown): string | null {
  const raw = clip(value, 1_500);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mkcid$|mkrid$|campid$|tooldomain$|customid$|hash$)/i.test(key)) parsed.searchParams.delete(key);
    }
    parsed.searchParams.sort();
    const query = parsed.searchParams.toString();
    return `${parsed.hostname}${parsed.pathname}${query ? `?${query}` : ''}`;
  } catch {
    return raw.toLowerCase().replace(/\s+/g, ' ');
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function fromBase64Url(value: string): string | null {
  try {
    return Buffer.from(value, 'base64url').toString('utf8');
  } catch {
    return null;
  }
}

function tokenSignature(encodedPayload: string, key: string): string {
  return createHmac('sha256', key).update(encodedPayload, 'utf8').digest('base64url');
}

function signatureMatches(expected: string, received: string): boolean {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(received, 'utf8');
  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}

function resolveSigningKey(override?: string): string | null {
  const key = (override ?? ENV.jwtSecret).trim();
  return key || null;
}

function normalizedFacts(
  adapter: CanonicalAdapterDefinition,
  sale: MarketSale,
  options?: { visualRequirement?: VisualRequirement; saleForm?: string | null; lotQuantity?: number | null; serverOwnedIdentity?: boolean },
): CanonicalObservationFacts {
  const title = clip(sale.title, 600);
  const price = normalizePrice(sale.price);
  const currency = normalizeCurrency(sale.currency);
  const date = normalizeDate(sale.date);
  const rawSourceRecordId = clip(sale.saleId, 240);
  const sourceRecordId = rawSourceRecordId?.startsWith('server-row:') && options?.serverOwnedIdentity !== true
    ? null : rawSourceRecordId;
  const finalDecision = candidateVisualFinalDecision(sale);
  const finalExecution = finalDecision !== undefined ? boundedDiagnosticVisualExecution(sale.visualExecution) : undefined;
  const facts: CanonicalObservationFacts = {
    title,
    price,
    currency,
    date,
    sourceRecordId,
    canonicalUrl: canonicalUrl(sale.url),
    originMarketplace: normalizeMarketplace(sale.originMarketplace ?? sale.marketplace, adapter.defaultOriginMarketplace),
    saleStatus: normalizeSaleStatus(sale.saleStatus),
    completedStatusBasis: clip(sale.completedStatusBasis, 240) ?? adapter.completedStatusBasis,
    ...(sale.sourceEndpoint ? { sourceEndpoint: sale.sourceEndpoint } : {}),
    ...(sale.listingType ? { listingType: clip(sale.listingType, 80) } : {}),
    // Each adapter route must state the observed price basis explicitly. Do
    // not turn a missing provider field into a usable sale by applying a
    // registry default at the seal boundary.
    priceBasis: normalizePriceBasis(sale.priceBasis, 'unknown'),
    visualRequirement: options?.visualRequirement ?? (sale.visualRequirement === 'required'
      ? 'required'
      : /^not_required_/.test(String(sale.visualRequirement ?? ''))
        ? String(sale.visualRequirement) as VisualRequirement
        : 'not_required'),
    visualReviewStatus: normalizeVisualStatus(sale.visualReviewStatus),
    ...(finalDecision !== undefined ? { visualReviewFinalDecision: finalDecision } : {}),
    ...(finalExecution ? { finalVisualExecution: finalExecution } : {}),
    ...(adapter.id === 'hakes' && (sale as any).visualExecution?.state === 'completed'
      && (sale as any).visualExecution?.hardExclusion !== true
      && (sale as any).visualExecution?.identity?.result === 'match'
      && (!(sale as any).visualExecution?.identity?.reviewVerdict || (sale as any).visualExecution.identity.reviewVerdict === 'match')
      ? { visualExecutionState: 'completed' as const } : {}),
    visualReviewRationale: clip(sale.visualReviewRationale, 300),
    evidenceDisposition: normalizeDisposition(sale.evidenceDisposition),
    evidenceReasons: normalizedReasons(sale.evidenceReasons),
    buyerPremium: normalizeInclusion(sale.buyerPremium),
    shipping: normalizeInclusion(sale.shipping),
    tax: normalizeInclusion(sale.tax),
    saleForm: clip(options?.saleForm ?? sale.saleForm, 80),
    lotQuantity: Number.isInteger(Number(options?.lotQuantity ?? sale.lotQuantity)) && Number(options?.lotQuantity ?? sale.lotQuantity) > 0
      ? Number(options?.lotQuantity ?? sale.lotQuantity)
      : null,
    ...(adapter.id === 'pcgs_auction_results' && ['certificate', 'pcgs_number_grade', 'pcgs_public_view_all'].includes(String((sale as MarketSale & { pcgsIdentityScope?: string }).pcgsIdentityScope))
      ? { pcgsIdentityScope: (sale as MarketSale & { pcgsIdentityScope: 'certificate' | 'pcgs_number_grade' | 'pcgs_public_view_all' }).pcgsIdentityScope }
      : {}),
    validationErrors: [],
  };
  if (!facts.title) facts.validationErrors.push('provider record is missing a title');
  if (facts.price === null) facts.validationErrors.push('provider record is missing a positive realized price');
  if (facts.currency === null) facts.validationErrors.push('provider record is missing a valid three-letter currency');
  const saleDatePolicy = (sale as MarketSale & { saleDatePolicy?: string | null }).saleDatePolicy;
  const missingSaleDate = sale.date === null || sale.date === undefined;
  if (saleDatePolicy !== undefined && saleDatePolicy !== null) {
    if (adapter.id === 'mercari_sold_comps' && facts.originMarketplace === 'mercari'
      && saleDatePolicy === MERCARI_UNDATED_SALE_POLICY && missingSaleDate) {
      facts.saleDatePolicy = MERCARI_UNDATED_SALE_POLICY;
    } else facts.validationErrors.push('sale date policy is invalid for this adapter, origin, or non-null date');
  }
  if (!facts.date && !facts.saleDatePolicy) facts.validationErrors.push('provider record is missing a valid sale date');
  if (!facts.sourceRecordId && !facts.canonicalUrl) facts.validationErrors.push('provider record is missing both a provider record ID and canonical URL');
  if (adapter.id === 'pokemon_price_tracker') {
    if (typeof sale.price !== 'number' || !Number.isFinite(sale.price) || sale.price <= 0) {
      facts.price = null;
      facts.validationErrors.push('Pokémon Price Tracker requires a literal positive finite provider price');
    }
    if (!pokemonPriceTrackerRecordIsUsable(facts) || !transactionIdentity(sale).providerRecordId) {
      facts.validationErrors.push('Pokémon Price Tracker requires an actual listingId, not a generated row identity');
    }
    if (sale.sourceId !== adapter.id || sale.sourceAdapter !== adapter.id
      || facts.sourceEndpoint !== 'soldListings') facts.validationErrors.push('Pokémon Price Tracker source and soldListings endpoint must be explicit');
    if (sale.visualReviewFinalDecision !== undefined && sale.visualReviewFinalDecision !== 'match') {
      facts.validationErrors.push('Pokémon Price Tracker explicit final visual decision is not Match');
    }
    const rawDate = typeof sale.date === 'string' ? sale.date.trim() : '';
    const calendar = rawDate.slice(0, 10);
    const calendarMs = Date.parse(`${calendar}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(rawDate)
      || !Number.isFinite(calendarMs) || new Date(calendarMs).toISOString().slice(0, 10) !== calendar) {
      facts.validationErrors.push('Pokémon Price Tracker requires a valid unambiguous calendar sale date');
    }
    const upstream = sale as MarketSale & { valuationEligible?: boolean; exclusionReason?: unknown; bestOfferAccepted?: boolean; confirmed?: boolean; completed?: boolean };
    if (upstream.valuationEligible === false || clip(upstream.exclusionReason, 600)
      || upstream.confirmed === false || upstream.completed === false
      || facts.finalVisualExecution?.hardExclusion === true
      || facts.originMarketplace === 'ebay' && upstream.bestOfferAccepted === true) {
      facts.evidenceDisposition = 'context_only';
      facts.evidenceReasons = [...facts.evidenceReasons, 'Pokémon Price Tracker upstream restriction remains authoritative'];
      if (facts.originMarketplace === 'ebay' && upstream.bestOfferAccepted === true) facts.priceBasis = 'unknown';
    }
  }
  if (adapter.id === 'comicconnect') {
    facts.candidateImageUrls = normalizeVisualSourceCandidate(sale as unknown as VisualSourceCandidate).imageUrls;
    facts.visualReviewFinalDecision = sale.visualReviewFinalDecision === 'match' ? 'match'
      : sale.visualReviewFinalDecision === 'no_match' ? 'no_match' : 'inconclusive';
    if (sale.visualReviewFinalDecision !== 'match' || finalDecision !== 'match') {
      facts.validationErrors.push('ComicConnect explicit row and deciding receipt must both report Match');
    }
    const execution = sale.visualExecution as Partial<VisualExecution> | undefined;
    const lastAttempt = Array.isArray(execution?.attempts) ? execution.attempts.at(-1) : undefined;
    if (execution?.version !== 1 || execution.selectedForReview !== true || execution.hardExclusion !== false
      || execution.state !== 'completed' || execution.identity?.origin !== 'visual'
      || execution.identity.result !== 'match' || execution.identity.reviewVerdict !== 'match'
      || execution.identity.finalDecision !== 'match' || !lastAttempt || execution.attempts!.length > 12
      || lastAttempt.outcome !== 'usable_review' || execution.identity.decidingAttemptOrdinal !== lastAttempt.ordinal) {
      facts.validationErrors.push('ComicConnect requires an actual completed selected native Match receipt without a hard hold');
    }
    if (sale.completedStatusBasis !== adapter.completedStatusBasis) facts.validationErrors.push('ComicConnect completed-sale basis must be explicit');
    const actual = transactionIdentity(sale).providerRecordId;
    const lot = (sale as MarketSale & { lotId?: unknown }).lotId;
    const explicitLot = lot === undefined || lot === null ? actual : transactionIdentity({ saleId: lot as string }).providerRecordId;
    if (sale.sourceId !== adapter.id || sale.sourceAdapter !== adapter.id || sale.originMarketplace !== adapter.id
      || sale.marketplace != null && sale.marketplace !== adapter.id) {
      facts.validationErrors.push('ComicConnect source, adapter and actual origin must agree explicitly');
    }
    if (!actual || !/^\d+$/.test(actual) || actual !== facts.sourceRecordId || explicitLot !== actual
      || comicConnectLotUrl(sale.url, false) !== actual) {
      facts.validationErrors.push('ComicConnect requires an explicit exact provider lot ID and safe same-source lot URL');
    }
    if ((typeof sale.price !== 'number' && typeof sale.price !== 'string')
      || normalizePrice(sale.price) === null) facts.validationErrors.push('ComicConnect requires a positive finite observed sold amount');
    const rawDate = typeof sale.date === 'string' ? sale.date.trim() : '';
    const calendar = rawDate.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    const calendarMs = calendar ? Date.parse(`${calendar}T00:00:00.000Z`) : NaN;
    if (calendar && (!Number.isFinite(calendarMs) || new Date(calendarMs).toISOString().slice(0, 10) !== calendar)) {
      facts.validationErrors.push('ComicConnect sale calendar date is invalid');
    }
    if (sale.lotQuantity != null && (typeof sale.lotQuantity !== 'number'
      || !Number.isInteger(sale.lotQuantity) || sale.lotQuantity < 1)) {
      facts.validationErrors.push('ComicConnect transaction quantity must be an actual positive integer');
    }
    if (comicConnectHasIndependentHold(sale)) {
      facts.evidenceDisposition = 'context_only';
      facts.evidenceReasons = normalizedReasons([...facts.evidenceReasons, 'ComicConnect independent source or identity hold remains authoritative']);
    }
  }
  return facts;
}

function transactionId(adapterId: AdapterId, facts: CanonicalObservationFacts): string | null {
  return facts.canonicalUrl ? `url:${facts.canonicalUrl}`
    : facts.sourceRecordId ? `record:${adapterId}:${normalizeKey(facts.sourceRecordId)}` : null;
}
/**
 * Some server adapters return a usable completed row without exposing a
 * provider ID or listing URL. This local reference binds the exact retrieved
 * facts without pretending to be a marketplace transaction ID. It is only
 * minted by the server sealing boundary, never accepted from the browser.
 */
export function deriveServerOwnedRowReference(adapterId: AdapterId, sale: MarketSale): string | null {
  const title = typeof sale.title === 'string' ? sale.title.trim() : '';
  const price = normalizePrice(sale.price);
  if (!title || price === null) return null;
  const stableFacts = {
    adapterId, title, price, currency: normalizeCurrency(sale.currency), date: normalizeDate(sale.date),
    originMarketplace: normalizeMarketplace(sale.originMarketplace ?? sale.marketplace, CANONICAL_ADAPTER_REGISTRY[adapterId].defaultOriginMarketplace),
    saleStatus: normalizeSaleStatus(sale.saleStatus), priceBasis: normalizePriceBasis(sale.priceBasis, 'unknown'),
    saleForm: clip(sale.saleForm, 80),
    lotQuantity: Number.isInteger(Number(sale.lotQuantity)) && Number(sale.lotQuantity) > 0 ? Number(sale.lotQuantity) : null,
  };
  return `server-row:${createHash('sha256').update(JSON.stringify(stableFacts)).digest('hex').slice(0, 32)}`;
}
function sourceFactsHash(facts: CanonicalObservationFacts): string {
  return sha256(JSON.stringify(facts));
}
function imageFingerprint(reference: unknown): string | null {
  return typeof reference === 'string' && reference.trim() && reference.trim().length <= 2_000
    ? sha256(reference.trim()) : null;
}
const EVIDENCE_KEYS: Array<keyof VisualEvidence> = [
  'slabVisible', 'gradingLabelVisible', 'graderVisible', 'numericGradeVisible', 'gradeMatches',
  'rawOrLooseVisible', 'characterMatches', 'artworkMatches', 'silhouetteMatches', 'backingCardMatches',
  'setDesignMatches', 'identityMatches', 'dateMatches', 'varietyMatches', 'mintMarkMatches', 'denominationMatches',
];
function boundedEvidence(evidence: VisualEvidence | undefined): VisualEvidence {
  const boxIdentityAssessment = normalizeSportsCardBoxIdentityAssessment(evidence?.boxIdentityAssessment);
  const autographAssessment = validAutographAssessment(evidence?.autographAssessment)
    ? normalizeSportsCardAutographVisualAssessment(evidence?.autographAssessment) : undefined;
  return { ...Object.fromEntries(EVIDENCE_KEYS.filter((key) => typeof evidence?.[key] === 'boolean')
    .map((key) => [key, evidence![key]])), ...(boxIdentityAssessment ? { boxIdentityAssessment } : {}),
    ...(autographAssessment ? { autographAssessment } : {}) };
}
function immutableCopy<T>(value: T): T {
  const copy = JSON.parse(JSON.stringify(value)) as T;
  const freeze = (object: unknown): void => {
    if (!object || typeof object !== 'object') return;
    Object.values(object).forEach(freeze);
    Object.freeze(object);
  };
  freeze(copy);
  return copy;
}
function usableTransaction(facts: CanonicalObservationFacts): boolean {
  const usableRecord = Boolean(facts.sourceRecordId && !/^(unknown|none|null|undefined|n\/?a)$/i.test(facts.sourceRecordId)
    && /[a-z0-9]/i.test(facts.sourceRecordId));
  return usableRecord || Boolean(facts.canonicalUrl && /^ebay\.[a-z.]+\/itm\/(?:[^/?]+\/)?\d+(?:\?|$)/i.test(facts.canonicalUrl));
}
function usableCardsightTransaction(facts: CanonicalObservationFacts): boolean {
  return usableTransaction(facts)
    || Boolean(facts.canonicalUrl && /^showme\.cards\/[a-z0-9_-]+(?:\?.*)?$/i.test(facts.canonicalUrl));
}
function pokemonPriceTrackerRecordIsUsable(facts: CanonicalObservationFacts): boolean {
  const id = transactionIdentity({ title: facts.title, price: facts.price, saleId: facts.sourceRecordId }).providerRecordId;
  if (!id || /^server-row:/i.test(id)) return false;
  if (facts.originMarketplace === 'fanatics') return /^fanatics:.+/i.test(id)
    && hasMeaningfulTransactionIdentity({ saleId: id.slice('fanatics:'.length) });
  return facts.originMarketplace === 'ebay' && !/^fanatics:/i.test(id);
}
/** Exact archive lot, not a search link, foreign venue or unsafe original URL. */
function comicConnectLotUrl(value: unknown, canonical: boolean): string | null {
  if (typeof value !== 'string' || !value || value.length > 1_500 || /[\s\\]/.test(value)) return null;
  const url = canonical ? `https://${value}` : value;
  if (!/^https?:\/\//i.test(url) || !transactionIdentity({ url }).listingUrl) return null;
  try {
    const parsed = new URL(url);
    if (!/^(?:www\.)?comicconnect\.com$/i.test(parsed.hostname) || parsed.username || parsed.password || parsed.port
      || [...parsed.searchParams.keys()].some(key => /token|auth|secret|password|credential|signature|api[-_]?key/i.test(key))) return null;
    return parsed.pathname.match(/^\/item\/(\d+)(?:\/[^/]+)?\/?$/)?.[1] ?? null;
  } catch { return null; }
}
function comicConnectPhotosAreUsable(facts: CanonicalObservationFacts): boolean {
  return Array.isArray(facts.candidateImageUrls) && facts.candidateImageUrls.length > 0
    && facts.candidateImageUrls.length <= 8 && facts.candidateImageUrls.every(url => typeof url === 'string'
      && url.length <= 2_000 && /^https:\/\//i.test(url) && Boolean(transactionIdentity({ url }).listingUrl)
      && !/(?:^|[\/_.-])(?:loader|loading|placeholder|spinner|logo|banner|spacer|icon|catalog|stock[-_]?photo|no[-_]?(?:image|photo|picture)|image[-_]?not[-_]?available|missing[-_]?(?:image|photo)|default[-_]?(?:image|photo))(?:[\/_.-]|$)/i.test(url)
      && comicConnectPhotoUrlIsPublic(url));
}
function comicConnectPhotoUrlIsPublic(value: string): boolean {
  try {
    const url = new URL(value), host = url.hostname.toLowerCase().replace(/\.$/, '');
    return !url.hash && !url.port && !/(?:^|\.)(?:localhost|local|internal|lan|home|invalid)$/.test(host)
      && !/[\[\]:]/.test(host) && !/^\d+(?:\.\d+){3}$/.test(host)
      && !/\.(?:svg|html?|js|css)$/i.test(url.pathname)
      && ![...url.searchParams.keys()].some(key => /token|auth|secret|password|credential|signature|api[-_]?key|session|cookie/i.test(key));
  } catch { return false; }
}
function comicConnectHasIndependentHold(sale: MarketSale): boolean {
  const row = sale as MarketSale & { valuationEligible?: boolean; completed?: boolean; identityMatched?: boolean;
    exclusionReason?: unknown; sourceRelevance?: { identityMatched?: boolean; exclusionReason?: unknown } };
  return currentMarketContextHasIndependentHold(sale) || row.valuationEligible === false || row.completed === false
    || row.identityMatched === false || Boolean(clip(row.exclusionReason, 600))
    || row.sourceRelevance?.identityMatched === false || Boolean(clip(row.sourceRelevance?.exclusionReason, 600));
}
function approvalTransactionFormConflict(target: Pick<IdentityApprovalTargetInput, 'category' | 'itemType'>, quantity: number | null, form: string | null): boolean {
  if (/\b(?:components?|accessory[- ]only|manual[- ]only|box[- ]only)\b/i.test(form ?? '')) return true;
  return !isCoinSetTarget(target.category, target.itemType)
    && (quantity !== null && quantity > 1 || /\b(?:lot|bundle)\b/i.test(form ?? ''));
}
function approvalFactsAreEligible(facts: CanonicalObservationFacts, acquiredAt: string, adapterId: FinalIdentityAdapterId, target: Pick<IdentityApprovalTargetInput, 'category' | 'itemType'>): boolean {
  const date = facts.date ? Date.parse(facts.date) : NaN, acquisition = Date.parse(acquiredAt);
  const mercari = adapterId === 'mercari_sold_comps';
  const pokemonPriceTracker = adapterId === 'pokemon_price_tracker';
  const comicConnect = adapterId === 'comicconnect';
  const expectedOrigin = comicConnect ? 'comicconnect' : mercari ? 'mercari' : adapterId === 'goldin' ? 'goldin'
    : adapterId === 'the_card_api' || adapterId === 'cardsight_ai' || pokemonPriceTracker ? facts.originMarketplace : 'ebay';
  const transactionUsable = comicConnect ? Boolean(facts.sourceRecordId && /^\d+$/.test(facts.sourceRecordId)
    && comicConnectLotUrl(facts.canonicalUrl, true) === facts.sourceRecordId)
    : mercari ? hasMeaningfulTransactionIdentity({ title: facts.title, price: facts.price, saleId: facts.sourceRecordId })
    || Boolean(facts.canonicalUrl && /^mercari\.com\/us\/item\/m\d+(?:\?|$)/i.test(facts.canonicalUrl))
    : pokemonPriceTracker ? pokemonPriceTrackerRecordIsUsable(facts)
      : adapterId === 'cardsight_ai' ? usableCardsightTransaction(facts) : usableTransaction(facts);
  const dateEligible = mercari ? facts.date === null && facts.saleDatePolicy === MERCARI_UNDATED_SALE_POLICY
    && facts.completedStatusBasis === MERCARI_REPORTED_SOLD_PRICE_BASIS
    : facts.saleDatePolicy === undefined && Number.isFinite(date) && date <= acquisition;
  const priceBasisEligible = adapterId === 'goldin' ? facts.priceBasis === 'closed' || facts.priceBasis === 'realized'
    : adapterId === 'the_card_api' ? (facts.originMarketplace === 'goldin' ? facts.priceBasis === 'realized' && facts.buyerPremium === 'included' : facts.priceBasis === 'sold')
    : adapterId === 'cardsight_ai' ? facts.priceBasis === 'realized' && facts.buyerPremium === 'included' && facts.originMarketplace !== 'unknown_marketplace'
    : pokemonPriceTracker ? facts.buyerPremium === 'included'
      && (facts.originMarketplace === 'ebay' && facts.priceBasis === 'sold'
        || facts.originMarketplace === 'fanatics' && facts.priceBasis === 'realized')
    : facts.priceBasis === 'sold';
  const cardsightEndpointEligible = adapterId !== 'cardsight_ai'
    || facts.sourceEndpoint === 'pricing' && String(facts.listingType ?? '').toLowerCase() === 'auction';
  const evidenceReasonsEligible = adapterId === 'goldin'
    ? facts.evidenceReasons.every((reason) => /^Verified Goldin completed USD sale with /.test(reason))
    : facts.evidenceReasons.length === 0;
  const pokemonScopeEligible = !pokemonPriceTracker || (target.category === 'pokemon' && target.itemType === 'single card'
    && facts.sourceEndpoint === 'soldListings' && facts.visualReviewFinalDecision === 'match'
    && facts.finalVisualExecution?.state === 'completed' && facts.finalVisualExecution.hardExclusion === false
    && facts.finalVisualExecution.identity.origin === 'visual' && facts.finalVisualExecution.identity.result === 'match'
    && facts.finalVisualExecution.attempts.at(-1)?.outcome === 'usable_review');
  const comicScopeEligible = !comicConnect || (target.category === 'comics' && target.itemType === 'single comic'
    && facts.completedStatusBasis === CANONICAL_ADAPTER_REGISTRY.comicconnect.completedStatusBasis
    && comicConnectPhotosAreUsable(facts)
    && completedUnopenedVisualReceipt(facts, facts.finalVisualExecution?.attempts.at(-1)?.stage ?? ''));
  return facts.validationErrors.length === 0 && facts.originMarketplace === expectedOrigin
    && transactionUsable && facts.currency === 'USD' && facts.price !== null && facts.price > 0
    && dateEligible && Number.isFinite(acquisition)
    && facts.saleStatus === 'completed' && priceBasisEligible && cardsightEndpointEligible && pokemonScopeEligible && comicScopeEligible
    && facts.visualRequirement === 'required' && facts.visualReviewStatus === 'match'
    && (facts.visualReviewFinalDecision === undefined || facts.visualReviewFinalDecision === 'match')
    && facts.evidenceDisposition === 'valuation_eligible'
    && evidenceReasonsEligible && !approvalTransactionFormConflict(target, facts.lotQuantity, facts.saleForm);
}
/** Active asking economics are a separate policy, never a completed-sale exception. */
function currentMarketContextFactsAreEligible(
  facts: CanonicalObservationFacts, acquiredAt: string, adapterId: FinalIdentityAdapterId,
  target: Pick<IdentityApprovalTargetInput, 'category' | 'itemType'>,
): boolean {
  const execution = facts.finalVisualExecution;
  const last = execution?.attempts.at(-1);
  const date = facts.date ? Date.parse(facts.date) : null;
  const acquisition = Date.parse(acquiredAt);
  return adapterId === 'cardsight_ai' && facts.saleStatus === 'active'
    && facts.evidenceDisposition === 'context_only' && facts.priceBasis === 'unknown'
    && (facts.sourceEndpoint === 'pricing' && facts.listingType?.toLowerCase() === 'fixed'
      || facts.sourceEndpoint === 'marketplace' && ['fixed', 'auction'].includes(facts.listingType?.toLowerCase() ?? ''))
    && Boolean(facts.originMarketplace && !/^(?:unknown(?:_marketplace)?|none|null|undefined|n_a)$/.test(facts.originMarketplace))
    && hasMeaningfulTransactionIdentity({ title: facts.title, price: facts.price,
      saleId: facts.sourceRecordId?.startsWith('server-row:') ? null : facts.sourceRecordId, url: facts.canonicalUrl })
    && facts.currency === 'USD' && facts.price !== null && facts.price > 0 && Boolean(facts.title)
    && Number.isFinite(acquisition) && (date === null || Number.isFinite(date) && date <= acquisition)
    && facts.saleDatePolicy === undefined
    && facts.validationErrors.every(reason => reason === 'provider record is missing a valid sale date' && facts.date === null)
    && facts.visualRequirement === 'required' && facts.visualReviewStatus === 'match'
    && facts.visualReviewFinalDecision === 'match'
    && execution?.state === 'completed' && execution.selectedForReview === true && execution.hardExclusion === false
    && execution.identity.origin === 'visual' && execution.identity.result === 'match'
    && execution.identity.reviewVerdict === 'match' && execution.identity.finalDecision === 'match'
    && last?.outcome === 'usable_review' && execution.identity.decidingAttemptOrdinal === last.ordinal
    && !approvalTransactionFormConflict(target, facts.lotQuantity, facts.saleForm);
}
/** Independent source/partition holds remain authoritative even after a visual Match. */
function currentMarketContextHasIndependentHold(sale: MarketSale): boolean {
  const row = sale as MarketSale & { marketUseHoldReasons?: unknown; preVisionExclusionReasons?: unknown;
    contextOnlyReason?: unknown; cardsightGradePartition?: unknown; hardException?: boolean };
  return row.hardException === true || (row.visualExecution as { hardExclusion?: boolean } | undefined)?.hardExclusion === true
    || row.cardsightGradePartition === 'other_grade'
    || Boolean(clip(row.contextOnlyReason, 600))
    || [row.marketUseHoldReasons, row.preVisionExclusionReasons].some(value =>
      Array.isArray(value) ? value.length > 0 : Boolean(value))
    || Boolean(sale.duplicateStatus && !['unique', 'possible_duplicate'].includes(sale.duplicateStatus));
}
function metadataTarget(metadata: string): IdentityApprovalTargetInput | null {
  const details = metadata.match(/(?:^|;)\s*fullItemDetails=(.*)$/s)?.[1];
  if (!details) return null;
  const field = (key: string) => metadata.match(new RegExp(`(?:^|;)\\s*${key}=([^;]*)`, 'i'))?.[1]?.trim();
  return { title: field('title'), category: field('category'), itemType: field('itemType'),
    grade: field('grade'), certificationCompany: field('certificationCompany'), itemDetails: details };
}

function hardDecidingDifference(difference: NonNullable<VisualSourceReview['visualDifferences']>[number], category: string, targetFields?: Record<string, string>, candidateTitle = '', candidateMintYear = ''): boolean {
  if (!/hard|material|conflict|mismatch/i.test(difference.impact)
    || /serial|tracking|qr|barcode|(?:certification|certificate|cert)[ _-]*(?:id|number)/i.test(difference.field)) return false;
  if (isCertificationOnlyUnopenedProduct(targetFields?.itemType)
    && (isUnopenedProductNumericGradingField(difference.field)
      || /^(?:slab(?:visible)?|gradinglabel(?:visible)?|raw(?:or|versus|vs)graded)$/.test(difference.field.toLowerCase().replace(/[^a-z]/g, '')))) return false;
  // Vehicle Type is descriptive marketplace metadata for Vintage Toys, not a
  // final identity gate. Keep the difference available for comparison while
  // allowing the visual identity review to decide whether the toy matches.
  if (category === 'vintage_toys' && /^(?:vehicle[ _-]*type|vehicle[ _-]*form)$/i.test(difference.field.trim())) return false;
  // Disney Pins are identified by the primary pin itself. Generic backing
  // cards and packaging are secondary evidence; explicit event/set release
  // requirements are enforced separately by disneyPinsEvidenceIsExact.
  if (category === 'disney_pins' && /backing[ _-]*(?:card|logo)|packag(?:e|ing)/i.test(difference.field.trim())) return false;
  if (category === 'disney_pins' && /^(?:(?:numeric[ _-]*)?grade|grader|grading[ _-]*company|certification[ _-]*company|slab|grading[ _-]*label|raw[ _-]*(?:or|versus|vs)[ _-]*graded|graded[ _-]*state|is[ _-]*graded)$/i.test(difference.field.trim())) return false;
  const left = difference.targetObservation.trim(), right = difference.candidateObservation.trim();
  if (left.normalize('NFKC').toLowerCase().replace(/[_\s-]+/g, ' ') === right.normalize('NFKC').toLowerCase().replace(/[_\s-]+/g, ' ')) return false;
  if (category === 'coins' && (!targetFields?.itemType || targetFields.itemType === 'single coin')
    && /^(?:mint|mintmark)$/.test(difference.field.toLowerCase().replace(/[^a-z]/g, ''))
    && isUsCoinMintContext(targetFields?.country)
    && compareCoinMintMarks(left, right, { country: targetFields?.country, year: targetFields?.year },
      { country: targetFields?.country, year: candidateMintYear || candidateTitle.match(/\b(?:16|17|18|19|20)\d{2}\b/)?.[0] }) === 'match') return false;
  if (/^(numeric[ _-]*)?grade$/i.test(difference.field)
    && canonicalIdentityApprovalGrade(left) === canonicalIdentityApprovalGrade(right)) return false;
  if (/grader|grading company|certification company/i.test(difference.field)
    && videoGameGradersEquivalent(category, left, right)) return false;
  if (category === 'video_games' && /label|designation|suffix|seal(?:ed)?[ _-]*(?:grade|rating)/i.test(difference.field)) {
    const suffixOnly = (value: string) => value.replace(/\b(?:sealed\s+)?A\+{1,3}(?!\+)/gi, '')
      .normalize('NFKC').toLowerCase().replace(/[_\s-]+/g, ' ').trim();
    if (/\b(?:sealed\s+)?A\+{1,3}(?!\+)/i.test(`${left} ${right}`) && suffixOnly(left) === suffixOnly(right)) return false;
  }
  return true;
}
function hasCandidateDObservation(differences: VisualSourceReview['visualDifferences']): boolean {
  return Array.isArray(differences) && differences.some(difference => difference && typeof difference.field === 'string'
    && /^(?:mint|mintmark)$/.test(difference.field.toLowerCase().replace(/[^a-z]/g, ''))
    && typeof difference.candidateObservation === 'string' && difference.candidateObservation.trim().toUpperCase() === 'D');
}

/** Bind original autograph state only for the new single-card decision contract. */
function canonicalApprovalTarget(target: IdentityApprovalTargetInput, explicitFinalDecision: boolean, comicConnect = false) {
  const canonical = canonicalizeIdentityApprovalTarget(target);
  if (comicConnect && canonical.fields.category === 'comics') {
    const details = parseTestAiDetails(target.itemDetails);
    const years = [details.year, details.publicationYear, details.originalReleaseYear, details.releaseYear].filter(value => value !== undefined && value !== null && value !== '')
      .map(value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : 'invalid');
    if (!years.length) years.push(...(target.title?.match(/\b(?:18|19|20)\d{2}\b/g) ?? []));
    const distinct = [...new Set(years)];
    if (distinct.some(year => !/^(?:18|19|20)\d{2}$/.test(year)) || distinct.length > 1) {
      return { ...canonical, conflicts: [...canonical.conflicts, 'conflicting ComicConnect publication year'] };
    }
    if (distinct.length) {
      const fields = Object.freeze(Object.fromEntries(Object.entries({ ...canonical.fields, publicationYear: distinct[0] })
        .sort(([left], [right]) => left.localeCompare(right))));
      return { ...canonical, fields, serialized: JSON.stringify({ version: canonical.version, fields }) };
    }
  }
  if (!explicitFinalDecision || !isSportsCardAutographVisualScope(canonical.fields.category, canonical.fields.itemType)) return canonical;
  const state = assessSportsCardAutograph({ title: target.title, category: target.category,
    itemType: target.itemType, details: target.itemDetails }).state;
  if (state === 'unknown') return canonical;
  const originalFields = { ...canonical.fields, autograph: state };
  const fields = Object.freeze(Object.fromEntries(Object.keys(originalFields).sort()
    .map(key => [key, originalFields[key as keyof typeof originalFields]])));
  return { ...canonical, fields, serialized: JSON.stringify({ version: canonical.version, fields }) };
}

function validAutographAssessment(value: unknown): boolean {
  const knownObject = (value: unknown, keys: string[]): value is Record<string, unknown> => Boolean(value)
    && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value as object).length === keys.length
    && Object.keys(value as object).every(key => keys.includes(key));
  if (!knownObject(value, ['target', 'candidate']) || !normalizeSportsCardAutographVisualAssessment(value)) return false;
  return ['target', 'candidate'].every(side => {
    const observation = value[side];
    return knownObject(observation, ['signature', 'label', 'labelText', 'observation'])
      && Object.values(observation).every(field => typeof field === 'string');
  });
}

/** Final visual acceptance never authorizes general candidate metadata. Preserve
 * only independently material original unopened-company declarations. */
function unopenedCandidateCompanyFields(target: Readonly<Record<string, string>>, inputs: unknown[]) {
  const companies = new Set<string>();
  const conflicts: string[] = [];
  const targetMetadata = `category=${target.category}; itemType=${target.itemType}; certificationCompany=${target.certificationCompany ?? ''}; fullItemDetails=${JSON.stringify(target)}`;
  for (const input of inputs) {
    if (input === undefined || input === null) continue;
    if (typeof input !== 'object' || Array.isArray(input)) {
      conflicts.push('malformed candidate certification fields'); continue;
    }
    const originals = collectIdentityApprovalUnopenedCompanies(input);
    if (originals.truncated) conflicts.push('bounded candidate certification originals');
    for (const value of originals.values) {
      if (value === null || value === undefined) continue;
      // Existing Sports policy rejects exact manufacturers as authenticator
      // evidence. Preserve the original and every independent real company.
      if (target.category === 'sports_cards' && assessSportsCardCertificationSeal(targetMetadata,
        { authenticationCompany: value }).ignoredCandidateManufacturers.length) continue;
      const canonical = canonicalizeIdentityApprovalCandidateFields(target.category,
        { certificationCompany: value } as unknown as Record<string, string>, target.itemType);
      conflicts.push(...canonical.conflicts);
      if (canonical.fields.certificationCompany) companies.add(canonical.fields.certificationCompany);
    }
  }
  if (companies.size > 1) conflicts.push('conflicting certificationCompany');
  const companyFields: Record<string, string> = {};
  if (companies.size) companyFields.certificationCompany = [...companies][0];
  const fields = Object.freeze(companyFields);
  if (!identityApprovalCandidateFieldsCompatible(target, fields)) conflicts.push('authentication company differs');
  return { fields, conflicts };
}
function unopenedCompanyDifference(difference: NonNullable<VisualSourceReview['visualDifferences']>[number]): boolean {
  return /^(?:authentication|certification|grading)company$|^grader$/i.test(difference.field.replace(/[^a-z]/gi, ''));
}
function completedUnopenedVisualReceipt(facts: CanonicalObservationFacts, decidingPass: string): boolean {
  const execution = facts.finalVisualExecution, last = execution?.attempts.at(-1);
  return facts.visualReviewFinalDecision === 'match' && execution?.state === 'completed'
    && execution.selectedForReview === true && execution.hardExclusion === false
    && execution.identity.origin === 'visual' && execution.identity.result === 'match'
    && execution.identity.reviewVerdict === 'match' && execution.identity.finalDecision === 'match'
    && last?.outcome === 'usable_review' && execution.identity.decidingAttemptOrdinal === last.ordinal
    && last.stage === decidingPass;
}

export type ServerFinalIdentityApprovalOptions = {
  sale: MarketSale;
  purpose?: 'current_market_context';
  target: IdentityApprovalTargetInput;
  reviewedTarget: IdentityApprovalTargetInput;
  targetImageReference: string;
  expectedImageReference: string;
  targetMetadata: string;
  review: VisualSourceReview;
  acquiredAt?: Date;
  /** Server wrapper passes only known declarations from its already parsed provider metadata. */
  candidateIdentityFields?: Record<string, string>;
  /** Production issuers bind the completed visual decision without repeating identity reconciliation. */
  visualAcceptanceIsFinal?: boolean;
  /** Provider routes may bind a server-owned row fingerprint when eBay omitted both ID and URL. */
  serverOwnedIdentity?: boolean;
  /** Diagnostic callback only. Never changes approval or signing authority. */
  onRejected?: (reason: string) => void;
};
/** Server post-Stage-1 record-bound eBay/Goldin or authorized undated Mercari path. */
export function createServerFinalIdentityApproval(options: ServerFinalIdentityApprovalOptions): ServerFinalIdentityApproval | null {
  const { sale, target, reviewedTarget, review, targetMetadata } = options;
  const visualIsFinal = options.visualAcceptanceIsFinal === true;
  const currentMarketContext = options.purpose === 'current_market_context';
  const reject = (reason: string): null => { options.onRejected?.(reason); return null; };
  if (sale.sourceId !== 'sold_comps' && sale.sourceId !== 'goldin' && sale.sourceId !== 'mercari_sold_comps' && sale.sourceId !== 'the_card_api' && sale.sourceId !== 'cardsight_ai' && sale.sourceId !== 'pokemon_price_tracker' && sale.sourceId !== 'comicconnect') return reject('APPROVAL_SOURCE_UNSUPPORTED: source adapter cannot issue this visual approval.');
  const adapterId = sale.sourceId;
  if (options.purpose !== undefined && (!currentMarketContext || adapterId !== 'cardsight_ai')) return reject('APPROVAL_CONTEXT_SOURCE_UNSUPPORTED: current-market context approval is restricted to Cardsight.');
  if (currentMarketContext && (currentMarketContextHasIndependentHold(sale)
    || sale.date != null && !Number.isFinite(Date.parse(sale.date)))) return reject('APPROVAL_CONTEXT_INDEPENDENT_HOLD: an independent source, partition, duplicate or date hold remains.');
  if (sale.sourceAdapter && sale.sourceAdapter !== adapterId) return reject('APPROVAL_ADAPTER_CONFLICT: source ID and adapter disagree.');
  if (adapterId === 'the_card_api' && ((!['ebay', 'goldin'].includes(sale.originMarketplace ?? '') || sale.saleStatus !== 'completed'
    || !['sold', 'realized'].includes(sale.priceBasis ?? '')))) return reject('CARD_API_POLICY_BINDING_INVALID: only confirmed completed eBay or Goldin final-sale economics can issue this approval.');
  if (adapterId === 'cardsight_ai' && !currentMarketContext && (sale.sourceEndpoint !== 'pricing'
    || String(sale.listingType ?? '').toLowerCase() !== 'auction'
    || sale.originMarketplace === 'unknown_marketplace'
    || sale.saleStatus !== 'completed' || sale.priceBasis !== 'realized' || sale.buyerPremium !== 'included')) return reject('CARDSIGHT_POLICY_BINDING_INVALID: only resolved pricing-endpoint completed auctions reported as buyer-paid realized amounts can issue this approval.');
  if (adapterId === 'mercari_sold_comps' && (sale.originMarketplace !== 'mercari' || sale.recency !== 'undated'
    || sale.completedStatusBasis !== MERCARI_REPORTED_SOLD_PRICE_BASIS)) return reject('MERCARI_POLICY_BINDING_INVALID: marketplace, undated classification or sold=true basis does not match the approved exception.');
  if (adapterId === 'pokemon_price_tracker') {
    const provider = sale as MarketSale & { confirmed?: boolean; completed?: boolean; bestOfferAccepted?: boolean };
    if (provider.confirmed !== true || provider.completed !== true
      || sale.originMarketplace === 'ebay' && provider.bestOfferAccepted !== false) {
      return reject('POKEMON_PRICE_TRACKER_POLICY_BINDING_INVALID: individual completion or actual final-price economics are unresolved.');
    }
  }
  const explicitFinalDecision = review.finalDecision !== undefined;
  const canonical = canonicalApprovalTarget(target, explicitFinalDecision, adapterId === 'comicconnect');
  if (canonical.conflicts.length || canonical.serialized.length > 3_000 || !identityApprovalTargetsEquivalent(reviewedTarget, target)
    || canonicalApprovalTarget(reviewedTarget, explicitFinalDecision, adapterId === 'comicconnect').serialized !== canonical.serialized) return reject('APPROVAL_TARGET_BINDING_INVALID: reviewed target differs from the valuation target, has conflicting fields or exceeds the identity limit.');
  const actualMetadataTarget = metadataTarget(targetMetadata);
  if (!actualMetadataTarget || !identityApprovalTargetsEquivalent(reviewedTarget, actualMetadataTarget)
    || canonicalApprovalTarget(actualMetadataTarget, explicitFinalDecision, adapterId === 'comicconnect').serialized !== canonical.serialized) return reject('APPROVAL_REVIEW_METADATA_BINDING_INVALID: the metadata supplied to image review does not bind to this target.');
  const certificationOnly = isCertificationOnlyUnopenedProduct(canonical.fields.itemType);
  const certification = certificationOnly ? unopenedCandidateCompanyFields(canonical.fields,
    [options.candidateIdentityFields, sale]) : undefined;
  if (certification?.conflicts.length) return reject('APPROVAL_CANDIDATE_CERTIFICATION_CONFLICT: original authentication/certification company fields conflict with the target or each other.');
  const candidate = visualIsFinal || options.candidateIdentityFields === undefined ? undefined
    : canonicalizeIdentityApprovalCandidateFields(canonical.fields.category, options.candidateIdentityFields, canonical.fields.itemType);
  if (candidate && (candidate.conflicts.length || !identityApprovalCandidateFieldsCompatible(canonical.fields, candidate.fields))) return reject('APPROVAL_CANDIDATE_FIELDS_CONFLICT: parsed candidate identity or grading fields conflict with the target.');
  if (canonical.fields.category === 'autographs' || /original art|signed item|reference/.test(canonical.fields.itemType ?? '')) return reject('APPROVAL_CONTEXT_ONLY_ITEM_TYPE: this item type is not eligible for direct completed-sale approval.');
  const picture = imageFingerprint(options.targetImageReference);
  if (!picture || picture !== imageFingerprint(options.expectedImageReference)) return reject('APPROVAL_TARGET_IMAGE_BINDING_INVALID: reviewed target image is missing or differs from the valuation target image.');
  const acquiredAt = (options.acquiredAt ?? new Date()).toISOString();
  const facts = normalizedFacts(CANONICAL_ADAPTER_REGISTRY[adapterId], sale, {
    serverOwnedIdentity: adapterId === 'mercari_sold_comps' || options.serverOwnedIdentity === true,
  });
  if (adapterId === 'comicconnect' && facts.candidateImageUrls?.some(url => imageFingerprint(url) === picture)) {
    return reject('COMICCONNECT_CANDIDATE_IMAGE_INVALID: offered-lot photos cannot be the target photograph.');
  }
  if (canonical.fields.category === 'coins' && (!canonical.fields.itemType || canonical.fields.itemType === 'single coin')) {
    // Preserve every original provider declaration independently of the preferred
    // projection. This is only an explicit core/subtype contradiction guard;
    // unknown identities/subtypes do not add post-visual metadata requirements.
    const coinIdentity = assessSingleCoinIdentity(parseTestAiDetails(target.itemDetails), target.title,
      { ...sale, structuredMetadata: [(sale as MarketSale & { structuredMetadata?: unknown }).structuredMetadata,
        options.candidateIdentityFields] }, sale.title, canonical.fields.country);
    if (coinIdentity.conflict) return reject(`APPROVAL_COIN_CORE_IDENTITY_CONFLICT: ${coinIdentity.conflict.reason} (${coinIdentity.conflict.targetValue} versus ${coinIdentity.conflict.candidateValue}).`);
  }
  if (review.finalDecision !== undefined && review.finalDecision !== 'match') {
    return reject('APPROVAL_VISUAL_REVIEW_NOT_MATCH: the structured final visual decision is not match.');
  }
  if (review.verdict !== 'match') {
    const audit = review.visualAudit;
    const rationale = audit?.decidingRationale
      ?? (audit?.finalPass === 'high_resolution_retry' ? audit.retryRationale : audit?.initialRationale)
      ?? review.rationale;
    const publicRationale = clip(rationale, 600)?.replace(/\s+/g, ' ');
    const detail = clip(`Visual review returned ${review.verdict}.${publicRationale ? ` ${publicRationale}` : ''}`, 600);
    return reject(`APPROVAL_VISUAL_REVIEW_NOT_MATCH: ${detail}`);
  }
  if (!review.visualAudit) return reject('APPROVAL_VISUAL_AUDIT_MISSING: a matched visual review did not preserve its required audit.');
  if (!(currentMarketContext ? currentMarketContextFactsAreEligible(facts, acquiredAt, adapterId, canonical.fields)
    : approvalFactsAreEligible(facts, acquiredAt, adapterId, canonical.fields))) return reject('APPROVAL_FACTS_OR_REVIEW_INVALID: source facts failed the approval policy.');
  if (!visualIsFinal && !identityApprovalCandidateFieldsCompatible(canonical.fields, { saleForm: facts.saleForm ?? '' })
    || candidate && approvalTransactionFormConflict(canonical.fields, Number(candidate.fields.lotQuantity), candidate.fields.saleForm ?? candidate.fields.productForm ?? null)) return reject('APPROVAL_TRANSACTION_FORM_CONFLICT: lot, bundle or partial-product form conflicts with the target.');
  const audit = review.visualAudit;
  const isRetry = audit.finalPass === 'high_resolution_retry';
  if (currentMarketContext && facts.finalVisualExecution?.attempts.at(-1)?.stage !== audit.finalPass) return reject('APPROVAL_CONTEXT_DECIDING_RECEIPT_INVALID: the usable receipt does not bind to the deciding visual pass.');
  if (adapterId === 'comicconnect' && (review.finalDecision !== 'match' || !completedUnopenedVisualReceipt(facts, audit.finalPass)
    || audit.imageCount !== facts.candidateImageUrls?.length)) return reject('COMICCONNECT_DECIDING_RECEIPT_INVALID: an actual completed selected deciding Match receipt must agree with the review pass and offered image count.');
  if (certificationOnly && !completedUnopenedVisualReceipt(facts, audit.finalPass)) return reject('APPROVAL_UNOPENED_DECIDING_RECEIPT_INVALID: explicit unopened products require an eligible completed deciding Match receipt.');
  const confidence = isRetry ? audit.retryConfidence : audit.initialConfidence;
  const decidingVerdict = isRetry ? audit.retryVerdict : audit.initialVerdict;
  if (!Number.isInteger(audit.imageCount) || audit.imageCount < 1) return reject('APPROVAL_IMAGE_COUNT_MISSING: no submitted image count is recorded in the visual audit.');
  // Final normalizations may correct initial unreadable/mismatch, but never
  // manufacture confidence or replace the deciding pass's observations.
  if (confidence !== 'high' && confidence !== 'medium' || review.confidence !== confidence) return reject('APPROVAL_CONFIDENCE_INSUFFICIENT: deciding-pass confidence must be medium or high and agree with the returned review.');
  if (isRetry && (audit.retryStatus !== 'performed' || decidingVerdict !== 'match'
    || audit.adjudicationStatus !== undefined && audit.adjudicationStatus !== 'confirmed')) return reject('APPROVAL_RETRY_NOT_CONFIRMED: retry was not completed as a confirmed match.');
  if (!isRetry && audit.finalPass !== 'initial') return reject('APPROVAL_DECIDING_PASS_INVALID: no recognized deciding image-review pass is recorded.');
  if (!isRetry && decidingVerdict !== 'match' && !audit.normalizations?.some((normalization) => normalization.verdictAfter === 'match'
    && ['video_game_identical_sealed_label', 'video_game_soft_sealed_suffix', 'video_game_sealed_implies_cib_self_description',
      'video_game_psa_wata_equivalence', 'graded_final_evidence_confirmation', 'coin_unknown_crop_supplement'].includes(normalization.rule))) return reject('APPROVAL_DECIDING_VERDICT_NOT_MATCH: deciding pass has no match or authorized equivalence normalization.');
  if (audit.adjudicationStatus === 'unavailable') return reject('APPROVAL_ADJUDICATION_UNAVAILABLE: required adjudication did not return usable evidence.');
  const requiredAdjudication = visualIsFinal ? isRetry : canonical.fields.category === 'coins' || isRetry;
  if (!visualIsFinal && canonical.fields.category === 'coins' && !hasCompletedCoinAdjudication(review, targetMetadata, facts.title ?? '')) return reject('APPROVAL_COIN_ADJUDICATION_INCOMPLETE: independent coin identity adjudication is not complete.');
  const ownEvidence = isRetry ? audit.finalEvidence : audit.finalEvidence ?? review.visualEvidence ?? audit.initialEvidence;
  if (!ownEvidence || isRetry && !audit.finalEvidence) return reject('APPROVAL_DECIDING_EVIDENCE_MISSING: deciding pass did not record its own visual evidence.');
  if (!isRetry && audit.finalEvidence && review.visualEvidence
    && JSON.stringify(boundedEvidence(audit.finalEvidence)) !== JSON.stringify(boundedEvidence(review.visualEvidence))) return reject('APPROVAL_EVIDENCE_CONFLICT: final audit evidence differs from the returned review evidence.');
  const evidence = boundedEvidence(decidingVisualEvidence({ visualEvidence: ownEvidence, visualAudit: audit }));
  if (review.finalDecision !== undefined && sportsCardBoxTarget(targetMetadata)
    && evidence.boxIdentityAssessment !== 'same_product') return reject('APPROVAL_BOX_IDENTITY_UNCONFIRMED: deciding evidence did not confirm the same offered box product and compatible contents.');
  if (explicitFinalDecision && isSportsCardAutographVisualScope(canonical.fields.category, canonical.fields.itemType)
    && sportsCardAutographVisualStatus(evidence.autographAssessment, canonical.fields.autograph) !== 'match') return reject('APPROVAL_AUTOGRAPH_IDENTITY_UNCONFIRMED: deciding per-image autograph evidence is missing, conflicting or inconsistent with the original target.');
  const mint = coinMintMarkVisualAssessment(targetMetadata, sale as any, evidence, review.visualDifferences);
  if (mint.state === 'conflict') return reject(`APPROVAL_COIN_MINT_MARK_CONFLICT: ${mint.reason}`);
  if (mint.state === 'unresolved') return reject(`APPROVAL_COIN_MINT_MARK_UNRESOLVED: ${mint.reason}`);
  if (mint.candidateMintMark.length > 40) return reject('APPROVAL_COIN_MINT_MARK_INVALID: candidate mint observation exceeds the bounded limit.');
  const mintYear = isSingleCoinMintMetadata(targetMetadata) && isUsCoinMintContext(canonical.fields.country)
    && hasCandidateDObservation(review.visualDifferences) ? coinCandidateMintYear(sale as any) : '';
  const candidateMintYear = mintYear && mintYear !== coinCandidateMintYear({ title: facts.title }) ? mintYear : '';
  const graded = !certificationOnly && canonical.fields.category !== 'disney_pins' && canonical.fields.gradedState === 'graded';
  if ((!visualIsFinal || currentMarketContext || review.finalDecision !== undefined && canonical.fields.category === 'sports_cards')
    && graded && !gradedVisualEvidenceIsConfirmed(evidence)) return reject('APPROVAL_GRADED_EVIDENCE_INCOMPLETE: slab, label, grader, numeric grade and grade match were not all confirmed.');
  if (!certificationOnly && (!visualIsFinal || currentMarketContext) && canonical.fields.category !== 'disney_pins' && canonical.fields.gradedState === 'raw' && (evidence.rawOrLooseVisible !== true || evidence.slabVisible === true)) return reject('APPROVAL_UNGRADED_STATE_UNCONFIRMED: the target is ungraded, but deciding evidence did not confirm rawOrLooseVisible=true with no visible slab.');
  if ((!visualIsFinal || currentMarketContext || certificationOnly) && canonical.fields.category !== 'disney_pins' && evidence.identityMatches !== true) return reject('APPROVAL_IDENTITY_NOT_CONFIRMED: deciding visual evidence did not confirm identityMatches=true.');
  if (!visualIsFinal && canonical.fields.category === 'disney_pins' && !disneyPinsEvidenceIsExact(evidence, targetMetadata)) return reject('APPROVAL_PIN_IDENTITY_INCOMPLETE: required exact pin identity evidence was not confirmed.');
  const visualIdentityConflicts = conflictingVisualIdentityFields(canonical.fields.category, evidence);
  if ((!visualIsFinal || review.finalDecision !== undefined) && visualIdentityConflicts.length) {
    return reject(`APPROVAL_VISUAL_IDENTITY_CONFLICT: deciding evidence reports false for ${visualIdentityConflicts.join(', ')}.`);
  }
  const decidingRationale = audit.decidingRationale ?? (isRetry ? audit.retryRationale : audit.initialRationale) ?? review.rationale;
  if (!visualIsFinal && !certificationOnly) {
    const reconciled = conservativeGradedVisualReviews([{ ...review, rationale: decidingRationale, candidateIndex: 0, visualEvidence: evidence }],
      [{ title: facts.title, ...(candidate ? { normalizedStructuredMetadata: candidate.fields } : {}) }], targetMetadata)[0];
    if (reconciled?.verdict !== 'match') return reject('APPROVAL_CONSERVATIVE_REVIEW_NOT_MATCH: grading/identity reconciliation did not retain a match.');
  }
  if ((review.visualDifferences ?? []).length > 30) return reject('APPROVAL_VISUAL_DIFFERENCES_LIMIT: visual differences exceed the 30-row limit.');
  if ((review.visualDifferences ?? []).some((difference) => difference.field.length > 80 || difference.targetObservation.length > 300
    || difference.candidateObservation.length > 300 || difference.impact.length > 120)) return reject('APPROVAL_VISUAL_DIFFERENCE_LENGTH: a visual difference exceeds the bounded field length.');
  const differences = (review.visualDifferences ?? []).map((difference) => ({
    field: clip(difference.field, 80) ?? '', targetObservation: clip(difference.targetObservation, 300) ?? '',
    candidateObservation: clip(difference.candidateObservation, 300) ?? '', impact: clip(difference.impact, 120) ?? '',
  }));
  if (certificationOnly && differences.some(difference => unopenedCompanyDifference(difference)
    && hardDecidingDifference(difference, canonical.fields.category, canonical.fields))) return reject('APPROVAL_MATERIAL_CERTIFICATION_DIFFERENCE: deciding authentication company evidence conflicts with the target.');
  if ((!visualIsFinal || adapterId === 'comicconnect') && differences.some((difference) => hardDecidingDifference(difference, canonical.fields.category, canonical.fields, facts.title ?? '', candidateMintYear))) return reject(`APPROVAL_MATERIAL_VISUAL_DIFFERENCE: ${differences.filter(difference => hardDecidingDifference(difference, canonical.fields.category, canonical.fields, facts.title ?? '', candidateMintYear)).map(difference => difference.field).join(', ')} conflicts with the target.`);
  const rationale = clip(decidingRationale, 600) ?? '';
  const approvalOriginMarketplace: IdentityApprovalV1['originMarketplace'] = adapterId === 'cardsight_ai' || adapterId === 'pokemon_price_tracker'
    ? facts.originMarketplace
    : adapterId === 'comicconnect' ? 'comicconnect'
    : facts.originMarketplace === 'goldin' ? 'goldin'
      : facts.originMarketplace === 'mercari' ? 'mercari' : 'ebay';
  const approval: IdentityApprovalV1 = immutableCopy({
    version: IDENTITY_APPROVAL_VERSION, policyVersion: visualIsFinal ? FINAL_VISUAL_ACCEPTANCE_POLICY : IDENTITY_APPROVAL_POLICY, status: 'approved',
    ...(currentMarketContext ? { purpose: 'current_market_context' as const } : {}),
    origin: 'server_final_visual', verdict: 'match', confidence, decidingPass: audit.finalPass,
    // Reaching this point proves the retry's own complete deciding evidence.
    // Coins additionally passed their independent confirmed-adjudication guard.
    requiredAdjudication, adjudicationCompleted: true,
    targetVersion: IDENTITY_APPROVAL_TARGET_VERSION, targetFields: canonical.fields,
    targetFingerprint: sha256(canonical.serialized), targetImageReferenceFingerprint: picture,
    adapterId, adapterVersion: CANONICAL_ADAPTER_REGISTRY[adapterId].version, originMarketplace: approvalOriginMarketplace,
    sourceRecordId: facts.sourceRecordId, canonicalTransactionId: transactionId(adapterId, facts)!,
    sourceFactsHash: sourceFactsHash(facts), acquiredAt, decidingEvidence: evidence, decidingRationale: rationale, visualDifferences: differences,
    ...(candidate ? { candidateIdentityFields: candidate.fields } : {}),
    ...(!candidate && certification && Object.keys(certification.fields).length ? { candidateIdentityFields: certification.fields } : {}),
    ...(visualIsFinal && isSingleCoinMintMetadata(targetMetadata) ? { candidateMintMark: mint.candidateMintMark } : {}),
    ...(candidateMintYear ? { candidateMintYear } : {}),
  });
  if (!approval.adjudicationCompleted || JSON.stringify(approval).length > 7_000) return null;
  const handle: ServerFinalIdentityApproval = Object.freeze({ kind: 'server-final-identity-approval' });
  mintedIdentityApprovals.set(handle, { sale, facts: immutableCopy(facts), approval });
  return handle;
}

/** Minting and signed-token verification must enforce the same category policy. */
function conflictingVisualIdentityFields(category: string, evidence: VisualEvidence): string[] {
  const keys = category === 'coins'
    ? ['identityMatches', 'artworkMatches', 'dateMatches', 'varietyMatches', 'mintMarkMatches', 'denominationMatches']
    : category === 'sports_cards'
    ? ['identityMatches', 'artworkMatches', 'dateMatches', 'varietyMatches']
    : ['identityMatches', 'artworkMatches'];
  return keys.filter(key => evidence[key as keyof VisualEvidence] === false);
}

function validApproval(approval: IdentityApprovalV1, facts: CanonicalObservationFacts, provenance: CanonicalObservationProvenance): boolean {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) return false;
  const visualIsFinal = approval.policyVersion === FINAL_VISUAL_ACCEPTANCE_POLICY;
  const currentMarketContext = approval.purpose === 'current_market_context';
  const keys = ['version', 'policyVersion', 'status', 'origin', 'verdict', 'confidence', 'decidingPass', 'requiredAdjudication',
    'adjudicationCompleted', 'targetVersion', 'targetFields', 'targetFingerprint', 'targetImageReferenceFingerprint',
    'adapterId', 'adapterVersion', 'originMarketplace', 'sourceRecordId', 'canonicalTransactionId', 'sourceFactsHash',
    'acquiredAt', 'decidingEvidence', 'decidingRationale', 'visualDifferences'];
  if (Object.prototype.hasOwnProperty.call(approval, 'purpose')) {
    if (!currentMarketContext || approval.adapterId !== 'cardsight_ai') return false;
    keys.push('purpose');
  }
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateIdentityFields')) keys.push('candidateIdentityFields');
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateMintMark')) keys.push('candidateMintMark');
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateMintYear')) keys.push('candidateMintYear');
  if (Object.keys(approval).length !== keys.length || Object.keys(approval).some((key) => !keys.includes(key))) return false;
  if (approval.version !== IDENTITY_APPROVAL_VERSION || ![IDENTITY_APPROVAL_POLICY, FINAL_VISUAL_ACCEPTANCE_POLICY].includes(approval.policyVersion)
    || approval.status !== 'approved' || approval.origin !== 'server_final_visual' || approval.verdict !== 'match'
    || !['high', 'medium'].includes(approval.confidence) || !['initial', 'high_resolution_retry'].includes(approval.decidingPass)
    || typeof approval.requiredAdjudication !== 'boolean' || approval.adjudicationCompleted !== true
    || approval.targetVersion !== IDENTITY_APPROVAL_TARGET_VERSION) return false;
  if (!['sold_comps', 'goldin', 'mercari_sold_comps', 'the_card_api', 'cardsight_ai', 'pokemon_price_tracker', 'comicconnect'].includes(provenance.adapterId) || approval.adapterId !== provenance.adapterId
    || approval.adapterVersion !== provenance.adapterVersion || (provenance.adapterId !== 'the_card_api' && provenance.adapterId !== 'cardsight_ai' && provenance.adapterId !== 'pokemon_price_tracker' && approval.originMarketplace !== (provenance.adapterId === 'comicconnect' ? 'comicconnect' : provenance.adapterId === 'mercari_sold_comps' ? 'mercari' : provenance.adapterId === 'goldin' ? 'goldin' : 'ebay'))
    || provenance.originMarketplace !== facts.originMarketplace || approval.originMarketplace !== facts.originMarketplace
    || approval.sourceRecordId !== facts.sourceRecordId || approval.acquiredAt !== provenance.acquiredAt
    || approval.canonicalTransactionId !== transactionId(provenance.adapterId, facts)
    || approval.canonicalTransactionId !== provenance.canonicalTransactionId
    || approval.sourceFactsHash !== sourceFactsHash(facts)) return false;
  if (!approval.targetFields || typeof approval.targetFields !== 'object' || Array.isArray(approval.targetFields)
    || Object.keys(approval.targetFields).length > 100 || !approval.targetFields.category
    || Object.values(approval.targetFields).some((value) => typeof value !== 'string' || !value || value.length > 2_000)) return false;
  const fields = Object.fromEntries(Object.keys(approval.targetFields).sort().map((key) => [key, approval.targetFields[key]]));
  if (sha256(JSON.stringify({ version: approval.targetVersion, fields })) !== approval.targetFingerprint
    || !/^[a-f0-9]{64}$/.test(approval.targetImageReferenceFingerprint)) return false;
  const reconstructedTarget = canonicalApprovalTarget({
    title: fields.title, category: fields.category, itemType: fields.itemType, grade: fields.grade,
    certificationCompany: fields.certificationCompany, condition: fields.hardCondition, itemDetails: fields,
  }, facts.visualReviewFinalDecision !== undefined, approval.adapterId === 'comicconnect');
  const certificationOnly = isCertificationOnlyUnopenedProduct(fields.itemType);
  if (reconstructedTarget.conflicts.length || sha256(reconstructedTarget.serialized) !== approval.targetFingerprint) return false;
  if (!(currentMarketContext ? currentMarketContextFactsAreEligible(facts, provenance.acquiredAt, approval.adapterId, fields)
    : approvalFactsAreEligible(facts, provenance.acquiredAt, approval.adapterId, fields))) return false;
  if (currentMarketContext && facts.finalVisualExecution?.attempts.at(-1)?.stage !== approval.decidingPass) return false;
  if (approval.adapterId === 'comicconnect' && (!completedUnopenedVisualReceipt(facts, approval.decidingPass)
    || facts.candidateImageUrls?.some(url => imageFingerprint(url) === approval.targetImageReferenceFingerprint))) return false;
  if (certificationOnly && !completedUnopenedVisualReceipt(facts, approval.decidingPass)) return false;
  if (fields.category === 'autographs' || /original art|signed item|reference/.test(fields.itemType ?? '')) return false;
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateIdentityFields')) {
    // Final-visual approvals retain no general metadata authority. The actual
    // unopened authenticator subset alone remains independently bound.
    if (visualIsFinal && (!certificationOnly || Object.keys(approval.candidateIdentityFields!).some(key => key !== 'certificationCompany'))) return false;
    const candidate = canonicalizeIdentityApprovalCandidateFields(fields.category, approval.candidateIdentityFields!, fields.itemType);
    if (candidate.conflicts.length || JSON.stringify(candidate.fields) !== JSON.stringify(approval.candidateIdentityFields)
      || !identityApprovalCandidateFieldsCompatible(fields, candidate.fields)
      || approvalTransactionFormConflict(fields, Number(candidate.fields.lotQuantity), candidate.fields.saleForm ?? candidate.fields.productForm ?? null)) return false;
  }
  if (!visualIsFinal && !identityApprovalCandidateFieldsCompatible(fields, { saleForm: facts.saleForm ?? '' })) return false;
  if (!visualIsFinal && fields.category === 'coins' && (!approval.requiredAdjudication || approval.decidingPass !== 'high_resolution_retry')
    || approval.decidingPass === 'high_resolution_retry' && !approval.requiredAdjudication) return false;
  const evidence = approval.decidingEvidence;
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)
    || Object.keys(evidence).some((key) => key === 'boxIdentityAssessment'
      ? normalizeSportsCardBoxIdentityAssessment(evidence.boxIdentityAssessment) === undefined
      : key === 'autographAssessment' ? !validAutographAssessment(evidence.autographAssessment)
      : !EVIDENCE_KEYS.includes(key as keyof VisualEvidence) || typeof evidence[key as keyof VisualEvidence] !== 'boolean')) return false;
  if (isSportsCardBoxProduct(fields.category, fields.itemType, fields.productFormat, fields.title)
    && facts.visualReviewFinalDecision !== undefined && evidence.boxIdentityAssessment !== 'same_product') return false;
  if (facts.visualReviewFinalDecision !== undefined && isSportsCardAutographVisualScope(fields.category, fields.itemType)
    && sportsCardAutographVisualStatus(evidence.autographAssessment, fields.autograph) !== 'match') return false;
  const singleCoin = fields.category === 'coins' && (!fields.itemType || fields.itemType === 'single coin');
  // Re-check the same narrow contradiction policy using signed facts only.
  // Final-v2 has no candidate metadata authority; client overlays are irrelevant.
  if (singleCoin && assessSingleCoinIdentity(fields, fields.title,
    { normalizedStructuredMetadata: approval.candidateIdentityFields }, facts.title, fields.country).conflict) return false;
  // Old scoped tokens cannot distinguish a genuine provider omission from an
  // unbound structured-only mark. Require a fresh signed presence/absence
  // attestation; all other categories/types retain their existing token policy.
  if (visualIsFinal && singleCoin && !Object.prototype.hasOwnProperty.call(approval, 'candidateMintMark')) return false;
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateMintMark') && (!visualIsFinal || !singleCoin
    || typeof approval.candidateMintMark !== 'string' || approval.candidateMintMark.length > 40
    || coinCandidateMintMark({ mintMark: approval.candidateMintMark }) !== approval.candidateMintMark)) return false;
  if (Object.prototype.hasOwnProperty.call(approval, 'candidateMintYear') && (!singleCoin || !isUsCoinMintContext(fields.country)
    || typeof approval.candidateMintYear !== 'string' || !/^\d{4}$/.test(approval.candidateMintYear)
    || !hasCandidateDObservation(approval.visualDifferences))) return false;
  // Only signed title/target/mint facts can enforce this policy on cached tokens;
  // never trust client overlays or restore general metadata authorization.
  const mint = coinMintMarkVisualAssessment(buildVisualTargetMetadata({ title: fields.title, category: fields.category,
    itemType: fields.itemType, grade: fields.grade, certificationCompany: fields.certificationCompany, itemDetails: fields }),
    { title: facts.title, ...(approval.candidateMintMark ? { mintMark: approval.candidateMintMark } : {}),
      ...(approval.candidateMintYear ? { year: approval.candidateMintYear } : {}) }, evidence, approval.visualDifferences);
  if (mint.state === 'conflict' || mint.state === 'unresolved') return false;
  if (!certificationOnly && (!visualIsFinal || currentMarketContext) && fields.category !== 'disney_pins' && (fields.gradedState === 'graded' && !gradedVisualEvidenceIsConfirmed(evidence)
    || fields.gradedState === 'raw' && (evidence.rawOrLooseVisible !== true || evidence.slabVisible === true))) return false;
  if ((!visualIsFinal || currentMarketContext || certificationOnly) && (fields.category !== 'disney_pins' && evidence.identityMatches !== true
    || fields.category === 'disney_pins' && !disneyPinsEvidenceIsExact(evidence))) return false;
  if ((!visualIsFinal || facts.visualReviewFinalDecision !== undefined)
    && conflictingVisualIdentityFields(fields.category, evidence).length) return false;
  if (facts.visualReviewFinalDecision !== undefined && facts.visualReviewFinalDecision !== 'match') return false;
  if (facts.visualReviewFinalDecision === 'match' && fields.category === 'sports_cards'
    && !certificationOnly && fields.gradedState === 'graded' && !gradedVisualEvidenceIsConfirmed(evidence)) return false;
  if (typeof approval.decidingRationale !== 'string' || approval.decidingRationale.length > 600
    || !Array.isArray(approval.visualDifferences) || approval.visualDifferences.length > 30) return false;
  return approval.visualDifferences.every((difference) => difference && typeof difference === 'object'
    && Object.keys(difference).length === 4 && ['field', 'targetObservation', 'candidateObservation', 'impact']
      .every((key) => typeof difference[key as keyof typeof difference] === 'string'
        && difference[key as keyof typeof difference].length <= (key === 'field' ? 80 : key === 'impact' ? 120 : 300))
    && (!(certificationOnly && unopenedCompanyDifference(difference)) || !hardDecidingDifference(difference, fields.category, fields))
    && (visualIsFinal && approval.adapterId !== 'comicconnect' || !hardDecidingDifference(difference, fields.category, fields, facts.title ?? '', approval.candidateMintYear)));
}

function authorityStillBound(sale: MarketSale, authority: VerifiedApproval): boolean {
  const elapsed = Date.now() - authority.verifiedAtWallMs;
  if (elapsed < 0 || elapsed > authority.remainingAgeMs) return false;
  const adapterId = authority.approval.adapterId;
  const currentMarketContext = authority.approval.purpose === 'current_market_context';
  if (currentMarketContext && (currentMarketContextHasIndependentHold(sale)
    || !currentMarketContextFactsAreEligible(authority.facts, authority.provenance.acquiredAt,
      adapterId, authority.approval.targetFields))) return false;
  const actualLot = (sale as MarketSale & { lotId?: unknown }).lotId;
  if (adapterId === 'comicconnect' && (comicConnectHasIndependentHold(sale)
    || actualLot != null && transactionIdentity({ saleId: actualLot as string }).providerRecordId !== authority.facts.sourceRecordId
    || sale.marketplace != null && sale.marketplace !== 'comicconnect'
    || sale.url !== authority.facts.canonicalUrl && comicConnectLotUrl(sale.url, false) !== authority.facts.sourceRecordId)) return false;
  const receipt = readServerNormalizationReport(sale);
  const historicalDateOnlyDowngrade = hasVerifiedHistoricSaleEconomics(sale)
    && authority.facts.evidenceDisposition === 'valuation_eligible' && sale.evidenceDisposition === 'context_only'
    && receipt?.sourceAdmission.verifiedSourceId === adapterId
    && receipt.auditRef.verifiedObservationId === authority.provenance.payloadHash
    && receipt.auditRef.verifiedCanonicalTransactionId === authority.provenance.canonicalTransactionId
    && receipt.sourceAdmission.blockerCodes.every(code => code === 'HISTORICAL_DATE');
  if (sale.sourceId !== adapterId || sale.sourceAdapter !== adapterId
    || adapterId === 'mercari_sold_comps' && sale.recency !== 'undated'
    || sale.observationId !== authority.provenance.payloadHash || sale.canonicalTransactionId !== authority.provenance.canonicalTransactionId
    || (currentMarketContext ? sale.evidenceDisposition !== 'context_only'
      : sale.evidenceDisposition !== 'valuation_eligible' && !historicalDateOnlyDowngrade)
    || sale.duplicateStatus && !['unique', 'possible_duplicate'].includes(sale.duplicateStatus)) return false;
  // Mercari rows without provider IDs use a server-owned reference minted at
  // sealing. Reconstruct the same trusted fact set during approval binding;
  // otherwise normalizedFacts strips that reference as browser-supplied and
  // incorrectly invalidates an otherwise valid signed approval.
  const observedSale = adapterId === 'comicconnect' && sale.url === authority.facts.canonicalUrl
    ? { ...sale, url: `https://${sale.url}` } : sale;
  const current = normalizedFacts(CANONICAL_ADAPTER_REGISTRY[adapterId], observedSale, {
    serverOwnedIdentity: (adapterId === 'mercari_sold_comps' || adapterId === 'sold_comps')
      && typeof sale.saleId === 'string' && sale.saleId.startsWith('server-row:'),
  });
  if (adapterId === 'comicconnect' && current.validationErrors.length) return false;
  // Compare every original signed fact unchanged except this privately verified
  // age-only destination change. This never admits history to current pricing.
  if (historicalDateOnlyDowngrade) current.evidenceDisposition = authority.facts.evidenceDisposition;
  // Reconstructed URLs are already scheme-less canonical facts. Preserve their
  // path case only when exactly bound, or parse a scheme-less successor with an
  // authority-local https prefix. Never change legacy sealing normalization.
  if (sale.url === authority.facts.canonicalUrl) current.canonicalUrl = authority.facts.canonicalUrl;
  else if (typeof sale.url === 'string' && !/^[a-z][a-z\d+.-]*:/i.test(sale.url)) current.canonicalUrl = canonicalUrl(`https://${sale.url}`);
  // Signed rationale is already bounded. clip() trims before truncation, so
  // a cut at whitespace is not idempotent on the reconstructed 300-char text.
  // Preserve only exact signed equality; changed rationale still fails below.
  if (sale.visualReviewRationale === authority.facts.visualReviewRationale) {
    current.visualReviewRationale = authority.facts.visualReviewRationale;
  }
  const structured = (sale as MarketSale & { normalizedStructuredMetadata?: unknown }).normalizedStructuredMetadata;
  if (authority.approval.candidateIdentityFields !== undefined) {
    const candidate = authority.approval.policyVersion === FINAL_VISUAL_ACCEPTANCE_POLICY
      && isCertificationOnlyUnopenedProduct(authority.approval.targetFields.itemType)
      ? unopenedCandidateCompanyFields(authority.approval.targetFields, [structured])
      : canonicalizeIdentityApprovalCandidateFields(authority.approval.targetFields.category, structured as Record<string, string>, authority.approval.targetFields.itemType);
    if (candidate.conflicts.length || JSON.stringify(candidate.fields) !== JSON.stringify(authority.approval.candidateIdentityFields)) return false;
  } else if (structured !== undefined && authority.approval.policyVersion !== FINAL_VISUAL_ACCEPTANCE_POLICY) {
    const candidate = canonicalizeIdentityApprovalCandidateFields(authority.approval.targetFields.category, structured as Record<string, string>, authority.approval.targetFields.itemType);
    if (candidate.conflicts.length || !identityApprovalCandidateFieldsCompatible(authority.approval.targetFields, candidate.fields)) return false;
  }
  // Normalization may append economic diagnostics, but cannot change signed
  // economics, visual status, form, transaction, or primary source facts.
  const { evidenceReasons: _reasons, validationErrors: _errors, ...signed } = authority.facts;
  const { evidenceReasons: _currentReasons, validationErrors: _currentErrors, ...observed } = current;
  return JSON.stringify(signed) === JSON.stringify(observed);
}
export function getVerifiedIdentityApproval(
  sale: MarketSale, target: IdentityApprovalTargetInput & { approvalTargetImageReference?: string }, imageReference?: string,
): IdentityApprovalV1 | null {
  const authority = verifiedIdentityApprovals.get(sale);
  if (!authority || authority.approval.purpose !== undefined || !authorityStillBound(sale, authority)) return null;
  const canonical = canonicalApprovalTarget(target, authority.facts.visualReviewFinalDecision !== undefined, authority.approval.adapterId === 'comicconnect');
  if (canonical.conflicts.length || sha256(canonical.serialized) !== authority.approval.targetFingerprint
    || imageFingerprint(imageReference ?? target.approvalTargetImageReference) !== authority.approval.targetImageReferenceFingerprint) return null;
  return authority.approval;
}
/** Only an already verified object can deliberately authorize its normalized successor. */
export function transferVerifiedIdentityApproval(from: MarketSale, to: MarketSale): boolean {
  const authority = verifiedIdentityApprovals.get(from);
  if (!authority || authority.approval.purpose !== undefined || !authorityStillBound(from, authority)) return false;
  // The real normalizer deliberately omits display photographs. Only its private
  // receipt for this exact signed record can carry those signed photos forward.
  // A public clone or an explicitly changed image must never gain this transfer.
  const receipt = readServerNormalizationReport(to);
  const restorePhotos = authority.approval.adapterId === 'comicconnect'
    && !hasCandidateImageReference(to as unknown as VisualSourceCandidate)
    && receipt?.sourceAdmission.verification === 'verified' && receipt.sourceAdmission.verifiedSourceId === 'comicconnect'
    && receipt.auditRef.verifiedObservationId === authority.provenance.payloadHash
    && receipt.auditRef.verifiedCanonicalTransactionId === authority.provenance.canonicalTransactionId;
  const photographed = to as MarketSale & { imageUrls?: string[] };
  const originalPhotos = photographed.imageUrls;
  if (restorePhotos) photographed.imageUrls = [...authority.facts.candidateImageUrls!];
  if (!authorityStillBound(to, authority)) {
    if (restorePhotos) {
      if (originalPhotos === undefined) delete photographed.imageUrls;
      else photographed.imageUrls = originalPhotos;
    }
    return false;
  }
  verifiedIdentityApprovals.set(to, authority);
  return true;
}

/** Private verified context authority, independently bound to the actual target and image. */
export function getVerifiedCurrentMarketContextApproval(
  sale: MarketSale, target: IdentityApprovalTargetInput & { approvalTargetImageReference?: string }, imageReference?: string,
): IdentityApprovalV1 | null {
  const authority = verifiedIdentityApprovals.get(sale);
  if (!authority || authority.approval.purpose !== 'current_market_context' || !authorityStillBound(sale, authority)) return null;
  const canonical = canonicalApprovalTarget(target, authority.facts.visualReviewFinalDecision !== undefined);
  if (canonical.conflicts.length || sha256(canonical.serialized) !== authority.approval.targetFingerprint
    || imageFingerprint(imageReference ?? target.approvalTargetImageReference) !== authority.approval.targetImageReferenceFingerprint) return null;
  return authority.approval;
}

/** Deliberate normalized-successor transfer; never grants completed-sale authority. */
export function transferVerifiedCurrentMarketContextApproval(from: MarketSale, to: MarketSale): boolean {
  const authority = verifiedIdentityApprovals.get(from);
  if (!authority || authority.approval.purpose !== 'current_market_context'
    || !authorityStillBound(from, authority) || !authorityStillBound(to, authority)) return false;
  verifiedIdentityApprovals.set(to, authority);
  return true;
}

/** Null dates are admitted only by private, still-bound final identity authority. */
export function hasVerifiedMercariUndatedSale(
  sale: MarketSale, target?: IdentityApprovalTargetInput & { approvalTargetImageReference?: string }, imageReference?: string,
): boolean {
  const authority = verifiedIdentityApprovals.get(sale);
  if (authority) {
    return Boolean(authority.approval.adapterId === 'mercari_sold_comps'
      && authority.facts.originMarketplace === 'mercari' && authority.facts.date === null
      && authority.facts.saleDatePolicy === MERCARI_UNDATED_SALE_POLICY
      && sale.date === null && sale.recency === 'undated' && authorityStillBound(sale, authority)
      && (!target || getVerifiedIdentityApproval(sale, target, imageReference)));
  }
  // Signed-item Autographs intentionally have no identity-approval object.
  // Their exception still requires a valid server signature and canonical
  // facts; browser labels alone never satisfy this branch. Collection/lot
  // targets remain outside this policy and therefore cannot use it.
  const category = String(target?.category ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const itemType = String(target?.itemType ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (category !== 'autographs' || itemType !== 'signed_item') return false;
  const receipt = readServerNormalizationReport(sale);
  if (receipt?.sourceAdmission.verification === 'verified'
    && receipt.sourceAdmission.verifiedSourceId === 'mercari_sold_comps'
    && receipt.sourceAdmission.verifiedSourceDisposition === 'valuation_eligible'
    && receipt.sourceAdmission.normalizationEligible === true
    && Boolean(receipt.auditRef.verifiedObservationId)) {
    return sale.sourceId === 'mercari_sold_comps' && sale.sourceAdapter === 'mercari_sold_comps'
      && sale.originMarketplace === 'mercari' && sale.date === null && sale.recency === 'undated'
      && sale.saleDatePolicy === MERCARI_UNDATED_SALE_POLICY && sale.saleStatus === 'completed'
      && sale.priceBasis === 'sold' && sale.visualRequirement === 'not_required'
      && sale.visualReviewStatus === 'not_reviewed' && sale.evidenceDisposition === 'valuation_eligible'
      && typeof sale.price === 'number' && Number.isFinite(sale.price) && sale.price > 0;
  }
  const verified = verifyCanonicalObservation(sale);
  const verifiedSale = verified.sale;
  return verified.verified && verifiedSale.sourceId === 'mercari_sold_comps'
    && verifiedSale.sourceAdapter === 'mercari_sold_comps' && verifiedSale.originMarketplace === 'mercari'
    && verifiedSale.date === null && verifiedSale.recency === 'undated'
    && verifiedSale.saleDatePolicy === MERCARI_UNDATED_SALE_POLICY
    && verifiedSale.saleStatus === 'completed' && verifiedSale.priceBasis === 'sold'
    && typeof verifiedSale.price === 'number' && Number.isFinite(verifiedSale.price) && verifiedSale.price > 0
    && verifiedSale.visualRequirement === 'not_required' && verifiedSale.visualReviewStatus === 'not_reviewed'
    && verifiedSale.evidenceDisposition === 'valuation_eligible';
}

function asMarketSale(facts: CanonicalObservationFacts, provenance: CanonicalObservationProvenance): MarketSale {
  const reasons = [...facts.evidenceReasons, ...facts.validationErrors];
  const recency = facts.date ? (Date.now() - Date.parse(facts.date) <= 365 * 86_400_000 ? 'recent' : 'historical') : 'undated';
  return {
    title: facts.title,
    price: facts.price,
    currency: facts.currency,
    date: facts.date,
    ...(facts.saleDatePolicy ? { saleDatePolicy: facts.saleDatePolicy } : {}),
    ...(facts.pcgsIdentityScope ? { pcgsIdentityScope: facts.pcgsIdentityScope } : {}),
    marketplace: facts.originMarketplace,
    originMarketplace: facts.originMarketplace,
    sourceId: provenance.adapterId,
    sourceAdapter: provenance.adapterId,
    ...(facts.sourceEndpoint ? { sourceEndpoint: facts.sourceEndpoint } : {}),
    ...(facts.listingType ? { listingType: facts.listingType } : {}),
    sourceLabel: CANONICAL_ADAPTER_REGISTRY[provenance.adapterId].label,
    saleId: facts.sourceRecordId,
    url: facts.canonicalUrl,
    recency,
    saleStatus: facts.saleStatus,
    completedStatusBasis: facts.completedStatusBasis,
    priceBasis: facts.priceBasis,
    visualRequirement: facts.visualRequirement,
    visualReviewStatus: facts.visualReviewStatus,
    ...(facts.visualReviewFinalDecision !== undefined ? { visualReviewFinalDecision: facts.visualReviewFinalDecision } : {}),
    ...(facts.visualExecutionState === 'completed' ? { visualExecutionState: 'completed' as const } : {}),
    ...(facts.visualExecutionState === 'completed' ? {
      visualExecution: {
        version: 1, state: 'completed', reasonCode: 'canonical_provenance', selectedForReview: true, hardExclusion: false,
        identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
      },
    } : {}),
    ...(facts.finalVisualExecution ? { visualExecution: immutableCopy(facts.finalVisualExecution) } : {}),
    ...(facts.candidateImageUrls ? { imageUrls: [...facts.candidateImageUrls] } : {}),
    visualReviewRationale: facts.visualReviewRationale,
    evidenceDisposition: facts.evidenceDisposition,
    evidenceReasons: reasons,
    buyerPremium: facts.buyerPremium,
    shipping: facts.shipping,
    tax: facts.tax,
    saleForm: facts.saleForm,
    lotQuantity: facts.lotQuantity,
    observationId: provenance.payloadHash,
    canonicalTransactionId: provenance.canonicalTransactionId,
    duplicateStatus: 'unique',
    provenanceToken: null,
    provenance: provenance,
  };
}

/** Issues a short-lived reference for one server-normalized marketplace row. */
export function sealCanonicalObservation(
  adapterId: AdapterId,
  sale: MarketSale,
  options?: { query?: string | null; acquiredAt?: Date; signingKey?: string; visualRequirement?: VisualRequirement; saleForm?: string | null; lotQuantity?: number | null; identityApproval?: ServerFinalIdentityApproval | null; serverOwnedIdentity?: boolean },
): SealedMarketObservation {
  const adapter = CANONICAL_ADAPTER_REGISTRY[adapterId];
  const serverOwnedReference = options?.serverOwnedIdentity && !hasMeaningfulTransactionIdentity(sale)
    ? deriveServerOwnedRowReference(adapterId, sale) : null;
  const facts = normalizedFacts(adapter, serverOwnedReference ? { ...sale, saleId: serverOwnedReference } : sale, options);
  const canonicalTransactionId = facts.canonicalUrl
    ? `url:${facts.canonicalUrl}`
    : facts.sourceRecordId
      ? `record:${adapterId}:${normalizeKey(facts.sourceRecordId)}`
      : null;
  const mint = options?.identityApproval && typeof options.identityApproval === 'object'
    ? mintedIdentityApprovals.get(options.identityApproval) : undefined;
  const acquiredAt = (options?.acquiredAt ?? (mint ? new Date(mint.approval.acquiredAt) : new Date())).toISOString();
  const structured = (sale as MarketSale & { normalizedStructuredMetadata?: unknown }).normalizedStructuredMetadata;
  const currentCandidate = mint?.approval.candidateIdentityFields !== undefined && structured !== undefined
    ? mint.approval.policyVersion === FINAL_VISUAL_ACCEPTANCE_POLICY && isCertificationOnlyUnopenedProduct(mint.approval.targetFields.itemType)
      ? unopenedCandidateCompanyFields(mint.approval.targetFields, [structured, sale])
      : canonicalizeIdentityApprovalCandidateFields(mint.approval.targetFields.category, structured as Record<string, string>, mint.approval.targetFields.itemType) : undefined;
  const candidateStillBound = !currentCandidate || currentCandidate.conflicts.length === 0
    && JSON.stringify(currentCandidate.fields) === JSON.stringify(mint?.approval.candidateIdentityFields);
  const mintStillBound = !mint || mint.approval.policyVersion !== FINAL_VISUAL_ACCEPTANCE_POLICY
    || mint.approval.targetFields.category !== 'coins' || mint.approval.targetFields.itemType && mint.approval.targetFields.itemType !== 'single coin'
    || coinCandidateMintMark(sale as any) === mint.approval.candidateMintMark;
  const mintYearStillBound = !mint?.approval.candidateMintYear || coinCandidateMintYear(sale as any) === mint.approval.candidateMintYear;
  const identityApproval = mint && adapterId === mint.approval.adapterId && mint.sale === sale
    && (adapterId !== 'comicconnect' || sale.sourceId === adapterId && sale.sourceAdapter === adapterId && !comicConnectHasIndependentHold(sale))
    && mint.approval.acquiredAt === acquiredAt && sourceFactsHash(facts) === mint.approval.sourceFactsHash
    && candidateStillBound && mintStillBound && mintYearStillBound && canonicalTransactionId === mint.approval.canonicalTransactionId ? mint.approval : undefined;
  const provenance: CanonicalObservationProvenance = {
    version: CANONICAL_OBSERVATION_VERSION,
    policyVersion: CANONICAL_OBSERVATION_POLICY_VERSION,
    adapterId,
    adapterVersion: adapter.version,
    originMarketplace: facts.originMarketplace,
    acquiredAt,
    queryFingerprint: sha256(clip(options?.query, 600) ?? ''),
    payloadHash: sha256(JSON.stringify(identityApproval ? { adapterId, facts, acquiredAt, identityApproval } : { adapterId, facts, acquiredAt })),
    canonicalTransactionId,
  };
  const payload: SignedObservationPayload = { version: CANONICAL_OBSERVATION_VERSION, provenance, facts };
  if (identityApproval) payload.identityApproval = identityApproval;
  const signingKey = resolveSigningKey(options?.signingKey);
  const transport = identityApproval ? { identityApproval } : {};
  if (!signingKey) return { provenanceToken: null, provenance, validationErrors: facts.validationErrors, ...transport };
  const encoded = toBase64Url(JSON.stringify(payload));
  return { provenanceToken: `${encoded}.${tokenSignature(encoded, signingKey)}`, provenance, validationErrors: facts.validationErrors, ...transport };
}

/**
 * Verifies a client-carried observation reference. On failure, returns a context
 * row suitable for the ledger but never a trusted market sale.
 */
export function verifyCanonicalObservation(
  candidate: MarketSale,
  options?: { now?: Date; signingKey?: string; maxAgeMs?: number },
): VerifiedMarketObservation {
  const fallback = (): MarketSale => ({
    title: clip(candidate.title, 600),
    price: normalizePrice(candidate.price),
    currency: normalizeCurrency(candidate.currency),
    date: normalizeDate(candidate.date),
    marketplace: clip(candidate.marketplace, 160),
    sourceId: null,
    sourceLabel: 'Unverified client observation',
    saleId: clip(candidate.saleId, 240),
    url: canonicalUrl(candidate.url),
    saleStatus: 'unknown',
    completedStatusBasis: null,
    priceBasis: 'unknown',
    visualRequirement: 'not_required',
    visualReviewStatus: 'not_reviewed',
    visualReviewRationale: null,
    evidenceDisposition: 'context_only',
    evidenceReasons: ['server provenance reference is absent or invalid; retained as context only'],
    duplicateStatus: 'unique',
    provenanceToken: null,
    provenance: null,
  });
  const token = clip(candidate.provenanceToken, 16_000);
  const key = resolveSigningKey(options?.signingKey);
  if (!token || !key) return { verified: false, sale: fallback(), reasons: ['server provenance reference is absent or signing is unavailable'] };
  const [encoded, signature, ...rest] = token.split('.');
  if (!encoded || !signature || rest.length || !signatureMatches(tokenSignature(encoded, key), signature)) {
    return { verified: false, sale: fallback(), reasons: ['server provenance signature is invalid'] };
  }
  const rawPayload = fromBase64Url(encoded);
  if (!rawPayload) return { verified: false, sale: fallback(), reasons: ['server provenance payload is unreadable'] };
  let payload: SignedObservationPayload | null = null;
  try { payload = JSON.parse(rawPayload) as SignedObservationPayload; } catch { /* fall through */ }
  if (!payload || payload.version !== CANONICAL_OBSERVATION_VERSION || !payload.provenance || !payload.facts) {
    return { verified: false, sale: fallback(), reasons: ['server provenance payload does not match the active observation contract'] };
  }
  if (payload.provenance.version !== CANONICAL_OBSERVATION_VERSION || payload.provenance.policyVersion !== CANONICAL_OBSERVATION_POLICY_VERSION
    || !Array.isArray(payload.facts.evidenceReasons) || !Array.isArray(payload.facts.validationErrors)) {
    return { verified: false, sale: fallback(), reasons: ['server provenance facts or policy are malformed'] };
  }
  const adapter = CANONICAL_ADAPTER_REGISTRY[payload.provenance.adapterId];
  if (!Object.prototype.hasOwnProperty.call(CANONICAL_ADAPTER_REGISTRY, payload.provenance.adapterId)
    || !adapter || payload.provenance.adapterVersion !== adapter.version) {
    return { verified: false, sale: fallback(), reasons: ['server provenance adapter is unsupported or out of policy'] };
  }
  const timestamp = Date.parse(payload.provenance.acquiredAt);
  const now = options?.now ?? new Date();
  if (!Number.isFinite(timestamp) || timestamp > now.getTime() || now.getTime() - timestamp > (options?.maxAgeMs ?? OBSERVATION_TOKEN_MAX_AGE_MS)) {
    return { verified: false, sale: fallback(), reasons: ['server provenance reference has expired or has an invalid acquisition time'] };
  }
  const hasApproval = Object.prototype.hasOwnProperty.call(payload, 'identityApproval');
  const hashInput = { adapterId: payload.provenance.adapterId, facts: payload.facts, acquiredAt: payload.provenance.acquiredAt };
  const expectedHash = sha256(JSON.stringify(hasApproval ? { ...hashInput, identityApproval: payload.identityApproval } : hashInput));
  if (payload.provenance.payloadHash !== expectedHash) {
    return { verified: false, sale: fallback(), reasons: ['server provenance payload hash is invalid'] };
  }
  let approvalValid = !hasApproval;
  if (hasApproval) {
    try { approvalValid = validApproval(payload.identityApproval!, payload.facts, payload.provenance); }
    catch { approvalValid = false; }
  }
  if (!approvalValid) {
    return { verified: false, sale: fallback(), reasons: ['server identity approval contract or binding is invalid'] };
  }
  const sale = asMarketSale(payload.facts, payload.provenance);
  if (hasApproval) {
    const authority: VerifiedApproval = immutableCopy({ facts: payload.facts, provenance: payload.provenance, approval: payload.identityApproval!,
      verifiedAtWallMs: Date.now(), remainingAgeMs: OBSERVATION_TOKEN_MAX_AGE_MS - (now.getTime() - timestamp) });
    Object.assign(sale, { identityApproval: authority.approval, visualEvidence: authority.approval.decidingEvidence,
      ...(authority.approval.candidateIdentityFields !== undefined ? { normalizedStructuredMetadata: authority.approval.candidateIdentityFields } : {}) });
    verifiedIdentityApprovals.set(sale, authority);
  }
  return { verified: true, sale, provenance: payload.provenance, reasons: payload.facts.validationErrors };
}

/** Adds sealed provenance fields to a server-generated source result without discarding its display fields. */
export function attachCanonicalProvenance<T extends MarketSale>(
  adapterId: AdapterId,
  sales: T[],
  options?: { query?: string | null; acquiredAt?: Date; signingKey?: string; visualRequirement?: VisualRequirement; saleForm?: string | null; serverOwnedIdentity?: boolean },
): Array<T & { provenanceToken: string | null; provenance: CanonicalObservationProvenance | null; validationErrors: string[] }> {
  return sales.map((sale) => {
    const sealed = sealCanonicalObservation(adapterId, sale, options);
    return { ...sale, provenanceToken: sealed.provenanceToken, provenance: sealed.provenance, validationErrors: sealed.validationErrors };
  });
}
