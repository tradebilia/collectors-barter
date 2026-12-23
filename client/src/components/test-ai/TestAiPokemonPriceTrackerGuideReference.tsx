import { TestAiPokemonPriceTrackerGradeReference, type GradeReference } from './TestAiPokemonPriceTrackerGradeReference';

export type PokemonPriceTrackerGuidePacket = {
  status?: string;
  error?: unknown;
  partial?: boolean;
  selected?: { exactIdentity?: boolean } | null;
  detail?: unknown;
  gradeReference?: GradeReference;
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

export function TestAiPokemonPriceTrackerGuideReference({ packet }: { packet?: PokemonPriceTrackerGuidePacket }) {
  const reference = pokemonPriceTrackerGuideReference(packet);
  if (!reference) return null;
  return <div className="mt-2 space-y-2" aria-label="Pokémon Price Tracker guide reference">
    <p className="text-xs font-semibold text-violet-200">Pokémon Price Tracker — lifetime guide reference</p>
    <TestAiPokemonPriceTrackerGradeReference reference={reference} />
    <p className="text-[10px] text-violet-100/80">Available as a guide when other market sources return no usable data. These figures do not supply a primary or provisional valuation, increase comparable counts, or set cash terms.</p>
  </div>;
}
