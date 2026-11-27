import { describe, expect, it } from "vitest";
import {
  buildVisualTargetMetadata,
  moviesIndividualVisualScore,
  sportsCardSingleVisualScore,
} from "./testAiVisualSourceFilter";
import { videoGamePlatformComparable, videoGamePlatformFromTitle } from "../shared/testAiMetadataConflict";

describe("remaining category vocabulary aliases", () => {
  it.each([
    ["GCN", "gamecube"],
    ["NS", "switch"],
    ["GBC", "gbc"],
    ["NDS", "ds"],
    ["X360", "xbox_360"],
    ["XB1", "xbox_one"],
    ["PS Vita", "ps_vita"],
  ])("maps the video-game platform alias %s to %s", (alias, canonical) => {
    expect(videoGamePlatformComparable(alias)).toBe(canonical);
  });

  it("does not collapse regional platform relatives or unrelated short tokens", () => {
    expect(videoGamePlatformComparable("Famicom")).not.toBe("nes");
    expect(videoGamePlatformComparable("PC")).not.toBe("dreamcast");
    expect(videoGamePlatformComparable("DC")).toBe("dreamcast");
    expect(videoGamePlatformFromTitle("Final Fantasy VII (PS1)")).toBe("PlayStation");
  });

  it.each([
    ["BD", "bluray"],
    ["Blu-ray", "bluray"],
    ["LaserDisc", "laserdisc"],
    ["BetaMax", "betamax"],
    ["Super 8", "super8"],
  ])("accepts the movie format alias %s through the existing format score", (alias) => {
    const target = buildVisualTargetMetadata({
      title: "The Fly",
      category: "movies",
      itemType: "single_movie",
      fullItemDetails: { title: "The Fly", format: alias },
    });
    const result = moviesIndividualVisualScore({ title: `The Fly ${alias}` }, target);
    expect(result.matched).toContain("format");
  });

  it("accepts bounded sports-card manufacturer abbreviations without making player aliases global", () => {
    const target = buildVisualTargetMetadata({
      title: "1989 Upper Deck Ken Griffey Jr #1",
      category: "sports_cards",
      itemType: "single_card",
      fullItemDetails: {
        player: "Ken Griffey Jr.",
        year: "1989",
        manufacturer: "Upper Deck",
        cardNumber: "1",
      },
    });
    const result = sportsCardSingleVisualScore({ title: "1989 UD Ken Griffey Jr #1" }, target);
    expect(result.matched).toContain("manufacturerOrSet");
    expect(sportsCardSingleVisualScore({ title: "1989 UD Kobe Bryant #1" }, target).matched).not.toContain("player");
  });
});
