import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('./_core/llm', () => ({ invokeLLM: () => { throw new Error('Slip/Paper tests forbid model invocation'); } }));
import { autographMarketRelevanceScore, autographValuationEligibility, autographObjectTypeMismatchReason, buildVisualTargetMetadata, withMetadataFieldComparisons } from './testAiVisualSourceFilter';
import { TestAiCandidateMasterList } from '../client/src/components/TestAiCandidateMasterList';
import { mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { formatCandidateDisplayPrice } from '../shared/testAiCandidateStatus';
import { formatIconicCandidateDisplayPrice } from '../shared/testAiIconicDetailDisplay';

const targetDetails = { signer: 'Marlon Brando', signedItemType: 'Paper', customSignedItemType: 'Paper', autographCategory: 'Entertainment', authenticationIncluded: 'yes', authenticationCompany: 'East Coast Authenticators', customAuthenticationCompany: 'East Coast Authenticators', authenticationType: 'LOA (Letter)', certificateNumber: '0000000', inscription: 'no', quantity: 1 };
const target = (details: Record<string, unknown> = {}) => buildVisualTargetMetadata({ title: 'Marlon Brando Signed Paper', category: 'autographs', itemType: 'signed_item', fullItemDetails: { ...targetDetails, ...details } });
const candidate = (patch: Record<string, any> = {}) => ({ sourceId: 'iconic_auctions', provider: 'Iconic Auctions', lotId: '31525', title: 'Marlon Brando Signed Slip (PSA/DNA Encapsulated)', url: 'https://www.iconicauctions.com/Marlon_Brando_Signed_Slip__PSA_DNA_Encapsulated_-LOT31525.aspx', itemDetails: {}, price: null, date: null, archivePrice: 712, completed: false, ...patch });
const cap = { lotId: '31525', executed: false, status: 'skipped', outcome: 'detail_cap', httpStatus: null };

function native(row: Record<string, any>, metadata = target()) {
  const scored = autographMarketRelevanceScore(row as any, metadata);
  const projected = withMetadataFieldComparisons(metadata, { ...row, metadataMatchScore: scored.score, metadataScoreAwards: scored.awards });
  return { scored, projected, eligibility: autographValuationEligibility(row as any, metadata) };
}

describe('general native Autographs Slip/Paper interpretation', () => {
  it.each(['Slip', 'slip', 'SLIPS'])('awards candidate-owned %s object points without invented category or inscription', surface => {
    const row = candidate({ title: `Marlon Brando Signed ${surface} (PSA/DNA Encapsulated)` });
    const before = JSON.stringify(row);
    const { scored, projected, eligibility } = native(row);
    expect(scored.score).toBe(70);
    expect(scored.awards.find(a => a.field === 'signedItemType')?.awardedPoints).toBe(25);
    expect(scored.awards.find(a => a.field === 'signer')?.awardedPoints).toBe(35);
    expect(scored.awards.find(a => a.field === 'authenticated')?.awardedPoints).toBe(10);
    expect(scored.awards.find(a => a.field === 'autographCategory')).toBeUndefined();
    expect(scored.awards.find(a => a.field === 'inscription')).toBeUndefined();
    expect(scored.awards.find(a => a.field === 'authenticationCompany')).toBeUndefined();
    expect(projected.metadataFieldComparisons?.find(r => r.fieldKey === 'signedItemType')).toMatchObject({ status: 'match', rankingContribution: { awardedPoints: 25 } });
    expect(eligibility).toEqual({ eligible: true, reasons: [] });
    expect(autographObjectTypeMismatchReason(metadataForPaper(), row)).toBeNull();
    expect(JSON.stringify(row)).toBe(before);
  });
  it.each([{ signedItemType: 'Slip' }, { itemDetails: { signedItemType: 'slips' } }])('recognizes the same synonym in original structured evidence: %j', patch => {
    const { scored, eligibility } = native(candidate(patch));
    expect(scored.score).toBe(70); expect(eligibility.eligible).toBe(true);
  });
  it('applies to another signer and explicit Signed Slip by title syntax', () => {
    const row = candidate({ title: 'Signed Slip by Jane Doe (PSA/DNA)', lotId: 'different-signer-lot' });
    const result = native(row, target({ signer: 'Jane Doe' }));
    expect(result.scored.score).toBe(70); expect(result.eligibility.eligible).toBe(true);
  });
  it('also normalizes a Slip target to candidate-owned Paper', () => {
    const result = native(candidate({ title: 'Marlon Brando Signed Paper (PSA/DNA)' }), target({ signedItemType: 'Slip', customSignedItemType: 'Slip' }));
    expect(result.scored.score).toBe(70); expect(result.eligibility.eligible).toBe(true);
  });
  it.each(['Book in a Slipcase', 'Photo with authentication slip', 'Baseball with authentication slip', 'Slippers', 'Slipcase'])('does not relabel a different or unrecognized physical object as Paper: %s', noun => {
    const row = candidate({ title: `Marlon Brando Signed ${noun} (PSA/DNA)` });
    const result = native(row);
    expect(result.scored.awards.find(a => a.field === 'signedItemType')).toBeUndefined();
    expect(result.eligibility.eligible).toBe(false);
  });
  it.each([
    { title: 'Al Pacino Signed Slip (PSA/DNA)' },
    { title: 'Marlon Brando Signed Slip Facsimile (PSA/DNA)' },
    { title: 'Marlon Brando Signed Slip Reproduction (PSA/DNA)' },
    { title: 'Marlon Brando Dual Signed Slip (PSA/DNA)' },
    { itemDetails: { signedItemType: 'Photo' } },
  ])('retains independent signer/replica/count/original object holds: %j', patch => {
    expect(native(candidate(patch)).eligibility.eligible).toBe(false);
  });
  it('retains the explicit unauthenticated-target opposition', () => {
    expect(native(candidate(), target({ authenticationIncluded: 'no' })).eligibility.eligible).toBe(false);
  });
  it('retains the seventy-point threshold when authentication evidence is absent', () => {
    const result = native(candidate({ title: 'Marlon Brando Signed Slip' }));
    expect(result.scored.score).toBe(60); expect(result.eligibility.eligible).toBe(false);
    expect(result.eligibility.reasons.join(' ')).toContain('minimum of 70');
  });
});
function metadataForPaper() { return target(); }

describe('Iconic own-detail missing-price display', () => {
  it('renders the real ranked master card after ledger projection with the explicit cap reason', () => {
    const row = candidate({ iconicDetailDiagnostic: cap, metadataMatchScore: 70, metadataMatchRank: 1 });
    const projected = mergeCandidateDisplayGroups([[row]], { side: 'item_a', sourceId: 'iconic_auctions' });
    expect(projected[0].iconicDetailDiagnostic).toEqual(cap);
    const html = renderToStaticMarkup(React.createElement(TestAiCandidateMasterList, { listings: projected, sourceLabel: 'Iconic Auctions', scope: { side: 'item_a', sourceId: 'iconic_auctions' } }));
    expect(html).toContain('Detail not fetched—cap reached');
    expect(html).not.toContain('USD 712');
    expect(row.price).toBeNull(); expect(row.completed).toBe(false);
    expect(formatCandidateDisplayPrice(row)).toBe('Price unavailable');
  });
  it.each([
    [{ status: 'error', outcome: 'http_403', httpStatus: 403 }, 'Detail fetch blocked'],
    [{ status: 'error', outcome: 'http_429', httpStatus: 429 }, 'Detail fetch rate-limited'],
    [{ status: 'error', outcome: 'lot_identity_mismatch' }, 'Detail fetch failed—price unverified'],
    [{ status: 'skipped', outcome: 'upstream_blocked_stop' }, 'Detail not fetched—source blocked'],
    [{ status: 'success', outcome: 'incomplete_sale_facts' }, 'Exact-lot price unverified'],
  ])('keeps cap, blocked, failed and incomplete outcomes distinct: %j', (diagnostic, label) => {
    const row = candidate({ iconicDetailDiagnostic: { ...cap, ...diagnostic } });
    expect(formatIconicCandidateDisplayPrice(row)).toBe(label);
    expect(row.price).toBeNull();
  });
  it.each([
    { sourceId: 'goldin' }, { sourceId: 'mercari' }, { iconicDetailDiagnostic: { ...cap, lotId: '32601' } },
    { iconicDetailDiagnostic: undefined }, { iconicDetailDiagnostic: { ...cap, outcome: 'unknown_outcome' } },
  ])('does not apply a guessed or other-source cap label: %j', patch => {
    expect(formatIconicCandidateDisplayPrice(candidate({ iconicDetailDiagnostic: cap, ...patch }))).toBe('Price unavailable');
  });
  it('does not replace exact price, rounded archive observations or final reconciled economics', () => {
    const row = candidate({ price: 711.73, currency: 'USD', date: '2013-10-27', iconicDetailDiagnostic: cap });
    expect(formatIconicCandidateDisplayPrice(row)).toBe('USD 711.73');
    expect(formatIconicCandidateDisplayPrice(candidate({ iconicDetailDiagnostic: cap, valuationUse: { use: { code: 'HISTORIC_MARKET_CONTEXT', historicPrice: 711.73, historicCurrency: 'USD' } } }))).toBe('USD 711.73');
  });
});
