import React from 'react';
import { numistaRawConditionReference } from '@/lib/numistaRawConditionReference';

export type NumistaGuideReferencePacket = {
  status?: string;
  data?: {
    guidePrices?: Array<{ grade: string; value: number; currency: string }>;
    guideGrade?: string | null;
    guideSelectedGrade?: string | null;
    guideMatchType?: 'exact' | 'mapped' | null;
    guideValue?: number | null;
    guideCurrency?: string | null;
  };
  guideAnchor?: { sourceId: string; grade: string; selectedGrade?: string; value: number; currency?: string; provenanceToken?: string | null } | null;
  guideWarnings?: string[];
};

/** Provider reference display only. This component never supplies audit input or pricing authority. */
export function numistaReferencePrices(packet?: NumistaGuideReferencePacket) {
  if (packet?.status !== 'success' || !Array.isArray(packet.data?.guidePrices)) return [];
  return packet.data.guidePrices.filter(price => price && typeof price.grade === 'string' && price.grade.trim()
    && typeof price.currency === 'string' && price.currency.trim().toUpperCase() === 'USD'
    && typeof price.value === 'number' && Number.isFinite(price.value) && price.value > 0);
}

const gradeKey = (grade?: string | null) => grade?.trim().toUpperCase() ?? '';
const dollars = (value: number) => `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export function TestAiNumistaGuideReference({ packet }: { packet?: NumistaGuideReferencePacket }) {
  const prices = numistaReferencePrices(packet);
  if (!prices.length) return null;
  const data = packet!.data!;
  // Highlight the server adapter's explicit grade AND value selection, never a
  // price-only coincidence or an invented client-side certified-grade mapping.
  const selectedIndex = data.guideCurrency === 'USD' && (data.guideMatchType === 'exact' || data.guideMatchType === 'mapped')
    && Boolean(data.guideSelectedGrade)
    ? prices.findIndex(price => gradeKey(price.grade) === gradeKey(data.guideGrade) && price.value === data.guideValue) : -1;
  const selected = prices[selectedIndex];
  const anchor = packet?.guideAnchor;
  const verified = Boolean(selected && anchor?.sourceId === 'numista' && anchor.provenanceToken && anchor.currency === 'USD'
    && gradeKey(anchor.grade) === gradeKey(selected.grade) && gradeKey(anchor.selectedGrade) === gradeKey(data.guideSelectedGrade)
    && anchor.value === selected.value && !packet?.guideWarnings?.length);
  return <div className="mt-3 border-t border-violet-800/40 pt-2" aria-label="Numista catalogue guide values">
    <p className="text-[11px] font-semibold text-violet-200">Numista Coin Catalog · raw / ungraded values ({prices.length})</p>
    <p className="mt-1 text-[10px] text-slate-400">Numista estimates are for raw/ungraded coins, not certified-grade prices. The US equivalents describe approximate condition only. No certification premium is added.</p>
    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {prices.map((price, index) => {
        const condition = numistaRawConditionReference(price.grade);
        return <div key={`${price.grade}-${index}`} data-guide-grade={price.grade} data-guide-selected={index === selectedIndex ? 'true' : 'false'}
          className={`rounded border p-2 text-center ${index === selectedIndex
            ? verified ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-100' : 'border-amber-500/70 bg-amber-950/50 text-amber-100'
            : 'border-violet-800/30 bg-slate-900/40 text-violet-100'}`}>
          <p className="text-sm font-semibold">{dollars(price.value)}</p>
          <p className="text-[10px]">{price.grade} · USD</p>
          {condition && <>
            <p className="mt-1 text-[10px]">{condition.meaning}</p>
            <p className="text-[9px]">Approx. US condition: {condition.approximateUsGrade}</p>
          </>}
          {index === selectedIndex && <p className="mt-1 text-[9px] font-semibold">Selected raw-condition reference</p>}
        </div>;
      })}
    </div>
    {selected ? <>
      <p className="mt-2 text-[10px] text-violet-100">Selected raw-condition reference: {data.guideSelectedGrade}{data.guideMatchType === 'mapped' ? ` → ${selected.grade}` : ''} · {dollars(selected.value)} · USD.</p>
      {data.guideMatchType === 'mapped' && <p className="mt-1 text-[10px] text-slate-400">Approximate condition correspondence, not an exact certified-grade price.</p>}
      <p className={`mt-1 text-[10px] ${verified ? 'text-emerald-200' : 'text-amber-200'}`}>{verified
        ? 'Server-verified guide candidate on a raw catalogue basis — reference only unless the final audit selects it as a provisional fallback.'
        : 'Reference only — not verified for valuation.'}</p>
    </> : <p className="mt-2 text-[10px] text-slate-400">No exact or approved mapped reference was returned for the target grade; no value is highlighted.</p>}
    {packet?.guideWarnings?.map((warning, index) => <p key={index} className="mt-1 text-[10px] text-amber-200">{warning}</p>)}
  </div>;
}
