
## 2026-12-06 — Default unspecified comic printing to 1st printing

Rich confirmed that most comics are conventionally 1st printing unless the target explicitly specifies another printing. The observed false hard exclusion was caused by the generic declared-variant title rule: an eBay candidate titled `1st Printing` was rejected solely because the target title did not spell out a printing.

The comic identity filter now treats an omitted target printing as the conventional 1st printing, so an explicit candidate `1st Printing` declaration proceeds to visual review and can match. The change is scoped to comics and only suppresses the redundant default-value conflict. Explicit target printings remain strict: a target declared as 2nd Printing versus a candidate declared as 1st Printing is still a high-confidence hard conflict, with a clear `Comic printing differs` explanation. Explicit candidate later printings, reprints, facsimiles, variants, signatures, and other material identity conflicts remain protected by the existing gates.

Added focused regressions for the unspecified-target/1st-printing match and explicit 2nd-versus-1st conflict. The printing-focused tests pass **3/3** (including the existing printing regression). `pnpm check`, `pnpm build`, and `git diff --check` pass. The full `server/testAiVisualSourceFilter.test.ts` file reports **396/407** passing; its **11** failures are the existing unrelated Vintage Toys Board Game scoring expectations (New/renewed/factory-sealed completeness points), not this comic printing change.
