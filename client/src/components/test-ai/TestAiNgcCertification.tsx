import { useMemo } from 'react';
import { skipToken } from '@tanstack/react-query';
import { trpc } from '@/lib/trpc';
import { normalizeTestAiGrade, resolveTestAiGradingCompany } from '../../../../shared/testAiCriteria';
import type { EvidenceSourceObservation } from '../../../../shared/testAiEvidenceNormalization';
import type { NgcCertificationResult } from '../../../../server/ngcCertification';
import { TestAiSafeImage } from '../TestAiSafeImage';

type NgcTarget = { category: string; certId?: string; grade?: string; gradingCompany?: string; certificationCompany?: string; itemDetails?: string };

/** One observer shared by visible details and source diagnostics. Never market evidence. */
export function useTestAiNgcCertification(item: NgcTarget, selected: boolean) {
  const certNumber = String(item.certId ?? '').trim();
  const grade = String(item.grade ?? '').trim();
  const company = resolveTestAiGradingCompany(item.itemDetails, item.certificationCompany || item.gradingCompany || '').trim().toUpperCase();
  const prerequisite = item.category !== 'coins' ? 'NGC Cert Lookup is available for Coins only.'
    : company !== 'NGC' ? 'Select NGC as the certification company for this item.'
    : !certNumber ? 'An NGC certification number is required before lookup.'
    : certNumber.length < 5 || certNumber.length > 20 || !/\d/.test(certNumber) ? 'An NGC certification number of 5–20 characters containing digits is required.'
    : !normalizeTestAiGrade(grade) ? 'An NGC grade is required before lookup (for example, MS66).'
    : grade.length > 30 ? 'The NGC grade must be no longer than 30 characters.' : undefined;
  const enabled = selected && !prerequisite;
  const input = useMemo(() => ({ certNumber, grade }), [certNumber, grade]);
  const query = trpc.testAI.getNgcData.useQuery(enabled ? input : skipToken, { enabled, retry: false });
  // Hide cached data during a fresh request or when prerequisites cease to apply.
  const data = enabled && !query.isFetching && !query.error ? query.data : undefined;
  const observation = useMemo<EvidenceSourceObservation>(() => {
    const error = query.error;
    const code = (error as { data?: { code?: string } } | null)?.data?.code;
    const errorMessage = code === 'UNAUTHORIZED' ? 'Please sign in again to run NGC Cert Lookup.'
      : code === 'FORBIDDEN' ? 'NGC Cert Lookup requires administrator access.'
      : error ? `NGC lookup request failed: ${String((error as { message?: string }).message || 'The server could not complete this request.').slice(0, 500)}` : undefined;
    const message = prerequisite ? `Not searched: ${prerequisite}`
      : query.isFetching ? 'Looking up NGC certification details…'
      : errorMessage || data?.message || 'NGC lookup has not returned a response yet.';
    return {
      id: 'ngc', label: 'NGC Cert Lookup', kind: 'certification', role: 'certification_context',
      status: prerequisite || query.isFetching ? 'idle' : error ? 'error' : data?.status ?? 'idle',
      // The response's cert number may echo the input. Do not invent provider fields.
      fields: data?.status === 'success' && data.data ? { title: data.data.title, grade: data.data.grade, certificationCompany: 'NGC' } : undefined,
      message,
    };
  }, [prerequisite, query.isFetching, query.error, data]);
  return { certNumber, grade, data, observation, isFetching: enabled && query.isFetching };
}

export function TestAiNgcCertification({ lookup, side }: { lookup: ReturnType<typeof useTestAiNgcCertification>; side: 'left' | 'right' }) {
  const data: NgcCertificationResult | undefined = lookup.data;
  const details = data?.status === 'success' ? data.data : null;
  return <section aria-label="NGC certification details" className="space-y-3 rounded-lg border border-cyan-800/40 bg-slate-900/60 p-3">
    <h3 className={`text-sm font-semibold ${side === 'left' ? 'text-cyan-200' : 'text-amber-200'}`}>NGC Cert Lookup</h3>
    <p className="text-xs text-slate-400">Certification context only — not sold comps, candidate records, or a valuation. No auction URL is required.</p>
    <p className="break-words text-xs text-slate-300">Certificate supplied: {lookup.certNumber || 'Missing'} · Grade supplied: {lookup.grade || 'Missing'}</p>
    <p role="status" className={`text-xs ${lookup.observation.status === 'error' ? 'text-amber-200' : 'text-slate-300'}`}>{lookup.observation.message}</p>
    {details && <div className="space-y-2 rounded bg-slate-950/50 p-3">
      <p className="text-sm font-semibold text-slate-100">{details.title || 'NGC response — coin title not supplied'}</p>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-slate-400">Certificate requested</dt><dd className="text-slate-100">{details.certificationNumber}</dd></div>
        <div><dt className="text-slate-400">Grade returned</dt><dd className="text-slate-100">{details.grade || 'Not supplied'}</dd></div>
        <div><dt className="text-slate-400">Grade sent to NGC</dt><dd className="text-slate-100">{data?.numericGrade || 'Not supplied'}</dd></div>
      </dl>
      {details.images.length > 0 && <div className="flex flex-wrap gap-2">{details.images.map((url, index) => <TestAiSafeImage key={`${url}-${index}`} src={url} alt={`NGC returned image ${index + 1}`} className="h-32 w-24 rounded border border-slate-700 object-contain" />)}</div>}
    </div>}
    <a href="https://www.ngccoin.com/certlookup/" target="_blank" rel="noopener noreferrer" className="text-xs text-blue-300 hover:underline">Open NGC’s official certification lookup</a>
  </section>;
}
