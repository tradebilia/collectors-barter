import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const offline = vi.hoisted(() => ({ model: vi.fn(), fetch: vi.fn() }));
vi.mock('./_core/llm', () => ({ invokeLLM: offline.model }));
import {
  isSportsCardAutographVisualScope, normalizeSportsCardAutographVisualAssessment,
  sportsCardAutographVisualStatus, type SportsCardAutographVisualAssessment,
} from '../shared/testAiSportsCardAutographVisual';
import {
  buildVisualTargetMetadata, filterVisualSourceCandidates, normalizeSingleCandidateVisualReview,
  reconcileStructuredVisualReview, type VisualSourceReview,
} from './testAiVisualSourceFilter';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';

const signed = { signature: 'hand_signed' as const, label: 'autograph_authenticated' as const,
  labelText: 'PSA/DNA CERT NM 7 AUTO 10', observation: 'Large added blue autograph across upper card photograph, distinct from printed black facsimile at bottom.' };
const printed = { signature: 'printed_facsimile_only' as const, label: 'ordinary_card_grade' as const,
  labelText: 'PSA NM 7', observation: 'Clear full front has only factory-printed black signature at bottom, no added blue or other hand autograph.' };
const assessment = (target = signed, candidate: any = printed): SportsCardAutographVisualAssessment => ({ target, candidate });
const compatible = () => ({ target: { ...signed }, candidate: { ...signed, observation: 'Independent candidate image shows added hand ink at a different location; AUTO 10 label is visible.' } });
const metadata = buildVisualTargetMetadata({ title: 'Rickey Henderson Rookie', category: 'sports_cards', itemType: 'single_card',
  grade: '7', certificationCompany: 'PSA', itemDetails: { autograph: 'yes', isGraded: 'yes', year: '1980', manufacturer: 'Topps', player: 'Rickey Henderson', cardNumber: '482' } });
const base = { slabVisible: true, gradingLabelVisible: true, graderVisible: true, numericGradeVisible: true, gradeMatches: true,
  rawOrLooseVisible: false, identityMatches: true, artworkMatches: true, dateMatches: true, varietyMatches: true };
const review = (autographAssessment?: unknown, decision: 'match' | 'no_match' | 'inconclusive' = 'match'): VisualSourceReview => ({
  candidateIndex: 0, finalDecision: decision, verdict: decision === 'no_match' ? 'mismatch' : decision === 'inconclusive' ? 'unreadable' : 'match',
  confidence: 'high', rationale: 'Controlled model final identity decision.', visualDifferences: [],
  visualEvidence: { ...base, ...(autographAssessment ? { autographAssessment: autographAssessment as SportsCardAutographVisualAssessment } : {}) },
});
const reply = (value: unknown) => ({ choices: [{ message: { content: JSON.stringify({ reviews: [value] }) } }] });
const listing: Record<string, any> = { title: '1980 Topps Rickey Henderson #482 Rookie Card RC PSA 7 Oakland Athletics HOF',
  imageUrl: 'https://example.test/autograph-candidate.jpg', url: 'https://www.ebay.com/itm/336940169929', price: 175, currency: 'USD',
  sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', itemDetails: { isGraded: 'yes', grade: '7', certificationCompany: 'PSA', year: '1980', manufacturer: 'Topps', player: 'Rickey Henderson', cardNumber: '482' } };
async function run(visualProvider?: 'openai' | 'manus_forge') {
  const result = await filterVisualSourceCandidates({ sourceRole: 'marketplace', sourceLabel: 'eBay active listings', visualProvider,
    targetImageUrl: 'https://example.test/autograph-target.jpg', targetMetadata: metadata, listings: [listing] });
  expect([...result.listings, ...(result.contextListings ?? [])]).toHaveLength(1);
  return { result, row: [...result.listings, ...(result.contextListings ?? [])][0] };
}
beforeEach(() => { vi.clearAllMocks(); offline.model.mockReset(); offline.fetch.mockImplementation(() => { throw new Error('No external fetch permitted'); }); vi.stubGlobal('fetch', offline.fetch); });
afterEach(() => { expect(offline.fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe('independent Sports Card added-autograph evidence', () => {
  it.each(['single_card', 'individual_card', 'single card', 'card', 'single', 'individual', 'trading_card', '', 'unknown'])('requires individual-card evidence for %s', itemType => {
    expect(isSportsCardAutographVisualScope('sports_cards', itemType)).toBe(true);
  });
  it.each(['set', 'unopened_product', 'box', 'pack', 'case', 'collection', 'lot'])('does not inspect internal autograph surfaces for %s', itemType => {
    expect(isSportsCardAutographVisualScope('sports_cards', itemType)).toBe(false);
    expect(isSportsCardAutographVisualScope('comics', 'single_card')).toBe(false);
  });
  it('retains separate literal label and ink observations without inventing a comparison', () => {
    const result = normalizeSingleCandidateVisualReview({ reviews: [review(assessment(), 'no_match')] }, 1, 0, true)[0];
    expect(result.visualEvidence?.autographAssessment).toEqual(assessment());
    expect(sportsCardAutographVisualStatus(assessment(), 'yes')).toBe('conflict');
    expect(result.finalDecision).toBe('no_match');
  });
  it.each([null, {}, { target: signed }, { target: signed, candidate: { ...printed, signature: 'absent' } },
    { target: signed, candidate: { ...printed, observation: '' } }, { target: signed, candidate: { ...printed, labelText: 'x'.repeat(301) } }])('rejects malformed or incomplete assessment %#', value => {
    expect(normalizeSportsCardAutographVisualAssessment(value)).toBeUndefined();
    expect(sportsCardAutographVisualStatus(value, 'yes')).toBe('unresolved');
  });
  it('does not let a printed facsimile satisfy the original target hand-autograph fact', () => {
    expect(sportsCardAutographVisualStatus({ target: printed, candidate: printed }, 'yes')).toBe('unresolved');
    expect(reconcileStructuredVisualReview(review({ target: printed, candidate: printed }), metadata).finalDecision).toBe('inconclusive');
  });
  it('keeps unreadable surfaces or self-contradictory AUTO labels unresolved', () => {
    expect(sportsCardAutographVisualStatus({ target: signed, candidate: { ...printed, signature: 'unreadable' } }, 'yes')).toBe('unresolved');
    expect(sportsCardAutographVisualStatus({ target: signed, candidate: { ...printed, label: 'autograph_authenticated' } }, 'yes')).toBe('unresolved');
  });
  it('accepts separate compatible hand signatures despite different location, specimen and holder presentation', () => {
    expect(sportsCardAutographVisualStatus(compatible(), 'yes')).toBe('match');
    expect(reconcileStructuredVisualReview(review(compatible()), metadata).finalDecision).toBe('match');
  });
  it('accepts inspected printed-only and unsigned copies without treating facsimiles as hand autographs', () => {
    expect(sportsCardAutographVisualStatus({ target: printed, candidate: { ...printed, signature: 'unsigned' } }, 'no')).toBe('match');
    expect(sportsCardAutographVisualStatus({ target: { ...signed, label: 'not_applicable' }, candidate: { ...signed, label: 'not_applicable' } }, 'yes')).toBe('match');
  });
  it('downgrades a contradictory claimed Match but never fabricates a No Match from structured conflict', () => {
    expect(reconcileStructuredVisualReview(review(assessment()), metadata).finalDecision).toBe('inconclusive');
    expect(reconcileStructuredVisualReview(review(assessment(), 'no_match'), metadata).finalDecision).toBe('no_match');
  });
});

describe('actual bounded visual-filter autograph orchestration', () => {
  it.each(['missing', 'contradictory', 'unreadable'] as const)('does not accept a preliminary %s-autograph Match before independent No Match', async state => {
    const initial = state === 'missing' ? undefined : state === 'contradictory' ? assessment()
      : { target: signed, candidate: { ...printed, signature: 'unreadable' } };
    offline.model.mockResolvedValueOnce(reply(review(initial))).mockResolvedValueOnce(reply(review(assessment(), 'no_match')));
    const { result, row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('no_match');
    expect(row.visualExecution?.hardExclusion).toBe(true);
    expect(row.visualAudit?.finalPass).toBe('high_resolution_retry');
    expect(row.visualEvidence?.autographAssessment).toEqual(assessment());
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
    expect(result.listings).toEqual([]);
    expect(row.identityApproval).toBeUndefined();
    const texts = offline.model.mock.calls.map(([req]) => req.messages[0].content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n'));
    expect(texts[0]).toContain('factory-printed facsimile');
    expect(texts[1]).toContain('INDEPENDENT SPORTS CARD AUTOGRAPH ADJUDICATION');
    expect(texts[1]).toContain('AUTO 10');
    expect(texts[1]).toContain(listing.title);
  });
  it('does not borrow a positive signature assessment after a deciding retry failure', async () => {
    offline.model.mockResolvedValueOnce(reply(review(compatible(), 'no_match'))).mockRejectedValue(new Error('Controlled retry unavailable'));
    const { row } = await run();
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(row.visualAudit?.retryStatus).toBe('failed');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it('holds an unresolved final claimed Match even after the bounded retry', async () => {
    offline.model.mockResolvedValue(reply(review()));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    expect(row.visualReviewFinalDecision).toBe('inconclusive');
    expect(currentMarketContextAdmission(row).eligible).toBe(false);
  });
  it('allows an actual compatible signed Match in one call without inventing unsigned from a sparse title', async () => {
    offline.model.mockResolvedValue(reply(review(compatible())));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(1);
    expect(row.visualReviewFinalDecision).toBe('match');
    expect(currentMarketContextAdmission(row).eligible).toBe(true);
  });
  it('carries the same signature instruction into a rebuilt focused-grading retry', async () => {
    offline.model.mockResolvedValueOnce(reply(review(assessment(), 'no_match'))).mockResolvedValueOnce(reply(review(assessment(), 'no_match')));
    const { row } = await run();
    expect(offline.model).toHaveBeenCalledTimes(2);
    const text = offline.model.mock.calls[1][0].messages[0].content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n');
    expect(text).toContain('INDEPENDENT HIGH-RESOLUTION GRADING ADJUDICATION');
    expect(text).toContain('INDEPENDENT SPORTS CARD AUTOGRAPH ADJUDICATION');
    expect(text).toContain('printed facsimile');
    expect(row.visualReviewFinalDecision).toBe('no_match');
  });
});

describe('autograph evidence model response formats', () => {
  it.each(['openai', 'manus_forge'] as const)('keeps the required independent observations for %s', async provider => {
    offline.model.mockResolvedValue(reply(review(compatible())));
    const { row } = await run(provider);
    expect(row.visualReviewFinalDecision).toBe('match');
    const request = offline.model.mock.calls[0][0];
    const text = request.messages[0].content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n');
    expect(text).toContain('visualEvidence.autographAssessment');
    expect(text).toContain('factory-printed facsimile');
    if (provider === 'openai') {
      expect(request.response_format.type).toBe('json_schema');
      const schema = request.response_format.json_schema.schema.properties.reviews.items.properties.visualEvidence;
      expect(schema.required).toContain('autographAssessment');
      expect(schema.properties.autographAssessment.required).toEqual(['target', 'candidate']);
      expect(schema.properties.autographAssessment.properties.candidate.required).toEqual(['signature', 'label', 'labelText', 'observation']);
    } else expect(request.response_format.type).toBe('json_object');
  });
});
