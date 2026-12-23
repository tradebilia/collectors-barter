import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
const text = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
const file = ts.createSourceFile('TestAI.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function queryInput(side: 'left' | 'right') {
  let expression: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === `${side}CardsightAiQuery`
      && node.initializer && ts.isCallExpression(node.initializer)) expression = node.initializer.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!expression) throw Error('Actual Cardsight query not found');
  const body = `function input(leftSearchItem, leftItem, rightSearchItem, rightItem, visualProvider, VISUAL_DECISION_CONTRACT_VERSION) { return ${expression.getText(file)}; }`;
  const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(`${js}; return input;`)() as (...args: unknown[]) => Record<string, unknown>;
}
describe('Actual both-side Cardsight Pokémon request cache boundary', () => {
  it.each(['left', 'right'] as const)('%s invalidates Pokémon without changing Sports Cards', side => {
    const evaluate = queryInput(side);
    for (const category of ['pokemon', 'sports_cards']) {
      const item = { title: 'Synthetic target', category, grade: '7', certificationCompany: 'BGS', itemDetails: '{}',
        itemType: 'single_card', primaryPhotoUrl: 'https://synthetic.invalid/target.jpg' };
      const packet = evaluate(item, item, item, item, 'openai', 'synthetic-visual-contract');
      expect(packet).toMatchObject({ category, grade: '7', certificationCompany: 'BGS', itemDetails: '{}',
        imageUrl: item.primaryPhotoUrl, visualReviewVersion: 'synthetic-visual-contract',
        displayProtocolVersion: category === 'pokemon' ? 'cardsight-pokemon-discovery-v3' : 'cardsight-provider-dedupe-v2' });
    }
  });
  it.each(['left', 'right'] as const)('%s uses the actual inventory category rather than a stale search category', side => {
    const stale = { title: 'Synthetic target', category: 'sports_cards' };
    const current = { category: 'pokemon' };
    expect(queryInput(side)(stale, current, stale, current, 'openai', 'contract')).toMatchObject({
      category: 'pokemon', displayProtocolVersion: 'cardsight-pokemon-discovery-v3' });
  });
});
