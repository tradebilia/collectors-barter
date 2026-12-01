import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({ llm: vi.fn() }));
vi.mock('./_core/env', () => ({ ENV: {
  jwtSecret: 'synthetic-batmobile-source-identity-signing-key', appId: 'synthetic-batmobile-source-identity',
} }));
vi.mock('./_core/llm', () => ({ invokeLLM: mocks.llm }));

import { testAIRouter } from './testAIRouter';
import { verifyCanonicalObservation } from './testAiCanonicalObservation';
import { sourceRequestDisplayData } from '../shared/testAiSourceDisplay';
import { evidenceReviewCandidates } from '../client/src/components/test-ai/TestAiEvidenceReview';
import { buildItemAuditSubmission } from '../client/src/components/test-ai/TestAiItemAudit';
import { reconcileCandidateFinalUse, type CandidateFinalDisplayOutcome } from '../shared/testAiCandidateLedger';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { TestAiCandidateDisplayProvider } from '../client/src/components/TestAiCandidateStatus';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';

const TARGET_IMAGE = 'https://example.test/synthetic-batmobile-target.jpg';
const CANDIDATE_IMAGE = 'https://example.test/synthetic-batmobile-candidate.jpg';
const CANDIDATE_TITLE = '1992 Vintage Kenner Batman The Animated Series Batmobile NIB SEALED VHTF';
const TARGET = {
  title: 'Kenner 1992 Batman The Animated Series Batmobile SEALED unopened',
  category: 'vintage_toys', itemType: 'die_cast_vehicle', condition: 'mint',
  itemDetails: JSON.stringify({
    toyName: 'Batman The Animated Series Batmobile', brand: 'Kenner', franchise: 'Batman', year: '1992',
    packaging: 'boxed', sealed: 'yes', isGraded: 'no', workingFeatures: 'yes', quantity: '1',
  }),
};
// Exact live target supplied during the investigation. No toyForm/toyType is
// declared: canonical replay must not manufacture a new signed target field.
const LIVE_TARGET = {
  title: TARGET.title, category: 'vintage_toys', itemType: 'vehicle', condition: 'mint',
  itemDetails: JSON.stringify({ vehicleName: 'Batmobile', brand: 'Kenner', franchise: 'Batman', year: '1992',
    packagingType: 'sealed', isGraded: 'No', quantity: 1 }),
};
const REGRESSION_BLOCKERS = [
  'PROVENANCE_UNVERIFIED', 'TRANSACTION_IDENTITY_MISSING', 'REQUIRED_APPROVAL_MISSING', 'SOURCE_DISPOSITION_RESTRICTIVE',
] as const;
const PRESENTATION_DIFFERENCES = [
  { field: 'front_view', targetObservation: 'Clear front view of the original retail box',
    candidateObservation: 'Blurry front view; the same Batmobile and box artwork remain recognizable',
    impact: 'secondary presentation difference' },
  { field: 'box_wear', targetObservation: 'Box edges appear clean',
    candidateObservation: 'Possible cosmetic box wear; no opened seal or missing contents established',
    impact: 'secondary presentation difference' },
];
const STRONG_EVIDENCE = {
  slabVisible: false, gradingLabelVisible: false, graderVisible: false, numericGradeVisible: false,
  gradeMatches: false, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true,
  characterMatches: true, silhouetteMatches: true, backingCardMatches: false, setDesignMatches: true,
  dateMatches: false, denominationMatches: false, mintMarkMatches: false, varietyMatches: true,
};

const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: 'admin' } as any, req: { headers: {} } as any, res: {} as any,
});
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Vintage Toys Batmobile missing provider URL/ID source identity pipeline', () => {
  // Final visual acceptance v2 permits sparse deciding booleans on a completed
  // high-confidence match. These variants never fabricate a raw pixel witness
  // from NIB/SEALED title text, and never mock source signing or the final audit.
  it.each([
    { label: 'below-minimum die_cast_vehicle remains held rather than borrowing approval', target: TARGET, hold: true, visualEvidence: STRONG_EVIDENCE,
      rationale: 'Both images show the same raw/ungraded Kenner Batman The Animated Series Batmobile in its original sealed box. Identity and artwork match; front-view blur and possible cosmetic box wear are presentation differences only.' },
    { label: 'live vehicle high-confidence raw pixel identity and artwork match', target: LIVE_TARGET, visualEvidence: STRONG_EVIDENCE,
      rationale: 'Both images show the same raw/ungraded Kenner Batman The Animated Series Batmobile in its original sealed box. Identity and artwork match; front-view blur and possible cosmetic box wear are presentation differences only.' },
    { label: 'live boxed ungraded match without a loose pixel witness', target: LIVE_TARGET,
      visualEvidence: { ...STRONG_EVIDENCE, rawOrLooseVisible: false },
      rationale: 'The images show the same ungraded Kenner Batman The Animated Series Batmobile in the original sealed retail box, not a loose exposed vehicle. No grading slab is visible; identity and artwork match. Front-view blur and possible cosmetic box wear are presentation only.' },
    { label: 'live high-confidence match with sparse deciding visual booleans', target: LIVE_TARGET,
      visualEvidence: { identityMatches: true, artworkMatches: true },
      rationale: 'The same Kenner Batman The Animated Series Batmobile and retail box artwork match. The candidate front view is blurry and there may be cosmetic box wear; neither establishes an identity or sealed-state conflict.' },
    { label: 'live high-confidence match with title-derived ungraded evidence, not a raw pixel claim', target: LIVE_TARGET,
      visualEvidence: { slabVisible: false, identityMatches: true, artworkMatches: true },
      rationale: 'The candidate title identifies the 1992 Kenner Batman The Animated Series Batmobile NIB SEALED, with no grading declaration. The images confirm matching Batmobile identity and box artwork; ungraded status is title-derived, not a raw pixel witness. Front-view blur and possible box wear are presentation only.' },
    { label: 'live boxed match retains actual provider ID and listing URL', target: LIVE_TARGET,
      identity: { saleId: '304775878422', url: 'https://www.ebay.com/itm/304775878422' },
      visualEvidence: { ...STRONG_EVIDENCE, rawOrLooseVisible: false },
      rationale: 'The same ungraded sealed Kenner Batmobile and original box artwork match; no loose pixel witness is claimed.' },
    { label: 'live boxed match retains provider ID without a listing URL', target: LIVE_TARGET,
      identity: { saleId: '304775878422' }, visualEvidence: { ...STRONG_EVIDENCE, rawOrLooseVisible: false },
      rationale: 'The same ungraded sealed Kenner Batmobile and original box artwork match; no loose pixel witness is claimed.' },
    { label: 'live boxed match retains a listing URL without a provider ID', target: LIVE_TARGET,
      identity: { url: 'https://www.ebay.com/itm/304775878422' },
      visualEvidence: { ...STRONG_EVIDENCE, rawOrLooseVisible: false },
      rationale: 'The same ungraded sealed Kenner Batmobile and original box artwork match; no loose pixel witness is claimed.' },
  ])('preserves source authority and truthful final use on the original SSR card: $label', async ({ label, target, visualEvidence, rationale, identity, hold }) => {
    // The completed endpoint supplies transaction facts. Missing provider ID
    // and URL receive server identity; available provider identity is retained.
    const providerRow = {
      title: CANDIDATE_TITLE, soldPrice: '500', soldCurrency: 'USD', endedAt: new Date().toISOString(),
      imageUrl: CANDIDATE_IMAGE, ...identity,
    };
    expect(providerRow).not.toHaveProperty('id');
    if (!identity) {
      expect(providerRow).not.toHaveProperty('saleId');
      expect(providerRow).not.toHaveProperty('url');
    }

    const unexpectedBoundaries: string[] = [];
    let providerCalls = 0;
    const fetch = vi.fn(async (url: any, init?: RequestInit) => {
      const parsed = new URL(String(url));
      if (parsed.origin !== 'https://api.sold-comps.com' || parsed.pathname !== '/v1/scrape'
        || init?.headers?.['Authorization' as keyof HeadersInit] !== 'Bearer synthetic-batmobile-provider-key') {
        unexpectedBoundaries.push(`fetch: ${String(url)}`);
        throw new Error('Unexpected fetch boundary in synthetic Batmobile regression');
      }
      providerCalls += 1;
      return new Response(JSON.stringify({ items: providerCalls === 1 ? [providerRow] : [] }), { status: 200 });
    });
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('SOLD_COMPS_API_KEY', 'synthetic-batmobile-provider-key');
    vi.stubEnv('SOLID_COMPS_API_KEY', '');
    vi.stubGlobal('fetch', fetch);
    mocks.llm.mockImplementation(async (request: any) => {
      const content = request.messages?.[0]?.content;
      const text = Array.isArray(content)
        ? content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n') : '';
      const index = text.match(/CANDIDATE (\d+): title=/)?.[1];
      if (index === undefined || !text.includes('strict visual identity reviewer') || !text.includes(CANDIDATE_TITLE)) {
        unexpectedBoundaries.push('LLM: non-primary or unrelated review');
        throw new Error('Unexpected LLM boundary in synthetic Batmobile regression');
      }
      return { choices: [{ message: { content: JSON.stringify({ reviews: [{
        candidateIndex: Number(index), verdict: 'match', confidence: 'high', rationale,
        visualDifferences: PRESENTATION_DIFFERENCES, visualEvidence,
      }] }) } }] };
    });

    const sourcePacket = wire(await caller().getSoldCompsData({
      ...target, imageUrl: TARGET_IMAGE, approvalTarget: target, approvalTargetImageReference: TARGET_IMAGE,
    })) as any;
    expect.soft(sourcePacket.error).toBeNull();
    expect.soft(unexpectedBoundaries).toEqual([]);
    expect.soft(fetch.mock.calls.length).toBeGreaterThan(0);
    if (!hold) expect.soft(mocks.llm.mock.calls.length).toBeGreaterThan(0);
    const packet = sourceRequestDisplayData(sourcePacket, false);
    expect(packet).toBe(sourcePacket);
    const source = { id: 'sold_comps', label: 'eBay Sold-Comps', kind: 'market_completed', status: 'success', packet };
    const originals = packet.audit.ledger.filter((row: any) => row.title === CANDIDATE_TITLE);
    expect(originals).toHaveLength(1);
    const original = originals[0];
    const diagnostic = JSON.stringify({ variant: label, saleId: original.saleId, url: original.url,
      visualReviewStatus: original.visualReviewStatus, evidenceDisposition: original.evidenceDisposition,
      approvalFailure: original.approvalFailure, evidenceReasons: original.evidenceReasons,
      visualAudit: original.visualAudit, validationErrors: original.validationErrors });
    if (hold) {
      expect(mocks.llm).not.toHaveBeenCalled();
      expect(original.evidenceReasons).toContain('metadata score below minimum (60)');
      expect(original.visualReviewStatus).toBe('not_reviewed');
      expect(original.identityApproval).toBeUndefined();
      const intake = buildItemAuditSubmission([source], 'synthetic-batmobile-unqualified-control');
      const result = await caller().auditItemValuation(wire({
        item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales: wire(intake.submitted),
      }));
      expect(result.snapshot.profile.primaryValue).toBeNull();
      expect(result.snapshot.profile.comparables[0].valuationUse?.use.code).not.toBe('CURRENT_SALES_PRIMARY');
      expect(result.snapshot.profile.comparables[0].valuationUse?.sourceAdmission.blockerCodes)
        .not.toContain('TRANSACTION_IDENTITY_MISSING');
      expect(unexpectedBoundaries).toEqual([]);
      return;
    }
    if (identity?.saleId) expect.soft(original.saleId, diagnostic).toBe(identity.saleId);
    else if (!identity?.url) expect.soft(original.saleId, diagnostic).toMatch(/^server-row:[a-f0-9]{32}$/);
    if (identity?.url) expect.soft(original.url, diagnostic).toContain('ebay.com/itm/304775878422');
    else expect.soft(original.url, diagnostic).toBeNull();
    expect.soft(original.visualReviewStatus, diagnostic).toBe('match');
    expect.soft(original.visualDifferences, diagnostic).toEqual(PRESENTATION_DIFFERENCES);
    expect.soft(original.identityApproval, diagnostic).toMatchObject({ status: 'approved', origin: 'server_final_visual',
      policyVersion: 'visual-acceptance-final-v2', verdict: 'match' });
    expect.soft(original.provenanceToken, diagnostic).toEqual(expect.any(String));
    expect.soft(original.evidenceDisposition, diagnostic).toBe('valuation_eligible');
    const verified = verifyCanonicalObservation(wire(original));
    expect.soft(verified.verified, diagnostic).toBe(true);
    expect.soft(verified.sale.sourceId, diagnostic).toBe('sold_comps');
    expect.soft(verified.sale.saleId, diagnostic).toBe(original.saleId);
    expect.soft(verified.sale.identityApproval, diagnostic).toMatchObject({ status: 'approved' });

    const reviewed = evidenceReviewCandidates(source);
    expect(reviewed).toHaveLength(1);
    expect.soft(reviewed[0].saleId, diagnostic).toBe(original.saleId);
    expect.soft(reviewed[0].provenanceToken, diagnostic).toBe(original.provenanceToken);
    const runId = `synthetic-batmobile-audit-${label.replace(/[^a-z]+/g, '-')}`;
    const intake = buildItemAuditSubmission([source], runId);
    expect(intake.submitted).toHaveLength(1);
    const submitted = wire(intake.submitted);
    expect.soft(submitted[0].saleId, diagnostic).toBe(original.saleId);
    expect.soft(submitted[0].provenanceToken, diagnostic).toBe(original.provenanceToken);
    const beforeAudit = { provider: fetch.mock.calls.length, model: mocks.llm.mock.calls.length };
    // Actual protected RPC input validation, canonical provenance normalization,
    // identity admission and pricing policy; no model/provider work in the audit.
    const result = await caller().auditItemValuation(wire({
      item: { ...target, approvalTargetImageReference: TARGET_IMAGE }, sales: submitted,
    }));
    expect(fetch).toHaveBeenCalledTimes(beforeAudit.provider);
    expect(mocks.llm).toHaveBeenCalledTimes(beforeAudit.model);
    expect(unexpectedBoundaries).toEqual([]);
    const finalRows = result.snapshot.profile.comparables;
    expect(finalRows).toHaveLength(1);
    const report = finalRows[0].valuationUse!;
    const finalDiagnostic = JSON.stringify({ source: JSON.parse(diagnostic), report });
    expect.soft(report.sourceAdmission.verification, finalDiagnostic).toBe('verified');
    expect.soft(report.sourceAdmission.verifiedSourceId, finalDiagnostic).toBe('sold_comps');
    expect.soft(report.identityAdmission.serverFinalApprovalVerified, finalDiagnostic).toBe(true);
    for (const blocker of REGRESSION_BLOCKERS) {
      expect.soft([...report.sourceAdmission.blockerCodes, ...report.identityAdmission.blockerCodes, ...report.use.reasonCodes],
        `${blocker}: ${finalDiagnostic}`).not.toContain(blocker);
    }
    expect.soft(report.use.code, finalDiagnostic).toBe('CURRENT_SALES_PRIMARY');
    expect.soft(report.use.primaryMarketSales, finalDiagnostic).toBe(true);

    const outcome: CandidateFinalDisplayOutcome = { side: 'item_a', requestRunId: runId, submitted,
      analysisRunId: result.analysisRunId, finalRows };
    const reconciled = reconcileCandidateFinalUse(originals, outcome, { side: 'item_a', sourceId: 'sold_comps' });
    expect(reconciled).toHaveLength(1);
    expect.soft(reconciled[0].saleId, finalDiagnostic).toBe(original.saleId);
    expect.soft(reconciled[0].candidatePricingLink, finalDiagnostic).toBe('resolved');
    expect.soft(reconciled[0].valuationUse?.use.code, finalDiagnostic).toBe('CURRENT_SALES_PRIMARY');
    expect.soft(candidateFinalDecision(reconciled[0]).code, finalDiagnostic).toBe('CURRENT_SALES_PRIMARY');
    const html = renderToStaticMarkup(createElement(TestAiCandidateDisplayProvider, { side: 'item_a', outcome,
      children: createElement(TestAiCandidateMasterList, {
        listings: originals, sourceLabel: 'eBay Sold-Comps', targetImageUrl: TARGET_IMAGE,
      }) }));
    expect.soft(html).toContain(CANDIDATE_TITLE);
    expect.soft(html).not.toContain('VALUATION NOT RUN');
    expect.soft(html.match(/data-final-decision-code="CURRENT_SALES_PRIMARY"/g), finalDiagnostic).toHaveLength(1);
  });
});
