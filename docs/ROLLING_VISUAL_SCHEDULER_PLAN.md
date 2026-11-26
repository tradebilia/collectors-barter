# Rolling visual-review scheduler: approved development plan

Approved by Rich on 26 November 2026 after the fixed-batch versus rolling-worker discussion. Baseline: `98feedd0a605d872acc963960937f12c9b9f4940`, branch `dev/test-ai-matching-2026-11-10`. Isolated development only; no publishing or production-domain changes.

## Goal and scope

Replace the inner four-candidate `Promise.all` batch barriers with four rolling complete-candidate workers inside each existing 20-candidate window. When a complete chain settles, its worker claims the next candidate in the already selected priority queue. This removes intermediate idle slots, not the need to wait for the last admitted chain before final output.

The change must not alter candidate selection, full-population ranking, scoring, numerical caps, models, prompts, response formats, initial-match acceptance, retry predicates, image selection, visual/grade/mint requirements, financial admission, signing or target/source/image bindings. It must not combine multiple candidates into one model prompt. The previously discussed narrower mismatch retry rule and lower reasoning effort are NOT part of this implementation.

## Scheduling and ordered output

A dependency-free server-owned helper runs at most four candidate callbacks concurrently. Each callback owns its entire initial call, permitted response-format recovery, image preparation, existing visual retry/third-stage behavior where applicable, and final candidate result. The slot is held until the callback actually settles. Queue time stays outside the existing model invocation timeout.

Complete outcomes are buffered by original queue position. Only after the window drains are the existing review append order, error precedence, terminal-error timeout count and completed-candidate bookkeeping applied. Unstarted candidates are not counted as reviewed and receive existing explicit holds. All original candidate rows and ranking bindings remain visible.

The next 20-candidate window cannot start before the existing finalized match-or-rough-match stop check; the existing sold-source budget exception remains unchanged. No early stop based on response-completion order is introduced.

## Deadline contract

The existing absolute admission deadline is checked immediately before each worker claims another candidate. If it has expired, stop new admissions and drain already admitted chains under their existing per-invocation limits. Do not introduce hard overall cancellation, shorten stage timeouts, suppress admitted retries, or approve incomplete evidence. Set `deadlineReached` only when an available candidate is actually blocked by this admission check, including subsequent windows. If the final admitted chains finish after the deadline and no further candidate needs admission, do not invent a held-candidate deadline event.

This intentionally changes dispatch timing and possibly the admitted population around a deadline: rolling refill may start later queue entries that the old four-candidate barrier would not reach. Ordered output does not undo that difference. Numerical limits and visual-admission requirements remain intact.

## Unexpected-failure contract

Ordinary caught provider failures remain existing returned candidate outcomes. If a candidate callback or admission check unexpectedly throws, immediately stop new admissions across every worker. Observe and drain all already admitted work, then rethrow the first observed fatal error into the existing all-or-nothing provider-unavailable boundary. Do not salvage partial approvals or return while admitted callbacks can still mutate receipt evidence. A fatal value of `undefined`, `null` or another falsey primitive is still fatal.

Draining intentionally differs from the old immediate `Promise.all` rejection: failure return may be later, and refill may already have admitted more candidates before the fault. This is explicitly documented rather than represented as universally identical scheduling. Existing provider cancellation/timeout behavior is preserved; no automatic restart or global cancellation redesign is included.

## Stages and checks

1. Preflight: read current handoff/contracts; refresh canonical main read-only; verify clean approved branch; preserve an untouched baseline outside the app. Seven requested project-analysis documents and the shared project directory were unavailable; actual handoff and executable contracts are the available sources. Canonical main refresh: 359 local-ahead, zero incoming; no merge/reset/push.
2. Add dependency-free rolling-window helper and scheduler-only wiring. Keep the candidate callback byte-identical except its scheduling wrapper.
3. Write helper and actual visual-executor regressions for rolling refill, four-chain occupancy across retries, input order, first-match finality, window stops, queue caps, deadlines, no-decision fallback, terminal versus recovered timeouts, fatal stop/drain, and independent concurrent invocations. Test synthetic provider/image/clock boundaries only; prohibit real database/provider/model/network access.
4. Run new tests, retained visual/market-admission/ranking/signature regressions and compare failures with the untouched baseline. Run production and new-test TypeScript, external production compilation, independent corrective review, diff and fingerprint checks, and preview readiness. A health check is not a substitute for tests.
5. Append completion handoff; save one development checkpoint only after validation. No GitHub push, main changes, database operations, migrations, seeds, credential/provider-configuration changes, publication or domain attachment.

## Performance claim boundary

Existing recorded six-chain service-time arithmetic estimates about 6.8 seconds less elapsed visual waiting (45.3 toward 38.5 seconds), with the full eBay request conditionally 83.3 toward 76.4 seconds. It holds queue order, every attempt and service duration fixed, assumes no deadline/fatal cutoff, and uses inferred source/timestamp chain association. It is not an achieved live speedup. Validate scheduling with deterministic tests; any future live latency/accuracy claim requires matched provider runs and must distinguish run variation from causal gain.
