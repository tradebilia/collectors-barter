import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QueryTrace } from '../client/src/pages/TestAI';
import { TestAiRetrievalLadder } from '../client/src/components/TestAiRetrievalLadder';
import { MERCARI_VISUAL_REVIEW_VERSION, SOLD_COMPS_VISUAL_REVIEW_VERSION, EBAY_VISUAL_REVIEW_VERSION, VISUAL_DECISION_CONTRACT_VERSION } from '../shared/testAiVisualDecision';
const item = { title: 'Charizard VMAX original inventory', category: 'pokemon', itemType: 'single_card', itemDetails: JSON.stringify({ year: '2021', editionEra: 'Sword & Shield', cardName: 'Charizard', cardNumber: 'SV107', cardType: 'VMAX', finish: 'Holo', language: 'English', setName: 'Shining Fates Shiny Vault' }) };
const primary = '2021 Sword & Shield Charizard SV107 Holo VMAX English';
const fallback = 'Charizard SV107 Shining Fates Shiny Vault';
function trace(data?: any, id = 'mercari_sold_comps', loading = false) {
  return renderToStaticMarkup(React.createElement(QueryTrace, { item: item as any, sources: [{ id, label: 'Sold-Comps (Mercari Sold)', data, loading }] }));
}
describe('actual rendered Mercari discovery trace', () => {
  it('shows conditional planning before any request is reported without fabricating execution', () => {
    const html = trace(undefined, 'mercari_sold_comps', true);
    expect(html).toContain(fallback); expect(html).toContain(primary.replace('&', '&amp;'));
    expect(html).toContain('Searching…'); expect(html).toContain('No executed query receipt or returned query was reported.');
  });
  it('shows two actual receipts independently of missing provider metrics', () => {
    const html = trace({ query: primary, metrics: null, plannedFallbackQueries: [fallback], retrievalCoverage: [
      { query: primary, executed: true, status: 'success', outcome: 'not_found', received: 0 },
      { query: fallback, executed: true, status: 'success', outcome: 'success_records', received: 2 },
    ] });
    expect(html).toContain('2 executed'); expect(html).toContain(fallback); expect(html).not.toContain('None reported');
  });
  it('does not mark a returned query as executed when configuration receipt says not executed', () => {
    const html = trace({ query: primary, plannedFallbackQueries: [fallback], retrievalCoverage: [{ query: primary, executed: false, status: 'error', outcome: 'config_unavailable' }] });
    expect(html).toContain('No execution receipt reported'); expect(html).not.toContain('1 executed'); expect(html).toContain(fallback);
  });
  it('does not turn a failed/missing Mercari request into a returned-query execution', () => {
    const html = trace({ query: primary, status: 'error', error: 'Request/network error', executedQueries: [], retrievalCoverage: [] });
    expect(html).toContain('No execution receipt reported'); expect(html).not.toContain('1 executed'); expect(html).toContain(fallback);
  });
  it('reports a genuinely attempted failed primary, not an executed fallback', () => {
    const html = trace({ query: primary, plannedFallbackQueries: [fallback], retrievalCoverage: [{ query: primary, executed: true, status: 'error', outcome: 'network_error' }] });
    expect(html).toContain('1 executed'); expect(html).not.toContain('2 executed');
  });
  it('keeps an explicit empty source plan instead of substituting generic tiers', () => {
    const html = trace({ query: primary, plannedFallbackQueries: [], retrievalCoverage: [] });
    expect(html).toContain('None reported'); expect(html).not.toContain(fallback);
  });
  it('does not add the Mercari identity plan to other sources', () => {
    expect(trace(undefined, 'sold_comps')).not.toContain(fallback);
    expect(trace(undefined, 'ebay_active')).not.toContain(fallback);
  });
  it('refreshes both Mercari callers through a length-safe source-specific version and leaves others unchanged', () => {
    expect(MERCARI_VISUAL_REVIEW_VERSION).toContain('pokemon-find-v1'); expect(MERCARI_VISUAL_REVIEW_VERSION.length).toBeLessThanOrEqual(80);
    expect(SOLD_COMPS_VISUAL_REVIEW_VERSION).toBe(`sold-comps-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-ba8-pokemon-find-v1`);
    expect(EBAY_VISUAL_REVIEW_VERSION).toBe(`ebay-${VISUAL_DECISION_CONTRACT_VERSION}-sports-season-v4-bbce-box-v7`);
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe('visual-final-v27-pokemon-fields');
  });
  it('renders the actual identity receipt and native opportunity policy in the technical ladder', () => {
    const html = renderToStaticMarkup(React.createElement(TestAiRetrievalLadder, { sourceLabel: 'Mercari Sold', marketplace: 'Mercari', data: { retrievalCoverage: [
      { query: primary, searchMode: 'strict_primary', executed: true, status: 'success', outcome: 'not_found', received: 0, accepted: 0 },
      { query: fallback, searchMode: 'pokemon_identity_fallback', executed: true, status: 'success', outcome: 'success_records', received: 2, accepted: 2 },
    ] } }));
    expect(html).toContain('pokemon_identity_fallback'); expect(html).toContain('the previous query returned zero provider records');
    expect(html).toContain('native preparation finds an eligible image-review opportunity');
    expect(html).not.toContain('stops at the first minimally valid provider result');
  });
  it('renders a failed primary as unreadable rather than a zero-match result', () => {
    const html = renderToStaticMarkup(React.createElement(TestAiRetrievalLadder, { sourceLabel: 'Mercari Sold', marketplace: 'Mercari', data: { retrievalCoverage: [
      { query: primary, searchMode: 'strict_primary', executed: true, status: 'error', outcome: 'network_error', received: null, accepted: null },
    ] } }));
    expect(html).toContain('network_error'); expect(html).toContain('returned count: unmeasured');
    expect(html).toContain('An unreadable or failed response is not a zero-match result');
  });
});
