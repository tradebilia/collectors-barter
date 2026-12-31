// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import type { CandidateDisplayRow, CandidateDisplayScope } from '../shared/testAiCandidateLedger';

const FRONT = 'https://www.comicconnect.com/coverimages/gallery800/lot-front.jpg';
const SMALL = 'https://www.comicconnect.com/coverimages/gallery425/lot-front.jpg';
const BACK = 'https://www.comicconnect.com/coverimages/gallery800/lot-back.jpg';
const FOURTH = 'https://www.comicconnect.com/coverimages/gallery425/lot-back.jpg';
const TARGET = 'https://example.test/target.jpg';
const LOT = 'https://www.comicconnect.com/item/12345';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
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
  it('advances to the next original provided URL while preserving target, link, loading policy and row evidence', async () => {
    const row = candidate();
    const original = JSON.stringify(row);
    await render(row);
    const first = image()!;
    const target = image('Target');
    expect(first.getAttribute('src')).toBe(FRONT);
    expect(first.getAttribute('loading')).toBe('lazy');
    expect(first.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(first.closest('a')?.getAttribute('href')).toBe(LOT);
    await fail(first);
    expect(image()?.getAttribute('src')).toBe(SMALL);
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
      expect(current.getAttribute('src')).toBe(expected);
      await fail(current);
    }
    expect(attempted).toEqual([FRONT, SMALL, BACK]);
    expect(image()).toBeNull();
    expect(unavailable()?.textContent).toBe('Candidate image unavailable');
    expect(pair().innerHTML).not.toContain(FOURTH);
  });

  it('appends unique imageUrl and thumbnailUrl after a partial provided gallery without inventing variants', async () => {
    await render(candidate({ imageUrls: [FRONT], imageUrl: SMALL, thumbnailUrl: BACK }));
    for (const expected of [FRONT, SMALL, BACK]) {
      expect(image()?.getAttribute('src')).toBe(expected);
      await fail(image()!);
    }
    expect(image()).toBeNull();
    expect(unavailable()).not.toBeNull();
  });

  it('uses only unique compatibility URLs when no gallery is provided, then stays exhausted on rerender', async () => {
    const row = candidate({ imageUrls: undefined, imageUrl: FRONT, thumbnailUrl: SMALL });
    await render(row);
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(SMALL);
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
    expect(image()?.getAttribute('src')).toBe(FRONT);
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
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(BACK);
  });

  it('does not reset on a value-equivalent gallery rerender', async () => {
    const row = candidate();
    await render(row);
    await fail(image()!);
    const second = image();
    await render({ ...row, imageUrls: [...row.imageUrls] });
    expect(image()).toBe(second);
    expect(image()?.getAttribute('src')).toBe(SMALL);
  });

  it('does not let repeated batched errors on one request skip the next URL', async () => {
    await render(candidate());
    const first = image()!;
    await act(async () => {
      first.dispatchEvent(new Event('error'));
      first.dispatchEvent(new Event('error'));
      first.dispatchEvent(new Event('error'));
    });
    expect(image()?.getAttribute('src')).toBe(SMALL);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(BACK);
  });

  it('ignores a stale error from the old DOM image after fallback', async () => {
    await render(candidate());
    const first = image()!;
    await fail(first);
    const second = image()!;
    await fail(first);
    expect(image()).toBe(second);
    expect(image()?.getAttribute('src')).toBe(SMALL);
    await fail(second);
    expect(image()?.getAttribute('src')).toBe(BACK);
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
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(replacement);
    expect(image()?.getAttribute('src')).toBe(BACK);
  });

  it('keeps target errors on the unchanged single-URL path while the CC candidate can fallback', async () => {
    await render(candidate());
    const firstCandidate = image();
    await fail(image('Target')!);
    expect(image('Target')).toBeNull();
    expect(unavailable('Target')?.textContent).toBe('Target image unavailable');
    expect(image()).toBe(firstCandidate);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(SMALL);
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
    expect(image()?.getAttribute('src')).toBe(FRONT);
    await fail(image()!);
    expect(image()?.getAttribute('src')).toBe(SMALL);
  });
});
