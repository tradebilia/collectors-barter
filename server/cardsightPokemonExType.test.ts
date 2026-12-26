import { describe, expect, it } from "vitest";
import {
  selectCardsightPokemonPartition,
  assessCardsightPokemonIdentity,
} from "./cardsightPokemonIdentity";
const card = {
  id: "synthetic-ex-type",
  name: "Mew ex",
  number: "232",
  releaseName: "Paldean Fates",
  releaseYear: "2024",
  attributes: ["pokemon-holo-rare"],
  fields: [
    { key: "LANGUAGE", value: "en" },
    { key: "SERIES", value: "Scarlet & Violet" },
    { key: "PRINTED_TOTAL", value: "91" },
    { key: "ARTIST", value: "USGMEN" },
    { key: "RELEASE_CODE", value: "PAF" },
  ],
  parallels: [{ id: "synthetic-reverse", name: "Reverse Holo" }],
};
const input = (patch: Record<string, unknown> = {}) => ({
  title: "2024 Mew ex 232 Paldean Fates CGC10",
  category: "pokemon",
  itemDetails: JSON.stringify({
    cardName: "Mew Ex",
    cardNumber: "232",
    cardType: "ex",
    year: "2024",
    setName: "Paldean Fates",
    language: "English",
    finish: "Holo",
    editionEra: "EX Series",
    ...patch,
  }),
});
describe("Owner-confirmed whole EX Series Edition/Era is an ex-type declaration", () => {
  it("retains the actual original EX Series while resolving the independently Holo base", () => {
    const value = input();
    const original = value.itemDetails;
    expect(assessCardsightPokemonIdentity(value, card).exactIdentity).toBe(
      true
    );
    expect(selectCardsightPokemonPartition(card, value).status).toBe("base");
    expect(value.itemDetails).toBe(original);
  });
  it.each([
    "EX Series 1st Edition",
    "EX Series Reverse Holo",
    "not EX Series",
    "EX Series?",
  ])("keeps mixed or uncertain Edition/Era %s unresolved", editionEra =>
    expect(
      selectCardsightPokemonPartition(card, input({ editionEra })).status
    ).toBe("review_required")
  );
  it("keeps a different independently declared GX mechanic restrictive", () =>
    expect(
      assessCardsightPokemonIdentity(input({ cardType: "GX" }), card)
        .exactIdentity
    ).toBe(false));
  it("does not turn a finish named EX Series into a mechanic", () =>
    expect(
      selectCardsightPokemonPartition(
        card,
        input({ editionEra: undefined, finish: "EX Series" })
      ).status
    ).toBe("review_required"));
  it.each(["1st Edition", "Shadowless", "Scarlet & Violet EX Series"])(
    "does not erase real or mixed edition declarations %s",
    editionEra =>
      expect(
        selectCardsightPokemonPartition(card, input({ editionEra })).status
      ).toBe("review_required")
  );
});
