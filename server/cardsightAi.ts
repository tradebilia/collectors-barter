import { dedupeCardsightProviderRows } from '../shared/testAiSourceDisplay';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { assessCardsightPokemonIdentity, assessCardsightPokemonDetail, assessCardsightPokemonCatalogSiblings, cardsightPokemonYear, selectCardsightPokemonPartition } from './cardsightPokemonIdentity';
import { cardsightGradingCompanyIdentity, cardsightGradingCompaniesMatch } from './cardsightGradingCompany';
import { meaningfulMetadataText } from '../shared/testAiMetadataValues';
import { pokemonOrdinaryFinish } from '../shared/testAiPokemonSemanticIdentity';

export type CardsightLookupInput = {
  title: string;
  category: string;
  grade?: string | null;
  condition?: string | null;
  certificationCompany?: string | null;
  itemDetails?: string | null;
};

type JsonRecord = Record<string, unknown>;
type LookupStatus = 'success' | 'partial' | 'review_required' | 'not_found' | 'error';
type ApiResult = { status: number; payload: JsonRecord | null; error: string | null };

type CardsightIdentity = {
  subject: string;
  setName: string;
  cardNumber: string;
  year: string;
  manufacturer: string;
  variant: string;
};

const API_BASE = 'https://api.cardsight.ai/v1';
const CATALOG_LIMIT = 5;
const PRICING_LIMIT = 500;
const MARKETPLACE_LIMIT = 500;
const PRICING_PERIOD = '90d' as const;
const PRICING_PERIODS = 12;
const PRICING_TIMESERIES_INTERVAL = 'monthly' as const;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}

function asRecords(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord).filter((entry) => Object.keys(entry).length > 0) : [];
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function normalize(value: unknown): string {
  return text(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeCardNumber(value: unknown): string {
  const firstPart = text(value).replace(/^#/, '').trim().split('/')[0] ?? '';
  const normalized = normalize(firstPart);
  return /^\d+$/.test(normalized) ? String(Number(normalized)) : normalized;
}

function normalizeGrade(value: unknown): string {
  const withoutGradeWords = text(value).toLowerCase().replace(/\b(grade|gem|mint|near)\b/g, '').trim();
  if (/^\d+(?:\.\d+)?$/.test(withoutGradeWords)) return String(Number(withoutGradeWords));
  return normalize(withoutGradeWords).replace(/\s+/g, '');
}

function cardsightCurrency(value: unknown): { currency: string; currencyBasis: 'provider_reported' | 'provider_usd_default' } {
  const reported = text(value).toUpperCase();
  return reported
    ? { currency: reported, currencyBasis: 'provider_reported' }
    : { currency: 'USD', currencyBasis: 'provider_usd_default' };
}

function parseDetails(itemDetails: string | null | undefined): JsonRecord {
  if (!itemDetails?.trim()) return {};
  try { return asRecord(JSON.parse(itemDetails)); } catch { return {}; }
}

function firstText(details: JsonRecord, keys: string[]): string {
  for (const key of keys) {
    const value = text(details[key]);
    if (value) return value;
  }
  return '';
}

function firstYear(details: JsonRecord): string {
  const value = firstText(details, ['year', 'releaseYear', 'cardYear']);
  return /^\d{4}$/.test(value) ? value : '';
}

function firstPokemonYear(details: JsonRecord): string {
  for (const key of ['year', 'releaseYear', 'cardYear', 'yearManufactured', 'yearOfManufacture', 'Year Manufactured']) {
    const value = details[key];
    if (value === undefined || value === null || typeof value === 'string' && !value.trim()) continue;
    // Validate the original scalar, never a stringified array/object or a
    // later alias that masks the first meaningful malformed declaration.
    return cardsightPokemonYear(value);
  }
  return '';
}

function normalizedReleaseYear(value: unknown): string {
  return text(value).match(/^\d{4}/)?.[0] ?? '';
}

function isCardCategory(category: string): boolean {
  const normalized = normalize(category).replace(/ /g, '_');
  return normalized === 'sports_cards' || normalized === 'pokemon';
}

function cardsightPokemonReleaseName(setName: string): string {
  const normalized = normalize(setName);
  // Tradebilia inventory sometimes stores the printing descriptor as the set
  // (for example "Shadowless"), while Cardsight catalogs it as a Base release
  // plus a named parallel. Keep the parallel separate so the catalog identity
  // can resolve without accidentally treating a Base card as Shadowless.
  if (/^(shadowless|unlimited|1st edition|first edition|red cheeks)$/.test(normalized)) return 'Base';
  return setName;
}

function cardsightSportsReleaseName(setName: string): string {
  // Tradebilia commonly stores sports-card identity as “1989 Upper Deck”,
  // while Cardsight catalogs the year separately and expects releaseName to be
  // “Upper Deck”. Keep the year in the separate year filter below.
  return setName.replace(/^\s*\d{4}\s+/, '').trim();
}

function pokemonParallelDeclarations(details: JsonRecord): string[] {
  // Card Type/mechanic is a different identity dimension, not a provider parallel.
  // Keep every declared printing/edition/finish so an earlier generic field cannot
  // mask either a real variant or a conflicting later observation.
  return ['variant', 'parallel', 'parallelVariation', 'printing', 'edition', 'editionEra', 'finish', 'finishVariant']
    .map(key => text(details[key])).filter(value => value && !/^(other|regular|unknown|n a|not applicable|none|not specified)$/.test(normalize(value)));
}

function identityFromInput(input: CardsightLookupInput): CardsightIdentity {
  const details = parseDetails(input.itemDetails);
  const isPokemon = normalize(input.category).replace(/ /g, '_') === 'pokemon';
  const subject = firstText(details, isPokemon
    ? ['cardName', 'pokemonName', 'character', 'characterName', 'name', 'subject']
    : ['player', 'athlete', 'subject', 'cardName', 'name']);
  const rawSetName = firstText(details, ['setName', 'cardSet', 'set', 'series', 'productName', 'releaseName']);
  return {
    subject,
    setName: isPokemon ? cardsightPokemonReleaseName(rawSetName) : cardsightSportsReleaseName(rawSetName),
    cardNumber: firstText(details, ['cardNumber', 'cardNo', 'number']),
    year: isPokemon ? firstPokemonYear(details) : firstYear(details),
    manufacturer: firstText(details, ['manufacturer', 'brand']),
    variant: isPokemon ? pokemonParallelDeclarations(details)[0] ?? ''
      : firstText(details, ['cardType', 'mechanic', 'variant', 'parallel', 'parallelVariation', 'printing', 'edition', 'editionEra', 'finish', 'finishVariant']),
  };
}

export function getCardsightApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.CARDSIGHT_API_KEY?.trim() || null;
}

/** Builds one bounded exact-identity catalog request; it never performs image identification automatically. */
export function buildCardsightCatalogQuery(input: CardsightLookupInput, options: { includeYear?: boolean } = {}) {
  const identity = identityFromInput(input);
  const params = new URLSearchParams({ take: String(CATALOG_LIMIT) });
  if (identity.subject) params.set('name', identity.subject);
  if (identity.cardNumber) params.set('number', identity.cardNumber.replace(/^#/, '').split('/')[0] ?? identity.cardNumber);
  // Cardsight.ai uses both release and set names. A listing’s “set” commonly maps
  // to a provider release (for example Pokémon Base Set → release Base), so do not
  // over-constrain the request to only one hierarchy level before candidate review.
  const isPokemon = normalize(input.category).replace(/ /g, '_') === 'pokemon';
  if (!isPokemon && identity.setName) params.set('releaseName', identity.setName);
  if (options.includeYear !== false && identity.year) params.set('year', identity.year);
  if (!isPokemon && identity.manufacturer) params.set('manufacturer', identity.manufacturer);
  return { identity, categorySupported: isCardCategory(input.category), path: `/catalog/cards?${params.toString()}`, catalogLimit: CATALOG_LIMIT };
}

export type CardsightCatalogCandidate = { card: JsonRecord; score: number; exactIdentity: boolean; matched: string[]; failingDimensions?: string[] };

export function rankCardsightCatalogCandidates(input: CardsightLookupInput, cards: JsonRecord[]): CardsightCatalogCandidate[] {
  if (normalize(input.category) === 'pokemon') {
    return cards.map(card => {
      const assessment = assessCardsightPokemonIdentity(input, card);
      return { card, ...assessment, score: assessment.matched.reduce((score, dimension) => score + ({ subject: 8, mechanic: 4, set: 7, 'card number': 8, year: 3 }[dimension] ?? 1), 0) };
    }).sort((left, right) => right.score - left.score);
  }
  const identity = identityFromInput(input);
  const subject = normalize(identity.subject);
  const setName = normalize(identity.setName);
  const cardNumber = normalizeCardNumber(identity.cardNumber);
  const year = identity.year;
  return cards.map((card) => {
    const matched: string[] = [];
    const cardSubject = normalize(card.name);
    const cardSetNames = [card.setName, card.releaseName].map(normalize).filter(Boolean);
    const cardNumberValue = normalizeCardNumber(card.number);
    const nameMatch = Boolean(subject && cardSubject && subject === cardSubject);
    const setMatch = Boolean(setName && cardSetNames.some((cardSet) => setName === cardSet || setName.includes(cardSet) || cardSet.includes(setName)));
    const numberMatch = Boolean(cardNumber && cardNumberValue && cardNumber === cardNumberValue);
    const yearMatch = Boolean(year && normalizedReleaseYear(card.releaseYear) === normalizedReleaseYear(year));
    let score = 0;
    if (nameMatch) { score += 8; matched.push('subject'); }
    if (setMatch) { score += 7; matched.push('set'); }
    if (numberMatch) { score += 8; matched.push('card number'); }
    if (yearMatch) { score += 3; matched.push('year'); }
    const exactIdentity = Boolean(nameMatch && (cardNumber ? numberMatch : setMatch) && (setName ? setMatch : true) && (!year || yearMatch));
    return { card, score, exactIdentity, matched };
  }).sort((left, right) => right.score - left.score);
}

export function selectCardsightParallel(detail: JsonRecord, variant: string): { id: string | null; name: string | null; status: 'base' | 'exact' | 'review_required' } {
  if (!variant.trim()) return { id: null, name: null, status: 'base' };
  const expected = normalize(variant);
  const candidate = asRecords(detail.parallels).find((parallel) => {
    const name = normalize(parallel.name);
    return Boolean(name && (name === expected || name.includes(expected) || expected.includes(name)));
  });
  const id = text(candidate?.id);
  return id ? { id, name: text(candidate?.name) || null, status: 'exact' } : { id: null, name: null, status: 'review_required' };
}


function extractProviderMessages(payload: JsonRecord | null): string[] {
  return asRecords(payload?.messages).map((message) => text(message.message || message.detail || message.code)).filter(Boolean);
}

async function apiGet(path: string, apiKey: string): Promise<ApiResult> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: 'application/json', 'X-API-Key': apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    const raw = await response.text();
    let payload: JsonRecord | null = null;
    try { payload = asRecord(JSON.parse(raw)); } catch { payload = null; }
    const providerMessage = text(payload?.message ?? payload?.error ?? raw.slice(0, 240));
    return { status: response.status, payload, error: response.ok ? null : providerMessage || `Cardsight.ai returned HTTP ${response.status}.` };
  } catch (error) {
    return { status: 0, payload: null, error: error instanceof Error ? error.message : 'Cardsight.ai request failed.' };
  }
}

function recency(date: string): 'recent' | 'historical' | 'undated' {
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp)) return 'undated';
  const days = Math.floor((Date.now() - timestamp) / 86_400_000);
  return days >= 0 && days <= 365 ? 'recent' : 'historical';
}

function matchingGradeCompanyGroups(groups: JsonRecord[], targetCompany: unknown, targetGrade: string): Array<{ company: string; companyIdentity: string | null; grade: string; gradeId: string | null; records: JsonRecord[] }> {
  const company = cardsightGradingCompanyIdentity(targetCompany);
  const grade = normalizeGrade(targetGrade);
  if (!company || !grade) return [];
  return groups.flatMap((group) => {
    if (!cardsightGradingCompaniesMatch(group.company_name, targetCompany)) return [];
    return asRecords(group.grades).flatMap((gradeGroup) => normalizeGrade(gradeGroup.grade_value) === grade
      ? [{ company: text(group.company_name), companyIdentity: cardsightGradingCompanyIdentity(group.company_name), grade: text(gradeGroup.grade_value), gradeId: text(gradeGroup.grade_id) || null, records: asRecords(gradeGroup.records) }]
      : []);
  });
}

export function cardsightGradeIdForTarget(
  payload: JsonRecord | null,
  input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>,
): string | null {
  const targetCompany = input.certificationCompany;
  const targetGrade = text(input.grade);
  return matchingGradeCompanyGroups(asRecords(payload?.graded), targetCompany, targetGrade)[0]?.gradeId ?? null;
}

export function buildCardsightPricingParams(parallelId: string | null, gradeId?: string | null): URLSearchParams {
  const params = new URLSearchParams({ period: PRICING_PERIOD, listing_type: 'both', limit: String(PRICING_LIMIT) });
  params.set('parallel_id', parallelId ?? 'null');
  if (gradeId) params.set('grade_id', gradeId);
  return params;
}

export function buildCardsightMarketplaceParams(parallelId: string | null, gradeId?: string | null): URLSearchParams {
  const params = new URLSearchParams({ listing_type: 'both', limit: String(MARKETPLACE_LIMIT) });
  params.set('parallel_id', parallelId ?? 'null');
  if (gradeId) params.set('grade_id', gradeId);
  return params;
}

function cardsightRawListingGrade(record: JsonRecord): { company: string; companyIdentity: string | null; grade: string } {
  const companyValue = record.certification_company ?? record.certificationCompany ?? record.grading_company ?? record.gradingCompany ?? record.grader ?? record.company;
  const company = text(companyValue);
  const explicitGrade = text(record.grade ?? record.grade_value ?? record.gradeValue);
  const title = text(record.title);
  // Title fallback is a bounded company-prefix reader, not a general prose
  // canonicalizer. Longest complete brands retain the provider's original text.
  const titleCompany = !company && typeof record.title === 'string' && record.title.length <= 4096
    ? title.match(/\b(Professional\s+Sports\s+Authenticator(?:\s*\/\s*DNA)?(?:\s*\(\s*PSA(?:\s*\/\s*DNA)?\s*\))?|CGC\s+Cards|TAG\s+Grading|PSA(?:\s*\/\s*DNA|\s+DNA)?|BGS|BVG|BCCG|SGC|CGC|TAG|ISA)(?!\w)/i)
    : null;
  const before = titleCompany ? title.slice(Math.max(0, titleCompany.index! - 64), titleCompany.index) : '';
  const after = titleCompany ? title.slice(titleCompany.index! + titleCompany[0].length) : '';
  const unsafeTitleCompany = /\b(?:not|no|without|fake|style|replica|imitation|possibly|maybe|uncertain)\b[^.!?;]{0,48}$/i.test(before)
    || /\b(?:like|reference(?:\s+to)?|similar\s+to|compared\s+(?:to|with)|inspired\s+by)\s*$/i.test(before)
    || /[([{]\s*$/.test(before)
    || /^\s*(?:[?\])}(]|[- ]style\b)/i.test(after)
    || /^\s*\d+(?:\.\d+)?\s+(?:maybe|possibly|uncertain)\b/i.test(after)
    // A longer unsupported brand (CGC Comics, TAG TEAM, etc.) is not the
    // short physical grader. Keep existing designation/autograph grade owners.
    || /^\s+[a-z]/i.test(after) && !/^\s+(?:GEM\s+MT|GEM\s+MINT|MINT|NM[- ]MT|EX[- ]MT|Pristine|autograph)\b/i.test(after);
  const recognizedCompany = company || (titleCompany && !unsafeTitleCompany ? titleCompany[1] : '');
  const companyIdentity = cardsightGradingCompanyIdentity(company ? companyValue : recognizedCompany);
  const literalCompany = recognizedCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A verified expanded PSA label may end in its balanced abbreviation wrapper;
  // the existing word boundary otherwise cannot match after that closing ')'.
  const companyEnd = companyIdentity === 'PSA' && /\(\s*PSA\s*\)$/i.test(recognizedCompany) ? '(?!\\w)' : '\\b';
  const grade = explicitGrade || (companyIdentity
    ? title.match(new RegExp(`\\b${literalCompany}${companyEnd}(?:\\s+(?:GEM\\s+MT|GEM\\s+MINT|MINT|NM[- ]MT|EX[- ]MT))?\\s*(\\d+(?:\\.\\d+)?)\\b`, 'i'))?.[1] ?? ''
    : '');
  return { company: recognizedCompany, companyIdentity, grade };
}

/** All already-captured partitions, including held image-review candidates.
 * This does not broaden provider acquisition or authorize other-grade sales. */
export function flattenCardsightCapturedPricing(payload: JsonRecord | null, input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>,
  options: { preserveOriginalGrading?: boolean } = {}) {
  const targetCompany = text(input.certificationCompany);
  const targetGrade = text(input.grade);
  const targetIsGraded = Boolean(targetCompany && targetGrade);
  const groups = [
    ...asRecords(payload?.graded).flatMap((group) => asRecords(group.grades).map((gradeGroup) => ({
      company: text(group.company_name), companyIdentity: cardsightGradingCompanyIdentity(group.company_name), grade: text(gradeGroup.grade_value), gradeId: text(gradeGroup.grade_id) || null,
      records: asRecords(gradeGroup.records),
    }))),
    { company: '', companyIdentity: null, grade: '', gradeId: null, records: asRecords(asRecord(payload?.raw).records) },
  ];
  return groups.flatMap(({ company, companyIdentity, grade, gradeId, records }) => records.map((record) => {
    const partition = company || grade
      ? (targetIsGraded && cardsightGradingCompaniesMatch(companyIdentity, input.certificationCompany) && normalizeGrade(grade) === normalizeGrade(targetGrade) ? 'exact' as const : 'other_grade' as const)
      : 'raw' as const;
    const selectedPartition = targetIsGraded ? partition === 'exact' : partition === 'raw';
    const contextOnlyReason = selectedPartition ? null
      : 'Cardsight.ai returned this pricing record outside the selected grading-company/grade partition; retained for image review only, not completed-sale valuation.';
    const listingType = text(record.listing_type).toLowerCase();
    const isCompletedAuction = listingType === 'auction';
    const date = text(record.date) || null;
    const money = cardsightCurrency(record.currency);
    return {
      ...record,
      // Discovery-only: section projection must not erase independent row facts.
      ...(options.preserveOriginalGrading ? { structuredMetadata: [record.structuredMetadata,
        Object.fromEntries(['grade', 'certificationCompany'].filter(key => record[key] !== undefined)
          .map(key => [key, record[key]]))].filter(value => value !== undefined) } : {}),
      saleId: text(record.saleId ?? record.sale_id) || null,
      sourceId: 'cardsight_ai',
      sourceEndpoint: 'pricing' as const,
      provider: 'Cardsight.ai',
      marketplace: text(record.source) || null,
      title: text(record.title) || 'Untitled Cardsight.ai record',
      price: Number.isFinite(Number(record.price)) ? Number(record.price) : null,
      currency: money.currency,
      currencyBasis: money.currencyBasis,
      date,
      recency: recency(date ?? ''),
      saleStatus: isCompletedAuction ? 'completed' as const : 'active' as const,
      completed: isCompletedAuction,
      listingType: listingType || null,
      url: text(record.url) || null,
      imageUrl: text(record.image_url) || null,
      parallelId: text(record.parallel_id) || null,
      parallelName: text(record.parallel_name) || null,
      certificationCompany: company || null,
      grade: grade || null,
      gradeId,
      cardsightGradePartition: partition,
      contextOnlyReason,
      marketUseHoldReasons: contextOnlyReason ? [contextOnlyReason] : [],
      ...(!selectedPartition ? { valuationEligible: false } : {}),
      priceSemantics: isCompletedAuction
        ? 'Completed auction price reported by Cardsight.ai as the amount buyers actually paid; treated as a realized transaction amount and still subject to Tradebilia identity, grade, date, duplicate, currency, financial, and visual gates.'
        : 'Fixed / Buy It Now price (ask side); context only and never a deterministic valuation input.',
      buyerPremium: isCompletedAuction ? 'included' as const : 'unknown' as const,
      priceBasis: isCompletedAuction ? 'realized' as const : 'unknown' as const,
    };
  }));
}

/** Preserve the existing selected partition as the sales channel. */
export function flattenCardsightPricing(payload: JsonRecord | null, input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>) {
  const partition = text(input.certificationCompany) && text(input.grade) ? 'exact' : 'raw';
  return flattenCardsightCapturedPricing(payload, input).filter((record) => record.cardsightGradePartition === partition);
}

export function cardsightGradePartitionMessage(payload: JsonRecord | null, input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>): string | null {
  const targetCompany = text(input.certificationCompany);
  const targetGrade = text(input.grade);
  if (!targetCompany || !targetGrade) return null;
  const companyGroup = asRecords(payload?.graded).find((group) => cardsightGradingCompaniesMatch(group.company_name, input.certificationCompany));
  if (!companyGroup) return `Cardsight.ai grade partition: the exact catalog card was found, but no ${targetCompany} graded pricing partition was returned for the selected ${targetGrade} grade. Captured other-company and raw records are retained for image review with independent market-use holds, not selected-grade sales.`;
  const availableGrades = asRecords(companyGroup.grades).map((gradeGroup) => text(gradeGroup.grade_value)).filter(Boolean);
  const targetGradeHasRecords = asRecords(companyGroup.grades).some((gradeGroup) => normalizeGrade(text(gradeGroup.grade_value)) === normalizeGrade(targetGrade) && asRecords(gradeGroup.records).length > 0);
  if (targetGradeHasRecords) return null;
  const rawCount = asRecords(asRecord(payload?.raw).records).length;
  const available = availableGrades.length ? availableGrades.join(', ') : 'none';
  return `Cardsight.ai grade partition: the exact catalog card was found and ${rawCount} raw pricing records were returned, but none matched ${targetCompany} ${targetGrade}. Available ${targetCompany} grades in this response: ${available}. Captured other-grade and raw records are retained for image review with independent market-use holds, not selected-grade sales; fixed-price records remain asking context only.`;
}

export function flattenCardsightMarketplace(payload: JsonRecord | null, input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>) {
  const targetCompany = text(input.certificationCompany);
  const targetGrade = text(input.grade);
  const targetIsGraded = Boolean(targetCompany && targetGrade);
  // The marketplace endpoint is a source-visibility endpoint. Unlike completed
  // sale admission, it should not hide the provider's raw and other-grade live
  // listings merely because the target is graded. Keep the exact target grade
  // identifiable, but retain the broader returned market as context-only data.
  const exactGroups = targetIsGraded
    ? matchingGradeCompanyGroups(asRecords(payload?.graded), input.certificationCompany, targetGrade)
    : [];
  const exactKeys = new Set(exactGroups.map((group) => `${group.companyIdentity}|${normalizeGrade(group.grade)}`));
  const groups = [
    ...exactGroups.map((group) => ({ ...group, partition: 'exact' as const })),
    ...asRecords(payload?.graded).flatMap((companyGroup) =>
      asRecords(companyGroup.grades).map((gradeGroup) => ({
        company: text(companyGroup.company_name), companyIdentity: cardsightGradingCompanyIdentity(companyGroup.company_name), grade: text(gradeGroup.grade_value), gradeId: text(gradeGroup.grade_id) || null,
        records: asRecords(gradeGroup.records), partition: 'other_grade' as const,
      }))),
    ...(targetIsGraded ? [{ company: '', companyIdentity: null, grade: '', gradeId: null, records: asRecords(asRecord(payload?.raw).records), partition: 'raw' as const }] :
      [{ company: '', companyIdentity: null, grade: '', gradeId: null, records: asRecords(asRecord(payload?.raw).records), partition: 'raw' as const }]),
  ].filter((group) => group.partition === 'exact' || !exactKeys.has(`${group.companyIdentity}|${normalizeGrade(group.grade)}`));
  return groups.flatMap(({ company, companyIdentity, grade, gradeId, records }) => records.map((record) => {
    const rawListingGrade = company || grade ? { company, companyIdentity, grade } : cardsightRawListingGrade(record);
    const listingCompany = rawListingGrade.company;
    const listingGrade = rawListingGrade.grade;
    const exactGrade = cardsightGradingCompaniesMatch(rawListingGrade.companyIdentity, input.certificationCompany) && normalizeGrade(listingGrade) === normalizeGrade(targetGrade);
    const money = cardsightCurrency(record.currency);
    return ({
    ...record,
    sourceId: 'cardsight_ai',
    sourceEndpoint: 'marketplace' as const,
    provider: 'Cardsight.ai',
    marketplace: text(record.source) || null,
    title: text(record.title) || 'Untitled current listing',
    price: Number.isFinite(Number(record.price)) ? Number(record.price) : null,
    currency: money.currency,
    currencyBasis: money.currencyBasis,
    listingType: text(record.listing_type) || null,
    url: text(record.url) || null,
    imageUrl: text(record.image_url) || null,
    endDate: text(record.end_date) || null,
    bidCount: Number.isFinite(Number(record.bid_count)) ? Number(record.bid_count) : null,
    parallelId: text(record.parallel_id) || null,
    parallelName: text(record.parallel_name) || null,
    certificationCompany: listingCompany || null,
    grade: listingGrade || null,
    gradeId,
    cardsightGradePartition: listingCompany || listingGrade
      ? (targetIsGraded && exactGrade ? 'exact' : 'other_grade')
      : 'raw',
    contextOnlyReason: targetIsGraded ? !exactGrade
      ? 'Cardsight.ai returned this live listing outside the target grading-company/grade partition; retained for market context only.'
      : null : listingCompany || listingGrade ? 'Cardsight.ai returned this graded live listing for a raw target; retained outside the primary market partition.' : null,
    completed: false,
    saleStatus: 'active' as const,
    priceBasis: 'unknown' as const,
    buyerPremium: 'unknown' as const,
    priceSemantics: 'Live Cardsight.ai marketplace listing asking price; current-market context only and never completed-sale valuation evidence.',
  });
  }));
}

export function splitCardsightMarketplacePartitions(
  listings: JsonRecord[],
  input: Pick<CardsightLookupInput, 'grade' | 'certificationCompany'>,
): { primary: JsonRecord[]; secondary: JsonRecord[] } {
  const targetIsGraded = Boolean(text(input.grade) && text(input.certificationCompany));
  if (!targetIsGraded) {
    return {
      primary: listings.filter((listing) => listing.cardsightGradePartition === 'raw'),
      secondary: listings.filter((listing) => listing.cardsightGradePartition !== 'raw'),
    };
  }
  return {
    primary: listings.filter((listing) => listing.cardsightGradePartition === 'exact'),
    secondary: listings.filter((listing) => listing.cardsightGradePartition !== 'exact'),
  };
}

function populationForTarget(payload: JsonRecord | null, parallel: { id: string | null; status: string }, certificationCompany: string | null | undefined) {
  if (!payload) return null;
  const variant = parallel.status === 'base'
    ? asRecord(payload.base)
    : asRecords(payload.parallels).find((entry) => text(entry.parallel_id) === parallel.id) ?? {};
  const companyData = asRecords(variant.grading_companies).find((entry) => cardsightGradingCompaniesMatch(entry.name, certificationCompany)) ?? null;
  return {
    totalPopulation: payload.total_population ?? null,
    variantPopulation: variant.total_population ?? null,
    gradingCompany: companyData ? {
      name: text(companyData.name),
      totalPopulation: companyData.total_population ?? null,
      lastSyncedAt: text(companyData.last_synced_at) || null,
      gradingTypes: companyData.grading_types ?? [],
    } : null,
  };
}

/** A rejected/malformed row is not a successful empty provider population. */
function cardsightPricingPopulationSize(payload: JsonRecord | null): number | null {
  if (!payload || !payload.raw || typeof payload.raw !== 'object' || Array.isArray(payload.raw)
    || !Array.isArray(payload.graded)) return null;
  const sectionSize = (value: unknown): number | null => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const section = value as JsonRecord;
    if (!Array.isArray(section.records) || section.records.some(row => !row || typeof row !== 'object' || Array.isArray(row))) return null;
    const size = section.records.length;
    if (section.count !== undefined && section.count !== size) return null;
    return size;
  };
  let size = sectionSize(payload.raw);
  if (size === null) return null;
  const validScalar = (value: unknown) => (typeof value === 'string'
    || typeof value === 'number' && Number.isFinite(value)) && Boolean(text(value));
  for (const value of payload.graded) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.grades)
      || !validScalar(value.company_name)) return null;
    for (const grade of value.grades) {
      const count = sectionSize(grade);
      if (count === null || !validScalar(grade.grade_value)) return null;
      size += count;
    }
  }
  if (size > PRICING_LIMIT) return null;
  if (payload.meta !== undefined) {
    if (!payload.meta || typeof payload.meta !== 'object' || Array.isArray(payload.meta)) return null;
    const total = (payload.meta as JsonRecord).total_records;
    if (total !== undefined && total !== size) return null;
  }
  return size;
}

/** Validate each supplied endpoint alias independently; absent context is allowed. */
function cardsightPricingCardContextFailures(payload: JsonRecord | null, input: CardsightLookupInput,
  catalog: JsonRecord, detail: JsonRecord): string[] {
  if (payload?.card === undefined) return [];
  if (!payload.card || typeof payload.card !== 'object' || Array.isArray(payload.card)) return ['malformed card context'];
  const card = payload.card as JsonRecord, failures: string[] = [];
  if (Object.keys(card).length > 64 || !['id', 'card_id'].some(key => Object.hasOwn(card, key))) return ['unbound card context'];
  for (const key of ['id', 'card_id']) if (Object.hasOwn(card, key)
    && (typeof card[key] !== 'string' || text(card[key]) !== text(catalog.id))) failures.push(`card context ${key}`);
  const check = (value: unknown, field: string, path: string) => {
    if (!(typeof value === 'string' || typeof value === 'number' && Number.isFinite(value))
      || !text(value) || text(value).length > 4096) { failures.push(`malformed card context ${path}`); return; }
    if (assessCardsightPokemonDetail(input, catalog, { ...detail, [field]: value }).length) failures.push(`opposing card context ${path}`);
  };
  const aliases: Record<string, string> = { name: 'name', cardName: 'name', card_name: 'name', number: 'number',
    cardNumber: 'number', card_number: 'number', releaseName: 'releaseName', release_name: 'releaseName',
    releaseYear: 'releaseYear', release_year: 'releaseYear', language: 'language' };
  for (const [alias, field] of Object.entries(aliases)) if (Object.hasOwn(card, alias)) check(card[alias], field, alias);
  if (Object.hasOwn(card, 'set')) {
    if (!card.set || typeof card.set !== 'object' || Array.isArray(card.set) || Object.keys(card.set).length > 64) failures.push('malformed card context set');
    else for (const [alias, field] of Object.entries({ release: 'releaseName', releaseName: 'releaseName',
      release_name: 'releaseName', year: 'releaseYear', releaseYear: 'releaseYear', release_year: 'releaseYear' })) {
      if (Object.hasOwn(card.set, alias)) check((card.set as JsonRecord)[alias], field, `set.${alias}`);
    }
  }
  return failures;
}

/** Same-ID provider catalog context is provenance, not a target-field fallback. */
function cardsightDiscoveryMetadata(record: ReturnType<typeof flattenCardsightCapturedPricing>[number],
  catalog: JsonRecord, detail: JsonRecord) {
  const language = text(detail.language ?? catalog.language)
    || text(asRecords(detail.fields).find(field => normalize(field.key) === 'language')?.value);
  const named = {
    cardName: text(detail.name), cardNumber: text(detail.number),
    setName: text(detail.releaseName), year: text(detail.releaseYear),
    language: language === 'en' ? 'English' : language,
    // Raw-section membership is explicitly ungraded in the provider schema.
    // Every original grader/grade/state/title declaration remains independent.
    ...(record.cardsightGradePartition === 'raw' ? { isGraded: 'No' } : {}),
    ...(record.parallelName ? { printing: record.parallelName } : {}),
  };
  return { ...record, cardsightDiscovery: 'all_printings' as const,
    cardsightDiscoveryCardId: text(catalog.id),
    structuredMetadata: [(record as JsonRecord).structuredMetadata, Object.fromEntries(Object.entries(named).filter(([, value]) => value))]
      .filter(value => value !== undefined) };
}

/**
 * Read-only, sandbox-only Cardsight.ai adapter. It requests catalog identity first,
 * refuses unresolved parallel data, preserves provider payloads for review, and only
 * marks dated auction results as candidate completed-sale evidence.
 */
export async function lookupCardsightAi(input: CardsightLookupInput) {
  const request = buildCardsightCatalogQuery(input);
  if (!request.categorySupported) {
    return { status: 'error' as LookupStatus, request, candidates: [], selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: ['Cardsight.ai is available only for Sports Cards and Pokémon/TCG items.'], raw: { catalog: null, detail: null, pricing: null, marketplace: null, population: null } };
  }
  if (!request.identity.subject && !request.identity.cardNumber && !request.identity.setName) {
    return { status: 'review_required' as LookupStatus, request, candidates: [], selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: ['No structured card identity fields were supplied. No listing-title fallback query was sent.'], raw: { catalog: null, detail: null, pricing: null, marketplace: null, population: null } };
  }
  const apiKey = getCardsightApiKey();
  if (!apiKey) {
    return { status: 'error' as LookupStatus, request, candidates: [], selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: ['CARDSIGHT_API_KEY is not configured.'], raw: { catalog: null, detail: null, pricing: null, marketplace: null, population: null } };
  }

  let catalogRequest = request;
  let catalog = await apiGet(catalogRequest.path, apiKey);
  if (catalog.error) {
    return { status: 'error' as LookupStatus, request, candidates: [], selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: [catalog.error], raw: { catalog: catalog.payload, detail: null, pricing: null, marketplace: null, population: null } };
  }

  const catalogMessages: string[] = [];
  const canRetryWithoutProviderYear =
    normalize(input.category).replace(/ /g, '_') === 'sports_cards' &&
    /^\d{4}$/.test(request.identity.year) &&
    asRecords(catalog.payload?.cards).length === 0;
  if (canRetryWithoutProviderYear) {
    catalogRequest = buildCardsightCatalogQuery(input, { includeYear: false });
    catalog = await apiGet(catalogRequest.path, apiKey);
    if (catalog.error) {
      return { status: 'error' as LookupStatus, request: catalogRequest, candidates: [], selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: [catalog.error], raw: { catalog: catalog.payload, detail: null, pricing: null, marketplace: null, population: null } };
    }
    catalogMessages.push(`Cardsight.ai returned no catalog row for provider year ${request.identity.year}; retried without the year filter and applied normalized release-year matching.`);
  }

  const isPokemon = normalize(input.category) === 'pokemon';
  const cards = asRecords(catalog.payload?.cards);
  const candidates = rankCardsightCatalogCandidates(input, cards);
  const exactCandidates = candidates.filter(candidate => candidate.exactIdentity);
  const ambiguousPokemonIdentity = isPokemon && new Set(exactCandidates.map(candidate => text(candidate.card.id))).size > 1;
  const siblingFailures = isPokemon && exactCandidates.length ? assessCardsightPokemonCatalogSiblings(
    cards.filter(card => text(card.id) === text(exactCandidates[0].card.id))) : [];
  const count = catalog.payload?.total_count;
  const skip = catalog.payload?.skip;
  const incompletePokemonPopulation = isPokemon && (!Array.isArray(catalog.payload?.cards)
    || catalog.payload.cards.length > CATALOG_LIMIT || catalog.payload.cards.length !== cards.length
    || (count === undefined && cards.length === CATALOG_LIMIT)
    || (count !== undefined && (typeof count !== 'number' || !Number.isSafeInteger(count) || count !== cards.length))
    || (skip !== undefined && skip !== 0));
  const selected = ambiguousPokemonIdentity || incompletePokemonPopulation || siblingFailures.length ? null : exactCandidates[0] ?? null;
  if (!selected) {
    const failingDimensions = ambiguousPokemonIdentity ? ['ambiguous catalog IDs'] : incompletePokemonPopulation
      ? ['incomplete catalog population'] : siblingFailures.length ? siblingFailures : [...new Set(candidates.flatMap(candidate => candidate.failingDimensions ?? []))];
    return { status: candidates.length || incompletePokemonPopulation ? 'review_required' as LookupStatus : 'not_found' as LookupStatus,
      request: catalogRequest, candidates, selected: null, detail: null, parallel: null, sales: [], activeListings: [], population: null,
      messages: [...catalogMessages, ambiguousPokemonIdentity ? 'Multiple exact Pokémon catalog IDs were returned. No pricing or population lookup was requested until the card identity is resolved.'
        : incompletePokemonPopulation ? 'The Pokémon catalog population is incomplete or malformed. No detail or market data was requested.'
        : siblingFailures.length ? `Same-ID Pokémon catalog rows have conflicting identity claims: ${siblingFailures.join(', ')}. No detail or market data was requested.`
        : candidates.length ? isPokemon
          ? `Catalog candidates did not pass exact identity${failingDimensions.length ? ': ' + failingDimensions.join(', ') : ' (subject, set, card-number, release-year)'}. No pricing or population lookup was requested.`
          : 'Catalog candidates were returned, but none passed the strict subject, set, card-number, and release-year identity gate. No pricing or population lookup was requested.'
        : 'No Cardsight.ai catalog candidate was returned for this listing identity.'],
      ...(isPokemon ? { diagnostics: { acquisitionStage: 'catalog', marketDataStatus: 'not_requested', failingDimensions } } : {}),
      raw: { catalog: catalog.payload, detail: null, pricing: null, marketplace: null, population: null } };
  }

  const cardId = text(selected.card.id);
  const detail = cardId ? await apiGet(`/catalog/cards/${encodeURIComponent(cardId)}`, apiKey) : { status: 0, payload: null, error: 'The matched catalog candidate did not include a card ID.' };
  if (detail.error || !detail.payload) {
    return { status: 'partial' as LookupStatus, request: catalogRequest, candidates, selected, detail: null, parallel: null, sales: [], activeListings: [], population: null, messages: [...catalogMessages, `Card-detail request: ${detail.error ?? 'No detail payload returned.'}`],
      ...(isPokemon ? { diagnostics: { acquisitionStage: 'detail', marketDataStatus: 'not_requested', failingDimensions: ['detail acquisition'] } } : {}),
      raw: { catalog: catalog.payload, detail: detail.payload, pricing: null, marketplace: null, population: null } };
  }

  const detailFailures = isPokemon ? assessCardsightPokemonDetail(input, selected.card, detail.payload,
    cards.filter(card => text(card.id) === cardId)) : [];
  if (detailFailures.length) {
    return { status: 'review_required' as LookupStatus, request: catalogRequest, candidates, selected, detail: detail.payload,
      parallel: null, sales: [], activeListings: [], population: null,
      messages: [...catalogMessages, `Selected Pokémon detail failed catalog identity revalidation: ${detailFailures.join(', ')}. No market or population data was requested.`],
      diagnostics: { acquisitionStage: 'detail', marketDataStatus: 'not_requested', failingDimensions: detailFailures },
      raw: { catalog: catalog.payload, detail: detail.payload, pricing: null, marketplace: null, population: null } };
  }

  const parallel = isPokemon
    ? selectCardsightPokemonPartition(detail.payload, input) : selectCardsightParallel(detail.payload, request.identity.variant);
  if (parallel.status === 'review_required') {
    return { status: 'review_required' as LookupStatus, request: catalogRequest, candidates, selected, detail: detail.payload, parallel, sales: [], activeListings: [], population: null, messages: [...catalogMessages, isPokemon ? 'Pokémon printing/finish or edition declarations did not resolve to an independently supported catalog artwork/base or unique provider parallel. No price, active-market, or population data was requested.' : `The listing specifies variant / parallel “${catalogRequest.identity.variant}”, but it did not resolve to a Cardsight.ai parallel. No price, active-market, or population data was requested.`], ...(isPokemon ? { diagnostics: { acquisitionStage: 'parallel', marketDataStatus: 'not_requested', failingDimensions: ['printing/finish'] } } : {}), raw: { catalog: catalog.payload, detail: detail.payload, pricing: null, marketplace: null, population: null } };
  }

  if (normalize(input.category).replace(/ /g, '_') === 'pokemon') {
    const grading = determineExplicitGradingState(input, { category: 'pokemon' });
    const completeGrade = Boolean(text(input.grade) && text(input.certificationCompany));
    if (grading.state === 'conflicted' || grading.truncated || (!completeGrade && grading.state !== 'raw')) {
      return { status: 'review_required' as LookupStatus, request: catalogRequest, candidates, selected, detail: detail.payload,
        parallel, sales: [], activeListings: [], population: null,
        diagnostics: { acquisitionStage: 'grading', marketDataStatus: 'not_requested', failingDimensions: ['grading'] },
        messages: [...catalogMessages, 'Target grading is incomplete, unknown or conflicting. Supply the exact grader and grade, or explicit ungraded evidence. No raw or substitute-grade pricing was requested.'],
        raw: { catalog: catalog.payload, detail: detail.payload, pricing: null, marketplace: null, population: null } };
    }
  }

  const parallelParams = buildCardsightPricingParams(null);
  const timeseriesParams = new URLSearchParams({ interval: PRICING_TIMESERIES_INTERVAL, periods: String(PRICING_PERIODS), listing_type: 'both' });
  const marketplaceParams = buildCardsightMarketplaceParams(null);
  if (parallel.status === 'base') {
    timeseriesParams.set('parallel_id', 'null');
  } else if (parallel.id) {
    parallelParams.set('parallel_id', parallel.id);
    timeseriesParams.set('parallel_id', parallel.id);
    marketplaceParams.set('parallel_id', parallel.id);
  }

  // Cardsight's unfiltered pricing response can omit a populated grade group
  // when the card has many rows. Resolve the provider grade UUID from the
  // marketplace partition, then use the documented exact grade_id filter so
  // pricing matches the provider website's grade dropdown.
  const marketplace = await apiGet(`/marketplace/${encodeURIComponent(cardId)}?${marketplaceParams.toString()}`, apiKey);
  const providerGradeId = cardsightGradeIdForTarget(marketplace.payload, input);
  if (providerGradeId) {
    parallelParams.set('grade_id', providerGradeId);
    timeseriesParams.set('grade_id', providerGradeId);
  }
  // Keep the broad marketplace response for the existing raw/other-grade
  // audit partitions, but also make the exact provider-grade request so the
  // live endpoint follows the same dropdown contract as pricing.
  const marketplaceExact = providerGradeId
    ? await apiGet(`/marketplace/${encodeURIComponent(cardId)}?${buildCardsightMarketplaceParams(parallel.status === 'base' ? null : parallel.id, providerGradeId).toString()}`, apiKey)
    : marketplace;
  const [pricing, pricingTimeseries, population] = await Promise.all([
    apiGet(`/pricing/${encodeURIComponent(cardId)}?${parallelParams.toString()}`, apiKey),
    apiGet(`/pricing/${encodeURIComponent(cardId)}/timeseries?${timeseriesParams.toString()}`, apiKey),
    apiGet(`/population/card/${encodeURIComponent(cardId)}`, apiKey),
  ]);
  let pricingDiscovery: ApiResult | null = null;
  let pricingDiscoveryQuery: string | null = null;
  let pricingDiscoveryValidationStatus: 'valid' | 'invalid' | 'unavailable' | null = null;
  let pricingDiscoveryValidationFailures: string[] = [];
  let discoveryRows: ReturnType<typeof flattenCardsightCapturedPricing> = [];
  const marketSucceeded = (result: ApiResult) => !result.error && result.status >= 200 && result.status < 300
    && cardsightPricingPopulationSize(result.payload) !== null;
  const primaryMarketRows = [marketplace.payload, ...(marketplaceExact === marketplace ? [] : [marketplaceExact.payload])]
    .flatMap(payload => flattenCardsightMarketplace(payload, input));
  if (isPokemon && parallel.status === 'exact' && !pricing.error && pricing.status >= 200 && pricing.status < 300
    && cardsightPricingPopulationSize(pricing.payload) === 0
    && cardsightPricingCardContextFailures(pricing.payload, input, selected.card, detail.payload).length === 0
    && marketSucceeded(marketplace) && marketSucceeded(marketplaceExact)
    && !primaryMarketRows.some(row => typeof row.price === 'number' && row.price > 0)) {
    const discoveryParams = new URLSearchParams(parallelParams);
    discoveryParams.delete('parallel_id');
    pricingDiscoveryQuery = `/pricing/${encodeURIComponent(cardId)}?${discoveryParams.toString()}`;
    pricingDiscovery = await apiGet(pricingDiscoveryQuery, apiKey);
    if (pricingDiscovery.status < 200 || pricingDiscovery.status >= 300) {
      pricingDiscoveryValidationStatus = 'unavailable';
      pricingDiscoveryValidationFailures = [pricingDiscovery.error ?? 'Discovery request unavailable'];
    } else {
      pricingDiscoveryValidationFailures = [
        ...(pricingDiscovery.error || cardsightPricingPopulationSize(pricingDiscovery.payload) === null ? ['Malformed or incomplete discovery population'] : []),
        ...cardsightPricingCardContextFailures(pricingDiscovery.payload, input, selected.card, detail.payload),
      ];
      pricingDiscoveryValidationStatus = pricingDiscoveryValidationFailures.length ? 'invalid' : 'valid';
    }
    if (pricingDiscoveryValidationStatus === 'valid') {
      discoveryRows = flattenCardsightCapturedPricing(pricingDiscovery.payload, input, { preserveOriginalGrading: true }).map(record => {
        const enriched = cardsightDiscoveryMetadata(record, selected.card, detail.payload!);
        const printingName = meaningfulMetadataText(record.parallelName);
        const printingText = (value: unknown) => normalize(value).replace(/^first edition$/, '1st edition');
        const opposingPrinting = Boolean(record.parallelId && record.parallelId !== parallel.id
          || printingName && !pokemonOrdinaryFinish(printingName) && printingText(printingName) !== printingText(parallel.name));
        const heldAuction = record.completed && record.parallelId !== parallel.id;
        const originalGrading = determineExplicitGradingState(enriched, { category: 'pokemon' });
        const reasons = [...record.marketUseHoldReasons,
          ...(originalGrading.truncated || originalGrading.state === 'conflicted'
            || record.cardsightGradePartition === 'raw' && originalGrading.state === 'graded'
            ? ['Cardsight discovery record has conflicting original grading evidence; retained for review, not market admission.'] : []),
          ...(opposingPrinting ? ['Cardsight discovery record declares a different printing from the selected target; retained for review, not market admission.'] : []),
          ...(heldAuction ? ['Cardsight discovery auction is outside the exact target printing; retained for review, not replacement valuation.'] : [])];
        return reasons.length ? { ...enriched, valuationEligible: false, marketUseHoldReasons: reasons } : enriched;
      });
    }
  }
  const capturedPricing = [...flattenCardsightCapturedPricing(pricing.payload, input), ...discoveryRows];
  const selectedPricingPartition = text(input.certificationCompany) && text(input.grade) ? 'exact' : 'raw';
  const sales = capturedPricing.filter((record) => record.cardsightGradePartition === selectedPricingPartition);
  const pricingContext = capturedPricing.filter((record) => record.cardsightGradePartition !== selectedPricingPartition);
  const activeListings = dedupeCardsightProviderRows([
    ...flattenCardsightMarketplace(marketplace.payload, input),
    ...(marketplaceExact === marketplace ? [] : flattenCardsightMarketplace(marketplaceExact.payload, input)),
  ]);
  const gradePartitionMessage = cardsightGradePartitionMessage(pricing.payload, input);
  const providerMessages = [
    ...extractProviderMessages(pricing.payload),
    ...extractProviderMessages(pricingTimeseries.payload),
    ...extractProviderMessages(marketplace.payload),
    ...extractProviderMessages(marketplaceExact.payload),
    ...extractProviderMessages(pricingDiscovery?.payload ?? null),
  ];
  const messages = [
    'Cardsight.ai pricing endpoint auction records are completed transactions reported as what buyers actually paid; after Tradebilia identity, grade/company, recency, duplicate, currency, financial, and visual safeguards they may support sandbox valuation. Pricing fixed / Buy-It-Now records and marketplace endpoint listings are asking-price context only.',
    parallel.status === 'base' ? normalize(input.category).replace(/ /g, '_') === 'pokemon'
      ? 'The Pokémon printing/finish resolved to the provider base-card partition; other parallels are not substituted.'
      : 'The listing has no declared variant / parallel, so this lookup is limited to the provider base-card partition.'
      : `The lookup is limited to the exact provider parallel: ${parallel.name}.`,
    providerGradeId ? `Pricing and time-series are filtered to the exact Cardsight.ai ${text(input.certificationCompany)} ${text(input.grade)} provider grade partition.` : null,
    pricing.error ? `Pricing request: ${pricing.error}` : null,
    gradePartitionMessage,
    pricingTimeseries.error ? `Pricing time-series request: ${pricingTimeseries.error}` : null,
    marketplace.error ? `Active-market request: ${marketplace.error}` : null,
    marketplaceExact.error ? `Exact active-market grade request: ${marketplaceExact.error}` : null,
    pricingDiscovery ? pricingDiscoveryValidationStatus !== 'valid'
      ? `Same-card printing discovery is unresolved: ${pricingDiscoveryValidationFailures.join('; ')}. No successful-empty coverage or matches are claimed.`
      : `Exact printing pricing was empty. One same-card all-printings request retained ${discoveryRows.length} records for independent identity and visual review; missing edition remains Unknown, and other printings are not substituted.` : null,
    population.error ? `Population request: ${population.error}` : null,
    ...providerMessages,
  ].filter((message): message is string => Boolean(message));

  return {
    status: pricingDiscoveryValidationStatus && pricingDiscoveryValidationStatus !== 'valid'
      || pricing.error && pricingTimeseries.error && marketplace.error && marketplaceExact.error && population.error ? 'partial' as LookupStatus : 'success' as LookupStatus,
    request: catalogRequest,
    candidates,
    selected,
    detail: detail.payload,
    parallel,
    sales,
    pricingContext,
    activeListings,
    population: { status: population.error ? 'unavailable' as const : 'available' as const, data: populationForTarget(population.payload, parallel, input.certificationCompany), message: population.error, totalPopulation: population.payload?.total_population ?? null },
    pricingDetails: pricing.payload,
    pricingTimeseriesDetails: pricingTimeseries.payload,
    marketplaceDetails: marketplace.payload,
    marketplaceExactDetails: marketplaceExact.payload,
    populationDetails: population.payload,
    messages: [...catalogMessages, ...messages],
    raw: { catalog: catalog.payload, detail: detail.payload, pricing: pricing.payload, pricingTimeseries: pricingTimeseries.payload, marketplace: marketplace.payload, marketplaceExact: marketplaceExact.payload, population: population.payload, pricingDiscovery: pricingDiscovery?.payload ?? null },
    diagnostics: { ...(isPokemon ? { acquisitionStage: 'complete', marketDataStatus: 'requested', failingDimensions: [] as string[] } : {}), pricingStatus: pricing.status, pricingTimeseriesStatus: pricingTimeseries.status, marketplaceStatus: marketplace.status, marketplaceExactStatus: marketplaceExact.status, populationStatus: population.status, pricingLimit: PRICING_LIMIT, marketplaceLimit: MARKETPLACE_LIMIT, pricingPeriods: PRICING_PERIODS,
      pricingDiscoveryStatus: pricingDiscovery?.status ?? null, pricingDiscoveryQuery, pricingDiscoveryRecords: discoveryRows.length,
      pricingDiscoveryValidationStatus, pricingDiscoveryValidationFailures },
  };
}
