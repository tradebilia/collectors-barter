import { execFile } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';

const ORIGIN = 'https://www.pokemonpricetracker.com';
const MAX_BYTES = 1_000_000;
const DEADLINE_MS = 15_000;
const sessions = new AsyncLocalStorage<{ browserVerified: boolean }>();
const CONNECTION_CODES = new Set(['UND_ERR_CONNECT_TIMEOUT', 'ECONNRESET', 'ETIMEDOUT',
  'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'EAI_AGAIN']);

function connectionCode(error: unknown, depth = 0): string | null {
  if (!error || typeof error !== 'object' || depth > 6) return null;
  const value = error as { code?: unknown; cause?: unknown; errors?: unknown[] };
  if (typeof value.code === 'string' && CONNECTION_CODES.has(value.code)) return value.code;
  const cause = connectionCode(value.cause, depth + 1);
  if (cause) return cause;
  for (const member of Array.isArray(value.errors) ? value.errors.slice(0, 4) : []) {
    const code = connectionCode(member, depth + 1);
    if (code) return code;
  }
  return null;
}

function validatedHeaders(url: string, init: RequestInit): Headers {
  const parsed = new URL(url);
  const apiPath = /^\/api\/v2\/(?:cards(?:\/(?:\d{1,15}|[a-f0-9]{24}))?|sets|population)$/.test(parsed.pathname);
  if (parsed.origin !== ORIGIN || parsed.username || parsed.password || parsed.hash
    || (!apiPath && parsed.pathname !== '/pokemon-prices')
    || (init.method && init.method.toUpperCase() !== 'GET') || init.body != null) {
    throw new Error('Unsafe Pokémon Price Tracker transport request.');
  }
  const headers = new Headers(init.headers);
  for (const [key] of headers) {
    if (!['accept', 'authorization'].includes(key)
      || (key === 'authorization' && !apiPath)) {
      throw new Error('Unsafe Pokémon Price Tracker transport headers.');
    }
  }
  return headers;
}

function rejectCredentialReflection(body: string, headers: Record<string, unknown>, credential?: string): void {
  if (!credential) return;
  const pending: unknown[] = [body, ...Object.keys(headers), ...Object.values(headers)];
  let decoded: unknown;
  try { decoded = JSON.parse(body); } catch { /* Preserve non-JSON provider observations. */ }
  pending.push(decoded);
  let checked = 0;
  while (pending.length) {
    if (++checked > 100_000) throw new Error('Provider response inspection exceeded limit.');
    const value = pending.pop();
    if (typeof value === 'string' && value.includes(credential)) throw new Error('Provider credential reflection.');
    if (Array.isArray(value)) pending.push(...value);
    else if (value && typeof value === 'object') {
      for (const [key, member] of Object.entries(value)) pending.push(key, member);
    }
  }
}

function browserGet(url: string, headers: Headers, signal: AbortSignal | null | undefined,
  timeoutMs: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    const helper = path.resolve(process.cwd(), 'scripts/pokemon-price-tracker-browser-fetch.py');
    const payload = JSON.stringify({ url, headers: Array.from(headers.entries()), timeoutMs,
      maxBytes: MAX_BYTES });
    const child = execFile('python3', [helper], {
      timeout: timeoutMs, maxBuffer: 8 * MAX_BYTES, signal: signal ?? undefined,
      // The provider credential exists only in private stdin, not arguments/environment.
      env: { PATH: process.env.PATH, PYTHONUNBUFFERED: '1' },
    }, (error, stdout) => {
      if (error) { reject(new Error('Isolated Pokémon Price Tracker browser recovery was unavailable or failed.')); return; }
      try {
        const packet: unknown = JSON.parse(stdout);
        if (!packet || typeof packet !== 'object' || Array.isArray(packet)) throw new Error();
        const data = packet as { url?: unknown; status?: unknown; body?: unknown; headers?: unknown };
        if (data.url !== url || typeof data.status !== 'number' || !Number.isInteger(data.status)
          || data.status < 200 || data.status > 599 || typeof data.body !== 'string'
          || Buffer.byteLength(data.body, 'utf8') > MAX_BYTES
          || !data.headers || typeof data.headers !== 'object' || Array.isArray(data.headers)) throw new Error();
        const authorization = headers.get('authorization')?.replace(/^Bearer\s+/i, '');
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(data.headers)) {
          if (typeof value !== 'string') throw new Error();
          if (key.toLowerCase() === 'content-type' || key.toLowerCase() === 'retry-after'
            || /^x-(?:api-calls-|ratelimit-)/i.test(key)) responseHeaders.set(key, value);
        }
        rejectCredentialReflection(data.body, Object.fromEntries(responseHeaders.entries()), authorization);
        responseHeaders.set('x-tradebilia-provider-transport', 'isolated-development-browser');
        resolve(new Response([204, 205, 304].includes(data.status) ? null : data.body,
          { status: data.status, headers: responseHeaders }));
      } catch {
        reject(new Error('Isolated Pokémon Price Tracker browser recovery returned an invalid response.'));
      }
    });
    if (!child.stdin) { child.kill(); reject(new Error('Isolated provider request channel unavailable.')); return; }
    child.stdin.on('error', () => reject(new Error('Isolated provider request channel unavailable.')));
    child.stdin.end(payload);
  });
}

/** Fresh per-lookup state; no responses, credentials or cross-request preferences are cached. */
export function withPokemonPriceTrackerTransport<T>(lookup: () => Promise<T>): Promise<T> {
  return sessions.run({ browserVerified: false }, lookup);
}

/** Native production transport remains unchanged; recovery is isolated-development only. */
export async function fetchPokemonPriceTracker(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = validatedHeaders(url, init);
  const enabled = process.env.NODE_ENV === 'development' && process.env.TRADEBILIA_STAGING_MODE === '1';
  const session = sessions.getStore();
  if (enabled && session?.browserVerified) {
    if (init.signal?.aborted) throw init.signal.reason;
    return browserGet(url, headers, init.signal, DEADLINE_MS);
  }
  const started = Date.now();
  try {
    return await fetch(url, init);
  } catch (error) {
    const code = connectionCode(error);
    if (!enabled || !code || init.signal?.aborted) throw error;
    const remaining = DEADLINE_MS - (Date.now() - started);
    if (remaining <= 0) throw error;
    try {
      const response = await browserGet(url, headers, init.signal, remaining);
      if (session) session.browserVerified = true;
      return response;
    } catch {
      if (init.signal?.aborted) throw init.signal.reason;
      throw new Error(`Pokémon Price Tracker HTTPS connection failed (${code}); isolated development browser recovery was unavailable or failed.`);
    }
  }
}
