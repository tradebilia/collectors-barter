import { TestAiPokemonPriceTrackerGradeReference, type GradeReference } from './TestAiPokemonPriceTrackerGradeReference';
import type { PokemonPriceTrackerRawReference } from '../../../../server/pokemonPriceTrackerRawReference';

export type PokemonPriceTrackerGuidePacket = {
  status?: string;
  error?: unknown;
  partial?: boolean;
  selected?: { exactIdentity?: boolean } | null;
  detail?: unknown;
  gradeReference?: GradeReference;
  rawReference?: PokemonPriceTrackerRawReference | null;
};

const priceFields = ['averagePrice', 'medianPrice', 'minPrice', 'maxPrice'] as const;
const positivePrice = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Display only: never build sale records, guide anchors, or fallback values. */
export function pokemonPriceTrackerGuideReference(packet?: PokemonPriceTrackerGuidePacket): GradeReference | null {
  if (packet?.status !== 'success' || packet.error || packet.partial === true || packet.selected?.exactIdentity !== true
    || !packet.detail || typeof packet.detail !== 'object' || Array.isArray(packet.detail)) return null;
  const reference = packet.gradeReference;
  const summary = reference?.summary;
  if (reference?.status !== 'available' || !reference.label?.trim()
    || !summary || typeof summary !== 'object' || Array.isArray(summary)
    || !priceFields.some(field => positivePrice(summary[field]))) return null;
  // Missing/malformed prices stay unavailable, not zero. Preserve the packet.
  const displaySummary: Record<string, unknown> = {};
  for (const field of priceFields) if (positivePrice(summary[field])) displaySummary[field] = summary[field];
  if (typeof summary.count === 'number' && Number.isSafeInteger(summary.count) && summary.count >= 0) displaySummary.count = summary.count;
  return { ...reference, summary: displaySummary, soldListings: Array.isArray(reference.soldListings) ? reference.soldListings : [] };
}

const asRecord = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const knownProviderText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
  && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value)
  && !/^(?:unknown|other|n\s*\/?\s*a|none|null|undefined|unspecified|unavailable|missing|unreadable|not (?:available|provided|specified)|[-–—?]+)$/i.test(value.trim());

/** A separately qualified packet, never a raw-price fallback from missing grade data. */
export function pokemonPriceTrackerRawGuideReference(packet?: PokemonPriceTrackerGuidePacket): PokemonPriceTrackerRawReference | null {
  if (packet?.status !== 'success' || packet.error || packet.partial === true || packet.selected?.exactIdentity !== true) return null;
  const detail = asRecord(packet.detail), reference = asRecord(packet.rawReference);
  const prices = asRecord(detail?.prices);
  if (!detail || !prices || !reference || reference.status !== 'available' || reference.eligibility !== 'explicitly_ungraded'
    || reference.scope !== 'raw_catalog_reference' || reference.currency !== 'USD') return null;
  // Bind display values to the current exact provider detail, not arbitrary stale
  // packet numbers, target condition or a lifetime summary field.
  if ('primaryPrinting' in prices && !knownProviderText(prices.primaryPrinting)) return null;
  for (const field of ['printing', 'condition'] as const) {
    if (reference[field] !== undefined && !knownProviderText(reference[field])) return null;
    const original = field === 'printing' ? prices.primaryPrinting : knownProviderText(prices.condition) ? prices.condition : detail.condition;
    if (reference[field] !== undefined && (!knownProviderText(original) || reference[field] !== original.trim())) return null;
  }
  const marketPrice = positivePrice(reference.marketPrice) && reference.marketPrice === prices.market ? reference.marketPrice : undefined;
  const lowestListedPrice = positivePrice(reference.lowestListedPrice) && reference.lowestListedPrice === prices.low ? reference.lowestListedPrice : undefined;
  if (marketPrice === undefined && lowestListedPrice === undefined) return null;
  return { status: 'available', eligibility: 'explicitly_ungraded', scope: 'raw_catalog_reference', currency: 'USD',
    ...(marketPrice !== undefined ? { marketPrice } : {}), ...(lowestListedPrice !== undefined ? { lowestListedPrice } : {}),
    ...(knownProviderText(reference.printing) ? { printing: reference.printing } : {}),
    ...(knownProviderText(reference.condition) ? { condition: reference.condition } : {}) };
}

const usd = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
export function TestAiPokemonPriceTrackerGuideReference({ packet }: { packet?: PokemonPriceTrackerGuidePacket }) {
  const reference = pokemonPriceTrackerGuideReference(packet);
  const rawReference = pokemonPriceTrackerRawGuideReference(packet);
  if (!reference && !rawReference) return null;
  return <div className="mt-2 space-y-2" aria-label="Pokémon Price Tracker guide reference">
    {reference && <>
      <p className="text-xs font-semibold text-violet-200">Pokémon Price Tracker — lifetime guide reference</p>
      <TestAiPokemonPriceTrackerGradeReference reference={reference} />
      <p className="text-[10px] text-violet-100/80">Available as a guide when other market sources return no usable data. These figures do not supply a primary or provisional valuation, increase comparable counts, or set cash terms.</p>
    </>}
    {rawReference && <div className="rounded border border-violet-700/30 bg-violet-950/20 p-2 text-[10px] space-y-2" aria-label="Pokémon Price Tracker raw catalog reference">
      <p className="font-semibold text-violet-200">Pokémon Price Tracker — raw catalog reference (USD)</p>
      <p className="text-violet-100/80">Explicitly ungraded target · provider catalog prices only.</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {rawReference.marketPrice !== undefined && <div><dt className="text-gray-400">RAW CATALOG MARKET PRICE</dt><dd className="font-semibold text-white">{usd(rawReference.marketPrice)}</dd></div>}
        {rawReference.lowestListedPrice !== undefined && <div><dt className="text-gray-400">LOWEST LISTED PRICE</dt><dd className="font-semibold text-white">{usd(rawReference.lowestListedPrice)}</dd></div>}
        {rawReference.printing && <div><dt className="text-gray-400">Provider printing</dt><dd className="font-semibold text-white">{rawReference.printing}</dd></div>}
        {rawReference.condition && <div><dt className="text-gray-400">Provider condition</dt><dd className="font-semibold text-white">{rawReference.condition}</dd></div>}
      </dl>
      <p className="text-violet-100/80">Raw catalog/listing reference only, not completed sales or sold-price statistics. These figures do not supply a primary or provisional valuation, increase sale or candidate counts, create valuation guide anchors, or set cash terms. They confer no visual Match or signed approval.</p>
    </div>}
  </div>;
}
