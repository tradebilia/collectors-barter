// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { useTestAiPcgsSearchTarget, type TestAiPcgsTargetQuery, type TestAiPcgsSearchTarget } from '../client/src/hooks/useTestAiPcgsSearchTarget';

type Item = {
  id: number; title: string; category: string; gradingCompany?: string; certId?: string;
  grade?: string; certificationCompany?: string; itemDetails?: string;
  primaryPhotoUrl?: string; estimatedValue?: number; condition?: string; itemType?: string;
};
type Options = Parameters<typeof useTestAiPcgsSearchTarget<Item>>[0];
const saved: Item = {
  id: 1530011, title: 'Saved Silver Eagle', category: 'coins', gradingCompany: 'PCGS', certId: '01234567',
  grade: 'MS69', certificationCompany: 'PCGS', itemDetails: '{"variety":"saved variety","year":2000}',
  primaryPhotoUrl: '/saved-obverse.png', estimatedValue: 125, condition: 'saved condition', itemType: 'coin',
};
const enriched: Item = {
  id: 1530011, title: '2001 Silver Eagle PCGS MS70', category: 'coins', gradingCompany: 'PCGS', certId: '01234567',
  grade: 'MS70', certificationCompany: 'PCGS', itemDetails: '{"variety":"saved variety","year":2001,"coinName":"2001 Silver Eagle"}',
  primaryPhotoUrl: '/saved-obverse.png', estimatedValue: 125, condition: 'saved condition', itemType: 'coin',
};
const validPacket = {
  certNumber: '01234567', status: 'success',
  data: { certNo: '01234567', name: '2001 Silver Eagle', year: 2001, denomination: '$1', grade: 'MS70', priceGuideValue: 500 },
};
const success = (data: unknown = validPacket): TestAiPcgsTargetQuery => ({ status: 'success', fetchStatus: 'idle', data });
const pending: TestAiPcgsTargetQuery = { status: 'pending', fetchStatus: 'idle', isPending: true, isFetching: false };
const options = (overrides: Partial<Options> = {}): Options => ({
  item: saved, candidateItem: enriched, scope: 'left:1530011:01234567:ebay_active:openai', active: true, query: pending, ...overrides,
});
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
let root: Root;
let container: HTMLDivElement;
let seen: Array<TestAiPcgsSearchTarget<Item>>;
function Probe({ value }: { value: Options }) {
  const result = useTestAiPcgsSearchTarget(value);
  seen.push(result);
  return <output>{JSON.stringify(result)}</output>;
}
async function render(value: Options) {
  const start = seen.length;
  await act(async () => root.render(<StrictMode><Probe value={value} /></StrictMode>));
  return seen.slice(start);
}
function latest() { return seen.at(-1)!; }
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  seen = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('actual PCGS search target hook under React 19 StrictMode', () => {
  it.each([
    ['initial idle pending before fetching', { status: 'pending', fetchStatus: 'idle', isPending: true, isFetching: false }],
    ['pending without convenience flags', { status: 'pending', fetchStatus: 'idle' }],
    ['pending despite false pending flag and cached data', { status: 'pending', fetchStatus: 'idle', isPending: false, data: validPacket }],
    ['initial active fetch', { status: 'pending', fetchStatus: 'fetching', isFetching: true }],
    ['initial paused lookup', { status: 'pending', fetchStatus: 'paused', isFetching: false }],
    ['cached success still fetching', { status: 'success', fetchStatus: 'fetching', data: validPacket, isFetching: false }],
    ['cached success paused', { status: 'success', fetchStatus: 'paused', data: validPacket, isFetching: false }],
    ['error still retrying with cached data', { status: 'error', fetchStatus: 'fetching', data: validPacket }],
    ['error paused between retries', { status: 'error', fetchStatus: 'paused', data: validPacket }],
    ['fetch convenience flag independently active', { status: 'success', fetchStatus: 'idle', isFetching: true, data: validPacket }],
    ['pending convenience flag independently active', { status: 'success', fetchStatus: 'idle', isPending: true, data: validPacket }],
    ['placeholder success', { status: 'success', fetchStatus: 'idle', isPlaceholderData: true, data: validPacket }],
    ['placeholder error', { status: 'error', fetchStatus: 'idle', isPlaceholderData: true }],
  ] satisfies Array<[string, TestAiPcgsTargetQuery]>)('waits without exposing a target for %s', async (_name, query) => {
    const renders = await render(options({ query }));
    expect(renders.length).toBeGreaterThanOrEqual(2);
    expect(renders.every((result) => result.searchItem === null && result.waiting === true && result.fallback === false)).toBe(true);
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
  });

  it('releases the full candidate only after a matching usable success commits', async () => {
    await render(options());
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
    const renders = await render(options({ query: success() }));
    expect(renders[0]).toEqual({ searchItem: null, waiting: true, fallback: false });
    expect(latest()).toEqual({ searchItem: {
      id: 1530011, title: '2001 Silver Eagle PCGS MS70', category: 'coins', gradingCompany: 'PCGS', certId: '01234567',
      grade: 'MS70', certificationCompany: 'PCGS', itemDetails: '{"variety":"saved variety","year":2001,"coinName":"2001 Silver Eagle"}',
      primaryPhotoUrl: '/saved-obverse.png', estimatedValue: 125, condition: 'saved condition', itemType: 'coin',
    }, waiting: false, fallback: false });
    expect(latest().searchItem).not.toBe(enriched);
  });

  it('accepts an idle fresh matching cache without requiring a new fetch', async () => {
    await render(options({ query: success() }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().waiting).toBe(false);
    expect(latest().fallback).toBe(false);
  });

  it('waits through stale-cache fetching and snapshots the eventual response, not the cached candidate', async () => {
    await render(options({ query: { ...success(), fetchStatus: 'fetching', isFetching: true } }));
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
    const newer = { ...enriched, title: '2001 Silver Eagle PCGS MS69', grade: 'MS69', itemDetails: '{"year":2001,"grade":"MS69"}' };
    await render(options({ candidateItem: newer, query: success({ ...validPacket, data: { ...validPacket.data, grade: 'MS69' } }) }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS69');
    expect(latest().searchItem?.grade).toBe('MS69');
    expect(latest().fallback).toBe(false);
  });

  it.each([
    ['absent packet', undefined], ['null packet', null], ['primitive packet', 'success'], ['array packet', [validPacket]],
    ['not found', { ...validPacket, status: 'not_found' }],
    ['domain error with plausible data', { ...validPacket, status: 'error' }],
    ['missing packet status', { certNumber: '01234567', data: validPacket.data }],
    ['missing data', { certNumber: '01234567', status: 'success' }],
    ['null data', { ...validPacket, data: null }], ['array coin', { ...validPacket, data: [validPacket.data] }],
    ['empty coin', { ...validPacket, data: {} }],
    ['all null coin', { ...validPacket, data: { name: null, year: null, denomination: null, grade: null } }],
    ['guide only', { ...validPacket, data: { priceGuideValue: 500, auctionValue: 200, population: 5 } }],
    ['guide and grade without identity', { ...validPacket, data: { priceGuideValue: 500, grade: 'MS70' } }],
    ['identity without grade', { ...validPacket, data: { name: '2001 Silver Eagle' } }],
    ['blank identity', { ...validPacket, data: { name: '   ', grade: 'MS70' } }],
    ['malformed identity and year', { ...validPacket, data: { name: {}, year: true, denomination: '$1', grade: 'MS70' } }],
    ['object preferred name with otherwise usable alternate identity', { ...validPacket, data: { ...validPacket.data, name: {} } }],
    ['array preferred name with otherwise usable alternate identity', { ...validPacket, data: { ...validPacket.data, name: ['Silver Eagle'] } }],
    ['unknown preferred name with otherwise usable alternate identity', { ...validPacket, data: { ...validPacket.data, name: 'unknown' } }],
    ['absence preferred name with otherwise usable alternate identity', { ...validPacket, data: { ...validPacket.data, name: 'N/A' } }],
    ['boolean preferred name', { ...validPacket, data: { ...validPacket.data, name: false } }],
    ['numeric preferred name', { ...validPacket, data: { ...validPacket.data, name: 0 } }],
    ['year without denomination', { ...validPacket, data: { year: 2001, grade: 'MS70' } }],
    ['unusable year', { ...validPacket, data: { year: 'unknown', denomination: '$1', grade: 'MS70' } }],
    ['zero year', { ...validPacket, data: { year: 0, denomination: '$1', grade: 'MS70' } }],
    ['blank grade', { ...validPacket, data: { ...validPacket.data, grade: '  ' } }],
    ['absence grade', { ...validPacket, data: { ...validPacket.data, grade: 'N/A' } }],
    ['malformed grade', { ...validPacket, data: { ...validPacket.data, grade: {} } }],
    ['zero numeric grade', { ...validPacket, data: { ...validPacket.data, grade: 0 } }],
    ['nonfinite numeric grade', { ...validPacket, data: { ...validPacket.data, grade: Infinity } }],
    ['decimal zero text grade', { ...validPacket, data: { ...validPacket.data, grade: '0.0' } }],
    ['negative text grade', { ...validPacket, data: { ...validPacket.data, grade: '-1' } }],
    ['negative zero text grade', { ...validPacket, data: { ...validPacket.data, grade: '-0' } }],
    ['scientific zero text grade', { ...validPacket, data: { ...validPacket.data, grade: '0e1' } }],
    ['negative scientific text grade', { ...validPacket, data: { ...validPacket.data, grade: '-1e2' } }],
    ['nonfinite text grade', { ...validPacket, data: { ...validPacket.data, grade: 'Infinity' } }],
    ['NaN text grade', { ...validPacket, data: { ...validPacket.data, grade: 'NaN' } }],
    ['wrong outer certificate', { ...validPacket, certNumber: '99999999' }],
    ['missing outer certificate', { status: 'success', data: validPacket.data }],
    ['numeric certificate loses leading zero', { ...validPacket, certNumber: 1234567 }],
    ['wrong inner certificate', { ...validPacket, data: { ...validPacket.data, certNo: '99999999' } }],
    ['empty supplied inner certificate', { ...validPacket, data: { ...validPacket.data, certNo: '' } }],
    ['both outer and inner certificate wrong', { ...validPacket, certNumber: '99999999', data: { ...validPacket.data, certNo: '88888888' } }],
    ['malformed inner certificate', { ...validPacket, data: { ...validPacket.data, certNo: {} } }],
  ])('settles %s to the raw saved fallback, never enriched cached fields', async (_name, data) => {
    await render(options({ query: { status: 'success', fetchStatus: 'idle', data } }));
    // Literal oracle deliberately independent of hook validation/builder logic.
    expect(latest()).toEqual({ searchItem: {
      id: 1530011, title: 'Saved Silver Eagle', category: 'coins', gradingCompany: 'PCGS', certId: '01234567',
      grade: 'MS69', certificationCompany: 'PCGS', itemDetails: '{"variety":"saved variety","year":2000}',
      primaryPhotoUrl: '/saved-obverse.png', estimatedValue: 125, condition: 'saved condition', itemType: 'coin',
    }, waiting: false, fallback: true });
    expect(latest().searchItem).not.toBe(saved);
  });

  it('uses actual error status despite retained good data and a stale isSuccess convenience flag', async () => {
    const query = { ...success(), status: 'error' as const, isSuccess: true, isError: false };
    await render(options({ query }));
    expect(latest().searchItem?.title).toBe('Saved Silver Eagle');
    expect(latest().searchItem?.grade).toBe('MS69');
    expect(latest().fallback).toBe(true);
    expect(latest().waiting).toBe(false);
  });

  it('uses actual success status despite contradictory success/error flags', async () => {
    const query = { ...success(), isSuccess: false, isError: true };
    await render(options({ query }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().fallback).toBe(false);
    expect(latest().waiting).toBe(false);
  });

  it('waits through placeholder data and resolves only when the real idle response arrives', async () => {
    await render(options({ query: { ...success(), isPlaceholderData: true } }));
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
    await render(options({ query: { ...success(), isPlaceholderData: false } }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().fallback).toBe(false);
  });

  it('settles an RPC error with no data to saved fallback', async () => {
    await render(options({ query: { status: 'error', fetchStatus: 'idle' } }));
    expect(latest().searchItem?.title).toBe('Saved Silver Eagle');
    expect(latest().fallback).toBe(true);
  });

  it('falls back if the caller has no candidate even with a valid packet', async () => {
    await render(options({ candidateItem: null, query: success() }));
    expect(latest().searchItem?.title).toBe('Saved Silver Eagle');
    expect(latest().fallback).toBe(true);
  });

  it.each([
    ['name-only identity', { name: 'Silver Eagle', grade: 'MS70' }],
    ['year plus denomination', { year: '2001', denomination: '$1', grade: 'MS70' }],
    ['numeric grade', { name: 'Silver Eagle', grade: 70 }],
    ['positive decimal text grade', { name: 'Silver Eagle', grade: '70.0' }],
    ['positive scientific text grade', { name: 'Silver Eagle', grade: '7e1' }],
    ['blank-name alternate identity', { name: '   ', year: '2001', denomination: '$1', grade: 'MS70' }],
    ['absent inner certificate', { name: 'Silver Eagle', grade: 'MS70' }],
    ['trimmed matching inner certificate', { name: 'Silver Eagle', grade: 'MS70', certNo: ' 01234567 ' }],
  ])('accepts usable %s', async (_name, data) => {
    await render(options({ query: success({ certNumber: '01234567', status: 'success', data }) }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().fallback).toBe(false);
  });

  it('matches certificates as trimmed strings while preserving raw selected input', async () => {
    const selected = { ...saved, certId: ' 01234567 ' };
    await render(options({ item: selected, query: success() }));
    expect(latest().fallback).toBe(false);
    expect(selected.certId).toBe(' 01234567 ');
  });

  it('ignores late success after fallback and all following background updates', async () => {
    await render(options({ query: { status: 'error', fetchStatus: 'idle' } }));
    const fallback = latest().searchItem;
    expect(latest().fallback).toBe(true);
    await render(options({ query: success() }));
    expect(latest().searchItem).toBe(fallback);
    expect(latest().searchItem?.title).toBe('Saved Silver Eagle');
    expect(latest().fallback).toBe(true);
    await render(options({ candidateItem: { ...enriched, grade: 'MS68' }, query: { ...success(), fetchStatus: 'fetching' } }));
    expect(latest().searchItem).toBe(fallback);
    expect(latest().waiting).toBe(false);
  });

  it('freezes success across changed candidates, prices/details/images, refetches and errors', async () => {
    await render(options({ query: success() }));
    const target = latest().searchItem;
    await render(options({
      candidateItem: { ...enriched, title: 'Later coin', grade: 'MS68', itemDetails: '{"year":2026}', primaryPhotoUrl: '/late.png', estimatedValue: 999 },
      query: success({ ...validPacket, data: { ...validPacket.data, grade: 'MS68' } }),
    }));
    expect(latest().searchItem).toBe(target);
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().searchItem?.itemDetails).toBe('{"variety":"saved variety","year":2001,"coinName":"2001 Silver Eagle"}');
    expect(latest().searchItem?.primaryPhotoUrl).toBe('/saved-obverse.png');
    expect(latest().searchItem?.estimatedValue).toBe(125);
    await render(options({ query: { status: 'pending', fetchStatus: 'paused' } }));
    expect(latest()).toEqual({ searchItem: target, waiting: false, fallback: false });
    await render(options({ query: { status: 'error', fetchStatus: 'idle', data: validPacket } }));
    expect(latest().searchItem).toBe(target);
    expect(latest().fallback).toBe(false);
  });

  it.each(['item', 'certificate', 'metadata', 'image', 'source', 'visual-provider'])('rejects old target on the first %s-scope render before effects', async (change) => {
    await render(options({ query: success() }));
    const prior = latest().searchItem;
    const renders = await render(options({ scope: `left:new-${change}`, query: pending }));
    expect(renders[0]).toEqual({ searchItem: null, waiting: true, fallback: false });
    expect(renders.every((result) => result.searchItem !== prior)).toBe(true);
    expect(latest().searchItem).toBeNull();
    await render(options({ scope: `left:new-${change}`, query: success(), candidateItem: { ...enriched, title: 'New scoped target' } }));
    expect(latest().searchItem?.title).toBe('New scoped target');
    expect(latest().fallback).toBe(false);
  });

  it('cannot resurrect a previous scope after an intervening unresolved run', async () => {
    await render(options({ scope: 'A', query: success() }));
    await render(options({ scope: 'B', query: pending }));
    await render(options({ scope: 'A', query: pending }));
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
  });

  it('rejects an old certificate completion in the new scope without deadlocking', async () => {
    await render(options({ query: success() }));
    const item = { ...saved, certId: '87654321', title: 'Second saved coin' };
    await render(options({ scope: 'left:87654321', item, candidateItem: { ...enriched, certId: '87654321' }, query: pending }));
    await render(options({ scope: 'left:87654321', item, candidateItem: { ...enriched, certId: '87654321' }, query: success() }));
    expect(latest().searchItem?.title).toBe('Second saved coin');
    expect(latest().searchItem?.certId).toBe('87654321');
    expect(latest().waiting).toBe(false);
    expect(latest().fallback).toBe(true);
  });

  it('resets on source off/on with the same scope and ignores old cache while fetching', async () => {
    await render(options({ query: { status: 'error', fetchStatus: 'idle' } }));
    expect(latest().fallback).toBe(true);
    await render(options({ active: false, candidateItem: saved, query: pending }));
    expect(latest()).toEqual({ searchItem: saved, waiting: false, fallback: false });
    const restarted = await render(options({ query: { ...success(), fetchStatus: 'fetching' } }));
    expect(restarted[0]).toEqual({ searchItem: null, waiting: true, fallback: false });
    await render(options({ query: success() }));
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().fallback).toBe(false);
  });

  it('resets success on source off/on and can select a different successful snapshot', async () => {
    await render(options({ query: success() }));
    const first = latest().searchItem;
    await render(options({ active: false, query: success() }));
    await render(options({ candidateItem: { ...enriched, title: 'New run after off/on' }, query: success() }));
    expect(latest().searchItem?.title).toBe('New run after off/on');
    expect(latest().searchItem).not.toBe(first);
  });

  it('resets when selection disappears, including returning to the same scope', async () => {
    await render(options({ query: success() }));
    await render(options({ item: null, candidateItem: null }));
    expect(latest()).toEqual({ searchItem: null, waiting: false, fallback: false });
    await render(options());
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
  });

  it('clears a previous PCGS latch when the certificate becomes absent before eligibility returns', async () => {
    await render(options({ query: success() }));
    const item = { ...saved, certId: undefined };
    await render(options({ item, candidateItem: item }));
    expect(latest()).toEqual({ searchItem: item, waiting: false, fallback: false });
    await render(options());
    expect(latest()).toEqual({ searchItem: null, waiting: true, fallback: false });
  });

  it.each([
    ['non-PCGS coin', { ...saved, gradingCompany: 'NGC' }],
    ['PCGS outside coins', { ...saved, category: 'comics' }],
    ['case-variant category', { ...saved, category: 'Coins' }],
    ['case-variant company', { ...saved, gradingCompany: 'pcgs' }],
    ['absent cert', { ...saved, certId: undefined }],
    ['empty cert', { ...saved, certId: '' }],
  ])('returns the candidate untouched for %s regardless of query waiting', async (_name, item) => {
    const candidate = { ...enriched, title: 'Unchanged non-PCGS builder output' };
    await render(options({ item, candidateItem: candidate }));
    expect(latest()).toEqual({ searchItem: candidate, waiting: false, fallback: false });
    expect(latest().searchItem).toBe(candidate);
    await render(options({ item, candidateItem: null, query: { status: 'error', fetchStatus: 'idle' } }));
    expect(latest()).toEqual({ searchItem: null, waiting: false, fallback: false });
  });

  it('keeps independent sides with shared certificate cache; one side waits while the other freezes', async () => {
    const leftSeen: TestAiPcgsSearchTarget<Item>[] = [];
    const rightSeen: TestAiPcgsSearchTarget<Item>[] = [];
    function Pair({ left, right }: { left: Options; right: Options }) {
      leftSeen.push(useTestAiPcgsSearchTarget(left));
      rightSeen.push(useTestAiPcgsSearchTarget(right));
      return null;
    }
    const right = options({ scope: 'right:same-cert', item: { ...saved, id: 222, primaryPhotoUrl: '/right.png' }, candidateItem: { ...enriched, id: 222, primaryPhotoUrl: '/right.png' }, query: success() });
    await act(async () => root.render(<StrictMode><Pair left={options()} right={right} /></StrictMode>));
    expect(leftSeen.at(-1)).toEqual({ searchItem: null, waiting: true, fallback: false });
    expect(rightSeen.at(-1)?.searchItem?.id).toBe(222);
    expect(rightSeen.at(-1)?.searchItem?.primaryPhotoUrl).toBe('/right.png');
    const rightTarget = rightSeen.at(-1)?.searchItem;
    await act(async () => root.render(<StrictMode><Pair left={options({ query: success() })} right={{ ...right, query: { status: 'error', fetchStatus: 'fetching' } }} /></StrictMode>));
    expect(leftSeen.at(-1)?.searchItem?.id).toBe(1530011);
    expect(rightSeen.at(-1)?.searchItem).toBe(rightTarget);
    expect(rightSeen.at(-1)?.waiting).toBe(false);
    await act(async () => root.render(<StrictMode><Pair left={options({ active: false })} right={right} /></StrictMode>));
    expect(rightSeen.at(-1)?.searchItem).toBe(rightTarget);
  });

  it('keeps target object identity through value-equivalent fresh wrapper/candidate rerenders without a feedback loop', async () => {
    await render(options({ query: success() }));
    const initial = latest().searchItem;
    const start = seen.length;
    for (let index = 0; index < 5; index++) {
      await render(options({ item: clone(saved), candidateItem: clone(enriched), query: success(clone(validPacket)) }));
      expect(latest().searchItem).toBe(initial);
      expect(latest().fallback).toBe(false);
    }
    expect(seen.length - start).toBeLessThan(25);
  });

  it('never mutates input objects or adds authority; detached scalar snapshots survive caller mutation', async () => {
    const item = Object.freeze(clone(saved));
    const candidate = Object.freeze(clone(enriched));
    const data = Object.freeze({ ...validPacket, data: Object.freeze({ ...validPacket.data }) });
    await render(options({ item, candidateItem: candidate, query: success(data) }));
    expect(item).toEqual(saved);
    expect(candidate).toEqual(enriched);
    expect(data).toEqual(validPacket);
    expect(Object.keys(latest().searchItem!).sort()).toEqual([
      'category', 'certId', 'certificationCompany', 'condition', 'estimatedValue', 'grade', 'gradingCompany', 'id', 'itemDetails', 'itemType', 'primaryPhotoUrl', 'title',
    ]);
    const mutable = clone(enriched);
    await render(options({ scope: 'next', item, candidateItem: mutable, query: success(data) }));
    const snapshot = latest().searchItem;
    mutable.title = 'Mutation outside the hook';
    mutable.primaryPhotoUrl = '/mutated.png';
    await render(options({ scope: 'next', item, candidateItem: mutable, query: success(data) }));
    expect(latest().searchItem).toBe(snapshot);
    expect(latest().searchItem?.title).toBe('2001 Silver Eagle PCGS MS70');
    expect(latest().searchItem?.primaryPhotoUrl).toBe('/saved-obverse.png');
  });

  it('invokes its state setter only inside the layout commit effect, never during render', () => {
    const text = readFileSync(resolve(import.meta.dirname, '../client/src/hooks/useTestAiPcgsSearchTarget.ts'), 'utf8');
    const source = ts.createSourceFile('hook.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const calls: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'setStored') calls.push(node);
      ts.forEachChild(node, visit);
    };
    visit(source);
    expect(calls).toHaveLength(1);
    let boundary: ts.Node | undefined = calls[0].parent;
    while (boundary && !ts.isFunctionLike(boundary)) boundary = boundary.parent;
    const owner = boundary?.parent;
    expect(owner && ts.isCallExpression(owner) && ts.isIdentifier(owner.expression) ? owner.expression.text : undefined).toBe('useLayoutEffect');
  });
});
