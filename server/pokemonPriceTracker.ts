import { parseComparableGrade, readSourceGradeClaimsFromTitle } from '../shared/testAiGradeComparison';
import { POKEMON_PRICE_TRACKER_QUERY_VERSION, pokemonPriceTrackerSetMatches } from '../shared/testAiPokemonPriceTracker';
import { projectPokemonPriceTrackerSales } from './pokemonPriceTrackerSales';
import { assessPokemonPriceTrackerIdentity, assessPokemonPriceTrackerDetail, pokemonPriceTrackerCatalogRowsAgree } from './pokemonPriceTrackerIdentity';
import { lookupPokemonPriceTrackerPublicSearch } from './pokemonPriceTrackerPublicSearch';
import { fetchPokemonPriceTracker, withPokemonPriceTrackerTransport } from './pokemonPriceTrackerTransport';

export type PokemonPriceTrackerLookupInput = {
  title: string;
  category: string;
  grade?: string | null;
  condition?: string | null;
  certificationCompany?: string | null;
  itemDetails?: string | null;
};

type JsonRecord = Record<string, unknown>;
type ApiResponse = {
  status: number;
  payload: JsonRecord | null;
  error: string | null;
  audit: {
    apiCallsConsumed: string | null;
    apiCallsBreakdown: string | null;
    dailyCreditsRemaining: string | null;
    minuteCallsRemaining: string | null;
    totalCreditsRemaining: string | null;
  };
};

type RankedCandidate = {
  card: JsonRecord;
  score: number;
  exactIdentity: boolean;
  matched: string[];
  failingDimensions: string[];
};

const API_BASE = 'https://www.pokemonpricetracker.com/api/v2';
const CANDIDATE_LIMIT = 3;
const FALLBACK_CANDIDATE_LIMIT = 3;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}

function asRecords(value: unknown): JsonRecord[] {
  if (Array.isArray(value)) return value.map(asRecord).filter((entry) => Object.keys(entry).length > 0);
  const record = asRecord(value);
  return Object.keys(record).length ? [record] : [];
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalize(value: unknown): string {
  return text(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseDetails(itemDetails: string | null | undefined): JsonRecord {
  if (!itemDetails?.trim()) return {};
  try {
    return asRecord(JSON.parse(itemDetails));
  } catch {
    return {};
  }
}

function firstText(details: JsonRecord, keys: string[]): string {
  for (const key of keys) {
    const value = typeof details[key] === 'string' || typeof details[key] === 'number' ? text(details[key]) : '';
    if (value) return value;
  }
  return '';
}

function normalizeLanguage(value: unknown): 'english' | 'japanese' {
  return normalize(value).includes('japan') ? 'japanese' : 'english';
}

function displayCardNumber(number: string, total: string): string {
  const cleanNumber = number.replace(/^#/, '').trim();
  const cleanTotal = total.trim();
  if (!cleanNumber) return '';
  return cleanTotal && !cleanNumber.includes('/') ? `${cleanNumber}/${cleanTotal}` : cleanNumber;
}

function normalizeCardNumberPart(value: string): string {
  const normalizedValue = normalize(value);
  return /^\d+$/.test(normalizedValue) ? String(Number(normalizedValue)) : normalizedValue;
}

function cardNumberMatches(expected: string, candidate: JsonRecord): boolean {
  const expectedParts = expected.replace(/^#/, '').trim().split('/').map(normalizeCardNumberPart);
  const candidateParts = text(candidate.cardNumber).replace(/^#/, '').trim().split('/').map(normalizeCardNumberPart);
  const candidateNumber = candidateParts[0] || '';
  const candidateTotal = normalizeCardNumberPart(text(candidate.totalSetNumber)) || candidateParts[1] || '';
  if (!expectedParts[0] || !candidateNumber || expectedParts[0] !== candidateNumber) return false;
  return expectedParts.length < 2 || !expectedParts[1] || expectedParts[1] === candidateTotal;
}

function cardPrintings(candidate: JsonRecord): string[] {
  const prices = asRecord(candidate.prices);
  const variants = asRecord(candidate.variants);
  const available = Array.isArray(candidate.printingsAvailable) ? candidate.printingsAvailable : [];
  return [
    prices.primaryPrinting,
    ...Object.keys(variants),
    ...available,
  ].map(normalize).filter(Boolean);
}

/** Discovery only: keep multiword names and leave malformed/extra joins intact. */
function discoveryCardName(cardName: string): string {
  const characters = cardName.split(/(?:[&+/]|\band\b)/i).map(name => name.trim());
  return characters.length === 2 && characters.every(Boolean) ? characters[0] : cardName;
}

function listingIdentity(input: PokemonPriceTrackerLookupInput) {
  const details = parseDetails(input.itemDetails);
  const cardName = firstText(details, ['cardName', 'pokemonName', 'name']);
  const cardNumber = firstText(details, ['cardNumber', 'cardNo', 'number']);
  const setName = firstText(details, ['setName', 'set', 'cardSet', 'expansion']);
  const variant = ['variant', 'variation', 'printing', 'finish', 'editionEra']
    .map(key => firstText(details, [key])).find(value => value && !/^(?:other|unknown|none|n\/a)$/i.test(value)) || '';
  const language = normalizeLanguage(firstText(details, ['language', 'cardLanguage', 'printingLanguage']));
  const searchCardName = discoveryCardName(cardName);
  const search = [searchCardName, cardNumber].filter(Boolean).join(' ').trim();
  return { cardName, searchCardName, cardNumber, setName, variant, language, search };
}

export function buildPokemonPriceTrackerQuery(input: PokemonPriceTrackerLookupInput) {
  const identity = listingIdentity(input);
  return {
    lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
    query: identity.search,
    language: identity.language,
    identity,
    candidateLimit: CANDIDATE_LIMIT,
  };
}

export function rankPokemonPriceTrackerCandidates(input: PokemonPriceTrackerLookupInput, candidates: JsonRecord[], setMetadata: JsonRecord[] = []): RankedCandidate[] {
  const identity = listingIdentity(input);
  const expectedName = normalize(identity.cardName);
  const expectedSet = normalize(identity.setName);
  const expectedVariant = normalize(identity.variant);

  return candidates
    .map((card) => {
      let score = 0;
      const matched: string[] = [];
      const candidateName = normalize(card.name);
      const candidateSet = normalize(card.setName);
      const numberMatch = identity.cardNumber ? cardNumberMatches(identity.cardNumber, card) : false;
      const assessment = assessPokemonPriceTrackerIdentity(input, card, setMetadata);
      const setMatch = Boolean(expectedSet && candidateSet && (pokemonPriceTrackerSetMatches(identity.setName, text(card.setName)) || assessment.matched.includes('set')));
      const nameMatch = Boolean(expectedName && candidateName && (candidateName === expectedName || candidateName.includes(expectedName) || expectedName.includes(candidateName)));
      const variantMatch = Boolean(expectedVariant && cardPrintings(card).some((printing) => printing === expectedVariant || printing.includes(expectedVariant) || expectedVariant.includes(printing)));

      if (nameMatch) { score += 6; matched.push('card name'); }
      if (numberMatch) { score += 7; matched.push('card number'); }
      if (setMatch) { score += 6; matched.push('set'); }
      if (variantMatch) { score += 3; matched.push('printing / variant'); }
      const exactIdentity = assessment.exactIdentity;
      return { card, score, exactIdentity, matched, failingDimensions: assessment.failingDimensions };
    })
    .sort((left, right) => right.score - left.score);
}

export function getPokemonPriceTrackerApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.POKEMON_PRICE_TRACKER_API_KEY?.trim() || null;
}

async function apiGet(path: string, apiKey: string, shape: 'catalog' | 'detail' | 'population' = 'catalog'): Promise<ApiResponse> {
  try {
    const response = await fetchPokemonPriceTracker(`${API_BASE}${path}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const raw = await response.text();
    let payload: JsonRecord | null = null;
    try {
      payload = asRecord(JSON.parse(raw));
    } catch {
      payload = null;
    }
    const message = text(payload?.message ?? payload?.error ?? raw.slice(0, 240));
    const recordData = Object.keys(asRecord(payload?.data)).length > 0;
    const arrayData = Array.isArray(payload?.data) && payload.data.every(entry => Object.keys(asRecord(entry)).length > 0);
    const validData = shape === 'catalog' ? arrayData : shape === 'population' ? recordData || arrayData : recordData;
    return {
      status: response.status,
      payload,
      error: response.ok ? validData ? null : 'Pokémon Price Tracker returned an unreadable or incomplete response.' : message || `Pokémon Price Tracker returned HTTP ${response.status}.`,
      audit: {
        apiCallsConsumed: response.headers.get('x-api-calls-consumed') ?? response.headers.get('x-ratelimit-cost'),
        apiCallsBreakdown: response.headers.get('x-api-calls-breakdown'),
        dailyCreditsRemaining: response.headers.get('x-ratelimit-daily-remaining'),
        minuteCallsRemaining: response.headers.get('x-ratelimit-minute-remaining'),
        totalCreditsRemaining: response.headers.get('x-ratelimit-total-remaining'),
      },
    };
  } catch (error) {
    return {
      status: 0,
      payload: null,
      error: error instanceof Error ? error.message : 'Pokémon Price Tracker request failed.',
      audit: { apiCallsConsumed: null, apiCallsBreakdown: null, dailyCreditsRemaining: null, minuteCallsRemaining: null, totalCreditsRemaining: null },
    };
  }
}

function responseMetadata(payload: JsonRecord | null): JsonRecord {
  return asRecord(payload?.metadata);
}

function catalogIncomplete(response: ApiResponse): boolean {
  const metadata = responseMetadata(response.payload);
  const count = asRecords(response.payload?.data).length;
  if (count > CANDIDATE_LIMIT) return true;
  if (metadata.hasMore === true || typeof metadata.total === 'number' && metadata.total > count) return true;
  return metadata.hasMore !== false && !(typeof metadata.total === 'number' && metadata.total === count) && count >= CANDIDATE_LIMIT;
}

function populationStatus(response: ApiResponse) {
  if (response.status === 200 && !response.error) return { status: 'available' as const, message: null, data: response.payload?.data ?? null, audit: response.audit };
  if (response.status === 403) return { status: 'unavailable_for_plan' as const, message: 'Population data requires the provider’s Business or Enterprise access. No population data was used.', data: null, audit: response.audit };
  if (response.status === 404) return { status: 'not_found' as const, message: 'No population record was returned for this catalog candidate.', data: null, audit: response.audit };
  return { status: 'error' as const, message: response.error ?? 'Population lookup could not be completed.', data: null, audit: response.audit };
}

function gradeReference(input: PokemonPriceTrackerLookupInput, detail: JsonRecord) {
  const details = parseDetails(input.itemDetails);
  const company = normalize(input.certificationCompany || firstText(details, ['gradingCompany', 'certificationCompany']));
  const graders: Record<string, string> = { psa: 'psa', bgs: 'bgs', cgc: 'cgc', 'cgc cards': 'cgc', sgc: 'sgc', tag: 'tag' };
  const grader = graders[company];
  const allTitleClaims = readSourceGradeClaimsFromTitle(input.title, { category: 'pokemon' });
  const titleClaims = allTitleClaims.filter(claim => claim.grader);
  const supplied = text(input.grade) || firstText(details, ['grade', 'numericGrade']);
  const parsed = supplied ? parseComparableGrade(supplied, { category: 'pokemon', allowBareNumeric: true })
    : titleClaims.length === 1 ? titleClaims[0].comparable : null;
  const compatibleTitle = allTitleClaims.every(claim => (!claim.grader || normalize(claim.grader) === grader)
    && claim.comparable.numeric === parsed?.numeric && !claim.comparable.plus
    && !claim.comparable.qualifiers.length && !claim.comparable.qualifierUncertain);
  const usable = grader && parsed && Number(parsed.numeric) <= 10 && !parsed.plus
    && !parsed.qualifiers.length && !parsed.qualifierUncertain && compatibleTitle;
  const key = usable ? `${grader}${parsed.numeric.replace('.', '_')}` : null;
  const ebay = asRecord(detail.ebay);
  const summaries = asRecord(ebay.salesByGrade);
  const summary = key && Object.keys(asRecord(summaries[key])).length ? asRecord(summaries[key]) : null;
  const byGrade = asRecord(ebay.soldListings);
  const listings = key && Array.isArray(byGrade[key]) ? asRecords(byGrade[key]) : [];
  return {
    key, label: usable ? `${grader.toUpperCase()} ${parsed.numeric}` : 'Target grade unavailable',
    status: !key ? 'target_grade_unavailable' as const : summary ? 'available' as const : 'not_returned' as const,
    summary, soldListings: listings,
    individualListingsStatus: key && Array.isArray(byGrade[key]) ? 'returned' as const : 'not_returned' as const,
    gradeSource: supplied ? 'metadata' as const : 'title' as const,
    message: !key ? 'No unambiguous compatible target grader and numeric grade was established.'
      : !summary ? 'The provider did not return a summary for this exact grader and grade; another grade was not substituted.'
      : 'Provider grade summary only, not individual valuation candidates.',
  };
}

/**
 * Sandbox-only adapter. It requests a bounded candidate list, then one exact-card
 * detail record. Lifetime aggregates, histories, catalog and population remain
 * references; actual individual sales are projected separately below.
 */
async function lookupPokemonPriceTrackerCatalog(input: PokemonPriceTrackerLookupInput) {
  const category = normalize(input.category).replace(/ /g, '_');
  const request = buildPokemonPriceTrackerQuery(input);
  if (category !== 'pokemon') {
    return {
      status: 'error' as const,
      request,
      candidates: [],
      selected: null,
      detail: null,
      population: { status: 'not_checked' as const, message: 'Pokémon Price Tracker is available only for Pokémon/TCG items.', data: null, audit: null },
      metadata: null,
      audit: { search: null, detail: null, population: null },
      messages: ['Pokémon Price Tracker is available only for Pokémon/TCG items.'],
      raw: { search: null, detail: null, population: null },
    };
  }

  const apiKey = getPokemonPriceTrackerApiKey();
  if (!apiKey) {
    return {
      status: 'error' as const,
      request,
      candidates: [],
      selected: null,
      detail: null,
      population: { status: 'not_checked' as const, message: 'POKEMON_PRICE_TRACKER_API_KEY is not configured.', data: null, audit: null },
      metadata: null,
      audit: { search: null, detail: null, population: null },
      messages: ['POKEMON_PRICE_TRACKER_API_KEY is not configured.'],
      raw: { search: null, detail: null, population: null },
    };
  }

  if (!request.identity.cardName || !request.identity.cardNumber || !request.identity.setName || request.query.length > 100) {
    return {
      status: 'review_required' as const, request, candidates: [], selected: null, detail: null,
      population: { status: 'not_checked' as const, message: 'Catalog identity requires review before provider requests.', data: null, audit: null },
      metadata: null, audit: { search: null, detail: null, population: null },
      messages: ['A bounded card name, card number and set are required for catalog identity. No broad or empty catalog request was made.'],
      raw: { search: null, detail: null, population: null },
    };
  }

  const searchParams = new URLSearchParams({ search: request.query, language: request.language, limit: String(request.candidateLimit) });
  const search = await apiGet(`/cards?${searchParams.toString()}`, apiKey);
  if (search.error) {
    return {
      status: 'error' as const,
      request,
      candidates: [],
      selected: null,
      detail: null,
      population: { status: 'not_checked' as const, message: 'Population was not requested because catalog lookup failed.', data: null, audit: null },
      metadata: responseMetadata(search.payload),
      audit: { search: search.audit, detail: null, population: null },
      messages: [search.error],
      raw: { search: search.payload, detail: null, population: null },
    };
  }

  let candidateSearch = search;
  let candidateCards = asRecords(search.payload?.data);
  let selectionPopulation = candidateCards;
  let searchAudit: unknown = search.audit;
  let rawSearch: unknown = search.payload;
  let usedBroadFallback = false;
  let fallbackError: string | null = null;
  let completeCatalog = !catalogIncomplete(search);
  let explicitlyIncomplete = responseMetadata(search.payload).hasMore === true
    || typeof responseMetadata(search.payload).total === 'number' && Number(responseMetadata(search.payload).total) > candidateCards.length;
  if (!rankPokemonPriceTrackerCandidates(input, candidateCards).some(candidate => candidate.exactIdentity) && request.identity.cardName) {
    const fallbackParams = new URLSearchParams({
      search: request.identity.searchCardName,
      language: request.language,
      limit: String(FALLBACK_CANDIDATE_LIMIT),
    });
    if (request.identity.setName) fallbackParams.set('set', request.identity.setName);
    const fallback = await apiGet(`/cards?${fallbackParams.toString()}`, apiKey);
    if (!fallback.error) {
      candidateSearch = fallback;
      usedBroadFallback = true;
      const fallbackCards = asRecords(fallback.payload?.data);
      // Every same-ID representation is retained until independent claims agree.
      candidateCards = [...candidateCards, ...fallbackCards];
      selectionPopulation = fallbackCards;
      completeCatalog = !catalogIncomplete(fallback);
      explicitlyIncomplete ||= responseMetadata(fallback.payload).hasMore === true
        || typeof responseMetadata(fallback.payload).total === 'number' && Number(responseMetadata(fallback.payload).total) > fallbackCards.length;
    }
    fallbackError = fallback.error;
    searchAudit = { primary: search.audit, fallback: fallback.audit };
    rawSearch = { primary: search.payload, fallback: fallback.payload };
  }

  let publicSearch: Awaited<ReturnType<typeof lookupPokemonPriceTrackerPublicSearch>> | null = null;
  const setResolution: Array<{ response: ApiResponse; setId: string; setName: string }> = [];
  const setMetadata: JsonRecord[] = [];
  const hasExact = rankPokemonPriceTrackerCandidates(input, candidateCards).some(candidate => candidate.exactIdentity);
  if (!fallbackError && explicitlyIncomplete && (!completeCatalog || !hasExact)) {
    publicSearch = await lookupPokemonPriceTrackerPublicSearch(request.query, request.language, CANDIDATE_LIMIT);
    if (publicSearch.complete) {
      candidateCards = [...candidateCards, ...publicSearch.cards];
      selectionPopulation = publicSearch.cards;
      // Public search provides discovery only. A generic target series is
      // resolved using separately authenticated, set-ID-bound provider facts.
      const checkedSets = new Set<string>();
      for (const card of publicSearch.cards) {
        if (!cardNumberMatches(request.identity.cardNumber, card)) continue;
        const setId = text(card.setId), setName = text(card.setName);
        if (checkedSets.has(setId)) continue;
        checkedSets.add(setId);
        const response = await apiGet(`/sets?${new URLSearchParams({ search: setName, language: request.language, limit: String(CANDIDATE_LIMIT) })}`, apiKey);
        setResolution.push({ response, setId, setName });
        if (!response.error && !catalogIncomplete(response)) setMetadata.push(...asRecords(response.payload?.data));
      }
      completeCatalog = true;
    } else completeCatalog = false;
  }

  const candidates = rankPokemonPriceTrackerCandidates(input, candidateCards, setMetadata);
  const groups = new Map<string, RankedCandidate[]>();
  for (const candidate of candidates) {
    const id = text(candidate.card.tcgPlayerId || candidate.card.id);
    if (!id) continue;
    groups.set(id, [...(groups.get(id) ?? []), candidate]);
  }
  const conflictingIds = new Set([...groups].filter(([, rows]) => !pokemonPriceTrackerCatalogRowsAgree(rows.map(row => row.card))).map(([id]) => id));
  const populationCandidates = rankPokemonPriceTrackerCandidates(input, selectionPopulation, setMetadata);
  const populationIds = new Set(populationCandidates.map(row => text(row.card.tcgPlayerId || row.card.id)));
  const conflictingExactClaim = [...groups].some(([id, rows]) => conflictingIds.has(id) && rows.some(row => row.exactIdentity));
  const unconfirmedExactClaim = [...groups].some(([id, rows]) => !populationIds.has(id) && rows.some(row => row.exactIdentity));
  const exact = populationCandidates.filter((row, index) => row.exactIdentity
    && !conflictingIds.has(text(row.card.tcgPlayerId || row.card.id))
    && populationCandidates.findIndex(other => other.exactIdentity && text(other.card.tcgPlayerId || other.card.id) === text(row.card.tcgPlayerId || row.card.id)) === index);
  const selected = completeCatalog && !conflictingExactClaim && !unconfirmedExactClaim && exact.length === 1 ? exact[0] : null;
  const discovery = { complete: completeCatalog, apiPopulationIncomplete: explicitlyIncomplete,
    publicSearch: publicSearch ? { complete: publicSearch.complete, error: publicSearch.error, raw: publicSearch.raw } : null,
    setResolution: setResolution.map(({ response, setId, setName }) => ({ setId, setName, status: response.status,
      error: response.error, metadata: responseMetadata(response.payload), raw: response.payload, audit: response.audit })) };
  if (!selected) {
    return {
      status: fallbackError ? 'error' as const : candidates.length || !completeCatalog ? 'review_required' as const : 'not_found' as const,
      request,
      candidates,
      selected: null,
      detail: null,
      discovery,
      population: { status: 'not_checked' as const, message: 'Population was not requested because no exact set, card number, and card-name candidate was established.', data: null, audit: null },
      metadata: responseMetadata(candidateSearch.payload),
      audit: { search: searchAudit, detail: null, population: null },
      messages: [fallbackError ? `Catalog fallback failed: ${fallbackError}` : null,
        usedBroadFallback ? 'No exact identity was established by the name-and-number search, so a bounded name-and-set fallback was used.' : null,
        publicSearch ? publicSearch.error ?? 'The bounded public name-and-number search was checked and retained for independent catalog verification.' : null,
        !completeCatalog ? 'The catalog population is incomplete; this is not a completed empty lookup or proof of a unique identity.' : null,
        conflictingIds.size ? 'Conflicting independent catalog claims share an ID; no conflicting identity was selected.' : null,
        unconfirmedExactClaim ? 'An API identity-compatible claim is absent from the complete selection population; catalog membership remains unresolved.' : null,
        ...setResolution.filter(({ response }) => response.error || catalogIncomplete(response)).map(({ response }) => `Independent set identity lookup is incomplete: ${response.error ?? 'truncated set population'}`),
        exact.length > 1 ? 'Multiple exact catalog identities were returned; no arbitrary candidate was selected.'
          : exact.length && !completeCatalog ? 'An identity-compatible result was returned, but incomplete catalog coverage prevents unique selection.'
          : candidates.length ? 'Catalog candidates were returned, but none matched the listing on card name, card number, and set. Review manually before using provider context.'
          : fallbackError ? 'Catalog coverage is incomplete; this is not a completed empty lookup.' : 'No catalog candidates were returned.'].filter((message): message is string => Boolean(message)),
      raw: { search: rawSearch, detail: null, population: null },
    };
  }

  const selectedId = text(selected.card.tcgPlayerId || selected.card.id);
  const detailParams = new URLSearchParams({
    language: request.language,
    includeHistory: 'true',
    includeEbay: 'true',
    includeCardmarket: 'true',
    days: '365',
  });
  const detail = selectedId
    ? await apiGet(`/cards/${encodeURIComponent(selectedId)}?${detailParams.toString()}`, apiKey, 'detail')
    : { status: 0, payload: null, error: 'The exact catalog candidate did not include a retrievable ID.', audit: { apiCallsConsumed: null, apiCallsBreakdown: null, dailyCreditsRemaining: null, minuteCallsRemaining: null, totalCreditsRemaining: null } };
  const detailCard = asRecord(detail.payload?.data);
  const detailFailures = assessPokemonPriceTrackerDetail(input, selected.card, detailCard, setMetadata, responseMetadata(detail.payload).language);
  if (!detail.error && detailFailures.length) {
    detail.error = `The returned detail identity did not agree with the selected exact catalog card: ${detailFailures.join(', ')}.`;
  }
  const population = selectedId
    ? await apiGet(`/population?${new URLSearchParams({ tcgPlayerId: selectedId, language: request.language, limit: '1' }).toString()}`, apiKey, 'population')
    : { status: 0, payload: null, error: 'No catalog ID was available for population lookup.', audit: { apiCallsConsumed: null, apiCallsBreakdown: null, dailyCreditsRemaining: null, minuteCallsRemaining: null, totalCreditsRemaining: null } };

  const messages = [
    'Provider catalog, guide prices, lifetime grade summaries, price history, smart estimates, Cardmarket data and population remain reference context only. Only separately returned individual dated sales may pass the existing visual and valuation safeguards.',
    usedBroadFallback ? 'No exact identity was established by the name-and-number search, so a bounded name-and-set fallback was used.' : null,
    publicSearch ? detail.error ? 'The complete bounded public name-and-number search supplied a catalog candidate, but independent API card detail verification remains incomplete.'
      : 'The API catalog was truncated. A complete bounded public name-and-number search and independent API set/card identity verification resolved the selected catalog card.' : null,
    detail.error ? `Detail-field request: ${detail.error}` : null,
    population.status === 403 ? 'Population data is unavailable on the current provider plan.' : population.error ? `Population request: ${population.error}` : null,
  ].filter((message): message is string => Boolean(message));

  return {
    status: detail.error ? 'partial' as const : 'success' as const,
    request,
    candidates,
    selected,
    detail: detail.error ? null : detailCard,
    discovery,
    gradeReference: {
      ...gradeReference(input, detail.error ? {} : detailCard),
      ...(detail.error ? { message: 'Exact-card detail retrieval failed or was incomplete; grade-summary availability was not established.' } : {}),
    },
    population: populationStatus(population),
    metadata: responseMetadata(detail.payload) || responseMetadata(candidateSearch.payload),
    audit: { search: searchAudit, detail: detail.audit, population: population.audit },
    messages,
    raw: { search: rawSearch, detail: detail.payload, population: population.payload },
  };
}

/** Acquisition/projection only; the protected route owns visual review and sealing. */
export async function lookupPokemonPriceTracker(input: PokemonPriceTrackerLookupInput) {
  return withPokemonPriceTrackerTransport(async () => {
    const catalog = await lookupPokemonPriceTrackerCatalog(input);
    return { ...catalog, ...projectPokemonPriceTrackerSales(catalog) };
  });
}
