import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Fixture-only. Run under the existing external vitest.safe.config.ts, never
// the application's dotenv-loading setup. No router, recorded provider bodies,
// real signing keys, database, browser, HTTP or model calls are needed here.
const offline = vi.hoisted(() => ({
  fetch: vi.fn(() => { throw new Error('Response DTO tests forbid network access'); }),
  db: vi.fn(() => { throw new Error('Response DTO tests forbid database access'); }),
  model: vi.fn(() => { throw new Error('Response DTO tests forbid model access'); }),
  mutate: vi.fn(() => { throw new Error('SSR must not dispatch an audit'); }),
}));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'dto-fixture-only-not-a-real-key', appId: 'offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock('../client/src/lib/trpc', () => ({ trpc: { testAI: { auditItemValuation: {
  useMutation: () => ({ isPending: false, mutate: offline.mutate }),
} } } }));

import { toEbayActiveVisualFilterResponse } from './ebayActiveResponseDto';
import { extractCandidateStructuredMetadata, readMetadataValue } from '../shared/testAiMetadataValues';
import { determineExplicitGradingState } from '../shared/testAiExplicitGradingState';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { attachedStampPairAssessment } from '../shared/testAiStampPair';
import { candidateImageReferences, hasCandidateImageReference } from '../shared/testAiCandidateImages';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { candidateExecutionReceipt, formatCandidateDisplayPrice } from '../shared/testAiCandidateStatus';
import { collectEbayCandidateDisplayOccurrences, mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { buildEbayVisualReviewListings } from '../shared/testAiRankingDisplay';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { createNotDispatchedVisualExecution } from '../shared/testAiVisualExecution';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import {
  TestAiEvidenceReview, evidenceReviewCandidates, summarizeCurrentMarketPrices,
  summarizeHistoricMarketContext, summarizeUsedValuationPrices,
} from '../client/src/components/test-ai/TestAiEvidenceReview';
import { TestAiItemAudit, buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';

type Row = Record<string, any>;
const IMAGE = 'https://example.test/dto/candidate.jpg';
const TARGET_IMAGE = 'https://example.test/dto/target.jpg';
const TITLE = '1881 Morgan silver dollar synthetic fixture';
const ITEM = { id: 17, title: TITLE, category: 'coins', itemType: 'coin', primaryPhotoUrl: TARGET_IMAGE };
const EMPTY_PRICES = { count: 0, low: null, high: null, average: null };
const clone = <T,>(value: T): T => structuredClone(value);
const compact = (rows: Row[]): Row[] => toEbayActiveVisualFilterResponse({ listings: rows })!.listings;
const bulkKeys = [
  'leafCategoryIds', 'categories', 'categoryPath', 'categoryIdPath', 'categoryId',
  'itemHref', 'marketingPrice', 'shippingOptions', 'itemLocation', 'shipToLocations',
  'returnTerms', 'taxes', 'paymentMethods', 'availableCoupons', 'adultOnly',
  'itemOriginDate', 'itemCreationDate', 'topRatedBuyingExperience', 'priorityListing',
  'listingMarketplaceId', 'estimatedAvailabilities', 'immediatePay',
  'enabledForGuestCheckout', 'eligibleForInlineCheckout', 'sellerItemRevision',
  'epid', 'primaryProductReviewRating', 'qualifiedPrograms', 'authenticityGuarantee', 'pickupOptions',
] as const;
const bulk = () => Object.fromEntries(bulkKeys.map(key => [key, { syntheticProviderMachinery: key, jurisdictions: ['not collectible facts'] }]));
// Independent preservation oracle: delete only the named exclusions from a
// cloned fixture. Do not use the implementation to define its expected output.
function retainedFacts(rows: Row[]): Row[] {
  const result = clone(rows);
  const visit = (record: any, raw = false) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return;
    for (const key of bulkKeys) delete record[key];
    if (raw) { delete record.marketplaceCandidate; delete record.canonicalCandidate; }
    for (const key of ['rawMetadata', 'providerMetadata']) visit(record[key], true);
    for (const key of ['marketplaceCandidate', 'canonicalCandidate']) visit(record[key]);
  };
  for (const row of result) visit(row);
  return result;
}
const attempt = (stage: 'initial' | 'high_resolution_retry' = 'initial', outcome = 'usable_review') => ({
  ordinal: stage === 'initial' ? 1 : 2, stage, format: 'json_schema', outcome,
  provider: 'synthetic', elapsedMs: 12, customAttemptFalse: false,
});
const receipt = (verdict = 'match'): Row => ({
  version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
  identity: { origin: 'visual', result: verdict === 'match' ? 'match' : verdict === 'mismatch' ? 'mismatch' : 'manual_unknown', reviewVerdict: verdict },
  attempts: [attempt()], customReceipt: { taxes: 'opaque receipt field', zero: 0 },
});
function active(ordinal = 0, patch: Row = {}): Row {
  const occurrenceKey = `ebay_active:dto-fixture:occ:${ordinal}`;
  return {
    sourceId: 'ebay_active', sourceRole: 'asking_price_context', saleStatus: 'active', priceBasis: 'asking',
    itemId: 'SAME-SYNTHETIC-PROVIDER-ID', title: TITLE, price: 200, currency: 'USD', itemUrl: 'https://example.test/dto/listing',
    metadataOriginOccurrenceKey: occurrenceKey, candidateDisplayOccurrenceKey: occurrenceKey,
    metadataRanking: { sourceId: 'ebay_active', populationId: 'dto-fixture', occurrenceKey, originOccurrenceKey: occurrenceKey,
      ordinal, rank: ordinal + 1, score: 75, customRankingFalse: false },
    metadataMatchRank: ordinal + 1, metadataMatchScore: 75,
    imageUrl: IMAGE, imageUrls: Array.from({ length: 8 }, (_, index) => `${IMAGE}?gallery=${index}`),
    metadataFieldComparisons: [{ fieldKey: 'year', targetField: 'Year', candidateField: 'year', targetValue: '1881',
      candidateValue: '1881', titleDerivedValue: '1881', status: 'match',
      rankingContribution: { matched: true, structured: true, titleDerived: true, potentialPoints: 25, awardedPoints: 25,
        sources: ['structured', 'title'], scoringEvidence: [{ awardField: 'year', source: 'structured', awardedPoints: 25,
          evidence: [{ field: 'year', source: 'structured', value: '1881' }] }] } }],
    metadataScoreAwards: [{ field: 'year', source: 'structured', awardedPoints: 25 }],
    metadataUnknownFields: ['unknownCustomIdentity'], metadataMatchReasons: ['Synthetic year matches'],
    evidenceDisposition: 'context_only', visualReviewStatus: 'match', visualExecution: receipt(),
    visualEvidence: { identityMatches: true, artworkMatches: true, rawOrLooseVisible: true, slabVisible: false },
    visualDifferences: [{ field: 'surface', targetValue: 'clear', candidateValue: 'clear', status: 'match', rationale: 'Synthetic evidence' }],
    ...bulk(), ...patch,
  };
}
function freeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    for (const child of Object.values(value)) freeze(child, seen);
    Object.freeze(value);
  }
  return value;
}
function source(packet: Row, status = 'success', message: string | null = null): Row {
  return { id: 'ebay_active', label: 'eBay Active', kind: 'market_current', status, message, packet };
}
function packet(rows: Row[], extra: Row = {}): Row {
  return {
    query: 'offline Morgan fixture', listings: rows.slice(0, 20), visualReviewListings: rows.slice(0, 30),
    preVisionFilter: { excludedListings: rows.filter(row => row.evidenceDisposition === 'pre_vision_score_excluded').slice(0, 100) },
    visualFilter: { listings: [], contextListings: rows, status: 'completed', reviewedCount: rows.length,
      removedCount: 0, retainedUnreviewedCount: 0, timedOutCount: 0, deadlineReached: false,
      reviews: [{ candidateIndex: 0, rationale: 'Unabridged filter-level review', customReview: { taxes: 'opaque' } }],
      note: 'Synthetic acquisition diagnostic', visualExecutionCounts: { completed: rows.length },
      reviewBudget: { maximum: 30, customFalse: false }, customEnvelope: { zero: 0, nullValue: null } },
    sourcePopulation: { returned: rows.length, ranked: rows.length }, retrievalCoverage: { returned: rows.length, complete: true },
    metrics: { eligibleListings: rows.length }, debug: { queryTiers: ['exact', 'relaxed'] }, ...extra,
  };
}
const dtoPacket = (value: Row): Row => ({ ...value, visualFilter: toEbayActiveVisualFilterResponse(value.visualFilter) });
function readerWitness(row: Row): Row {
  return {
    structured: extractCandidateStructuredMetadata(row), grading: determineExplicitGradingState(row, { category: 'coins' }),
    conflicts: findMaterialMetadataConflicts('category=coins; itemType=coin; year=1881; mintMark=S; isGraded=Yes; grade=MS65; certificationCompany=NGC', row),
    images: candidateImageReferences(row), hasImage: hasCandidateImageReference(row),
    admission: currentMarketContextAdmission(row), decision: candidateFinalDecision(row),
    execution: candidateExecutionReceipt(row), displayedPrice: formatCandidateDisplayPrice(row),
  };
}
function render(sources: Row[], side: 'left' | 'right'): string {
  return renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, {
    side: side === 'left' ? 'item_a' : 'item_b',
    children: createElement(TestAiEvidenceReview, { item: ITEM, side, summary: normalizeTestAiEvidence(ITEM, []), sources } as any),
  }));
}
function renderAudit(sources: Row[]): string {
  return renderToStaticMarkup(createElement(TestAiItemAudit, { item: ITEM, summary: normalizeTestAiEvidence(ITEM, []), sources } as any));
}
function assertConsumersUnchanged(before: Row, after: Row, side: 'left' | 'right', status = 'success', message: string | null = null) {
  const beforeSource = source(before, status, message), afterSource = source(after, status, message);
  const oldRows = evidenceReviewCandidates(beforeSource as any), newRows = evidenceReviewCandidates(afterSource as any);
  // Unchanged top/review/pre-vision compatibility copies may re-merge baggage.
  // Compare all retained fields on both sides, not just a handpicked UI subset.
  // Exact raw row equality would incorrectly require keeping omitted baggage.
  expect(retainedFacts(newRows)).toEqual(retainedFacts(oldRows));
  expect(compact(newRows)).toEqual(retainedFacts(oldRows));
  expect(newRows.map(readerWitness)).toEqual(oldRows.map(readerWitness));
  expect(summarizeCurrentMarketPrices(newRows)).toEqual(summarizeCurrentMarketPrices(oldRows));
  expect(summarizeUsedValuationPrices(newRows)).toEqual(EMPTY_PRICES);
  expect(summarizeUsedValuationPrices(oldRows)).toEqual(EMPTY_PRICES);
  expect(summarizeHistoricMarketContext(newRows)).toEqual(summarizeHistoricMarketContext(oldRows));
  const oldIntake = buildItemAuditSubmission([beforeSource as any], 'synthetic-fixed-audit-run');
  const newIntake = buildItemAuditSubmission([afterSource as any], 'synthetic-fixed-audit-run');
  expect(newIntake.submitted).toEqual(oldIntake.submitted);
  expect(newIntake.submitted).toEqual([]); expect(newIntake.omitted).toBe(0);
  const retainedIntake = (intake: typeof oldIntake) => intake.sources.map(group => ({ ...group, rows: retainedFacts(group.rows) }));
  expect(retainedIntake(newIntake)).toEqual(retainedIntake(oldIntake));
  expect(newIntake.sources[0].role).toBe('asking_price_context');
  expect(render([afterSource], side)).toBe(render([beforeSource], side));
  expect(renderAudit([afterSource])).toBe(renderAudit([beforeSource]));
}

beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', offline.fetch); });
afterEach(() => {
  expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled();
  expect(offline.model).not.toHaveBeenCalled(); expect(offline.mutate).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('eBay Active final DTO is a pure, conservative transport projection', () => {
  it('preserves null, empty, absent versus explicit context values and all envelope diagnostics', () => {
    expect(toEbayActiveVisualFilterResponse(null)).toBeNull();
    for (const filter of [{ listings: [] }, { listings: [], contextListings: [] }, { listings: [], contextListings: undefined },
      { listings: [], contextListings: null }, { listings: [], contextListings: 'malformed-but-preserved' }]) {
      const output = toEbayActiveVisualFilterResponse(freeze(filter) as any);
      expect(output).toEqual(filter);
      expect(Object.hasOwn(output!, 'contextListings')).toBe(Object.hasOwn(filter, 'contextListings'));
    }
    const filter = packet([active()]).visualFilter;
    const output = toEbayActiveVisualFilterResponse(freeze(filter))!;
    const { listings: _oldListings, contextListings: _oldContext, ...oldEnvelope } = filter;
    const { listings: _newListings, contextListings: _newContext, ...newEnvelope } = output;
    expect(newEnvelope).toEqual(oldEnvelope);
    expect(output.reviews).toBe(filter.reviews);
  });

  it('deep-frozen input is unmodified, repeated shaping is idempotent, and malformed rows are not removed', () => {
    const row = active(0, { rawMetadata: { ...bulk(), grade: 'MS65', itemDetails: { customFalse: false } },
      marketplaceCandidate: { title: TITLE, ...bulk(), rawMetadata: { mintMark: 'S', taxes: { huge: true } } } });
    const filter = { listings: [row, null, 'malformed-row', 0, false, ['opaque-array']], contextListings: [active(1)] };
    const original = clone(filter); freeze(filter);
    const output = toEbayActiveVisualFilterResponse(filter)!;
    expect(filter).toEqual(original); expect(output).not.toBe(filter); expect(output.listings).not.toBe(filter.listings);
    expect(output.listings[0]).not.toBe(row); expect(output.listings.slice(1)).toEqual(filter.listings.slice(1));
    expect(toEbayActiveVisualFilterResponse(freeze(output))).toEqual(output);
    expect(row.taxes).toBeDefined(); expect(row.rawMetadata.taxes).toBeDefined();
  });

  it('removes every proven provider bulk key only at row/direct-candidate/raw levels, never inside structured or opaque objects', () => {
    const structured = { ...bulk(), 'Grade (via original listing)': ['MS65'], customField: false };
    const opaque = { ...bulk(), marketplaceCandidate: { custom: 'must remain opaque' }, rawMetadata: { taxes: 'signed bytes' } };
    const direct = { ...bulk(), title: TITLE, structuredMetadata: structured,
      rawMetadata: { ...bulk(), grade: 'MS65', rawMetadata: { ...bulk(), mintMark: 'S' },
        marketplaceCandidate: { obsoleteSnapshot: true }, canonicalCandidate: { obsoleteSnapshot: true } } };
    const row = active(0, { ...bulk(), rawMetadata: { ...clone(direct), canonicalCandidate: { obsoleteSnapshot: true } },
      providerMetadata: { ...clone(direct), marketplaceCandidate: { obsoleteSnapshot: true } },
      marketplaceCandidate: direct, canonicalCandidate: clone(direct), itemDetails: structured, fullItemDetails: JSON.stringify(structured),
      aspects: [{ name: 'taxes', values: ['an identity label in structured aspects, not provider machinery'] }],
      identityApproval: opaque, signedPayload: opaque, visualAudit: opaque, customNested: opaque });
    const output = compact([freeze(row)])[0];
    for (const level of [output, output.marketplaceCandidate, output.canonicalCandidate, output.rawMetadata,
      output.providerMetadata, output.marketplaceCandidate.rawMetadata, output.canonicalCandidate.rawMetadata, output.rawMetadata.rawMetadata]) {
      for (const key of bulkKeys) expect(Object.hasOwn(level, key), `Excluded ${key}`).toBe(false);
    }
    expect(output.marketplaceCandidate.title).toBe(TITLE); expect(output.canonicalCandidate.title).toBe(TITLE);
    for (const raw of [output.rawMetadata, output.providerMetadata, output.marketplaceCandidate.rawMetadata]) {
      expect(Object.hasOwn(raw, 'marketplaceCandidate')).toBe(false); expect(Object.hasOwn(raw, 'canonicalCandidate')).toBe(false);
    }
    for (const key of ['itemDetails', 'fullItemDetails', 'aspects', 'identityApproval', 'signedPayload', 'visualAudit', 'customNested']) {
      expect(output[key]).toBe(row[key]);
    }
    expect(output.marketplaceCandidate.structuredMetadata).toBe(structured);
  });

  it('reduces fixture bytes by removing machinery and prior snapshots, not by shortening descriptions, evidence or eight-photo galleries', () => {
    const description = '<p>Synthetic safety disclosure: altered, cleaned, repaired, replica or incomplete claims remain visible.</p>'.repeat(180);
    const rows = Array.from({ length: 117 }, (_, ordinal) => active(ordinal, {
      description, shortDescription: description, conditionDescription: description,
      taxes: { jurisdictions: 'SYNTHETIC-TAX-MACHINERY'.repeat(2000) },
      shipToLocations: { regions: 'SYNTHETIC-LOCATION-MACHINERY'.repeat(1000) },
      rawMetadata: { description, imageUrls: Array.from({ length: 8 }, (_, index) => `${IMAGE}?raw=${index}`),
        taxes: { jurisdictions: 'SYNTHETIC-TAX-MACHINERY'.repeat(1000) },
        ...(ordinal < 9 ? { marketplaceCandidate: { obsoleteSnapshot: 'SYNTHETIC-PRIOR-CANDIDATE'.repeat(2000) } } : {}) },
    }));
    const filter = { listings: rows.slice(0, 9), contextListings: rows };
    freeze(filter); const output = toEbayActiveVisualFilterResponse(filter)!;
    expect(Buffer.byteLength(JSON.stringify(output))).toBeLessThan(Buffer.byteLength(JSON.stringify(filter)));
    expect(output.contextListings).toHaveLength(117); expect(output.listings).toHaveLength(9);
    for (const [index, row] of output.contextListings.entries()) {
      expect(row.description).toBe(description); expect(row.shortDescription).toBe(description); expect(row.conditionDescription).toBe(description);
      expect(row.rawMetadata.description).toBe(description); expect(row.imageUrls).toEqual(rows[index].imageUrls);
      expect(row.rawMetadata.imageUrls).toEqual(rows[index].rawMetadata.imageUrls);
      expect(row.metadataFieldComparisons).toEqual(rows[index].metadataFieldComparisons);
    }
  });
});

describe('all identity, economic, source and signing facts remain exact', () => {
  it('keeps conflicting independent grade aliases, named mint/grade aspects, custom Other recovery, false/zero/null and wrapper shapes', () => {
    const wrappers = {
      normalizedStructuredMetadata: { year: '1881', mintMark: 'Other', customMintMark: 'S', customFalse: false, customZero: 0, customNull: null },
      structuredMetadata: { numericGrade: '64', gradingState: 'graded' }, soldCompsMetadata: { finalGrade: 'MS66' },
      fullItemDetails: JSON.stringify({ professionalGrade: 'MS67', graded: true, gradingCompany: 'NGC' }),
      itemDetails: { isGraded: false, grade: 'MS65', gameGrade: '9', customUnusual: ['one', false, 0, null] },
      item_details: { mint: 'San Francisco' }, details: { customYear: '1881' },
      itemSpecifics: [{ name: 'Grade (via original listing)', values: ['MS65', 'MS64'] }, { name: 'Graded (via original listing)', values: ['No'] }],
      item_specifics: [{ key: 'Mint Mark', value: 'S' }], localizedAspects: [{ name: 'Brand/Mint', value: 'United States Mint' }],
      specifics: [{ label: 'Strike Type', value: 'Business' }], aspects: [{ propertyName: 'Circulated/Uncirculated', propertyValue: 'Uncirculated' }],
      metadata: { customNovelIdentity: 'must not be whitelisted away', denomination: '$1' },
      rawMetadata: { grade: 'MS63', isGraded: 'Yes', gradingStatus: 'slabbed', certNumber: 'SYNTHETIC-CERT',
        rawMetadata: { mintMark: 'D', customObservedMint: 'independent conflict' }, ...bulk() },
      providerMetadata: { gradeQualifier: 'PL', customFalse: false, customZero: 0, customNull: null },
    };
    const row = active(0, { ...wrappers, grade: 'MS65', numericGrade: '64', finalGrade: 'MS66', professionalGrade: 'MS67', gameGrade: '9',
      isGraded: false, graded: true, gradingStatus: 'raw', gradingState: 'graded', certificationCompany: 'NGC', grader: 'PCGS' });
    const output = compact([freeze(row)])[0];
    expect(readerWitness(output)).toEqual(readerWitness(row));
    expect(determineExplicitGradingState(output).state).toBe('conflicted');
    expect(determineExplicitGradingState(output).observations.length).toBeGreaterThan(10);
    expect(readMetadataValue(extractCandidateStructuredMetadata(output), ['mintMark'])).toBe('S');
    for (const key of Object.keys(wrappers).filter(key => !['rawMetadata', 'providerMetadata'].includes(key))) expect(output[key]).toBe(row[key]);
    expect(output.providerMetadata).toEqual(row.providerMetadata);
    expect(output.normalizedStructuredMetadata).toMatchObject({ customFalse: false, customZero: 0, customNull: null });
    expect(output.rawMetadata.rawMetadata.mintMark).toBe('D');
  });

  it('preserves synthetic opaque signing bytes and all bindings without recursively sanitizing or granting authority', () => {
    const signedText = ' { "taxes": {"value": 0}, "signature": "SYNTHETIC-NONSECRET" }\n';
    const opaque = { taxes: { falseValue: false }, shipToLocations: ['signed nested field'], rawMetadata: { canonicalCandidate: 'opaque' } };
    const fields = {
      id: 'synthetic-id', itemId: 'synthetic-item-id', legacyItemId: 'synthetic-legacy', saleId: 'synthetic-sale-reference-not-a-sale',
      listingId: 'synthetic-listing', lotId: 'synthetic-lot', providerRecordId: 'synthetic-provider-record', sourceRecordId: 'synthetic-source-record',
      candidateId: 'synthetic-candidate', observationId: 'synthetic-observation', canonicalTransactionId: 'synthetic-transaction',
      sourceId: 'ebay_active', sourceLabel: 'eBay Active', sourceAdapter: 'synthetic-adapter', retrievalQuery: 'synthetic query',
      sourceQuery: 'synthetic source query', __tradebiliaQueryTier: 'exact',
      displayCorrelation: { version: 'stage5-display-v1', side: 'item_a', sourceId: 'ebay_active', runId: 'synthetic-run',
        occurrenceKey: 'synthetic-occurrence', requestOccurrenceRef: 'synthetic-request-reference' },
      provenanceToken: 'SYNTHETIC-NONSECRET-TOKEN', signedPayload: signedText, signingAuthority: opaque, signature: 'SYNTHETIC-SIGNATURE',
      identityApproval: { ...opaque, targetFields: { category: 'coins', grade: 'MS65' }, passed: false, unknown: null },
      provenance: { ...opaque, payloadHash: 'SYNTHETIC-HASH', sourceId: 'ebay_active' },
      approvalTarget: { title: TITLE, grade: 'MS65', ...opaque }, approvalTargetImageReference: TARGET_IMAGE,
      targetImageReference: TARGET_IMAGE, reviewedTarget: { image: TARGET_IMAGE }, expectedImageReference: IMAGE,
      sourceRunId: 'synthetic-source-run', retrievedAt: '2026-11-26T05:00:00.000Z', acquiredAt: '2026-11-26T05:00:01.000Z',
      expiresAt: '2026-11-26T06:00:00.000Z', sourceCorrelation: { occurrenceKey: 'unchanged', custom: opaque },
      valuationUse: { use: { code: 'REVIEW_REQUIRED', reasonCodes: ['GRADE_UNCONFIRMED'] }, sourceAdmission: { accepted: false, custom: opaque } },
      candidatePricingLink: { accepted: false, price: 0, opaque }, duplicateStatus: null, auditOmittedByCap: false,
    };
    const row = active(0, { ...fields, marketplaceCandidate: { ...fields, rawMetadata: { ...fields, ...bulk() } },
      canonicalCandidate: { ...fields }, rawMetadata: { ...fields, ...bulk() } });
    const output = compact([freeze(row)])[0];
    for (const key of Object.keys(fields)) {
      expect(output[key]).toBe(row[key]); expect(output.marketplaceCandidate[key]).toBe(row.marketplaceCandidate[key]);
      expect(output.canonicalCandidate[key]).toBe(row.canonicalCandidate[key]); expect(output.rawMetadata[key]).toBe(row.rawMetadata[key]);
    }
    expect(output.signedPayload).toBe(signedText);
    expect(candidateFinalDecision(output)).toEqual(candidateFinalDecision(row));
    expect(summarizeUsedValuationPrices([output])).toEqual(EMPTY_PRICES);
  });

  it('keeps reported auction economics, normalized tax/shipping, condition text, forms and every quantity alias including zero', () => {
    const fields: Row = {
      price: { value: '200.00', currency: 'USD' }, currency: 'USD', soldPrice: null, soldCurrency: null, salePrice: 0, finalPrice: null,
      transactionPrice: null, listingPrice: 200, currentPrice: { value: '199', currency: 'USD' }, current_price: 199,
      currentBidPrice: { value: '150', currency: 'USD' }, minimumPriceToBid: 151, reservePriceMet: false,
      bidCount: 0, uniqueBidderCount: 0, buyingOptions: ['AUCTION'], listingType: 'auction',
      itemEndDate: '2026-12-01T00:00:00.000Z', auctionEndDate: '2026-12-01T00:00:00.000Z', saleStatus: 'active', completed: false, confirmed: false,
      shipping: { basis: 'excluded', amount: 5 }, tax: { basis: 'unknown', amount: 0 }, buyerPremium: 'included',
      sourceEconomics: { reportedPrice: 200, currency: 'USD', shipping: 'excluded', tax: 'unknown', custom: false },
      sourceRelevance: { role: 'asking_price_context', accepted: false }, recency: { ageDays: null }, saleDatePolicy: { status: 'not_a_completed_sale' },
      conditionEvidence: { sources: ['provider-description'], warnings: ['Cleaned, damaged, reproduction disclosure preserved'], sealed: false },
      description: '<p>Full safety description with repairs and reproduction caveats.</p>', shortDescription: 'Not an inferred description',
      conditionDescription: 'Scratches and cleaned surfaces', warnings: ['Unabridged safety warning'],
      category: 'coins', itemType: 'coin_set', productType: 'mint_set', candidateForm: 'set', form: 'whole_product', saleForm: 'bundle',
      productRole: 'collectible', productFormat: 'set', productConfiguration: 'complete', packaging: 'case', packagingType: 'plastic', packageType: 'original',
      sealed: false, factorySealed: false, sealedStatus: 'No', sealStatus: 'No', packageStatus: 'open', completeness: 'complete', complete: true,
      isComplete: true, completeInBox: false, completeBox: false, cib: false, originalPackaging: true, originalBoxIncluded: false,
      lotQuantity: 5, lotSize: 5, quantity: 0, itemCount: 5, numberOfItems: 5, numberOfPins: 0, pinCount: 0,
      numberOfCoins: 5, numberOfCoinsInSet: 5, coinCount: 5, numberOfStamps: 0, stampCount: 0, stampsAttached: false,
      numberOfMovies: 0, movieCount: 0, cardCount: 0, pieceCount: 5, pieces: 5, numberOfPieces: 5,
      setNumber: 'synthetic-set', setType: 'Mint Set', setForm: 'complete', setStatus: 'intact',
      customExtension: { falseValue: false, zero: 0, nullValue: null }, customStockAvailable: 0,
    };
    const row = active(0, { ...fields, marketplaceCandidate: { ...fields, ...bulk(), rawMetadata: { ...fields, ...bulk() } } });
    const output = compact([freeze(row)])[0];
    for (const key of Object.keys(fields)) {
      expect(output[key]).toEqual(fields[key]); expect(output.marketplaceCandidate[key]).toEqual(fields[key]);
      expect(output.marketplaceCandidate.rawMetadata[key]).toEqual(fields[key]);
    }
    expect(readerWitness(output)).toEqual(readerWitness(row));
    expect(summarizeCurrentMarketPrices([output])).toEqual(summarizeCurrentMarketPrices([row]));
    expect(output.saleStatus).toBe('active'); expect(output.completed).toBe(false);
  });

  it.each([0, 1, 2, 4])('does not confuse top-level stock quantity one with nested priced-unit stamp quantity %s', nestedQuantity => {
    const row = active(0, { title: 'Synthetic attached pair of 2 stamps', category: 'stamps', itemType: 'stamp_pair', quantity: 1,
      itemDetails: { quantity: nestedQuantity, stampsAttached: true, stampCount: 2 }, rawMetadata: { ...bulk(), form: 'attached pair' } });
    const target = { category: 'stamps', itemType: 'stamp_pair', quantity: 2, stampsAttached: true, title: 'Synthetic attached stamp pair' };
    const output = compact([freeze(row)])[0];
    expect(attachedStampPairAssessment(target, output)).toEqual(attachedStampPairAssessment(target, row));
    expect(output.quantity).toBe(1); expect(output.itemDetails.quantity).toBe(nestedQuantity);
    expect(extractCandidateStructuredMetadata(output)).toEqual(extractCandidateStructuredMetadata(row));
  });
});

describe('images and deciding receipts keep current-market gates unchanged', () => {
  const imageCases: Array<[string, Row, boolean]> = [
    ['genuinely missing', {}, true],
    ['eight-photo gallery', { imageUrls: Array.from({ length: 8 }, (_, index) => `${IMAGE}?gallery=${index}`) }, false],
    ['secondary only with null primary', { imageUrl: null, images: [{ url: IMAGE }] }, false],
    ['broken secondary URL', { imageUrl: null, galleryImages: [{ src: 'not-a-fetchable-url' }] }, false],
    ['malformed secondary URL object', { images: [{ imageUrl: 'javascript:broken-secondary' }] }, false],
    ['legacy image_url', { image_url: 'broken-but-recorded' }, false],
    ['structured thumbnail', { normalizedStructuredMetadata: { thumbnailUrl: IMAGE } }, false],
    ['JSON nested gallery', { fullItemDetails: JSON.stringify({ imageUrls: [IMAGE] }) }, false],
    ['secondary metadata despite null presentation', { fullItemDetails: { imageUrls: [] }, itemDetails: { images: [IMAGE] } }, false],
  ];
  it.each(imageCases)('%s preserves every reference and never invents the missing-image exception', (_name, fields, eligible) => {
    const row = active(0, { imageUrl: undefined, imageUrls: undefined, visualReviewStatus: 'not_reviewed',
      visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable'), ...fields });
    const output = compact([freeze(row)])[0];
    expect(candidateImageReferences(output)).toEqual(candidateImageReferences(row));
    expect(hasCandidateImageReference(output)).toBe(hasCandidateImageReference(row));
    expect(currentMarketContextAdmission(output)).toEqual(currentMarketContextAdmission(row));
    expect(currentMarketContextAdmission(output).eligible).toBe(eligible);
    expect(candidateFinalDecision(output)).toEqual(candidateFinalDecision(row));
  });

  const holdCases: Array<[string, Row]> = [
    ['partial timed out', { visualExecution: { ...receipt(), state: 'timed_out', reasonCode: 'candidate_timeout', attempts: [attempt('initial', 'timed_out')] } }],
    ['provider outage', { visualExecution: { ...receipt(), state: 'dispatched_inconclusive', reasonCode: 'provider_error', attempts: [attempt('initial', 'error')] } }],
    ['target image unavailable', { visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('target_image_unavailable') }],
    ['selection not reviewed', { visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded') }],
    ['unsettled retry cannot borrow initial match', { visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry', 'started')] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', initialEvidence: { gradeMatches: true } } }],
    ['failed retry cannot borrow initial match', { visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry', 'error')] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'failed', initialVerdict: 'match', initialEvidence: { gradeMatches: true } } }],
    ['retry lacks its own required grading proof', { visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] },
      metadataFieldComparisons: [{ fieldKey: 'grade', targetField: 'Grade', targetValue: 'MS65', candidateValue: 'Unknown', status: 'unknown' }],
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'match', retryVerdict: 'match',
        initialEvidence: { graderVisible: true, numericGradeVisible: true, gradeMatches: true }, finalEvidence: null } }],
    ['objective grading conflict', { evidenceDisposition: 'rejected_objective_conflict', preVisionExclusionReasons: ['Numeric grade differs: target MS65; candidate MS64.'] }],
    ['malformed receipt', { visualExecution: { version: 1, state: 'completed', attempts: null }, visualReviewStatus: 'not_reviewed' }],
  ];
  it.each(holdCases)('%s stays held with full audit, comparisons and attempts unchanged', (_name, patch) => {
    const row = active(0, { ...patch, customAuditEvidence: { taxes: 'not provider baggage', nestedFalse: false } });
    const output = compact([freeze(row)])[0];
    expect(readerWitness(output)).toEqual(readerWitness(row));
    expect(currentMarketContextAdmission(row).eligible).toBe(false); expect(currentMarketContextAdmission(output).eligible).toBe(false);
    expect(output.visualExecution).toBe(row.visualExecution); expect(output.visualAudit).toBe(row.visualAudit);
    expect(output.metadataFieldComparisons).toBe(row.metadataFieldComparisons); expect(output.visualEvidence).toBe(row.visualEvidence);
    expect(summarizeCurrentMarketPrices([output])).toEqual(EMPTY_PRICES);
  });

  it('keeps successful retry final evidence and full nested audit normalizations without changing its match decision', () => {
    const row = active(0, { visualExecution: { ...receipt(), attempts: [attempt(), attempt('high_resolution_retry')] },
      visualAudit: { finalPass: 'high_resolution_retry', retryStatus: 'performed', initialVerdict: 'unreadable', retryVerdict: 'match',
        initialEvidence: { gradeMatches: false }, finalEvidence: { graderVisible: true, numericGradeVisible: true, gradeMatches: true },
        normalizations: { initial: { supplied: 'MS 65' }, final: { supplied: 'MS65' }, taxes: 'opaque audit fact' },
        differences: [{ rationale: 'Full synthetic deciding evidence', customFalse: false }] } });
    const output = compact([freeze(row)])[0];
    expect(currentMarketContextAdmission(output)).toEqual({ eligible: true, basis: 'visual_match' });
    expect(readerWitness(output)).toEqual(readerWitness(row)); expect(output.visualAudit).toBe(row.visualAudit);
  });
});

describe('complete population and actual Item A/B Evidence Review, audit intake and Run Summary', () => {
  it.each(['left', 'right'] as const)('%s retains 117 distinct same-ID/title/price occurrences including all pre-vision exclusions beyond row 100', side => {
    const rows = Array.from({ length: 117 }, (_, ordinal) => active(ordinal, ordinal >= 100 ? {
      evidenceDisposition: 'pre_vision_score_excluded', preVisionExclusionReasons: [`Synthetic retained exclusion ordinal ${ordinal}`],
      visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded'),
    } : {}));
    const before = packet(rows); freeze(before); const after = dtoPacket(before);
    const coordinates = (group: Row[]) => group.map(row => [row.metadataRanking.populationId, row.sourceId,
      row.metadataRanking.occurrenceKey, row.metadataRanking.ordinal, row.itemId, row.title, row.price]);
    expect(coordinates(after.visualFilter.contextListings)).toEqual(coordinates(before.visualFilter.contextListings));
    expect(after.visualFilter.contextListings).toHaveLength(117);
    expect(after.visualFilter.contextListings.slice(100).map((row: Row) => row.evidenceDisposition)).toEqual(Array(17).fill('pre_vision_score_excluded'));
    for (const key of ['listings', 'visualReviewListings', 'preVisionFilter', 'sourcePopulation', 'retrievalCoverage', 'metrics', 'debug', 'query']) expect(after[key]).toBe(before[key]);
    expect(buildEbayVisualReviewListings(after)).toEqual(buildEbayVisualReviewListings(before));
    const mergedBefore = mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(before)], { sourceId: 'ebay_active' });
    const mergedAfter = mergeCandidateDisplayGroups([collectEbayCandidateDisplayOccurrences(after)], { sourceId: 'ebay_active' });
    expect(mergedAfter).toHaveLength(117); expect(retainedFacts(mergedAfter)).toEqual(retainedFacts(mergedBefore));
    expect(compact(mergedAfter)).toEqual(retainedFacts(mergedBefore));
    expect(new Set(mergedAfter.map(row => row.metadataOriginOccurrenceKey)).size).toBe(117);
    expect(summarizeCurrentMarketPrices(mergedAfter)).toEqual({ count: 100, low: 200, high: 200, average: 200 });
    assertConsumersUnchanged(before, after, side);
    const html = render([source(after)], side);
    expect(html.match(/data-candidate-card="true"/g)).toHaveLength(117);
    expect(html).toContain('Run summary · displayed candidates only'); expect(html).toContain('Rank #117');
    expect(mergedAfter.at(-1)?.preVisionExclusionReasons).toEqual(['Synthetic retained exclusion ordinal 116']);
    expect(html).toContain('NOT USED — PRE-REVIEW EXCLUSION'); expect(html).toContain('Based on 100 active listings');
    expect(html).toContain('Based only on 0 candidates'); expect(html).toContain('do not set the primary sold-comps value');
  });

  it.each(['left', 'right'] as const)('%s keeps asking cohorts separate from sold/audit financials with missing photos, held extremes and non-USD prices', side => {
    const rows = [active(0, { price: 220 }), active(1, { price: 180, imageUrl: undefined, imageUrls: undefined,
      visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('candidate_image_unavailable') }),
    active(2, { price: 1, visualReviewStatus: 'rough_match', visualExecution: receipt('rough_match') }),
    active(3, { price: 10000, visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('selection_excluded') }),
    active(4, { price: 5000, currency: 'CAD' }), active(5, { price: 1, currency: undefined })];
    const before = packet(rows); freeze(before); const after = dtoPacket(before);
    assertConsumersUnchanged(before, after, side);
    expect(summarizeCurrentMarketPrices(evidenceReviewCandidates(source(after) as any))).toEqual({ count: 2, low: 180, high: 220, average: 200 });
    const html = render([source(after)], side);
    expect(html).toContain('CURRENT MARKET CONTEXT — CANDIDATE IMAGE UNAVAILABLE');
    expect(html).toContain('Based on 2 active listings'); expect(html).toContain('Based only on 0 candidates');
    expect(html.match(/data-candidate-card="true"/g)).toHaveLength(6);
    expect(html).not.toContain('data-final-decision-code="CURRENT_SALES_PRIMARY"');
  });

  it.each([
    ['partial', 'completed_with_timeout', false], ['error', 'provider_unavailable', false],
    ['loading', 'pending', false], ['error', 'provider_unavailable', true],
  ] as const)('%s/%s preserves outage/partial/pending diagnostics and complete retained evidence (empty=%s)', (status, filterStatus, empty) => {
    const rows = empty ? [] : [active(0, { visualReviewStatus: 'not_reviewed', visualExecution: createNotDispatchedVisualExecution('provider_error'),
      evidenceReasons: ['Synthetic provider outage; no usable deciding evidence'], visualAudit: { initialVerdict: 'unreadable', retryStatus: 'failed', finalEvidence: null } })];
    const before = packet(rows, { error: 'Synthetic request interruption', retrievalCoverage: { complete: false, returned: rows.length } });
    Object.assign(before.visualFilter, { status: filterStatus, timedOutCount: rows.length, deadlineReached: true, note: 'Synthetic response remains unsettled' });
    freeze(before); const after = dtoPacket(before);
    for (const side of ['left', 'right'] as const) assertConsumersUnchanged(before, after, side, status, 'Synthetic provider diagnostic');
    expect(after.visualFilter.status).toBe(filterStatus); expect(after.visualFilter.note).toBe(before.visualFilter.note);
    expect(after.error).toBe(before.error); expect(after.retrievalCoverage).toBe(before.retrievalCoverage);
    const html = render([source(after, status, 'Synthetic provider diagnostic')], 'right');
    expect(html).toContain('Synthetic provider diagnostic');
    if (empty) expect(html).toContain('Provider request failed — candidate count unavailable');
    else if (status === 'partial' || status === 'error') expect(html).toContain('partial/error response retained');
    expect(summarizeCurrentMarketPrices(rows)).toEqual(EMPTY_PRICES);
  });
});
