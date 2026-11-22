import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// This suite must remain runnable without the project's live-provider setup.
vi.mock("./_core/env", () => ({
  ENV: { jwtSecret: "stamp-pair-synthetic-key", appId: "synthetic" },
}));
vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(() => {
    throw new Error("Unexpected live model invocation");
  }),
}));
// HIPStamp learning is best-effort. An unwritable, nonexistent /proc path
// prevents this offline adapter test from reading or persisting a real cache.
vi.hoisted(() => {
  vi.stubEnv(
    "TRADEBILIA_HIPSTAMP_QUERY_LEARNING_PATH",
    "/proc/stamp-pair-offline-learning.json"
  );
});

import { invokeLLM } from "./_core/llm";
import {
  assessSoldCompsPreVisionCandidates,
  annotateSoldComparableCandidate,
  sealSoldCompsFinalVisualListings,
  testAIRouter,
  finalizeMercariContextResult,
} from "./testAIRouter";
import {
  annotatePreVisualComparableScores,
  buildDeclaredIdentityReviews,
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  filterVisualSourceCandidates,
  stampsSingleVisualScore,
  withMetadataFieldComparisons,
} from "./testAiVisualSourceFilter";
import { lookupMercariSoldComps } from "./soldCompsAdditionalMarketData";
import {
  filterHipstampListings,
  lookupHipstampListings,
  normalizeHipstampResponse,
} from "./hipstampMarketData";
import { buildMarketProfile, type MarketSale } from "./testAiComparableEngine";
import { normalizeAnalysisMarketSales } from "./testAiMarketEvidence";
import { verifyCanonicalObservation } from "./testAiCanonicalObservation";
import { MetadataComparisonTable } from "../client/src/components/TestAiMetadataComparisonTable";
import { candidateFinalDecision } from "../client/src/components/test-ai/candidateFinalDecision";
import { buildItemAuditSubmission } from "../client/src/components/test-ai/TestAiItemAudit";
import {
  TestAiEvidenceReview,
  summarizeCurrentMarketPrices,
  summarizeUsedValuationPrices,
} from "../client/src/components/test-ai/TestAiEvidenceReview";
import { normalizeTestAiEvidence } from "../shared/testAiEvidenceNormalization";

const signingKey = "stamp-pair-synthetic-key";
const targetImage = "https://example.test/scott-392-target.jpg";
const candidateImage = "https://example.test/scott-392-pair.jpg";
const reportedTitle =
  "US Scott#392 1910 1c Franklin Coil Pair - VF/XF - Used - Nice Stamp!!";
const wholePairPrice = 19.99;
const details = {
  country: "United States",
  scottNumber: "392",
  year: "1910",
  denomination: "1c",
  format: "single_stamp",
  quantity: 2,
  stampsAttached: "yes",
  mintOrUsed: "Used",
  isGraded: "No",
};
// Deliberately do not put Pair in the target title: the inventory details must
// determine its attached-two-stamp arrangement, despite itemType single_stamp.
const target = {
  title: "US Scott #392 1910 1c Franklin Coil Used",
  category: "stamps",
  itemType: "single_stamp",
  itemDetails: JSON.stringify(details),
  approvalTargetImageReference: targetImage,
};
const targetMetadata = buildVisualTargetMetadata(target);
const caller = () =>
  testAIRouter.createCaller({
    user: { id: 1, role: "admin" } as any,
    req: { headers: {} } as any,
    res: {} as any,
  });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const emptyPrices = { count: 0, low: null, high: null, average: null };
const pairPrices = {
  count: 1,
  low: wholePairPrice,
  high: wholePairPrice,
  average: wholePairPrice,
};

function sale(overrides: Record<string, unknown> = {}) {
  return {
    title: reportedTitle,
    price: wholePairPrice,
    currency: "USD",
    date: new Date().toISOString(),
    saleId: "176392000001",
    url: "https://www.ebay.com/itm/176392000001",
    sourceId: "sold_comps",
    sourceAdapter: "sold_comps",
    originMarketplace: "ebay",
    sourceLabel: "eBay Sold-Comps",
    saleStatus: "completed",
    priceBasis: "sold",
    completedStatusBasis: "Sold-Comps completed-sale endpoint",
    isGraded: "No",
    imageUrl: candidateImage,
    ...overrides,
  };
}
function activeSale() {
  return sale({
    sourceId: "ebay_active",
    sourceAdapter: "ebay_active",
    sourceLabel: "eBay Active",
    saleStatus: "active",
    priceBasis: "asking",
  });
}
function field(listing: any, key: string) {
  const row = listing.metadataFieldComparisons.find(
    (value: any) => value.fieldKey === key
  );
  expect(row, `Missing comparison row ${key}`).toBeDefined();
  return row;
}
function projected(
  listing: Record<string, any> = activeSale(),
  metadata = targetMetadata
) {
  const scored = annotatePreVisualComparableScores([listing], metadata)[0];
  return {
    ...scored,
    metadataFieldComparisons: buildMetadataFieldComparisons(metadata, scored),
  };
}
function expectPairComparisons(listing: any) {
  expect(field(listing, "quantity")).toMatchObject({
    targetValue: "2",
    status: "match",
    titleDerivedStatus: "match",
    rankingContribution: { awardedPoints: 0, potentialPoints: 0 },
  });
  expect(field(listing, "quantity").titleDerivedValue).toMatch(/^2(?:\s|$)/);
  expect(field(listing, "stampsAttached")).toMatchObject({
    targetField: "Stamps Attached?",
    status: "match",
    titleDerivedStatus: "match",
    rankingContribution: { awardedPoints: 0, potentialPoints: 0 },
  });
  expect(field(listing, "stampsAttached").titleDerivedValue).toMatch(
    /^yes(?:\s|$)/i
  );
  expect(field(listing, "format")).toMatchObject({
    targetField: "Format",
    status: "match",
    rankingContribution: { awardedPoints: 5, potentialPoints: 5 },
  });
  expect(field(listing, "mintOrUsed")).toMatchObject({
    targetValue: "Used",
    status: "match",
    titleDerivedStatus: "match",
    rankingContribution: { awardedPoints: 10, potentialPoints: 10 },
  });
  expect(
    listing.metadataFieldComparisons.reduce(
      (sum: number, row: any) =>
        sum + (row.rankingContribution?.potentialPoints ?? 0),
      0
    )
  ).toBe(100);
}
function acceptVisual() {
  vi.mocked(invokeLLM).mockResolvedValueOnce({
    choices: [
      {
        message: {
          content: JSON.stringify({
            reviews: [
              {
                candidateIndex: 0,
                verdict: "match",
                confidence: "high",
                rationale:
                  "The Scott #392 Franklin design and attached coil pair match the target.",
                visualEvidence: {
                  identityMatches: true,
                  artworkMatches: true,
                  rawOrLooseVisible: true,
                  slabVisible: false,
                },
              },
            ],
          }),
        },
      },
    ],
  } as never);
}
async function reviewed(
  listing = sale(),
  sourceRole: "ebay" | "marketplace" = "ebay",
  sourceLabel = "eBay Sold-Comps"
) {
  const outer = assessSoldCompsPreVisionCandidates({
    category: "stamps",
    targetMetadata,
    targetIsGraded: false,
    listings: [listing],
  });
  expect(outer.excluded).toEqual([]);
  expect(outer.eligible).toHaveLength(1);
  acceptVisual();
  const result = await filterVisualSourceCandidates({
    sourceRole,
    sourceLabel,
    targetMetadata,
    reviewBudgetRole:
      listing.saleStatus === "active" ? "context" : "sold_source",
    targetImageUrl: targetImage,
    listings: outer.eligible,
  });
  expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
  expect(result.listings).toHaveLength(1);
  expect(result.listings[0]).toMatchObject({
    title: reportedTitle,
    price: wholePairPrice,
    currency: "USD",
    visualReviewStatus: "match",
    visualExecution: {
      state: "completed",
      hardExclusion: false,
      identity: { origin: "visual", result: "match" },
    },
  });
  return result;
}
async function signedSoldPair() {
  const visual = await reviewed();
  const annotated = visual.listings.map(row =>
    annotateSoldComparableCandidate(row, {
      category: "stamps",
      targetItemType: "single_stamp",
      certificationCompany: "",
      targetGrade: null,
      targetNumber: "392",
      targetPlayer: null,
      targetMetadata,
      visualReviewRequired: true,
    })
  );
  expect(annotated[0].evidenceReasons).toEqual([]);
  // Title Pair describes stamps inside one priced unit, never two sold units.
  expect(Number(annotated[0].lotQuantity ?? 1)).toBeLessThanOrEqual(1);
  const sealed = sealSoldCompsFinalVisualListings(annotated as MarketSale[], {
    target,
    reviewedTarget: target,
    targetMetadata,
    targetImageReference: targetImage,
    expectedImageReference: targetImage,
    acquiredAt: new Date(),
    query: target.title,
    signingKey,
  });
  expect(sealed[0].identityApproval?.policyVersion).toBe(
    "visual-acceptance-final-v2"
  );
  return sealed;
}
function expectActiveCard(rows: any[], sourceId: string, sourceLabel: string) {
  expect(candidateFinalDecision(rows[0])).toMatchObject({
    code: "ACTIVE_MARKET_CONTEXT_MATCH",
    label: "MATCH CONFIRMED — CURRENT MARKET CONTEXT",
  });
  expect(summarizeCurrentMarketPrices(rows)).toEqual(pairPrices);
  expect(summarizeUsedValuationPrices(rows)).toEqual(emptyPrices);
  const source = {
    id: sourceId,
    label: sourceLabel,
    kind: "market_current",
    status: "success",
    packet: { listings: rows },
  };
  expect(buildItemAuditSubmission([source]).submitted).toEqual([]);
  const summary = normalizeTestAiEvidence(target, [
    {
      id: sourceId,
      label: sourceLabel,
      kind: "market_current",
      status: "success",
      market: { returnedRecordCount: 1, currentListingCount: 1 },
    },
  ]);
  const html = renderToStaticMarkup(
    createElement(TestAiEvidenceReview, {
      item: target,
      side: "left",
      summary,
      sources: [source],
    })
  );
  expect(html).toContain(
    'data-final-decision-code="ACTIVE_MARKET_CONTEXT_MATCH"'
  );
  expect(html).toContain(reportedTitle);
  expect(html).toContain(sourceLabel);
  expect(html).toContain("Based on 1 active listing");
  expect(html).toContain("$19.99");
  expect(html).toContain("Stamps Attached?");
  expect(html).toContain("Format");
  expect(html).toContain("Based only on 0 candidates");
  expect(html).not.toContain("NOT USED — NOT ASSESSED");
  expectPairComparisons(rows[0]);
}

beforeEach(() => {
  vi.mocked(invokeLLM)
    .mockReset()
    .mockImplementation(() => {
      throw new Error("Unexpected live model invocation");
    });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected HTTP request in offline stamp-pair suite");
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Stamp Pair actual metadata projection", () => {
  it("admits the exact reported Used #392 title at the real outer guard and preserves the source record", () => {
    const listing = sale();
    const before = clone(listing);
    const outer = assessSoldCompsPreVisionCandidates({
      category: "stamps",
      targetMetadata,
      targetIsGraded: false,
      listings: [listing],
    });
    expect(outer.excluded).toEqual([]);
    expect(outer.eligible).toHaveLength(1);
    expect(outer.eligible[0]).toMatchObject(before);
    expect(listing).toEqual(before);
    expect(buildDeclaredIdentityReviews([listing], targetMetadata)).toEqual([]);
    expectPairComparisons(outer.eligible[0]);
    expect(invokeLLM).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("renders actual Quantity, Stamps Attached?, and Format rows with 0/0/5 points in the unchanged 100-point model", () => {
    const row = projected();
    expectPairComparisons(row);
    expect(field(row, "quantity").candidateValue).toBe("Unknown");
    expect(field(row, "stampsAttached").candidateValue).toBe("Unknown");
    const html = renderToStaticMarkup(
      createElement(MetadataComparisonTable, { listing: row })
    );
    const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(
      value => value[1]
    );
    for (const [label, points] of [
      ["Quantity", 0],
      ["Stamps Attached?", 0],
      ["Format", 5],
    ] as const) {
      const rendered = rows.find(value => value.includes(`>${label}</span>`));
      expect(rendered, label).toBeDefined();
      expect(rendered).toContain("match");
      expect(rendered).not.toContain("different");
      expect(rendered).toMatch(
        new RegExp(`data-ranking-score[^>]*>${points}</td>`)
      );
    }
    expect(html).toContain("potential 100/100");
    expect(
      stampsSingleVisualScore(activeSale(), targetMetadata).awards.find(
        value => value.field === "format"
      )?.awardedPoints
    ).toBe(5);
    expect(
      row.metadataFieldComparisons.some(
        value => value.fieldKey === "stampArrangement"
      )
    ).toBe(false);
  });
  it("renders separate greater-than-two Arrangement metadata at zero points without duplicating the Format award", () => {
    const blockMetadata = buildVisualTargetMetadata({
      ...target,
      itemDetails: JSON.stringify({
        ...details,
        quantity: 4,
        stampsAttached: "yes",
        stampArrangement: "Block",
        format: "block",
      }),
    });
    const listing = {
      ...activeSale(),
      title: "US Scott#392 1910 1c Franklin Used Block of 4",
      itemDetails: JSON.stringify({
        quantity: 4,
        stampsAttached: "yes",
        stampArrangement: "Block",
        format: "block",
      }),
    };
    const row = projected(listing, blockMetadata);
    expect(field(row, "stampArrangement")).toMatchObject({
      targetField: "Arrangement",
      targetValue: "Block",
      candidateValue: "Block",
      status: "match",
      rankingContribution: { awardedPoints: 0, potentialPoints: 0 },
    });
    expect(field(row, "format")).toMatchObject({
      targetField: "Format",
      rankingContribution: { awardedPoints: 5, potentialPoints: 5 },
    });
    expect(
      row.metadataFieldComparisons.reduce(
        (sum, value) => sum + (value.rankingContribution?.potentialPoints ?? 0),
        0
      )
    ).toBe(100);
    const html = renderToStaticMarkup(
      createElement(MetadataComparisonTable, { listing: row })
    );
    const arrangementRow = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
      .map(value => value[1])
      .find(value => value.includes(">Arrangement</span>"));
    expect(arrangementRow).toContain("Block");
    expect(arrangementRow).toMatch(/data-ranking-score[^>]*>0<\/td>/);
    expect(arrangementRow).not.toContain("different");
  });
  it("does not invent a pair, attachment, or quantity from an otherwise matching unknown-arrangement title", () => {
    const listing = activeSale();
    listing.title =
      "US Scott#392 1910 1c Franklin Coil - VF/XF - Used - Nice Stamp!!";
    const row = projected(listing);
    for (const key of ["quantity", "stampsAttached"]) {
      expect(field(row, key)).toMatchObject({
        candidateValue: "Unknown",
        titleDerivedValue: "Unknown",
        status: "unknown",
        titleDerivedStatus: "unknown",
        rankingContribution: { awardedPoints: 0, potentialPoints: 0 },
      });
    }
    expect(field(row, "format").titleDerivedValue).toBe("Unknown");
    expect(listing.title).not.toContain("Pair");
  });
  it("refreshes stale cached pair rows without clearing an independently recorded hard-exclusion receipt", () => {
    const fresh = projected();
    const receipt = {
      version: 1,
      state: "not_dispatched",
      reasonCode: "outer_metadata_hold",
      hardExclusion: true,
      selectedForReview: false,
      attempts: [],
    };
    const held = {
      ...activeSale(),
      metadataMatchScore: fresh.metadataMatchScore,
      metadataScoreAwards: fresh.metadataScoreAwards,
      metadataFieldComparisons: fresh.metadataFieldComparisons.map(row =>
        ["quantity", "stampsAttached", "format"].includes(row.fieldKey ?? "")
          ? {
              ...row,
              titleDerivedValue: "Unknown",
              titleDerivedStatus: "unknown",
              status: "different",
            }
          : row
      ),
      visualReviewStatus: "not_reviewed",
      visualExecution: receipt,
      evidenceDisposition: "rejected_objective_conflict",
      evidenceReasons: ["Independent source hold: rejected provider evidence."],
    };
    const before = clone(held);
    const refreshed = withMetadataFieldComparisons(targetMetadata, held);
    expectPairComparisons(refreshed);
    expect(refreshed.visualExecution).toEqual(receipt);
    expect(refreshed.evidenceDisposition).toBe("rejected_objective_conflict");
    expect(refreshed.evidenceReasons).toEqual(before.evidenceReasons);
    expect(refreshed.title).toBe(reportedTitle);
    expect(refreshed.price).toBe(wholePairPrice);
    expect(refreshed.sourceId).toBe("ebay_active");
    expect(candidateFinalDecision(refreshed).code).not.toMatch(
      /^ACTIVE_MARKET_CONTEXT/
    );
    expect(summarizeCurrentMarketPrices([refreshed])).toEqual(emptyPrices);
    expect(held).toEqual(before);
    expect(invokeLLM).not.toHaveBeenCalled();
  });
});

describe("Stamp Pair actual visual dispatch to whole-unit active asking context", () => {
  it("runs the actual outer guard and one eBay executor, then renders the current-context card and whole-pair asking summary", async () => {
    const result = await reviewed(activeSale(), "ebay", "eBay Active");
    expect(result.listings[0]).toMatchObject({
      sourceId: "ebay_active",
      sourceAdapter: "ebay_active",
      sourceLabel: "eBay Active",
      originMarketplace: "ebay",
      title: reportedTitle,
      price: wholePairPrice,
    });
    expectActiveCard(result.listings, "ebay_active", "eBay Active");
    expect(fetch).not.toHaveBeenCalled();
    expect(invokeLLM).toHaveBeenCalledTimes(1);
  });
  it("passes the real mocked HIPStamp adapter/filter, outer guard, one executor, and actual asking-price card", async () => {
    vi.stubEnv("HIPSTAMP_API_KEY", "synthetic-stamp-pair-api-key");
    const providerRow = {
      id: "hip-pair-392",
      name: reportedTitle,
      current_price: "19.99",
      currency: "USD",
      username: "offline-stamp-store",
      images: [candidateImage],
      url: "https://www.hipstamp.com/listing/offline-pair/392",
      item_specifics_01_country: "United States",
      item_specifics_02_catalog_number: "392",
    };
    const fetchMock = vi.fn(
      async (url: string | URL | Request, options?: RequestInit) => {
        expect(String(url)).toMatch(
          /^https:\/\/www\.hipstamp\.com\/api\/listings\?/
        );
        expect((options?.headers as Record<string, string>)["X-ApiKey"]).toBe(
          "synthetic-stamp-pair-api-key"
        );
        return new Response(JSON.stringify({ results: [providerRow] }), {
          status: 200,
        });
      }
    );
    vi.stubGlobal("fetch", fetchMock);
    const normalized = normalizeHipstampResponse({ results: [providerRow] });
    expect(filterHipstampListings(normalized, target)).toHaveLength(1);
    const provider = await lookupHipstampListings(target);
    expect(provider.error).toBeNull();
    expect(provider.listings).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(provider.listings[0]).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
      sourceId: "hipstamp",
      sourceRole: "asking_price_context",
      saleStatus: "active",
      priceBasis: "asking",
    });
    const visual = await reviewed(
      provider.listings[0] as any,
      "marketplace",
      "HIPStamp Active Listings"
    );
    expectActiveCard(visual.listings, "hipstamp", "HIPStamp Active Listings");
    expect(visual.listings[0].itemUrl).toBe(providerRow.url);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(invokeLLM).toHaveBeenCalledTimes(1);
  });
  it.each([
    [
      "target Unused versus candidate Used",
      {
        ...target,
        itemDetails: JSON.stringify({ ...details, mintOrUsed: "Unused" }),
      },
      reportedTitle,
    ],
    [
      "target Used versus candidate Unused",
      target,
      reportedTitle.replace(" - Used - ", " - Unused - "),
    ],
  ])(
    "keeps the separate %s rejection and does not dispatch it",
    async (_name, mismatchedTarget, title) => {
      const metadata = buildVisualTargetMetadata(mismatchedTarget);
      const listing = { ...activeSale(), title };
      expect(
        buildDeclaredIdentityReviews([listing], metadata)[0]?.rationale
      ).toMatch(/mint\/used status differs/i);
      expect(field(projected(listing, metadata), "mintOrUsed").status).toBe(
        "different"
      );
      const result = await filterVisualSourceCandidates({
        sourceRole: "ebay",
        sourceLabel: "eBay Active",
        targetMetadata: metadata,
        targetImageUrl: targetImage,
        listings: [listing],
      });
      expect(invokeLLM).not.toHaveBeenCalled();
      const retained = [...result.listings, ...(result.contextListings ?? [])];
      expect(retained.some(row => row.visualReviewStatus === "match")).toBe(
        false
      );
      expect(summarizeCurrentMarketPrices(retained)).toEqual(emptyPrices);
    }
  );
  it("still rejects an independent mixed lot rather than treating its aggregate price as one attached pair", async () => {
    const listing = activeSale();
    listing.title = `${reportedTitle} mixed lot of 4 stamps`;
    const outer = assessSoldCompsPreVisionCandidates({
      category: "stamps",
      targetMetadata,
      targetIsGraded: false,
      listings: [listing],
    });
    expect(outer.eligible).toEqual([]);
    expect(outer.excluded).toHaveLength(1);
    expect(outer.excluded[0].reasons.join(" ")).toMatch(/lot|bundle/i);
    const result = await filterVisualSourceCandidates({
      sourceRole: "ebay",
      sourceLabel: "eBay Active",
      targetMetadata,
      targetImageUrl: targetImage,
      listings: [listing],
    });
    expect(invokeLLM).not.toHaveBeenCalled();
    expect(
      summarizeCurrentMarketPrices([
        ...result.listings,
        ...(result.contextListings ?? []),
      ])
    ).toEqual(emptyPrices);
  });
  it.each([{ lotQuantity: 2 }, { saleForm: "lot" }])(
    "preserves explicit original transaction-lot metadata %j at outer and final security gates",
    async independentLot => {
      const listing = sale(independentLot);
      const original = clone(listing);
      const outer = assessSoldCompsPreVisionCandidates({
        category: "stamps",
        targetMetadata,
        targetIsGraded: false,
        listings: [listing],
      });
      expect(outer.eligible).toEqual([]);
      expect(outer.excluded).toHaveLength(1);
      const annotated = annotateSoldComparableCandidate(listing, {
        category: "stamps",
        targetItemType: "single_stamp",
        certificationCompany: "",
        targetGrade: null,
        targetNumber: "392",
        targetPlayer: null,
        targetMetadata,
        visualReviewRequired: true,
      });
      expect(annotated.evidenceReasons.join(" ")).toMatch(/lot/i);
      const visual = await filterVisualSourceCandidates({
        sourceRole: "ebay",
        sourceLabel: "eBay Sold-Comps",
        reviewBudgetRole: "sold_source",
        targetMetadata,
        targetImageUrl: targetImage,
        listings: [listing],
      });
      expect(invokeLLM).not.toHaveBeenCalled();
      expect(
        visual.listings.some(row => row.visualReviewStatus === "match")
      ).toBe(false);
      expect(listing).toEqual(original);
    }
  );
});

describe("Stamp Pair signed sold normalization and repeated Item A valuation", () => {
  it("preserves the exact title, price, and source through signed normalization and two actual Item A audits", async () => {
    const sealed = await signedSoldPair();
    const now = new Date();
    expect(
      verifyCanonicalObservation(clone(sealed[0]), { now, signingKey }).verified
    ).toBe(true);
    expect(sealed[0]).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
      sourceId: "sold_comps",
      sourceAdapter: "sold_comps",
      originMarketplace: "ebay",
    });
    const normalized = normalizeAnalysisMarketSales(clone(sealed), now, {
      target,
      signingKey,
    });
    const profile = buildMarketProfile(target, normalized, null, now);
    expect(profile.primaryValue).toBe(Math.round(wholePairPrice));
    expect(profile.authoritativeSaleCount).toBe(1);
    expect(profile.comparables[0].price).toBe(wholePairPrice);
    expect(profile.comparables[0].valuationUse?.use.primaryMarketSales).toBe(
      true
    );
    const intake = buildItemAuditSubmission([
      {
        id: "sold_comps",
        label: "eBay Sold-Comps",
        kind: "market_completed",
        packet: { listings: sealed },
      },
    ]);
    expect(intake.submitted).toHaveLength(1);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({
        item: target,
        sales: clone(intake.submitted),
      });
      expect(audit.snapshot.profile.primaryValue).toBe(
        Math.round(wholePairPrice)
      );
      const comp = audit.snapshot.profile.comparables[0];
      expect(comp).toMatchObject({
        title: reportedTitle,
        price: wholePairPrice,
      });
      expect(comp.valuationUse?.use.code).toBe("CURRENT_SALES_PRIMARY");
      expect(
        candidateFinalDecision({
          ...sealed[0],
          valuationUse: comp.valuationUse,
        }).label
      ).toBe("USED IN VALUATION");
    }
    expectPairComparisons(sealed[0]);
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("requires signed source evidence and the reviewed target image; Pair alone does not confer financial authority", async () => {
    const sealed = await signedSoldPair();
    const token = sealed[0].provenanceToken!;
    const corruptedToken = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
    for (const [changedTarget, rows] of [
      [target, sealed.map(row => ({ ...row, provenanceToken: null }))],
      [
        target,
        sealed.map(row => ({ ...row, provenanceToken: corruptedToken })),
      ],
      [
        {
          ...target,
          approvalTargetImageReference:
            "https://example.test/another-target.jpg",
        },
        sealed,
      ],
      [
        {
          ...target,
          itemDetails: JSON.stringify({ ...details, stampsAttached: "no" }),
        },
        sealed,
      ],
    ] as const) {
      const audit = await caller().auditItemValuation({
        item: changedTarget,
        sales: clone(rows),
      });
      expect(audit.snapshot.profile.primaryValue).toBeNull();
    }
    expect(invokeLLM).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("restores signed whole-unit facts instead of accepting tampered browser title, price, or source strings", async () => {
    const sealed = await signedSoldPair();
    const tampered = sealed.map(row => ({
      ...row,
      title: "Browser replaced title with a single stamp",
      price: 1,
      sourceId: "hipstamp",
      sourceAdapter: "hipstamp",
      originMarketplace: "Browser",
    }));
    const now = new Date();
    const normalized = normalizeAnalysisMarketSales(clone(tampered), now, {
      target,
      signingKey,
    });
    const profile = buildMarketProfile(target, normalized, null, now);
    expect(profile.primaryValue).toBe(Math.round(wholePairPrice));
    expect(profile.comparables[0]).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
      sourceId: "sold_comps",
      sourceAdapter: "sold_comps",
      originMarketplace: "ebay",
    });
    const audit = await caller().auditItemValuation({
      item: target,
      sales: clone(tampered),
    });
    expect(audit.snapshot.profile.primaryValue).toBe(
      Math.round(wholePairPrice)
    );
    expect(audit.snapshot.profile.comparables[0]).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
    });
    expect(invokeLLM).toHaveBeenCalledTimes(1);
  });
  it("runs the real mocked Mercari adapter, outer guard, visual executor, finalizer, and two repeated Item A audits", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toContain("/v1/mercari?");
      expect(new URL(String(url)).searchParams.get("sold")).toBe("true");
      return new Response(
        JSON.stringify({
          items: [
            {
              title: reportedTitle,
              price: "19.99",
              currency: "USD",
              marketplace: "mercari",
              status: "sold",
              imageUrl: candidateImage,
            },
          ],
          hasNextPage: false,
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const provider = await lookupMercariSoldComps(
      target,
      fetchMock as typeof fetch,
      { apiKey: "synthetic-not-real" }
    );
    expect(provider.listings).toHaveLength(1);
    expect(provider.listings[0]).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
    });
    const visual = await reviewed(
      provider.listings[0] as any,
      "marketplace",
      "Mercari Sold"
    );
    const source = finalizeMercariContextResult(
      {
        listings: visual.listings,
        visualFilter: visual,
        audit: { ledger: visual.listings },
      },
      provider.listings,
      {
        input: target,
        effectiveTarget: target,
        targetMetadata,
        targetImageReference: targetImage,
        approvalImageReference: targetImage,
      }
    );
    const row = source.audit.ledger[0];
    expect(row.valuationEligible, JSON.stringify(row.approvalFailure)).toBe(
      true
    );
    expect(row).toMatchObject({
      title: reportedTitle,
      price: wholePairPrice,
      sourceId: "mercari_sold_comps",
      originMarketplace: "mercari",
      evidenceDisposition: "valuation_eligible",
    });
    const intake = buildItemAuditSubmission([
      {
        id: "mercari_sold_comps",
        label: "Mercari Sold",
        kind: "market_completed",
        packet: source,
      },
    ]);
    expect(intake.submitted).toHaveLength(1);
    for (let repeat = 0; repeat < 2; repeat++) {
      const audit = await caller().auditItemValuation({
        item: target,
        sales: clone(intake.submitted),
      });
      expect(audit.snapshot.profile.primaryValue).toBe(
        Math.round(wholePairPrice)
      );
      const comp = audit.snapshot.profile.comparables[0];
      expect(comp).toMatchObject({
        title: reportedTitle,
        price: wholePairPrice,
      });
      expect(
        candidateFinalDecision({ ...row, valuationUse: comp.valuationUse })
          .label
      ).toBe("USED IN VALUATION");
    }
    expect(row.title).toBe(reportedTitle);
    expect(row.price).toBe(wholePairPrice);
    expectPairComparisons(row);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(invokeLLM).toHaveBeenCalledTimes(1);
  });
});
