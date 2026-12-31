import type { Express, Response as ExpressResponse } from "express";
import { normalizeComicConnectThumbnailSource } from "../shared/comicConnectThumbnail";

const ROUTE = "/api/test-ai/comicconnect-thumbnail";
// Cold public-photo requests can exceed three seconds. These bounds apply only
// to thumbnail delivery, never marketplace acquisition or visual-review budgets.
const ACTIVE_DEADLINE_MS = 6000;
const TOTAL_DEADLINE_MS = 24000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ACTIVE = 4;
const MAX_WAITING = 24;
const CACHE_ENTRIES = 32;
const CACHE_BYTES = 16 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60 * 1000;
const ACCEPT = "image/jpeg, image/png, image/webp, image/gif";

type Raster = { bytes: Buffer; mime: string };
type Result = { image: Raster } | { status: 502 | 504 };
type CacheEntry = { image: Raster; expires: number };
type Dependencies = { fetch?: typeof globalThis.fetch; now?: () => number };

function verifiedRaster(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png":
      return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/gif":
      return bytes.length >= 6 && (bytes.subarray(0, 6).equals(Buffer.from("GIF87a")) || bytes.subarray(0, 6).equals(Buffer.from("GIF89a")));
    case "image/webp":
      return bytes.length >= 12 && bytes.subarray(0, 4).equals(Buffer.from("RIFF")) && bytes.subarray(8, 12).equals(Buffer.from("WEBP"));
    default:
      return false;
  }
}

function cancelBody(body: ReadableStream<Uint8Array> | null): void {
  // Cancellation itself can stall or reject. It must never hold a work slot.
  try { void body?.cancel().catch(() => {}); } catch { /* best effort */ }
}

function fail(res: ExpressResponse, status: number): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (status === 503) res.setHeader("Retry-After", "1");
  res.status(status).type("text/plain").send("Thumbnail unavailable");
}

/** Display-only public route. No acquisition, model, identity, auth or DB dependencies. */
export function registerComicConnectThumbnail(app: Express, dependencies: Dependencies = {}): void {
  const fetcher = dependencies.fetch ?? globalThis.fetch;
  const now = dependencies.now ?? Date.now;
  const inflight = new Map<string, Promise<Result>>();
  const cache = new Map<string, CacheEntry>();
  // A normal gallery may request twenty thumbnails at once. A strictly bounded
  // FIFO absorbs that burst without treating immediate overload as image failure.
  const waiting = new Map<string, (start: boolean) => void>();
  let active = 0;
  let cacheBytes = 0;

  function removeCached(source: string, entry: CacheEntry): void {
    cache.delete(source);
    cacheBytes -= entry.image.bytes.length;
  }

  function pruneCache(): void {
    const timestamp = now();
    for (const [source, entry] of cache) {
      if (entry.expires <= timestamp) removeCached(source, entry);
    }
  }

  function cacheImage(source: string, image: Raster): void {
    pruneCache();
    const previous = cache.get(source);
    if (previous) removeCached(source, previous);
    while (cache.size >= CACHE_ENTRIES || cacheBytes + image.bytes.length > CACHE_BYTES) {
      const oldest = cache.entries().next().value;
      if (!oldest) break;
      removeCached(oldest[0], oldest[1]);
    }
    cache.set(source, { image, expires: now() + CACHE_TTL_MS });
    cacheBytes += image.bytes.length;
  }

  async function load(source: string): Promise<Result> {
    const abort = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let complete = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let activeTimer: ReturnType<typeof setTimeout> | undefined;
    let expire!: () => void;
    let started = false;
    const totalDeadline = performance.now() + TOTAL_DEADLINE_MS;
    let networkDeadline = totalDeadline;
    function cancelReader(): void {
      try { void reader?.cancel().catch(() => {}); } catch { /* best effort */ }
    }
    const timeout = new Promise<never>((_resolve, reject) => {
      expire = () => {
        timedOut = true;
        abort.abort();
        cancelReader();
        reject(new Error("deadline"));
      };
      timer = setTimeout(expire, TOTAL_DEADLINE_MS);
    });
    const work = async (): Promise<Raster> => {
      const mayStart = await new Promise<boolean>(resolve => {
        const enter = (start: boolean) => {
          if (start && performance.now() >= totalDeadline) { expire(); start = false; }
          if (start) { active++; started = true; }
          resolve(start);
        };
        if (active < MAX_ACTIVE) enter(true);
        else waiting.set(source, enter);
      });
      if (!mayStart || abort.signal.aborted) throw new Error("aborted");
      // The total timer stays armed while queued and clips this active budget.
      networkDeadline = Math.min(totalDeadline, performance.now() + ACTIVE_DEADLINE_MS);
      activeTimer = setTimeout(expire, ACTIVE_DEADLINE_MS);
      const upstream = await fetcher(source, {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        headers: { Accept: ACCEPT },
        signal: abort.signal,
      });
      // Also cancel a late response if an injected/nonconforming fetch ignored abort.
      if (performance.now() >= networkDeadline) expire();
      if (abort.signal.aborted) {
        cancelBody(upstream.body);
        throw new Error("aborted");
      }
      const mime = (upstream.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
      const length = upstream.headers.get("content-length");
      if (upstream.status !== 200 || upstream.redirected ||
          !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mime) ||
          (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) ||
          !upstream.body) {
        cancelBody(upstream.body);
        throw new Error("invalid response");
      }
      reader = upstream.body.getReader();
      // Fixed storage also bounds memory when upstream uses many tiny chunks.
      const storage = Buffer.allocUnsafe(MAX_BYTES);
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        // Timer callbacks may be starved by a stream of immediately-ready reads.
        if (performance.now() >= networkDeadline) expire();
        if (abort.signal.aborted) throw new Error("aborted");
        if (chunk.done) break;
        if (chunk.value.byteLength > MAX_BYTES - size) throw new Error("oversize");
        storage.set(chunk.value, size);
        size += chunk.value.byteLength;
      }
      // Copy only the initialized bytes so small cached images do not retain 2 MiB.
      const bytes = Buffer.from(storage.subarray(0, size));
      if (!verifiedRaster(bytes, mime)) throw new Error("invalid raster");
      complete = true;
      return { bytes, mime };
    };
    try {
      // Race covers both initial fetch and every stream read, even if abort is ignored.
      const image = await Promise.race([work(), timeout]);
      cacheImage(source, image);
      return { image };
    } catch {
      return { status: timedOut ? 504 : 502 };
    } finally {
      clearTimeout(timer);
      clearTimeout(activeTimer);
      if (!complete) {
        abort.abort();
        cancelReader();
      }
      // Reject a timed-out waiter without ever starting its upstream fetch.
      const queued = waiting.get(source);
      waiting.delete(source);
      queued?.(false);
      if (started) active--;
      while (active < MAX_ACTIVE && waiting.size > 0) {
        const next = waiting.entries().next().value;
        if (!next) break;
        waiting.delete(next[0]);
        next[1](true);
      }
      try { reader?.releaseLock(); } catch { /* a nonconforming pending reader cannot delay cleanup */ }
    }
  }

  app.all(ROUTE, async (req, res) => {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      fail(res, 405);
      return;
    }
    // Inspect the wire query, independent of Express query-parser settings. This
    // rejects duplicates, arrays/objects, extra keys and oversized malformed input.
    const separator = req.originalUrl.indexOf("?");
    const query = separator === -1 ? "" : req.originalUrl.slice(separator + 1);
    if (query.length > 8192) { fail(res, 400); return; }
    const entries = [...new URLSearchParams(query)];
    const source = entries.length === 1 && entries[0][0] === "src"
      ? normalizeComicConnectThumbnailSource(entries[0][1]) : null;
    if (source === null) { fail(res, 400); return; }

    pruneCache();
    let result: Result;
    const cached = cache.get(source);
    if (cached) {
      result = { image: cached.image };
    } else {
      let pending = inflight.get(source);
      if (!pending) {
        if (inflight.size >= MAX_ACTIVE + MAX_WAITING) { fail(res, 503); return; }
        pending = load(source).finally(() => { inflight.delete(source); });
        inflight.set(source, pending);
      }
      result = await pending;
    }
    if (!("image" in result)) { fail(res, result.status); return; }
    res.setHeader("Content-Type", result.image.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=600");
    res.status(200).send(result.image.bytes);
  });
}
