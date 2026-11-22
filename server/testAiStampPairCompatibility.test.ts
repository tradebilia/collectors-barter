import { describe, expect, it, vi } from "vitest";
vi.mock("./_core/env", () => ({
  ENV: { jwtSecret: "stamp-pair-synthetic", appId: "synthetic" },
}));
vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(() => {
    throw new Error("Unexpected model call");
  }),
}));
import { isExplicitMultiItemListing } from "../shared/testAiMarketplaceCandidate";
import {
  classifyStampFormat,
  classifyStampListing,
  stampFormatsCompatible,
} from "./stampFormat";
import { assessSoldCompsPreVisionCandidates } from "./testAIRouter";
import {
  buildDeclaredIdentityReviews,
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  isMultiItemLot,
  stampsSingleVisualScore,
  withMetadataFieldComparisons,
} from "./testAiVisualSourceFilter";

const title =
  "US Scott#392 1910 1c Franklin Coil Pair - VF/XF - Used - Nice Stamp!!";
const details = {
  country: "United States",
  scottNumber: "392",
  year: "1910",
  denomination: "1c",
  mintOrUsed: "Used",
  format: "single_stamp",
  quantity: 2,
  stampsAttached: "yes",
  isGraded: "No",
};
const target = {
  title: "US Scott #392 1910 1c Franklin",
  category: "stamps",
  itemType: "single_stamp",
  itemDetails: JSON.stringify(details),
};
const metadata = buildVisualTargetMetadata(target);
const listing = (extra: Record<string, unknown> = {}) => ({
  title,
  price: 12.5,
  currency: "USD",
  isGraded: "No",
  ...extra,
});
const outer = (item: Record<string, unknown>, targetMetadata = metadata) =>
  assessSoldCompsPreVisionCandidates({
    category: "stamps",
    targetMetadata,
    targetIsGraded: false,
    listings: [item],
  });
const changed = (extra: Record<string, unknown>) =>
  buildVisualTargetMetadata({
    ...target,
    itemDetails: JSON.stringify({ ...details, ...extra }),
  });

describe("Attached Stamp pair compatibility is scoped to the priced unit", () => {
  it.each([
    "Pair",
    "pair",
    "PAIR",
    "Coil Pair",
    "coil-pair",
    "Horizontal Pair",
    "Vertical Pair",
    "Pair Lot #88436",
  ])("accepts title %s for exactly two attached target stamps", wording => {
    const item = listing({
      title: `US Scott#392 1910 1c Franklin ${wording} Used`,
    });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    expect(isMultiItemLot(item, metadata)).toBe(false);
    expect(buildDeclaredIdentityReviews([item], metadata)).toEqual([]);
    expect(outer(item).excluded).toEqual([]);
    expect(
      stampFormatsCompatible(
        classifyStampFormat(target),
        classifyStampListing(item)
      )
    ).toBe(true);
  });
  it("reproduces the reported title without changing its original source facts", () => {
    const item = listing();
    const before = JSON.stringify(item);
    expect(outer(item).eligible).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([item], metadata)).toEqual([]);
    expect(JSON.stringify(item)).toBe(before);
  });
  it("accepts consistent structured two-stamp quantity and attachment evidence", () => {
    const item = listing({
      itemDetails: JSON.stringify({
        quantity: 2,
        stampsAttached: "yes",
        format: "single_stamp",
      }),
    });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    expect(buildDeclaredIdentityReviews([item], metadata)).toEqual([]);
    expect(outer(item).eligible).toHaveLength(1);
  });
  it("keeps lotQuantity 1 as one priced unit, not one physical stamp", () => {
    const item = listing({ lotQuantity: 1 });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    expect(outer(item).eligible).toHaveLength(1);
  });
  it("uses the nonempty provider title alias instead of an empty primary title", () => {
    const item = listing({ title: "", itemTitle: title, quantity: 2 });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    expect(isMultiItemLot(item, metadata)).toBe(false);
    expect(buildDeclaredIdentityReviews([item], metadata)).toEqual([]);
    expect(outer(item).eligible).toHaveLength(1);
  });
  it("does not mistake Partial Original Gum for a partial pair", () => {
    const item = listing({ title: `${title} Partial Original Gum` });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    expect(isMultiItemLot(item, metadata)).toBe(false);
    expect(outer(item).eligible).toHaveLength(1);
    expect(buildDeclaredIdentityReviews([item], metadata)).toEqual([]);
  });
  it.each([
    { title: `${title} loose` },
    { title: `${title} detached` },
    { title: `${title} separated stamps` },
    { title: `${title} unattached` },
    { title: `${title} not attached` },
    { title: `${title} 4 stamps` },
    { title: `${title} 2 pairs` },
    { title: `${title} two pairs` },
    { title: `${title} pairs` },
    { title: `${title} lot of 2 stamps` },
    { title: `${title} bundle` },
    { title: `${title} collection` },
    { title: `${title} block of 4` },
    { title: `${title} strip of 3` },
    { title: `${title} multipack` },
    { lotQuantity: 2 },
    { quantity: 4 },
    { itemCount: 3 },
    { numberOfStamps: 4 },
    { saleForm: "lot" },
    { itemDetails: JSON.stringify({ quantity: 4, stampsAttached: "yes" }) },
    { itemDetails: JSON.stringify({ quantity: 1 }) },
    { itemDetails: JSON.stringify({ stampsAttached: "no" }) },
    { fullItemDetails: { stampsAttached: "no" } },
    { itemSpecifics: [{ name: "Stamps Attached?", value: "No" }] },
    { aspects: { "Number of Stamps": ["4"] } },
    { localizedAspects: [{ name: "Number of Stamps", value: "4" }] },
    { metadata: { quantity: 4 } },
    { rawMetadata: { stampsAttached: "no" } },
    { stampsAttached: "false" },
    { stampsAttached: 0 },
    { itemDetails: { stampsAttached: "0" } },
    { isSet: true },
    { saleForm: "partial_product" },
    { title: `${title} half of pair` },
    { title: `${title} 2 stamps and 4 stamps` },
    { itemSpecifics: [{ label: "Number of Stamps", value: "4" }] },
    {
      itemSpecifics: [{ propertyName: "Number of Stamps", propertyValue: "4" }],
    },
    {
      itemDetails: { quantity: 2, stampsAttached: "yes" },
      itemSpecifics: [{ label: "Number of Stamps", value: "4" }],
    },
    { saleForm: "2 pairs" },
    { itemDetails: { form: "multiple pairs" } },
    { itemDetails: { stampFormat: "separate pair" } },
    { title: `${title} plus a single stamp` },
    { title: `${title} and one stamp` },
    { title: "US Scott#392 1910 1c Used Coil Pair + 2 stamps" },
    { title: "US Scott#392 1910 1c Used Coil Pair x 2" },
    { title: "US Scott#392 1910 1c Used Coil Pair 1.2 stamps" },
    { quantity: -2 },
    { quantity: 0.2 },
  ])("retains the real unit/count/attachment conflict for %j", extra => {
    const item = listing(extra);
    expect(isExplicitMultiItemListing(item, metadata)).toBe(true);
    expect(isMultiItemLot(item, metadata)).toBe(true);
    expect(outer(item).excluded).toHaveLength(1);
  });
  it.each([
    { quantity: 1 },
    { quantity: 3 },
    { quantity: 4 },
    { quantity: "Unknown" },
    { stampsAttached: "no" },
    { stampsAttached: "" },
    { stampsAttached: "Unknown" },
  ])("does not grant the exception to target %j", extra => {
    expect(isExplicitMultiItemListing(listing(), changed(extra))).toBe(true);
    expect(outer(listing(), changed(extra)).excluded).toHaveLength(1);
  });
  it("does not extend the exception to non-Stamps or collection/lot item types", () => {
    for (const context of [
      { category: "coins", itemType: "single_coin" },
      { category: "stamps", itemType: "collection_lot" },
      { category: "stamps", itemType: "stamp_set" },
    ]) {
      const targetMetadata = buildVisualTargetMetadata({
        ...target,
        ...context,
      });
      expect(isExplicitMultiItemListing(listing(), targetMetadata)).toBe(true);
    }
  });
  it("retains explicit Used/Unused, Scott, country, denomination, and grading conflicts", () => {
    for (const extra of [
      { mintOrUsed: "Unused" },
      { scottNumber: "393" },
      { country: "Canada" },
      { denomination: "2c" },
    ]) {
      expect(
        buildDeclaredIdentityReviews([listing()], changed(extra))
      ).toHaveLength(1);
    }
    expect(
      buildDeclaredIdentityReviews(
        [
          listing({
            title: `${title} PSE Graded 98`,
            isGraded: "Yes",
            grade: "98",
            certificationCompany: "PSE",
          }),
        ],
        metadata
      )
    ).toHaveLength(1);
  });
});

describe("Attached pair comparison fields use candidate evidence, not target copying", () => {
  it("shows title-derived quantity 2 and Stamps Attached? Yes matches, with zero new points", () => {
    const rows = buildMetadataFieldComparisons(metadata, listing());
    const quantity = rows.find(row => row.fieldKey === "quantity");
    const attached = rows.find(row => row.fieldKey === "stampsAttached");
    expect(quantity).toMatchObject({
      targetValue: "2",
      candidateValue: "Unknown",
      status: "match",
      titleDerivedStatus: "match",
    });
    expect(quantity?.titleDerivedValue).toMatch(/^2 \(.*title\)$/);
    expect(attached).toMatchObject({
      targetField: "Stamps Attached?",
      targetValue: "yes",
      candidateValue: "Unknown",
      status: "match",
      titleDerivedStatus: "match",
    });
    expect(attached?.titleDerivedValue).toMatch(/^Yes \(.*title\)$/);
    expect(quantity?.rankingContribution?.awardedPoints ?? 0).toBe(0);
    expect(attached?.rankingContribution?.awardedPoints ?? 0).toBe(0);
    const score = stampsSingleVisualScore(listing(), metadata);
    expect(
      score.awards.find(award => award.field === "format")?.awardedPoints
    ).toBe(5);
    expect(
      score.awards.some(award => /quantity|stampsAttached/.test(award.field))
    ).toBe(false);
    expect(
      rows.reduce(
        (sum, row) => sum + (row.rankingContribution?.potentialPoints ?? 0),
        0
      )
    ).toBe(100);
  });
  it("does not mistake provider quantity 1 availability for a one-stamp physical count", () => {
    const item = listing({ quantity: 1 });
    expect(isExplicitMultiItemListing(item, metadata)).toBe(false);
    const row = buildMetadataFieldComparisons(metadata, item).find(
      row => row.fieldKey === "quantity"
    );
    expect(row).toMatchObject({
      candidateValue: "Unknown",
      status: "match",
      titleDerivedStatus: "match",
    });
    expect(item.quantity).toBe(1);
  });
  it("shows a structured attached-pair Format match without inventing title evidence", () => {
    const item = listing({
      title: "US Scott#392 1910 1c Franklin Used",
      itemDetails: {
        quantity: 2,
        stampsAttached: "yes",
        format: "single_stamp",
      },
    });
    const scored = {
      ...item,
      metadataScoreAwards: stampsSingleVisualScore(item, metadata).awards,
    };
    const row = buildMetadataFieldComparisons(metadata, scored).find(
      row => row.fieldKey === "format"
    );
    expect(row).toMatchObject({
      status: "match",
      candidateValue: "Attached stamp pair",
      titleDerivedValue: "Unknown",
    });
    expect(row?.rankingContribution?.awardedPoints).toBe(5);
  });
  it("keeps unknown title count and attachment Unknown rather than copying target fields", () => {
    const rows = buildMetadataFieldComparisons(
      metadata,
      listing({ title: "US Scott#392 1910 1c Franklin Used" })
    );
    for (const key of ["quantity", "stampsAttached"]) {
      expect(rows.find(row => row.fieldKey === key)).toMatchObject({
        candidateValue: "Unknown",
        titleDerivedValue: "Unknown",
        status: "unknown",
      });
    }
  });
  it("does not infer attachment Yes when Pair is explicitly loose", () => {
    const rows = buildMetadataFieldComparisons(
      metadata,
      listing({ title: `${title} loose stamps` })
    );
    expect(rows.find(row => row.fieldKey === "stampsAttached")).toMatchObject({
      status: "different",
      titleDerivedStatus: "different",
    });
  });
  it("keeps structured contradictions visible instead of allowing title Pair to override them", () => {
    const rows = buildMetadataFieldComparisons(
      metadata,
      listing({
        itemDetails: JSON.stringify({ quantity: 4, stampsAttached: "no" }),
      })
    );
    expect(rows.find(row => row.fieldKey === "quantity")?.status).toBe(
      "different"
    );
    expect(rows.find(row => row.fieldKey === "stampsAttached")?.status).toBe(
      "different"
    );
  });
  it("refreshes cached Unknown pair rows while preserving the original execution receipt", () => {
    const cached = listing({
      visualExecution: { state: "not_dispatched", hardExclusion: true },
      metadataFieldComparisons: [
        {
          fieldKey: "quantity",
          targetField: "Quantity",
          targetValue: "2",
          candidateField: "Quantity",
          candidateValue: "Unknown",
          status: "unknown",
        },
        {
          fieldKey: "stampsAttached",
          targetField: "Stamps Attached",
          targetValue: "yes",
          candidateField: "Stamps Attached",
          candidateValue: "Unknown",
          status: "unknown",
        },
      ],
    });
    const refreshed = withMetadataFieldComparisons(metadata, cached);
    expect(
      refreshed.metadataFieldComparisons.find(
        row => row.fieldKey === "quantity"
      )?.status
    ).toBe("match");
    expect(
      refreshed.metadataFieldComparisons.filter(row =>
        /stampsAttached/i.test(row.fieldKey ?? "")
      )
    ).toHaveLength(1);
    expect(
      refreshed.metadataFieldComparisons.find(
        row => row.fieldKey === "stampsAttached"
      )?.targetField
    ).toBe("Stamps Attached?");
    expect(refreshed.visualExecution).toEqual(cached.visualExecution);
  });
  it("maps stored stampArrangement and customStampArrangement to the inventory labels", () => {
    const rows = buildMetadataFieldComparisons(
      changed({
        quantity: 4,
        stampArrangement: "Other",
        customStampArrangement: "Irregular attached group",
      }),
      listing()
    );
    expect(
      rows.find(row => row.fieldKey === "stampArrangement")?.targetField
    ).toBe("Arrangement");
    expect(
      rows.find(row => row.fieldKey === "customStampArrangement")?.targetField
    ).toBe("Custom Arrangement");
  });
});
