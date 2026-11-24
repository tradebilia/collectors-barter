import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const reviewSource = readFileSync(new URL('../client/src/components/test-ai/TestAiEvidenceReview.tsx', import.meta.url), 'utf8');
const pageSource = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');

describe('PriceCharting Guide Reference Run Summary card', () => {
  it('renders the six video-game provider guide tiers from the authoritative packet', () => {
    expect(reviewSource).toContain('Guide Reference · PriceCharting via Parse');
    expect(reviewSource).toContain('priceChartingGuideData?.data?.detail?.prices');
    for (const label of ['Loose', 'CIB', 'New', 'Graded', 'Box Only', 'Manual Only']) {
      expect(reviewSource).toContain(`['${label}'`);
    }
  });

  it('keeps guide values outside candidate and sold-comps counts', () => {
    expect(reviewSource).toContain('not sold comps, do not increase candidate counts');
    expect(reviewSource).toContain('do not replace completed-sale evidence');
    expect(reviewSource).toContain('No PriceCharting guide-price fields were returned');
    expect(pageSource).toContain("const runSummaryPriceChartingGuideData = item.category === 'coins'");
    expect(pageSource).toContain('priceChartingGuideData={runSummaryPriceChartingGuideData}');
  });

  it('also passes the existing Parse PriceCharting coin response into the Run Summary', () => {
    expect(pageSource).toContain('? priceChartingCoinEvidenceData');
    expect(reviewSource).toContain("const guideReferenceRows = item.category === 'video_games'");
    expect(reviewSource).toContain('priceChartingGuideData?.guideAnchor');
    expect(pageSource).toContain(': priceChartingEvidenceData;');
  });
});
