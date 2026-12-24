import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Replace only external boundaries. Production query, identity, router, sales
// projection and reference normalization are deliberately exercised unchanged.
const offline = vi.hoisted(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("JWT_SECRET", "synthetic-first-character-signing-key-not-a-secret");
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("TRADEBILIA_OPENAI_API_KEY", "");
  vi.stubEnv("BUILT_IN_FORGE_API_KEY", "");
  vi.stubEnv("MANUS_API_KEY", "");
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", "offline-first-character-key");
  return {
    fetch: vi.fn(),
    denied: [] as string[],
    db: vi.fn(() => { throw new Error("First-character fixtures forbid database access"); }),
    model: vi.fn(() => { throw new Error("First-character fixtures forbid model calls"); }),
  };
});
vi.mock("./db", () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock("./_core/llm", () => ({ invokeLLM: offline.model }));

import { testAIRouter } from "./testAIRouter";
import {
  POKEMON_PRICE_TRACKER_QUERY_VERSION,
  pokemonPriceTrackerReferenceFields,
} from "../shared/testAiPokemonPriceTracker";
import { normalizeTestAiEvidence } from "../shared/testAiEvidenceNormalization";

type Row = Record<string, any>;
const ORIGIN = "https://www.pokemonpricetracker.com";
const API_KEY = "offline-first-character-key";
const FULL_NAME = "Magikarp & Wailord";
const CATALOG_NAME = "Magikarp & Wailord GX (Full Art)";
const TARGET = {
  title: "2019 Magikarp & Wailord GX Full Art 161/181 English PSA 10",
  category: "pokemon",
  lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
  grade: "10",
  condition: "mint",
  certificationCompany: "PSA",
  itemType: "single_card",
  itemDetails: JSON.stringify({
    cardName: FULL_NAME,
    cardNumber: "161",
    cardType: "GX",
    finish: "Full Art",
    editionEra: "Sun & Moon",
    language: "English",
    setName: "Team Up",
    year: "2019",
    isGraded: "yes",
    quantity: "1",
  }),
  imageUrl: "https://controlled.example.test/magikarp-wailord-front.png",
  visualProvider: "openai" as const,
};
// Synthetic provider facts, not real prices or a copied inventory identity.
const CANDIDATE: Row = {
  tcgPlayerId: 123456,
  name: CATALOG_NAME,
  cardNumber: "161/181",
  setId: 1,
  setName: "Team Up",
  language: "English",
  year: "2019",
  cardType: "GX",
  finish: "Full Art",
};
const PSA10 = {
  count: 12,
  averagePrice: 250,
  medianPrice: 240,
  minPrice: 200,
  maxPrice: 300,
};
const DETAIL: Row = {
  ...CANDIDATE,
  ebay: { salesByGrade: { psa10: PSA10 } },
};
const SET = {
  tcgPlayerNumericId: 1,
  name: "Team Up",
  series: "Sun & Moon",
  releaseDate: "2019-02-01T00:00:00.000Z",
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: Row[], extra: Row = {}) => ({
  data,
  metadata: { count: data.length, total: data.length, limit: 3, offset: 0, hasMore: false, language: "english", ...extra },
});
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: "admin" } as any,
  req: { headers: {} } as any,
  res: {} as any,
});
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function flight() {
  const props = {
    pokemonCards: [{
      id: "123456", name: CATALOG_NAME, number: "161/181",
      set: { id: "1", name: "Team Up" }, language: "english", year: "2019",
    }],
    searchName: "Magikarp 161", language: "english", currentPage: 1, totalPages: 1,
  };
  return `<html><script>self.__next_f.push(${JSON.stringify([1, `2:["$","$L2d",null,${JSON.stringify(props)}]\n`])})</script></html>`;
}

let primary: Row, fallback: Row, detail: Row;
let requests: Array<{ path: string; params: Record<string, string> }>;
beforeEach(() => {
  vi.clearAllMocks();
  offline.denied.length = 0;
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", API_KEY);
  vi.stubEnv("DATABASE_URL", "");
  primary = catalog([wire(CANDIDATE)]);
  fallback = catalog([]);
  detail = { data: wire(DETAIL), metadata: { language: "english", hasMore: false } };
  requests = [];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === "object" && "url" in input ? input.url : String(input);
    try {
      const url = new URL(href);
      const params = Object.fromEntries(url.searchParams);
      const request = typeof input === "object" && "url" in input ? input : undefined;
      expect(url.origin).toBe(ORIGIN);
      expect(url.username).toBe("");
      expect(url.password).toBe("");
      expect(url.hash).toBe("");
      expect(init?.method ?? request?.method ?? "GET").toBe("GET");
      expect(init?.body ?? null).toBeNull();
      requests.push({ path: url.pathname, params });
      const headers = new Headers(init?.headers ?? request?.headers);
      if (url.pathname.startsWith("/api/")) {
        expect(headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
        expect(headers.get("Accept")).toBe("application/json");
      }
      if (url.pathname === "/api/v2/cards") {
        // Capture query bytes for route-level assertions below rather than
        // letting a mock decide whether the real query builder is correct.
        expect(params.language).toBe("english");
        expect(params.limit).toBe("3");
        expect(params.search).toBeTruthy();
        expect(Object.keys(params).sort()).toEqual(params.set
          ? ["language", "limit", "search", "set"] : ["language", "limit", "search"]);
        if (params.set) { expect(params.set).toBe("Team Up"); return json(fallback); }
        return json(primary);
      }
      if (url.pathname === "/pokemon-prices") {
        expect(Object.keys(params)).toEqual(["name"]);
        expect(headers.get("Authorization")).toBeNull();
        expect(headers.get("Accept")).toBe("text/html");
        expect(init?.redirect).toBe("error");
        return new Response(flight(), { headers: { "Content-Type": "text/html" } });
      }
      if (url.pathname === "/api/v2/sets") {
        expect(params).toEqual({ search: "Team Up", language: "english", limit: "3" });
        return json(catalog([SET]));
      }
      if (url.pathname === "/api/v2/cards/123456") {
        expect(params).toEqual({ language: "english", includeHistory: "true", includeEbay: "true", includeCardmarket: "true", days: "365" });
        return json(detail);
      }
      if (url.pathname === "/api/v2/population") {
        expect(params).toEqual({ tcgPlayerId: "123456", language: "english", limit: "1" });
        return json({ error: "Forbidden", message: "Synthetic plan-gated population" }, 403);
      }
      throw new Error("Unconfigured HTTP request; live HTTP forbidden");
    } catch (error) {
      offline.denied.push(`${href}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  });
  vi.stubGlobal("fetch", offline.fetch);
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

async function lookup(): Promise<Row> {
  const original = wire(TARGET);
  const result = await caller().getPokemonPriceTrackerData(TARGET);
  const packet = wire(result);
  expect(packet).toEqual(result);
  expect(TARGET).toEqual(original);
  expect(packet.request.lookupVersion).toBe(POKEMON_PRICE_TRACKER_QUERY_VERSION);
  expect(packet.request.identity).toMatchObject({ cardName: FULL_NAME, cardNumber: "161", setName: "Team Up", language: "english" });
  referenceOnly(packet);
  return packet;
}
function referenceOnly(packet: Row) {
  expect(packet.sales).toEqual([]);
  expect(packet.context).toEqual([]);
  expect(packet.valuationWindow).toMatchObject({ days: 365, returned: 0, recent: 0, historical: 0 });
  const forbidden = new Set([
    "visualFilter", "identityApproval", "canonicalObservation", "canonicalObservationToken",
    "provenanceToken", "visualEvidence", "visualExecution", "visualDecision", "finalVisualDecision",
    "currentMarketContextAdmission", "listings", "activeListings", "marketContext",
  ]);
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      expect(forbidden.has(key), `No fabricated sales/signing authority: ${key}`).toBe(false);
      visit(child);
    }
  };
  visit(packet);
  expect(JSON.stringify(packet)).not.toContain(API_KEY);
  const summary = normalizeTestAiEvidence(TARGET, [{
    id: "pokemon_price_tracker", label: "Pokémon Price Tracker", kind: "reference", role: "reference_context",
    status: packet.status === "review_required" ? "partial" : packet.status,
    fields: pokemonPriceTrackerReferenceFields(packet),
  }]);
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency).toMatchObject({ completedSaleCount: 0, askingListingCount: 0, historicalRecordCount: 0 });
  expect(summary.sourceDecisions?.every(source => source.completed === 0 && source.accepted === 0
    && source.currentValue === 0 && source.historicalTrend === 0 && source.acceptedPrices.length === 0
    && source.analyzerRecords.length === 0 && source.treatment !== "valuation_guide")).toBe(true);
}
function successful(packet: Row) {
  expect(packet.status, packet.messages?.join(" ")).toBe("success");
  expect(packet.selected).toMatchObject({ exactIdentity: true, card: { name: CATALOG_NAME, cardNumber: "161/181", setName: "Team Up" } });
  expect(String(packet.selected.card.tcgPlayerId)).toBe("123456");
  expect(packet.detail).toEqual(DETAIL);
  expect(packet.detail.ebay).not.toHaveProperty("soldListings");
  expect(packet.gradeReference).toMatchObject({ key: "psa10", label: "PSA 10", status: "available", summary: PSA10,
    soldListings: [], individualListingsStatus: "not_returned" });
  expect(packet.valuationWindow.status).toBe("individual_listings_not_returned");
  expect(packet.population.status).toBe("unavailable_for_plan");
  expect(pokemonPriceTrackerReferenceFields(packet)).toMatchObject({ cardName: CATALOG_NAME, cardNumber: "161/181", set: "Team Up" });
}
const paths = () => requests.map(request => request.path);
function firstCharacterQuery(packet: Row) {
  expect(packet.request.query).toBe("Magikarp 161");
  expect(packet.request.identity.searchCardName).toBe("Magikarp");
  expect(requests[0]).toEqual({ path: "/api/v2/cards", params: { search: "Magikarp 161", language: "english", limit: "3" } });
}

describe("first-character Pokémon Price Tracker discovery through the actual protected route", () => {
  it("finds the full pair from the primary Magikarp 161 query without weakening exact identity or financial safeguards", async () => {
    const packet = await lookup();
    firstCharacterQuery(packet);
    successful(packet);
    expect(packet.selected.card).toEqual(CANDIDATE);
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards/123456", "/api/v2/population"]);
  });

  it("preserves an originally supplied complete card-number fraction in discovery and identity", async () => {
    const target = { ...TARGET, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), cardNumber: "161/181" }) };
    const original = wire(target), packet = wire(await caller().getPokemonPriceTrackerData(target));
    expect(target).toEqual(original);
    expect(packet.request.query).toBe("Magikarp 161/181");
    expect(packet.request.identity).toMatchObject({ cardName: FULL_NAME, cardNumber: "161/181", searchCardName: "Magikarp" });
    expect(requests[0].params.search).toBe("Magikarp 161/181");
    successful(packet);
    referenceOnly(packet);
  });

  it("uses Magikarp with Team Up after a complete-empty primary and still selects only the full pair", async () => {
    primary = catalog([]);
    fallback = catalog([wire(CANDIDATE)]);
    const packet = await lookup();
    firstCharacterQuery(packet);
    expect(requests[1]).toEqual({ path: "/api/v2/cards", params: { search: "Magikarp", language: "english", limit: "3", set: "Team Up" } });
    successful(packet);
    expect(packet.raw.search).toEqual({ primary, fallback });
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards", "/api/v2/cards/123456", "/api/v2/population"]);
  });

  it("resolves an explicitly truncated API population using a complete Magikarp 161-bound public full pair and independent Team Up set/detail facts", async () => {
    primary = catalog([], { total: 4, hasMore: true });
    const packet = await lookup();
    firstCharacterQuery(packet);
    expect(requests[1]).toEqual({ path: "/api/v2/cards", params: { search: "Magikarp", language: "english", limit: "3", set: "Team Up" } });
    expect(requests[2]).toEqual({ path: "/pokemon-prices", params: { name: "Magikarp 161" } });
    successful(packet);
    expect(packet.discovery).toMatchObject({ complete: true, apiPopulationIncomplete: true,
      publicSearch: { complete: true, error: null, raw: { searchName: "Magikarp 161", currentPage: 1, totalPages: 1 } },
      setResolution: [{ setId: "1", setName: "Team Up", status: 200, error: null, raw: { data: [SET] } }] });
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards", "/pokemon-prices", "/api/v2/sets", "/api/v2/cards/123456", "/api/v2/population"]);
  });

  it.each([
    ["a first-character-only card", "Magikarp GX (Full Art)"],
    ["a pair with the wrong second character", "Magikarp & Gyarados GX (Full Art)"],
  ])("does not admit %s as the original full-pair target or invent a guide", async (_label, name) => {
    primary = catalog([{ ...wire(CANDIDATE), name }]);
    const packet = await lookup();
    firstCharacterQuery(packet);
    expect(packet.status).not.toBe("success");
    expect(packet.selected).toBeNull();
    expect(packet.detail).toBeNull();
    expect(packet.candidates).toContainEqual(expect.objectContaining({ card: expect.objectContaining({ name }), exactIdentity: false,
      failingDimensions: expect.arrayContaining(["cardName"]) }));
    expect(packet.gradeReference?.status).not.toBe("available");
    expect(pokemonPriceTrackerReferenceFields(packet)).toEqual({});
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards"]);
  });

  it("holds a selected full pair when independent detail omits Wailord instead of borrowing the selected identity or PSA10 guide", async () => {
    detail.data.name = "Magikarp GX (Full Art)";
    const packet = await lookup();
    expect(packet.selected).toMatchObject({ exactIdentity: true, card: { name: CATALOG_NAME } });
    expect(packet.status).toBe("partial");
    expect(packet.detail).toBeNull();
    expect(packet.raw.detail.data.name).toBe("Magikarp GX (Full Art)");
    expect(packet.raw.detail.data.ebay.salesByGrade.psa10).toEqual(PSA10);
    expect(packet.gradeReference).toMatchObject({ status: "not_returned", summary: null, soldListings: [] });
    expect(packet.messages.join(" ")).toContain("cardName");
    expect(packet.valuationWindow.status).toBe("catalog_unavailable");
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards/123456", "/api/v2/population"]);
  });
});
