import { describe, expect, it, vi } from 'vitest';
import { lookupNumistaCoin, mapNumistaGradeToCatalogueBand } from './numistaMetadata';
import { numistaCoinGuideQuote, verifyGuideAnchors } from './testAiGuideEvidence';
import { buildAnalysisSnapshot } from './testAiAnalysisSnapshot';
import type { ComparableTarget } from './testAiComparableEngine';
import { renderToStaticMarkup } from 'react-dom/server';
import React, { createElement } from 'react';
import { TestAiNumistaGuideReference, type NumistaGuideReferencePacket } from '../client/src/components/test-ai/TestAiNumistaGuideReference';

type Price = { grade: string; price: number };
const NOW = new Date('2026-11-27T04:00:00.000Z');
const OPTIONS = { signingKey: 'synthetic-numista-mint-regression-key', now: NOW };
const ENV = {
  NUMISTA_API_KEY: 'synthetic-mint-api-key', NUMISTA_CLIENT_ID: 'synthetic-mint-client', NUMISTA_CLIENT_NAME: 'Synthetic Mint Regression',
};
const DETAILS = {
  country: 'United States', denomination: '1 Dollar', year: '1903', mintMark: '', variety: 'Morgan Dollar',
  isGraded: 'No', condition: 'Mint',
};
const TARGET: ComparableTarget = {
  title: '1903 Morgan Dollar', category: 'coins', itemType: 'single_coin', grade: 'ungraded', condition: 'Mint', itemDetails: JSON.stringify(DETAILS),
};
const PRICES: Price[] = [
  { grade: 'G', price: 0.20 }, { grade: 'VG', price: 0.24 }, { grade: 'F', price: 0.38 },
  { grade: 'VF', price: 0.52 }, { grade: 'XF', price: 1.23 }, { grade: 'AU', price: 8.08 }, { grade: 'UNC', price: 34.01 },
];
const TYPE_DETAIL = {
  id: 1903001, title: 'Morgan Dollar', url: 'https://en.numista.com/catalogue/pieces1903001.html',
  object_type: { name: 'Coin' }, issuer: { name: 'United States' }, min_year: 1878, max_year: 1921,
  value: { text: '1 Dollar' }, composition: { text: 'Silver' },
};
const ISSUE = { id: 1903002, year: 1903, mint_letter: '' };

function syntheticFetch() {
  const bodies = [
    { access_token: 'synthetic-mint-token', expires_in: 3600 },
    { count: 1, types: [TYPE_DETAIL] }, TYPE_DETAIL, [ISSUE], { currency: 'USD', prices: PRICES },
  ];
  let index = 0;
  return vi.fn(async () => {
    if (index >= bodies.length) throw new Error('Unexpected extra synthetic Numista request');
    const body = bodies[index++];
    return { ok: true, status: 200, json: async () => body };
  });
}

function markup(packet: NumistaGuideReferencePacket) {
  return renderToStaticMarkup(createElement(TestAiNumistaGuideReference, { packet }));
}

function selectedGrades(html: string) {
  return [...html.matchAll(/data-guide-grade="([^"]+)" data-guide-selected="true"/g)].map(match => match[1]);
}

describe('Numista raw Mint condition maps to the returned UNC band', () => {
  it.each(['Mint', 'mint', 'MINT', 'Mint State', 'Uncirculated'])('selects and signs UNC for %j', async condition => {
    const target = { ...TARGET, condition, itemDetails: JSON.stringify({ ...DETAILS, condition }) };
    const normalizedCondition = condition.replace(/\s+/g, '').toUpperCase();
    const fetchMock = syntheticFetch();
    const result = await lookupNumistaCoin(target, fetchMock as unknown as typeof fetch, ENV);
    expect(result.status).toBe('success');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(mapNumistaGradeToCatalogueBand(condition)).toBe('UNC');
    expect(result.data).toMatchObject({ guideGrade: 'UNC', guideValue: 34.01, guideCurrency: 'USD', guideMatchType: 'mapped' });
    expect(result.data?.guideSelectedGrade).toBe(normalizedCondition);
    expect(result.data?.guidePrices).toHaveLength(7);

    const quote = numistaCoinGuideQuote(result, target, OPTIONS);
    expect(quote.guideWarnings).toEqual([]);
    expect(quote.guideAnchor).toMatchObject({ sourceId: 'numista', grade: 'UNC', value: 34.01, matchType: 'mapped' });
    expect(verifyGuideAnchors([quote.guideAnchor!], target, OPTIONS).trustedAnchors).toHaveLength(1);

    const profile = buildAnalysisSnapshot({ target, sales: [], evidenceSummary: {
      category: 'coins', identity: [], identityReadiness: {} as any, evidenceSufficiency: {} as any,
      alignedSources: [], reviewFlags: [], marketEvidence: [], guideAnchors: [quote.guideAnchor!], sources: [],
    }, now: NOW }, OPTIONS).profile;
    expect(profile).toMatchObject({ primaryValue: 34, guideAnchorValue: 34, valuationBasis: 'guide_fallback', authoritativeSaleCount: 0 });

    const html = markup({ ...result, ...quote });
    expect(selectedGrades(html)).toEqual(['UNC']);
    expect(html).toContain(`${normalizedCondition} → UNC`);
    expect(html).toContain('$34.01');
    expect(html).toContain('$0.2');
    expect(html).not.toContain('used in valuation');
  });

  it('does not broaden unrelated labels into UNC', () => {
    expect(mapNumistaGradeToCatalogueBand('Minted')).toBeNull();
    expect(mapNumistaGradeToCatalogueBand('MS')).toBeNull();
  });
});
