import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('TestAI.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function hook(name: string): string {
  let text = '';
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name) text = node.initializer?.getText(tree) ?? '';
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return text;
}

describe('ComicConnect native query and image presentation contract', () => {
  it.each(['left', 'right'])('binds the %s query to its real target photo and selected visual provider', side => {
    const query = hook(`${side}ComicConnectQuery`);
    expect(query).toContain(`imageUrl: ${side}Item?.primaryPhotoUrl`);
    expect(query).toContain('visualProvider');
    expect(query).toContain("comicConnectQueryVersion: 'comicconnect-native-v2-no-title-year'");
    expect(query).toContain(`condition: ${side}SearchItem.condition`);
    expect(query).toContain(`itemType: ${side}SearchItem.itemType`);
    expect(query).toContain(`!${side}IsCollectionLot`);
    expect(query).toContain(`${side}SourcesEnabled.has('comicconnect')`);
  });
  it('renders the candidate photo in the source panel alongside actual comparison fields', () => {
    const panel = source.slice(source.indexOf('function ComicConnectSection('), source.indexOf('function CategoryMarketSummaryPanel('));
    expect(panel).toContain('<TestAiComicConnectCandidateImage src={record.imageUrl} imageUrls={record.imageUrls}');
    expect(panel).toContain('Candidate image unavailable');
    expect(panel).toContain('<MetadataComparisonTable listing={record}');
    expect(panel).toContain('<VisualDifferenceList listing={record}');
    expect(panel).toContain('record.reportedGrade ?? record.grade');
  });
  it('does not widen native caps or promote the source checklist', () => {
    const left = hook('leftComicConnectQuery');
    expect(left).not.toContain('reviewAllImageBearingCandidates');
    const confirmed = hook('SOURCE_COVERAGE_CONFIRMED_MATCHES');
    expect(confirmed).not.toContain('comics:comicconnect');
    expect(confirmed).toContain('comics:hakes');
    expect(confirmed).toContain('comics:goldin');
  });
});
