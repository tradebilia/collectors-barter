import { afterEach, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ model: vi.fn(() => { throw new Error('External model forbidden'); }),
  db: vi.fn(() => { throw new Error('Database access forbidden'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'comicconnect-metadata-offline-key', appId: 'comicconnect-metadata-tests' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { parseComicConnectSoldHtml } from './comicConnectMarketData';
import { prepareComicConnectComparison, reviewComicConnectCandidates } from './testAiComicConnect';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';

const target = { title: 'Uncanny X-Men #266 CGC 9.8', category: 'comics', itemType: 'single_comic', grade: '9.8', certificationCompany: 'CGC',
  itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '266', gradingCompany: 'CGC', grade: '9.8' }) };
function html(title: string, grade = 'Marvel CGC NM/M: 9.8', id = '800001') {
  return `<div class="itempreview"><a href="/item/${id}">Lot</a><div class="titleline">${title}</div><div class="grade">${grade}</div><div class="comments wrap">White pages; Universal holder; Unrestored</div><div class="endednotice">Sold on September 15, 2026</div><span class="val prc">$106.70</span></div>`;
}
function row(grade = 'Marvel CGC NM/M: 9.8') {
  const packet = parseComicConnectSoldHtml(html('UNCANNY X-MEN #266', grade), target);
  return [...packet.sales, ...packet.context][0];
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('ComicConnect candidate-owned grade metadata', () => {
  it.each([
    ['Marvel CGC NM/M: 9.8', '9.8', 'CGC'], ['DC CBCS VF/NM: 9.0', '9.0', 'CBCS'],
    ['Image PGX NM-: 9.2', '9.2', 'PGX'], ['CGC 10.0', '10.0', 'CGC'], ['Marvel CGC PR: 0.5', '0.5', 'CGC'],
  ])('resolves the complete source label %s while retaining original facts', (label, grade, company) => {
    const original = row(label); const before = structuredClone(original);
    const prepared = prepareComicConnectComparison(original);
    expect(prepared).toMatchObject({ grade, gradingCompany: company, reportedGrade: label, price: 106.7, visualRequirement: 'required' });
    expect(original).toEqual(before); expect(prepared.title).toBe(original.title); expect(prepared.date).toBe(original.date);
  });
  it.each(['Marvel CGC Qualified NM/M: 9.8', 'Marvel CGC NM/M: 9.8 9.6', 'Possibly CGC 9.8', 'Marvel CGC NM/M: 12', 'CGC 9.8 AUTO 10', 'CGC/CBCS 9.8'])('does not invent a numerical grade from %s', label => {
    const original = row(label) ?? parseComicConnectSoldHtml(html('UNCANNY X-MEN #266', label), target).context[0];
    const prepared = prepareComicConnectComparison(original);
    expect(prepared.grade).toBe(label); expect(prepared.gradingCompany).toBeUndefined(); expect(prepared.reportedGrade).toBe(label);
  });
  it('retains original source identity holds despite available grade metadata', () => {
    const original = parseComicConnectSoldHtml(html('UNCANNY X-MEN (2016-17) #266', 'from 1980; White pages'), { ...target,
      itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '266', year: '1990' }) }).context[0];
    const prepared = prepareComicConnectComparison(original);
    expect(prepared.identityMatched).toBe(false); expect(prepared.valuationEligible).toBe(false);
    expect(prepared.evidenceDisposition).toBe('context_only'); expect(prepared.evidenceReasons).toContain(original.exclusionReason);
  });
});

describe('ComicConnect native metadata without a usable target image', () => {
  it.each([
    ['Uncanny X-Men', '266', 'UNCANNY X-MEN #266'], ['Amazing Spider-Man', '361', 'AMAZING SPIDER-MAN #361'],
  ])('compares %s metadata but never claims a missing-image Match or pricing approval', async (series, issue, title) => {
    const item = { ...target, title: `${series} #${issue} CGC 9.8`,
      itemDetails: JSON.stringify({ comicTitle: series, issueNumber: issue, gradingCompany: 'CGC', grade: '9.8' }) };
    const fetch = vi.fn(() => { throw new Error('Extra image fallback forbidden'); }); vi.stubGlobal('fetch', fetch);
    const packet = await reviewComicConnectCandidates(parseComicConnectSoldHtml(html(title), item), item);
    expect(packet.sales).toHaveLength(0); expect(packet.context).toHaveLength(1);
    const candidate = packet.context[0];
    expect(candidate.metadataFieldComparisons?.length).toBeGreaterThan(0);
    expect(candidate.metadataRanking?.rank).toBeGreaterThan(0);
    expect(candidate.visualRequirement).toBe('required'); expect(candidate.valuationEligible).toBe(false);
    expect(candidate.visualReviewStatus).not.toBe('match'); expect(candidate.identityApproval).toBeUndefined();
    const verified = verifyCanonicalObservation(candidate, { signingKey: 'comicconnect-metadata-offline-key' });
    expect(verified.verified).toBe(true);
    expect(fetch).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled(); expect(offline.db).not.toHaveBeenCalled();
  });
});
