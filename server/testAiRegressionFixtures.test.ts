import { describe, expect, it } from 'vitest';
import { candidateFinalDecision } from '../client/src/components/test-ai/candidateFinalDecision';
import { highScoreVisualAdmission, hasStrongVisualContradiction } from '../shared/testAiHighScoreAdmission';
import { isExplicitMultiItemListing } from '../shared/testAiMarketplaceCandidate';
import { buildDeclaredIdentityReviews, buildVisualTargetMetadata } from './testAiVisualSourceFilter';
import { extractIdentityState, identityStateConflicts } from './testAiIdentityState';
import { scoreComparable } from './testAiComparableEngine';
import { loadRegressionFixtures, type RegressionFixture } from './testAiRegressionFixtures';

const fixtures = loadRegressionFixtures();
const targetFor = (fixture: RegressionFixture) => ({
  ...fixture.target,
  category: fixture.category,
  itemType: fixture.itemType,
  itemDetails: JSON.stringify(fixture.target.itemDetails),
});
const candidateDetails = (fixture: RegressionFixture) => JSON.stringify(fixture.candidate.itemDetails);

function scoreFixture(fixture: RegressionFixture) {
  const visual = fixture.candidate.visualReview;
  return scoreComparable(targetFor(fixture), {
    title: fixture.candidate.title,
    price: 2500,
    currency: 'USD',
    date: '2026-12-01',
    saleStatus: fixture.candidate.sourceMode === 'active' ? 'active' : 'completed',
    priceBasis: fixture.candidate.sourceMode === 'active' ? 'asking' : 'sold',
    sourceId: fixture.candidate.marketSource,
    saleId: fixture.id,
    normalizedStructuredMetadata: { itemSpecifics: fixture.candidate.itemDetails },
    visualReviewStatus: visual?.verdict,
    visualDifferences: visual?.visualDifferences,
    ...(fixture.candidate.marketSource === 'hakes' && visual?.verdict === 'match' ? { identityMatched: true } : {}),
    ...(fixture.candidate.marketSource === 'hakes' && visual?.verdict === 'match' ? {
      visualExecution: { version: 1, state: 'completed', reasonCode: 'review_returned', selectedForReview: true,
        hardExclusion: false, identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }] },
    } : {}),
  } as any);
}

function finalDecisionFor(fixture: RegressionFixture, score: ReturnType<typeof scoreFixture>) {
  const visual = fixture.candidate.visualReview;
  if (fixture.expected.destination === 'hard_exclusion') {
    return candidateFinalDecision({
      visualDifferences: visual?.visualDifferences,
      valuationUse: {
        use: { code: 'FINAL_HARD_EXCLUDED', reasonCodes: [fixture.expected.reasonCode ?? 'CATEGORY_IDENTITY_CONFLICT'] },
        sourceAdmission: { blockerCodes: [fixture.expected.reasonCode ?? 'CATEGORY_IDENTITY_CONFLICT'] },
        identityAdmission: { accepted: false, reasonDetails: score.reasons, categoryIdentity: score.categoryIdentity },
      },
    } as any);
  }
  if (fixture.expected.destination === 'historic_market_context') {
    return candidateFinalDecision({ valuationUse: { use: { code: 'HISTORIC_MARKET_CONTEXT', historicCurrency: 'USD', historicPrice: 2500 } } } as any);
  }
  if (fixture.expected.destination === 'valuation') {
    return candidateFinalDecision({ valuationUse: { use: { code: 'CURRENT_SALES_PRIMARY', reasonCodes: [] } } } as any);
  }
  return candidateFinalDecision({
    sourceId: 'ebay_active', saleStatus: 'active', price: 2500, currency: 'USD', priceBasis: 'asking',
    visualReviewStatus: 'match', metadataMatchScore: fixture.candidate.metadataMatchScore,
    ...(visual?.verdict === 'match' ? {
      visualReviewRationale: visual.rationale,
      visualExecution: {
        version: 1,
        state: 'completed',
        reasonCode: 'review_returned',
        selectedForReview: true,
        hardExclusion: false,
        identity: { origin: 'visual', result: 'match', reviewVerdict: 'match' },
        attempts: [{ ordinal: 1, stage: 'initial', format: 'json_schema', outcome: 'usable_review' }],
      },
    } : {}),
    valuationUse: { use: { code: 'CURRENT_MARKET_CONTEXT', reasonCodes: [] } },
  } as any);
}

describe('Test AI regression fixture convention', () => {
  it('loads the complete all-category fixture set with stable IDs and valid expectations', () => {
    expect(fixtures).toHaveLength(40);
    expect(new Set(fixtures.map((fixture) => fixture.id)).size).toBe(fixtures.length);
    expect(new Set(fixtures.map((fixture) => fixture.category))).toEqual(new Set([
      'comics', 'sports_cards', 'vintage_toys', 'video_games', 'stamps', 'coins', 'pokemon', 'movies', 'music', 'autographs', 'disney_pins',
    ]));
    expect(fixtures.filter((fixture) => fixture.kind === 'known_good')).toHaveLength(20);
    expect(fixtures.filter((fixture) => fixture.kind === 'known_bad')).toHaveLength(20);
    for (const category of new Set(fixtures.map((fixture) => fixture.category))) {
      expect(fixtures.filter((fixture) => fixture.category === category && fixture.kind === 'known_good')).not.toHaveLength(0);
      expect(fixtures.filter((fixture) => fixture.category === category && fixture.kind === 'known_bad')).not.toHaveLength(0);
    }
  });

  it('retains exact marketplace-specific references instead of collapsing them into category baselines', () => {
    expect(fixtures.filter((fixture) => fixture.candidate.marketSource === 'goldin').map((fixture) => fixture.id).sort()).toEqual([
      'comic-goldin-label-readability-historic',
      'comic-goldin-three-signatures-exclusion',
      'comic-goldin-two-signers-historic',
    ]);
    expect(fixtures.find((fixture) => fixture.id === 'comic-goldin-three-signatures-exclusion')?.expected.destination).toBe('hard_exclusion');
    expect(fixtures.find((fixture) => fixture.id === 'comic-goldin-label-readability-historic')?.expected.destination).toBe('historic_market_context');
    expect(fixtures.filter((fixture) => fixture.candidate.marketSource === 'ebay_active').map((fixture) => fixture.id)).toEqual([
      'comic-ebay-active-daredevil-168-context',
      'comic-ebay-active-edge-spider-verse-2-fourth-printing-exclusion',
      'comic-ebay-active-edge-spider-verse-2-stan-lee-signed-unsigned',
      'sports-cards-ebay-active-mcgwire-centering',
      'sports-cards-ebay-active-mcgwire-label-presentation',
      'sports-cards-ebay-active-mcgwire-real-lot',
    ]);
    expect(fixtures.find((fixture) => fixture.id === 'comic-ebay-active-daredevil-168-context')?.expected.destination).toBe('current_market_context');
    expect(fixtures.find((fixture) => fixture.id === 'comic-ebay-active-edge-spider-verse-2-fourth-printing-exclusion')?.expected.destination).toBe('hard_exclusion');
    expect(fixtures.filter((fixture) => fixture.candidate.marketSource === 'hakes').map((fixture) => fixture.id)).toEqual([
      'comic-hakes-edge-spider-verse-2-valuation',
    ]);
  });

  for (const fixture of fixtures) {
    it(`${fixture.id}: preserves the expected identity and destination`, () => {
      const score = scoreFixture(fixture);
      const targetState = extractIdentityState(targetFor(fixture));
      const candidateState = extractIdentityState({ title: fixture.candidate.title, itemDetails: candidateDetails(fixture) });
      const conflicts = identityStateConflicts(targetState, candidateState, true, fixture.category);
      // Active asks do not use the sold-comparable acceptance contract (which
      // requires the card number in the title). Use their real pre-vision gate;
      // the accompanying router tests verify visual dispatch, merge and cards.
      const activeSportsCard = fixture.category === 'sports_cards' && fixture.candidate.marketSource === 'ebay_active';
      const metadata = activeSportsCard ? buildVisualTargetMetadata(targetFor(fixture)) : '';
      const row = { ...fixture.candidate, itemDetails: candidateDetails(fixture), sourceId: fixture.candidate.marketSource };
      const identityMatches = activeSportsCard
        ? !isExplicitMultiItemListing(row, metadata) && buildDeclaredIdentityReviews([row], metadata).length === 0
          && !hasStrongVisualContradiction(fixture.candidate.visualReview?.visualDifferences)
        : conflicts.length === 0 && score.accepted;

      expect(identityMatches, `${fixture.id}: ${[...conflicts, ...score.reasons].join('; ')}`).toBe(fixture.expected.identity === 'match');
      expect(Number.isFinite(score.score)).toBe(true);
      if (fixture.expected.identity === 'match') expect(score.score).toBeGreaterThan(0);
      if (fixture.expected.identity === 'exclude') expect(score.exclusionReason || conflicts.join(' ')).toBeTruthy();

      const visual = fixture.candidate.visualReview;
      if (visual) {
        const admission = highScoreVisualAdmission({
          metadataMatchScore: fixture.candidate.metadataMatchScore,
          visualReviewStatus: fixture.id === 'comic-signature-presentation-variation' ? 'unreadable' : visual.verdict,
          visualDifferences: visual.visualDifferences,
        });
        expect(admission.eligible).toBe(['comic-signature-presentation-variation', 'comic-ebay-active-daredevil-168-context', 'comic-goldin-label-readability-historic', 'comic-hakes-edge-spider-verse-2-valuation', 'sports-cards-ebay-active-mcgwire-centering', 'sports-cards-ebay-active-mcgwire-label-presentation'].includes(fixture.id));
      }

      const decision = finalDecisionFor(fixture, score);
      if (fixture.expected.destination === 'hard_exclusion') {
        expect(decision.code).toBe(fixture.expected.ui.code);
        expect(decision.label).toBe(fixture.expected.ui.label);
        expect(decision.reason).toMatch(/hard exclusion|label|signer|visual/i);
      } else if (fixture.expected.destination === 'valuation') {
        expect(decision.code).toBe(fixture.expected.ui.code);
        expect(decision.label).toBe(fixture.expected.ui.label);
      } else if (fixture.expected.destination === 'historic_market_context') {
        expect(decision.code).toBe(fixture.expected.ui.code);
        expect(decision.label).toBe(fixture.expected.ui.label);
      } else {
        expect(decision.code).toBe(fixture.expected.ui.code);
        expect(decision.label).toBe(fixture.expected.ui.label);
      }
    });
  }
});
