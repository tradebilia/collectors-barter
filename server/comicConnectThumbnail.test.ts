import express from "express";
import request from "supertest";
import { readFileSync } from "node:fs";
import { setImmediate as immediate } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  comicConnectThumbnailUrl,
  normalizeComicConnectThumbnailSource,
} from "../shared/comicConnectThumbnail";
import { registerComicConnectThumbnail } from "./comicConnectThumbnail";
import { registerTradebiliaMaintenanceModeGuard } from "./_core/maintenanceMode";

// Any accidental DB dependency must fail rather than use a database boundary.
vi.mock("./db", () => { throw new Error("Database access forbidden for public thumbnails"); });
vi.mock("mysql2/promise", () => { throw new Error("Database access forbidden for public thumbnails"); });

const ROUTE = "/api/test-ai/comicconnect-thumbnail";
const BASE = "https://www.comicconnect.com/coverimages/gallery425/";
const SRC = `${BASE}offered-lot_123.front.jpg`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const GIF = Buffer.from("GIF89a123456", "ascii");
const WEBP = Buffer.from("RIFF1234WEBPVP8 ", "ascii");
const MAX_BYTES = 2 * 1024 * 1024;
const pathFor = (source = SRC) => `${ROUTE}?src=${encodeURIComponent(source)}`;

function raster(bytes: Uint8Array = JPEG, type = "image/jpeg", extra: Record<string, string> = {}) {
  return new Response(Buffer.from(bytes), { status: 200, headers: { "content-type": type, ...extra } });
}
function makeApp(fetcher = vi.fn<typeof fetch>(async () => raster()), now?: () => number) {
  const app = express();
  registerComicConnectThumbnail(app, { fetch: fetcher, now });
  // The actual route must win over SPA fallthrough, including malformed requests.
  app.use((_req, res) => res.type("html").send("SPA fallback"));
  return { app, fetcher };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await immediate();
  }
  throw new Error("Expected asynchronous operation did not start");
}
function checkFailure(response: request.Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.headers["x-content-type-options"]).toBe("nosniff");
  expect(response.text).not.toContain("SECRET");
  expect(response.text).not.toContain("SPA fallback");
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("ComicConnect thumbnail shared allowlist", () => {
  it.each([
    SRC,
    "https://www.comicconnect.com/coverimages/gallery800/987654-AB_C.front.JPG",
    `${BASE}a.jpeg`, `${BASE}a.PNG`, `${BASE}a.webp`, `${BASE}a.gif`,
    `${BASE}${"a".repeat(251)}.jpg`,
  ])("retains the exact allowed original: %s", source => {
    expect(normalizeComicConnectThumbnailSource(source)).toBe(source);
    expect(comicConnectThumbnailUrl(source)).toBe(pathFor(source));
  });

  it.each([
    null, undefined, 1, {}, [], new String(SRC), "", "not a URL",
    SRC.replace("https:", "http:"), SRC.replace("www.comicconnect.com", "comicconnect.com"),
    SRC.replace("www.comicconnect.com", "www.comicconnect.com.evil.test"),
    SRC.replace("www.comicconnect.com", "evil.test"),
    SRC.replace("www.comicconnect.com", "127.0.0.1"),
    SRC.replace("www.comicconnect.com", "[::1]"),
    SRC.replace("www.comicconnect.com", "www.comicconnect.com:443"),
    SRC.replace("www.comicconnect.com", "www.comicconnect.com:8443"),
    SRC.replace("www.comicconnect.com", "user:SECRET@www.comicconnect.com"),
    SRC.replace("www.comicconnect.com", "www.comicconnect.com@evil.test"),
    SRC.replace("www.comicconnect.com", "www.comicconnect.com."),
    SRC.replace("/gallery425/", "/gallery8000/"),
    SRC.replace("/gallery425/", "/gallery426/"),
    SRC.replace("/coverimages/", "/COVERIMAGES/"),
    SRC.replace("/coverimages/", "/other/"),
    `${BASE}nested/a.jpg`, `${BASE}../a.jpg`, `${BASE}a/../b.jpg`,
    `${BASE}a..jpg`, `${BASE}.hidden.jpg`, `${BASE}a%2Ejpg`,
    `${BASE}%2e%2e/a.jpg`, `${BASE}a%252ejpg`,
    `${BASE}a\\b.jpg`, SRC.replace("https://", "https:\\\\"),
    `${SRC}?download=1`, `${SRC}?`, `${SRC}#fragment`, `${SRC}#`,
    `${BASE}a.svg`, `${BASE}a.html`, `${BASE}a.jpg.html`, `${BASE}a.avif`,
    `${BASE}a.jpg/`, `${BASE}a`, `${BASE}a b.jpg`, `${BASE}a\tb.jpg`,
    `${BASE}a\nb.jpg`, `${BASE}a\rb.jpg`, `${BASE}a\0b.jpg`,
    `${BASE}é.jpg`, `${BASE}a\u200bb.jpg`, `${BASE}a\u007fb.jpg`,
    ` ${SRC}`, `${SRC} `, `${BASE}${"a".repeat(252)}.jpg`, "a".repeat(2049),
    `data:image/jpeg;base64,/9j/`, "//www.comicconnect.com/coverimages/gallery425/a.jpg",
  ])("rejects unsupported or ambiguous source %#", value => {
    expect(normalizeComicConnectThumbnailSource(value)).toBeNull();
    if (typeof value === "string") expect(comicConnectThumbnailUrl(value)).toBe(value);
  });
});

describe("public ComicConnect thumbnail real Express route", () => {
  it.each([
    [JPEG, "image/jpeg"], [PNG, "image/png"], [GIF, "image/gif"],
    [Buffer.from("GIF87a123456"), "image/gif"], [WEBP, "image/webp"],
  ])("serves only verified raster bytes (%s, %s)", async (bytes, type) => {
    const { app, fetcher } = makeApp(vi.fn(async () => raster(bytes, type)));
    const response = await request(app).get(pathFor());
    expect(response.status).toBe(200);
    expect(response.body).toEqual(bytes);
    expect(response.headers["content-type"]).toBe(type);
    expect(response.headers["content-length"]).toBe(String(bytes.length));
    expect(response.headers["cache-control"]).toBe("public, max-age=600");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe(SRC);
  });

  it("forwards only explicit Accept, never incoming credentials or remote headers", async () => {
    const { app, fetcher } = makeApp(vi.fn(async () => raster(JPEG, " IMAGE/JPEG ; charset=binary", {
      "set-cookie": "SECRET=value", authorization: "SECRET", location: "https://evil.test",
      "content-disposition": "attachment; filename=SECRET.html", "x-upstream-secret": "SECRET",
      "cache-control": "private", "access-control-allow-origin": "https://evil.test",
    })));
    const response = await request(app).get(pathFor())
      .set("Cookie", "session=SECRET").set("Authorization", "Bearer SECRET")
      .set("Accept", "text/html").set("Referer", "https://private.test/SECRET");
    expect(response.status).toBe(200);
    const init = fetcher.mock.calls[0][1]!;
    expect(init.redirect).toBe("error");
    expect(init.credentials).toBe("omit");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init.headers);
    expect([...headers.keys()]).toEqual(["accept"]);
    expect(headers.get("accept")).toContain("image/jpeg");
    for (const name of ["set-cookie", "authorization", "location", "content-disposition", "x-upstream-secret", "access-control-allow-origin"]) {
      expect(response.headers[name]).toBeUndefined();
    }
    expect(response.headers["content-type"]).toBe("image/jpeg");
  });

  it.each([
    ROUTE, `${ROUTE}?src=`, `${ROUTE}?src=https%3A%2F%2Fevil.test%2Fa.jpg`,
    `${pathFor()}&src=${encodeURIComponent(SRC)}`, `${pathFor()}&other=value`,
    `${ROUTE}?src[]=x`, `${ROUTE}?src[host]=x`, `${ROUTE}?src=%ZZ`,
    `${ROUTE}?src=${encodeURIComponent(SRC)}%0d%0a`,
    `${ROUTE}?src=${SRC}?SECRET=1`,
    `${ROUTE}?other=${"a".repeat(9000)}`,
  ])("rejects malformed query before fetching %#", async path => {
    const { app, fetcher } = makeApp();
    checkFailure(await request(app).get(path), 400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["head", "post", "put", "delete", "options"] as const)("refuses %s without a fetch or SPA", async method => {
    const { app, fetcher } = makeApp();
    const response = await request(app)[method](pathFor());
    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe("GET");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("is blocked by the actual maintenance guard when maintenance is enabled", async () => {
    const app = express();
    const fetcher = vi.fn<typeof fetch>();
    registerTradebiliaMaintenanceModeGuard(app, { TRADEBILIA_MAINTENANCE_MODE: "1" });
    registerComicConnectThumbnail(app, { fetch: fetcher });
    expect((await request(app).get(pathFor())).status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("registers after the maintenance guard but before both SPA implementations", () => {
    const source = readFileSync(new URL("./_core/index.ts", import.meta.url), "utf8");
    const route = source.indexOf("registerComicConnectThumbnail(app)");
    expect(route).toBeGreaterThan(source.indexOf("registerTradebiliaMaintenanceModeGuard(app)"));
    expect(route).toBeLessThan(source.indexOf("await setupVite(app"));
    expect(route).toBeLessThan(source.indexOf("serveStatic(app)"));
  });

  it.each([301, 302, 303, 307, 308, 404, 500, 206])("refuses upstream status %s and cancels its body", async status => {
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const fetcher = vi.fn(async () => new Response(body, { status, headers: { "content-type": "image/jpeg", location: "http://127.0.0.1/SECRET" } }));
    const { app } = makeApp(fetcher);
    checkFailure(await request(app).get(pathFor()), 502);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("handles fetch redirect-error rejection without leaking its error", async () => {
    const { app } = makeApp(vi.fn(async () => { throw new Error("SECRET redirect to http://127.0.0.1"); }));
    checkFailure(await request(app).get(pathFor()), 502);
  });

  it("rejects an explicitly redirected upstream response", async () => {
    const response = raster();
    Object.defineProperty(response, "redirected", { value: true });
    const { app } = makeApp(vi.fn(async () => response));
    checkFailure(await request(app).get(pathFor()), 502);
  });

  it.each([
    [JPEG, "text/html"], [JPEG, "image/svg+xml"], [JPEG, "application/octet-stream"],
    [Buffer.from("<!doctype html><script>SECRET</script>"), "image/jpeg"],
    [Buffer.from("<svg onload='SECRET'>"), "image/png"],
    [PNG, "image/jpeg"], [JPEG, "image/png"], [GIF, "image/webp"],
    [Buffer.alloc(0), "image/jpeg"], [Buffer.from([0xff, 0xd8]), "image/jpeg"],
    [Buffer.from("RIFFbad!NOTWEBP"), "image/webp"],
    [Buffer.from([0xc7, 0x49, 0x46, 0x38, 0x39, 0x61]), "image/gif"],
    [Buffer.from([0xd2, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), "image/webp"],
  ])("rejects unsupported MIME, empty/truncated or mismatched raster magic %#", async (bytes, type) => {
    const { app } = makeApp(vi.fn(async () => raster(bytes, type)));
    checkFailure(await request(app).get(pathFor()), 502);
  });

  it("rejects missing MIME and null bodies", async () => {
    for (const upstream of [new Response(JPEG), new Response(null, { headers: { "content-type": "image/jpeg" } })]) {
      const { app } = makeApp(vi.fn(async () => upstream));
      checkFailure(await request(app).get(pathFor()), 502);
    }
  });

  it("accepts raster magic split across chunks and exactly 2 MiB", async () => {
    const bytes = Buffer.alloc(MAX_BYTES);
    JPEG.copy(bytes);
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(bytes.subarray(0, 1));
      controller.enqueue(bytes.subarray(1, 2));
      controller.enqueue(bytes.subarray(2));
      controller.close();
    } });
    const { app } = makeApp(vi.fn(async () => new Response(body, { headers: { "content-type": "image/jpeg" } })));
    const response = await request(app).get(pathFor());
    expect(response.status).toBe(200);
    expect(response.body.length).toBe(MAX_BYTES);
  });

  it("rejects declared oversize without consuming and releases/cancels the body", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const fetcher = vi.fn(async () => new Response(body, { headers: { "content-type": "image/jpeg", "content-length": String(MAX_BYTES + 1) } }));
    const { app } = makeApp(fetcher);
    checkFailure(await request(app).get(pathFor()), 502);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each(["-1", "NaN", "1e3", "2.5", "999999999999999999999999999999999999"])("refuses malformed or oversized content-length %s", async length => {
    const { app } = makeApp(vi.fn(async () => raster(JPEG, "image/jpeg", { "content-length": length })));
    checkFailure(await request(app).get(pathFor()), 502);
  });

  it.each([undefined, "1"])("rejects streamed oversize despite absent/lying length %s, cancels and releases the slot", async length => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(JPEG);
      controller.enqueue(new Uint8Array(MAX_BYTES));
    }, cancel });
    const headers: Record<string, string> = { "content-type": "image/jpeg" };
    if (length) headers["content-length"] = length;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { headers })).mockImplementation(async () => raster());
    const { app } = makeApp(fetcher);
    checkFailure(await request(app).get(pathFor()), 502);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect((await request(app).get(pathFor())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("fails a stream error without leaking details and permits a fresh retry", async () => {
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(JPEG); controller.error(new Error("SECRET upstream error"));
    } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { headers: { "content-type": "image/jpeg" } })).mockImplementation(async () => raster());
    const { app } = makeApp(fetcher);
    checkFailure(await request(app).get(pathFor()), 502);
    expect((await request(app).get(pathFor())).status).toBe(200);
  });

  it("enforces a 6-second fetch deadline, aborts and releases all four slots without negative caching", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
    const { app } = makeApp(fetcher);
    const pending = [0, 1, 2, 3].map(i => request(app).get(pathFor(`${BASE}timeout${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 4);
    await vi.advanceTimersByTimeAsync(6000);
    const responses = await Promise.all(pending);
    responses.forEach(r => checkFailure(r, 504));
    fetcher.mock.calls.forEach(([, init]) => expect(init!.signal!.aborted).toBe(true));
    fetcher.mockImplementation(async () => raster());
    expect((await request(app).get(pathFor(`${BASE}timeout0.jpg`))).status).toBe(200);
  });

  it("uses one total deadline across fetch plus stream and cancels a stalled reader", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const upstream = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>(() => upstream.promise);
    const { app } = makeApp(fetcher);
    const pending = request(app).get(pathFor()).then(r => r);
    await until(() => fetcher.mock.calls.length === 1);
    await vi.advanceTimersByTimeAsync(2000);
    upstream.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(JPEG); }, cancel }), { headers: { "content-type": "image/jpeg" } }));
    await immediate();
    await vi.advanceTimersByTimeAsync(4000);
    checkFailure(await pending, 504);
    expect(cancel).toHaveBeenCalledTimes(1);
    fetcher.mockImplementation(async () => raster());
    expect((await request(app).get(pathFor())).status).toBe(200);
  });

  it("cancels a late response from fetch that ignored its abort", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const upstream = deferred<Response>();
    const cancel = vi.fn();
    const { app, fetcher } = makeApp(vi.fn(() => upstream.promise));
    const pending = request(app).get(pathFor()).then(r => r);
    await until(() => fetcher.mock.calls.length === 1);
    await vi.advanceTimersByTimeAsync(6000);
    checkFailure(await pending, 504);
    upstream.resolve(new Response(new ReadableStream({ cancel }), { headers: { "content-type": "image/jpeg" } }));
    await until(() => cancel.mock.calls.length === 1);
  });

  it("serves eight simultaneous distinct gallery thumbnails through four active slots", async () => {
    let active = 0;
    let peak = 0;
    const fetcher = vi.fn<typeof fetch>(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 15));
      active--;
      return raster();
    });
    const { app } = makeApp(fetcher);
    const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => request(app).get(pathFor(`${BASE}burst${i}.jpg`))));
    responses.forEach(r => expect(r.status).toBe(200));
    expect(fetcher).toHaveBeenCalledTimes(8);
    expect(peak).toBe(4);
  });

  it("allows eight cold five-second requests to complete in two four-worker waves", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    let active = 0;
    let peak = 0;
    const fetcher = vi.fn<typeof fetch>(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5000));
      active--;
      return raster();
    });
    const { app } = makeApp(fetcher);
    const pending = Array.from({ length: 8 }, (_, i) => request(app).get(pathFor(`${BASE}cold${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 4);
    await vi.advanceTimersByTimeAsync(5000);
    await until(() => fetcher.mock.calls.length === 8);
    await vi.advanceTimersByTimeAsync(5000);
    (await Promise.all(pending)).forEach(r => expect(r.status).toBe(200));
    expect(peak).toBe(4);
  });

  it("holds each active slot through the full stream, starts queued work only after completion, and serves cache at capacity", async () => {
    const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(raster()).mockImplementation(async () => {
      return new Response(new ReadableStream<Uint8Array>({ start(controller) {
        controllers.push(controller); controller.enqueue(JPEG);
      } }), { headers: { "content-type": "image/jpeg" } });
    });
    const { app } = makeApp(fetcher);
    expect((await request(app).get(pathFor())).status).toBe(200);
    const first = Array.from({ length: 4 }, (_, i) => request(app).get(pathFor(`${BASE}stream${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 5);
    const queued = request(app).get(pathFor(`${BASE}stream-waiting.jpg`)).then(r => r);
    expect((await request(app).get(pathFor())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(5);
    controllers[0].close();
    await until(() => fetcher.mock.calls.length === 6);
    controllers.slice(1).forEach(controller => controller.close());
    (await Promise.all([...first, queued])).forEach(r => expect(r.status).toBe(200));
  });

  it("bounds pending work to four active plus 24 waiting, deduplicates at capacity, and refuses excess immediately", async () => {
    const gates = Array.from({ length: 4 }, () => deferred<Response>());
    const fetcher = vi.fn<typeof fetch>();
    gates.forEach(gate => fetcher.mockImplementationOnce(() => gate.promise));
    fetcher.mockImplementation(async () => raster());
    const { app } = makeApp(fetcher);
    const pending = gates.map((_, i) => request(app).get(pathFor(`${BASE}active${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 4);
    const queued = Array.from({ length: 24 }, (_, i) => request(app).get(pathFor(`${BASE}waiting${i}.jpg`)).then(r => r));
    await new Promise(resolve => setTimeout(resolve, 25));
    const duplicate = request(app).get(pathFor(`${BASE}active0.jpg`)).then(r => r);
    const queuedDuplicate = request(app).get(pathFor(`${BASE}waiting0.jpg`)).then(r => r);
    const overload = await request(app).get(pathFor(`${BASE}overflow.jpg`));
    checkFailure(overload, 503);
    expect(overload.headers["retry-after"]).toMatch(/^\d+$/);
    expect(fetcher).toHaveBeenCalledTimes(4);
    gates.forEach(gate => gate.resolve(raster()));
    (await Promise.all([...pending, ...queued, duplicate, queuedDuplicate])).forEach(r => expect(r.status).toBe(200));
    expect(fetcher).toHaveBeenCalledTimes(28);
    expect((await request(app).get(pathFor(`${BASE}overflow.jpg`))).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(29);
  });

  it("bounds total queue wait to twenty-four seconds and releases timed-out waiters", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
    const { app } = makeApp(fetcher);
    const pending = Array.from({ length: 28 }, (_, i) => request(app).get(pathFor(`${BASE}queued-timeout${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 4);
    await immediate();
    await vi.advanceTimersByTimeAsync(24000);
    (await Promise.all(pending)).forEach(r => checkFailure(r, 504));
    const callsAtDeadline = fetcher.mock.calls.length;
    expect(callsAtDeadline).toBeLessThan(28);
    await vi.advanceTimersByTimeAsync(24000);
    expect(fetcher).toHaveBeenCalledTimes(callsAtDeadline);
    fetcher.mockImplementation(async () => raster());
    expect((await request(app).get(pathFor())).status).toBe(200);
  });

  it("clips active fetch time to the remaining twenty-four-second total deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    let count = 0;
    const fetcher = vi.fn<typeof fetch>(async () => {
      const index = count++;
      if (index < 16) {
        await new Promise(resolve => setTimeout(resolve, 5600));
        return raster();
      }
      return new Promise(() => {});
    });
    const { app } = makeApp(fetcher);
    const pending = Array.from({ length: 20 }, (_, i) => request(app).get(pathFor(`${BASE}deadline${i}.jpg`)).then(r => r));
    await until(() => fetcher.mock.calls.length === 4);
    await vi.advanceTimersByTimeAsync(22400);
    await until(() => fetcher.mock.calls.length === 20);
    await vi.advanceTimersByTimeAsync(1600);
    const responses = await Promise.all(pending);
    responses.slice(0, 16).forEach(r => expect(r.status).toBe(200));
    responses.slice(16).forEach(r => checkFailure(r, 504));
  });

  it("deduplicates stream consumption and failed requests without retaining a negative cache", async () => {
    const gate = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => gate.promise).mockImplementation(async () => raster());
    const { app } = makeApp(fetcher);
    const one = request(app).get(pathFor()).then(r => r);
    const two = request(app).get(pathFor()).then(r => r);
    await until(() => fetcher.mock.calls.length === 1);
    // Let both real HTTP requests enter the route before resolving the shared fetch.
    await new Promise(resolve => setTimeout(resolve, 20));
    gate.reject(new Error("SECRET"));
    (await Promise.all([one, two])).forEach(r => checkFailure(r, 502));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await request(app).get(pathFor())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("expires positive cache at exactly ten minutes, without extending TTL on hits", async () => {
    let now = 0;
    const { app, fetcher } = makeApp(undefined, () => now);
    const first = await request(app).get(pathFor());
    expect(first.status).toBe(200);
    now = 599999;
    expect((await request(app).get(pathFor())).body).toEqual(JPEG);
    expect(fetcher).toHaveBeenCalledTimes(1);
    now = 600000;
    expect((await request(app).get(pathFor())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("bounds the positive cache to 32 entries and retains more recent entries", async () => {
    const { app, fetcher } = makeApp();
    for (let i = 0; i < 33; i++) expect((await request(app).get(pathFor(`${BASE}cache${i}.jpg`))).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(33);
    await request(app).get(pathFor(`${BASE}cache32.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(33);
    await request(app).get(pathFor(`${BASE}cache0.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(34);
  });

  it("evicts by the 16 MiB cache byte bound before the entry-count bound", async () => {
    const large = Buffer.alloc(MAX_BYTES);
    JPEG.copy(large);
    const { app, fetcher } = makeApp(vi.fn(async () => raster(large)));
    for (let i = 0; i < 9; i++) expect((await request(app).get(pathFor(`${BASE}large${i}.jpg`))).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(9);
    await request(app).get(pathFor(`${BASE}large8.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(9);
    await request(app).get(pathFor(`${BASE}large0.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(10);
  });

  it("prunes expired cache entries and accounts for bytes when inserting new responses", async () => {
    let now = 0;
    const large = Buffer.alloc(MAX_BYTES);
    JPEG.copy(large);
    const { app, fetcher } = makeApp(vi.fn(async () => raster(large)), () => now);
    for (let i = 0; i < 8; i++) await request(app).get(pathFor(`${BASE}old${i}.jpg`));
    now = 600000;
    for (let i = 0; i < 8; i++) await request(app).get(pathFor(`${BASE}new${i}.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(16);
    for (let i = 0; i < 8; i++) await request(app).get(pathFor(`${BASE}new${i}.jpg`));
    expect(fetcher).toHaveBeenCalledTimes(16);
  });
});
