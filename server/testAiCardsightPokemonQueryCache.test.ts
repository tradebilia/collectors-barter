import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
  it.each(['left', 'right'] as const)('%s invalidates stale final asking-context responses for both card categories', side => {
    const evaluate = queryInput(side);
    for (const category of ['pokemon', 'sports_cards']) {
      const item = { title: 'Synthetic target', category, grade: '7', certificationCompany: 'BGS', itemDetails: '{}',
        itemType: 'single_card', primaryPhotoUrl: 'https://synthetic.invalid/target.jpg' };
      const packet = evaluate(item, item, item, item, 'openai', 'synthetic-visual-contract');
      expect(packet).toMatchObject({ category, grade: '7', certificationCompany: 'BGS', itemDetails: '{}',
        imageUrl: item.primaryPhotoUrl, visualReviewVersion: 'synthetic-visual-contract',
        displayProtocolVersion: category === 'pokemon' ? 'cardsight-pokemon-series-artwork-v6' : 'cardsight-current-market-context-v5' });
    }
  });
  it.each(['left', 'right'] as const)('%s uses the actual inventory category rather than a stale search category', side => {
    const stale = { title: 'Synthetic target', category: 'sports_cards' };
    const current = { category: 'pokemon' };
    expect(queryInput(side)(stale, current, stale, current, 'openai', 'contract')).toMatchObject({
      category: 'pokemon', displayProtocolVersion: 'cardsight-pokemon-series-artwork-v6' });
  });
  it.each(['left', 'right'] as const)('%s versions the disabled empty query input too', side => {
    expect(queryInput(side)(undefined, undefined, undefined, undefined, 'openai', 'contract')).toEqual({
      title: '', category: 'unknown', visualReviewVersion: 'contract', displayProtocolVersion: 'cardsight-current-market-context-v5' });
  });
  it.each(['left', 'right'] as const)('%s versions disabled known-Pokémon input without changing Sports Cards', side => {
    for (const category of ['pokemon', 'sports_cards']) {
      const item = { category };
      expect(queryInput(side)(undefined, item, undefined, item, 'openai', 'contract')).toEqual({
        title: '', category: 'unknown', visualReviewVersion: 'contract',
        displayProtocolVersion: category === 'pokemon' ? 'cardsight-pokemon-series-artwork-v6' : 'cardsight-current-market-context-v5' });
    }
  });
});

// Execute and render the actual source panel, not a copied empty-state predicate.
// Child sections are inert here; the acquisition explanation belongs to this panel.
function sourcePanel(data: Record<string, unknown>) {
  const node = file.statements.find(statement => ts.isFunctionDeclaration(statement)
    && statement.name?.text === 'CardsightAiSection');
  if (!node) throw new Error('Actual Cardsight source panel not found');
  const js = ts.transpileModule(node.getText(file), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  } }).outputText;
  const child = () => null;
  const component = new Function('React', 'Spinner', 'MarketplaceVisualReview', 'PokemonProviderFieldGrid',
    'AnalyzerUseLine', 'formatCandidateDisplayPrice', `${js}; return CardsightAiSection;`)(
    React, child, child, child, child, () => 'unavailable');
  return renderToStaticMarkup(React.createElement(component, {
    item: { category: 'pokemon', grade: '10', gradingCompany: 'PSA' }, side: 'left', isLoading: false, data,
  }));
}
describe('Actual Cardsight panel acquisition explanations', () => {
  const selected = { card: { id: 'synthetic-magikarp', name: 'Magikarp & Wailord-GX' } };
  const empty = 'The exact provider partition returned no price or active-market records';
  it('does not describe an unresolved partition as a successful empty market request', () => {
    const html = sourcePanel({ status: 'review_required', selected, parallel: { status: 'review_required' },
      raw: { pricing: null, marketplace: null } });
    expect(html).toContain('did not request market or population data');
    expect(html).not.toContain(empty);
    expect(html).not.toContain('No pricing records were returned.');
    expect(html).not.toContain('No exact-grade active marketplace listings were returned.');
  });
  it('does not call a failed provider endpoint an empty successful partition', () => {
    const html = sourcePanel({ status: 'partial', selected, parallel: { status: 'base' },
      diagnostics: { pricingStatus: 503, marketplaceStatus: 503, marketplaceExactStatus: 503 } });
    expect(html).not.toContain(empty);
  });
  it('reports successful empty endpoints as empty only after they actually ran', () => {
    const html = sourcePanel({ status: 'success', selected, parallel: { status: 'base' },
      diagnostics: { pricingStatus: 200, marketplaceStatus: 200, marketplaceExactStatus: 200 } });
    expect(html).toContain(empty);
  });
});
