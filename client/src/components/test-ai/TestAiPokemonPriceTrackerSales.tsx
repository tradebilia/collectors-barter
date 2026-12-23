import type { EvidenceSourceObservation } from '../../../../shared/testAiEvidenceNormalization';
import { sourceEvidenceStatus } from '../../../../shared/testAiSourceDisplay';
import { candidateDisplayKey } from '../../../../shared/testAiCandidateLedger';
import { TestAiVisualReviewRow } from '../TestAiCandidateStatus';

/** Observation ID only: every transported row retains its real provider adapter. */
export const POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID = 'pokemon_price_tracker_sales';
const ownRows = (value: unknown): any[] => Array.isArray(value) ? value.filter(row => row && typeof row === 'object'
  && row.sourceId === 'pokemon_price_tracker' && row.sourceAdapter === 'pokemon_price_tracker'
  && row.sourceEndpoint === 'soldListings') : [];

/** Transport only the server's actual sales partition; never reconstruct provider rows. */
export function pokemonPriceTrackerAnalysisSales(packet: any, enabled = true): any[] {
  return enabled ? ownRows(packet?.sales) : [];
}

/** Final mapped partitions only; raw catalog/visual projections never refill audit intake. */
export function pokemonPriceTrackerAuditPacket(packet: any) {
  return { sales: ownRows(packet?.sales), context: ownRows(packet?.context) };
}

export function pokemonPriceTrackerSalesObservation(packet: any): EvidenceSourceObservation {
  const sales = pokemonPriceTrackerAnalysisSales(packet);
  const context = ownRows(packet?.context);
  const recent = sales.filter(row => row.recency === 'recent' && row.evidenceDisposition === 'valuation_eligible');
  const historical = sales.filter(row => row.recency === 'historical');
  const submitted = [...recent, ...historical];
  const prices = (rows: any[]) => rows.flatMap(row => typeof row.price === 'number' && Number.isFinite(row.price)
    && row.price > 0 && row.currency === 'USD' ? [row.price] : []);
  return {
    id: POKEMON_PRICE_TRACKER_SALES_OBSERVATION_ID, label: 'Pokémon Price Tracker — individual sales',
    kind: 'market_completed', role: recent.length ? 'valuation_candidate' : 'historical_context',
    status: sourceEvidenceStatus(packet), visualAnalysisRequired: true,
    market: {
      returnedRecordCount: sales.length + context.length,
      completedSaleCount: sales.filter(row => row.saleStatus === 'completed').length,
      analyzerSubmittedSaleCount: submitted.length, analyzerSubmittedPrices: prices(submitted),
      currentValueSaleCount: recent.length, historicalTrendSaleCount: historical.length,
      currentValuePrices: prices(recent), historicalTrendPrices: prices(historical),
      historicalSaleCount: historical.length,
      undatedSaleCount: context.filter(row => !row.date || row.recency === 'undated').length,
      analyzerRecords: submitted.map((row, index) => ({
        id: String(row.saleId ?? row.url ?? `ppt-display-occurrence-${index}`), title: String(row.title ?? 'Untitled sale'),
        price: typeof row.price === 'number' && Number.isFinite(row.price) && row.price > 0 ? row.price : null,
        currency: row.currency ?? null, date: row.date ?? null, url: row.url ?? null,
        bucket: row.recency === 'historical' ? 'historical_trend' : 'current_value',
      })),
    },
    message: 'Actual individual sold listings only. Current-value candidates use the rolling 365-day window; older sales are historical context. Source eligibility is not final pricing use. Provider grade summaries, history, and guide prices remain reference only.',
  };
}

export function TestAiPokemonPriceTrackerSales({ packet, targetImageUrl }: { packet: any; targetImageUrl?: string | null }) {
  const sales = pokemonPriceTrackerAnalysisSales(packet);
  const context = ownRows(packet?.context);
  const window = packet?.valuationWindow;
  const rows = [...sales, ...context];
  return <section className="space-y-2 rounded border border-cyan-700/30 bg-cyan-950/15 p-2" aria-label="Pokémon Price Tracker individual dated sales">
    <h3 className="text-[10px] font-semibold uppercase text-cyan-200">Individual dated sales — rolling 365 days</h3>
    <p className="text-[9px] text-gray-400">Only actual provider sale rows are candidates. Older dated sales remain historical context; missing or invalid dates and unresolved financial facts are held. Final identity, grade/grader, language, printing, quantity, currency, duplicate, visual and server-provenance checks still apply.</p>
    {window ? <div className="space-y-1 text-[9px] text-cyan-100">
      <p>Window: {window.start || 'Unknown'} to {window.asOf || 'Unknown'} · {window.days} days · status: {String(window.status).replace(/_/g, ' ')}</p>
      <p>Provider rows returned: {window.returned} · recent: {window.recent} · historical: {window.historical} · held: {window.held} · malformed: {window.malformed}</p>
      {window.status === 'individual_listings_not_returned' && <p className="text-amber-200">Individual sold listings were not returned on this API response/plan. This does not mean zero sales; no summary prices or lifetime counts are converted into candidates.</p>}
      {window.status === 'target_grade_unavailable' && <p className="text-amber-200">The exact target grader and grade could not be established. Another grade is not substituted.</p>}
      {window.status === 'catalog_unavailable' && <p className="text-amber-200">Exact catalog identity is unavailable; individual sale admission is not established.</p>}
      {window.status === 'malformed_listings' && <p className="text-amber-200">Some individual listing data is malformed. Retained rows and holds are shown; this is not a completed empty search.</p>}
    </div> : <p className="text-[9px] text-amber-200">Individual-sale window not returned. Catalog and provider summaries remain reference only; no dated-sale candidates are inferred.</p>}
    <p className="text-[9px] text-gray-400">{sales.length} server sales-partition rows · {context.length} held/context rows. These counts are not final accepted-comparable counts.</p>
    <div className="max-h-96 space-y-2 overflow-y-auto">{rows.map((row, index) => <div key={candidateDisplayKey(row, {}, String(index))} className="rounded border border-gray-700/30 bg-gray-950/30 p-2 text-[10px]">
      <p className="mb-1 text-[9px] text-gray-400">{row.originMarketplace || 'Venue unknown'} · {row.date || 'Sale date unknown'} · {row.recency || 'Timing unknown'} · {row.saleId ? `Provider ID ${row.saleId}` : 'Provider ID unavailable'}</p>
      <TestAiVisualReviewRow listing={row} targetImageUrl={targetImageUrl} />
      {row.url && <a href={row.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[9px] text-blue-300 hover:underline">Open actual sale listing</a>}
      <p className="mt-1 text-[9px] text-amber-200">{context.includes(row) ? 'Held/context only — not a current valuation candidate.' : row.recency === 'historical' ? 'Historical sale — not today’s value; final historic-context admission is assessed separately.' : 'Source-stage candidate — final audit determines pricing use.'}</p>
      {Array.isArray(row.evidenceReasons) && row.evidenceReasons.length > 0 && <p className="text-[9px] text-gray-400">{row.evidenceReasons.join('; ')}</p>}
    </div>)}</div>
    <p className="text-[9px] text-gray-500">Candidate photos come only from the actual sale listing or its source-bound recovery. A catalog illustration is never a substitute for a sale photograph. Execution, identity result and pricing use above are separate recorded facts; a source match alone is not final acceptance.</p>
  </section>;
}
