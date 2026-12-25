// @vitest-environment jsdom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpLink } from "@trpc/client";
import superjson from "superjson";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only external fetch/model/database boundaries are replaced. The protected route,
// source-local identity/detail adapters, React hooks and display/normalization stay real.
const offline = vi.hoisted(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("JWT_SECRET", "offline-base-route-signing-key-not-a-secret");
  for (const key of ["OPENAI_API_KEY", "TRADEBILIA_OPENAI_API_KEY", "BUILT_IN_FORGE_API_KEY", "MANUS_API_KEY"])
    vi.stubEnv(key, "");
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", "offline-base-route-api-key");
  return {
    fetch: vi.fn(), summary: vi.fn(), denied: [] as string[],
    db: vi.fn(() => { throw new Error("Base-type fixtures forbid database access"); }),
    model: vi.fn(() => { throw new Error("Base-type fixtures forbid model calls"); }),
  };
});
vi.mock("./db", () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock("./_core/llm", () => ({ invokeLLM: offline.model }));
import { testAIRouter } from "./testAIRouter";
import { DataColumn } from "../client/src/pages/TestAI";
import { trpc } from "../client/src/lib/trpc";
import { POKEMON_PRICE_TRACKER_QUERY_VERSION, pokemonPriceTrackerReferenceFields } from "../shared/testAiPokemonPriceTracker";
import { normalizeTestAiEvidence, type NormalizedEvidenceSummary } from "../shared/testAiEvidenceNormalization";

type Row = Record<string, any>;
type Side = "left" | "right";
const ORIGIN = "https://www.pokemonpricetracker.com";
const API_KEY = "offline-base-route-api-key";
// Original owner identity facts only: no member identifier, photo or certification number.
const TARGET = {
  title: "2011 Pokemon Call of Legends Shiny Rayquaza Holo #SL10 BGS 7",
  category: "pokemon", lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
  grade: "7", condition: "mint", certificationCompany: "BGS", itemType: "single_card",
  itemDetails: JSON.stringify({
    cardName: "Rayquaza", cardNumber: "SL10", cardType: "Regular", editionEra: "Other",
    finish: "Holo", language: "English", setName: "Call of Legends", year: "2011",
    isGraded: "yes", quantity: "1",
  }),
};
// Compact actual provider shape; only public catalog identity is real. Mongo IDs,
// aggregate amounts/counts and metadata are synthetic, with no individual sales.
const CARD: Row = {
  id: "000000000000000000088629", tcgPlayerId: 88629, setId: 1415,
  setName: "Call of Legends", name: "Rayquaza (Shiny)", cardNumber: "SL10",
  totalSetNumber: null, cardType: "Pokemon", stage: "Basic",
  prices: { primaryPrinting: "Holofoil", market: 123, low: 100 },
  printingsAvailable: ["Holofoil"], dataCompleteness: "complete",
};
const BGS7 = { count: 6, averagePrice: 320, medianPrice: 310, minPrice: 280, maxPrice: 360 };
const OTHER = { count: 9, averagePrice: 999, medianPrice: 990, minPrice: 900, maxPrice: 1100 };
const DETAIL: Row = { ...CARD, ebay: { salesByGrade: { bgs7: BGS7, psa7: OTHER, bgs8: OTHER, bgs7_5: OTHER } } };
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: Row[]) => ({ data, metadata: {
  total: data.length, count: data.length, limit: 3, offset: 0, hasMore: false, language: "english",
} });
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: "admin" } as any, req: { headers: {} } as any, res: {} as any,
});
function targetWith(details: Row, top: Row = {}) {
  return { ...TARGET, ...top, itemDetails: JSON.stringify({ ...JSON.parse(TARGET.itemDetails), ...details }) };
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json", "x-api-calls-consumed": "1",
  } });
}
let primary: Row, fallback: Row, detail: Row, activeTarget: typeof TARGET;
let root: Root | undefined, container: HTMLDivElement | undefined, client: QueryClient | undefined;
let rpcAudits: Row[];
const urls = () => offline.fetch.mock.calls.map(([input]) =>
  typeof input === "object" && "url" in input ? input.url : String(input));
const paths = () => urls().map(href => new URL(href).pathname);

beforeEach(() => {
  vi.clearAllMocks(); offline.denied.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("TRADEBILIA_STAGING_MODE", "0");
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", API_KEY); vi.stubEnv("DATABASE_URL", "");
  activeTarget = wire(TARGET); primary = catalog([wire(CARD)]); fallback = catalog([]);
  detail = { data: wire(DETAIL), metadata: { language: "english", count: 1, total: 1, hasMore: false } };
  rpcAudits = [];
  offline.fetch.mockImplementation(async (input: string | URL | Request, init: RequestInit = {}) => {
    const href = typeof input === "object" && "url" in input ? input.url : String(input);
    try {
      const url = new URL(href), params = Object.fromEntries(url.searchParams);
      expect(url.origin).toBe(ORIGIN); expect(url.hash).toBe("");
      expect(url.username).toBe(""); expect(url.password).toBe("");
      expect(init.method ?? "GET").toBe("GET"); expect(init.body ?? null).toBeNull();
      const headers = new Headers(init.headers);
      expect(headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
      expect(headers.get("Accept")).toBe("application/json");
      const targetDetails = JSON.parse(activeTarget.itemDetails);
      if (url.pathname === "/api/v2/cards") {
        if (params.set) {
          expect(params).toEqual({ search: targetDetails.cardName, language: "english", limit: "3", set: targetDetails.setName });
          return json(fallback);
        }
        expect(params).toEqual({ search: `${targetDetails.cardName} ${targetDetails.cardNumber}`, language: "english", limit: "3" });
        return json(primary);
      }
      if (url.pathname === "/api/v2/cards/88629") {
        expect(params).toEqual({ language: "english", includeHistory: "true", includeEbay: "true", includeCardmarket: "true", days: "365" });
        return json(detail);
      }
      if (url.pathname === "/api/v2/population") {
        expect(params).toEqual({ tcgPlayerId: "88629", language: "english", limit: "1" });
        return json({ error: "Forbidden", message: "Synthetic plan-gated population" }, 403);
      }
      throw new Error(`Unconfigured fetch; live HTTP/browser/discovery forbidden: ${href}`);
    } catch (error) {
      offline.denied.push(error instanceof Error ? error.message : String(error)); throw error;
    }
  });
  vi.stubGlobal("fetch", offline.fetch);
});
afterEach(async () => {
  try {
    if (root) await act(async () => root!.unmount());
    client?.clear(); container?.remove();
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled(); expect(offline.model).not.toHaveBeenCalled();
  } finally {
    root = undefined; container = undefined; client = undefined;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});

function noAuthority(packet: Row, target = activeTarget) {
  expect(packet.sales).toEqual([]); expect(packet.context).toEqual([]);
  expect(packet.valuationWindow).toMatchObject({ days: 365, returned: 0, recent: 0, historical: 0, held: 0 });
  const forbidden = new Set(["visualFilter", "identityApproval", "canonicalObservation", "canonicalObservationToken",
    "provenanceToken", "visualEvidence", "visualExecution", "visualDecision", "finalVisualDecision",
    "currentMarketContextAdmission", "listings", "activeListings", "marketContext"]);
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      expect(forbidden.has(key), `No sale/signing authority: ${key}`).toBe(false); visit(child);
    }
  };
  visit(packet); expect(JSON.stringify(packet)).not.toContain(API_KEY);
  const summary = normalizeTestAiEvidence(target, [{
    id: "pokemon_price_tracker", label: "Pokémon Price Tracker", kind: "reference", role: "reference_context",
    status: packet.status === "review_required" ? "partial" : packet.status,
    fields: pokemonPriceTrackerReferenceFields(packet),
  }]);
  zeroSummary(summary);
}
function zeroSummary(summary: NormalizedEvidenceSummary) {
  expect(summary.guideAnchors).toEqual([]);
  expect(summary.evidenceSufficiency).toMatchObject({ completedSaleCount: 0, askingListingCount: 0, historicalRecordCount: 0 });
  expect(summary.sourceDecisions?.every(source => source.completed === 0 && source.accepted === 0
    && source.currentValue === 0 && source.historicalTrend === 0 && source.acceptedPrices.length === 0
    && source.analyzerRecords.length === 0 && source.treatment !== "valuation_guide")).toBe(true);
}
async function lookup(target = activeTarget): Promise<Row> {
  activeTarget = target;
  const before = wire(target), beforePrimary = wire(primary), beforeDetail = wire(detail);
  const result = await caller().getPokemonPriceTrackerData(target), packet: Row = wire(result);
  expect(packet).toEqual(result); expect(target).toEqual(before);
  expect(primary).toEqual(beforePrimary); expect(detail).toEqual(beforeDetail); expect(TARGET).toEqual(wire(TARGET));
  expect(packet.request).toMatchObject({ lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
    candidateLimit: 3, query: `${JSON.parse(target.itemDetails).cardName} ${JSON.parse(target.itemDetails).cardNumber}` });
  noAuthority(packet, target); return packet;
}
function success(packet: Row) {
  expect(packet.status, packet.messages?.join(" ")).toBe("success");
  expect(packet.selected).toMatchObject({ exactIdentity: true, card: primary.data[0] });
  expect(String(packet.selected.card.tcgPlayerId)).toBe("88629");
  expect(packet.detail).toEqual(detail.data); expect(packet.raw.search).toEqual(primary);
  expect(packet.raw.detail).toEqual(detail);
  expect(packet.gradeReference).toMatchObject({ key: "bgs7", label: "BGS 7", status: "available",
    summary: BGS7, soldListings: [], individualListingsStatus: "not_returned" });
  expect(packet.population).toMatchObject({ status: "unavailable_for_plan", data: null });
  expect(packet.valuationWindow.status).toBe("individual_listings_not_returned");
  expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards/88629", "/api/v2/population"]);
  expect(packet.discovery).toMatchObject({ complete: true, apiPopulationIncomplete: false, publicSearch: null, setResolution: [] });
}
function heldCatalog(packet: Row, dimension: string) {
  expect(packet.status).toBe("review_required"); expect(packet.selected).toBeNull(); expect(packet.detail).toBeNull();
  expect(packet.candidates.some((candidate: Row) => candidate.failingDimensions.includes(dimension))).toBe(true);
  expect(packet.gradeReference?.status).not.toBe("available");
  expect(packet.population.status).toBe("not_checked"); expect(pokemonPriceTrackerReferenceFields(packet)).toEqual({});
  expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards"]);
}
function heldDetail(packet: Row, dimension: string) {
  expect(packet.status).toBe("partial"); expect(packet.selected.exactIdentity).toBe(true);
  expect(packet.detail).toBeNull(); expect(packet.raw.detail).toEqual(detail);
  expect(packet.gradeReference).toMatchObject({ key: "bgs7", status: "not_returned", summary: null, soldListings: [] });
  expect(packet.messages.join(" ")).toContain(dimension);
  expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards/88629", "/api/v2/population"]);
}
function resetExchanges() { offline.fetch.mockClear(); }
// Explicit-Regular catalog is a control, not a rewrite of the actual generic fixture.
function regularCatalogControl() { primary = catalog([{ ...wire(CARD), cardType: "Regular" }]); }
function regularDetailControl() { detail.data = { ...wire(DETAIL), cardType: "Regular" }; }

async function renderPacket(packet: Row, side: Side) {
  if (!container) {
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  }
  // Real tRPC/React hooks over an offline HTTP fetch boundary. Only the deterministic
  // empty-evidence audit is allowed; no client RPC provider or display helper is mocked.
  const rpcClient = trpc.createClient({ links: [httpLink({
    url: "https://offline.example.test/api/trpc", transformer: superjson,
    fetch: async (input, init) => {
      try {
        const url = new URL(String(input));
        expect(url.origin).toBe("https://offline.example.test");
        expect(url.pathname).toBe("/api/trpc/testAI.auditItemValuation"); expect(init?.method).toBe("POST");
        const auditInput = superjson.deserialize(JSON.parse(String(init?.body))) as Row;
        expect(auditInput.sales).toEqual([]); expect(auditInput.evidenceSummary.guideAnchors).toEqual([]);
        const audit = wire(await caller().auditItemValuation(auditInput as any)); rpcAudits.push(audit);
        return json({ result: { data: superjson.serialize(audit) } });
      } catch (error) {
        offline.denied.push(error instanceof Error ? error.message : String(error)); throw error;
      }
    },
  })] });
  await act(async () => root!.render(createElement(trpc.Provider, { client: rpcClient, queryClient: client! } as any,
    createElement(QueryClientProvider, { client: client! }, createElement(DataColumn, {
      item: activeTarget, searchItem: activeTarget, side, visualProvider: "openai",
      enabledSources: new Set(["pokemon_price_tracker"]), pokemonPriceTrackerData: packet,
      pokemonPriceTrackerLoading: false, onEvidenceSummary: offline.summary,
    } as any)))));
}
const mainGuide = () => container?.querySelector('[aria-label="Guide Reference"]')
  ?.querySelector('[aria-label="Pokémon Price Tracker guide reference"]');
function metric(label: string) {
  return Array.from(mainGuide()?.querySelectorAll("dt") ?? []).find(term => term.textContent === label)
    ?.nextElementSibling?.textContent;
}
function zeroUi() {
  zeroSummary(offline.summary.mock.calls.at(-1)![0]);
  const prices = container?.querySelector('[aria-label="Prices from items used in valuation"]');
  expect(prices?.textContent).toContain("0 candidates");
  expect(prices?.textContent?.match(/Not available/g)).toHaveLength(3);
  for (const amount of ["$320.00", "$310.00", "$280.00", "$360.00", "$999.00"])
    expect(prices?.textContent).not.toContain(amount);
  expect(container?.querySelector("[data-final-decision-code]")).toBeNull();
}

describe("Regular/base Pokémon class through the real protected route and real Item A/B", () => {
  it.each(["left", "right"] as const)("renders the actual generic Pokemon SL10 BGS7 guide on %s without valuation authority or fallback", async side => {
    const before = wire(TARGET), packet = await lookup(); success(packet);
    expect(packet.request.identity).toMatchObject({ cardName: "Rayquaza", cardNumber: "SL10", setName: "Call of Legends", language: "english" });
    expect(JSON.parse(activeTarget.itemDetails)).toMatchObject({ cardType: "Regular", editionEra: "Other", finish: "Holo", year: "2011" });
    expect(packet.selected.card.cardType).toBe("Pokemon"); expect(packet.detail.cardType).toBe("Pokemon");
    expect(packet.raw.detail.data).not.toHaveProperty("mechanic"); expect(packet.raw.detail.data).not.toHaveProperty("language");
    expect(packet.raw.detail.metadata.language).toBe("english"); expect(packet.raw.detail.data.stage).toBe("Basic");
    const fields = pokemonPriceTrackerReferenceFields(packet);
    expect(fields).toEqual({ cardName: "Rayquaza (Shiny)", cardNumber: "SL10", set: "Call of Legends", finish: "Holofoil" });
    for (const key of ["cardType", "mechanic", "guideValue", "variant", "grade", "price"]) expect(fields).not.toHaveProperty(key);
    await renderPacket(packet, side);
    expect(mainGuide()).not.toBeNull(); expect(mainGuide()?.textContent).toContain("BGS 7");
    expect(metric("Tracked sales (provider count) — lifetime")).toBe("6");
    expect(metric("Average USD")).toBe("$320.00"); expect(metric("Median USD")).toBe("$310.00");
    expect(metric("Range USD")).toBe("$280.00 – $360.00");
    for (const text of ["not a rolling 365-day summary", "do not enter Tradebilia valuation", "Business-plan-only", "This does not mean zero sales"])
      expect(mainGuide()?.textContent).toContain(text);
    expect(mainGuide()?.textContent).not.toContain("$999.00"); expect(mainGuide()?.textContent).not.toContain("$123.00");
    expect(container?.querySelector(`[aria-label="Item ${side === "left" ? "A" : "B"} evidence review"]`)).not.toBeNull();
    zeroUi();
    if (side === "left") {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 420)); });
      expect(rpcAudits).toHaveLength(1);
      expect(rpcAudits[0].snapshot.profile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0,
        valuationBasis: "insufficient_evidence", comparables: [] }); zeroUi();
    }
    expect(TARGET).toEqual(before);
    expect(paths()).toEqual(["/api/v2/cards", "/api/v2/cards/88629", "/api/v2/population"]);
  });

  it("independently accepts actual-shape generic Pokemon detail for an explicit-Regular catalog without altering the detail", async () => {
    regularCatalogControl(); const packet = await lookup(); success(packet);
    expect(packet.selected.card.cardType).toBe("Regular"); expect(packet.detail.cardType).toBe("Pokemon");
    expect(packet.detail).not.toHaveProperty("mechanic"); expect(packet.detail).not.toHaveProperty("language");
  });

  it("validates real Item A/B guide rendering and empty-evidence audit using a separate explicit-Regular positive control", async () => {
    regularCatalogControl(); regularDetailControl();
    const packet = await lookup(); success(packet);
    for (const side of ["right", "left"] as const) {
      await renderPacket(packet, side);
      expect(mainGuide()).not.toBeNull(); expect(mainGuide()?.textContent).toContain("BGS 7");
      expect(metric("Tracked sales (provider count) — lifetime")).toBe("6");
      expect(metric("Average USD")).toBe("$320.00"); expect(metric("Median USD")).toBe("$310.00");
      expect(metric("Range USD")).toBe("$280.00 – $360.00"); zeroUi();
    }
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 420)); });
    expect(rpcAudits).toHaveLength(1);
    expect(rpcAudits[0].snapshot.profile).toMatchObject({ primaryValue: null, authoritativeSaleCount: 0,
      valuationBasis: "insufficient_evidence", comparables: [] }); zeroUi();
  });

  it("does not infer base from a missing, unknown or non-Pokemon catalog class despite compatible complete names and Basic stage", async () => {
    for (const value of [undefined, "Unknown", "Trainer"]) {
      resetExchanges(); primary = catalog([wire(CARD)]);
      if (value === undefined) delete primary.data[0].cardType; else primary.data[0].cardType = value;
      const packet = await lookup(); heldCatalog(packet, "mechanic");
      expect(packet.raw.search.primary).toEqual(primary);
    }
  });

  it("retains named V/GX/ex mechanics alongside generic Pokemon class, never downgrading them to Regular", async () => {
    for (const mechanic of ["V", "GX", "ex"]) {
      resetExchanges(); primary = catalog([{ ...wire(CARD), name: `Rayquaza ${mechanic} (Shiny)` }]);
      heldCatalog(await lookup(TARGET), "mechanic");
      resetExchanges(); detail.data = { ...wire(DETAIL), name: primary.data[0].name };
      const enhanced = targetWith({ cardType: mechanic }, {
        title: `2011 Pokemon Call of Legends Shiny Rayquaza ${mechanic} Holo #SL10 BGS 7`,
      });
      const packet = await lookup(enhanced); success(packet);
      expect(packet.detail.cardType).toBe("Pokemon"); expect(packet.detail.name).toBe(`Rayquaza ${mechanic} (Shiny)`);
    }
  });

  it("holds enhanced, opposing and incomplete original catalog channels rather than selecting a convenient generic-class winner", async () => {
    const patches: Row[] = [
      { mechanic: "GX" }, { title: "Rayquaza V #SL10" }, { finish: "ex" },
      { details: { mechanic: "GX" } }, { metadata: { cardName: "Rayquaza GX (Shiny)" } },
      { localizedAspects: [{ name: "Card Type", value: "V" }] },
      { prices: { primaryPrinting: "GX Holofoil" } }, { metadata: { finish: "VSTAR Holofoil" } },
      { title: "Rayquaza V GX reference #SL10" },
      { name: "" }, { name: "Rayquaza (Unverified)" }, { metadata: { name: "Blastoise" } },
    ];
    for (const patch of patches) {
      resetExchanges(); primary = catalog([{ ...wire(CARD), ...patch }]);
      const packet = await lookup(TARGET);
      heldCatalog(packet, patch.name !== undefined || patch.metadata?.name ? "cardName" : "mechanic");
      expect(packet.raw.search.primary.data[0]).toEqual(primary.data[0]);
    }
  });

  it("rechecks independent detail enhanced mechanics from every original channel even with an exact catalog and BGS7 aggregate", async () => {
    regularCatalogControl();
    for (const patch of [
      { name: "Rayquaza GX (Shiny)" }, { cardType: "V" }, { mechanic: "GX" },
      { title: "Rayquaza ex #SL10" }, { finish: "GX" }, { details: { mechanic: "V" } },
      { metadata: { name: "Rayquaza GX (Shiny)" } },
      { localizedAspects: [{ name: "Card Type", value: "ex" }] },
      { prices: { primaryPrinting: "GX Holofoil" } }, { metadata: { finish: "VMAX Holofoil" } },
      { title: "Rayquaza V GX reference #SL10" },
    ]) {
      resetExchanges(); detail.data = { ...wire(DETAIL), ...patch };
      const packet = await lookup(TARGET); heldDetail(packet, "mechanic");
      expect(packet.raw.detail.data.ebay.salesByGrade.bgs7).toEqual(BGS7);
      for (const side of ["left", "right"] as const) {
        await renderPacket(packet, side); expect(mainGuide()).toBeNull(); zeroUi();
      }
    }
  });

  it("holds missing and unknown independent detail class without borrowing catalog Regular or the target type", async () => {
    regularCatalogControl();
    for (const value of [undefined, "Unknown"]) {
      resetExchanges(); detail.data = wire(DETAIL);
      if (value === undefined) delete detail.data.cardType; else detail.data.cardType = value;
      const packet = await lookup(); heldDetail(packet, "mechanic");
      expect(packet.raw.detail.data.ebay.salesByGrade.bgs7).toEqual(BGS7);
    }
  });

  it("blocks SL10 versus numeric 10 or 20/95 catalog namespace collisions before any detail or population request", async () => {
    for (const number of ["10", "20/95"]) {
      resetExchanges(); primary = catalog([{ ...wire(CARD), cardNumber: number }]);
      heldCatalog(await lookup(), "cardNumber");
      expect(JSON.parse(activeTarget.itemDetails).cardNumber).toBe("SL10");
    }
  });

  it("blocks independent detail SL10 versus 10 or 20/95 even with the same public ID and exact BGS7 guide", async () => {
    regularCatalogControl();
    for (const number of ["10", "20/95"]) {
      resetExchanges(); regularDetailControl(); detail.data.cardNumber = number;
      const packet = await lookup(); heldDetail(packet, "cardNumber");
      expect(packet.raw.detail.data.cardNumber).toBe(number);
    }
  });

  it("requires exact BGS7 and never substitutes PSA7, BGS8 or BGS7.5; opposing target grade claims suppress guide availability", async () => {
    regularCatalogControl(); regularDetailControl(); delete detail.data.ebay.salesByGrade.bgs7;
    const packet = await lookup();
    expect(packet.status).toBe("success"); expect(packet.gradeReference).toMatchObject({ key: "bgs7", label: "BGS 7",
      status: "not_returned", summary: null, soldListings: [] });
    expect(packet.gradeReference.message).toContain("another grade was not substituted");
    for (const side of ["left", "right"] as const) {
      await renderPacket(packet, side); expect(mainGuide()).toBeNull(); zeroUi();
    }
    regularDetailControl();
    for (const top of [{ grade: "8" }, { certificationCompany: "PSA" }, { grade: "7.5" }]) {
      resetExchanges(); const contradictory = await lookup(targetWith({}, top));
      expect(contradictory.status).toBe("success");
      expect(contradictory.gradeReference).toMatchObject({ key: null, status: "target_grade_unavailable", summary: null, soldListings: [] });
    }
  });
});
