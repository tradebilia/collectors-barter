import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only external I/O boundaries are replaced. Query construction, full identity,
// detail verification, projection, reference intake and the protected route stay real.
const offline = vi.hoisted(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("JWT_SECRET", "offline-transport-signing-key-not-a-secret");
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("TRADEBILIA_OPENAI_API_KEY", "");
  vi.stubEnv("BUILT_IN_FORGE_API_KEY", "");
  vi.stubEnv("MANUS_API_KEY", "");
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", "offline-transport-api-key");
  return {
    fetch: vi.fn(),
    execFile: vi.fn(),
    denied: [] as string[],
    db: vi.fn(() => { throw new Error("Transport fixtures forbid database access"); }),
    model: vi.fn(() => { throw new Error("Transport fixtures forbid model calls"); }),
  };
});
vi.mock("node:child_process", () => ({ execFile: offline.execFile }));
vi.mock("./db", () => ({ getDb: offline.db, requireDb: offline.db }));
vi.mock("./_core/llm", () => ({ invokeLLM: offline.model }));

import { testAIRouter } from "./testAIRouter";
import {
  POKEMON_PRICE_TRACKER_QUERY_VERSION,
  pokemonPriceTrackerReferenceFields,
} from "../shared/testAiPokemonPriceTracker";
import { normalizeTestAiEvidence } from "../shared/testAiEvidenceNormalization";

type Row = Record<string, any>;
type BrowserRequest = {
  url: string;
  headers: Array<[string, string]>;
  timeoutMs: number;
  maxBytes: number;
};
type Exchange = { url: string; init: RequestInit };
const ORIGIN = "https://www.pokemonpricetracker.com";
const API_KEY = "offline-transport-api-key";
const HELPER = resolve(import.meta.dirname, "../scripts/pokemon-price-tracker-browser-fetch.py");
const TARGET = {
  title: "2022 Charizard V Full Art 154/172 English PSA 10",
  category: "pokemon",
  lookupVersion: POKEMON_PRICE_TRACKER_QUERY_VERSION,
  grade: "10",
  condition: "mint",
  certificationCompany: "PSA",
  itemType: "single_card",
  itemDetails: JSON.stringify({
    cardName: "Charizard", cardNumber: "154", cardType: "V", finish: "Full Art",
    editionEra: "Sword & Shield", language: "English", setName: "Brilliant Stars",
    year: "2022", isGraded: "yes", quantity: "1",
  }),
  imageUrl: "https://controlled.example.test/transport-charizard-front.png",
  visualProvider: "openai" as const,
};
// Synthetic metadata and aggregate amounts. There are deliberately no sales,
// dates, listing photos, inventory identifiers or copied real valuation prices.
const CANDIDATE: Row = {
  tcgPlayerId: 263873, name: "Charizard V (Full Art)", cardNumber: "154/172",
  setId: 2948, setName: "Brilliant Stars", language: "English", year: "2022",
  cardType: "V", finish: "Full Art",
};
const PSA10 = { count: 12, averagePrice: 250, medianPrice: 240, minPrice: 200, maxPrice: 300 };
const DETAIL: Row = { ...CANDIDATE, ebay: { salesByGrade: { psa10: PSA10 } } };
const SET = { tcgPlayerNumericId: 2948, name: "Brilliant Stars", series: "Sword & Shield", releaseDate: "2022-02-25T00:00:00.000Z" };
const URLS = {
  primary: `${ORIGIN}/api/v2/cards?search=Charizard+154&language=english&limit=3`,
  fallback: `${ORIGIN}/api/v2/cards?search=Charizard&language=english&limit=3&set=Brilliant+Stars`,
  detail: `${ORIGIN}/api/v2/cards/263873?language=english&includeHistory=true&includeEbay=true&includeCardmarket=true&days=365`,
  population: `${ORIGIN}/api/v2/population?tcgPlayerId=263873&language=english&limit=1`,
  public: `${ORIGIN}/pokemon-prices?name=Charizard+154`,
  sets: `${ORIGIN}/api/v2/sets?search=Brilliant+Stars&language=english&limit=3`,
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const catalog = (data: Row[], extra: Row = {}) => ({
  data, metadata: { count: data.length, total: data.length, limit: 3, offset: 0, hasMore: false, language: "english", ...extra },
});
const caller = () => testAIRouter.createCaller({
  user: { id: 1, role: "admin" } as any, req: { headers: {} } as any, res: {} as any,
});
function connectFailure(code = "UND_ERR_CONNECT_TIMEOUT") {
  return new TypeError("fetch failed", { cause: Object.assign(new Error("Connect Timeout"), { code }) });
}
function publicHtml() {
  const props = {
    pokemonCards: [{ id: "263873", name: CANDIDATE.name, number: "154/172",
      set: { id: "2948", name: "Brilliant Stars" }, language: "english", year: "2022" }],
    searchName: "Charizard 154", language: "english", currentPage: 1, totalPages: 1,
  };
  return `<html><script>self.__next_f.push(${JSON.stringify([1, `2:["$","$L2d",null,${JSON.stringify(props)}]\n`])})</script></html>`;
}

let primary: Row, fallback: Row, detail: Row;
let native: Exchange[], browser: BrowserRequest[];
let nativeMode: "connect" | "http" | "malformed";
let httpStatus: number, failureCode: string;
let childFailure: "exit" | "spawn" | null;

function scriptedResponse(request: BrowserRequest) {
  const { url } = request;
  let status = 200, body: string, contentType = "application/json";
  switch (url) {
    case URLS.primary: body = JSON.stringify(primary); break;
    case URLS.fallback: body = JSON.stringify(fallback); break;
    case URLS.detail: body = JSON.stringify(detail); break;
    case URLS.population:
      status = 403;
      body = JSON.stringify({ error: "Forbidden", message: "Synthetic plan-gated population" });
      break;
    case URLS.sets: body = JSON.stringify(catalog([SET])); break;
    case URLS.public: contentType = "text/html"; body = publicHtml(); break;
    default: throw new Error(`Unconfigured browser URL; live HTTP forbidden: ${url}`);
  }
  return { url, status, headers: { "content-type": contentType, "x-api-calls-consumed": "1" }, body };
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.denied.length = 0;
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TRADEBILIA_STAGING_MODE", "1");
  vi.stubEnv("POKEMON_PRICE_TRACKER_API_KEY", API_KEY);
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("PPT_TRANSPORT_TEST_PRIVATE_ENV", "offline-private-env-marker");
  primary = catalog([wire(CANDIDATE)]);
  fallback = catalog([]);
  detail = { data: wire(DETAIL), metadata: { language: "english", hasMore: false } };
  native = []; browser = [];
  nativeMode = "connect"; httpStatus = 401; failureCode = "UND_ERR_CONNECT_TIMEOUT"; childFailure = null;
  offline.fetch.mockImplementation(async (input: string | URL | Request, init: RequestInit = {}) => {
    const href = typeof input === "object" && "url" in input ? input.url : String(input);
    try {
      expect(Object.values(URLS)).toContain(href);
      expect(init.method ?? "GET").toBe("GET");
      expect(init.body ?? null).toBeNull();
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.signal?.aborted).toBe(false);
      const headers = new Headers(init.headers);
      expect(headers.get("Accept")).toBe(href === URLS.public ? "text/html" : "application/json");
      expect(headers.get("Authorization")).toBe(href === URLS.public ? null : `Bearer ${API_KEY}`);
      if (href === URLS.public) expect(init.redirect).toBe("error");
      native.push({ url: href, init });
    } catch (error) {
      offline.denied.push(`${href}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    if (nativeMode === "http") return Response.json({ error: `Synthetic HTTP ${httpStatus}` }, { status: httpStatus });
    if (nativeMode === "malformed") return new Response("{not-json", { status: 200, headers: { "Content-Type": "application/json" } });
    throw connectFailure(failureCode);
  });
  vi.stubGlobal("fetch", offline.fetch);
  offline.execFile.mockImplementation((command: string, args: string[], options: Row, callback: (...args: any[]) => void) => {
    const child = new EventEmitter() as EventEmitter & Row;
    // Real execFile invokes its callback on a spawn failure too. The no-op
    // listener makes this fake safe whether the wrapper also listens for error.
    child.on("error", () => {});
    child.kill = vi.fn(() => true);
    child.stdin = { on: vi.fn(() => child.stdin), end: (input: string | Buffer) => {
      queueMicrotask(() => {
        try {
          expect(command).toBe("python3");
          expect(args).toEqual([HELPER]);
          expect(callback).toBeTypeOf("function");
          expect(options.shell ?? false).toBe(false);
          expect(options.env).toBeTypeOf("object");
          expect(options.env).not.toHaveProperty("POKEMON_PRICE_TRACKER_API_KEY");
          expect(options.env).not.toHaveProperty("PPT_TRANSPORT_TEST_PRIVATE_ENV");
          expect(JSON.stringify({ command, args, options: { ...options, signal: undefined } })).not.toContain(API_KEY);
          const request = JSON.parse(String(input)) as BrowserRequest;
          expect(Object.keys(request).sort()).toEqual(["headers", "maxBytes", "timeoutMs", "url"]);
          expect(Array.isArray(request.headers)).toBe(true);
          expect(request.headers.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(value => typeof value === "string"))).toBe(true);
          expect(Number.isInteger(request.timeoutMs)).toBe(true);
          expect(request.timeoutMs).toBeGreaterThan(0);
          expect(request.timeoutMs).toBeLessThanOrEqual(15_000);
          expect(Number.isInteger(request.maxBytes)).toBe(true);
          expect(request.maxBytes).toBeGreaterThan(0);
          expect(request.maxBytes).toBeLessThanOrEqual(1_000_000);
          expect(options.timeout).toBeGreaterThan(0);
          expect(options.timeout).toBeLessThanOrEqual(15_000);
          expect(native[0]?.url, "native fetch must precede a per-lookup browser session").toBe(URLS.primary);
          expect(options.signal).toBeInstanceOf(AbortSignal);
          expect(options.signal.aborted).toBe(false);
          if (request.url === URLS.primary) expect(options.signal).toBe(native[0].init.signal);
          const headers = new Headers(request.headers);
          expect([...headers.keys()].sort()).toEqual(request.url === URLS.public ? ["accept"] : ["accept", "authorization"]);
          expect(headers.get("Accept")).toBe(request.url === URLS.public ? "text/html" : "application/json");
          expect(headers.get("Authorization")).toBe(request.url === URLS.public ? null : `Bearer ${API_KEY}`);
          browser.push(request);
          if (childFailure) {
            const error = Object.assign(new Error(childFailure === "spawn" ? "Synthetic browser helper spawn failed" : "Synthetic browser helper exited unsuccessfully"),
              { code: childFailure === "spawn" ? "ENOENT" : 1 });
            if (childFailure === "spawn") child.emit("error", error);
            callback(error, "", "Synthetic helper failure");
          } else callback(null, JSON.stringify(scriptedResponse(request)), "");
        } catch (error) {
          offline.denied.push(error instanceof Error ? error.message : String(error));
          callback(error, "", "");
        }
      });
    } };
    return child as any;
  });
});
afterEach(() => {
  try {
    expect(offline.denied).toEqual([]);
    expect(offline.db).not.toHaveBeenCalled();
    expect(offline.model).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});

function referenceOnly(packet: Row) {
  expect(packet.sales).toEqual([]);
  expect(packet.context).toEqual([]);
  expect(packet.valuationWindow).toMatchObject({ days: 365, returned: 0, recent: 0, historical: 0, held: 0 });
  const forbidden = new Set(["visualFilter", "identityApproval", "canonicalObservation", "canonicalObservationToken",
    "provenanceToken", "visualEvidence", "visualExecution", "visualDecision", "finalVisualDecision",
    "currentMarketContextAdmission", "listings", "activeListings", "marketContext"]);
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      expect(forbidden.has(key), `No fabricated sale/signing authority: ${key}`).toBe(false);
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
async function lookup(): Promise<Row> {
  const original = wire(TARGET);
  const result = await caller().getPokemonPriceTrackerData(TARGET);
  const packet = wire(result);
  expect(packet).toEqual(result);
  expect(TARGET).toEqual(original);
  expect(packet.request.lookupVersion).toBe(POKEMON_PRICE_TRACKER_QUERY_VERSION);
  expect(packet.request.query).toBe("Charizard 154");
  expect(packet.request.candidateLimit).toBe(3);
  expect(packet.request.identity).toMatchObject({ cardName: "Charizard", searchCardName: "Charizard", cardNumber: "154", setName: "Brilliant Stars", language: "english" });
  referenceOnly(packet);
  return packet;
}
function successful(packet: Row) {
  expect(packet.status, packet.messages?.join(" ")).toBe("success");
  expect(packet.selected).toMatchObject({ exactIdentity: true, card: { name: CANDIDATE.name, cardNumber: "154/172", setName: "Brilliant Stars" } });
  expect(String(packet.selected.card.tcgPlayerId)).toBe("263873");
  expect(packet.detail).toEqual(DETAIL);
  expect(packet.gradeReference).toMatchObject({ key: "psa10", label: "PSA 10", status: "available", summary: PSA10,
    soldListings: [], individualListingsStatus: "not_returned" });
  expect(packet.valuationWindow.status).toBe("individual_listings_not_returned");
  expect(packet.population.status).toBe("unavailable_for_plan");
  expect(packet.audit.detail.apiCallsConsumed).toBe("1");
  expect(pokemonPriceTrackerReferenceFields(packet)).toMatchObject({ cardName: CANDIDATE.name, cardNumber: "154/172", set: "Brilliant Stars" });
}
function failed(packet: Row) {
  expect(packet.status).toBe("error");
  expect(packet.selected).toBeNull();
  expect(packet.detail).toBeNull();
  expect(packet.gradeReference?.status).not.toBe("available");
  expect(packet.messages.join(" ")).not.toBe("");
  expect(packet.valuationWindow.status).toBe("catalog_unavailable");
  expect(pokemonPriceTrackerReferenceFields(packet)).toEqual({});
}
const browserUrls = () => browser.map(request => request.url);
const nativeUrls = () => native.map(request => request.url);

describe("development-only Pokémon Price Tracker browser transport through the actual protected route", () => {
  it("recovers eligible native connection failures using private stdin, exact official requests and the unchanged full PSA10 identity", async () => {
    for (const code of ["UND_ERR_CONNECT_TIMEOUT", "ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "EAI_AGAIN"]) {
      failureCode = code; native = []; browser = [];
      offline.fetch.mockClear(); offline.execFile.mockClear();
      const packet = await lookup();
      successful(packet);
      expect(packet.selected.card).toEqual(CANDIDATE);
      expect(nativeUrls()).toEqual([URLS.primary]);
      expect(browserUrls()).toEqual([URLS.primary, URLS.detail, URLS.population]);
      expect(offline.execFile).toHaveBeenCalledTimes(3);
    }
  });

  it.each([
    ["production", "1"], ["test", "1"], ["development", "0"],
  ])("does not invoke the helper for NODE_ENV=%s with staging=%s", async (mode, staging) => {
    vi.stubEnv("NODE_ENV", mode); vi.stubEnv("TRADEBILIA_STAGING_MODE", staging);
    const packet = await lookup();
    failed(packet);
    expect(packet.messages.join(" ")).toContain("fetch failed");
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(offline.execFile).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429])("preserves native HTTP %s without browser retry or false grade availability", async status => {
    nativeMode = "http"; httpStatus = status;
    const packet = await lookup();
    failed(packet);
    expect(packet.messages.join(" ")).toContain(`Synthetic HTTP ${status}`);
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(offline.execFile).not.toHaveBeenCalled();
  });

  it("does not replace a malformed native HTTP 200 response with browser data", async () => {
    nativeMode = "malformed";
    const packet = await lookup();
    failed(packet);
    expect(packet.messages.join(" ")).toMatch(/unreadable|incomplete/i);
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(offline.execFile).not.toHaveBeenCalled();
  });

  it.each(["exit", "spawn"] as const)("reports helper %s failure as a failed request without a fabricated grade guide", async mode => {
    childFailure = mode;
    const packet = await lookup();
    failed(packet);
    expect(offline.execFile).toHaveBeenCalledTimes(1);
    expect(browserUrls()).toEqual([URLS.primary]);
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(packet.messages.join(" ")).toMatch(/browser|helper|transport|fetch failed/i);
  });

  it("holds conflicting independent detail despite its PSA10 aggregate after successful transport recovery", async () => {
    detail.data.name = "Blastoise V (Full Art)";
    const packet = await lookup();
    expect(packet.status).toBe("partial");
    expect(packet.selected).toMatchObject({ exactIdentity: true, card: { name: CANDIDATE.name } });
    expect(packet.detail).toBeNull();
    expect(packet.raw.detail.data.name).toBe("Blastoise V (Full Art)");
    expect(packet.raw.detail.data.ebay.salesByGrade.psa10).toEqual(PSA10);
    expect(packet.gradeReference).toMatchObject({ status: "not_returned", summary: null, soldListings: [] });
    expect(packet.messages.join(" ")).toContain("cardName");
    expect(packet.valuationWindow.status).toBe("catalog_unavailable");
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(browserUrls()).toEqual([URLS.primary, URLS.detail, URLS.population]);
  });

  it("recovers bounded public discovery without Authorization and still requires independent authenticated set/detail facts", async () => {
    primary = catalog([], { total: 4, hasMore: true });
    const packet = await lookup();
    successful(packet);
    expect(packet.discovery).toMatchObject({ complete: true, apiPopulationIncomplete: true,
      publicSearch: { complete: true, error: null, raw: { searchName: "Charizard 154", language: "english", currentPage: 1, totalPages: 1 } },
      setResolution: [{ setId: "2948", setName: "Brilliant Stars", status: 200, error: null, raw: { data: [SET] } }] });
    expect(nativeUrls()).toEqual([URLS.primary]);
    expect(browserUrls()).toEqual([URLS.primary, URLS.fallback, URLS.public, URLS.sets, URLS.detail, URLS.population]);
    expect(new Headers(browser.find(request => request.url === URLS.public)!.headers).has("Authorization")).toBe(false);
    expect(packet.raw.search).toEqual({ primary, fallback });
  });
});
