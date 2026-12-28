import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
const text = readFileSync(
  new URL("../client/src/pages/TestAI.tsx", import.meta.url),
  "utf8"
);
const file = ts.createSourceFile(
  "TestAI.tsx",
  text,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);
function input(side: "left" | "right") {
  let expression: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(file) === `${side}CardsightAiQuery` &&
      node.initializer &&
      ts.isCallExpression(node.initializer)
    )
      expression = node.initializer.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!expression) throw Error("Actual Cardsight input missing");
  const js = ts.transpileModule(
    `function value(leftSearchItem,leftItem,rightSearchItem,rightItem,visualProvider,VISUAL_DECISION_CONTRACT_VERSION){return ${expression.getText(file)};}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  return new Function(`${js};return value`)() as (
    ...args: unknown[]
  ) => Record<string, unknown>;
}
describe("Cardsight printing and graders refresh only affected category response caches", () => {
  it.each(["left", "right"] as const)(
    "%s refreshes populated and disabled known-card categories while preserving absent and other categories",
    side => {
      for (const [category, version] of [
        ["pokemon", "cardsight-pokemon-printing-discovery-v9"],
        ["sports_cards", "cardsight-card-graders-v6"],
        ["comics", "cardsight-current-market-context-v5"],
      ]) {
        const item = { title: "Synthetic target", category };
        expect(
          input(side)(item, item, item, item, "openai", "unchanged")
        ).toMatchObject({
          displayProtocolVersion: version,
          visualReviewVersion: "unchanged",
        });
        expect(
          input(side)(undefined, item, undefined, item, "openai", "unchanged")
        ).toMatchObject({
          displayProtocolVersion: version,
          visualReviewVersion: "unchanged",
        });
      }
      expect(
        input(side)(
          undefined,
          undefined,
          undefined,
          undefined,
          "openai",
          "unchanged"
        ).displayProtocolVersion
      ).toBe("cardsight-current-market-context-v5");
    }
  );
  it("preserves all legacy route protocols and accepts both new affected-category versions", () => {
    const router = readFileSync(
      new URL("./testAIRouter.ts", import.meta.url),
      "utf8"
    );
    const enumValue = router.match(
      /displayProtocolVersion: z\.enum\(\[([^\]]+)\]\)/
    )?.[1];
    for (const value of [
      "cardsight-provider-dedupe-v2",
      "cardsight-pokemon-discovery-v3",
      "cardsight-pokemon-identity-v4",
      "cardsight-current-market-context-v5",
      "cardsight-pokemon-series-artwork-v6",
      "cardsight-pokemon-printing-graders-v7",
      "cardsight-pokemon-ordinary-finish-v8",
      "cardsight-pokemon-printing-discovery-v9",
      "cardsight-card-graders-v6",
    ])
      expect(enumValue).toContain(`'${value}'`);
  });
});
