import { describe, expect, it } from "vitest";
import {
  buildVisualTargetMetadata,
  comicsSingleVisualScore,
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

  it.each([
    ["VHS tape", "VHS"],
    ["VHS cassette", "VHS"],
  ])("accepts the existing movie VHS format for %s", (alias, titleFormat) => {
    const target = buildVisualTargetMetadata({
      title: "The Fly",
      category: "movies",
      itemType: "single_movie",
      fullItemDetails: { title: "The Fly", format: "VHS" },
    });
    expect(moviesIndividualVisualScore({ title: `The Fly ${alias}` }, target).matched).toContain("format");
    expect(titleFormat).toBe("VHS");
  });

  it("does not treat a contrary DVD title as a VHS format match", () => {
    const target = buildVisualTargetMetadata({
      title: "The Fly",
      category: "movies",
      itemType: "single_movie",
      fullItemDetails: { title: "The Fly", format: "VHS" },
    });
    expect(moviesIndividualVisualScore({ title: "The Fly DVD" }, target).matched).not.toContain("format");
  });

  it.each([
    ["The Amazing Spider-Man", "ASM"],
    ["Justice League of America", "JLA"],
    ["Teenage Mutant Ninja Turtles", "TMNT"],
  ])("accepts the bounded comic-series alias %s", (canonical, alias) => {
    const target = buildVisualTargetMetadata({
      title: `${canonical} #1`,
      category: "comics",
      itemType: "single_comic",
      fullItemDetails: { comicTitle: canonical, issueNumber: "1" },
    });
    expect(comicsSingleVisualScore({ title: `${alias} #1` }, target).matched).toContain("comicTitle");
  });

  it("does not let a generic Spider-Man title match the specific ASM series alias", () => {
    const target = buildVisualTargetMetadata({
      title: "The Amazing Spider-Man #129",
      category: "comics",
      itemType: "single_comic",
      fullItemDetails: { comicTitle: "The Amazing Spider-Man", issueNumber: "129" },
    });
    expect(comicsSingleVisualScore({ title: "Spider-Man #129" }, target).matched).not.toContain("comicTitle");
  });

  it.each([
    ["Topps", "Topps"],
    ["Panini America", "Panini"],
    ["Don Russ", "Donruss"],
    ["ITG", "In the Game"],
  ])("accepts sports-card manufacturer alias %s", (alias, canonical) => {
    const target = buildVisualTargetMetadata({
      title: `1990 ${canonical} Player #1`,
      category: "sports_cards",
      itemType: "single_card",
      fullItemDetails: { player: "Player", year: "1990", manufacturer: canonical, cardNumber: "1" },
    });
    expect(sportsCardSingleVisualScore({ title: `1990 ${alias} Player #1` }, target).matched).toContain("manufacturerOrSet");
  });

  it("leaves the manufacturer score unknown when the title provides no manufacturer evidence", () => {
    const target = buildVisualTargetMetadata({
      title: "1990 Topps Player #1",
      category: "sports_cards",
      itemType: "single_card",
      fullItemDetails: { player: "Player", year: "1990", manufacturer: "Topps", cardNumber: "1" },
    });
    expect(sportsCardSingleVisualScore({ title: "1990 Player #1" }, target).matched).not.toContain("manufacturerOrSet");
  });

});
