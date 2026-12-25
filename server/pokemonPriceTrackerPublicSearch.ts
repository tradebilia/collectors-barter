import { JSDOM } from 'jsdom';
import { pokemonPriceTrackerSetMatches } from '../shared/testAiPokemonPriceTracker';
import { fetchPokemonPriceTracker } from './pokemonPriceTrackerTransport';

type Row = Record<string, unknown>;
type PublicSearch = { cards: Row[]; complete: boolean; error: string | null; raw: Row | null };
const ORIGIN = 'https://www.pokemonpricetracker.com';
const MAX_HTML_BYTES = 1_000_000;
const record = (value: unknown): Row | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : null;
const scalar = (value: unknown): string => typeof value === 'string' || typeof value === 'number' && Number.isFinite(value) ? String(value).trim() : '';

/** Provider-rendered data only. JSDOM does not execute scripts or load resources. */
export function readPokemonPriceTrackerPublicSearch(html: string, query: string, language: string, limit = 3): PublicSearch {
  const failure = (error: string, raw: Row | null = null): PublicSearch => ({ cards: [], complete: false, error, raw });
  if (!query.trim() || query.length > 100 || !['english', 'japanese'].includes(language)
    || !Number.isInteger(limit) || limit < 1 || limit > 3) return failure('Public catalog query or candidate cap is invalid.');
  if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) return failure('Public catalog response exceeded the bounded body limit.');
  const dom = new JSDOM(html);
  try {
    const scripts = Array.from(dom.window.document.querySelectorAll('script'));
    if (scripts.length > 128) return failure('Public catalog script population exceeded the bounded read limit.');
    const chunks: string[] = [];
    for (const script of scripts) {
      const match = script.textContent?.trim().match(/^self\.__next_f\.push\((\[[\s\S]*\])\);?$/);
      if (!match) continue;
      try {
        const chunk: unknown = JSON.parse(match[1]);
        if (Array.isArray(chunk) && chunk.length === 2 && chunk[0] === 1 && typeof chunk[1] === 'string') chunks.push(chunk[1]);
      } catch { /* Unrelated or malformed scripts never execute. */ }
    }
    const results: Row[] = [];
    let remaining = 100_000;
    const visit = (value: unknown, depth: number): void => {
      if (--remaining < 0 || depth > 128) throw new Error('Public catalog data exceeded the bounded structured-read limit.');
      if (Array.isArray(value)) { for (const member of value) visit(member, depth + 1); return; }
      const props = record(value);
      if (!props) return;
      if ('pokemonCards' in props) results.push(props);
      for (const member of Object.values(props)) visit(member, depth + 1);
    };
    for (const line of chunks.join('').split('\n')) {
      const match = line.match(/^[a-z0-9]+:([\[{][\s\S]*)$/i);
      if (!match) continue;
      let data: unknown;
      try { data = JSON.parse(match[1]); } catch { continue; }
      visit(data, 0);
    }
    if (results.length !== 1) return failure('Public catalog did not provide one unambiguous structured result population.');
    const props = results[0];
    if (props.searchName !== query || props.language !== language || props.currentPage !== 1
      || props.totalPages !== 1 || !Array.isArray(props.pokemonCards) || props.pokemonCards.length > limit) {
      return failure('Public catalog results are incomplete, exceed the candidate cap, or do not match the requested name/number and language.', {
        searchName: props.searchName, language: props.language, currentPage: props.currentPage, totalPages: props.totalPages,
      });
    }
    const cards: Row[] = [];
    for (const value of props.pokemonCards) {
      const card = record(value), set = record(card?.set);
      if (!card || !set || !/^\d{1,15}$/.test(scalar(card.id)) || !/^\d{1,15}$/.test(scalar(set.id))
        || !scalar(card.name) || !scalar(card.number) || !scalar(set.name)
        || card.language !== undefined && card.language !== language) return failure('Public catalog returned a malformed or conflicting card identity.');
      for (const [alias, expected] of Object.entries({ tcgPlayerId: card.id, cardNumber: card.number, setName: set.name, setId: set.id })) {
        if (card[alias] !== undefined && !(alias === 'setName'
          ? pokemonPriceTrackerSetMatches(scalar(card[alias]), scalar(expected)) : scalar(card[alias]) === scalar(expected))) {
          return failure('Public catalog has conflicting original card or set aliases.');
        }
      }
      // Retain the original public representation; these aliases are acquisition
      // inputs only and must independently agree with the authenticated API detail.
      cards.push({ ...card, tcgPlayerId: card.tcgPlayerId ?? scalar(card.id), cardNumber: card.cardNumber ?? card.number,
        setName: card.setName ?? set.name, setId: card.setId ?? set.id });
    }
    return { cards, complete: true, error: null, raw: { searchName: props.searchName, language: props.language,
      currentPage: props.currentPage, totalPages: props.totalPages, pokemonCards: props.pokemonCards } };
  } catch (error) {
    return failure(error instanceof Error ? error.message : 'Public catalog structured data could not be read.');
  } finally { dom.window.close(); }
}

export async function lookupPokemonPriceTrackerPublicSearch(query: string, language: string, limit = 3): Promise<PublicSearch> {
  try {
    if (!query.trim() || query.length > 100 || !['english', 'japanese'].includes(language)
      || !Number.isInteger(limit) || limit < 1 || limit > 3) throw new Error('Public catalog query or candidate cap is invalid.');
    const params = new URLSearchParams({ name: query });
    if (language === 'japanese') params.set('language', language);
    const response = await fetchPokemonPriceTracker(`${ORIGIN}/pokemon-prices?${params}`, { headers: { Accept: 'text/html' },
      redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Public catalog returned HTTP ${response.status}.`);
    const declaredLength = response.headers.get('content-length');
    if (declaredLength && Number(declaredLength) > MAX_HTML_BYTES) throw new Error('Public catalog response exceeded the bounded body limit.');
    if (!response.body) throw new Error('Public catalog response had no readable body.');
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > MAX_HTML_BYTES) { await reader.cancel(); throw new Error('Public catalog response exceeded the bounded body limit.'); }
        chunks.push(next.value);
      }
    } finally { reader.releaseLock(); }
    return readPokemonPriceTrackerPublicSearch(Buffer.concat(chunks).toString('utf8'), query, language, limit);
  } catch (error) {
    return { cards: [], complete: false, error: error instanceof Error ? error.message : 'Public catalog lookup failed.', raw: null };
  }
}
