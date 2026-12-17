import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// No internal application layer is mocked. Unexpected I/O is a test failure,
// even when a production adapter catches the thrown exception.
const offline = vi.hoisted(() => ({ fetch: vi.fn(), model: vi.fn(), denied: [] as string[],
  db: vi.fn(() => { throw new Error('Occurrence regressions forbid DB access'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'sports-card-audit-occurrence-offline-key', appId: 'occurrences-offline' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));

import { buildVisualTargetMetadata, buildDeclaredIdentityReviews, prepareUniversalVisualCandidates,
  buildMetadataFieldComparisons, multiItemLotReason, normalizeVisualSourceCandidate,
  sportsCardSingleVisualScore, sportsCardSetVisualScore, sportsCardUnopenedVisualScore } from './testAiVisualSourceFilter';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';
import { flattenCardsightPricing } from './cardsightAi';
import { assessSoldCompsPreVisionCandidates, filterListingsByGrade, filterListingsByTargetGradingState, testAIRouter } from './testAIRouter';
import { extractCandidateStructuredMetadata } from '../shared/testAiMetadataValues';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { scoreComparable } from './testAiComparableEngine';
import { findMaterialMetadataConflicts } from '../shared/testAiMetadataConflict';
import { assessSportsCardAutograph } from '../shared/testAiSportsCardSubjectEvidence';
import { sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSales } from './testAiMarketEvidence';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';

type Row = Record<string, any>;
type Occurrence = { fixtureId: string; source: string; sourceLabel: string; occurrenceKey: string; audit: string;
  evidenceTier: string; primaryRootCauseId: string; rootCauseIds: string[]; target: Row; candidate: Row; originalHardReason: unknown };
const fixtureText = readFileSync(new URL('./fixtures/sports-card-audit-confirmed.json', import.meta.url), 'utf8');
const fixture = JSON.parse(fixtureText) as { recordCount: number; records: Occurrence[] };
const records = fixture.records;
const NOW = new Date('2026-12-17T02:00:00Z');
const KEY = 'sports-card-audit-occurrence-offline-key';
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const compactKey = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const results: Row[] = [];
const finalOnlyResults: Row[] = [];
const counts = (values: string[]) => Object.fromEntries([...new Set(values)].sort().map(value => [value, values.filter(x => x === value).length]));

// Shallow native DTO union only: a detail payload supplements the same source's
// search summary. Original independent records remain in accepted raw wrappers.
// Never recurse over arbitrary objects; never copy any target field here.
function originalCandidate(record: Occurrence): Row {
  const observations = record.candidate.providerFacts.map((fact: Row) => structuredClone(fact.fields));
  const raw = Object.assign({}, ...observations) as Row;
  const own = record.candidate;
  let dto: Row = { ...raw, title: own.title, url: own.url,
    ...(Object.hasOwn(own, 'description') ? { description: own.description } : {}) };
  if (record.source === 'ebay_active' || record.source === 'sold_comps') {
    const mapped = normalizeEbayMarketplaceCandidate(dto, { sourceId: record.source,
      saleStatus: record.source === 'ebay_active' ? 'active' : 'completed',
      priceBasis: record.source === 'ebay_active' ? 'asking' : 'sold' });
    dto = { ...dto, normalizedListingTitle: mapped.title, normalizedListingTitleCandidates: mapped.titleCandidates,
      normalizedStructuredMetadata: mapped.structuredMetadata, imageUrl: mapped.imageUrl,
      imageUrls: mapped.imageUrls, price: mapped.price, currency: mapped.currency, date: mapped.date };
    // Do not use the converter's USD default as an original currency fact.
    if (!own.currency && !raw.soldCurrency && !raw.price?.currency) dto.currency = null;
  } else if (record.source === 'cardsight_ai') {
    const company = observations.find((row: Row) => Object.hasOwn(row, 'company_name'))?.company_name;
    const grade = observations.find((row: Row) => Object.hasOwn(row, 'grade_value'))?.grade_value;
    const payload = company && grade ? { graded: [{ company_name: company, grades: [{ grade_value: grade, records: [raw] }] }] }
      : { raw: { records: [raw] } };
    const mapped = flattenCardsightPricing(payload, { certificationCompany: company, grade })[0];
    dto = { ...dto, ...mapped, title: own.title, url: own.url };
  } else if (record.source === 'the_card_api') {
    // Match native normalizeSale's price authority: original_price is not sold.
    dto = { ...dto, price: raw.price_usd ?? raw.price ?? null, currency: raw.currency ?? null,
      date: raw.sold_at ?? raw.sale_date ?? null, imageUrl: raw.image_url ?? raw.thumbnail_url ?? null,
      saleStatus: raw.price_confirmed === true ? 'completed' : 'unknown',
      certificationCompany: raw.grader ?? null, confirmed: raw.price_confirmed === true };
  } else if (record.source === 'goldin') {
    dto = { ...dto, price: raw.final_price ?? null, currency: own.currency ?? null,
      date: raw.sold_at ?? raw.end_timestamp ?? null, grade: raw.grade ?? null,
      certificationCompany: raw.grading_company ?? null, imageUrl: own.imageUrl ?? null };
  }
  // Accepted wrappers preserve original named aliases. Transport metadata and
  // description are not relabeled as identity. Quantities stay original/null.
  dto.rawMetadata = { structuredMetadata: observations };
  if (!Object.hasOwn(dto, 'quantity')) dto.quantity = null;
  if (!Object.hasOwn(dto, 'lotQuantity')) dto.lotQuantity = null;
  return dto;
}
function actualTarget(record: Occurrence): Row {
  return { ...structuredClone(record.target), itemDetails: JSON.stringify(record.target.itemDetails) };
}

const causePatterns: Record<string, RegExp> = {
  A: /(?:pre.visual lot|universal quantity|explicit lot|single item versus lot|negative listing signal: lot\/bundle|transaction lot\/bundle)/i,
  B: /(?:pre.visual lot|universal quantity|explicit lot|single item versus lot|negative listing signal: lot\/bundle|transaction lot\/bundle)/i,
  C: /(?:individual card.*target.*set|target.*set.*individual card|product form differs|single.card.*set|set.*single.card)/i,
  D: /(?:series|set(?: name)?|player|athlete) differs/i,
  E: /(?:signature state differs|signed form differs|declared identity conflict.*(?:signed|autograph)|sale declares an autograph)/i,
  F: /grading company (?:differs|conflicts)/i,
  G: /(?:explicit stated grade conflicts|grade (?:differs|conflicts)|grading state differs)/i,
  H: /(?:issue|catalog|card)(?: or catalog)? number.*(?:conflict|differ)|explicit stated issue/i,
  I: /(?:sport|manufacturer) differs/i,
  J: /grading (?:status|state).*?(?:conflict|differ)|target ungraded/i,
  K: /(?:sealed state differs|factory.seal.*differs|seal(?:ed)? state.*opposite|factory.?sealed.*(?:differ|conflict))/i,
  L: /serial.numbered status differs|serial.*(?:conflict|differ)/i,
};
const comparisonFields: Record<string, string[]> = {
  D: ['setname', 'series', 'player'], E: ['autograph', 'signed'], F: ['certificationcompany', 'gradingcompany'],
  G: ['grade'], H: ['cardnumber', 'number'], I: ['sport', 'manufacturer'], J: ['isgraded'],
  K: ['factorysealed', 'sealed'], L: ['serialnumbered'],
};
function evaluate(record: Occurrence) {
  const target = actualTarget(record), dto = originalCandidate(record);
  const targetBefore = digest(target), dtoBefore = digest(dto);
  const metadata = buildVisualTargetMetadata(target);
  const prepared = prepareUniversalVisualCandidates([dto], metadata);
  const declared = buildDeclaredIdentityReviews([dto], metadata);
  const outer = assessSoldCompsPreVisionCandidates({ category: target.category, targetMetadata: metadata,
    listings: [dto], ignoreSubjectiveConditionDifferences: true });
  const scorer = target.itemType === 'single_card' ? sportsCardSingleVisualScore
    : target.itemType === 'card_set' ? sportsCardSetVisualScore : sportsCardUnopenedVisualScore;
  const scoring = scorer(dto, metadata);
  const comparisons = buildMetadataFieldComparisons(metadata, { ...dto, metadataScoreAwards: scoring.awards });
  const targetState = extractIdentityState(target);
  const saleState = extractIdentityState({ title: dto.title, category: 'sports_cards', grade: dto.grade ?? null,
    certificationCompany: dto.certificationCompany ?? null, itemDetails: JSON.stringify(extractCandidateStructuredMetadata(dto)) });
  const finalConflicts = identityStateConflicts(targetState, saleState, false, 'sports_cards');
  const finalScore = scoreComparable(target as any, { ...dto,
    normalizedStructuredMetadata: extractCandidateStructuredMetadata(dto) } as any);
  const gates = [...prepared.contextReasons.values(), ...declared.map(row => row.rationale),
    ...outer.excluded.flatMap(row => row.reasons), multiItemLotReason(dto, metadata)].filter(Boolean) as string[];
  const finalReasons = [...finalConflicts, ...finalScore.reasons, finalScore.exclusionReason].filter(Boolean) as string[];
  const materialConflicts = findMaterialMetadataConflicts(metadata, dto);
  if (record.rootCauseIds.includes('G') && target.grade && !filterListingsByGrade([dto], target.grade, 'sports_cards', target.certificationCompany).length)
    gates.push('Grade conflicts at actual outer filterListingsByGrade');
  if (record.rootCauseIds.includes('J') && !filterListingsByTargetGradingState([dto], false, {
    category: target.category, itemType: target.itemType, title: target.title }).length)
    gates.push('Grading status conflicts at actual outer filterListingsByTargetGradingState for original unknown target');
  const failures = record.rootCauseIds.flatMap(cause => {
    const pattern = causePatterns[cause];
    if (!pattern) return [`Uncovered cause ${cause}`];
    const found = gates.filter(reason => pattern.test(reason));
    // Final identity has its own lot/grade/autograph parser, so do not prove only
    // the source gate. Missing autograph is review, not a false signed conflict.
    if (['A', 'B', 'E', 'F', 'G', 'H', 'J', 'L'].includes(cause)) found.push(...finalReasons.filter(reason => pattern.test(reason)));
    const fields = comparisonFields[cause] ?? [];
    for (const row of comparisons) if (fields.includes(compactKey(row.fieldKey ?? row.targetField)) && row.status === 'different')
      found.push(`comparison ${row.fieldKey ?? row.targetField}: ${row.targetValue} <> ${row.candidateValue}`);
    return found.map(reason => `${cause}: ${reason}`);
  });
  expect(digest(target)).toBe(targetBefore); expect(digest(dto)).toBe(dtoBefore);
  return { target, dto, metadata, gates, materialConflicts, finalReasons, finalScore, scoring, comparisons, failures };
}

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  vi.stubEnv('DATABASE_URL', '');
  offline.fetch.mockImplementation(() => { offline.denied.push('unexpected HTTP'); throw new Error('Deny all HTTP'); });
  offline.model.mockImplementation(() => { offline.denied.push('unexpected model'); throw new Error('Deny all model calls'); });
  vi.stubGlobal('fetch', offline.fetch);
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  try { expect(offline.denied).toEqual([]); expect(offline.db).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled(); }
  finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
afterAll(() => {
  if (!process.env.SPORTS_CARD_AUDIT_RESULTS_DIR) return;
  mkdirSync(process.env.SPORTS_CARD_AUDIT_RESULTS_DIR, { recursive: true });
  writeFileSync(`${process.env.SPORTS_CARD_AUDIT_RESULTS_DIR}/occurrence-matrix.json`, JSON.stringify({
    recordCount: records.length, uniqueFixtureIds: new Set(records.map(row => row.fixtureId)).size,
    uniqueOccurrences: new Set(records.map(row => `${row.source}:${row.occurrenceKey}`)).size,
    auditCounts: counts(records.map(row => row.audit)), evidenceCounts: counts(records.map(row => row.evidenceTier)),
    sourceCounts: counts(records.map(row => row.source)), primaryCauseCounts: counts(records.map(row => row.primaryRootCauseId)),
    taggedCauseCounts: counts(records.flatMap(row => row.rootCauseIds)), executed: results.length,
    failedOccurrences: results.filter(row => row.failures.length).length, finalOnlyResults, externalCalls: { http: 0, model: 0, db: 0 }, results,
  }, null, 2) + '\n');
});

describe('all 233 confirmed source-bound Sports Cards audit occurrences', () => {
  it('has exact immutable 211+22 population and original evidence tiers, with no duplicate occurrence identity', () => {
    expect(fixture.recordCount).toBe(233); expect(records).toHaveLength(233);
    expect(new Set(records.map(row => row.fixtureId)).size).toBe(233);
    expect(new Set(records.map(row => `${row.source}:${row.occurrenceKey}`)).size).toBe(233);
    expect(counts(records.map(row => row.audit))).toEqual({ first: 211, other_sources: 22 });
    expect(counts(records.map(row => row.evidenceTier))).toEqual({ primary: 120, secondary: 91, added_source: 20, final_only: 2 });
    expect(counts(records.flatMap(row => row.rootCauseIds))).toEqual({ A: 92, B: 42, C: 40, D: 54, E: 8, F: 5, G: 10, H: 4, I: 11, J: 1, K: 29, L: 2 });
  });
  it.each(records.map(record => ({ ...record, testKey: `${record.fixtureId}/${record.source}/${record.occurrenceKey}` })))
   ('$testKey removes every tagged false cause without inventing Match or changing originals', record => {
      const before = digest(record), observationBefore = digest(record.candidate.providerFacts);
      const result = evaluate(record);
      // Parsing/gates/scoring do not mutate the fixture, target or original DTO.
      expect(digest(record)).toBe(before); expect(digest(record.candidate.providerFacts)).toBe(observationBefore);
      expect(record.target).toEqual(JSON.parse(fixtureText).records.find((row: Occurrence) => row.fixtureId === record.fixtureId).target);
      expect(result.dto.title).toBe(record.candidate.title); expect(result.dto.url).toBe(record.candidate.url);
      expect(result.dto.identityApproval).toBeUndefined(); expect(result.dto.visualReviewFinalDecision).toBeUndefined();
      expect(Number.isFinite(result.scoring.score)).toBe(true); expect(result.comparisons.length).toBeGreaterThan(0);
      for (const row of result.comparisons) if (row.status === 'unknown') expect(row.rankingContribution?.awardedPoints ?? 0).toBe(0);
      const quantity = normalizeVisualSourceCandidate(result.dto).quantity;
      if (quantity !== null) expect(quantity).toBeGreaterThan(0);
      // Gate cardinality and typed conflict fields make this assertion independent
      // of the prose patterns above. Only these original, independently opposing
      // facts may remain held; Unknown images/economics still require later review.
      if (record.fixtureId === 'SC-122') {
        expect(result.gates.length).toBeGreaterThan(0);
        expect(result.materialConflicts.some(conflict => conflict.field === 'sport')).toBe(true);
      } else if (['SC-133', 'SC-135'].includes(record.fixtureId)) {
        expect(result.gates.length).toBeGreaterThan(0);
        expect(assessSportsCardAutograph(result.dto).state).toBe('conflicted');
      } else {
        expect(result.gates, `${record.fixtureId}: unexpected surviving source gate`).toEqual([]);
        expect(result.materialConflicts, `${record.fixtureId}: unexpected surviving typed conflict`).toEqual([]);
      }
      results.push({ fixtureId: record.fixtureId, source: record.source, occurrenceKey: record.occurrenceKey,
        rootCauseIds: record.rootCauseIds, failures: result.failures, independentGates: result.gates,
        materialConflicts: result.materialConflicts, finalReasons: result.finalReasons, score: result.scoring.score, comparisons: result.comparisons });
      expect(result.failures, JSON.stringify({ fixtureId: record.fixtureId, tagged: record.rootCauseIds,
        failures: result.failures, independentGates: result.gates, finalReasons: result.finalReasons })).toEqual([]);
    });

  it('retains Card API 150 original ask as unconfirmed, not a realized sale or fabricated quantity', () => {
    const record = records.find(row => row.fixtureId === 'OS-002')!;
    const dto = originalCandidate(record);
    expect(record.candidate.providerFacts[0].fields).toMatchObject({ original_price: 150, price: null, price_usd: null, price_confirmed: false, sold_at: null });
    expect(dto.price).toBeNull(); expect(dto.confirmed).toBe(false); expect(dto.lotQuantity).toBeNull(); expect(dto.quantity).toBeNull();
    const target = actualTarget(record); const score = scoreComparable(target as any, dto);
    expect(score.accepted).toBe(false);
  });

  const baseTarget = { title: '1980 Topps Rickey Henderson #482 PSA 7', category: 'sports_cards', itemType: 'single_card',
    grade: '7', certificationCompany: 'PSA', itemDetails: JSON.stringify({ player: 'Rickey Henderson', cardNumber: '482',
      manufacturer: 'Topps', setName: 'Topps', year: '1980', sport: 'Baseball', autograph: 'no', quantity: '1', isGraded: 'yes' }) };
  const baseCandidate = { title: '1980 Topps Rickey Henderson #482 PSA 7', grade: '7', certificationCompany: 'PSA',
    itemDetails: { player: 'Rickey Henderson', cardNumber: '482', manufacturer: 'Topps', setName: 'Topps',
      year: '1980', sport: 'Baseball', autograph: 'no', isGraded: 'yes' }, quantity: null, lotQuantity: null };
  const controls: Array<{ label: string; patch: Row; pattern: RegExp }> = [
    { label: 'real lot of 2', patch: { title: 'Lot of 2 1980 Topps Rickey Henderson #482 PSA 7' }, pattern: /lot|quantity/i },
    { label: 'nested quantity 2', patch: { itemDetails: { ...baseCandidate.itemDetails, quantity: 2 } }, pattern: /lot|quantity/i },
    { label: 'set versus single', patch: { title: '1980 Topps Baseball Complete Set', itemType: 'card_set' }, pattern: /set|form|lot/i },
    { label: 'actual other grade', patch: { title: '1980 Topps Rickey Henderson #482 PSA 8', grade: '8' }, pattern: /grade/i },
    { label: 'actual other grader', patch: { title: '1980 Topps Rickey Henderson #482 SGC 7', certificationCompany: 'SGC' }, pattern: /company|grader/i },
    { label: 'actual other athlete', patch: { itemDetails: { ...baseCandidate.itemDetails, player: 'Nolan Ryan' } }, pattern: /player/i },
    { label: 'actual other year', patch: { title: '1981 Topps Rickey Henderson #482 PSA 7', itemDetails: { ...baseCandidate.itemDetails, year: '1981' } }, pattern: /year/i },
    { label: 'actual other sport', patch: { itemDetails: { ...baseCandidate.itemDetails, sport: 'Basketball' } }, pattern: /sport/i },
    { label: 'actual autograph', patch: { title: '1980 Topps Rickey Henderson #482 Signed PSA 7', itemDetails: { ...baseCandidate.itemDetails, autograph: 'yes' } }, pattern: /signed|autograph|signature/i },
  ];
  it.each(controls)('genuine negative control $label remains blocking at actual gates', ({ patch, pattern }) => {
    const dto = { ...structuredClone(baseCandidate), ...structuredClone(patch) };
    const metadata = buildVisualTargetMetadata(baseTarget);
    const reasons = [...prepareUniversalVisualCandidates([dto], metadata).contextReasons.values(),
      ...buildDeclaredIdentityReviews([dto], metadata).map(row => row.rationale), multiItemLotReason(dto, metadata)].filter(Boolean);
    expect(reasons.length, JSON.stringify(dto)).toBeGreaterThan(0); expect(reasons.join('\n')).toMatch(pattern);
  });
  it.each(['Opened', 'Resealed', 'Broken Seal', 'BBCE'])('genuine unopened-product control %s retains its independent seal/certification hold', claim => {
    const target = { title: '1987 Topps Baseball Wax Box', category: 'sports_cards', itemType: 'unopened_product',
      itemDetails: { manufacturer: 'Topps', year: '1987', sport: 'Baseball', productFormat: 'Box', factorySealed: 'yes', authenticationIncluded: 'no' } };
    const dto = { title: `1987 Topps Baseball Wax Box ${claim}`, itemDetails: { manufacturer: 'Topps', year: '1987', sport: 'Baseball', productFormat: 'Box' } };
    const reasons = buildDeclaredIdentityReviews([dto], buildVisualTargetMetadata(target)).map(row => row.rationale);
    expect(reasons.length).toBeGreaterThan(0); expect(reasons.join('\n')).toMatch(/seal|opened|certification|BBCE/i);
  });
});

// Exact captures are NOT assigned synthetic Match. These final-only rows retain
// their known Inconclusive/not-reached state and receive restrictive source facts.
describe('two exact final-only Goldin records through actual signing, intake, audit and SSR', () => {
  it.each(records.filter(record => record.evidenceTier === 'final_only'))('$fixtureId keeps review but loses false final lot identity', async record => {
    const before = digest(record); const target = actualTarget(record); const dto = originalCandidate(record);
    const original = record.candidate.providerFacts[0].fields;
    const targetState = extractIdentityState(target);
    const saleState = extractIdentityState({ title: dto.title, category: 'sports_cards', grade: original.grade,
      certificationCompany: original.grading_company, itemDetails: JSON.stringify({ ...extractCandidateStructuredMetadata(dto), description: record.candidate.description }) });
    const conflicts = identityStateConflicts(targetState, saleState, false, 'sports_cards');
    // Do all runtime layers before asserting the expected repair, so pre-fix runs
    // genuinely exercise final intake/normalization/profile/SSR too.
    const sourceRow: Row = { ...dto, sourceId: 'goldin', sourceAdapter: 'goldin', marketplace: 'Goldin', originMarketplace: 'Goldin',
      sourceLabel: record.sourceLabel, saleId: original.lot_id, price: record.candidate.displayPrice,
      currency: 'USD', date: original.end_timestamp, saleStatus: 'completed', priceBasis: 'closed', buyerPremium: 'included',
      saleForm: null, lotQuantity: null, evidenceDisposition: 'context_only', visualRequirement: 'required',
      visualReviewStatus: record.fixtureId === 'OS-001' ? 'unreadable' : 'not_reviewed',
      ...(record.fixtureId === 'OS-001' ? { visualReviewFinalDecision: 'inconclusive' } : {}),
      visualReviewRationale: record.fixtureId === 'OS-001' ? 'Original captured decision remains Inconclusive; no new image evidence is asserted.'
        : 'Original candidate image was not reached by the bounded adaptive review window; no new decision is asserted.' };
    const seal = sealCanonicalObservation('goldin', sourceRow, { acquiredAt: NOW, signingKey: KEY });
    const row = wire({ ...sourceRow, ...seal });
    expect(verifyCanonicalObservation(row, { now: NOW, signingKey: KEY }).verified).toBe(true);
    const normalized = normalizeAnalysisMarketSales([row], NOW, { target: target as any, signingKey: KEY });
    expect(normalized).toHaveLength(1);
    const packet = { sales: [], context: [row], audit: { ledger: [row] } };
    const runId = `exact-final-${record.fixtureId}`;
    const intake = buildItemAuditSubmission([{ id: 'goldin', label: record.sourceLabel, kind: 'market_completed', packet }], runId);
    expect(intake.submitted).toHaveLength(1);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
    const auditTarget = Object.fromEntries(Object.entries(target).filter(([key]) =>
      ['title', 'category', 'itemType', 'grade', 'condition', 'certificationCompany', 'itemDetails', 'approvalTargetImageReference'].includes(key)));
    const audit = await caller.auditItemValuation(wire({ item: auditTarget, sales: intake.submitted }) as any);
    const profile = audit.snapshot.profile;
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome: {
      side: 'item_a', requestRunId: runId, submitted: wire(intake.submitted), analysisRunId: audit.analysisRunId, finalRows: profile.comparables },
      children: createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: record.sourceLabel }) }));
    finalOnlyResults.push({ fixtureId: record.fixtureId, conflicts, row, profile: profile.comparables, html });
    expect(digest(record)).toBe(before); expect(profile.primaryValue).toBeNull(); expect(profile.authoritativeSaleCount).toBe(0);
    expect(profile.comparables[0].identityApproval).toBeUndefined(); expect(html).not.toContain('USED IN VALUATION');
    const falseLot = [...conflicts, ...profile.comparables[0].reasons].filter(reason => /single item versus lot|negative listing signal: lot\/bundle|transaction lot/i.test(reason));
    expect(falseLot, JSON.stringify({ conflicts, final: profile.comparables[0], html })).toEqual([]);
    expect(profile.comparables[0].valuationUse?.use.code).toBe('REVIEW_REQUIRED');
    expect(html).toMatch(/NOT USED — REVIEW (?:REQUIRED|UNRESOLVED)/);
    expect(html).not.toContain('NOT USED — HARD EXCLUSION');
    expect(candidateFinalDecision(profile.comparables[0] as any).code).not.toBe('FINAL_HARD_EXCLUDED');
  });
});
