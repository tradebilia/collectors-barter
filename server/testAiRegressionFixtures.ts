import fs from 'node:fs';
import path from 'node:path';

export type RegressionKind = 'known_good' | 'known_bad';
export type RegressionDestination = 'valuation' | 'current_market_context' | 'historic_market_context' | 'hard_exclusion';

export type RegressionFixture = {
  schemaVersion: 1;
  id: string;
  category: string;
  itemType: string;
  kind: RegressionKind;
  reference: { summary: string; sourceType: string; sourceNote?: string };
  target: { title: string; itemDetails: Record<string, unknown>; grade?: string | number | null; certificationCompany?: string | null };
  candidate: RegressionFixture['target'] & {
    sourceMode: 'sold' | 'active' | 'historic';
    marketSource: string;
    metadataMatchScore: number;
    visualReview?: {
      verdict: 'match' | 'rough_match' | 'mismatch' | 'unreadable';
      confidence: 'high' | 'medium' | 'low';
      rationale: string;
      visualDifferences: unknown[];
      visualEvidence: Record<string, unknown>;
    };
  };
  expected: { identity: 'match' | 'exclude'; destination: RegressionDestination; reasonCode?: string; ui: { code: string; label: string; reasonIncludes: string[] } };
};

const fixtureRoot = path.resolve(import.meta.dirname, 'fixtures', 'test-ai-regressions');

function fail(file: string, message: string): never {
  throw new Error(`Invalid Test AI regression fixture ${file}: ${message}`);
}

export function validateRegressionFixture(value: unknown, file = '<inline>'): RegressionFixture {
  if (!value || typeof value !== 'object') fail(file, 'expected an object');
  const fixture = value as Partial<RegressionFixture>;
  if (fixture.schemaVersion !== 1) fail(file, 'schemaVersion must be 1');
  if (!fixture.id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fixture.id)) fail(file, 'id must be stable kebab-case');
  for (const key of ['category', 'itemType', 'kind', 'reference', 'target', 'candidate', 'expected'] as const) {
    if (fixture[key] === undefined || fixture[key] === null) fail(file, `missing ${key}`);
  }
  if (fixture.kind !== 'known_good' && fixture.kind !== 'known_bad') fail(file, 'kind must be known_good or known_bad');
  if (!fixture.target?.title || typeof fixture.target.itemDetails !== 'object') fail(file, 'target requires title and object itemDetails');
  if (!fixture.candidate?.title || typeof fixture.candidate.itemDetails !== 'object') fail(file, 'candidate requires title and object itemDetails');
  if (!['sold', 'active', 'historic'].includes(fixture.candidate.sourceMode ?? '')) fail(file, 'candidate.sourceMode is invalid');
  if (!fixture.candidate.marketSource || typeof fixture.candidate.marketSource !== 'string') fail(file, 'candidate.marketSource is required');
  if (!Number.isFinite(fixture.candidate.metadataMatchScore)) fail(file, 'candidate.metadataMatchScore must be numeric');
  if (!fixture.expected || !['match', 'exclude'].includes(fixture.expected.identity ?? '')) fail(file, 'expected.identity is invalid');
  if (!['valuation', 'current_market_context', 'historic_market_context', 'hard_exclusion'].includes(fixture.expected.destination ?? '')) fail(file, 'expected.destination is invalid');
  if (!fixture.expected.ui?.code || !fixture.expected.ui.label || !Array.isArray(fixture.expected.ui.reasonIncludes)) fail(file, 'expected.ui requires code, label, and reasonIncludes');
  if (fixture.kind === 'known_good' && fixture.expected.identity !== 'match') fail(file, 'known_good fixtures must expect identity match');
  if (fixture.kind === 'known_bad' && fixture.expected.destination !== 'hard_exclusion') fail(file, 'known_bad fixtures must expect hard exclusion');
  return fixture as RegressionFixture;
}

export function loadRegressionFixtures(): RegressionFixture[] {
  return fs.readdirSync(fixtureRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((categoryDirectory) => {
    const directory = path.join(fixtureRoot, categoryDirectory.name);
    return fs.readdirSync(directory).filter((name) => name.endsWith('.json')).sort().map((name) => {
      const file = path.join(directory, name);
      return validateRegressionFixture(JSON.parse(fs.readFileSync(file, 'utf8')), file);
    });
  });
}

/** Backward-compatible category-specific view for focused tooling. */
export function loadComicRegressionFixtures(): RegressionFixture[] {
  return loadRegressionFixtures().filter((fixture) => fixture.category === 'comics');
}
