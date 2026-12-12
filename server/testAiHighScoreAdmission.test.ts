import { describe, expect, it } from 'vitest';
import { adjudicateVisualDifferences, hasStrongVisualContradiction, highScoreVisualAdmission, isNonMaterialComicProtectiveSleeveDifference, isNonMaterialComicUnlabeledClearHolderDifference, isNonMaterialGradedHolderPresentationDifference } from '../shared/testAiHighScoreAdmission';
import { currentMarketContextAdmission } from '../shared/testAiMarketContext';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { mergeCandidateDisplayGroups } from '../shared/testAiCandidateLedger';
import { TEST_AI_SOURCE_APPLICABILITY } from '../shared/testAiSourceApplicability';
import { scoreComparable, type ComparableTarget, type MarketSale } from './testAiComparableEngine';
import { sealCanonicalObservation } from './testAiCanonicalObservation';
import { normalizeAnalysisMarketSale } from './testAiMarketEvidence';

const target: ComparableTarget = {
  title: 'Star Wars VHS 1977', category: 'movies', itemType: 'vhs',
  itemDetails: JSON.stringify({ movieTitle: 'Star Wars', releaseYear: '1977', format: 'VHS' }),
};
const baseSale: MarketSale = {
  title: 'Star Wars VHS 1977', price: 125, currency: 'USD', date: '2026-11-20T00:00:00.000Z',
  saleStatus: 'completed', priceBasis: 'sold', sourceId: 'sold_comps', sourceAdapter: 'sold_comps', saleId: 'sale-1',
  visualRequirement: 'required', evidenceDisposition: 'warning_review', visualReviewStatus: 'unreadable', metadataMatchScore: 90,
};
const sportsCardMarketSourceIds = TEST_AI_SOURCE_APPLICABILITY
  .filter((source) => source.categories === '*' || source.categories.includes('sports cards'))
  .map((source) => source.sourceId);

describe('high metadata score visual admission policy', () => {
  it('admits 90/100 with unresolved visual evidence without calling it a match', () => {
    const decision = highScoreVisualAdmission({ metadataMatchScore: 90, visualReviewStatus: 'unreadable' });
    expect(decision).toMatchObject({ eligible: true, score: 90, visualUncertainty: true });
    expect(decision.reason).toContain('Visual confirmation incomplete');
    const comparable = scoreComparable(target, baseSale);
    expect(comparable.accepted).toBe(true);
    expect(comparable.identityAdmission?.basis).toBe('high_score_visual_uncertainty');
    expect(comparable.identityAdmission?.serverFinalApprovalVerified).toBe(false);
  });

  it('keeps 79/100 under the existing unresolved-visual hold', () => {
    const decision = highScoreVisualAdmission({ metadataMatchScore: 79, visualReviewStatus: 'unreadable' });
    expect(decision.eligible).toBe(false);
    const comparable = scoreComparable(target, { ...baseSale, metadataMatchScore: 79 });
    expect(comparable.accepted).toBe(false);
  });

  it('keeps a strong visual mismatch blocked at 90/100', () => {
    expect(highScoreVisualAdmission({ metadataMatchScore: 90, visualReviewStatus: 'mismatch' }).eligible).toBe(false);
    const comparable = scoreComparable(target, { ...baseSale, visualReviewStatus: 'mismatch' });
    expect(comparable.accepted).toBe(false);
    expect(comparable.identityAdmission?.blockerCodes).toContain('VISUAL_MISMATCH');
  });

  it.each([
    ['label designation', 'Yellow CGC Signature Series label', 'Blue CGC Universal label'],
    ['signature', 'signed by Stan Lee', 'no signature visible'],
  ])('blocks a material %s difference from high-score admission', (field, targetObservation, candidateObservation) => {
    const visualDifferences = [{ field, targetObservation, candidateObservation, impact: 'material identity difference' }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    const comparable = scoreComparable(target, { ...baseSale, visualDifferences });
    expect(comparable.accepted).toBe(false);
  });

  it('blocks a visible fourth-printing edition difference from every market destination', () => {
    const visualDifferences = [{
      field: 'printing/edition',
      targetObservation: 'Marvel Comics label, 11/14; no later-printing designation is visible',
      candidateObservation: 'Marvel Comics label, 4/15 and Fourth Printing',
      impact: 'Material identity difference',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(highScoreVisualAdmission({
      metadataMatchScore: 90,
      visualReviewStatus: 'unreadable',
      strongVisualContradiction: hasStrongVisualContradiction(visualDifferences),
    })).toMatchObject({ eligible: false, hardBlockers: ['strong visual/material contradiction'] });
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', imageUrl: 'https://example.test/candidate.jpg', visualDifferences,
      valuationUse: { use: { code: 'CURRENT_MARKET_CONTEXT', reasonCodes: [] } },
    };
    expect(candidateFinalDecision(row)).toMatchObject({
      code: 'VISUAL_MATERIAL_CONFLICT',
      label: 'NOT USED — HARD EXCLUSION',
    });
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  });

  it('holds the exact score-80 eBay Active signed-candidate versus unsigned-target conflict', () => {
    const row: any = {
      sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 80,
      evidenceDisposition: 'rejected_objective_conflict',
      valuationUse: { use: { code: 'CURRENT_MARKET_CONTEXT', reasonCodes: ['SIGNED_FORM_CONFLICT'] } },
      identityAdmission: { accepted: false, reasonDetails: ['signed form differs (signed candidate vs unsigned target)'] },
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(row)).toMatchObject({ code: 'HARD_EXCLUDED', label: 'NOT USED — HARD EXCLUSION' });
    expect(candidateFinalDecision(row).reason).toMatch(/signed|signature|hard exclusion/i);
  });

  it('blocks the screenshot-shaped high-impact label and signature differences', () => {
    const visualDifferences = [
      {
        field: 'gradingLabel/signature designation',
        targetObservation: 'CGC labels appear yellow/Signature Series-style; target listing describes two signatures.',
        candidateObservation: 'Blue CGC UNIVERSAL GRADE label; no signature designation is visible.',
        impact: 'High: candidate does not match the target signed/Signature Series status.',
      },
      {
        field: 'signatures',
        targetObservation: 'Two signatures are visible across the cover artwork.',
        candidateObservation: 'No signatures are visible on the cover.',
        impact: 'High: key identity/edition difference.',
      },
    ];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(highScoreVisualAdmission({
      metadataMatchScore: 90,
      visualReviewStatus: 'unreadable',
      strongVisualContradiction: hasStrongVisualContradiction(visualDifferences),
    })).toMatchObject({ eligible: false, hardBlockers: ['strong visual/material contradiction'] });
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', imageUrl: 'https://example.test/candidate.jpg', visualDifferences,
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision(row)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT' });
    expect(candidateFinalDecision(row).reason).toContain('gradingLabel/signature designation conflict');
  });

  it('blocks the concise rendered grading and signature explanations shown in the review card', () => {
    const visualDifferences = [
      {
        field: 'label designation',
        targetObservation: 'Yellow-toned CGC label; designation appears consistent with a signed/Signature Series copy.',
        candidateObservation: 'Blue label explicitly reads CGC Universal Grade.',
        impact: 'The grading designation differs.',
      },
      {
        field: 'signatures',
        targetObservation: 'Two prominent signatures are visible across the cover art.',
        candidateObservation: 'No corresponding cover signatures are visible.',
        impact: 'Important signed-copy attribute is absent.',
      },
    ];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(highScoreVisualAdmission({
      metadataMatchScore: 80,
      visualReviewStatus: 'unreadable',
      strongVisualContradiction: hasStrongVisualContradiction(visualDifferences),
    }).eligible).toBe(false);
    expect(candidateFinalDecision({
      sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 80,
      visualReviewStatus: 'unreadable', visualDifferences,
    } as any)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT' });
  });

  it('allows a same-identity holder-label presentation difference', () => {
    const visualDifferences = [{
      field: 'grading holder label',
      targetObservation: 'A narrow blue label spans the top of the holder, with 9.6 at the left and a small hologram at the right.',
      candidateObservation: 'A broad blue label spans the top of the holder, with a large 9.6 panel at the left and a CGC hologram at the right.',
      impact: 'Soft holder-label presentation difference; the visible grader and numeric grade match.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    const row: any = {
      sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', imageUrl: 'https://example.test/candidate.jpg', visualDifferences,
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision(row)).toMatchObject({ label: 'CURRENT MARKET CONTEXT — HIGH METADATA SCORE', code: 'ACTIVE_HIGH_SCORE_VISUAL_UNCERTAINTY' });
  });

  it('does not hard-exclude a cosmetic same-blue holder-label width difference without a designation conflict', () => {
    const visualDifferences = [{
      field: 'grading holder',
      targetObservation: 'A holder with dark blue outer edges and a relatively narrow blue CGC label.',
      candidateObservation: 'A clear holder with a broader blue CGC label.',
      impact: 'Cosmetic holder presentation difference; no collectible identity conflict.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(currentMarketContextAdmission({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', visualDifferences,
    } as any)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
  });

  it('does not hard-exclude a sports card when both PSA cards are graded and only holder/text presentation differs', () => {
    const visualDifferences = [
      {
        field: 'grading holder',
        targetObservation: 'The card is in a dark-edged PSA holder.',
        candidateObservation: 'The card is in a clear PSA holder with a broad transparent outer rim.',
        impact: 'Holder presentation differs, but both show graded cards.',
      },
      {
        field: 'grading label',
        targetObservation: 'The PSA label reads 1985 TOPPS, MARK McGWIRE, #401, and GEM MT 10.',
        candidateObservation: 'The PSA label includes the same details and grade, plus "84 USA BASEBALL TEAM."',
        impact: 'Soft label-text difference; card identity and grade agree.',
      },
    ];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(currentMarketContextAdmission({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('does not hard-exclude a sports card when the review calls label text and framing minor differences', () => {
    const visualDifferences = [
      {
        field: 'grading label text',
        targetObservation: 'The PSA label shows 1985 TOPPS, MARK McGWIRE, #401, GEM MT 10, and does not show a USA Baseball Team line.',
        candidateObservation: 'The PSA label shows the same year, set, player, number, and grade, and adds an "84 USA BASEBALL TEAM" line.',
        impact: 'Minor label-description difference; no conflict with the visible card identity.',
      },
      {
        field: 'holder appearance',
        targetObservation: 'The slab appears dark gray around the card, with a darker-looking border.',
        candidateObservation: 'The slab appears clear and transparent around the card.',
        impact: 'Presentation or photographic appearance difference; both are visibly PSA slabs.',
      },
      {
        field: 'image framing',
        targetObservation: 'The card and slab are shown in a tighter, smaller framing.',
        candidateObservation: 'The card and slab are shown larger in the image, with more of the holder visible.',
        impact: 'Framing difference; does not alter collectible identity.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(currentMarketContextAdmission({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 73,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).toEqual({ eligible: false, basis: 'held' });
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 73,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('uses an executed authoritative visual final decision without waiving a separately recorded hard hold', () => {
    const presentationDifferences = [{
      field: 'label', targetObservation: 'Standard label layout.',
      candidateObservation: 'Additional set wording on the label.',
      impact: 'Label presentation differs; collectible identity is unaffected.',
    }];
    const execution = (decision: 'match' | 'no_match' | 'inconclusive') => ({
      version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true, hardExclusion: false,
      identity: { origin: 'visual', result: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'manual_unknown',
        reviewVerdict: decision === 'match' ? 'match' : decision === 'no_match' ? 'mismatch' : 'unreadable',
        finalDecision: decision, decidingAttemptOrdinal: 1 },
      attempts: [{ ordinal: 1, stage: 'initial', format: 'json_object', outcome: 'usable_review' }],
    });
    const matching = {
      ...baseSale, sourceId: 'goldin', saleStatus: 'completed', priceBasis: 'sold', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch',
      visualReviewFinalDecision: 'match', visualExecution: execution('match'), visualDifferences: presentationDifferences,
    };
    expect(candidateFinalDecision(matching as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    expect(currentMarketContextAdmission({ ...matching, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking' } as any))
      .toEqual({ eligible: true, basis: 'visual_match' });

    // A row-only match is not execution proof or permission to erase a final
    // server exclusion. The previous narrow fixture incorrectly expected that.
    const held = { ...matching, visualExecution: undefined,
      valuationUse: { use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: ['VISUAL_MISMATCH'] } } };
    expect(candidateFinalDecision(held as any)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    expect(currentMarketContextAdmission({ ...held, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking' } as any))
      .toEqual({ eligible: false, basis: 'held' });

    const noMatch = candidateFinalDecision({ ...matching, visualReviewStatus: 'match',
      visualReviewFinalDecision: 'no_match', visualExecution: execution('no_match') } as any);
    expect(noMatch).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT' });
    const inconclusive = candidateFinalDecision({ ...matching, visualReviewStatus: 'match',
      visualReviewFinalDecision: 'inconclusive', visualExecution: execution('inconclusive'), visualDifferences: [] } as any);
    expect(inconclusive).toMatchObject({ code: 'VISUAL_INCONCLUSIVE' });
  });

  it('accepts the exact PSA holder and label-detail wording from the review card', () => {
    const visualDifferences = [
      {
        field: 'Holder',
        targetObservation: 'Target dark gray PSA holder.',
        candidateObservation: 'Candidate clear PSA holder with lighter outer edge.',
        impact: 'Holder appearance differs, but both are visibly PSA-graded.',
      },
      {
        field: 'Label',
        targetObservation: 'PSA label identifies 1985 Topps, Mark McGwire, #401, GEM MT 10.',
        candidateObservation: 'Same details and grade plus an additional “84 USA BASEBALL TEAM” line.',
        impact: 'Label text differs in detail, but the card identity and grade match.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision(row)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact rendered presentation and extra-descriptive-text wording', () => {
    const visualDifferences = [
      {
        field: 'grading holder and framing',
        targetObservation: 'The card is shown in a dark gray PSA holder with the full card and label visible.',
        candidateObservation: 'The card is shown in a clear, brown-tinted PSA holder in a closer crop.',
        impact: 'Presentation difference; collectible identity is unchanged',
      },
      {
        field: 'grading label text',
        targetObservation: 'The label shows “1985 TOPPS,” “MARK McGWIRE,” “#401,” and “GEM MT 10.”',
        candidateObservation: 'The label shows the same details plus “84 USA BASEBALL TEAM.”',
        impact: 'Extra descriptive text; no conflict with the card identity',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact PSA label-text and framing wording shown in the rendered decision card', () => {
    const visualDifferences = [
      {
        field: 'grading label text',
        targetObservation: 'The PSA label shows 1985 Topps, Mark McGwire, #401, and a certification number, but no 84 USA Baseball Team descriptor.',
        candidateObservation: 'The PSA label shows the same details and includes the text 84 USA BASEBALL TEAM.',
        impact: 'Minor label-text difference; the visible card and its identity correspond.',
      },
      {
        field: 'image framing',
        targetObservation: 'The card is shown smaller within the slab, with more of the front visible around it.',
        candidateObservation: 'The card fills more of the image and is shown at a larger scale within the slab.',
        impact: 'Presentation difference only; no apparent identity difference.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the live material-grading-label wording when the Sports Card anchors match', () => {
    const visualDifferences = [{
      field: 'grading label',
      targetObservation: 'PSA label reads "1985 TOPPS," "MARK McGWIRE," "#401," and "GEM MT 10"; no USA Baseball Team line is visible.',
      candidateObservation: 'PSA label includes the same card details and grade, with an additional "84 USA BASEBALL TEAM" line.',
      impact: 'Material grading label conflict — target has no USA Baseball Team line; candidate includes one.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('treats a label-only non-conflicting detail row the same as the matching two-row presentation case', () => {
    const visualDifferences = [{
      field: 'grading label text',
      targetObservation: 'Label reads "1985 TOPPS," "MARK McGWIRE," and "#401 GEM MT 10."',
      candidateObservation: 'Label also includes "84 USA BASEBALL TEAM" beneath the player name; it shows "#401 GEM MT 10."',
      impact: 'Non-conflicting descriptive label detail; card identity and grade agree.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(adjudicateVisualDifferences(visualDifferences)).toBe('match');
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      valuationUse: { use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: ['VISUAL_MISMATCH'] } },
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the screenshot-shaped label-layout wording when the candidate says same identity and adds a descriptor line', () => {
    const visualDifferences = [
      {
        field: 'holder presentation',
        targetObservation: 'The card is shown in a dark-edged PSA holder against a plain dark background, with the holder cropped close to the card.',
        candidateObservation: 'The card is shown in a clear PSA holder with a blue PSA logo at the bottom, photographed against a wooden surface with more of the holder visible.',
        impact: 'Presentation difference; the grading company, grade, and card identity match.',
      },
      {
        field: 'grading label layout',
        targetObservation: 'The label shows 1985 TOPPS, MARK McGWIRE, #401, GEM MT 10, and a barcode.',
        candidateObservation: 'The label shows the same identity and grade, and also includes a 1984 USA BASEBALL TEAM line.',
        impact: 'Label layout difference; it does not conflict with the card identity.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'sold_comps', metadataMatchScore: 83,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact Goldin wording when same information has additional descriptive label text', () => {
    const visualDifferences = [
      {
        field: 'grading holder and framing',
        targetObservation: 'The card is shown in a dark-framed PSA holder.',
        candidateObservation: 'The card is shown in a clear PSA holder with different image framing.',
        impact: 'Holder and image framing presentation differs; both show PSA slabs.',
      },
      {
        field: 'grading label text',
        targetObservation: 'The PSA label shows "1985 TOPPS", "MARK McGWIRE", and "#401".',
        candidateObservation: 'The PSA label shows the same information and also includes "1984 USA BASEBALL TEAM."',
        impact: 'Additional descriptive text on the label; the card identity and grade still correspond.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact Goldin screenshot wording when layout differs but identity and grade do not conflict', () => {
    const visualDifferences = [
      {
        field: 'grading holder',
        targetObservation: 'Dark gray PSA holder with a compact red-and-white label.',
        candidateObservation: 'Clear PSA holder with a larger red-and-white label and visible internal framing.',
        impact: 'Holder presentation differs, but both are PSA graded holders and the collectible identity matches.',
      },
      {
        field: 'grading label text/layout',
        targetObservation: 'Label reads "1985 TOPPS", "MARK McGWIRE", "#401", and "GEM MT 10."',
        candidateObservation: 'Label also reads "1984 USA BASEBALL TEAM" and uses a different layout; it shows the same year, player, card number, and GEM MT 10 grade.',
        impact: 'Label wording and layout differ, with no conflicting card identity or grade.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact Goldin label-detail wording when the candidate has the same details and grade plus added text', () => {
    const visualDifferences = [{
      field: 'grading label detail',
      targetObservation: 'The label shows "1985 TOPPS," "MARK McGWIRE," "#401," and "GEM MT 10."',
      candidateObservation: 'The label shows the same details and also includes "1984 USA BASEBALL TEAM."',
      impact: 'Non-conflicting label-detail difference; the card identity and grade match.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact Goldin wording when the candidate lists matching anchors and an added USA Baseball Team line', () => {
    const visualDifferences = [
      {
        field: 'grading label text',
        targetObservation: 'The PSA label identifies 1985 Topps, Mark McGwire, #401, GEM MT 10; no USA Baseball Team line is visible.',
        candidateObservation: 'The PSA label shows the same year, player, card number, and grade, plus a 1984 USA Baseball Team line.',
        impact: 'Nonmaterial label-description difference; the card identity and grade correspond.',
      },
      {
        field: 'image framing',
        targetObservation: 'The card and holder are shown with more surrounding space and the full holder edges visible.',
        candidateObservation: 'The card and holder are shown more tightly cropped, with the card artwork appearing larger.',
        impact: 'Presentation difference only; no apparent collectible identity difference.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 70,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the exact Goldin wording when the candidate says same details and adds USA Baseball Team text', () => {
    const visualDifferences = [
      {
        field: 'grading label',
        targetObservation: 'The PSA label identifies 1985 Topps, Mark McGwire, #401, and GEM MT 10.',
        candidateObservation: 'The PSA label shows the same details and adds "84 USA BASEBALL TEAM."',
        impact: 'Minor label wording difference; consistent with the card shown.',
      },
      {
        field: 'grading holder',
        targetObservation: 'A compact, dark-edged PSA holder is visible around the card.',
        candidateObservation: 'A taller clear PSA holder with visible circular fasteners surrounds the card.',
        impact: 'Holder presentation difference; grader and grade match.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 70,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('accepts the screenshot holder wording when presentation is explicitly not a collectible identity difference across active sources', () => {
    const visualDifferences = [
      {
        field: 'grading label',
        targetObservation: 'PSA label lists 1985 TOPPS, MARK McGWIRE, #401, GEM MT 10, and the certification number.',
        candidateObservation: 'PSA label lists the same year, brand, player, card number, and GEM MT 10, with an additional "84 USA BASEBALL TEAM" line.',
        impact: 'Soft label-layout difference; collectible identity, grader, and grade match.',
      },
      {
        field: 'grading holder',
        targetObservation: 'Card is in a dark-edged PSA holder with a narrower visible border.',
        candidateObservation: 'Card is in a clearer, more visibly wide-edged PSA holder.',
        impact: 'Holder presentation difference; not a collectible identity difference.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    for (const sourceId of ['ebay_active', 'sold_comps', 'goldin']) {
      expect(candidateFinalDecision({
        ...baseSale, sourceId, sourceAdapter: sourceId, metadataMatchScore: 96,
        category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      } as any), sourceId).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    }
  });

  it('accepts the exact rendered label-text-layout wording when same details and grade are stated', () => {
    const visualDifferences = [
      {
        field: 'holder presentation',
        targetObservation: 'The card is shown in a dark-edged PSA holder with a compact red-and-white label.',
        candidateObservation: 'The card is shown in a clear, thicker-looking PSA holder with a larger red-and-white label.',
        impact: 'Presentation difference; graded status and collectible identity match.',
      },
      {
        field: 'label text layout',
        targetObservation: 'The PSA label shows 1985 TOPPS, #401, MARK McGWIRE, GEM MT, and 10.',
        candidateObservation: 'The PSA label shows the same details and grade, with an additional 1984 USA BASEBALL TEAM line.',
        impact: 'Non-conflicting label detail; the card identity remains consistent.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    for (const sourceId of ['ebay_active', 'sold_comps', 'goldin']) {
      expect(candidateFinalDecision({
        ...baseSale, sourceId, sourceAdapter: sourceId, metadataMatchScore: 96,
        category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      } as any), sourceId).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    }
  });

  it('aggregates label identity evidence with holder evidence instead of hard-excluding the holder row', () => {
    const visualDifferences = [
      {
        field: 'grading label',
        targetObservation: 'Red PSA label with PSA at the top, listing 1985 TOPPS, MARK McGWIRE, #401, GEM MT 10; no USA Baseball Team line is visible.',
        candidateObservation: 'Red-and-white PSA label with a PSA logo across the center, listing 1985 TOPPS, MARK McGWIRE, #401, GEM MT 10, and 1984 USA BASEBALL TEAM.',
        impact: 'Label layout and displayed set-description text differ; card identity and grade agree.',
      },
      {
        field: 'grading holder',
        targetObservation: 'Dark gray-looking slab with a compact, narrow frame around the card.',
        candidateObservation: 'Clear slab with a broader, visibly ridged frame around the card.',
        impact: 'Holder appearance differs; both visibly encapsulate the card.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(adjudicateVisualDifferences(visualDifferences)).toBe('match');
    for (const sourceId of ['ebay_active', 'sold_comps', 'goldin']) {
      expect(candidateFinalDecision({
        ...baseSale, sourceId, sourceAdapter: sourceId, metadataMatchScore: 96,
        category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      } as any), sourceId).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    }
  });

  it('accepts the exact screenshot wording where holder presentation is unaffected identity and label text adds set wording', () => {
    const visualDifferences = [
      {
        field: 'grading holder',
        targetObservation: 'Dark gray PSA holder with a comparatively subdued, textured border.',
        candidateObservation: 'Clear PSA holder with a more prominent ridged perimeter.',
        impact: 'Holder presentation differs; collectible identity is unaffected.',
      },
      {
        field: 'grading label text',
        targetObservation: 'Red PSA label reads "1985 TOPPS," "MARK McGWIRE," "#401," and "GEM MT 10."',
        candidateObservation: 'Red PSA label also includes "84 USA BASEBALL TEAM" beneath "1985 TOPPS"; it reads "MARK McGWIRE," "#401," and "GEM MT 10."',
        impact: 'Additional set wording on the label; player, card number, and grade are consistent.',
      },
    ];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(adjudicateVisualDifferences(visualDifferences)).toBe('match');
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 70,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      valuationUse: { use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: ['VISUAL_MISMATCH'] } },
    } as any)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it.each([
    ['raw target versus graded candidate', 'grading holder', 'Raw card without a holder', 'Card is in a rigid graded holder'],
    ['graded target versus raw candidate', 'grading holder', 'Card is in a rigid graded holder', 'Raw card without a holder'],
    ['different numeric grade', 'grading holder', 'PSA 10 slab', 'PSA 9 slab'],
    ['different grading company', 'grading holder', 'PSA 10 slab', 'BGS 10 slab'],
    ['added designation color', 'grading label', 'CGC label is blue', 'CGC label is blue and yellow'],
    ['removed designation color', 'grading label', 'CGC label is blue and yellow', 'CGC label is blue'],
    ['clear holder with added designation color', 'grading label', 'Clear holder with a blue CGC label', 'Clear holder with a blue and yellow CGC label'],
    ['clear holder with different designation color', 'grading label', 'Clear holder with a blue CGC label', 'Clear holder with a yellow CGC label'],
    ['label conflict recorded under holder field', 'grading holder', 'Clear holder with a blue CGC label', 'Clear holder with a blue and yellow CGC label'],
  ])('does not borrow matching label evidence to override %s', (_name, field, targetObservation, candidateObservation) => {
    const matchingLabel = {
      field: 'grading label',
      targetObservation: 'PSA label reads 1985 TOPPS MARK McGWIRE #401 GEM MT 10.',
      candidateObservation: 'PSA label reads 1985 TOPPS MARK McGWIRE #401 GEM MT 10, with extra descriptive text.',
      impact: 'Label layout differs; card identity and grade agree.',
    };
    const conflict = { field, targetObservation, candidateObservation, impact: 'Holder or label appearance differs.' };
    for (const visualDifferences of [[matchingLabel, conflict], [conflict, matchingLabel]]) {
      expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(false);
      expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
      expect(adjudicateVisualDifferences(visualDifferences)).toBe('no_match');
      for (const sourceId of ['ebay_active', 'sold_comps', 'goldin']) {
        expect(candidateFinalDecision({
          ...baseSale, sourceId, sourceAdapter: sourceId, metadataMatchScore: 96,
          category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'match', visualDifferences,
        } as any)).toMatchObject({ code: 'VISUAL_MATERIAL_CONFLICT' });
      }
    }
  });

  it('leaves missing or presentation-only identity evidence inconclusive', () => {
    expect(adjudicateVisualDifferences(undefined)).toBe('inconclusive');
    expect(adjudicateVisualDifferences([])).toBe('inconclusive');
    expect(adjudicateVisualDifferences([{
      field: 'photo framing', targetObservation: 'Cropped image', candidateObservation: 'Wider image',
      impact: 'Presentation only; identity cannot be determined.',
    }])).toBe('inconclusive');
  });

  it('applies the same-identity label and holder presentation exception to every active Sports Card market source', () => {
    const visualDifferences = [
      {
        field: 'grading holder and framing',
        targetObservation: 'The card is shown in a dark-framed PSA holder.',
        candidateObservation: 'The card is shown in a clear PSA holder with different image framing.',
        impact: 'Holder and image framing presentation differs; both show PSA slabs.',
      },
      {
        field: 'grading label text',
        targetObservation: 'The PSA label shows "1985 TOPPS", "MARK McGWIRE", and "#401".',
        candidateObservation: 'The PSA label shows the same information and also includes "1984 USA BASEBALL TEAM."',
        impact: 'Additional descriptive text on the label; the card identity and grade still correspond.',
      },
    ];
    expect(sportsCardMarketSourceIds).toEqual(expect.arrayContaining([
      'ebay_active', 'sold_comps', 'mercari_sold_comps', 'the_card_api', 'cardsight_ai', 'comc_parse',
      'lelands', 'pristine_auction', 'collect_auction', 'sirius_sports_auctions', 'psa', 'bgs', 'sgc',
      'one_thirty_point', 'pwcc', 'goldin', 'weiss', 'hakes',
    ]));
    for (const sourceId of sportsCardMarketSourceIds) {
      expect(candidateFinalDecision({
        ...baseSale, sourceId, sourceAdapter: sourceId, metadataMatchScore: 96,
        category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
      } as any), sourceId).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    }
  });

  it('keeps a material-grading-label conflict hard when the anchors identify a different card', () => {
    const visualDifferences = [{
      field: 'grading label',
      targetObservation: 'PSA label reads 1985 TOPPS MARK McGWIRE #401 GEM MT 10.',
      candidateObservation: 'PSA label reads 1984 USA BASEBALL TEAM #401 GEM MT 10.',
      impact: 'Material grading label conflict — different card identity.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(false);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(adjudicateVisualDifferences(visualDifferences)).toBe('no_match');
  });

  it('keeps a Goldin different-card label hard even when it uses additional-text wording', () => {
    const visualDifferences = [{
      field: 'grading label text',
      targetObservation: 'The PSA label shows "1985 TOPPS", "MARK McGWIRE", and "#401".',
      candidateObservation: 'The PSA label shows different information and also includes "1984 USA BASEBALL TEAM #402".',
      impact: 'Additional descriptive text on the label, but the card identity differs.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(false);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(candidateFinalDecision({
      ...baseSale, sourceId: 'goldin', sourceAdapter: 'goldin', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT' });
  });

  it('keeps a sports-card team or card-identity conflict hard-blocked', () => {
    const visualDifferences = [{
      field: 'grading label text',
      targetObservation: 'The PSA label identifies the 1985 Topps Mark McGwire #401 card.',
      candidateObservation: 'The PSA label identifies a different 1984 USA Baseball Team card with a different card identity.',
      impact: 'Material card identity difference; this is not a minor label-text presentation variation.',
    }];
    expect(isNonMaterialGradedHolderPresentationDifference(visualDifferences)).toBe(false);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
    expect(currentMarketContextAdmission({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 96,
      category: 'sports_cards', itemType: 'single_card', visualReviewStatus: 'mismatch', visualDifferences,
    } as any)).toEqual({ eligible: false, basis: 'held' });
  });

  it('does not hard-exclude a raw comic because one photo shows a clear protective sleeve', () => {
    const visualDifferences = [{
      field: 'packaging',
      targetObservation: 'Comic is enclosed in a clear protective sleeve with visible plastic edges around it.',
      candidateObservation: 'Comic is shown against a dark background with no sleeve visibly surrounding it.',
      impact: 'Packaging presentation differs; the comic identity is unchanged and both items are raw.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(isNonMaterialComicProtectiveSleeveDifference(visualDifferences)).toBe(true);
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      category: 'comics', itemType: 'single_comic', visualReviewStatus: 'mismatch', visualDifferences,
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision(row)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
    const comicTarget: ComparableTarget = {
      title: 'Amazing Spider-Man #300', category: 'comics', itemType: 'single_comic',
      itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel' }),
    };
    const comparable = scoreComparable(comicTarget, {
      ...baseSale, title: comicTarget.title, category: 'comics', itemType: 'single_comic',
      visualReviewStatus: 'mismatch', visualDifferences,
    });
    expect(comparable.identityAdmission?.blockerCodes).not.toContain('VISUAL_MISMATCH');
  });

  it('does not apply the comic sleeve exception to non-comic packaging', () => {
    const visualDifferences = [{
      field: 'packaging',
      targetObservation: 'Trading card is enclosed in a clear protective sleeve.',
      candidateObservation: 'Trading card is shown without a sleeve.',
      impact: 'Packaging presentation differs.',
    }];
    expect(isNonMaterialComicProtectiveSleeveDifference(visualDifferences)).toBe(false);
  });

  it('keeps a rigid graded-holder conflict hard even when packaging is mentioned', () => {
    const visualDifferences = [{
      field: 'packaging',
      targetObservation: 'Raw comic in a clear protective sleeve.',
      candidateObservation: 'Comic sealed in a rigid graded holder with a readable grading label.',
      impact: 'The candidate is graded while the target is raw.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
  });

  it('does not hard-exclude a comic in a rigid clear holder when no grader label is visible', () => {
    const visualDifferences = [{
      field: 'packaging/form',
      targetObservation: 'Raw Captain America comic shown without a holder.',
      candidateObservation: 'Captain America comic enclosed in a rigid clear plastic holder; no grader label is visible at the top.',
      impact: 'Apparent raw-versus-encapsulated form difference, but the unlabeled holder is protective presentation and the comic is not proven graded.',
    }];
    expect(isNonMaterialComicUnlabeledClearHolderDifference(visualDifferences)).toBe(true);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      category: 'comics', itemType: 'single_comic', visualReviewStatus: 'mismatch', visualDifferences,
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision(row)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('keeps a comic holder with a readable grader label hard against a raw target', () => {
    const visualDifferences = [{
      field: 'packaging/form',
      targetObservation: 'Raw Captain America comic shown without a holder.',
      candidateObservation: 'Captain America comic sealed in a rigid clear holder with a readable CGC 9.4 grading label.',
      impact: 'The candidate is graded while the target is raw.',
    }];
    expect(isNonMaterialComicUnlabeledClearHolderDifference(visualDifferences)).toBe(false);
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
  });

  it('does not apply the unlabeled-holder exception to non-comic items', () => {
    const visualDifferences = [{
      field: 'packaging/form',
      targetObservation: 'Raw trading card shown without a holder.',
      candidateObservation: 'Trading card enclosed in a rigid clear plastic holder; no grader label is visible at the top.',
      impact: 'Apparent raw-versus-encapsulated form difference, but the unlabeled holder is protective presentation.',
    }];
    expect(isNonMaterialComicUnlabeledClearHolderDifference(visualDifferences)).toBe(false);
  });

  it('does not hard-exclude blue-toned versus clear holder edges with a soft cover-color variation', () => {
    const visualDifferences = [
      {
        field: 'grading holder',
        targetObservation: 'The slab has a blue-toned perimeter around the comic and label.',
        candidateObservation: 'The slab has a mostly clear, thick-edged perimeter around the comic and label.',
        impact: 'Minor holder appearance difference; does not affect comic identity.',
      },
      {
        field: 'cover inset color',
        targetObservation: 'The small upper-left character inset appears predominantly blue.',
        candidateObservation: 'The small upper-left character inset appears predominantly green.',
        impact: 'Soft color variation in a small cover detail; the main cover artwork corresponds.',
      },
    ];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(currentMarketContextAdmission({
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 80,
      visualReviewStatus: 'unreadable', visualDifferences,
    } as any)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
  });

  it('allows label readability differences when no grade or grader conflict is observed', () => {
    const visualDifferences = [{
      field: 'label readability',
      targetObservation: 'The grading label is relatively small and its fine print is difficult to read.',
      candidateObservation: 'The grading label is large and its CGC Signature Series text and 9.6 grade are clearly readable.',
      impact: 'Readability difference; no conflicting grade or grader observed.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    expect(highScoreVisualAdmission({
      metadataMatchScore: 92,
      visualReviewStatus: 'unreadable',
      strongVisualContradiction: hasStrongVisualContradiction(visualDifferences),
    })).toMatchObject({ eligible: true, visualUncertainty: true });
    const comicTarget: ComparableTarget = {
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
      category: 'comics', itemType: 'single_comic', grade: '9.6', certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signatures: ['Todd McFarlane', 'Stan Lee'], labelDesignation: 'yellow' }),
    };
    const comparable = scoreComparable(comicTarget, {
      ...baseSale,
      title: '1988 Marvel Comics Amazing Spider-Man #300 (Signed by Stan Lee & Todd McFarlane First Full Appearance of Venom) — CGC 9.6 White Pages',
      category: 'comics', itemType: 'single_comic', price: 2580, metadataMatchScore: 92,
      sourceId: 'goldin', sourceLabel: 'Goldin', visualReviewStatus: 'unreadable', visualDifferences,
    });
    expect(comparable.accepted).toBe(true);
    expect(comparable.valuationRelationship).toBe('direct_comparable');
  });

  it('keeps a known-good comic match when signature appearance and placement vary by specimen', () => {
    const visualDifferences = [{
      field: 'signature appearance and placement',
      targetObservation: 'A prominent gray autograph crosses Venom in the center of the cover; no prominent white autograph-like marks are visible on the upper-right red 300 background.',
      candidateObservation: 'A gray autograph crosses the lower central figure, and prominent white autograph-like marks appear on the upper-right red 300 background.',
      impact: 'Visible specimen-level signature variation; does not change the comic identity.',
    }];
    const comicTarget: ComparableTarget = {
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee',
      category: 'comics', itemType: 'single_comic', grade: '9.6', certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signatures: ['Todd McFarlane', 'Stan Lee'] }),
    };
    const comicSale: MarketSale = {
      ...baseSale, title: comicTarget.title, category: 'comics', itemType: 'single_comic',
      visualReviewStatus: 'mismatch', visualDifferences, metadataMatchScore: 82,
    };
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    const comparable = scoreComparable(comicTarget, comicSale);
    expect(comparable.identityAdmission?.blockerCodes).not.toContain('VISUAL_MISMATCH');
    const contextRow: any = {
      ...comicSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', category: 'comics',
      visualReviewStatus: 'mismatch', visualDifferences,
    };
    expect(currentMarketContextAdmission(contextRow)).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
    expect(candidateFinalDecision(contextRow)).not.toMatchObject({ label: 'NOT USED — HARD EXCLUSION' });
  });

  it('does not let presentation wording override a material designation conflict', () => {
    const visualDifferences = [{
      field: 'grading holder label',
      targetObservation: 'Yellow CGC Signature Series label.',
      candidateObservation: 'Blue CGC Universal Grade label.',
      impact: 'Soft label presentation difference; the visible grader and numeric grade match, but the designation differs.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
  });

  it.each([
    ['yellow', 'blue'],
    ['purple', 'blue'],
  ])('keeps a clearly different %s-versus-%s label color as a hard conflict', (targetColor, candidateColor) => {
    const visualDifferences = [{
      field: 'grading holder label',
      targetObservation: `${targetColor} CGC label with the same holder layout`,
      candidateObservation: `${candidateColor} CGC label with the same holder layout`,
      impact: 'Cosmetic holder presentation difference, but the label colors are materially different.',
    }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(true);
  });

  it('keeps the hard exclusion after the final display-ledger projection', () => {
    const visualDifferences = [{
      field: 'grading designation', targetObservation: 'Yellow CGC Signature Series label',
      candidateObservation: 'Blue CGC Universal label', impact: 'The grading designation differs.',
    }, {
      field: 'signatures', targetObservation: 'Two signatures visible',
      candidateObservation: 'No signatures visible', impact: 'Important signed-copy attribute is absent.',
    }];
    const [projected] = mergeCandidateDisplayGroups([[{
      sourceId: 'ebay_active', sourceLabel: 'eBay Active', saleStatus: 'active', priceBasis: 'asking',
      metadataMatchScore: 80, visualReviewStatus: 'unreadable', visualDifferences,
      displayCorrelation: { side: 'item_a', sourceId: 'ebay_active', runId: 'run-1', occurrenceKey: 'occ-1' },
    }]], { side: 'item_a', sourceId: 'ebay_active', runId: 'run-1' });
    expect(projected.visualDifferences).toEqual(visualDifferences);
    expect(candidateFinalDecision(projected)).toMatchObject({ label: 'NOT USED — HARD EXCLUSION', code: 'VISUAL_MATERIAL_CONFLICT' });
  });

  it.each(['certification number', 'certification ID', 'serial number', 'barcode', 'QR code'])('ignores specimen-specific %s differences', (field) => {
    const visualDifferences = [{ field, targetObservation: '0005685007', candidateObservation: '4803306004', impact: 'material identity difference' }];
    expect(hasStrongVisualContradiction(visualDifferences)).toBe(false);
    const comparable = scoreComparable(target, { ...baseSale, visualDifferences });
    expect(comparable.accepted).toBe(true);
  });

  it('keeps an explicit hard metadata conflict blocked at 90/100', () => {
    expect(highScoreVisualAdmission({ metadataMatchScore: 90, visualReviewStatus: 'unreadable', existingHardSafeguard: true }).eligible).toBe(false);
    const comparable = scoreComparable(target, { ...baseSale, title: 'Indiana Jones VHS 1981' });
    expect(comparable.accepted).toBe(false);
  });

  it('admits an unresolved active listing to context without presenting it as confirmed', () => {
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', imageUrl: 'https://example.test/candidate.jpg',
      metadataFieldComparisons: [{ fieldKey: 'grade', targetValue: 'AFA 75', candidateValue: 'unknown', status: 'unknown' }],
    };
    const admission = currentMarketContextAdmission(row);
    expect(admission).toEqual({ eligible: true, basis: 'high_score_visual_uncertainty' });
  });

  it('holds an unresolved active listing out of Current Market Context for a different label designation', () => {
    const row: any = {
      ...baseSale, sourceId: 'ebay_active', saleStatus: 'active', priceBasis: 'asking', metadataMatchScore: 90,
      visualReviewStatus: 'unreadable', imageUrl: 'https://example.test/candidate.jpg',
      visualDifferences: [{ field: 'label designation', targetObservation: 'Yellow CGC Signature Series label', candidateObservation: 'Blue CGC Universal label', impact: 'material identity difference' }],
    };
    expect(currentMarketContextAdmission(row)).toEqual({ eligible: false, basis: 'held' });
  });

  it('admits signed recent and historic sales to their respective final contexts', () => {
    const seal = (date: string) => {
      const sale: MarketSale = { ...baseSale, date, evidenceDisposition: 'warning_review' };
      const signed = sealCanonicalObservation('sold_comps', sale, { acquiredAt: new Date('2026-09-28T12:00:00.000Z'), signingKey: 'high-score-policy-key' });
      return normalizeAnalysisMarketSale({ ...sale, provenanceToken: signed.provenanceToken, provenance: signed.provenance }, new Date('2026-09-28T12:00:00.000Z'), {
        signingKey: 'high-score-policy-key', target,
      });
    };
    const recent = seal('2026-09-20T00:00:00.000Z');
    const historic = seal('2024-01-20T00:00:00.000Z');
    expect(recent.valuationEligible).toBe(true);
    expect(recent.sale.evidenceDisposition).toBe('valuation_eligible');
    expect(historic.valuationEligible).toBe(false);
    expect(historic.sale.evidenceDisposition).toBe('context_only');
  });
});
