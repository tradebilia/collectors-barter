import { describe, expect, it, vi } from "vitest";

vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(() => { throw new Error("Live LLM calls forbidden in Scott parser regressions"); }),
}));
import {
  annotatePreVisualComparableScores,
  buildDeclaredIdentityReviews,
  buildMetadataFieldComparisons,
  buildVisualTargetMetadata,
  stampsSingleVisualScore,
  type VisualSourceCandidate,
} from "./testAiVisualSourceFilter";
import { compareStampScottNumbers, normalizeStampScottNumber } from "../shared/stampScottNumber";

const reportedTitle = "drbobstamps US Scott #277a Mint H OG w/ XF 90 Grade PSE Cert (See Description)";
const targetFor = (scottNumber: string, country = "United States") => buildVisualTargetMetadata({
  title: `${country} Scott #${scottNumber} Mint H OG w/ XF 90 Grade PSE Cert`,
  category: "stamps",
  itemType: "single_stamp",
  condition: "mint",
  grade: "90",
  certificationCompany: "PSE",
  fullItemDetails: {
    scottNumber, country, year: "1895", mintOrUsed: "Mint",
    hinged: "Hinged", gum: "OG", isGraded: "yes", centering: "XF",
  },
});
function scottComparison(candidate: VisualSourceCandidate, target: string) {
  const score = stampsSingleVisualScore(candidate, target);
  return buildMetadataFieldComparisons(target, {
    ...candidate, metadataScore: score.score, metadataScoreAwards: score.awards,
  }).find(row => row.fieldKey === "scottNumber")!;
}
const scottPoints = (candidate: VisualSourceCandidate, target: string) =>
  stampsSingleVisualScore(candidate, target).awards
    .filter(award => award.field === "scottNumber")
    .reduce((total, award) => total + award.awardedPoints, 0);

describe("Stamp Scott-number parsing and authoritative award consistency", () => {
  it.each(["277a", "#277A", "Scott #277a", "Stamp#277a", "catalog 277a", "cat. #277a"])(
    "normalizes complete declared Scott %s without dropping its suffix", value => {
      expect(normalizeStampScottNumber(value)).toBe("277A");
    },
  );
  it("reads a hash-only Canadian title number as the Scott number", () => {
    const target = targetFor("14", "Canada");
    const candidate = { title: "KAPPY'STAMPS CANADA #14 1c ROSE UNUSED SCV$90.00" };
    expect(scottPoints(candidate, target)).toBe(35);
    expect(scottComparison(candidate, target)).toMatchObject({
      titleDerivedValue: "14 (detected in title)", titleDerivedStatus: "match", status: "match",
    });
  });
  it("does not strip a label-like prefix from a complete identifier", () => {
    expect(normalizeStampScottNumber("CAT1")).toBe("CAT1");
    expect(normalizeStampScottNumber("STAMP1")).toBe("STAMP1");
    expect(compareStampScottNumbers("CAT1", "1")).toBe("different");
    expect(compareStampScottNumbers("STAMP1", "1")).toBe("different");
  });

  it("awards the reported title-only Scott 277a its missing 35 points, producing 60/100", () => {
    const target = targetFor("277a");
    const candidate = { title: reportedTitle };
    const result = stampsSingleVisualScore(candidate, target);
    expect(result.score).toBe(60);
    expect(result.awards.reduce((total, award) => total + award.awardedPoints, 0)).toBe(60);
    expect(result.awards.find(award => award.field === "scottNumber")).toEqual({
      field: "scottNumber", source: "title", awardedPoints: 35,
      evidence: [{ field: "scottNumber", source: "title", value: "277a" }],
    });
    const row = scottComparison(candidate, target);
    expect(row.titleDerivedValue).toBe("277a (detected in title)");
    expect(row.titleDerivedStatus).toBe("match");
    expect(row.status).toBe("match");
    expect(row.rankingContribution).toMatchObject({ awardedPoints: 35, potentialPoints: 35, titleDerived: true });
    const projected = annotatePreVisualComparableScores([candidate], target)[0];
    expect(projected.metadataMatchScore).toBe(60);
    expect(projected.metadataScoreAwards).toEqual(result.awards);
  });

  it.each([
    ["277a", "US Scott #277a Mint H OG"],
    ["277a", "US Scott #277A Mint H OG"],
    ["C1", "US Scott #C1 Mint H OG"],
    ["C1a", "US Scott #c1A Mint H OG"],
    ["595", "US Scott #595 Mint H OG"],
    ["572", "US Stamp#572 Mint H OG"],
    ["277a", "US catalog #277a Mint H OG"],
    ["277a", "US cat. #277a Mint H OG"],
  ])("scores complete Scott %s from %s and displays the same title evidence", (number, title) => {
    const target = targetFor(number);
    const candidate = { title };
    expect(scottPoints(candidate, target)).toBe(35);
    expect(scottComparison(candidate, target)).toMatchObject({ status: "match", titleDerivedStatus: "match" });
    expect(buildDeclaredIdentityReviews([{ ...candidate, imageUrl: "https://example.com/stamp.jpg" }], target)).toEqual([]);
  });

  it.each(["277", "277b", "1277a", "C277a", "2770a"])(
    "does not award or approve different title-only Scott %s against target 277a", number => {
      const target = targetFor("277a");
      const candidate = { title: `US Scott #${number} Mint H OG`, imageUrl: "https://example.com/stamp.jpg" };
      expect(scottPoints(candidate, target)).toBe(0);
      expect(scottComparison(candidate, target)).toMatchObject({ status: "different", titleDerivedStatus: "different" });
      expect(buildDeclaredIdentityReviews([candidate], target)[0]?.rationale).toContain("Scott/catalog number differs");
    },
  );

  it.each(["277", "277b", "1277a", "C277a", "2770a"])(
    "preserves a different structured Scott %s even when the title says 277a", number => {
      const target = targetFor("277a");
      const candidate = { title: reportedTitle, scottNumber: number, imageUrl: "https://example.com/stamp.jpg" };
      expect(scottPoints(candidate, target)).toBe(0);
      expect(scottComparison(candidate, target)).toMatchObject({ status: "different", titleDerivedStatus: "match" });
      expect(buildDeclaredIdentityReviews([candidate], target)[0]?.rationale).toContain("Scott/catalog number differs");
    },
  );

  it.each(["scottNumber", "catalogNumber", "catalogNo"])("recognizes a full structured %s with its suffix", alias => {
    const candidate = { title: "US Mint H OG", itemDetails: JSON.stringify({ [alias]: "277A" }) };
    expect(scottPoints(candidate, targetFor("277a"))).toBe(35);
  });

  it.each(["JQ1", "CE1a", "OX1"])("preserves a complete structured multi-letter Scott prefix %s", number => {
    const target = targetFor(number);
    const candidate = { title: "US Mint H OG", scottNumber: number.toLowerCase(), imageUrl: "https://example.com/stamp.jpg" };
    expect(scottPoints(candidate, target)).toBe(35);
    expect(scottComparison(candidate, target).status).toBe("match");
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const titleOnly = { title: `US Scott #${number} Mint H OG` };
    expect(scottPoints(titleOnly, target)).toBe(35);
    expect(scottComparison(titleOnly, target).titleDerivedStatus).toBe("match");
  });

  it.each([["JQ1", "JQ2"], ["CE1a", "CE1b"], ["OX1", "O1"]])(
    "does not discard the explicit conflict between complete structured Scott %s and %s", (targetNumber, candidateNumber) => {
      const target = targetFor(targetNumber);
      const candidate = { title: "US Mint H OG", scottNumber: candidateNumber, imageUrl: "https://example.com/stamp.jpg" };
      expect(scottPoints(candidate, target)).toBe(0);
      expect(scottComparison(candidate, target).status).toBe("different");
      expect(buildDeclaredIdentityReviews([candidate], target)[0]?.rationale).toContain("Scott/catalog number differs");
    },
  );

  it.each(["Unknown", "N/A", ""])("falls back from a structured %s placeholder to complete title evidence", placeholder => {
    const target = targetFor("277a");
    const candidate = { title: reportedTitle, scottNumber: placeholder, imageUrl: "https://example.com/stamp.jpg" };
    expect(scottPoints(candidate, target)).toBe(35);
    expect(buildDeclaredIdentityReviews([candidate], target)).toEqual([]);
    const wrong = { ...candidate, title: "US Scott #277b Mint H OG" };
    expect(scottPoints(wrong, target)).toBe(0);
    expect(buildDeclaredIdentityReviews([wrong], target)[0]?.rationale).toContain("Scott/catalog number differs");
  });

  it.each(["US Mint H OG", "US Scott #277aa Mint H OG", "US Scott #123456789a Mint H OG", "US Scott #277aX Mint H OG"])(
    "does not invent or truncate a Scott number from %s", title => {
      const target = targetFor("277a");
      expect(scottPoints({ title }, target)).toBe(0);
      expect(scottComparison({ title }, target).titleDerivedStatus).toBe("unknown");
    },
  );
});
