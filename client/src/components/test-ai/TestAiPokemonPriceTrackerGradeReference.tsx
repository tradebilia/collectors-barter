export type GradeReference = {
  label: string;
  status: 'available' | 'not_returned' | 'target_grade_unavailable';
  summary: Record<string, unknown> | null;
  individualListingsStatus: 'returned' | 'not_returned';
  soldListings: unknown[];
  message: string;
};
const usd = (value: unknown): string => typeof value === 'number' && Number.isFinite(value)
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value) : 'Not returned';

export function TestAiPokemonPriceTrackerGradeReference({ reference }: { reference?: GradeReference }) {
  if (!reference) return null;
  const summary = reference.summary;
  return <div className="rounded border border-emerald-700/30 bg-emerald-950/20 p-2 text-[10px] space-y-2">
    <p className="font-semibold text-emerald-200">{reference.label} — provider grade reference</p>
    {reference.status === 'available' && summary ? <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div><dt className="text-gray-400">Tracked sales (provider count) — lifetime</dt><dd className="font-semibold text-white">{typeof summary.count === 'number' ? summary.count : 'Not returned'}</dd></div>
      <div><dt className="text-gray-400">Average USD</dt><dd className="font-semibold text-white">{usd(summary.averagePrice)}</dd></div>
      <div><dt className="text-gray-400">Median USD</dt><dd className="font-semibold text-white">{usd(summary.medianPrice)}</dd></div>
      <div><dt className="text-gray-400">Range USD</dt><dd className="font-semibold text-white">{usd(summary.minPrice)} – {usd(summary.maxPrice)}</dd></div>
    </dl> : <p className="text-amber-200">{reference.message}</p>}
    <p className="text-gray-400">Source-attributed reference only. Lifetime summary, not a rolling 365-day summary. Tracked sales are not returned candidate records and do not enter Tradebilia valuation.</p>
    {reference.individualListingsStatus === 'not_returned'
      ? <p className="text-amber-200">Individual sold listings were not returned by the API. The provider documents these details as Business-plan-only; the website can show data that this API plan does not return. This does not mean zero sales.</p>
      : <p className="text-gray-400">{reference.soldListings.length} individual records returned for this grade. See the separate individual dated-sales panel for source-stage candidates and held rows; final server audit determines pricing use. These reference totals, averages and ranges are never converted into sale rows.</p>}
  </div>;
}
