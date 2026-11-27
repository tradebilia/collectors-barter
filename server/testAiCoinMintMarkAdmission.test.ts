import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn(), db: vi.fn(() => { throw new Error('Real database forbidden in mint-mark tests'); }) }));
vi.mock('./_core/env', () => ({ ENV: { jwtSecret: 'synthetic-coin-mint-signing-key', appId: 'offline-mint' } }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
vi.mock('./db', () => ({ getDb: offline.db, requireDb: offline.db }));
import { testAIRouter, annotateSoldComparableCandidate, finalizeMercariContextResult } from './testAIRouter';
import { lookupMercariSoldComps } from './soldCompsAdditionalMarketData';
import { applyVisualSourceReviews, buildDeclaredIdentityReviews, buildVisualTargetMetadata, coinCandidateMintMark, type VisualSourceReview } from './testAiVisualSourceFilter';
import { buildMercariAnalysisSales } from '../shared/testAiMercariTransport';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { createServerFinalIdentityApproval, sealCanonicalObservation, verifyCanonicalObservation } from './testAiCanonicalObservation';
import type { MarketSale } from './testAiComparableEngine';
const IMAGE = 'https://example.test/mint/target.jpg';
const TARGET = { title: '1903 Morgan Silver Dollar PCGS MS65', category: 'coins', itemType: 'single_coin', grade: 'MS65', certificationCompany: 'PCGS',
  itemDetails: JSON.stringify({ year: '1903', country: 'United States', variety: 'Morgan', composition: 'Silver', denomination: '1', isGraded: 'yes' }) };
const CANDIDATE = '1903-O Morgan Silver Dollar PCGS MS65';
const evidence = { identityMatches: true, dateMatches: true, varietyMatches: true, denominationMatches: true, artworkMatches: true,
  slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true, rawOrLooseVisible: false };
let mint: boolean | undefined;
let differences: VisualSourceReview['visualDifferences'];
let rows: Record<string, unknown>[];
const caller = () => testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any });
const row = (extra: Record<string, unknown> = {}) => ({ itemId: 'm54069072197', title: CANDIDATE, price: '1299.99', currency: 'USD', status: 'sold', marketplace: 'mercari',
  url: 'https://www.mercari.com/us/item/m54069072197/', imageUrl: 'https://example.test/mint/candidate.jpg', ...extra });
const review = (mark = mint): VisualSourceReview => ({ candidateIndex: 0, verdict: 'match', confidence: 'high', rationale: 'Synthetic deciding Coin review.',
  ...(differences ? { visualDifferences: differences } : {}),
  visualEvidence: { ...evidence, ...(mark === undefined ? {} : { mintMarkMatches: mark }) } });
const metadata = buildVisualTargetMetadata(TARGET);
beforeEach(() => {
  vi.clearAllMocks(); mint = false; differences = undefined; rows = [row()];
  vi.stubEnv('SOLD_COMPS_API_KEY', 'synthetic-mint-provider-key'); vi.stubEnv('SOLID_COMPS_API_KEY', '');
  offline.fetch.mockImplementation(async (url: string | URL) => {
    const parsed = new URL(String(url));
    if (parsed.origin !== 'https://api.sold-comps.com' || parsed.pathname !== '/v1/mercari') throw new Error('Unconfigured network forbidden');
    return new Response(JSON.stringify({ items: rows }));
  });
  vi.stubGlobal('fetch', offline.fetch);
  offline.model.mockImplementation(async (request: any) => {
    const text = request.messages[0].content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n');
    const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
    if (index === undefined) throw new Error('Unconfigured model boundary');
    return { choices: [{ message: { content: JSON.stringify({ reviews: [{ ...review(), candidateIndex: Number(index) }] }) } }] };
  });
});
afterEach(() => { expect(offline.db).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function source(target = TARGET) {
  return await caller().getMercariSoldCompsData({ ...target, imageUrl: IMAGE, approvalTarget: target, approvalTargetImageReference: IMAGE }) as any;
}
async function finalAudit(packet: any, target = TARGET) {
  const intake = buildItemAuditSubmission([{ id: 'mercari_sold_comps', label: 'Mercari Sold', kind: 'market_completed', packet }], 'mint-item-a');
  return caller().auditItemValuation({ item: { ...target, approvalTargetImageReference: IMAGE }, sales: intake.submitted });
}
describe('Single Coin mint-mark exclusion through actual Mercari approval and Item A valuation', () => {
  it('does not sign or value the reported 1903-O candidate when deciding evidence says false despite a top-level match', async () => {
    const packet = await source(); const candidate = packet.audit.ledger.find((r: any) => r.title === CANDIDATE);
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(candidate).toMatchObject({ valuationEligible: false, hardException: true, visualReviewStatus: 'mismatch',
      evidenceDisposition: 'rejected_objective_conflict', visualExecution: { hardExclusion: true, identity: { result: 'mismatch', origin: 'visual' } } });
    expect(candidate.identityApproval).toBeUndefined(); expect(candidate.visualAdmissionReason).toMatch(/mint mark O/i);
    expect(candidate.visualAudit.initialVerdict).toBe('match'); expect(candidate.visualAudit.initialEvidence.mintMarkMatches).toBe(false);
    const result = await finalAudit(packet);
    expect(result.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
    expect(result.snapshot.profile.primaryValue).toBeNull();
    const repeated = await finalAudit(packet); expect(repeated.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
    expect(candidateFinalDecision({ ...candidate, valuationUse: result.snapshot.profile.comparables[0]?.valuationUse }).label).not.toBe('USED IN VALUATION');
  });
  it('holds unreadable or omitted mint evidence for manual review without a hard exclusion or pricing authority', async () => {
    mint = undefined; const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.valuationEligible).toBe(false); expect(candidate.identityApproval).toBeUndefined();
    expect(candidate.hardException).not.toBe(true); expect(candidate.visualExecution.hardExclusion).not.toBe(true);
    expect(candidate.visualReviewStatus).toBe('unreadable'); expect(candidate.visualAdmissionReason).toMatch(/mint.*unresolved/i);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('keeps the same candidate admissible when its mint mark is visually confirmed even when target metadata omits the mint', async () => {
    mint = true; const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.valuationEligible).toBe(true); expect(candidate.identityApproval).toBeTruthy();
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
    expect(offline.model).toHaveBeenCalledTimes(1);
  });
  it('treats an explicitly identified Philadelphia/P candidate as compatible with an omitted U.S. target mint', async () => {
    mint = true;
    rows = [row({ title: '1903-P Morgan Silver Dollar PCGS MS65' })];
    const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.valuationEligible).toBe(true); expect(candidate.hardException).not.toBe(true);
    expect(candidate.identityApproval?.candidateMintMark).toBe('P');
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
  });
  it.each(['mintMark', 'mint'])('accepts structured Philadelphia/%s evidence with the same omitted U.S. target mint', async alias => {
    mint = true;
    rows = [row({ title: TARGET.title, [alias]: 'Philadelphia', itemDetails: { [alias]: 'P' } })];
    const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.valuationEligible).toBe(true); expect(candidate.hardException).not.toBe(true);
    expect(candidate.identityApproval?.candidateMintMark).toBe('P');
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
  });
  it.each(['mintMark', 'mint'])('uses structured %s evidence when the candidate title omits the mark', async alias => {
    rows = [row({ title: TARGET.title, [alias]: 'O', itemDetails: { [alias]: 'O' } })];
    const packet = await source(); expect(packet.audit.ledger[0].valuationEligible).toBe(false);
    expect(packet.audit.ledger[0].hardException).toBe(true);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('retains candidate omission as pre-visual unknown while requiring evidence for a target-declared mark', async () => {
    const target = { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), mintMark: 'O' }) };
    rows = [row({ title: TARGET.title })]; mint = undefined;
    expect(buildDeclaredIdentityReviews(rows, buildVisualTargetMetadata(target))).toEqual([]);
    const packet = await source(target); expect(offline.model).toHaveBeenCalled();
    expect(packet.audit.ledger[0].hardException).not.toBe(true); expect(packet.audit.ledger[0].valuationEligible).toBe(false);
    expect((await finalAudit(packet, target)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('retains genuine explicit O-versus-S pre-visual rejection without spending a visual call', async () => {
    const target = { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), mintMark: 'O' }) };
    rows = [row({ title: '1903-S Morgan Silver Dollar PCGS MS65', mintMark: 'S' })];
    const packet = await source(target); expect(offline.model).not.toHaveBeenCalled();
    expect((await finalAudit(packet, target)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('does not infer a mint conflict or force a mint checkbox when neither item declares a mark', async () => {
    rows = [row({ title: TARGET.title })]; mint = undefined;
    const packet = await source(); expect(packet.audit.ledger[0].valuationEligible).toBe(true);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
  });
  it.each(['1888-O Morgan Silver Dollar PCGS MS65', '1878-CC Morgan Silver Dollar PCGS MS65', '1903–O Morgan Silver Dollar PCGS MS65'])
  ('detects supported year/title mint notation without changing year or score: %s', async title => {
    const year = title.slice(0, 4), target = { ...TARGET, title: `${year} Morgan Silver Dollar PCGS MS65`,
      itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), year }) };
    rows = [row({ title })]; const packet = await source(target);
    expect(packet.audit.ledger[0].valuationEligible).toBe(false); expect(packet.audit.ledger[0].hardException).toBe(true);
  });
  it('does not apply the Coin rule to another category with a year-letter title', () => {
    const movie = 'title=1903-O Film; category=movies; itemType=individual_movie; fullItemDetails={}';
    const attached = applyVisualSourceReviews([{ title: '1903-O Film' }], [review(false)], 1, { targetMetadata: movie, visualAcceptanceIsFinal: true }).listings[0];
    expect(attached.hardException).not.toBe(true); expect(attached.visualReviewStatus).toBe('match');
  });
  it('does not apply Single Coin mint exclusions to coin sets or paper money', () => {
    for (const itemType of ['coin_set', 'paper_money']) {
      const targetMetadata = buildVisualTargetMetadata({ ...TARGET, itemType });
      const attached = applyVisualSourceReviews([{ title: CANDIDATE }], [review(false)], 1, { targetMetadata, visualAcceptanceIsFinal: true }).listings[0];
      expect(attached.hardException).not.toBe(true);
    }
  });
  it.each([true, false, undefined])('uses only deciding retry mint evidence %s, never an older observation', mark => {
    const finalEvidence = { ...evidence, ...(mark === undefined ? {} : { mintMarkMatches: mark }) };
    const reviewed: VisualSourceReview = { ...review(mark), visualAudit: { imageCount: 2, initialVerdict: 'match', initialConfidence: 'high',
      initialEvidence: { ...evidence, mintMarkMatches: mark !== true }, finalEvidence, retryVerdict: 'match', retryConfidence: 'high',
      retryStatus: 'performed', adjudicationStatus: 'confirmed', finalPass: 'high_resolution_retry' } };
    const attached = applyVisualSourceReviews([{ title: CANDIDATE }], [reviewed], 1, { targetMetadata: metadata, visualAcceptanceIsFinal: true }).listings[0];
    expect(attached.visualReviewStatus).toBe(mark === true ? 'match' : mark === false ? 'mismatch' : 'unreadable');
    expect(attached.hardException === true).toBe(mark === false);
  });
  it('does not let either annotation or Mercari context finalization reopen a matched-but-mint-conflicting row', async () => {
    const provider = await lookupMercariSoldComps(TARGET, offline.fetch, { apiKey: 'synthetic-mint-provider-key' });
    const original = provider.listings[0]; const reviewed = review(false);
    const candidate = { ...original, visualReviewStatus: 'match', visualEvidence: reviewed.visualEvidence,
      visualReviewRationale: reviewed.rationale, evidenceDisposition: 'rejected_objective_conflict', hardException: true,
      visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialEvidence: reviewed.visualEvidence,
        retryStatus: 'not_needed', finalPass: 'initial' } };
    const annotated = annotateSoldComparableCandidate(candidate, { category: 'coins', targetItemType: 'single_coin', certificationCompany: '',
      targetGrade: null, targetNumber: null, targetPlayer: null, targetMetadata: metadata, visualReviewRequired: true });
    expect(annotated.visualReviewStatus).toBe('mismatch'); expect(annotated.valuationEligible).toBe(false);
    const packet = finalizeMercariContextResult({ listings: [], contextListings: [candidate], visualFilter: { listings: [], contextListings: [candidate] },
      audit: { ledger: [candidate] } }, [original], { input: TARGET, effectiveTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, approvalImageReference: IMAGE });
    expect(packet.audit.ledger[0].identityApproval).toBeUndefined(); expect(packet.audit.ledger[0].valuationEligible).toBe(false);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
    expect(offline.model).not.toHaveBeenCalled();
  });
  it('authenticates a matching structured-only mint without restoring general candidate metadata authority', async () => {
    mint = true; rows = [row({ title: TARGET.title, mintMark: 'Unknown', itemDetails: { mint: 'O' } })];
    const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.valuationEligible).toBe(true); expect(candidate.identityApproval.candidateMintMark).toBe('O');
    expect(candidate.identityApproval.candidateIdentityFields).toBeUndefined();
    const transported = buildMercariAnalysisSales(packet, true);
    expect(verifyCanonicalObservation(transported[0]).verified).toBe(true);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
    const changedImage = { ...TARGET, approvalTargetImageReference: 'https://example.test/mint/other.jpg' };
    expect((await caller().auditItemValuation({ item: changedImage, sales: transported })).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('does not let placeholders or malformed values hide real title or alias evidence', () => {
    for (const value of ['Unknown', 'N/A', '', {}, ['O']]) {
      expect(coinCandidateMintMark({ title: CANDIDATE, mintMark: value })).toBe('O');
    }
    expect(coinCandidateMintMark({ title: TARGET.title, mintMark: 'Unknown', mint: 'O' })).toBe('O');
    expect(coinCandidateMintMark({ title: '1903 US Morgan Silver Dollar' })).toBe('');
  });
  it('carries the named mint policy into the actual visual prompt and keeps unknown distinct from visible absence', async () => {
    await source(); const text = offline.model.mock.calls[0][0].messages[0].content.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n');
    expect(text).toContain('candidate explicitly identifies mint mark O'); expect(text).toMatch(/cropped|obscured/i);
    expect(text).toContain('omit mintMarkMatches'); expect(text).toMatch(/visibly absent/i);
  });
  it.each([false, undefined])('does not let direct final-v2 approval minting bypass mint evidence %s', mark => {
    const sale: MarketSale = { title: CANDIDATE, price: 1299.99, currency: 'USD', date: '2026-11-20', sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: 'ebay', saleId: '123456789012', url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    const reviewed: VisualSourceReview = { ...review(mark), visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high',
      initialEvidence: { ...evidence, ...(mark === undefined ? {} : { mintMarkMatches: mark }) }, retryStatus: 'not_needed', finalPass: 'initial' } };
    const reasons: string[] = [];
    const approval = createServerFinalIdentityApproval({ sale, target: TARGET, reviewedTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed, visualAcceptanceIsFinal: true, onRejected: r => reasons.push(r) });
    expect(approval).toBeNull(); expect(reasons.join(';')).toMatch(/MINT_MARK/);
  });
  it('rejects a pre-repair signed false-mint approval on verification, but retains signed matching-mint authority', () => {
    const sale: MarketSale = { title: CANDIDATE, price: 1299.99, currency: 'USD', date: '2026-11-20', sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: 'ebay', saleId: '123456789012', url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    const reviewed = { ...review(true), visualAudit: { imageCount: 1, initialVerdict: 'match' as const, initialConfidence: 'high' as const,
      initialEvidence: { ...evidence, mintMarkMatches: true }, retryStatus: 'not_needed' as const, finalPass: 'initial' as const } };
    const approval = createServerFinalIdentityApproval({ sale, target: TARGET, reviewedTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed, visualAcceptanceIsFinal: true });
    expect(approval).toBeTruthy(); const sealed = sealCanonicalObservation('sold_comps', sale, { identityApproval: approval });
    expect(verifyCanonicalObservation({ ...sale, ...sealed }).verified).toBe(true);
    // Synthetic known test key simulates an authentic token minted by the old
    // implementation; production minting remains closed and cannot issue this.
    const [encoded] = sealed.provenanceToken!.split('.'); const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    delete payload.identityApproval.candidateMintMark;
    payload.identityApproval.decidingEvidence.mintMarkMatches = false;
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: 'sold_comps', facts: payload.facts,
      acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const changed = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', 'synthetic-coin-mint-signing-key').update(changed).digest('base64url');
    const verified = verifyCanonicalObservation({ ...sale, provenanceToken: `${changed}.${signature}` });
    expect(verified.verified).toBe(false);
  });
  it.each([CANDIDATE, TARGET.title])('blocks a hard deciding mint difference despite a true checkbox: %s', async title => {
    mint = true; rows = [row({ title })];
    differences = [{ field: 'mintMark', targetObservation: 'Relevant reverse area clearly visible; no O mint mark',
      candidateObservation: 'Visible O mint mark', impact: 'hard material identity conflict' }];
    const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.visualReviewStatus).toBe('mismatch'); expect(candidate.hardException).toBe(true);
    expect(candidate.visualExecution.hardExclusion).toBe(true); expect(candidate.identityApproval).toBeUndefined();
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('does not hard-exclude an obscured mint difference, or permit a contradictory true checkbox to approve it', async () => {
    mint = true;
    differences = [{ field: 'Mint Mark', targetObservation: 'Mint area obscured and unreadable',
      candidateObservation: 'Visible O mint mark', impact: 'material identity unresolved' }];
    const packet = await source(); const candidate = packet.audit.ledger[0];
    expect(candidate.visualReviewStatus).toBe('unreadable'); expect(candidate.hardException).not.toBe(true);
    expect(candidate.identityApproval).toBeUndefined(); expect(candidate.valuationEligible).toBe(false);
  });
  it('keeps unrelated hard differences diagnostic after a final image match', async () => {
    mint = true;
    differences = [{ field: 'composition', targetObservation: 'Silver', candidateObservation: 'Copper', impact: 'hard metadata conflict' }];
    const packet = await source(); expect(packet.audit.ledger[0].valuationEligible).toBe(true);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
  });
  it.each(['Unknown', 'N/A', ''])('does not let target primary mint %s suppress a known O alias', async placeholder => {
    const target = { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), mintMark: placeholder, mint: 'O' }) };
    rows = [row({ title: TARGET.title })]; mint = undefined;
    const packet = await source(target); const candidate = packet.audit.ledger[0];
    expect(candidate.visualReviewStatus).toBe('unreadable'); expect(candidate.identityApproval).toBeUndefined();
    expect(candidate.valuationEligible).toBe(false); expect(candidate.hardException).not.toBe(true);
    expect((await finalAudit(packet, target)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it.each([false, undefined, true])('rejects authentic old structured-only tokens without a signed mint presence/absence attestation: %s', async mark => {
    mint = true; rows = [row({ title: TARGET.title, mintMark: 'O' })];
    const packet = await source(); const sale = buildMercariAnalysisSales(packet, true)[0];
    expect(verifyCanonicalObservation(sale).verified).toBe(true);
    const [encoded] = sale.provenanceToken!.split('.'); const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    delete payload.identityApproval.candidateMintMark;
    if (mark === undefined) delete payload.identityApproval.decidingEvidence.mintMarkMatches;
    else payload.identityApproval.decidingEvidence.mintMarkMatches = mark;
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: 'mercari_sold_comps', facts: payload.facts,
      acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const changed = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', 'synthetic-coin-mint-signing-key').update(changed).digest('base64url');
    const cached = { ...sale, provenanceToken: `${changed}.${signature}` };
    expect(verifyCanonicalObservation(cached).verified).toBe(false);
    expect((await caller().auditItemValuation({ item: { ...TARGET, approvalTargetImageReference: IMAGE }, sales: [cached] }))
      .snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it('signs explicit absence of a declared mint when neither item supplies a mark, without requiring a checkbox', async () => {
    rows = [row({ title: TARGET.title })]; mint = undefined;
    const packet = await source(); expect(packet.audit.ledger[0].identityApproval.candidateMintMark).toBe('');
    expect(verifyCanonicalObservation(buildMercariAnalysisSales(packet, true)[0]).verified).toBe(true);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
  });
  it('rejects direct final-v2 issuance for a hard mint difference with true evidence and verifies old signed differences too', () => {
    const sale: MarketSale = { title: CANDIDATE, price: 1299.99, currency: 'USD', date: '2026-11-20', sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: 'ebay', saleId: '123456789012', url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    const reviewed = { ...review(true), visualAudit: { imageCount: 1, initialVerdict: 'match' as const, initialConfidence: 'high' as const,
      initialEvidence: { ...evidence, mintMarkMatches: true }, retryStatus: 'not_needed' as const, finalPass: 'initial' as const } };
    const options = { sale, target: TARGET, reviewedTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed, visualAcceptanceIsFinal: true };
    const valid = createServerFinalIdentityApproval(options); expect(valid).toBeTruthy();
    const sealed = sealCanonicalObservation('sold_comps', sale, { identityApproval: valid });
    const hard = [{ field: 'mintMark', targetObservation: 'No O mint mark, area clearly visible', candidateObservation: 'Visible O mint mark', impact: 'hard material identity conflict' }];
    expect(createServerFinalIdentityApproval({ ...options, review: { ...reviewed, visualDifferences: hard } })).toBeNull();
    const [encoded] = sealed.provenanceToken!.split('.'); const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    payload.identityApproval.visualDifferences = hard;
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: 'sold_comps', facts: payload.facts,
      acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const changed = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', 'synthetic-coin-mint-signing-key').update(changed).digest('base64url');
    expect(verifyCanonicalObservation({ ...sale, provenanceToken: `${changed}.${signature}` }).verified).toBe(false);
  });
  it('does not let raw matched context rows with hard mint differences be re-promoted by annotation or final sealing', async () => {
    const provider = await lookupMercariSoldComps(TARGET, offline.fetch, { apiKey: 'synthetic-mint-provider-key' });
    const original = provider.listings[0]; const reviewed = review(true);
    const candidate = { ...original, visualReviewStatus: 'match', visualEvidence: reviewed.visualEvidence,
      visualReviewRationale: reviewed.rationale,
      visualDifferences: [{ field: 'Mint Mark', targetObservation: 'No O mint mark, area clearly visible', candidateObservation: 'Visible O mint mark', impact: 'hard material identity conflict' }],
      visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high', initialEvidence: reviewed.visualEvidence,
        retryStatus: 'not_needed', finalPass: 'initial' } };
    const annotated = annotateSoldComparableCandidate(candidate, { category: 'coins', targetItemType: 'single_coin', certificationCompany: '',
      targetGrade: null, targetNumber: null, targetPlayer: null, targetMetadata: metadata, visualReviewRequired: true });
    expect(annotated.visualReviewStatus).toBe('mismatch'); expect(annotated.valuationEligible).toBe(false);
    const packet = finalizeMercariContextResult({ listings: [], contextListings: [candidate], visualFilter: { listings: [], contextListings: [candidate] },
      audit: { ledger: [candidate] } }, [original], { input: TARGET, effectiveTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, approvalImageReference: IMAGE });
    expect(packet.audit.ledger[0].identityApproval).toBeUndefined(); expect(packet.audit.ledger[0].valuationEligible).toBe(false);
    expect((await finalAudit(packet)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
  it.each(['O', ''])('keeps signed candidate mint %s bound if provider metadata changes after issuance', async initial => {
    const sale: MarketSale = { title: TARGET.title, price: 1299.99, currency: 'USD', date: '2026-11-20', sourceId: 'sold_comps', sourceAdapter: 'sold_comps',
      originMarketplace: 'ebay', saleId: '123456789012', url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    (sale as any).mintMark = initial;
    const ownEvidence = { ...evidence, ...(initial ? { mintMarkMatches: true } : {}) };
    const reviewed: VisualSourceReview = { ...review(), visualEvidence: ownEvidence, visualAudit: { imageCount: 1,
      initialVerdict: 'match', initialConfidence: 'high', initialEvidence: ownEvidence, retryStatus: 'not_needed', finalPass: 'initial' } };
    const approval = createServerFinalIdentityApproval({ sale, target: TARGET, reviewedTarget: TARGET, targetMetadata: metadata,
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed, visualAcceptanceIsFinal: true });
    expect(approval).toBeTruthy(); expect(sealCanonicalObservation('sold_comps', sale, { identityApproval: approval }).identityApproval?.candidateMintMark).toBe(initial);
    (sale as any).mintMark = initial ? 'S' : 'O';
    const sealed = sealCanonicalObservation('sold_comps', sale, { identityApproval: approval });
    expect(sealed.identityApproval).toBeUndefined();
    expect((await caller().auditItemValuation({ item: { ...TARGET, approvalTargetImageReference: IMAGE }, sales: [{ ...sale, ...sealed }] }))
      .snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
  });
});

// Alias equivalence is an admission/scoring rule, not a signed-fact rewrite.
// Keep the existing synthetic HTTP/model/env seams and actual route helpers.
describe('U.S. mint aliases through genuine Mercari receipts and repeat Item A audits', () => {
  const mintRows = (candidate: any) => (candidate.metadataFieldComparisons ?? []).filter((comparison: any) =>
    /^(?:mint|mintmark)$/.test(String(comparison.fieldKey ?? comparison.targetField).toLowerCase().replace(/[^a-z]/g, '')));
  function assertMintFifteen(candidate: any) {
    const awards = (candidate.metadataScoreAwards ?? []).filter((award: any) => award.field === 'mintMark');
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({ awardedPoints: 15 });
    const comparisons = mintRows(candidate);
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0]).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 15 } });
  }
  const namedTarget = (name: string) => ({ ...TARGET,
    itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), mintMark: name }) });
  const positiveCases = [
    { label: 'New Orleans Mint target versus title O', target: namedTarget('New Orleans Mint'),
      candidate: row(), rawMint: 'O', targetMint: 'new orleans mint',
      aliasDifference: [{ field: 'Mint Mark', targetObservation: 'New Orleans Mint', candidateObservation: 'O', impact: 'hard material identity difference' }] },
    { label: 'New Orleans Mint target versus structured short New Orleans', target: namedTarget('New Orleans Mint'),
      candidate: row({ title: TARGET.title, mint: 'New Orleans', itemDetails: { mint: 'New Orleans' } }),
      rawMint: 'NEW ORLEANS', targetMint: 'new orleans mint' },
    { label: '1854 Dahlonega Mint target versus historical title D',
      // A Liberty Head half eagle is a five-dollar gold coin, not a Morgan dollar.
      target: { ...TARGET, title: '1854 Liberty Head Gold Five Dollars PCGS MS65',
        itemDetails: JSON.stringify({ year: '1854', country: 'United States', series: 'Liberty Head', variety: 'Liberty Head',
          denomination: 'Five Dollars', composition: 'Gold', isGraded: 'yes', mintMark: 'Dahlonega Mint' }) },
      candidate: row({ title: '1854-D Liberty Head Gold Five Dollars PCGS MS65',
        itemDetails: { year: '1854', country: 'United States', variety: 'Liberty Head', denomination: 'Five Dollars', composition: 'Gold' } }),
      rawMint: 'D', targetMint: 'dahlonega mint' },
    { label: '1921 Denver Mint target versus current-branch title D',
      target: { ...TARGET, title: '1921 Morgan Silver Dollar PCGS MS65',
        itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), year: '1921', mintMark: 'Denver Mint' }) },
      candidate: row({ title: '1921-D Morgan Silver Dollar PCGS MS65' }), rawMint: 'D', targetMint: 'denver mint' },
  ];
  it.each(positiveCases)('$label keeps the raw mint attestation, actual mint15 and one row across two final audits', async fixture => {
    mint = true; rows = [fixture.candidate]; differences = fixture.aliasDifference;
    const packet = await source(fixture.target);
    expect(packet.audit.ledger).toHaveLength(1);
    const candidate = packet.audit.ledger[0];
    expect(candidate).toMatchObject({ valuationEligible: true, visualReviewStatus: 'match' });
    expect(candidate.hardException).not.toBe(true);
    expect(candidate.identityApproval).toMatchObject({ candidateMintMark: fixture.rawMint,
      decidingEvidence: { mintMarkMatches: true }, targetFields: { mintMark: fixture.targetMint } });
    expect(candidate.identityApproval.candidateIdentityFields).toBeUndefined();
    assertMintFifteen(candidate);
    expect(offline.model).toHaveBeenCalledTimes(1);
    const callsBeforeAudits = { model: offline.model.mock.calls.length, http: offline.fetch.mock.calls.length };
    const transported = buildMercariAnalysisSales(packet, true);
    expect(transported).toHaveLength(1);
    expect((transported[0].identityApproval as any).candidateMintMark).toBe(fixture.rawMint);
    const token = transported[0].provenanceToken!;
    const [encoded, signature] = token.split('.');
    expect(signature).toBe(createHmac('sha256', 'synthetic-coin-mint-signing-key').update(encoded).digest('base64url'));
    const signed = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    expect(signed.identityApproval.candidateMintMark).toBe(fixture.rawMint);
    expect(signed.identityApproval.targetFields.mintMark).toBe(fixture.targetMint);
    expect(signed.facts.price).toBe(1299.99);
    expect(transported[0].price).toBe(1299.99);
    const verified = verifyCanonicalObservation(transported[0]);
    expect(verified.verified).toBe(true);
    expect(verified.sale.price).toBe(1299.99);
    expect((verified.sale as any).identityApproval.candidateMintMark).toBe(fixture.rawMint);
    for (const audit of [await finalAudit(packet, fixture.target), await finalAudit(packet, fixture.target)]) {
      expect(audit.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
      expect(audit.snapshot.profile.primaryValue).toBe(1300); // Existing whole-dollar valuation rounding.
      expect(audit.snapshot.profile.comparables).toHaveLength(1);
      // Audit transports may omit scorer diagnostics; when exposed, they must
      // retain the actual source award and one canonical Mint mark row.
      const comparable = audit.snapshot.profile.comparables[0];
      if (comparable.metadataScoreAwards !== undefined || comparable.metadataFieldComparisons !== undefined) assertMintFifteen(comparable);
    }
    expect(offline.model).toHaveBeenCalledTimes(callsBeforeAudits.model);
    expect(offline.fetch).toHaveBeenCalledTimes(callsBeforeAudits.http);
    expect(transported[0].provenanceToken).toBe(token);
    expect(candidate.identityApproval.candidateMintMark).toBe(fixture.rawMint);
    expect(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString())).toEqual(signed);
  });

  it('keeps genuine S versus named New Orleans/O rejected previsual with no model or valuation on repeat audits', async () => {
    mint = true; const target = namedTarget('New Orleans Mint');
    rows = [row({ title: '1903-S Morgan Silver Dollar PCGS MS65', mint: 'San Francisco' })];
    const packet = await source(target); const candidate = packet.audit.ledger[0];
    expect(offline.model).not.toHaveBeenCalled();
    expect(buildDeclaredIdentityReviews(rows, buildVisualTargetMetadata(target))).toMatchObject([{ verdict: 'mismatch' }]);
    expect(buildDeclaredIdentityReviews(rows, buildVisualTargetMetadata(target))[0].rationale).toMatch(/Coin mintMark differs.*New Orleans Mint.*San Francisco/i);
    expect(candidate.visualReviewRationale ?? candidate.visualAdmissionReason ?? candidate.evidenceReasons?.join(';')).toMatch(/mintMark differs/i);
    expect(candidate.valuationEligible).toBe(false);
    expect(candidate.identityApproval).toBeUndefined();
    for (const audit of [await finalAudit(packet, target), await finalAudit(packet, target)]) {
      expect(audit.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
      expect(audit.snapshot.profile.primaryValue).toBeNull();
    }
    expect(offline.model).not.toHaveBeenCalled();
  });

  it('does not turn a visually false short-name alias into approval or valuation', async () => {
    mint = false; const target = namedTarget('New Orleans Mint');
    rows = [row({ title: TARGET.title, mint: 'New Orleans', itemDetails: { mint: 'New Orleans' } })];
    const packet = await source(target); const candidate = packet.audit.ledger[0];
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(candidate).toMatchObject({ valuationEligible: false, hardException: true, visualReviewStatus: 'mismatch',
      visualAudit: { initialVerdict: 'match', initialEvidence: { mintMarkMatches: false } } });
    expect(candidate.identityApproval).toBeUndefined();
    for (const audit of [await finalAudit(packet, target), await finalAudit(packet, target)]) {
      expect(audit.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
      expect(audit.snapshot.profile.primaryValue).toBeNull();
    }
    expect(offline.model).toHaveBeenCalledTimes(1);
  });

  it('does not replay a full-name target token for the equivalent short-name target: the raw fingerprint remains bound', async () => {
    mint = true; const full = namedTarget('New Orleans Mint'), short = namedTarget('New Orleans');
    rows = [row({ title: TARGET.title, mint: 'New Orleans' })];
    const packet = await source(full), sale = buildMercariAnalysisSales(packet, true)[0];
    const token = sale.provenanceToken!, signed = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    expect(verifyCanonicalObservation(sale).verified).toBe(true);
    expect(signed.identityApproval.targetFields.mintMark).toBe('new orleans mint');
    expect(signed.identityApproval.candidateMintMark).toBe('NEW ORLEANS');
    const { canonicalizeIdentityApprovalTarget } = await import('../shared/testAiIdentityApprovalTarget');
    const fullFingerprint = createHash('sha256').update(canonicalizeIdentityApprovalTarget(full).serialized).digest('hex');
    const shortFingerprint = createHash('sha256').update(canonicalizeIdentityApprovalTarget(short).serialized).digest('hex');
    expect(signed.identityApproval.targetFingerprint).toBe(fullFingerprint);
    expect(shortFingerprint).not.toBe(fullFingerprint);
    const calls = offline.model.mock.calls.length;
    expect((await finalAudit(packet, full)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
    for (const audit of [await finalAudit(packet, short), await finalAudit(packet, short)]) {
      expect(audit.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(0);
      expect(audit.snapshot.profile.primaryValue).toBeNull();
    }
    expect((await finalAudit(packet, full)).snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
    expect(offline.model).toHaveBeenCalledTimes(calls);
    expect(sale.provenanceToken).toBe(token);
    expect(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString())).toEqual(signed);
  });

  it('issues and verifies a genuine legacy retry adjudication with an alias-only deciding mint difference, but rejects signed S versus O', () => {
    const target = namedTarget('New Orleans Mint');
    const sale: MarketSale = { title: CANDIDATE, price: 1299.99, currency: 'USD', date: '2026-11-20',
      sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleId: '123456789012',
      url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold',
      visualRequirement: 'required', visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    const deciding = { ...evidence, mintMarkMatches: true };
    const aliasOnly = [{ field: 'Mint Mark', targetObservation: 'New Orleans Mint', candidateObservation: 'O',
      impact: 'hard material identity difference' }];
    const reviewed: VisualSourceReview = { ...review(true), visualDifferences: aliasOnly,
      visualAudit: { imageCount: 2, initialVerdict: 'unreadable', initialConfidence: 'low',
        initialEvidence: { ...evidence, mintMarkMatches: false }, retryStatus: 'performed',
        retryVerdict: 'match', retryConfidence: 'high', retryRationale: 'Synthetic independent retry confirms visible O/New Orleans identity.',
        finalEvidence: deciding, adjudicationStatus: 'confirmed', finalPass: 'high_resolution_retry' } };
    const options = { sale, target, reviewedTarget: target, targetMetadata: buildVisualTargetMetadata(target),
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed };
    const rejected: string[] = [];
    const approval = createServerFinalIdentityApproval({ ...options, onRejected: reason => rejected.push(reason) });
    expect(rejected).toEqual([]); expect(approval).toBeTruthy();
    const sealed = sealCanonicalObservation('sold_comps', sale, { identityApproval: approval });
    expect(sealed.identityApproval).toMatchObject({ decidingPass: 'high_resolution_retry', requiredAdjudication: true,
      adjudicationCompleted: true, decidingEvidence: { mintMarkMatches: true }, visualDifferences: aliasOnly });
    // This is the real legacy issuer path, not a final-v2 token relabeled by the test.
    expect(sealed.identityApproval?.policyVersion).toBe('sold-comps-final-visual-v1');
    expect(sealed.identityApproval?.candidateMintMark).toBeUndefined();
    const [encoded, signature] = sealed.provenanceToken!.split('.');
    expect(signature).toBe(createHmac('sha256', 'synthetic-coin-mint-signing-key').update(encoded).digest('base64url'));
    expect(verifyCanonicalObservation({ ...sale, ...sealed }).verified).toBe(true);
    const genuineConflict = [{ ...aliasOnly[0], candidateObservation: 'S' }];
    expect(createServerFinalIdentityApproval({ ...options, review: { ...reviewed, visualDifferences: genuineConflict } })).toBeNull();
    // Authenticate an old cached conflict with the known synthetic key so the
    // verifier regression exercises policy, not a malformed signature/hash.
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    payload.identityApproval.visualDifferences = genuineConflict;
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: 'sold_comps', facts: payload.facts,
      acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const changed = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signedConflict = `${changed}.${createHmac('sha256', 'synthetic-coin-mint-signing-key').update(changed).digest('base64url')}`;
    expect(verifyCanonicalObservation({ ...sale, provenanceToken: signedConflict }).verified).toBe(false);
    expect(offline.model).not.toHaveBeenCalled(); expect(offline.fetch).not.toHaveBeenCalled();
  });
  it('retains the structured-only D issue year in a bounded signed mint context through two real final audits', async () => {
    mint = true;
    const fixture = positiveCases[2], title = 'Liberty Gold Five Dollars PCGS MS65';
    rows = [row({ ...fixture.candidate, title, mintMark: 'D' })];
    differences = [{ field: 'Mint Mark', targetObservation: 'Dahlonega Mint', candidateObservation: 'D', impact: 'hard material identity difference' }];
    const packet = await source(fixture.target), candidate = packet.audit.ledger[0];
    expect(candidate.identityApproval).toMatchObject({ candidateMintMark: 'D', candidateMintYear: '1854' });
    assertMintFifteen(candidate);
    const sale = buildMercariAnalysisSales(packet, true)[0];
    expect(verifyCanonicalObservation(sale).verified).toBe(true);
    expect(verifyCanonicalObservation({ ...sale, year: '1950', itemDetails: { year: '1950', mintMark: 'D' } } as any).verified).toBe(true);
    const calls = offline.model.mock.calls.length;
    for (const audit of [await finalAudit(packet, fixture.target), await finalAudit(packet, fixture.target)]) {
      expect(audit.snapshot.profile.selectionDiagnostics.selectedForValuation).toBe(1);
      expect(audit.snapshot.profile.primaryValue).toBe(1300);
    }
    expect(offline.model).toHaveBeenCalledTimes(calls);
  });
  it.each(['1950', '1880', '1854-11-20', ''])('rejects an authentically signed wrong-era or malformed D mint year %s without reading client overlays', async wrongYear => {
    mint = true; const fixture = positiveCases[2];
    rows = [row({ ...fixture.candidate, title: 'Liberty Gold Five Dollars PCGS MS65', mintMark: 'D' })];
    differences = [{ field: 'mintMark', targetObservation: 'Dahlonega Mint', candidateObservation: 'D', impact: 'hard material identity difference' }];
    const packet = await source(fixture.target), sale = buildMercariAnalysisSales(packet, true)[0];
    const [encoded] = sale.provenanceToken!.split('.'), payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    expect(payload.identityApproval.candidateMintYear).toBe('1854');
    payload.identityApproval.candidateMintYear = wrongYear;
    payload.provenance.payloadHash = createHash('sha256').update(JSON.stringify({ adapterId: 'mercari_sold_comps', facts: payload.facts,
      acquiredAt: payload.provenance.acquiredAt, identityApproval: payload.identityApproval })).digest('hex');
    const changed = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const token = `${changed}.${createHmac('sha256', 'synthetic-coin-mint-signing-key').update(changed).digest('base64url')}`;
    expect(verifyCanonicalObservation({ ...sale, year: '1854', provenanceToken: token } as any).verified).toBe(false);
  });
  it('refuses to seal a minted D approval after its genuine structured mint year changes', () => {
    const target = positiveCases[2].target;
    const sale: MarketSale & { itemDetails: Record<string, string> } = { title: 'Liberty Gold Five Dollars PCGS MS65',
      itemDetails: { year: '1854', country: 'United States', mintMark: 'D' }, price: 1299.99, currency: 'USD', date: '2026-11-20',
      sourceId: 'sold_comps', sourceAdapter: 'sold_comps', originMarketplace: 'ebay', saleId: '123456789012',
      url: 'https://www.ebay.com/itm/123456789012', saleStatus: 'completed', priceBasis: 'sold', visualRequirement: 'required',
      visualReviewStatus: 'match', evidenceDisposition: 'valuation_eligible', evidenceReasons: [] };
    const deciding = { ...evidence, mintMarkMatches: true };
    const reviewed: VisualSourceReview = { ...review(true), visualDifferences: [
      { field: 'Mint Mark', targetObservation: 'Dahlonega Mint', candidateObservation: 'D', impact: 'hard material identity difference' },
    ], visualEvidence: deciding, visualAudit: { imageCount: 1, initialVerdict: 'match', initialConfidence: 'high',
      initialEvidence: deciding, retryStatus: 'not_needed', finalPass: 'initial' } };
    const approval = createServerFinalIdentityApproval({ sale, target, reviewedTarget: target, targetMetadata: buildVisualTargetMetadata(target),
      targetImageReference: IMAGE, expectedImageReference: IMAGE, review: reviewed, visualAcceptanceIsFinal: true });
    const valid = sealCanonicalObservation('sold_comps', sale, { identityApproval: approval });
    expect(valid.identityApproval?.candidateMintYear).toBe('1854');
    expect(verifyCanonicalObservation({ ...sale, ...valid }).verified).toBe(true);
    sale.itemDetails.year = '1950';
    expect(sealCanonicalObservation('sold_comps', sale, { identityApproval: approval }).identityApproval).toBeUndefined();
  });
});
