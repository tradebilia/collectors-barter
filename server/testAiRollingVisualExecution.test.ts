import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The model boundary is denied. Filter, selection, request-bound parser,
// adjudication, receipts and the rolling helper are real application modules.
vi.mock("./_core/llm", () => ({ invokeLLM: vi.fn() }));
import { invokeLLM } from "./_core/llm";
import * as analyzerResponse from "./testAiResponse";
import { runVisualReviewWindow } from "./testAiVisualReviewScheduler";
import {
  buildVisualTargetMetadata,
  filterVisualSourceCandidates,
  VISUAL_REVIEW_PER_CANDIDATE_TIMEOUT_MS,
  type VisualSourceCandidate,
  type VisualSourceReview,
} from "./testAiVisualSourceFilter";

const model = vi.mocked(invokeLLM);
type ModelResult = Awaited<ReturnType<typeof invokeLLM>>;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
// Advance only promise continuations, never a wall-clock or provider timer.
async function flush() { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); }
const textReply = (content: string): ModelResult => ({ id: "rolling-isolated", created: 0, model: "isolated",
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] });
const response = (verdict: VisualSourceReview["verdict"] = "match", patch: Partial<VisualSourceReview> = {}) => textReply(JSON.stringify({ reviews: [{
  // Deliberately wrong: the actual single-candidate parser must bind the request.
  candidateIndex: 999, verdict, confidence: "high", rationale: "The inspected item features correspond.", ...patch,
}] }));
const input = (count = 8): VisualSourceCandidate[] => Array.from({ length: count }, (_, index) => ({
  title: "Example collectible", saleId: `rolling-sale-${index}`, imageUrl: `https://example.invalid/rolling-${index}.jpg`,
}));
const run = (listings = input(), patch: Partial<Parameters<typeof filterVisualSourceCandidates>[0]> = {}) => filterVisualSourceCandidates({
  sourceRole: "marketplace", sourceLabel: "Rolling isolated fixture", visualProvider: "openai",
  targetImageUrl: "https://example.invalid/rolling-target.jpg", targetMetadata: "title=Example collectible; category=other", listings, ...patch,
});
const rows = (result: Awaited<ReturnType<typeof run>>) => [...result.listings, ...(result.contextListings ?? [])];
const rankProjection = (listings: VisualSourceCandidate[]) => listings.map(row => ({ saleId: row.saleId,
  score: row.metadataMatchScore, rank: row.metadataMatchRank, ordinal: row.metadataRanking?.ordinal,
  bindingRank: row.metadataRanking?.rank, populationSize: row.metadataRanking?.populationSize, scorerRole: row.metadataRanking?.scorerRole,
}));
function requestIndex(params: Parameters<typeof invokeLLM>[0]) {
  const match = JSON.stringify(params.messages).match(/CANDIDATE (\d+)(?::|\s)/);
  if (!match) throw new Error("Synthetic request must identify its own CANDIDATE index");
  return Number(match[1]);
}
function controlledModel() {
  const calls = new Map<number, Array<ReturnType<typeof deferred<ModelResult>>>>();
  const starts: number[] = [];
  const inFlight = new Set<number>();
  let maxInFlight = 0;
  model.mockImplementation(params => {
    const index = requestIndex(params);
    const pending = deferred<ModelResult>();
    const list = calls.get(index) ?? [];
    list.push(pending); calls.set(index, list); starts.push(index);
    // A candidate's retry must never overlap its own initial invocation.
    expect(inFlight.has(index)).toBe(false);
    inFlight.add(index); maxInFlight = Math.max(maxInFlight, inFlight.size);
    return pending.promise.finally(() => { inFlight.delete(index); });
  });
  return { calls, starts, inFlight, get maxInFlight() { return maxInFlight; },
    resolve(index: number, value = response(), attempt = 0) {
      const pending = calls.get(index)?.[attempt];
      expect(pending, `candidate ${index}, attempt ${attempt} must already be dispatched`).toBeDefined();
      pending!.resolve(value);
    },
  };
}

beforeEach(() => {
  model.mockReset();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Rolling fixture network denied"); }));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("actual rolling visual execution", () => {
  it("refills candidate 4 while candidate 0 remains pending and preserves reviews, rows and full-population ranks", async () => {
    const baseline = await run(input(), { targetImageUrl: null });
    const provider = controlledModel();
    let settled = false;
    const pending = run().then(result => { settled = true; return result; });
    await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3]);
    provider.resolve(1, response("match", { rationale: "Evidence belongs to request 1." }));
    await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3, 4]);
    expect(provider.inFlight.has(0)).toBe(true);
    expect(settled).toBe(false);
    // Continue filling through the fast worker, deliberately reversing results.
    for (const index of [4, 5, 6, 7]) {
      provider.resolve(index, response("match", { rationale: `Evidence belongs to request ${index}.` }));
      await flush();
    }
    expect(provider.starts).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(settled).toBe(false);
    for (const index of [3, 2, 0]) provider.resolve(index, response("match", { rationale: `Evidence belongs to request ${index}.` }));
    const result = await pending;
    expect(provider.maxInFlight).toBe(4);
    expect(provider.inFlight.size).toBe(0);
    expect(result.reviews.map(review => review.candidateIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(result.reviews.map(review => review.rationale)).toEqual(Array.from({ length: 8 }, (_, index) => `Evidence belongs to request ${index}.`));
    expect(rows(result).map(row => row.saleId)).toEqual(input().map(row => row.saleId));
    expect(rankProjection(rows(result))).toEqual(rankProjection(rows(baseline)));
    expect(new Set(rows(result).map(row => row.metadataRanking?.occurrenceKey)).size).toBe(8);
    expect(result.reviewedCount).toBe(8);
    expect(result.visualExecutionCounts).toMatchObject({ inputOccurrenceCount: 8, emittedOccurrenceCount: 8,
      selectedCandidateCount: 8, dispatchedCandidateCount: 8, responseReviewedCandidateCount: 8, selectedPendingCandidateCount: 0 });
    for (const row of rows(result)) expect(row.visualExecution).toMatchObject({ state: "completed",
      identity: { result: "match", origin: "visual" }, attempts: [{ ordinal: 1, stage: "initial", format: "json_schema", outcome: "usable_review" }] });
  });

  it.each(["medium", "high"] as const)("keeps a %s first match final even with gallery images and uncertain prose", async confidence => {
    const listings = input(6).map(row => ({ ...row, imageUrls: [row.imageUrl!, "https://example.invalid/gallery.jpg"] }));
    model.mockResolvedValue(response("match", { confidence, rationale: "The item matches; one background detail is unclear." }));
    const result = await run(listings);
    expect(model).toHaveBeenCalledTimes(6);
    expect(result.reviews.map(review => review.candidateIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const row of rows(result)) {
      expect(row.visualExecution?.attempts).toHaveLength(1);
      expect(row.visualAudit).toMatchObject({ initialVerdict: "match", initialConfidence: confidence, retryStatus: "not_needed", finalPass: "initial" });
      expect(row.visualAudit).not.toHaveProperty("retryVerdict");
    }
  });

  it("holds the worker throughout an unknown initial review and gallery retry, including an expired admission deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const listings = input(6);
    listings[1] = { ...listings[1], imageUrls: [listings[1].imageUrl!, "https://example.invalid/gallery-1.jpg"] };
    const provider = controlledModel();
    const pending = run(listings, { reviewDeadlineAt: 50 });
    await flush();
    provider.resolve(1, response("unreadable", { confidence: "low", rationale: "The primary image is unclear." }));
    await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3, 1]);
    expect(provider.calls.has(4)).toBe(false);
    expect(provider.inFlight.size).toBe(4);
    provider.resolve(2); await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3, 1, 4]);
    vi.setSystemTime(100);
    // Already admitted retry is not cancelled by the admission deadline.
    provider.resolve(1, response(), 1); await flush();
    expect(provider.calls.has(5)).toBe(false);
    for (const index of [0, 3, 4]) provider.resolve(index);
    const result = await pending;
    expect(provider.maxInFlight).toBe(4);
    const byId = new Map(rows(result).map(row => [row.saleId, row]));
    expect(byId.get("rolling-sale-1")?.visualExecution?.attempts.map(attempt => attempt.stage)).toEqual(["initial", "high_resolution_retry"]);
    expect(byId.get("rolling-sale-1")?.visualAudit).toMatchObject({ retryStatus: "performed", finalPass: "high_resolution_retry" });
    expect(byId.get("rolling-sale-1")?.visualExecution?.identity.result).toBe("match");
    expect(byId.get("rolling-sale-5")?.visualExecution).toMatchObject({ state: "selected_pending", reasonCode: "overall_deadline", attempts: [] });
    expect(result.reviewedCount).toBe(5);
    expect(result.deadlineReached).toBe(true);
  });

  it("blocks only unadmitted candidates on explicit mid-refill expiry, drains peers, and never approves held rows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const provider = controlledModel();
    let settled = false;
    const pending = run(input(), { reviewDeadlineAt: 50 }).then(result => { settled = true; return result; });
    await flush(); provider.resolve(1); await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3, 4]);
    vi.setSystemTime(50); provider.resolve(2); await flush();
    expect(settled).toBe(false);
    expect(provider.starts).toEqual([0, 1, 2, 3, 4]);
    for (const index of [0, 3, 4]) provider.resolve(index);
    const result = await pending;
    expect(result.status).toBe("completed_with_timeout");
    expect(result.deadlineReached).toBe(true);
    expect(result.timedOutCount).toBe(0);
    expect(result.reviews.map(review => review.candidateIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(result.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 5, responseReviewedCandidateCount: 5,
      selectedPendingCandidateCount: 3, timedOutCandidateCount: 0 });
    const held = rows(result).filter(row => !row.visualExecution?.attempts.length);
    expect(held.map(row => row.saleId)).toEqual(["rolling-sale-5", "rolling-sale-6", "rolling-sale-7"]);
    for (const row of held) {
      expect(row.visualExecution).toMatchObject({ state: "selected_pending", reasonCode: "overall_deadline", identity: { result: "not_established" } });
      expect(row.visualReviewStatus).toBe("not_reviewed");
      expect(row.identityApproval).toBeFalsy();
    }
    expect(rows(result)).toHaveLength(8);
  });

  it("does not fabricate deadline holds when the final admitted chains overrun with no remaining candidate", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const provider = controlledModel();
    const pending = run(input(6), { reviewDeadlineAt: 50 });
    await flush(); provider.resolve(1); await flush(); provider.resolve(2); await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3, 4, 5]);
    vi.setSystemTime(100);
    for (const index of [0, 3, 4, 5]) provider.resolve(index);
    const result = await pending;
    expect(result.status).toBe("applied");
    expect(result.deadlineReached).toBe(false);
    expect(result.timedOutCount).toBe(0);
    expect(rows(result).filter(row => row.visualExecution?.reasonCode === "overall_deadline")).toEqual([]);
    expect(result.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 6, responseReviewedCandidateCount: 6, selectedPendingCandidateCount: 0 });
  });

  it("enforces the ordinary 120-second admission deadline even without a caller deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const provider = controlledModel();
    const pending = run();
    await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3]);
    vi.setSystemTime(120_000);
    for (const index of [1, 3, 2, 0]) {
      provider.resolve(index); await flush();
    }
    const result = await pending;
    expect(provider.starts).toEqual([0, 1, 2, 3]);
    expect(provider.maxInFlight).toBe(4);
    expect(provider.inFlight.size).toBe(0);
    expect(result.status).toBe("completed_with_timeout");
    expect(result.deadlineReached).toBe(true);
    expect(result.timedOutCount).toBe(0);
    expect(result.visualExecutionCounts).toMatchObject({ selectedCandidateCount: 8, dispatchedCandidateCount: 4,
      responseReviewedCandidateCount: 4, selectedPendingCandidateCount: 4 });
    for (const row of rows(result).slice(4)) expect(row.visualExecution).toMatchObject({ state: "selected_pending", reasonCode: "overall_deadline", attempts: [], identity: { result: "not_established" } });
  });

  it.each(["match", "rough_match"] as const)("stops after the first completed window reaches three accepted %s results", async verdict => {
    const provider = controlledModel();
    const pending = run(input(24));
    await flush();
    // Drain the current 20-candidate window before checking the match target.
    for (let index = 1; index < 20; index += 1) {
      expect(provider.calls.has(index)).toBe(true);
      provider.resolve(index, response(verdict)); await flush();
    }
    expect(provider.starts).toEqual(Array.from({ length: 20 }, (_, index) => index));
    expect(provider.inFlight.has(0)).toBe(true);
    expect(provider.calls.has(20)).toBe(false);
    provider.resolve(0, response(verdict));
    await flush();
    expect(provider.starts).toEqual(Array.from({ length: 20 }, (_, index) => index));
    const result = await pending;
    expect(provider.maxInFlight).toBe(4);
    expect(provider.inFlight.size).toBe(0);
    expect(model).toHaveBeenCalledTimes(20);
    expect(result.reviewedCount).toBe(20);
    expect(result.reviews.map(review => review.candidateIndex)).toEqual(Array.from({ length: 20 }, (_, index) => index));
    expect(rows(result)).toHaveLength(24);
    expect(result.visualExecutionCounts).toMatchObject({ selectedCandidateCount: 24, dispatchedCandidateCount: 20,
      responseReviewedCandidateCount: 20, selectedPendingCandidateCount: 4 });
    for (const row of rows(result).slice(0, 20)) expect(row.visualExecution).toMatchObject({ state: "completed", reasonCode: "review_returned",
      attempts: [{ ordinal: 1, stage: "initial", format: "json_schema", outcome: "usable_review" }] });
    for (const row of rows(result).slice(20)) expect(row.visualExecution).toMatchObject({ reasonCode: "adaptive_match_target", attempts: [], identity: { result: "not_established" } });
    expect(rows(result).every(row => !row.identityApproval)).toBe(true);
    if (verdict === "rough_match") for (const row of rows(result).slice(0, 20)) expect(row.visualExecution?.identity).toMatchObject({ result: "manual_unknown", origin: "visual", reviewVerdict: "rough_match" });
  });

  it("caps the execution queue at thirty and retains unreviewed overflow", async () => {
    model.mockResolvedValue(response("mismatch", { rationale: "The artwork differs." }));
    const result = await run(input(32));
    expect(model).toHaveBeenCalledTimes(30);
    expect(result.reviews.map(review => review.candidateIndex)).toEqual(Array.from({ length: 30 }, (_, index) => index));
    expect(rows(result)).toHaveLength(32);
    expect(result.visualExecutionCounts).toMatchObject({ selectedCandidateCount: 32, dispatchedCandidateCount: 30,
      responseReviewedCandidateCount: 30, selectedPendingCandidateCount: 2 });
    expect(rows(result).filter(row => row.visualExecution?.reasonCode === "adaptive_window_limit")).toHaveLength(2);
  });

  it("marks a genuine deadline hold when a subsequent window still needs admission after the first window overruns", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const provider = controlledModel();
    const pending = run(input(24), { reviewDeadlineAt: 50 });
    await flush();
    for (let index = 1; index < 20; index += 1) {
      provider.resolve(index, response("mismatch", { rationale: "The artwork differs." })); await flush();
    }
    vi.setSystemTime(50);
    provider.resolve(0, response("mismatch", { rationale: "The artwork differs." }));
    const result = await pending;
    expect(provider.starts).toEqual(Array.from({ length: 20 }, (_, index) => index));
    expect(result.deadlineReached).toBe(true);
    expect(result.timedOutCount).toBe(0);
    expect(result.reviewedCount).toBe(20);
    expect(rows(result)).toHaveLength(24);
    for (const row of rows(result).slice(20)) expect(row.visualExecution).toMatchObject({ state: "selected_pending", reasonCode: "overall_deadline", attempts: [] });
  });

  it.each([JSON.stringify({ reviews: [] }), "ordinary malformed JSON"])("retains every rank through no-usable-decision fallback (%s), not a fatal parser throw", async content => {
    const baseline = await run(input(), { targetImageUrl: null });
    model.mockResolvedValue(textReply(content));
    const result = await run();
    expect(model).toHaveBeenCalledTimes(8);
    expect(result.status).toBe("provider_unavailable");
    expect(result.reviews).toEqual([]); expect(result.reviewedCount).toBe(0);
    expect(rankProjection(rows(result))).toEqual(rankProjection(rows(baseline)));
    expect(rows(result)).toHaveLength(8);
    expect(result.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 8, responseReviewedCandidateCount: 0, dispatchedWithoutResponseReviewCount: 8 });
    for (const row of rows(result)) {
      expect(row.visualExecution?.attempts.map(attempt => attempt.outcome)).toEqual(["no_decision"]);
      expect(row.identityApproval).toBeFalsy();
    }
  });

  it("keeps recovered timeout history separate from the existing terminal-timeout count", async () => {
    vi.useFakeTimers(); vi.setSystemTime(0);
    const counts = new Map<number, number>();
    model.mockImplementation(params => {
      const index = requestIndex(params);
      const attempt = (counts.get(index) ?? 0) + 1; counts.set(index, attempt);
      if (index === 0 && attempt === 2) return Promise.resolve(response());
      return new Promise((_resolve, reject) => params.signal?.addEventListener("abort", () => reject(new Error("isolated aborted provider")), { once: true }));
    });
    const pending = run(input(2));
    // A terminal initial provider failure also enables the existing gallery
    // recovery (two more formats), even for this one-image generic fixture.
    await flush();
    for (let stage = 0; stage < 4; stage += 1) {
      await vi.advanceTimersByTimeAsync(VISUAL_REVIEW_PER_CANDIDATE_TIMEOUT_MS);
    }
    const result = await pending;
    expect(result.timedOutCount).toBe(1);
    expect(result.visualExecutionCounts?.timedOutCandidateCount).toBe(2);
    expect(rows(result)[0].visualExecution?.attempts.map(attempt => attempt.outcome)).toEqual(["timed_out", "usable_review"]);
    expect(rows(result)[1].visualExecution?.attempts.map(attempt => attempt.outcome)).toEqual(["timed_out", "timed_out", "timed_out", "timed_out"]);
    expect(rows(result)[0].visualExecution?.identity.result).toBe("match");
    expect(rows(result)[1].visualExecution?.identity.result).toBe("manual_unknown");
  });

  it("drains actual admitted work after one deliberately injected unexpected parser fault before provider_unavailable snapshots receipts", async () => {
    const realParse = analyzerResponse.parseAnalyzerResponse;
    const sentinel = "CONTROLLED_FATAL_PARSER_FAULT";
    vi.spyOn(analyzerResponse, "parseAnalyzerResponse").mockImplementation(content => {
      if (content === sentinel) throw new Error("isolated unexpected parser fault");
      return realParse(content);
    });
    const provider = controlledModel();
    let settled = false;
    const pending = run().then(result => { settled = true; return result; });
    await flush();
    provider.resolve(1, textReply(sentinel)); await flush();
    expect(provider.starts).toEqual([0, 1, 2, 3]);
    expect(settled).toBe(false);
    provider.resolve(2); await flush();
    expect(provider.calls.has(4)).toBe(false);
    expect(settled).toBe(false);
    provider.resolve(3); await flush();
    expect(settled).toBe(false);
    provider.resolve(0);
    const result = await pending;
    expect(provider.inFlight.size).toBe(0);
    expect(result.status).toBe("provider_unavailable");
    expect(result.reviews).toEqual([]); expect(result.reviewedCount).toBe(0);
    expect(result.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 4, responseReviewedCandidateCount: 3, selectedPendingCandidateCount: 4 });
    expect(rows(result).every(row => !row.identityApproval && row.visualExecution?.identity.result !== "match")).toBe(true);
    const snapshot = JSON.stringify(result);
    await flush();
    expect(JSON.stringify(result)).toBe(snapshot);
    expect(provider.starts).toEqual([0, 1, 2, 3]);
  });

  it("uses a bounded sold-source budget and the native contextual cap without manufactured admitted-sales counts", async () => {
    const details = { gameTitle: "Metroid", platform: "NES", completeInBox: "Yes", sealed: "No" };
    const metadata = buildVisualTargetMetadata({ title: "Metroid NES CIB", category: "video_games", itemType: "game", isGraded: false, fullItemDetails: details });
    const listings = input(12).map(row => ({ ...row, title: "Metroid NES CIB", isGraded: false, fullItemDetails: details }));
    model.mockResolvedValue(response("match", { visualEvidence: { slabVisible: false, rawOrLooseVisible: true, identityMatches: true, artworkMatches: true } }));
    const sold = await run(listings, { targetMetadata: metadata, reviewBudgetRole: "sold_source" });
    expect(sold.reviewBudget).toMatchObject({ existingScoreBandCap: 4, requestedSelectionBudget: 5, eligibleImageBearingCount: 12,
      selectedCount: 5, queuedCount: 5, admittedCurrentSalesCount: null, verifiedCurrentSalesDeficit: null });
    expect(model).toHaveBeenCalledTimes(5);
    expect(sold.visualExecutionCounts).toMatchObject({ selectedCandidateCount: 5, dispatchedCandidateCount: 5,
      responseReviewedCandidateCount: 5, selectedPendingCandidateCount: 0 });
    expect(rows(sold)).toHaveLength(12);
    expect(rows(sold).every(row => !row.identityApproval)).toBe(true);
    model.mockClear();
    const context = await run(listings, { targetMetadata: metadata, reviewBudgetRole: "context" });
    expect(context.reviewBudget).toBeUndefined(); expect(model).toHaveBeenCalledTimes(4);
    expect(context.visualExecutionCounts).toMatchObject({ selectedCandidateCount: 4, dispatchedCandidateCount: 4,
      responseReviewedCandidateCount: 4, selectedPendingCandidateCount: 0 });
    expect(rows(context)).toHaveLength(12);
    expect(rows(context).every(row => !row.identityApproval)).toBe(true);
  });

  it("keeps deadline and receipt state independent across concurrent actual-filter invocations", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0);
    const provider = controlledModel();
    const first = run(input(6), { reviewDeadlineAt: 50 });
    await flush();
    const expired = await run(input(6), { sourceLabel: "Separately expired invocation", reviewDeadlineAt: 0 });
    expect(expired.deadlineReached).toBe(true);
    expect(expired.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 0, selectedPendingCandidateCount: 6 });
    expect(provider.starts).toEqual([0, 1, 2, 3]);
    for (const index of [1, 4, 5, 2, 3, 0]) { provider.resolve(index); await flush(); }
    const result = await first;
    expect(result.deadlineReached).toBe(false);
    expect(result.visualExecutionCounts).toMatchObject({ dispatchedCandidateCount: 6, selectedPendingCandidateCount: 0 });
    expect(rows(result).every(row => row.visualExecution?.identity.result === "match")).toBe(true);
    expect(rows(expired).every(row => row.visualExecution?.attempts.length === 0 && row.visualExecution?.identity.result === "not_established")).toBe(true);
    expect(rows(result)[0].metadataRanking?.populationId).not.toBe(rows(expired)[0].metadataRanking?.populationId);
  });
});

describe("unmocked complete-chain rolling helper", () => {
  it("limits four complete callbacks, refills on settlement, and buffers outcomes in input order", async () => {
    const gates = Array.from({ length: 8 }, () => deferred<number>());
    const starts: number[] = []; let active = 0; let peak = 0;
    const canAdmit = vi.fn(() => true);
    const pending = runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4, 5, 6, 7], canAdmit,
      reviewCandidate: async index => { starts.push(index); active += 1; peak = Math.max(peak, active);
        try { return await gates[index].promise; } finally { active -= 1; } },
    });
    expect(starts).toEqual([0, 1, 2, 3]);
    gates[1].resolve(11); await flush(); expect(starts).toEqual([0, 1, 2, 3, 4]);
    for (const index of [4, 5, 6, 7]) { gates[index].resolve(index + 10); await flush(); }
    expect(active).toBe(3);
    for (const index of [3, 2, 0]) gates[index].resolve(index + 10);
    expect(await pending).toEqual({ results: [10, 11, 12, 13, 14, 15, 16, 17], admittedCount: 8, deadlineReached: false });
    expect(peak).toBe(4); expect(active).toBe(0); expect(canAdmit).toHaveBeenCalledTimes(8);
  });

  it("stops every worker and drains on a false admission predicate", async () => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const starts: number[] = []; let allow = true; let settled = false;
    const pending = runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4, 5], canAdmit: () => allow,
      reviewCandidate: index => { starts.push(index); return gates[index].promise; },
    }).then(result => { settled = true; return result; });
    gates[1].resolve(1); await flush(); expect(starts).toEqual([0, 1, 2, 3, 4]);
    allow = false; gates[2].resolve(2); await flush(); expect(settled).toBe(false);
    for (const index of [0, 3, 4]) gates[index].resolve(index);
    expect(await pending).toEqual({ results: [0, 1, 2, 3, 4], admittedCount: 5, deadlineReached: true });
    expect(starts).toEqual([0, 1, 2, 3, 4]);
  });

  it("checks admission before each initial claim rather than once for the four-worker launch", async () => {
    const gate = deferred<number>(); let allow = true;
    const starts: number[] = []; let settled = false;
    const pending = runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4], canAdmit: () => allow,
      reviewCandidate: index => { starts.push(index); allow = false; return gate.promise; },
    }).then(result => { settled = true; return result; });
    await flush(); expect(starts).toEqual([0]); expect(settled).toBe(false);
    gate.resolve(9);
    expect(await pending).toEqual({ results: [9], admittedCount: 1, deadlineReached: true });
  });

  it.each([undefined, null, false, 0, "", new Error("first fatal")])("drains and rethrows callback fatal values without truthiness shortcuts (%s)", async fatal => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const starts: number[] = []; let settled = false;
    const pending = runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4, 5], canAdmit: () => true,
      reviewCandidate: index => { starts.push(index); return gates[index].promise; },
    }).then(value => { settled = true; return { ok: true, value }; }, error => { settled = true; return { ok: false, error }; });
    gates[1].reject(fatal); await flush(); expect(settled).toBe(false);
    gates[2].reject(new Error("later fatal")); await flush();
    gates[3].resolve(3); await flush(); expect(settled).toBe(false);
    gates[0].resolve(0);
    expect(await pending).toEqual({ ok: false, error: fatal });
    expect(starts).toEqual([0, 1, 2, 3]);
  });

  it("drains admitted callbacks when the next admission predicate unexpectedly throws", async () => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const starts: number[] = []; let failAdmission = false; let settled = false;
    const fatal = new Error("controlled admission fault");
    const pending = runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4, 5], canAdmit: () => { if (failAdmission) throw fatal; return true; },
      reviewCandidate: index => { starts.push(index); return gates[index].promise; },
    }).then(() => { settled = true; return undefined; }, error => { settled = true; return error; });
    failAdmission = true; gates[1].resolve(1); await flush();
    expect(settled).toBe(false); expect(starts).toEqual([0, 1, 2, 3]);
    for (const index of [2, 3, 0]) gates[index].resolve(index);
    expect(await pending).toBe(fatal); expect(starts).toEqual([0, 1, 2, 3]);
  });

  it("has invocation-owned stop state and never checks admission for an empty queue", async () => {
    const denied = vi.fn(() => false); const emptyReview = vi.fn(async () => 1);
    expect(await runVisualReviewWindow({ candidates: [], canAdmit: denied, reviewCandidate: emptyReview })).toEqual({ results: [], admittedCount: 0, deadlineReached: false });
    expect(denied).not.toHaveBeenCalled(); expect(emptyReview).not.toHaveBeenCalled();
    const gate = deferred<number>();
    const first = runVisualReviewWindow({ candidates: [1, 2], canAdmit: () => true, reviewCandidate: () => gate.promise }).catch(error => error);
    const second = runVisualReviewWindow({ candidates: [3, 4, 5], canAdmit: () => true, reviewCandidate: async index => index });
    gate.reject("only first invocation fails");
    expect(await first).toBe("only first invocation fails");
    expect(await second).toEqual({ results: [3, 4, 5], admittedCount: 3, deadlineReached: false });
  });
});
