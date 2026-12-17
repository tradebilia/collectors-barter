import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTheCardApiQuery, lookupTheCardApi } from './theCardApi';
import { identityReview, lookupSpecialistMarketplace, resolveSpecialistCandidateGrade, type SpecialistMarketplaceLookupInput } from './specialistMarketplaceMarketData';

// Only external boundaries are replaced; adapters and all domain helpers are real.
vi.mock('./db', () => new Proxy({}, { get: (_target, key) => key === 'then' ? undefined : () => { throw new Error(`Denied DB boundary: ${String(key)}`); } }));
vi.mock('./_core/env', () => ({ ENV: new Proxy({}, { get: () => '' }) }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Denied model boundary'); } }));

const auditRoot = '/home/ubuntu/sports-card-audit-fixes-2026-12-16';
type AuditRow = Record<string, any>;
const catalogCases: AuditRow[] = JSON.parse(readFileSync(`${auditRoot}/analysis/M/plan.json`, 'utf8')).affected_requests;
const originalFixtures: AuditRow[] = JSON.parse(readFileSync(`${auditRoot}/tests/confirmed-occurrences.json`, 'utf8')).records;
const goldinCases = originalFixtures.filter((row: any) => row.source === 'goldin');
const cardApiCases = originalFixtures.filter((row: any) => row.source === 'the_card_api');
const inputFor = (row: any): SpecialistMarketplaceLookupInput => ({ ...row.target, sourceId: 'goldin', itemDetails: JSON.stringify(row.target.itemDetails) });
const providerFor = (row: any) => row.candidate.providerFacts[0].fields;
const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const records = (result: Awaited<ReturnType<typeof lookupSpecialistMarketplace>>) => [...result.sales, ...result.context];

beforeEach(() => {
  vi.stubEnv('THE_CARD_API_KEY', 'synthetic-adapters-offline-key');
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Denied unconfigured HTTP boundary'); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('audit adapter exact request and subject regressions', () => {
  it.each(catalogCases)('catalog target $target_id preserves the captured request minus category', (row: any) => {
    const before = JSON.parse(JSON.stringify(row));
    const actual = buildTheCardApiQuery(row.original_input);
    const expected = new URLSearchParams(row.original_request.catalogPath.slice(1));
    expected.delete('category');
    expect(new URLSearchParams(actual.catalogPath.slice(1)).has('category')).toBe(false);
    expect(actual).toEqual({ ...row.original_request, catalogPath: `?${expected}` });
    expect(row).toEqual(before);
  });

  it('does not promote the exact PSA/DNA autograph grade to physical card grade', () => {
    const row = goldinCases.find((r: any) => r.reasonFamily === 'autograph_grade_as_card_grade')!;
    expect(row.occurrenceKey).toBeTruthy();
    expect(providerFor(row)).toMatchObject({ grade: null, lot_grade: null, autograph_grade: null });
    expect(resolveSpecialistCandidateGrade(inputFor(row), row.candidate.title, row.candidate.description ?? '', null)).toBeNull();
    const review = identityReview(inputFor(row), row.candidate.title, '', null, 'PSA');
    expect(review.matched).toBe(false);
    expect(review.reason).not.toMatch(/grade conflicts|grade differs/i);
  });

  it.each(goldinCases)('Goldin exact $fixtureId preserves original facts in direct-lot and enriched search', async (row: any) => {
    const original = JSON.parse(JSON.stringify(row));
    const provider = providerFor(row);
    const slug = new URL(row.candidate.url).pathname.split('/').pop();
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      calls.push(url);
      if (url === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2') {
        const search = JSON.parse(String(init?.body)).search;
        expect(search).toMatchObject({ size: 50, from: 0, show_only: 'Sold' });
        return Promise.resolve(jsonResponse({ searchalgolia: { lots: [{ ...provider, meta_slug: slug }] } }));
      }
      if (url === `https://lot-retrieval-bidder.api.prod.goldin.com/api/meta_slug/${slug}`) return Promise.resolve(jsonResponse({ lot: provider }));
      throw new Error(`Denied HTTP ${url}`);
    }));
    const direct = await lookupSpecialistMarketplace({ ...inputFor(row), sourceUrl: row.candidate.url });
    const search = await lookupSpecialistMarketplace(inputFor(row));
    expect(direct.recordCap).toBe(1);
    expect(search.recordCap).toBe(50);
    for (const result of [direct, search]) {
      const record = records(result)[0];
      expect(record).toBeDefined();
      expect(record.title).toBe(row.candidate.title);
      expect(record.description).toBe(provider.description);
      expect(record.price).toBe(row.candidate.displayPrice);
      expect(record.date).toBe(new Date(provider.end_timestamp).toISOString());
      expect(record.lotId).toBe(provider.lot_id);
      expect(record.rawMetadata).toMatchObject(provider);
      expect(record.rawMetadata?.serial_number).toBe(provider.serial_number);
      expect(record.itemDetails?.serialNumber).toBeUndefined();
      expect(record.itemDetails?.printRun).toBeUndefined();
      expect(record).not.toHaveProperty('identityApproval');
      if (row.reasonFamily === 'autograph_grade_as_card_grade') {
        expect(record.grade).toBeNull();
        expect(record.certificationCompany).toBe('PSA');
        expect(record.certificateNumber).toBe(provider.cert_number);
        expect(record.identityMatched).toBe(false);
        expect(record.valuationEligible).toBe(false);
        expect(record.exclusionReason ?? '').not.toMatch(/grade conflicts|grade differs/i);
      }
      if (row.reasonFamily === 'collection_provenance_as_bundle_final_only') {
        expect(record.saleForm).toBe('single');
        expect(record.lotQuantity).toBeNull();
        expect(record.exclusionReason ?? '').not.toMatch(/single item versus lot|negative listing signal: lot/i);
      }
      if (row.reasonFamily === 'final_only_set_contents_as_lot') {
        expect(record.saleForm).toBe('set');
        expect(record.lotQuantity).toBeNull();
        expect(record.exclusionReason ?? '').not.toMatch(/single item versus lot|negative listing signal: lot/i);
      }
    }
    expect(calls).toHaveLength(3);
    expect(row).toEqual(original);
  });

  it.each(cardApiCases)('Card API exact $fixtureId retains source sale without catalog target borrowing', async (row: any) => {
    const provider = providerFor(row);
    const before = JSON.parse(JSON.stringify(row));
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.startsWith('https://thecardapi.com/api/v1/market/sales?')) return Promise.resolve(jsonResponse({ data: [provider] }));
      if (url.startsWith('https://www.thecardapi.com/api/v1/catalog?')) return Promise.resolve(jsonResponse({ data: [] }));
      throw new Error(`Denied HTTP ${url}`);
    }));
    const result = await lookupTheCardApi({ ...row.target, itemDetails: JSON.stringify(row.target.itemDetails) });
    expect(result.sales[0]).toMatchObject({ ...provider, price: provider.price === null ? 0 : provider.price, title: row.candidate.title });
    expect(result.raw.sales?.data).toEqual([provider]);
    expect(result.sales[0]).not.toHaveProperty('lotQuantity');
    expect(result.sales[0]).not.toHaveProperty('identityApproval');
    expect(row).toEqual(before);
  });
});
