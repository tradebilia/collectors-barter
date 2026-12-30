import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  VISUAL_DECISION_CONTRACT_VERSION,
  EBAY_VISUAL_REVIEW_VERSION,
  SOLD_COMPS_VISUAL_REVIEW_VERSION,
  MERCARI_VISUAL_REVIEW_VERSION,
  candidateVisualFinalDecision,
} from '../shared/testAiVisualDecision';

const text = readFileSync(new URL('../client/src/pages/TestAI.tsx', import.meta.url), 'utf8');
const file = ts.createSourceFile('TestAI.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function declaration(name: string): ts.VariableDeclaration {
  let found: ts.VariableDeclaration | undefined;
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === name) found = node;
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!found) throw new Error(`Actual source declaration missing: ${name}`);
  return found;
}

const refreshed = 'visual-final-v33-comics';
describe('Pokémon title-field evidence refresh reaches the actual two-side source callers', () => {
  it('changes the shared response discriminator without changing final decision parsing', () => {
    expect(VISUAL_DECISION_CONTRACT_VERSION).toBe(refreshed);
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v25-pokemon-set');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v26-pokemon-name');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v27-pokemon-fields');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v28-pokemon-finish');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v29-pokemon-compact');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v30-item-desc');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v31-unopened');
    expect(VISUAL_DECISION_CONTRACT_VERSION).not.toBe('visual-final-v32-comics');
  });
  it.each([
    ['shared', VISUAL_DECISION_CONTRACT_VERSION, refreshed],
    ['eBay', EBAY_VISUAL_REVIEW_VERSION, `ebay-${refreshed}-sports-season-v4-bbce-box-v7`],
    ['Sold-Comps', SOLD_COMPS_VISUAL_REVIEW_VERSION, `sold-comps-${refreshed}-sports-season-v4-ba8-pokemon-find-v1`],
    ['Mercari', MERCARI_VISUAL_REVIEW_VERSION, `mercari-v6-single-coin-mint-${refreshed}-pokemon-find-v1-comics-q2-t1`],
  ])('%s keeps every existing source-specific suffix within the real eighty-character bound', (_name, actual, expected) => {
    expect(actual).toBe(expected);
    expect(actual.length).toBeLessThanOrEqual(80);
  });
  for (const side of ['left', 'right']) {
    it.each([
      ['EbayQuery', 'EBAY_VISUAL_REVIEW_VERSION'],
      ['SoldCompsQuery', 'SOLD_COMPS_VISUAL_REVIEW_VERSION'],
      ['MercariSoldCompsQuery', 'mercariVisualReviewVersion'],
      ['CardsightAiQuery', 'VISUAL_DECISION_CONTRACT_VERSION'],
      ['TheCardApiQuery', 'VISUAL_DECISION_CONTRACT_VERSION'],
    ])(`${side} %s uses the shared source version in populated and disabled inputs`, (suffix, owner) => {
      const init = declaration(`${side}${suffix}`).initializer;
      expect(init && ts.isCallExpression(init)).toBe(true);
      if (!init || !ts.isCallExpression(init)) throw new Error('Actual hook is not a call');
      const input = init.arguments[0];
      expect(ts.isConditionalExpression(input)).toBe(true);
      const values: string[] = [];
      function collect(node: ts.Node) {
        if (ts.isPropertyAssignment(node) && node.name.getText(file) === 'visualReviewVersion') {
          values.push(node.initializer.getText(file));
        }
        ts.forEachChild(node, collect);
      }
      collect(input);
      expect(values).toEqual([owner, owner]);
    });
  }
  it('Mercari local alias still resolves the single shared source owner', () => {
    expect(declaration('mercariVisualReviewVersion').initializer?.getText(file)).toBe('MERCARI_VISUAL_REVIEW_VERSION');
  });
  it.each(['match', 'no_match', 'inconclusive'] as const)('refresh cannot replace an actual deciding %s enum with explanatory prose', finalDecision => {
    expect(candidateVisualFinalDecision({
      visualReviewFinalDecision: 'match',
      visualExecution: {
        state: 'completed',
        attempts: [{ ordinal: 2, outcome: 'usable_review' }],
        identity: { finalDecision, decidingAttemptOrdinal: 2 },
      },
    })).toBe(finalDecision);
  });
});
