import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildMarketplaceSearchDefinition, buildMercariPokemonIdentityFallback } from '../shared/marketplaceSearchDefinition';
import { lookupMercariSoldComps, lookupTcgplayerSoldComps } from './soldCompsAdditionalMarketData';
const cards = [
  { cardName: 'Charizard', cardNumber: 'SV107', setName: 'Shining Fates Shiny Vault', cardType: 'VMAX' },
  { cardName: 'Mew ex', cardNumber: '232', setName: 'Paldean Fates', cardType: 'ex' },
  { cardName: 'Magikarp & Wailord-GX', cardNumber: '161/181', setName: 'Team Up', cardType: 'GX' },
  { cardName: 'Mr. Mime', cardNumber: '122', setName: 'Jungle', cardType: 'Regular' },
];
const input = (card = cards[0], extra: Record<string, unknown> = {}) => ({ title: `${card.cardName} original inventory title`,
  category: 'pokemon', itemType: 'single_card', itemDetails: JSON.stringify({ ...card, year: '2021', editionEra: 'Sword & Shield', finish: 'Holo', language: 'English' }), ...extra });
const key = { apiKey: 'synthetic-mercari-key-not-real' };
const response = (items: unknown[]) => new Response(JSON.stringify({ items }), { status: 200 });
const row = { itemId: 'm-independent', title: 'Independent candidate title', price: '37', currency: 'USD', status: 'sold' };
const calls = (fetcher: ReturnType<typeof vi.fn>) => fetcher.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('keyword'));
const core = (card = cards[0]) => [card.cardName, card.cardNumber, card.setName].join(' ');
afterEach(() => vi.restoreAllMocks());
describe('Mercari Pokémon single-card conditional discovery', () => {
  it.each(cards)('uses complete original $cardName identity without optional search noise', card => {
    const target = input(card); const before = structuredClone(target);
    expect(buildMercariPokemonIdentityFallback(target)).toBe(core(card));
    expect(buildMarketplaceSearchDefinition(target).fallbackQueries).toEqual([]);
    expect(target).toEqual(before);
  });
  it.each(['PSA', 'BGS', 'CGC', 'TAG'])('preserves existing normalized %s and decimal grade search context', certificationCompany => {
    expect(buildMercariPokemonIdentityFallback(input(cards[1], { certificationCompany, grade: '10.00' }))).toBe(`${core(cards[1])} ${certificationCompany} ${certificationCompany === 'PSA' ? '10' : '10.0'}`);
  });
  it('normalizes category and item type, resolves custom company, and leaves raw grade out', () => {
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { category: 'Pokemon', itemType: 'Individual Card', grade: 'Raw', certificationCompany: 'PSA' }))).toBe(core());
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { certificationCompany: 'Other', grade: '9', itemDetails: JSON.stringify({ ...cards[0], customGradingCompany: 'TAG' }) }))).toBe(`${core()} TAG 9`);
  });
  it.each(['set', 'unopened_product', 'collection_lot', '', 'unknown'])('does not create a new tier for item type %s', itemType => {
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { itemType }))).toBeNull();
  });
  it.each(['sports_cards', 'coins', 'movies', 'unknown'])('does not change %s discovery', category => {
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { category }))).toBeNull();
  });
  it.each([
    '{}', 'null', '[]', '{', JSON.stringify({ cardName: 'Charizard' }), JSON.stringify({ cardNumber: 'SV107' }),
    JSON.stringify({ cardName: 'Unknown', cardNumber: 'SV107' }), JSON.stringify({ cardName: {}, cardNumber: 'SV107' }),
    JSON.stringify({ cardName: 'Charizard', cardNumber: 'SV107', setName: 'x'.repeat(250) }),
  ])('does not fabricate or truncate incomplete/malformed originals %s', itemDetails => {
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { itemDetails }))).toBeNull();
  });
  it('omits unavailable optional set and refuses a duplicate of the primary', () => {
    expect(buildMercariPokemonIdentityFallback(input(cards[0], { itemDetails: '{"cardName":"Charizard","cardNumber":"SV107","year":"2021"}' }))).toBe('Charizard SV107');
    expect(buildMercariPokemonIdentityFallback({ title: 'Charizard SV107', category: 'pokemon', itemType: 'single_card', itemDetails: '{"cardName":"Charizard","cardNumber":"SV107"}' })).toBeNull();
  });
  it.each(cards)('executes exactly one identity fallback after a genuine empty $cardName primary', async card => {
    const target = input(card), before = structuredClone(target);
    const fetcher = vi.fn().mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([row]));
    const result = await lookupMercariSoldComps(target, fetcher as typeof fetch, key, { requestedMode: 'sold', reviewOpportunity: rows => ({ supported: true, eligibleCount: rows.length }) });
    expect(calls(fetcher)).toEqual([buildMarketplaceSearchDefinition(target).query, core(card)]);
    for (const [url, options] of fetcher.mock.calls) {
      const parsed = new URL(String(url)); expect(parsed.pathname).toBe('/v1/mercari');
      expect(parsed.searchParams.get('sold')).toBe('true'); expect(parsed.searchParams.get('count')).toBe('100');
      expect(parsed.searchParams.get('sortOrder')).toBe('newest'); expect(parsed.searchParams.has('exactMatch')).toBe(false);
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }
    expect(result).toMatchObject({ plannedFallbackQueries: [core(card)], executedQueries: calls(fetcher), requestedMode: 'sold', error: null });
    expect(result.retrievalCoverage).toMatchObject([
      { executed: true, searchMode: 'strict_primary', status: 'success', outcome: 'not_found', received: 0, accepted: 0, rejected: 0 },
      { executed: true, searchMode: 'pokemon_identity_fallback', query: core(card), status: 'success', received: 1, accepted: 1, normalized: 1, rejected: 0 },
    ]);
    expect(result.listings[0]).toMatchObject({ title: row.title, price: 37, currency: 'USD', rawMetadata: expect.objectContaining({ title: row.title, price: '37' }) });
    expect(target).toEqual(before);
  });
  it('does not add the conditional identity query after a nonempty but unreviewable primary', async () => {
    const target = input(); const fetcher = vi.fn().mockResolvedValue(response([row]));
    const result = await lookupMercariSoldComps(target, fetcher as typeof fetch, key, { reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }) });
    expect(calls(fetcher)).toEqual([buildMarketplaceSearchDefinition(target).query]);
    expect(result.listings).toHaveLength(1); expect(result.plannedFallbackQueries).toEqual([core()]);
    expect(result.retrievalCoverage.every(receipt => receipt.searchMode !== 'pokemon_identity_fallback')).toBe(true);
  });
  it.each([
    ['HTTP 429', () => new Response('{}', { status: 429 }), 'rate_limited'],
    ['HTTP 503', () => new Response('{}', { status: 503 }), 'http_error'],
    ['invalid JSON', () => new Response('{', { status: 200 }), 'invalid_json'],
    ['wrong envelope', () => new Response('{"listings":[]}', { status: 200 }), 'unexpected_shape'],
    ['row rejection', () => response([{ title: 'Not a positive-price record', price: 0 }]), 'row_rejection'],
  ])('does not treat %s as empty success', async (_name, create, outcome) => {
    const fetcher = vi.fn().mockResolvedValueOnce(create());
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, { reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }) });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(result.retrievalCoverage[0].outcome).toBe(outcome);
    expect(result.retrievalCoverage[0].searchMode).toBe('strict_primary'); expect(result.executedQueries).not.toContain(core());
  });
  it('does not treat failed network dispatch as successful zero', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('synthetic unreachable'));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, { reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }) });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(result.retrievalCoverage[0]).toMatchObject({ outcome: 'network_error', received: null, accepted: null, rejected: null });
    expect(result.executedQueries).not.toContain(core());
  });
  it('retains explicit conditional planning without an execution receipt when unconfigured', async () => {
    const fetcher = vi.fn(); const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, { apiKey: null });
    expect(fetcher).not.toHaveBeenCalled(); expect(result.plannedFallbackQueries).toEqual([core()]); expect(result.executedQueries).toEqual([]);
    expect(result.retrievalCoverage[0]).toMatchObject({ executed: false, outcome: 'config_unavailable' });
  });
  it('stays within the existing aggregate deadline even after successful empty primary', async () => {
    const clock = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(40001);
    const fetcher = vi.fn().mockResolvedValueOnce(response([]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, { now: clock, reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }) });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(result.reviewOpportunity?.stopReason).toBe('retrieval_deadline');
    expect(result.executedQueries).not.toContain(core());
  });
  it('does not activate the sold identity fallback in active mode', async () => {
    const fetcher = vi.fn().mockResolvedValue(response([]));
    const result = await lookupMercariSoldComps(input(), fetcher as typeof fetch, key, { requestedMode: 'active', reviewOpportunity: () => ({ supported: true, eligibleCount: 0 }) });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(result.requestedMode).toBe('active'); expect(result.plannedFallbackQueries).toEqual([]);
  });
  it('does not change TCGplayer product discovery', async () => {
    const fetcher = vi.fn().mockResolvedValue(response([])); const target = input();
    const result = await lookupTcgplayerSoldComps(target, fetcher as typeof fetch, key);
    expect(calls(fetcher)).toEqual([buildMarketplaceSearchDefinition(target).query]); expect(result.retrievalCoverage).toHaveLength(1);
  });
});
