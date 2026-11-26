import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runVisualReviewWindow } from "./testAiVisualReviewScheduler";

// These are controlled software timings, not a live provider latency benchmark.
// The only production import is the dependency-free scheduler helper.
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function observe<T>(promise: Promise<T>) {
  const state = { settled: false };
  // Attach both handlers immediately, including for rejection with undefined.
  const outcome = promise.then(
    (value) => {
      state.settled = true;
      return { status: "fulfilled" as const, value };
    },
    (reason: unknown) => {
      state.settled = true;
      return { status: "rejected" as const, reason };
    },
  );
  return { state, outcome };
}

async function flushMicrotasks() {
  // Let deferred callbacks, their finally blocks, and worker continuations drain
  // without advancing time or settling a still-pending peer.
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

function afterDelay<T>(milliseconds: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), milliseconds));
}

const falseyFatalValues = [
  { label: "undefined", value: undefined },
  { label: "null", value: null },
  { label: "false", value: false },
  { label: "zero", value: 0 },
  { label: "empty string", value: "" },
  { label: "NaN", value: Number.NaN },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("runVisualReviewWindow: admission, occupancy, and ordered results", () => {
  it("returns an empty window without invoking either callback or the admission predicate", async () => {
    const reviewCandidate = vi.fn(async (candidate: number) => candidate);
    const canAdmit = vi.fn(() => {
      throw new Error("An empty queue must not check admission");
    });

    await expect(runVisualReviewWindow({ candidates: [], reviewCandidate, canAdmit })).resolves.toStrictEqual({
      results: [],
      admittedCount: 0,
      deadlineReached: false,
    });
    expect(reviewCandidate).not.toHaveBeenCalled();
    expect(canAdmit).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([1, 2, 3, 4])("reviews a small window of %i candidates exactly once", async (size) => {
    const candidates = Array.from({ length: size }, (_, index) => index);
    const reviewCandidate = vi.fn(async (candidate: number) => `result:${candidate}`);
    const canAdmit = vi.fn(() => true);

    const result = await runVisualReviewWindow({ candidates, reviewCandidate, canAdmit });

    expect(result).toStrictEqual({
      results: candidates.map((candidate) => `result:${candidate}`),
      admittedCount: size,
      deadlineReached: false,
    });
    expect(reviewCandidate.mock.calls.map(([candidate]) => candidate)).toStrictEqual(candidates);
    expect(canAdmit).toHaveBeenCalledTimes(size);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves successful undefined replies when the result type permits them", async () => {
    const result = await runVisualReviewWindow<number, string | undefined>({
      candidates: [0, 1, 2],
      reviewCandidate: async (candidate) => candidate === 1 ? "middle" : undefined,
      canAdmit: () => true,
    });

    expect(result).toStrictEqual({
      results: [undefined, "middle", undefined],
      admittedCount: 3,
      deadlineReached: false,
    });
    expect(Object.keys(result.results)).toStrictEqual(["0", "1", "2"]);
  });

  it("never exceeds four complete callbacks and refills each released slot in queue order", async () => {
    const candidates = Array.from({ length: 11 }, (_, index) => index);
    const gates = candidates.map(() => deferred<string>());
    const started: number[] = [];
    let active = 0;
    let maximumActive = 0;
    const canAdmit = vi.fn(() => true);
    const pending = runVisualReviewWindow({
      candidates,
      canAdmit,
      reviewCandidate: async (candidate) => {
        started.push(candidate);
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        try {
          return await gates[candidate].promise;
        } finally {
          active -= 1;
        }
      },
    });

    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(active).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
    for (const candidate of candidates) {
      gates[candidate].resolve(`result:${candidate}`);
      await flushMicrotasks();
      expect(started).toStrictEqual(candidates.slice(0, Math.min(candidates.length, candidate + 5)));
      expect(active).toBeLessThanOrEqual(4);
    }

    await expect(pending).resolves.toStrictEqual({
      results: candidates.map((candidate) => `result:${candidate}`),
      admittedCount: 11,
      deadlineReached: false,
    });
    expect(maximumActive).toBe(4);
    expect(active).toBe(0);
    expect(canAdmit).toHaveBeenCalledTimes(11);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refills repeatedly while heterogeneous slow peers remain pending, without a batch barrier", async () => {
    const durations = [100, 10, 100, 100, 10, 10, 10];
    const started: { candidate: number; at: number }[] = [];
    const completed: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates: durations.map((_, index) => index),
      canAdmit: () => true,
      reviewCandidate: async (candidate) => {
        started.push({ candidate, at: Date.now() });
        const result = await afterDelay(durations[candidate], `result:${candidate}`);
        completed.push(candidate);
        return result;
      },
    }));

    await flushMicrotasks();
    expect(started).toStrictEqual([
      { candidate: 0, at: 0 }, { candidate: 1, at: 0 },
      { candidate: 2, at: 0 }, { candidate: 3, at: 0 },
    ]);
    await vi.advanceTimersByTimeAsync(10);
    expect(started.at(-1)).toStrictEqual({ candidate: 4, at: 10 });
    await vi.advanceTimersByTimeAsync(10);
    expect(started.at(-1)).toStrictEqual({ candidate: 5, at: 20 });
    await vi.advanceTimersByTimeAsync(10);
    expect(started.at(-1)).toStrictEqual({ candidate: 6, at: 30 });
    await vi.advanceTimersByTimeAsync(10);
    expect(completed).toStrictEqual([1, 4, 5, 6]);
    expect(observed.state.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(60);

    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: {
        results: durations.map((_, index) => `result:${index}`),
        admittedCount: 7,
        deadlineReached: false,
      },
    });
    expect(started.map(({ candidate }) => candidate)).toStrictEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has equal-duration wave parity with four-at-a-time scheduling and no extra waiting", async () => {
    const candidates = Array.from({ length: 10 }, (_, index) => index);
    const started: { candidate: number; at: number }[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        started.push({ candidate, at: Date.now() });
        return afterDelay(10, candidate);
      },
    }));

    await flushMicrotasks();
    expect(started.map(({ candidate }) => candidate)).toStrictEqual([0, 1, 2, 3]);
    await vi.advanceTimersByTimeAsync(10);
    expect(started.filter(({ at }) => at === 10).map(({ candidate }) => candidate)).toStrictEqual([4, 5, 6, 7]);
    await vi.advanceTimersByTimeAsync(10);
    expect(started.filter(({ at }) => at === 20).map(({ candidate }) => candidate)).toStrictEqual([8, 9]);
    expect(observed.state.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(Date.now()).toBe(30);
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: candidates, admittedCount: 10, deadlineReached: false },
    });
  });

  it("buffers out-of-order completions in original input order and waits for the full window", async () => {
    const candidates = [0, 1, 2, 3, 4, 5, 6];
    const gates = candidates.map(() => deferred<{ candidate: number; reply: string }>());
    const started: number[] = [];
    const completed: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: async (candidate) => {
        started.push(candidate);
        const result = await gates[candidate].promise;
        completed.push(candidate);
        return result;
      },
    }));

    await flushMicrotasks();
    for (const candidate of [2, 0, 3, 1, 6, 4]) {
      expect(started).toContain(candidate);
      gates[candidate].resolve({ candidate, reply: `reply:${candidate}` });
      await flushMicrotasks();
      expect(observed.state.settled).toBe(false);
    }
    gates[5].resolve({ candidate: 5, reply: "reply:5" });
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: {
        results: candidates.map((candidate) => ({ candidate, reply: `reply:${candidate}` })),
        admittedCount: 7,
        deadlineReached: false,
      },
    });
    expect(completed).toStrictEqual([2, 0, 3, 1, 6, 4, 5]);
    expect(started).toStrictEqual(candidates);
  });

  it("holds a callback slot through initial response, image preparation, and retry settlement", async () => {
    const candidates = [0, 1, 2, 3, 4];
    const initial = candidates.map(() => deferred<void>());
    const imagePreparation = candidates.map(() => deferred<void>());
    const retry = candidates.map(() => deferred<string>());
    const started: number[] = [];
    const phases: string[] = [];
    const canAdmit = vi.fn(() => true);
    const pending = runVisualReviewWindow({
      candidates,
      canAdmit,
      reviewCandidate: async (candidate) => {
        started.push(candidate);
        await initial[candidate].promise;
        phases.push(`image:${candidate}`);
        await imagePreparation[candidate].promise;
        phases.push(`retry:${candidate}`);
        return await retry[candidate].promise;
      },
    });

    await flushMicrotasks();
    initial[0].resolve(undefined);
    await flushMicrotasks();
    expect(phases).toStrictEqual(["image:0"]);
    expect(started).toStrictEqual([0, 1, 2, 3]);
    imagePreparation[0].resolve(undefined);
    await flushMicrotasks();
    expect(phases).toStrictEqual(["image:0", "retry:0"]);
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(canAdmit).toHaveBeenCalledTimes(4);
    retry[0].resolve("complete:0");
    await flushMicrotasks();
    expect(started).toStrictEqual(candidates);
    expect(canAdmit).toHaveBeenCalledTimes(5);
    for (const candidate of candidates.slice(1)) {
      initial[candidate].resolve(undefined);
      imagePreparation[candidate].resolve(undefined);
      retry[candidate].resolve(`complete:${candidate}`);
    }
    await expect(pending).resolves.toStrictEqual({
      results: candidates.map((candidate) => `complete:${candidate}`),
      admittedCount: 5,
      deadlineReached: false,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes original candidate objects without changing a readonly input queue", async () => {
    const candidates = Object.freeze([
      Object.freeze({ id: "first" }), Object.freeze({ id: "second" }),
    ]);
    const seen: (typeof candidates)[number][] = [];
    const result = await runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: async (candidate) => {
        seen.push(candidate);
        return candidate.id;
      },
    });
    expect(seen[0]).toBe(candidates[0]);
    expect(seen[1]).toBe(candidates[1]);
    expect(candidates.map(({ id }) => id)).toStrictEqual(["first", "second"]);
    expect(result.results).toStrictEqual(["first", "second"]);
  });
});

describe("runVisualReviewWindow: admission deadlines", () => {
  it("records a refusal before start without admitting any callback", async () => {
    const canAdmit = vi.fn(() => false);
    const reviewCandidate = vi.fn(async (candidate: number) => candidate);
    await expect(runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4], canAdmit, reviewCandidate })).resolves.toStrictEqual({
      results: [], admittedCount: 0, deadlineReached: true,
    });
    expect(canAdmit).toHaveBeenCalledTimes(1);
    expect(reviewCandidate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("checks admission before each initial claim and drains only the admitted prefix", async () => {
    const gates = [deferred<string>(), deferred<string>()];
    const started: number[] = [];
    let checks = 0;
    const canAdmit = vi.fn(() => ++checks <= 2);
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1]);
    expect(canAdmit).toHaveBeenCalledTimes(3);
    expect(observed.state.settled).toBe(false);
    gates[1].resolve("one");
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    gates[0].resolve("zero");
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: ["zero", "one"], admittedCount: 2, deadlineReached: true },
    });
    expect(canAdmit).toHaveBeenCalledTimes(3);
  });

  it("admits an exact rolling prefix before a mid-refill deadline and drains all admitted work", async () => {
    const durations = [10, 20, 30, 100, 100, 100, 100, 100];
    const started: number[] = [];
    const checks: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates: durations.map((_, index) => index),
      canAdmit: () => {
        checks.push(Date.now());
        return Date.now() < 25;
      },
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return afterDelay(durations[candidate], `result:${candidate}`);
      },
    }));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10);
    expect(started).toStrictEqual([0, 1, 2, 3, 4]);
    await vi.advanceTimersByTimeAsync(10);
    expect(started).toStrictEqual([0, 1, 2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(10);
    expect(checks).toStrictEqual([0, 0, 0, 0, 10, 20, 30]);
    expect(observed.state.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(89);
    expect(observed.state.settled).toBe(false);
    expect(started).toStrictEqual([0, 1, 2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: {
        results: ["result:0", "result:1", "result:2", "result:3", "result:4", "result:5"],
        admittedCount: 6,
        deadlineReached: true,
      },
    });
    expect(checks).toStrictEqual([0, 0, 0, 0, 10, 20, 30]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("latches a refusal across workers even if the admission predicate later becomes true", async () => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const started: number[] = [];
    let allowed = true;
    const canAdmit = vi.fn(() => allowed);
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4, 5],
      canAdmit,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    allowed = false;
    gates[2].resolve(2);
    await flushMicrotasks();
    expect(canAdmit).toHaveBeenCalledTimes(5);
    allowed = true;
    gates[1].resolve(1);
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(canAdmit).toHaveBeenCalledTimes(5);
    expect(observed.state.settled).toBe(false);
    gates[0].resolve(0);
    gates[3].resolve(3);
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: [0, 1, 2, 3], admittedCount: 4, deadlineReached: true },
    });
  });

  it("does not invent a deadline event when the last admitted callbacks overrun with no candidates remaining", async () => {
    const durations = [5, 100, 100, 100, 100];
    const checks: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit: () => {
        checks.push(Date.now());
        return Date.now() < 10;
      },
      reviewCandidate: (candidate) => afterDelay(durations[candidate], candidate),
    }));
    await vi.advanceTimersByTimeAsync(5);
    expect(checks).toStrictEqual([0, 0, 0, 0, 5]);
    await vi.advanceTimersByTimeAsync(95);
    expect(observed.state.settled).toBe(false);
    expect(checks).toStrictEqual([0, 0, 0, 0, 5]);
    await vi.advanceTimersByTimeAsync(5);
    expect(await observed.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: [0, 1, 2, 3, 4], admittedCount: 5, deadlineReached: false },
    });
    expect(checks).toStrictEqual([0, 0, 0, 0, 5]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("runVisualReviewWindow: fatal callback stop-and-drain", () => {
  it("stops new claims on rejection, creates no timeout, and rejects only after every admitted callback settles", async () => {
    const gates = Array.from({ length: 7 }, () => deferred<string>());
    const started: number[] = [];
    const finalized: number[] = [];
    const fatal = new Error("unexpected callback failure");
    const canAdmit = vi.fn(() => true);
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4, 5, 6],
      canAdmit,
      reviewCandidate: async (candidate) => {
        started.push(candidate);
        try {
          return await gates[candidate].promise;
        } finally {
          finalized.push(candidate);
        }
      },
    }));
    await flushMicrotasks();
    gates[1].reject(fatal);
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(finalized).toStrictEqual([1]);
    expect(observed.state.settled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    gates[0].resolve("zero");
    gates[2].resolve("two");
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(canAdmit).toHaveBeenCalledTimes(4);
    gates[3].resolve("three");
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
    expect(finalized).toHaveLength(4);
    expect([...finalized].sort()).toStrictEqual([0, 1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rethrows the first observed rejection, not the earliest input index or the last drain error", async () => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const firstObserved = new Error("candidate three failed first");
    const laterObserved = new Error("candidate zero failed later");
    const started: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4, 5],
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    gates[3].reject(firstObserved);
    await flushMicrotasks();
    gates[0].reject(laterObserved);
    await flushMicrotasks();
    gates[1].resolve(1);
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    expect(started).toStrictEqual([0, 1, 2, 3]);
    gates[2].resolve(2);
    const outcome = await observed.outcome;
    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.reason).toBe(firstObserved);
  });

  it("stops initial admission immediately when the first callback throws synchronously", async () => {
    const fatal = new Error("synchronous callback failure");
    const reviewCandidate = vi.fn((_candidate: number): Promise<number> => {
      throw fatal;
    });
    const canAdmit = vi.fn(() => true);
    const observed = observe(runVisualReviewWindow({ candidates: [0, 1, 2, 3, 4], reviewCandidate, canAdmit }));
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
    expect(reviewCandidate.mock.calls).toStrictEqual([[0]]);
    expect(canAdmit).toHaveBeenCalledTimes(1);
  });

  it("drains an earlier admitted peer after a later initial callback throws synchronously", async () => {
    const peer = deferred<number>();
    const fatal = new Error("second callback threw synchronously");
    const started: number[] = [];
    const canAdmit = vi.fn(() => true);
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit,
      reviewCandidate: (candidate): Promise<number> => {
        started.push(candidate);
        if (candidate === 1) throw fatal;
        return peer.promise;
      },
    }));
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1]);
    expect(canAdmit).toHaveBeenCalledTimes(2);
    expect(observed.state.settled).toBe(false);
    peer.resolve(0);
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
    expect(started).toStrictEqual([0, 1]);
  });

  it.each(falseyFatalValues)("treats a callback rejection with $label as fatal and preserves it over a later error", async ({ value }) => {
    const gates = Array.from({ length: 5 }, () => deferred<number>());
    const started: number[] = [];
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    gates[1].reject(value);
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    gates[2].reject(new Error("must not overwrite the first falsey fatal"));
    gates[0].resolve(0);
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(observed.state.settled).toBe(false);
    gates[3].resolve(3);
    const outcome = await observed.outcome;
    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.reason).toBe(value);
  });

  it("recognizes a synchronous throw of undefined rather than treating it as successful undefined", async () => {
    const reviewCandidate = vi.fn((_candidate: number): Promise<undefined> => {
      throw undefined;
    });
    const observed = observe(runVisualReviewWindow({ candidates: [0, 1, 2], canAdmit: () => true, reviewCandidate }));
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: undefined });
    expect(reviewCandidate.mock.calls).toStrictEqual([[0]]);
  });
});

describe("runVisualReviewWindow: fatal admission predicates", () => {
  it("rejects an admission-predicate throw before start without invoking a callback", async () => {
    const fatal = new Error("predicate failure before admission");
    const canAdmit = vi.fn(() => { throw fatal; });
    const reviewCandidate = vi.fn(async (candidate: number) => candidate);
    const observed = observe(runVisualReviewWindow({ candidates: [0, 1, 2], canAdmit, reviewCandidate }));
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
    expect(canAdmit).toHaveBeenCalledTimes(1);
    expect(reviewCandidate).not.toHaveBeenCalled();
  });

  it("drains an initial admitted prefix when a subsequent initial admission check throws", async () => {
    const gates = [deferred<number>(), deferred<number>()];
    const started: number[] = [];
    const fatal = new Error("third admission check failed");
    let checks = 0;
    const canAdmit = vi.fn(() => {
      checks += 1;
      if (checks === 3) throw fatal;
      return true;
    });
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1]);
    expect(canAdmit).toHaveBeenCalledTimes(3);
    expect(observed.state.settled).toBe(false);
    gates[0].resolve(0);
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    gates[1].resolve(1);
    expect(await observed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
    expect(canAdmit).toHaveBeenCalledTimes(3);
  });

  it("preserves a mid-refill predicate failure over a later callback failure while draining peers", async () => {
    const gates = Array.from({ length: 6 }, () => deferred<number>());
    const started: number[] = [];
    const fatal = new Error("refill admission failed first");
    let checks = 0;
    const canAdmit = vi.fn(() => {
      checks += 1;
      if (checks === 5) throw fatal;
      return true;
    });
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4, 5],
      canAdmit,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    gates[2].resolve(2);
    await flushMicrotasks();
    expect(canAdmit).toHaveBeenCalledTimes(5);
    expect(started).toStrictEqual([0, 1, 2, 3]);
    gates[1].reject(new Error("later callback failure"));
    gates[0].resolve(0);
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    gates[3].resolve(3);
    const outcome = await observed.outcome;
    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.reason).toBe(fatal);
    expect(canAdmit).toHaveBeenCalledTimes(5);
  });

  it.each(falseyFatalValues)("treats a predicate throw of $label as fatal, stops refill, and preserves the first value", async ({ value }) => {
    const gates = Array.from({ length: 5 }, () => deferred<number>());
    const started: number[] = [];
    let checks = 0;
    const canAdmit = vi.fn(() => {
      checks += 1;
      if (checks === 5) throw value;
      return true;
    });
    const observed = observe(runVisualReviewWindow({
      candidates: [0, 1, 2, 3, 4],
      canAdmit,
      reviewCandidate: (candidate) => {
        started.push(candidate);
        return gates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    gates[0].resolve(0);
    await flushMicrotasks();
    expect(observed.state.settled).toBe(false);
    gates[1].reject(new Error("later error must not overwrite the falsey predicate fatal"));
    gates[2].resolve(2);
    await flushMicrotasks();
    expect(started).toStrictEqual([0, 1, 2, 3]);
    expect(canAdmit).toHaveBeenCalledTimes(5);
    expect(observed.state.settled).toBe(false);
    gates[3].resolve(3);
    const outcome = await observed.outcome;
    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.reason).toBe(value);
  });
});

describe("runVisualReviewWindow: independent concurrent invocations", () => {
  it("gives concurrent windows separate four-worker occupancy, cursors, and ordered buffers", async () => {
    const candidates = [0, 1, 2, 3, 4, 5];
    const firstGates = candidates.map(() => deferred<string>());
    const secondGates = candidates.map(() => deferred<string>());
    const firstStarted: number[] = [];
    const secondStarted: number[] = [];
    const firstCanAdmit = vi.fn(() => true);
    const secondCanAdmit = vi.fn(() => true);
    const first = observe(runVisualReviewWindow({
      candidates,
      canAdmit: firstCanAdmit,
      reviewCandidate: (candidate) => {
        firstStarted.push(candidate);
        return firstGates[candidate].promise;
      },
    }));
    const second = observe(runVisualReviewWindow({
      candidates,
      canAdmit: secondCanAdmit,
      reviewCandidate: (candidate) => {
        secondStarted.push(candidate);
        return secondGates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    expect(firstStarted).toStrictEqual([0, 1, 2, 3]);
    expect(secondStarted).toStrictEqual([0, 1, 2, 3]);
    firstGates[2].resolve("first:2");
    secondGates[0].resolve("second:0");
    await flushMicrotasks();
    expect(firstStarted).toStrictEqual([0, 1, 2, 3, 4]);
    expect(secondStarted).toStrictEqual([0, 1, 2, 3, 4]);
    firstGates[1].resolve("first:1");
    secondGates[3].resolve("second:3");
    await flushMicrotasks();
    expect(firstStarted).toStrictEqual(candidates);
    expect(secondStarted).toStrictEqual(candidates);
    for (const candidate of candidates) firstGates[candidate].resolve(`first:${candidate}`);
    expect(await first.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: candidates.map((candidate) => `first:${candidate}`), admittedCount: 6, deadlineReached: false },
    });
    expect(second.state.settled).toBe(false);
    for (const candidate of candidates) secondGates[candidate].resolve(`second:${candidate}`);
    expect(await second.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: candidates.map((candidate) => `second:${candidate}`), admittedCount: 6, deadlineReached: false },
    });
    expect(firstCanAdmit).toHaveBeenCalledTimes(6);
    expect(secondCanAdmit).toHaveBeenCalledTimes(6);
  });

  it("does not let a fatal window stop or contaminate another concurrently successful window", async () => {
    const candidates = [0, 1, 2, 3, 4];
    const failedGates = candidates.map(() => deferred<number>());
    const healthyGates = candidates.map(() => deferred<number>());
    const failedStarted: number[] = [];
    const healthyStarted: number[] = [];
    const fatal = new Error("only the first invocation fails");
    const failed = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        failedStarted.push(candidate);
        return failedGates[candidate].promise;
      },
    }));
    const healthy = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        healthyStarted.push(candidate);
        return healthyGates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    failedGates[1].reject(fatal);
    await flushMicrotasks();
    healthyGates[2].resolve(2);
    await flushMicrotasks();
    expect(failedStarted).toStrictEqual([0, 1, 2, 3]);
    expect(healthyStarted).toStrictEqual(candidates);
    for (const candidate of candidates) healthyGates[candidate].resolve(candidate);
    expect(await healthy.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: candidates, admittedCount: 5, deadlineReached: false },
    });
    expect(failed.state.settled).toBe(false);
    failedGates[0].resolve(0);
    failedGates[2].resolve(2);
    failedGates[3].resolve(3);
    expect(await failed.outcome).toStrictEqual({ status: "rejected", reason: fatal });
  });

  it("keeps a deadline refusal local to its invocation while another window continues refilling", async () => {
    const candidates = [0, 1, 2, 3, 4];
    const stoppedGates = candidates.map(() => deferred<number>());
    const continuingGates = candidates.map(() => deferred<number>());
    const stoppedStarted: number[] = [];
    const continuingStarted: number[] = [];
    let allowed = true;
    const stopped = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => allowed,
      reviewCandidate: (candidate) => {
        stoppedStarted.push(candidate);
        return stoppedGates[candidate].promise;
      },
    }));
    const continuing = observe(runVisualReviewWindow({
      candidates,
      canAdmit: () => true,
      reviewCandidate: (candidate) => {
        continuingStarted.push(candidate);
        return continuingGates[candidate].promise;
      },
    }));
    await flushMicrotasks();
    allowed = false;
    stoppedGates[0].resolve(0);
    await flushMicrotasks();
    continuingGates[1].resolve(1);
    await flushMicrotasks();
    expect(stoppedStarted).toStrictEqual([0, 1, 2, 3]);
    expect(continuingStarted).toStrictEqual(candidates);
    for (const candidate of candidates) continuingGates[candidate].resolve(candidate);
    expect(await continuing.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: candidates, admittedCount: 5, deadlineReached: false },
    });
    expect(stopped.state.settled).toBe(false);
    for (const candidate of [1, 2, 3]) stoppedGates[candidate].resolve(candidate);
    expect(await stopped.outcome).toStrictEqual({
      status: "fulfilled",
      value: { results: [0, 1, 2, 3], admittedCount: 4, deadlineReached: true },
    });
  });
});
