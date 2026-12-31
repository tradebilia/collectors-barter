import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import ts from 'typescript';

const forbidden = vi.hoisted(() => ({ db: vi.fn(() => { throw new Error('Parse.bot removal regression forbids DB access'); }) }));
vi.mock('./db', () => ({ getDb: forbidden.db, requireDb: forbidden.db }));
import { testAIRouter } from './testAIRouter';
import { getEligibleTestAiSources } from '../shared/testAiSourceApplicability';
import { buildVisualTargetMetadata } from './testAiVisualSourceFilter';

const baseline = JSON.parse(readFileSync(new URL('./fixtures/parsebot-removal-baseline.json', import.meta.url), 'utf8')) as {
  baselineCommit: string; removedSources: string[]; removedProcedures: string[];
  uiDefinitions: Record<string, string>; procedures: Record<string, string>; applicability: Record<string, string>;
  retainedBuildManifestHash: string;
};
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function declaration(path: string, name: string) {
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let initializer: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) initializer = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source); expect(initializer).toBeDefined();
  return { source, initializer: initializer! };
}
function objectFingerprint(path: string, name: string, router = false) {
  const { source, initializer } = declaration(path, name);
  const object = (router ? (initializer as ts.CallExpression).arguments[0] : initializer) as ts.ObjectLiteralExpression;
  expect(ts.isObjectLiteralExpression(object)).toBe(true);
  let spread = 0;
  return Object.fromEntries(object.properties.map(property => [property.name?.getText(source) ?? `__spread_${spread++}`, digest(property.getText(source))]));
}
const without = (record: Record<string, string>, removed: string[]) => Object.fromEntries(Object.entries(record).filter(([id]) => !removed.includes(id)));
afterEach(() => { expect(forbidden.db).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Parse.bot-only API removal', () => {
  it('removes the sixteen Parse.bot procedures plus subsequently retired Wikidata, retaining independent bodies', () => {
    const expected = without(baseline.procedures, [...baseline.removedProcedures, 'getWikidataMetadata']);
    expect(Object.keys(expected)).toHaveLength(37);
    expect(objectFingerprint('server/testAIRouter.ts', 'testAIRouter', true)).toEqual(expected);
    expect(Object.keys(testAIRouter._def.procedures).sort()).toEqual(Object.keys(expected).sort());
  });
  it('removes the eleven Parse.bot UI definitions plus subsequently retired Wikidata, retaining other definitions', () => {
    expect(objectFingerprint('client/src/pages/TestAI.tsx', 'DATA_SOURCES')).toEqual(without(baseline.uiDefinitions, [...baseline.removedSources, 'wikidata']));
  });
  it('removes the eleven eligibility definitions plus subsequently retired Wikidata, retaining independent policies', () => {
    const { source, initializer } = declaration('shared/testAiSourceApplicability.ts', 'TEST_AI_SOURCE_APPLICABILITY');
    const actual = Object.fromEntries((initializer as ts.ArrayLiteralExpression).elements.map(element => {
      const id = (element as ts.ObjectLiteralExpression).properties.find(property => property.name?.getText(source) === 'sourceId') as ts.PropertyAssignment;
      return [(id.initializer as ts.StringLiteral).text, digest(element.getText(source))];
    }));
    expect(actual).toEqual(without(baseline.applicability, [...baseline.removedSources, 'wikidata']));
  });
  it.each(baseline.removedProcedures)('rejects stale direct calls to %s without HTTP or DB access', async name => {
    const fetch = vi.fn(() => { throw new Error('No HTTP allowed for a removed API'); }); vi.stubGlobal('fetch', fetch);
    const caller = testAIRouter.createCaller({ user: { id: 1, role: 'admin' } as any, req: {} as any, res: {} as any });
    await expect((caller as any)[name]({ title: '1987 O-Pee-Chee Hockey Box', category: 'sports_cards', certNumber: '12345' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['sports_cards', 'pokemon', 'comics', 'coins', 'video_games', 'stamps', 'autographs', 'music', 'movies', 'vintage_toys'])('cannot select a Parse.bot source for %s', category => {
    for (const gradingCompany of ['PSA', 'BGS', 'SGC', 'CGC', 'PCGS', 'NGC']) {
      const ids = getEligibleTestAiSources({ category, gradingCompany, hasTitle: true }).map(source => source.sourceId);
      expect(ids.some(id => baseline.removedSources.includes(id))).toBe(false);
    }
  });
  it('removes every dedicated Parse.bot HTTP adapter rather than just hiding buttons', () => {
    for (const name of ['parseMarketData', 'parseAuctionMarketData', 'parseComcMarketData', 'parse130PointMarketData']) {
      expect(existsSync(new URL(`./${name}.ts`, import.meta.url)), name).toBe(false);
    }
    const server = new URL('./', import.meta.url);
    for (const name of readdirSync(server).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))) {
      expect(readFileSync(new URL(name, server), 'utf8'), name).not.toContain('api.parse.bot');
    }
    expect(read('server/testAIRouter.ts')).not.toContain('PARSE_BOT_API_KEY');
    expect(read('server/apiProviderHealth.ts')).not.toContain('PARSE_BOT_API_KEY');
  });
  it('removes only the eight deleted Parse.bot adapter paths from the build manifest', () => {
    const manifest = JSON.parse(read('scripts/source-fingerprint-manifest.json')) as string[];
    expect(digest(JSON.stringify(manifest))).toBe(baseline.retainedBuildManifestHash);
    for (const path of manifest) expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(true);
  });
  it.each(['PSA', 'BGS', 'SGC', 'CGC'])('preserves %s as grading metadata rather than deleting company support', company => {
    const metadata = buildVisualTargetMetadata({ title: 'Graded collectible', category: company === 'CGC' ? 'comics' : 'sports_cards',
      itemType: company === 'CGC' ? 'single_comic' : 'single_card', certificationCompany: company, grade: '10', itemDetails: JSON.stringify({ isGraded: 'Yes' }) });
    expect(metadata).toContain(`certificationCompany=${company}`);
    expect(metadata).toContain('grade=10');
  });
});
