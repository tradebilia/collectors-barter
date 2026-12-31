import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGoldinSearchQueries, lookupSpecialistMarketplace } from './specialistMarketplaceMarketData';
import { buildMarketplaceSearchDefinition } from '../shared/marketplaceSearchDefinition';
import { QueryTrace } from '../client/src/pages/TestAI';

const target = { sourceId: 'goldin' as const, title: 'Rambo First Blood Part 2 (VHS 1988), CGC Graded 9.8', category: 'movies', itemType: 'individual_movie', grade: '9.8', certificationCompany: 'CGC', itemDetails: JSON.stringify({ title: 'Rambo: First Blood Part 2', format: 'VHS', year: '1988' }) };
const queries = ['Rambo: First Blood Part 2 VHS CGC 9.8', 'Rambo: First Blood Part 2 VHS', 'Rambo: First Blood Part 2'];
const lot = { lot_id: 'test-rambo', meta_slug: 'test-rambo', title: '1988 Rambo: First Blood Part 2 VHS CGC 9.8', status: 'Completed_Sold', current_price: 100, buyer_premium: 20, end_timestamp: '2026-10-10T00:00:00Z' };
function response(lots: unknown[] = []) { return new Response(JSON.stringify({ searchalgolia: { total: lots.length, lots } }), { headers: { 'content-type': 'application/json' } }); }
function trace(data?: any, sourceId = 'goldin') { return renderToStaticMarkup(React.createElement(QueryTrace, { item: target as any, sources: [{ id: sourceId, label: 'Goldin Auction Results', data }] })); }
afterEach(() => vi.unstubAllGlobals());

describe('Movies Goldin title-only discovery', () => {
  it('uses the structured movie title as its final fallback, never the decorated inventory title', () => {
    expect(buildGoldinSearchQueries(target)).toEqual(queries);
    expect(buildMarketplaceSearchDefinition(target).fallbackQueries).toEqual([queries[1]]);
  });
  it.each(['2001: A Space Odyssey', '1917', 'Blade Runner 2049', 'Se7en', '1984', 'VHS', 'Star Wars: Episode IV'])('preserves numeric and punctuation identity in %s', (title) => {
    expect(buildGoldinSearchQueries({ ...target, title: `${title} (DVD 2008), Beckett Graded 8.5`, certificationCompany: 'Beckett', grade: '8.5', itemDetails: JSON.stringify({ movieTitle: title, format: 'DVD', year: '2008' }) }).at(-1)).toBe(title);
  });
  it('cleans only recognizable inventory metadata when structured title is missing', () => {
    expect(buildGoldinSearchQueries({ ...target, itemDetails: JSON.stringify({ format: 'VHS', year: '1988' }) }).at(-1)).toBe('Rambo First Blood Part 2');
    expect(buildGoldinSearchQueries({ ...target, title: '2001: A Space Odyssey (DVD 2008), Beckett Graded 8.5', certificationCompany: 'Beckett', itemDetails: null }).at(-1)).toBe('2001: A Space Odyssey');
  });
  it('deduplicates ungraded/title-only plans without dropping the identity', () => {
    expect(buildGoldinSearchQueries({ ...target, grade: null, certificationCompany: null, itemDetails: JSON.stringify({ title: 'Rambo: First Blood Part 2' }) })).toEqual([queries[2]]);
  });
  it.each(['', 'M'.repeat(241)])('does not search missing/oversized movie identity %s', async (title) => {
    const input = { ...target, title, itemDetails: JSON.stringify({ title, format: 'VHS' }) };
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    expect(buildGoldinSearchQueries(input)).toEqual([]);
    const result = await lookupSpecialistMarketplace(input) as any;
    expect(result.status).toBe('setup_required'); expect(result.executedQueries).toEqual([]); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('sends all three separate bounded Sold keywords after successful empty responses and reports them separately', async () => {
    const fetchMock = vi.fn(async () => response()); vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace(target) as any;
    expect(fetchMock.mock.calls).toHaveLength(3);
    expect(fetchMock.mock.calls.map((call: any) => JSON.parse(call[1].body).search.keyword)).toEqual(queries);
    for (const call of fetchMock.mock.calls as any[]) {
      expect(call[0]).toBe('https://d1wu47wucybvr3.cloudfront.net/api/lots_v2');
      expect(JSON.parse(call[1].body).search).toMatchObject({ size: 50, from: 0, show_only: 'Sold' });
      expect(call[1].redirect).toBe('error'); expect(call[1].signal).toBeInstanceOf(AbortSignal);
    }
    expect(result).toMatchObject({ status: 'success', recordCap: 50, executedQueries: queries, plannedFallbackQueries: queries.slice(1), sales: [], context: [] });
    expect(result.retrievalCoverage).toHaveLength(3);
    expect(result.retrievalCoverage.map((r: any) => ({ query: r.query, executed: r.executed, status: r.status, outcome: r.outcome, received: r.received }))).toEqual(queries.map((query) => ({ query, executed: true, status: 'success', outcome: 'not_found', received: 0 })));
    expect(trace(result)).toContain('3 executed'); expect(trace(result)).not.toContain('→');
  });
  it.each([0, 1, 2])('stops at the first response with lots at stage %i without marking later plans executed', async (stage) => {
    let count = 0; const fetchMock = vi.fn(async (url: any) => String(url).includes('/api/lots_v2')
      ? response(count++ === stage ? [lot] : [])
      : new Response(JSON.stringify({ lot }), { headers: { 'content-type': 'application/json' } })); vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace(target) as any;
    expect(count).toBe(stage + 1); expect(fetchMock).toHaveBeenCalledTimes(stage + 2); expect(result.executedQueries).toEqual(queries.slice(0, stage + 1));
    expect(result.retrievalCoverage.at(-1)).toMatchObject({ received: 1, status: 'success', outcome: 'success_records' });
    expect([...result.sales, ...result.context]).toHaveLength(1); expect(trace(result)).toContain(`${stage + 1} executed`);
  });
  it('retains HTTP failure as unmeasured failure while continuing the existing bounded ladder', async () => {
    let count = 0; vi.stubGlobal('fetch', vi.fn(async () => count++ === 0 ? new Response('Forbidden', { status: 403 }) : response()));
    const result = await lookupSpecialistMarketplace(target) as any;
    expect(result.retrievalCoverage[0]).toMatchObject({ status: 'error', outcome: 'http_error', httpStatus: 403, received: null });
    expect(result.executedQueries).toEqual(queries); expect(trace(result)).toContain('3 executed');
    expect(result.messages.join(' ')).not.toContain('stricter queries returned zero lots');
  });
  it('does not interpret malformed JSON shape, wrong content type or network failure as empty lots', async () => {
    let count = 0; vi.stubGlobal('fetch', vi.fn(async () => {
      if (count++ === 0) return new Response(JSON.stringify({ unexpected: [] }), { headers: { 'content-type': 'application/json' } });
      if (count === 2) return new Response('<html/>', { headers: { 'content-type': 'text/html' } });
      throw new TypeError('network failure');
    }));
    const result = await lookupSpecialistMarketplace(target) as any;
    expect(result.status).toBe('error'); expect(result.retrievalCoverage.map((r: any) => r.outcome)).toEqual(['invalid_response', 'unsupported_response', 'network_error']);
    expect(result.retrievalCoverage.every((r: any) => r.received === null && r.status === 'error')).toBe(true);
    expect(result.sales).toEqual([]); expect(result.context).toEqual([]); expect(result.executedQueries).toEqual(queries);
  });
  it('shows the Movies source plan before execution but does not invent executed attempts', () => {
    const html = trace(); expect(html).toContain(`2. ${queries[2]}`); expect(html).toContain('No execution receipt reported');
    expect(html).not.toContain(target.title); expect(trace(undefined, 'ebay_active')).not.toContain(`2. ${queries[2]}`);
  });
  it('does not append aggregate query as an extra attempt when explicit executed arrays are supplied', () => {
    const html = trace({ query: queries.join(' → '), executedQueries: queries, plannedFallbackQueries: queries.slice(1) });
    expect(html).toContain('3 executed'); expect(html).not.toContain('4 executed'); expect(html).not.toContain('→');
  });
  it('keeps explicit not-executed coverage authoritative and does not split arbitrary strings', () => {
    expect(trace({ query: queries.join(' → '), executedQueries: queries, retrievalCoverage: [{ query: queries[0], executed: false }] })).toContain('No execution receipt reported');
    expect(trace({ query: 'one → diagnostic' })).toContain('1 executed');
  });
  it('leaves other Goldin categories and supplied public lot lookup unchanged', async () => {
    expect(buildGoldinSearchQueries({ ...target, category: 'comics', title: 'X-Men #137 CGC 9.8', itemDetails: JSON.stringify({ comicTitle: 'X-Men', issueNumber: '137', publicationYear: '1980' }) })).toEqual(['X-Men 137 1980 CGC 9.8', 'X-Men 137 1980', 'X-Men 137', 'X-Men #137 CGC 9.8']);
    const fetchMock = vi.fn(async () => new Response('Forbidden', { status: 403 })); vi.stubGlobal('fetch', fetchMock);
    const result = await lookupSpecialistMarketplace({ ...target, sourceUrl: 'https://goldin.co/item/test-rambo' }) as any;
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(result.recordCap).toBe(1); expect(result.executedQueries).toBeUndefined();
  });
});
