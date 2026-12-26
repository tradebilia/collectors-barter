import { describe, expect, it } from "vitest";
import { canonicalPokemonGradingCompany } from "../shared/testAiPokemonSemanticIdentity";
import { canonicalSportsCardGradingCompany } from "../shared/testAiSportsCardMetadata";
import {
  canonicalizeIdentityApprovalTarget,
  identityApprovalCandidateFieldsCompatible,
} from "../shared/testAiIdentityApprovalTarget";

describe("Cardsight grader aliases remain compatible through existing canonical consumers", () => {
  it.each(["pokemon", "sports_cards"])(
    "%s recognizes complete CGC Cards and TAG Grading physical-card brands",
    category => {
      const read =
        category === "pokemon"
          ? canonicalPokemonGradingCompany
          : canonicalSportsCardGradingCompany;
      expect(read("CGC Cards")).toBe(read("CGC"));
      expect(read("TAG Grading")).toBe(read("TAG"));
      expect(read("Professional Sports Authenticator (PSA)")).toBe(read("PSA"));
    }
  );
  it.each(["pokemon", "sports_cards"])(
    "%s preserves different companies and distinct grader services",
    category => {
      const read =
        category === "pokemon"
          ? canonicalPokemonGradingCompany
          : canonicalSportsCardGradingCompany;
      for (const [a, b] of [
        ["CGC", "PSA"],
        ["BGS", "BVG"],
        ["BGS", "BCCG"],
        ["PSA", "PSA/DNA"],
        ["TAG", "HGA"],
        ["Custom House", "PSA"],
        ["CGC Cards Extra", "CGC"],
      ])
        expect(read(a)).not.toBe(read(b));
    }
  );
  it("keeps grading designations and exact numerical grades independently bound", () => {
    const target = canonicalizeIdentityApprovalTarget({
      category: "pokemon",
      grade: "10",
      certificationCompany: "CGC Cards",
      itemDetails: {
        cardName: "Mew Ex",
        cardType: "ex",
        gradeDesignation: "Gem Mint",
      },
    });
    const pristine = canonicalizeIdentityApprovalTarget({
      category: "pokemon",
      grade: "10",
      certificationCompany: "CGC Cards",
      itemDetails: {
        cardName: "Mew Ex",
        cardType: "ex",
        gradeDesignation: "Pristine",
      },
    });
    expect(target.fields.designation ?? target.fields.gradeQualifier).not.toBe(
      pristine.fields.designation ?? pristine.fields.gradeQualifier
    );
    expect(
      identityApprovalCandidateFieldsCompatible(target.fields, { grade: "9" })
    ).toBe(false);
  });
});

describe("Whole card-grader alias identity is stable at creation and canonical replay", () => {
  it.each(
    ["pokemon", "sports_cards"].flatMap(category =>
      [
        ["CGC Cards", "CGC"],
        ["TAG Grading", "TAG"],
        ["Professional Sports Authenticator (PSA)", "PSA"],
      ].map(pair => [category, ...pair])
    )
  )(
    "%s binds %s and %s as one company without hiding conflict",
    (category, original, provider) => {
      const itemDetails =
        category === "pokemon"
          ? { cardName: "Mew Ex", certificationCompany: provider }
          : { player: "Synthetic Player", certificationCompany: provider };
      const target = canonicalizeIdentityApprovalTarget({
        category,
        certificationCompany: original,
        itemDetails,
      });
      expect(target.conflicts).not.toContain(
        "conflicting certificationCompany"
      );
      expect(target.fields.certificationCompany).toBe(provider);
      const replay = canonicalizeIdentityApprovalTarget({
        category,
        itemDetails: target.fields,
      });
      expect(replay.serialized).toBe(target.serialized);
      expect(
        identityApprovalCandidateFieldsCompatible(target.fields, {
          certificationCompany: provider,
        })
      ).toBe(true);
    }
  );
});

describe("Owner-confirmed EX Series remains an ex mechanic at approval binding", () => {
  it.each(["editionEra", "edition"])(
    "binds only whole %s EX Series into mechanic and preserves the original input",
    field => {
      const details = {
        cardName: "Mew Ex",
        [field]: "EX Series",
        finish: "Holo",
      };
      const before = JSON.stringify(details);
      const target = canonicalizeIdentityApprovalTarget({
        category: "pokemon",
        itemDetails: details,
      });
      expect(target.conflicts).toEqual([]);
      expect(target.fields.cardType).toBe("ex");
      expect(target.fields.editionEra).toBeUndefined();
      expect(target.fields.edition).toBeUndefined();
      expect(JSON.stringify(details)).toBe(before);
      expect(
        canonicalizeIdentityApprovalTarget({
          category: "pokemon",
          itemDetails: target.fields,
        }).serialized
      ).toBe(target.serialized);
    }
  );
  it("does not hide a separately opposing GX mechanic", () => {
    const target = canonicalizeIdentityApprovalTarget({
      category: "pokemon",
      itemDetails: {
        cardName: "Mew GX",
        cardType: "GX",
        editionEra: "EX Series",
      },
    });
    expect(target.conflicts).toContain("conflicting cardType");
  });
  it.each(["EX Series Reverse Holo", "EX Series 1st Edition", "EX Series?"])(
    "preserves the genuine or mixed edition %s",
    editionEra => {
      expect(
        canonicalizeIdentityApprovalTarget({
          category: "pokemon",
          itemDetails: { cardName: "Mew Ex", editionEra },
        }).fields.editionEra
      ).toBe(editionEra.toLowerCase());
    }
  );
  it("never treats a Finish value EX Series as the approved Edition/Era mechanic", () => {
    const target = canonicalizeIdentityApprovalTarget({
      category: "pokemon",
      itemDetails: { cardName: "Mew Ex", finish: "EX Series" },
    });
    expect(target.fields.finish).toBe("ex series");
  });
});
