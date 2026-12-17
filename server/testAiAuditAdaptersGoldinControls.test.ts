import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessGoldinSportsCardCandidate, identityReview, lookupSpecialistMarketplace, resolveSpecialistCandidateGrade, type SpecialistMarketplaceLookupInput } from './specialistMarketplaceMarketData';

vi.mock('./db', () => new Proxy({}, { get: (_target, key) => key === 'then' ? undefined : () => { throw new Error(`Denied DB ${String(key)}`); } }));
vi.mock('./_core/env', () => ({ ENV: new Proxy({}, { get: () => '' }) }));
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Denied model'); } }));
const target: SpecialistMarketplaceLookupInput = { sourceId: 'goldin', category: 'sports_cards', title: '1980 Topps Rickey Henderson #482 PSA 7', itemType: 'single_card', grade: '7.00', certificationCompany: 'PSA', itemDetails: JSON.stringify({ year: '1980', cardNumber: '482', player: 'Rickey Henderson', setName: 'Topps', autograph: 'no', isGraded: 'yes' }) };
const title = '1980 Topps #482 Rickey Henderson Rookie Card PSA 7';
beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Denied HTTP'); })));
afterEach(() => vi.unstubAllGlobals());

function publicLot(raw: Record<string, unknown>) {
  return { lot_id: 'synthetic-offline-goldin-lot', status: 'Completed_Sold', final_price: 100, current_price: 100, buyer_premium: 20, end_timestamp: '2021-01-01T00:00:00Z', title, description: null, ...raw };
}
async function lookup(raw: Record<string, unknown>, mode: 'direct' | 'search' = 'direct') {
  const provider = publicLot(raw);
  const before = structuredClone(provider);
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    calls.push(url);
    if (url === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2') {
      expect(JSON.parse(String(init?.body)).search).toMatchObject({ size: 50, from: 0 });
      return Promise.resolve(new Response(JSON.stringify({ searchalgolia: { lots: [{ ...provider, meta_slug: 'synthetic-offline-goldin-lot' }] } }), { headers: { 'content-type': 'application/json' } }));
    }
    if (url === 'https://lot-retrieval-bidder.api.prod.goldin.com/api/meta_slug/synthetic-offline-goldin-lot') return Promise.resolve(new Response(JSON.stringify({ lot: provider }), { headers: { 'content-type': 'application/json' } }));
    throw new Error(`Denied ${url}`);
  }));
  const result = await lookupSpecialistMarketplace({ ...target, ...(mode === 'direct' ? { sourceUrl: 'https://goldin.co/item/synthetic-offline-goldin-lot' } : {}) });
  expect(calls).toHaveLength(mode === 'direct' ? 1 : 2);
  expect(provider).toEqual(before);
  return [...result.sales, ...result.context][0];
}

describe('audit adapters Goldin negative and Unknown controls', () => {
  it.each(['PSA 8', 'PSA 7.5', 'PSA 7.5000000000000001', 'PSA 7+', 'PSA 7 OC'])('physical %s cannot agree with target seven', async label => {
    const record = await lookup({ title: `1980 Topps #482 Rickey Henderson Rookie Card ${label}` });
    expect(record.identityMatched).toBe(false);
    expect(record.valuationEligible).toBe(false);
    expect(record.exclusionReason).toMatch(/grade conflicts|review/i);
    expect(record).not.toHaveProperty('identityApproval');
  });
  it.each([
    { grade: '8', autograph_grade: '10' },
    { grade: '7', lot_grade: '8' },
    { grade: ['7', '8'] },
    { grade: '7', details: { professionalGrade: ['7', '8'] } },
    { grade: '7', title: `${title} / PSA 8` },
  ])('all original physical grade aliases remain opposing %#', async raw => {
    const assessment = assessGoldinSportsCardCandidate(target, String(raw.title ?? title), null, raw);
    expect(assessment.gradeState).toBe('conflicted');
    expect(assessment.grade).toBeNull();
    const record = await lookup(raw);
    expect(record.grade).toBeNull();
    expect(record.identityMatched).toBe(false);
    expect(record.exclusionReason).toMatch(/physical card grade observations conflict/i);
    expect(record.rawMetadata).toMatchObject(raw);
  });
  it.each(['PSA/DNA GEM MT 10', 'PSA/DNA 10 Auto', '(f5)', 'PSA ready 7'])('ambiguous/autograph %s remains physical Unknown', async suffix => {
    const record = await lookup({ title: `1980 Topps #482 Rickey Henderson Rookie Card ${suffix}`, autograph_grade: '10' });
    expect(record.grade).toBeNull();
    expect(record.identityMatched).toBe(false);
    expect(record.valuationEligible).toBe(false);
    expect(record.exclusionReason).not.toMatch(/grade conflicts|grade differs/i);
    expect(record.exclusionReason).toMatch(/physical card grade.*review/i);
  });
  it('independent physical PSA 7 and autograph 10 retain separate subjects', () => {
    const assessment = assessGoldinSportsCardCandidate(target, `${title} / PSA/DNA GEM MT 10`, null, { autograph_grade: '10' });
    expect(assessment.grade).toBe('7');
    expect(assessment.gradeState).toBe('known');
    expect(assessment.gradeObservations.some(observation => observation.subject === 'autograph')).toBe(true);
  });
  it.each([
    { quantity: 2 }, { quantity: 1, details: { quantity: 2 } }, { quantity: [1, 2] },
    { saleForm: 'lot' }, { itemType: 'single_card', details: { saleForm: 'set' } },
    { items: [{ title: 'Card one' }, { title: 'Card two' }] },
    { title: `${title} plus two loose cards` },
    { title: '1980 Topps Complete Set including Rickey Henderson #482 PSA 7' },
  ])('provenance never masks original transaction/form blocker %#', async raw => {
    const record = await lookup({ description: 'This example is from the North Star Collection.', ...raw }, 'search');
    expect(record.identityMatched).toBe(false);
    expect(record.valuationEligible).toBe(false);
    expect(record.exclusionReason).toMatch(/multiple|lot|opposing|set differs/i);
    expect(record.rawMetadata).toMatchObject(raw);
  });
  const originalFormControls = [
    { saleForm: 'lot' },
    { details: { saleForm: 'lot' } },
    { saleForm: 'single', rawMetadata: { saleForm: 'lot' } },
    { saleForm: 'lot', details: { saleForm: 'single' } },
    { saleForm: ['single', 'lot'] },
  ];
  it.each(originalFormControls.flatMap((raw, alias) => (['direct', 'search'] as const).flatMap(mode =>
    [null, 'This example is from the North Star Collection.'].map(description => ({ raw, alias, mode, description })))))
    ('original form alias $alias stays held in $mode with description=$description', async ({ raw, mode, description }) => {
      const assessment = assessGoldinSportsCardCandidate(target, title, description, raw);
      expect(assessment.product.multiItem).toBe(true);
      expect(assessment.product.transactionQuantity).toBeNull();
      expect(assessment.product.witnesses).toEqual(expect.arrayContaining([
        expect.objectContaining({ channel: 'structured', raw: 'lot', role: 'form', form: 'multi_item' }),
      ]));
      const record = await lookup({ description, ...raw }, mode);
      expect(record.identityMatched).toBe(false);
      expect(record.valuationEligible).toBe(false);
      expect(record.lotQuantity).toBeNull();
      expect(record.exclusionReason).toMatch(/multiple|lot|opposing/i);
      expect(record.rawMetadata).toMatchObject(raw);
      expect(record).not.toHaveProperty('identityApproval');
    });
  it.each((['direct', 'search'] as const).flatMap(mode =>
    [null, 'This example is from the North Star Collection.'].map(description => ({ mode, description }))))
    ('actual singular card remains identity eligible in $mode with description=$description', async ({ mode, description }) => {
      const record = await lookup({ description }, mode);
      expect(record.identityMatched).toBe(true);
      expect(record.saleForm).toBe('single');
      expect(record.lotQuantity).toBeNull();
      expect(record.description).toBe(description);
      expect(record).not.toHaveProperty('identityApproval');
    });
  it.each(['search', 'detail'] as const)('later form cannot overwrite original %s lot evidence', async lotChannel => {
    const search = publicLot({ saleForm: lotChannel === 'search' ? 'lot' : 'single', meta_slug: 'synthetic-offline-goldin-lot' });
    const detail = publicLot({ saleForm: lotChannel === 'detail' ? 'lot' : 'single', description: 'This example is from the North Star Collection.' });
    const before = structuredClone({ search, detail });
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2') return Promise.resolve(new Response(JSON.stringify({ searchalgolia: { lots: [search] } }), { headers: { 'content-type': 'application/json' } }));
      if (url === 'https://lot-retrieval-bidder.api.prod.goldin.com/api/meta_slug/synthetic-offline-goldin-lot') return Promise.resolve(new Response(JSON.stringify({ lot: detail }), { headers: { 'content-type': 'application/json' } }));
      throw new Error(`Denied ${url}`);
    }));
    const result = await lookupSpecialistMarketplace(target);
    const record = [...result.sales, ...result.context][0];
    expect(record.identityMatched).toBe(false);
    expect(record.valuationEligible).toBe(false);
    expect(record.lotQuantity).toBeNull();
    expect(record.exclusionReason).toMatch(/opposing|lot/i);
    expect(record.goldinOriginalObservations).toMatchObject({ search, detail });
    expect({ search, detail }).toEqual(before);
  });
  it('arbitrary singular provenance establishes form without inventing quantity', async () => {
    const record = await lookup({ description: 'Offered is this rookie card. This example is from the North Star Collection.' }, 'search');
    expect(record.saleForm).toBe('single');
    expect(record.lotQuantity).toBeNull();
    expect(record.description).toBe('Offered is this rookie card. This example is from the North Star Collection.');
    expect(record.exclusionReason ?? '').not.toMatch(/lot|bundle/i);
    expect(record).not.toHaveProperty('identityApproval');
  });
  it('opposing description physical grade remains independent', async () => {
    expect(assessGoldinSportsCardCandidate(target, title, 'The offered card is graded PSA 8.')).toMatchObject({ grade: null, gradeState: 'conflicted' });
    const record = await lookup({ description: 'The offered card is graded PSA 8.' }, 'search');
    expect(record.grade).toBeNull();
    expect(record.identityMatched).toBe(false);
    expect(record.exclusionReason).toMatch(/physical card grade observations conflict/i);
  });
  it('search/detail physical aliases cannot be overwritten by later matching values', async () => {
    const search = publicLot({ grade: '8', meta_slug: 'synthetic-offline-goldin-lot' });
    const detail = publicLot({ grade: '7' });
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === 'https://d1wu47wucybvr3.cloudfront.net/api/lots_v2') return Promise.resolve(new Response(JSON.stringify({ searchalgolia: { lots: [search] } }), { headers: { 'content-type': 'application/json' } }));
      if (url === 'https://lot-retrieval-bidder.api.prod.goldin.com/api/meta_slug/synthetic-offline-goldin-lot') return Promise.resolve(new Response(JSON.stringify({ lot: detail }), { headers: { 'content-type': 'application/json' } }));
      throw new Error(`Denied ${url}`);
    }));
    const result = await lookupSpecialistMarketplace(target);
    const record = [...result.sales, ...result.context][0];
    expect(record.grade).toBeNull();
    expect(record.identityMatched).toBe(false);
    expect(record.goldinOriginalObservations).toMatchObject({ search: { grade: '8' }, detail: { grade: '7' } });
  });
  it.each([null, '', 'Unknown'])('description channel preserves exact %s rather than JSON details', async description => {
    const record = await lookup({ description });
    expect(record.description).toBe(description);
    expect(record.itemDetails).not.toHaveProperty('description');
  });
  it('non-sports comic numeric and coin designation behavior stays unchanged', () => {
    expect(resolveSpecialistCandidateGrade({ ...target, category: 'comics' }, 'X-Men #137 CGC Signature Series 9.6')).toBe('9.6');
    expect(resolveSpecialistCandidateGrade({ ...target, category: 'coins' }, '1896 Morgan Dollar PCGS MS63')).toBe('MS63');
    expect(identityReview({ ...target, category: 'comics', title: 'X-Men #137', grade: '9.8', certificationCompany: 'CGC', itemDetails: '{}' }, 'X-Men #137 CGC 9.6', '', '9.6', 'CGC').matched).toBe(false);
  });
  it('genuine opposing grader remains blocking', async () => {
    const record = await lookup({ title: '1980 Topps #482 Rickey Henderson Rookie Card BGS 7', grading_company: 'BGS' });
    expect(record.identityMatched).toBe(false);
    expect(record.exclusionReason).toMatch(/grading company/i);
  });
  it.each([{ grading_company: ['PSA', 'BGS'] }, { grading_company: 'PSA', details: { grader: 'BGS' } }])('opposing original grader aliases remain independent %#', async raw => {
    const record = await lookup(raw, 'search');
    expect(record.identityMatched).toBe(false);
    expect(record.valuationEligible).toBe(false);
    expect(record.exclusionReason).toMatch(/original grading company observations conflict/i);
    expect(record.rawMetadata).toMatchObject(raw);
  });
  it('malformed physical-grade value remains Unknown rather than selecting title agreement', async () => {
    const record = await lookup({ grade: 'Unknown qualifier 7' });
    expect(record.grade).toBeNull();
    expect(record.identityMatched).toBe(false);
    expect(record.exclusionReason).toMatch(/physical card grade.*review/i);
  });
  it('signed candidate against explicitly unsigned target remains a genuine conflict', async () => {
    const record = await lookup({ title: `${title} Signed`, signed: 'yes' });
    expect(record.identityMatched).toBe(false);
    expect(record.exclusionReason).toMatch(/autograph|signed form/i);
  });
});
