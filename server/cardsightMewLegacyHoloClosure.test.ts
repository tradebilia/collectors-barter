import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupCardsightAi } from "./cardsightAi";

const target = {
  title: "2024 Mew ex 232 Paldean Fates",
  category: "pokemon",
  grade: "10",
  certificationCompany: "CGC Cards",
  itemDetails: JSON.stringify({
    cardName: "Mew Ex",
    cardType: "ex",
    cardNumber: "232",
    year: "2024",
    setName: "Paldean Fates",
    language: "English",
    finish: "Holo",
    editionEra: "EX Series",
  }),
};
const clean = {
  id: "synthetic-mew-legacy-holo",
  name: "Mew ex",
  number: "232",
  releaseName: "Paldean Fates",
  releaseYear: "2024",
  attributes: ["pokemon-ex"],
  fields: [
    { key: "SERIES", value: "Scarlet & Violet" },
    { key: "LANGUAGE", value: "en" },
    { key: "ARTIST", value: "USGMEN" },
    { key: "RELEASE_CODE", value: "PAF" },
    { key: "PRINTED_TOTAL", value: "91" },
    { key: "RARITY", value: "Special Illustration Rare" },
  ],
  parallels: [{ id: "synthetic-reverse", name: "Reverse Holo" }],
};
const changes: Array<[string, (card: any) => void]> = [
  [
    "opposing direct series",
    card => {
      card.series = "Sword & Shield";
    },
  ],
  [
    "missing artist plus Reverse Holo",
    card => {
      card.fields = card.fields.filter((f: any) => f.key !== "ARTIST");
      card.foil = "Reverse Holo";
    },
  ],
  [
    "malformed release code",
    card => {
      card.fields.find((f: any) => f.key === "RELEASE_CODE").value = ["PAF"];
    },
  ],
  [
    "missing artist plus malformed artwork",
    card => {
      card.fields = card.fields.filter((f: any) => f.key !== "ARTIST");
      card.artwork = { value: "Holo" };
    },
  ],
  [
    "opposing field mechanic",
    card => {
      card.fields.push({ key: "CARD_TYPE", value: "GX" });
    },
  ],
  [
    "malformed field mechanic",
    card => {
      card.fields.push({ key: "MECHANIC", value: ["ex"] });
    },
  ],
  [
    "missing independent language",
    card => {
      card.fields = card.fields.filter((f: any) => f.key !== "LANGUAGE");
    },
  ],
  [
    "missing independent printed total",
    card => {
      card.fields = card.fields.filter((f: any) => f.key !== "PRINTED_TOTAL");
    },
  ],
];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function lookup(card: any) {
  const before = JSON.stringify({ target, card });
  const requests: string[] = [];
  vi.stubEnv("CARDSIGHT_API_KEY", "synthetic-mew-legacy-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (value: string | URL | Request) => {
      const url = new URL(String(value));
      expect(url.origin).toBe("https://api.cardsight.ai");
      requests.push(url.pathname);
      if (url.pathname === "/v1/catalog/cards")
        return Response.json({ cards: [card], total_count: 1 });
      if (url.pathname === `/v1/catalog/cards/${clean.id}`)
        return Response.json(card);
      if (url.pathname.startsWith("/v1/marketplace/"))
        return Response.json({ graded: [], raw: { records: [] } });
      if (url.pathname.startsWith("/v1/pricing/"))
        return Response.json({ graded: [], raw: { records: [] } });
      if (url.pathname.startsWith("/v1/population/")) return Response.json({});
      throw Error("Unconfigured synthetic HTTP");
    })
  );
  const result = await lookupCardsightAi(target);
  expect(JSON.stringify({ target, card })).toBe(before);
  return { result, requests };
}
describe("Exact Mew negative catalog originals are never rescued by a legacy Holo label", () => {
  it("retains the clean exact Mew native acquisition control", async () => {
    const { result } = await lookup(structuredClone(clean));
    expect(result.status).toBe("success");
    expect(result.parallel?.status).toBe("base");
    expect(result.diagnostics?.marketDataStatus).toBe("requested");
  });
  for (const holo of ["attribute", "rarity"])
    it.each(changes)(
      `holds %s with misleading legacy ${holo} evidence before all market calls`,
      async (_name, change) => {
        const card: any = structuredClone(clean);
        change(card);
        if (holo === "attribute") card.attributes.push("pokemon-holo-rare");
        else
          card.fields.find((f: any) => f.key === "RARITY").value = "Holo Rare";
        const { result, requests } = await lookup(card);
        expect(result.status).toBe("review_required");
        expect(result.diagnostics?.marketDataStatus).toBe("not_requested");
        expect(requests.every(path => path.startsWith("/v1/catalog/"))).toBe(
          true
        );
        expect(result.sales).toEqual([]);
        expect(result.activeListings).toEqual([]);
      }
    );
});

describe("Exact provider parallels retain priority without hiding negative catalog siblings", () => {
  it("uses a unique explicit Holo parallel without borrowing a missing artist", async () => {
    const card: any = structuredClone(clean);
    card.fields = card.fields.filter((f: any) => f.key !== "ARTIST");
    card.parallels.push({ id: "synthetic-exact-holo", name: "Holo" });
    const { result } = await lookup(card);
    expect(result.status).toBe("success");
    expect(result.parallel).toMatchObject({
      id: "synthetic-exact-holo",
      status: "exact",
    });
  });
  it.each(["series", "CARD_TYPE"])(
    "preserves opposing %s in an otherwise sparse same-ID catalog row",
    async field => {
      const card: any = structuredClone(clean);
      const sibling: any = {
        id: clean.id,
        name: "Mew ex",
        number: "232",
        releaseName: "Paldean Fates",
        releaseYear: "2024",
      };
      if (field === "series") sibling.series = "Sword & Shield";
      else sibling.fields = [{ key: "CARD_TYPE", value: "GX" }];
      vi.stubEnv("CARDSIGHT_API_KEY", "synthetic-mew-legacy-key");
      const paths: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (value: string | URL | Request) => {
          const url = new URL(String(value));
          paths.push(url.pathname);
          if (url.pathname === "/v1/catalog/cards")
            return Response.json({ cards: [card, sibling], total_count: 2 });
          throw Error(
            "Opposed same-ID catalog facts must hold before detail and market"
          );
        })
      );
      const result = await lookupCardsightAi(target);
      expect(result.status).toBe("review_required");
      expect(result.diagnostics?.marketDataStatus).toBe("not_requested");
      expect(paths).toEqual(["/v1/catalog/cards"]);
    }
  );
});
