import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const testAiSource = readFileSync(resolve(process.cwd(), 'client/src/pages/TestAI.tsx'), 'utf8');
const evidenceReviewSource = readFileSync(resolve(process.cwd(), 'client/src/components/test-ai/TestAiEvidenceReview.tsx'), 'utf8');

describe('Test AI independent provider controls', () => {
  it('projects the PCGS CoinFacts guide value into the reference-only Run Summary card', () => {
    expect(testAiSource).toContain('guideValue: pcgsEvidenceData?.data?.priceGuideValue');
    expect(testAiSource).toContain('pcgsGuideData={runSummaryPcgsGuideData}');
    expect(evidenceReviewSource).toContain('Number(pcgsGuideData.data?.priceGuideValue)');
    expect(evidenceReviewSource).toContain("const pcgsGuideRow: [string, number] = ['PCGS CoinFacts', pcgsGuideValue];");
    expect(evidenceReviewSource).toContain('Guide Reference');
  });
});
