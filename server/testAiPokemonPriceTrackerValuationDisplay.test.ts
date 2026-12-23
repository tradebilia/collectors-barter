import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../client/src/lib/trpc', () => ({ trpc: {} }));
import { TestAiPokemonPriceTrackerGradeReference } from '../client/src/components/test-ai/TestAiPokemonPriceTrackerGradeReference';
import { POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID, pokemonPriceTrackerAnalysisSales,
  pokemonPriceTrackerAuditPacket, pokemonPriceTrackerSalesObservation,
  TestAiPokemonPriceTrackerSales } from '../client/src/components/test-ai/TestAiPokemonPriceTrackerSales';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';
import { pokemonPriceTrackerReferenceFields } from '../shared/testAiPokemonPriceTracker';
import { evidenceReviewCandidates } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { candidateDisplayIdentity } from '../shared/testAiCandidateLedger';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';

type Row = Record<string, any>;
const target = { title: '2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7', category: 'pokemon',
  grade: '7', certificationCompany: 'BGS', itemDetails: { cardName: 'Rayquaza', cardNumber: 'SL10',
    setName: 'Call of Legends', finish: 'Holo', language: 'English' } };
const catalog = { name: 'Rayquaza (Shiny)', cardNumber: 'SL10', setName: 'Call of Legends', imageUrl: 'https://catalog.example.test/never-sale.jpg',
  prices: { primaryPrinting: 'Holofoil', market: 98765 }, priceHistory: [{ date: '2026-12-18', market: 98765 }] };
const reference = { label: 'BGS 7', status: 'available' as const,
  summary: { count: 400, averagePrice: 98765, medianPrice: 98765, minPrice: 80000, maxPrice: 99999 },
  individualListingsStatus: 'not_returned' as const, soldListings: [], message: 'Provider grade summary only.' };
const row = (patch: Row = {}): Row => ({ title: target.title, price: 1744.3, currency: 'USD', date: '2026-12-18T00:00:00.000Z',
  sourceId: 'pokemon_price_tracker', sourceAdapter: 'pokemon_price_tracker', sourceEndpoint: 'soldListings',
  originMarketplace: 'ebay', marketplace: 'ebay', saleId: '123456789012', url: 'https://www.ebay.com/itm/123456789012?utm_source=ppt',
  recency: 'recent', saleStatus: 'completed', priceBasis: 'sold', evidenceDisposition: 'valuation_eligible',
  visualRequirement: 'required', visualReviewStatus: 'match', visualReviewFinalDecision: 'match',
  provenanceToken: 'transport-test-token-not-an-approval', imageUrl: 'https://listing.example.test/actual.jpg',
  metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:0', ...patch });
const packet = (patch: Row = {}): Row => ({ status: 'success', selected: { exactIdentity: true, card: catalog }, detail: catalog,
  gradeReference: reference, sales: [], context: [],
  valuationWindow: { days: 365, start: '2025-12-22T00:00:00.000Z', asOf: '2026-12-22T00:00:00.000Z',
    status: 'individual_listings_not_returned', returned: 0, recent: 0, historical: 0, held: 0, malformed: 0 }, ...patch });
const observations = (data: Row) => [
  { id: 'pokemon_price_tracker', label: 'Pokémon Price Tracker', kind: 'reference' as const, status: 'success' as const,
    fields: pokemonPriceTrackerReferenceFields(data) },
  pokemonPriceTrackerSalesObservation(data),
];
const auditSources = (data: Row) => observations(data).map(source => ({ ...source,
  packet: source.id === POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID ? pokemonPriceTrackerAuditPacket(data) : undefined }));

describe('Pokémon Price Tracker dated-sale client display and intake', () => {
  it('keeps Free-plan summaries, histories, guide values and catalog images out of all sale intake', () => {
    const data = packet();
    const before = JSON.stringify(data);
    expect(pokemonPriceTrackerAnalysisSales(data)).toEqual([]);
    expect(pokemonPriceTrackerAuditPacket(data)).toEqual({ sales: [], context: [] });
    const summary = normalizeTestAiEvidence(target, observations(data));
    expect(summary.guideAnchors).toEqual([]);
    expect(summary.evidenceSufficiency.completedSaleCount).toBe(0);
    expect(summary.sourceDecisions?.every(source => source.accepted === 0 && source.currentValue === 0)).toBe(true);
    expect(buildItemAuditSubmission(auditSources(data)).submitted).toEqual([]);
    const html = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerSales, { packet: data }));
    expect(html).toContain('This does not mean zero sales');
    expect(html).toContain('no summary prices or lifetime counts are converted');
    expect(html).not.toContain('98765'); expect(html).not.toContain('never-sale.jpg');
    expect(JSON.stringify(data)).toBe(before);
  });

  it('preserves actual provider row IDs, URLs, currency, venue, date, image and provenance without browser defaults', () => {
    const ebay = row(), fanatics = row({ saleId: 'fanatics-2', originMarketplace: 'fanatics', marketplace: 'fanatics',
      url: 'https://www.fanaticscollect.com/weekly/lot-2', metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:1' });
    const data = packet({ sales: [ebay, fanatics] });
    const transported = pokemonPriceTrackerAnalysisSales(data);
    expect(transported).toEqual([ebay, fanatics]);
    expect(transported[0]).toBe(ebay); expect(transported[1]).toBe(fanatics);
    expect(pokemonPriceTrackerAnalysisSales(data, false)).toEqual([]);
    expect(pokemonPriceTrackerAnalysisSales({ gradeReference: { soldListings: [ebay] }, detail: { ebay: { soldListings: { bgs7: [ebay] } } } })).toEqual([]);
    expect(pokemonPriceTrackerAnalysisSales({ sales: [row({ sourceAdapter: 'sold_comps' }), row({ sourceEndpoint: 'marketplace' }), { title: 'raw row' }] })).toEqual([]);
  });

  it('never deduplicates by title/price or invents provider rows from a grade range', () => {
    const first = row(), second = row({ saleId: '123456789099', url: 'https://www.ebay.com/itm/123456789099',
      metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:1' });
    const data = packet({ sales: [first, second] });
    expect(first.title).toBe(second.title); expect(first.price).toBe(second.price);
    expect(pokemonPriceTrackerAnalysisSales(data)).toEqual([first, second]);
    expect(buildItemAuditSubmission(auditSources(data)).submitted.map(sale => sale.saleId).sort()).toEqual(['123456789012', '123456789099']);
    expect(pokemonPriceTrackerAnalysisSales(packet({ gradeReference: { ...reference,
      summary: { ...reference.summary, count: 9999999, minPrice: 1, maxPrice: 999999999, averagePrice: 12345 } } }))).toEqual([]);
  });

  it('separates current and historic source buckets and never uses lifetime reference amounts', () => {
    const recent = row();
    const historical = row({ saleId: 'historic-2', date: '2024-06-01T00:00:00.000Z', price: 900, recency: 'historical', evidenceDisposition: 'context_only',
      metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:1' });
    const held = row({ saleId: 'held-3', date: null, recency: 'undated', price: null, evidenceDisposition: 'context_only',
      metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:2' });
    const data = packet({ sales: [recent, historical], context: [held] });
    const observation = pokemonPriceTrackerSalesObservation(data);
    expect(observation.id).toBe('pokemon_price_tracker_sales');
    expect(observation.market).toMatchObject({ returnedRecordCount: 3, completedSaleCount: 2,
      analyzerSubmittedSaleCount: 2, currentValueSaleCount: 1, historicalTrendSaleCount: 1,
      currentValuePrices: [1744.3], historicalTrendPrices: [900], undatedSaleCount: 1 });
    const summary = normalizeTestAiEvidence(target, observations(data));
    expect(summary.sourceDecisions?.find(source => source.id === 'pokemon_price_tracker')).toMatchObject({ completed: 0, accepted: 0 });
    expect(summary.sourceDecisions?.find(source => source.id === 'pokemon_price_tracker_sales')).toMatchObject({ currentValue: 1, historicalTrend: 1 });
    expect(summary.reviewFlags.filter(flag => flag.kind === 'material')).toEqual([]);
    expect(JSON.stringify(observation)).not.toContain('98765');
    expect(pokemonPriceTrackerAnalysisSales(data)).toEqual([recent, historical]);
  });

  it('gives standalone Item A exactly one sale population, preserving true provider ownership and held explanations', () => {
    const recent = row(), held = row({ saleId: 'held-2', evidenceDisposition: 'context_only',
      metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:1' });
    const data = packet({ sales: [recent], context: [held], visualFilter: { listings: [row()], contextListings: [row()] },
      raw: { detail: { data: { ebay: { soldListings: { bgs7: [row()] } } } } } });
    const sources = auditSources(data);
    expect(evidenceReviewCandidates(sources[0])).toEqual([]);
    expect(evidenceReviewCandidates(sources[1])).toHaveLength(2);
    const intake = buildItemAuditSubmission(sources, 'ppt-final-audit');
    expect(intake.submitted).toHaveLength(2);
    expect(intake.submitted.map(sale => sale.saleId).sort()).toEqual(['123456789012', 'held-2']);
    expect(intake.submitted.every(sale => sale.sourceId === 'pokemon_price_tracker'
      && sale.sourceAdapter === 'pokemon_price_tracker' && sale.sourceEndpoint === 'soldListings')).toBe(true);
    expect(intake.submitted.find(sale => sale.saleId === recent.saleId)?.provenanceToken).toBe(recent.provenanceToken);
    expect(intake.submitted.find(sale => sale.saleId === held.saleId)?.evidenceDisposition).toBe('context_only');
    expect(intake.submitted.every(sale => candidateDisplayIdentity(sale).sourceId === 'pokemon_price_tracker')).toBe(true);
    expect(intake.submitted.every(sale => sale.displayCorrelation.sourceId === 'pokemon_price_tracker')).toBe(true);
  });

  it('renders real sale images, venue, dates and separate pricing-use facts without a catalog-photo fallback', () => {
    const data = packet({ sales: [row({ imageUrl: null })], context: [row({ saleId: 'historic-2', date: '2024-01-01', recency: 'historical',
      imageUrl: 'https://listing.example.test/actual.jpg', evidenceDisposition: 'context_only',
      metadataOriginOccurrenceKey: 'pokemon_price_tracker:display-test:occ:1' })],
      valuationWindow: { ...packet().valuationWindow, status: 'ready', returned: 2, recent: 1, historical: 1, held: 1 } });
    const html = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerSales, { packet: data, targetImageUrl: 'https://target.example.test/front.jpg' }));
    expect(html).toContain('rolling 365 days'); expect(html).toContain('2026-12-18'); expect(html).toContain('ebay');
    expect(html).toContain('2025-12-22T00:00:00.000Z'); expect(html).toContain('2026-12-22T00:00:00.000Z');
    expect(html).toContain('Provider rows returned: 2'); expect(html).toContain('recent: 1'); expect(html).toContain('historical: 1');
    expect(html).toContain('Candidate unavailable'); expect(html).toContain('listing.example.test/actual.jpg');
    expect(html).not.toContain('catalog.example.test/never-sale.jpg');
    for (const label of ['Execution', 'Identity result', 'Pricing use', 'final audit determines pricing use', 'Held/context only']) expect(html).toContain(label);
    expect(html).not.toContain('Accepted for valuation');
  });

  it('resolves final audit pricing facts through the real provider ID, never the separate observation ID or stale source eligibility', () => {
    const sale = row();
    const data = packet({ sales: [sale] });
    const intake = buildItemAuditSubmission(auditSources(data), 'ppt-current-run');
    const submitted = intake.submitted[0];
    const final = { ...submitted, valuationUse: { auditRef: { side: 'item_a', analysisRunId: 'ppt-server-run',
      intakeOrdinal: 0, displayCorrelation: submitted.displayCorrelation,
      sourceCorrelation: { metadataOriginOccurrenceKey: sale.metadataOriginOccurrenceKey } },
      use: { code: 'OUTLIER_EXCLUDED', primaryMarketSales: false, reasonCodes: [] }, identityAdmission: {}, selection: 'selected_pre_outlier' } };
    const outcome = { side: 'item_a' as const, requestRunId: 'ppt-current-run', submitted: intake.submitted,
      finalRows: [final], analysisRunId: 'ppt-server-run' };
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
      children: createElement(TestAiPokemonPriceTrackerSales, { packet: data }) }));
    expect(html).toContain('Outlier excluded');
    expect(html).not.toContain('Used in direct valuation');
    expect(html).not.toContain('unresolved final');
    const stale = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_b', outcome,
      children: createElement(TestAiPokemonPriceTrackerSales, { packet: data }) }));
    expect(stale).not.toContain('Outlier excluded');
  });

  it.each(['target_grade_unavailable', 'catalog_unavailable', 'malformed_listings'])('shows %s as a hold, not fabricated zero-value support', status => {
    const data = packet({ valuationWindow: { ...packet().valuationWindow, status } });
    const html = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerSales, { packet: data }));
    expect(html).toContain(status.replace(/_/g, ' ')); expect(html).not.toContain('$0.00');
    expect(pokemonPriceTrackerAnalysisSales(data)).toEqual([]);
  });

  it('keeps old grade-reference wording for Free fixtures and makes returned records a separate guarded path', () => {
    const free = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerGradeReference, { reference }));
    for (const wording of ['Business-plan-only', 'This does not mean zero sales', 'do not enter Tradebilia valuation']) expect(free).toContain(wording);
    expect(free).toContain('Tracked sales (provider count) — lifetime'); expect(free).toContain('not a rolling 365-day summary');
    const paid = renderToStaticMarkup(createElement(TestAiPokemonPriceTrackerGradeReference, { reference: { ...reference,
      individualListingsStatus: 'returned', soldListings: [row()] } }));
    expect(paid).toContain('separate individual dated-sales panel'); expect(paid).toContain('final server audit determines pricing use');
    expect(paid).not.toContain('not admitted as valuation candidates');
  });

  it('wires both query/cache and trade-intake branches, actual visual review, and Item A packet ownership', () => {
    const source = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
    const queries = source.slice(source.indexOf('  const leftPokemonPriceTrackerQuery ='), source.indexOf('  const leftTheCardApiQuery ='));
    expect(queries.match(/lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION/g)).toHaveLength(4);
    expect(queries).toContain('imageUrl: leftItem.primaryPhotoUrl, visualProvider');
    expect(queries).toContain('imageUrl: rightItem.primaryPhotoUrl, visualProvider');
    expect(source).toContain("pokemonPriceTrackerAnalysisSales(leftPokemonPriceTrackerData, leftSources.has('pokemon_price_tracker'))");
    expect(source).toContain("pokemonPriceTrackerAnalysisSales(rightPokemonPriceTrackerData, rightSources.has('pokemon_price_tracker'))");
    expect(source).toContain('leftPokemonPriceTrackerData={leftPokemonPriceTrackerDisplay.data}');
    expect(source).toContain('rightPokemonPriceTrackerData={rightPokemonPriceTrackerDisplay.data}');
    expect(source).toContain('[POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID]: pokemonPriceTrackerAuditPacket(pokemonPriceTrackerData)');
    expect(source).toContain('[POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID]: sourcePending.pokemon_price_tracker');
    expect(source).toContain('<TestAiPokemonPriceTrackerSales packet={data} targetImageUrl={item.primaryPhotoUrl} />');
    const panel = source.slice(source.indexOf('function PokemonPriceTrackerSection('), source.indexOf('function TheCardApiSection('));
    expect(panel).not.toContain('<MarketplaceVisualReview');
    const renderer = readFileSync(new URL('../client/src/components/test-ai/TestAiPokemonPriceTrackerSales.tsx', import.meta.url), 'utf8');
    expect(renderer).toContain('<TestAiVisualReviewRow listing={row} targetImageUrl={targetImageUrl} />');
    expect(source).toContain("id: 'pokemon_price_tracker', label: 'Pokémon Price Tracker', kind: 'reference'");
  });
});
