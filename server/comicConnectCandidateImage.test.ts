// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import type { CandidateDisplayRow, CandidateDisplayScope } from '../shared/testAiCandidateLedger';
import { candidateDisplayIdentity } from '../shared/testAiCandidateLedger';
import { bindMetadataRankingPopulation, freezeMetadataRankingPopulation } from '../shared/testAiRankingPopulation';
import { parseComicConnectSoldHtml } from './comicConnectMarketData';
import { prepareComicConnectComparison } from './testAiComicConnect';
import { annotatePreVisualComparableScores, buildVisualTargetMetadata, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { TestAiEvidenceReview, evidenceReviewCandidates } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { normalizeTestAiEvidence } from '../shared/testAiEvidenceNormalization';

const external = vi.hoisted(() => ({
  http: vi.fn(() => { throw new Error('Thumbnail regressions forbid HTTP'); }),
  model: vi.fn(() => { throw new Error('Thumbnail regressions forbid model calls'); }),
  db: vi.fn(() => { throw new Error('Thumbnail regressions forbid database access'); }),
}));
vi.mock('./_core/llm', () => ({ invokeLLM: external.model }));
vi.mock('./db', () => ({ getDb: external.db, requireDb: external.db }));

const FRONT = 'https://www.comicconnect.com/coverimages/gallery800/lot-front.jpg';
const SMALL = 'https://www.comicconnect.com/coverimages/gallery425/lot-front.jpg';
const BACK = 'https://www.comicconnect.com/coverimages/gallery800/lot-back.jpg';
const FOURTH = 'https://www.comicconnect.com/coverimages/gallery425/lot-back.jpg';
const TARGET = 'https://example.test/target.jpg';
const LOT = 'https://www.comicconnect.com/item/12345';
const displayPhoto = (source: string) => `/api/test-ai/comicconnect-thumbnail?src=${encodeURIComponent(source)}`;

const NATIVE_SOURCE_LABEL = 'ComicConnect Sold Archive';
const ARCHIVE_TARGET = { title: 'Uncanny X-Men #266 CGC 9.8', category: 'comics', itemType: 'single_comic',
  grade: '9.8', certificationCompany: 'CGC', itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men',
    issueNumber: '266', publicationYear: '1990', gradingCompany: 'CGC', grade: '9.8' }) };
// Minimal excerpts of the actual captured public archive cards, not generated
// gallery variants. Keep both original photo attributes, sale facts and comments
// inline so these persistent regressions need neither private /tmp captures nor HTTP.
const REAL_ARCHIVE_HTML = `
<div class="itempreview details listingbox " data-type="fixed" bp="true" data-context="168fa9fae2fac455e3d4cbb8856fdfc009c60073">
  <div class="inner">
    <div class="loader"><img src="/img/loader.svg"></div>
    <div class="mainimg hoverbox"><a href="/item/481953"><img src="/coverimages/gallery425/unc16.37a.jpg" alt="Front cover of UNCANNY X-MEN (2016-17) #266" border="0" /></a></div>
    <div class="preview"><img src="/coverimages/gallery800/unc16.37a.jpg" alt="Front cover of UNCANNY X-MEN (2016-17) #266" /></div>
    <div class="listviewright"><div class="details">
      <a href="/item/481953"><div class="titleline ">UNCANNY X-MEN (2016-17) #266</div></a>
      <div class="grade">Marvel CGC NM/M: 9.8</div>
      <div class="comments wrap">CGC #1098651009, Census Rank 2nd Highest Graded,  White pages <br>1st full app of Gambit<div class="ctip">CGC #1098651009, Census Rank 2nd Highest Graded,  White pages <br>1st full app of Gambit</div></div>
    </div><div class="rightside"><div class="endednotice">Sold on Thursday, 12/27/2012 1:11 PM</div><div class="pricing"><span class="lbl">Sold For</span><span>: </span><span class="val prc">$225</span><br><span class="reserve"></span></div></div></div>
  </div>
</div>
<div class="itempreview details listingbox " data-type="fixed" bp="true" data-context="cf34d33f0b6e7ae41935f9e8964b28b78631479c">
  <div class="inner">
    <div class="loader"><img src="/img/loader.svg"></div>
    <div class="mainimg hoverbox"><a href="/item/582680"><img src="/coverimages/gallery425/unc16.112a.jpg" alt="Front cover of UNCANNY X-MEN (2016-17) #266" border="0" /></a></div>
    <div class="preview"><img src="/coverimages/gallery800/unc16.112a.jpg" alt="Front cover of UNCANNY X-MEN (2016-17) #266" /></div>
    <div class="listviewright"><div class="details">
      <a href="/item/582680"><div class="titleline ">UNCANNY X-MEN (2016-17) #266</div></a>
      <div class="grade">Marvel CGC NM/M: 9.8</div>
      <div class="comments wrap">CGC #1241209006, Signature Series Holder, White pages, Signed Stan Lee. 1st full appearance of Gambit. Mystique appearance. <br>1st full app of Gambit<div class="ctip">CGC #1241209006, Signature Series Holder, White pages, Signed Stan Lee. 1st full appearance of Gambit. Mystique appearance. <br>1st full app of Gambit</div></div>
    </div><div class="rightside"><div class="endednotice">Sold on Saturday, 11/15/2014 1:45 AM</div><div class="pricing"><span class="lbl">Sold For</span><span>: </span><span class="val prc">$363.75</span><br><span class="reserve"></span></div></div></div>
  </div>
</div>`;

function nativeArchiveIntake() {
  const parsed = parseComicConnectSoldHtml(REAL_ARCHIVE_HTML, ARCHIVE_TARGET);
  expect(parsed.sales).toHaveLength(2);
  const targetMetadata = buildVisualTargetMetadata(ARCHIVE_TARGET);
  // Exactly the native filterVisualSourceCandidates freeze/score/bind path:
  // sourceLabel, not canonical row.sourceId, owns the immutable occurrence.
  const frozen = freezeMetadataRankingPopulation(parsed.sales.map(prepareComicConnectComparison), {
    populationId: 'real-archive-thumbnail-regression', sourceId: NATIVE_SOURCE_LABEL, scorerRole: 'exact_comparable',
  });
  const population = bindMetadataRankingPopulation(frozen,
    annotatePreVisualComparableScores(frozen.listings, targetMetadata)
      .map(row => withMetadataFieldComparisons(targetMetadata, row)));
  const source = { id: 'comicconnect', label: NATIVE_SOURCE_LABEL, kind: 'market_completed', status: 'success',
    packet: JSON.parse(JSON.stringify({ ...parsed, sales: population.listings })) };
  const display = evidenceReviewCandidates(source);
  const intake = buildItemAuditSubmission([source], 'real-archive-thumbnail-client-intake');
  expect(display).toHaveLength(2);
  expect(intake.submitted).toHaveLength(2);
  expect(intake.omitted).toBe(0);
  return { parsed, population, display, intake };
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', external.http);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  expect(external.http).not.toHaveBeenCalled();
  expect(external.model).not.toHaveBeenCalled();
  expect(external.db).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

function candidate(patch: CandidateDisplayRow = {}): CandidateDisplayRow {
  return { sourceId: 'comicconnect', candidateDisplayOccurrenceKey: 'retained-lot-12345',
    title: 'Original ComicConnect lot', itemUrl: LOT,
    imageUrls: [FRONT, SMALL, BACK], imageUrl: FRONT, thumbnailUrl: SMALL, ...patch };
}
async function render(row: CandidateDisplayRow, options: { scope?: CandidateDisplayScope; reconciled?: boolean; sourceLabel?: string } = {}) {
  await act(async () => {
    root.render(createElement(TestAiCandidateMasterList, { listings: [row], sourceLabel: options.sourceLabel ?? 'ComicConnect',
      targetImageUrl: TARGET, scope: options.scope, reconciled: options.reconciled }));
  });
}
function pair(): HTMLElement {
  return container.querySelector('[aria-label="Target and candidate images"]')!;
}
function image(label = 'Candidate'): HTMLImageElement | null {
  return pair().querySelector(`img[alt="${label} item"]`);
}
function unavailable(label = 'Candidate'): Element | null {
  return pair().querySelector(`[role="img"][aria-label^="${label}"]`);
}
async function fail(img: HTMLImageElement) {
  await act(async () => { img.dispatchEvent(new Event('error')); });
}

// jsdom dispatches image events but does not fetch/decode these photos. This
// proves final-card fallback behavior, not live browser/image availability.
describe('ComicConnect final candidate master image (actual React component)', () => {
  it('retains original same-origin galleries and fallback through actual EvidenceReview final-receipt reconciliation', async () => {
    const { population, intake } = nativeArchiveIntake();
    const sources = [{ id: 'comicconnect', label: NATIVE_SOURCE_LABEL, packet: { sales: population.listings } }];
    const item = { ...ARCHIVE_TARGET, primaryPhotoUrl: TARGET };
    const original = JSON.stringify({ sources, intake });
    const outcome = { side: 'item_a' as const, requestRunId: 'real-archive-thumbnail-client-intake',
      analysisRunId: 'thumbnail-display-audit', submitted: intake.submitted,
      finalRows: intake.submitted.map((row, ordinal) => ({
        // Final transport photos/source cannot replace the displayed originals.
        sourceId: 'other_source', imageUrl: TARGET, imageUrls: [TARGET],
        valuationUse: { version: 'stage5-final-use-v1',
          auditRef: { side: 'item_a', analysisRunId: 'thumbnail-display-audit', intakeOrdinal: ordinal,
            displayCorrelation: row.displayCorrelation,
            sourceCorrelation: { metadataOriginOccurrenceKey: row.metadataRanking.occurrenceKey } },
          identityAdmission: { accepted: false },
          use: { code: 'REQUIRED_APPROVAL_MISSING', primaryMarketSales: false, reasonCodes: [] } },
      })) };
    const view = (final: typeof outcome | null) => createElement(TestAiCandidateDisplayProvider, {
      side: 'item_a', outcome: final, children: createElement(TestAiEvidenceReview, {
        item, side: 'left', sources, summary: normalizeTestAiEvidence(item, []),
      }),
    });
    await act(async () => { root.render(view(null)); });
    const cards = () => [...container.querySelectorAll('[data-candidate-card]')];
    expect(cards()).toHaveLength(2);
    const candidateImages = () => cards().map(card => card.querySelector('img[alt="Candidate item"]') as HTMLImageElement);
    expect(candidateImages().map(img => img.getAttribute('src'))).toEqual(population.listings.map(row => displayPhoto(row.imageUrl)));
    await fail(candidateImages()[0]);
    const fallback = candidateImages()[0];
    expect(fallback.getAttribute('src')).toBe(displayPhoto(population.listings[0].imageUrls[1]));
    await act(async () => { root.render(view(outcome)); });
    expect(candidateImages()[0]).toBe(fallback);
    expect(candidateImages()[1].getAttribute('src')).toBe(displayPhoto(population.listings[1].imageUrl));
    expect(container.querySelectorAll('[data-final-decision-code="REQUIRED_APPROVAL_MISSING"]')).toHaveLength(2);
    expect(cards().every(card => card.querySelector('img[alt="Target item"]')?.getAttribute('src') === TARGET)).toBe(true);
    expect(JSON.stringify({ sources, intake })).toBe(original);
  });

  const realLots = [
    { lotId: '481953', price: 225, photo: 'unc16.37a.jpg', date: 'Thursday, 12/27/2012 1:11 PM' },
    { lotId: '582680', price: 363.75, photo: 'unc16.112a.jpg', date: 'Saturday, 11/15/2014 1:45 AM' },
  ];
  for (const reconciled of [false, true]) {
    it.each(realLots)(`uses the original 425 photo after the real $price lot $lotId 800 error with native label ranking (reconciled=${reconciled})`, async ({ lotId, price, photo, date }) => {
      const { parsed, population, display, intake } = nativeArchiveIntake();
      const row = intake.submitted.find(candidate => candidate.lotId === lotId)!;
      const original = parsed.sales.find(candidate => candidate.lotId === lotId)!;
      const binding = population.bindings.find(binding => binding.occurrenceKey === row.metadataRanking.occurrenceKey)!;
      const scope = { side: 'item_a' as const, sourceId: 'comicconnect' };
      const large = `https://www.comicconnect.com/coverimages/gallery800/${photo}`;
      const small = `https://www.comicconnect.com/coverimages/gallery425/${photo}`;
      expect(original).toMatchObject({ sourceId: 'comicconnect', provider: NATIVE_SOURCE_LABEL, lotId, price, date,
        title: 'UNCANNY X-MEN (2016-17) #266', imageUrl: large, imageUrls: [large, small] });
      expect(binding.sourceId).toBe(NATIVE_SOURCE_LABEL);
      expect(binding.occurrenceKey).toMatch(/^ComicConnect%20Sold%20Archive:/);
      expect(binding.score).toBeGreaterThan(0);
      expect(binding.rank).toBeGreaterThan(0);
      expect(row.metadataRanking).toEqual(binding);
      expect(display.find(candidate => candidate.lotId === lotId)?.metadataRanking).toEqual(binding);
      expect(row.displayCorrelation.sourceId).toBe(NATIVE_SOURCE_LABEL);
      expect(candidateDisplayIdentity(row, scope).sourceId).toBe(NATIVE_SOURCE_LABEL);
      expect(row.sourceId).toBe('comicconnect');
      expect(row.imageUrls).toEqual(original.imageUrls);
      const evidenceBefore = JSON.stringify({ parsed, rows: population.listings, display, intake });
      const identityBefore = candidateDisplayIdentity(row, scope);
      await render(row, { scope, sourceLabel: NATIVE_SOURCE_LABEL, reconciled });
      const first = image()!;
      const target = image('Target');
      expect(first.getAttribute('src')).toBe(displayPhoto(large));
      expect(first.classList.contains('h-20')).toBe(true);
      expect(first.classList.contains('w-20')).toBe(true);
      expect(first.classList.contains('object-contain')).toBe(true);
      expect(first.closest('a')?.getAttribute('href')).toBe(original.url);
      await fail(first);
      expect(image()?.getAttribute('src')).toBe(displayPhoto(small));
      expect(unavailable()).toBeNull();
      expect(image()).not.toBe(first);
      expect(image()?.className).toBe(first.className);
      expect(image()?.getAttribute('loading')).toBe('lazy');
      expect(image()?.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(image()?.closest('a')?.getAttribute('href')).toBe(original.url);
      expect(image('Target')).toBe(target);
      expect(image('Target')?.getAttribute('src')).toBe(TARGET);
      expect(container.textContent).toContain(`Rank #${binding.rank}`);
      expect(container.textContent).toContain(`Score ${binding.score}/100`);
      expect(candidateDisplayIdentity(row, scope)).toEqual(identityBefore);
      expect(JSON.stringify({ parsed, rows: population.listings, display, intake })).toBe(evidenceBefore);
    });
  }

  it.each(['ComicConnect Sold Archive', 'comicconnect'])('keeps an explicit non-CC row on SafeImage under CC scope and %s ranking namespace', async rankingSource => {
    const frozen = freezeMetadataRankingPopulation([candidate({ sourceId: 'sold_comps' })], {
      populationId: 'explicit-non-cc-thumbnail-control', sourceId: rankingSource,
    });
    const row = frozen.listings[0];
    const before = JSON.stringify(row);
    await render(row, { scope: { side: 'item_a', sourceId: 'comicconnect' }, sourceLabel: NATIVE_SOURCE_LABEL });
    expect(candidateDisplayIdentity(row).sourceId).toBe(rankingSource);
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()).toBeNull();
    expect(unavailable()?.textContent).toBe('Candidate image unavailable');
    expect(image('Target')?.getAttribute('src')).toBe(TARGET);
    expect(JSON.stringify(row)).toBe(before);
  });

  it('renders only a relative same-origin request for supported CC gallery photos without mutating original evidence', async () => {
    const row = candidate();
    const original = JSON.stringify(row);
    await render(row);
    const src = image()!.getAttribute('src')!;
    expect(src).toBe(displayPhoto(FRONT));
    expect(src.startsWith('/api/test-ai/comicconnect-thumbnail?')).toBe(true);
    expect(new URL(src, 'https://preview.example').origin).toBe('https://preview.example');
    expect(new URL(src, 'https://preview.example').searchParams.get('src')).toBe(FRONT);
    expect(image('Target')?.getAttribute('src')).toBe(TARGET);
    expect(JSON.stringify(row)).toBe(original);
  });

  it('retains the previous direct display behavior for an unsupported original CC image host', async () => {
    const other = 'https://images.comicconnect.com/original-lot.jpg';
    await render(candidate({ imageUrl: other, imageUrls: [other], thumbnailUrl: undefined }));
    expect(image()?.getAttribute('src')).toBe(other);
    await fail(image()!);
    expect(unavailable()).not.toBeNull();
  });

  it('advances to the next original provided URL while preserving target, link, loading policy and row evidence', async () => {
    const row = candidate();
    const original = JSON.stringify(row);
    await render(row);
    const first = image()!;
    const target = image('Target');
    expect(first.getAttribute('src')).toBe(displayPhoto(FRONT));
    expect(first.getAttribute('loading')).toBe('lazy');
    expect(first.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(first.closest('a')?.getAttribute('href')).toBe(LOT);
    await fail(first);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
    expect(image()).not.toBe(first);
    expect(image()?.getAttribute('loading')).toBe('lazy');
    expect(image()?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(image()?.closest('a')?.getAttribute('href')).toBe(LOT);
    expect(image('Target')).toBe(target);
    expect(image('Target')?.getAttribute('src')).toBe(TARGET);
    expect(JSON.stringify(row)).toBe(original);
  });

  it('deduplicates gallery and compatibility fields and tries at most three supplied URLs', async () => {
    await render(candidate({ imageUrls: [FRONT, FRONT, SMALL, SMALL, BACK, FOURTH], imageUrl: FRONT, thumbnailUrl: FOURTH }));
    const attempted: string[] = [];
    for (const expected of [FRONT, SMALL, BACK]) {
      const current = image()!;
      attempted.push(current.getAttribute('src')!);
      expect(current.getAttribute('src')).toBe(displayPhoto(expected));
      await fail(current);
    }
    expect(attempted).toEqual([FRONT, SMALL, BACK].map(displayPhoto));
    expect(image()).toBeNull();
    expect(unavailable()?.textContent).toBe('Candidate image unavailable');
    expect(pair().innerHTML).not.toContain(FOURTH);
    expect(pair().innerHTML).not.toContain(displayPhoto(FOURTH));
  });

  it('appends unique imageUrl and thumbnailUrl after a partial provided gallery without inventing variants', async () => {
    await render(candidate({ imageUrls: [FRONT], imageUrl: SMALL, thumbnailUrl: BACK }));
    for (const expected of [FRONT, SMALL, BACK]) {
      expect(image()?.getAttribute('src')).toBe(displayPhoto(expected));
      await fail(image()!);
    }
    expect(image()).toBeNull();
    expect(unavailable()).not.toBeNull();
  });

  it('uses only unique compatibility URLs when no gallery is provided, then stays exhausted on rerender', async () => {
    const row = candidate({ imageUrls: undefined, imageUrl: FRONT, thumbnailUrl: SMALL });
    await render(row);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(FRONT));
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
    await fail(image()!);
    expect(image()).toBeNull();
    expect(unavailable()?.getAttribute('data-image-unavailable')).toBe('true');
    await render({ ...row });
    expect(image()).toBeNull();
    expect(unavailable()).not.toBeNull();
  });

  it('does not retry duplicate URLs or blank/non-string entries', async () => {
    const row = candidate({ imageUrls: [null, '', '  ', FRONT, FRONT, 123], imageUrl: FRONT, thumbnailUrl: FRONT });
    await render(row);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(FRONT));
    await fail(image()!);
    expect(image()).toBeNull();
    await render({ ...row, imageUrls: [...row.imageUrls] });
    expect(image()).toBeNull();
  });

  it('shows an honest unavailable state for an empty gallery without borrowing target or legacy images', async () => {
    await render(candidate({ imageUrls: [], imageUrl: null, thumbnailUrl: undefined, images: [BACK] }));
    expect(image()).toBeNull();
    expect(unavailable()?.textContent).toBe('Candidate image unavailable');
    expect(image('Target')?.getAttribute('src')).toBe(TARGET);
  });

  it('resets a changed gallery even when its first URL is unchanged and the old gallery was exhausted', async () => {
    const row = candidate({ imageUrls: [FRONT, SMALL], thumbnailUrl: SMALL });
    await render(row);
    await fail(image()!);
    await fail(image()!);
    expect(image()).toBeNull();
    await render({ ...row, imageUrls: [FRONT, BACK], thumbnailUrl: BACK });
    expect(image()?.getAttribute('src')).toBe(displayPhoto(FRONT));
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(BACK));
  });

  it('does not reset on a value-equivalent gallery rerender', async () => {
    const row = candidate();
    await render(row);
    await fail(image()!);
    const second = image();
    await render({ ...row, imageUrls: [...row.imageUrls] });
    expect(image()).toBe(second);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
  });

  it('does not let repeated batched errors on one request skip the next URL', async () => {
    await render(candidate());
    const first = image()!;
    await act(async () => {
      first.dispatchEvent(new Event('error'));
      first.dispatchEvent(new Event('error'));
      first.dispatchEvent(new Event('error'));
    });
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(BACK));
  });

  it('ignores a stale error from the old DOM image after fallback', async () => {
    await render(candidate());
    const first = image()!;
    await fail(first);
    const second = image()!;
    await fail(first);
    expect(image()).toBe(second);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
    await fail(second);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(BACK));
  });

  it('ignores stale errors after a gallery reset, including a reused first URL', async () => {
    const row = candidate();
    await render(row);
    const oldFirst = image()!;
    await render({ ...row, imageUrls: [FRONT, BACK], thumbnailUrl: BACK });
    const replacement = image()!;
    expect(replacement).not.toBe(oldFirst);
    await fail(oldFirst);
    expect(image()).toBe(replacement);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(FRONT));
    await fail(replacement);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(BACK));
  });

  it('keeps target errors on the unchanged single-URL path while the CC candidate can fallback', async () => {
    await render(candidate());
    const firstCandidate = image();
    await fail(image('Target')!);
    expect(image('Target')).toBeNull();
    expect(unavailable('Target')?.textContent).toBe('Target image unavailable');
    expect(image()).toBe(firstCandidate);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
    expect(image('Target')).toBeNull();
  });

  it('does not add fallback to an explicit non-CC candidate even under a CC scope/label', async () => {
    await render(candidate({ sourceId: 'sold_comps' }), { scope: { sourceId: 'comicconnect' }, sourceLabel: 'ComicConnect' });
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()).toBeNull();
    expect(unavailable()?.textContent).toBe('Candidate image unavailable');
    expect(image('Target')?.getAttribute('src')).toBe(TARGET);
  });

  it('does not infer ComicConnect fallback from a label or photo hostname alone', async () => {
    await render(candidate({ sourceId: undefined }), { sourceLabel: 'ComicConnect' });
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()).toBeNull();
    expect(unavailable()).not.toBeNull();
  });

  it('uses explicit CC scope for a row without its own source ID in the reconciled final-card path', async () => {
    await render(candidate({ sourceId: undefined }), { scope: { side: 'item_a', sourceId: 'comicconnect' }, reconciled: true });
    expect(image()?.getAttribute('src')).toBe(displayPhoto(FRONT));
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(displayPhoto(SMALL));
  });
});
