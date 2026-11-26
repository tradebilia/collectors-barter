const VISUAL_REVIEW_WORKERS = 4;

/**
 * Refill complete-candidate slots within one already selected review window.
 * Queue waiting is outside candidate invocation timers. Outcomes retain input
 * order; neither deadline holds nor unexpected failures return with live peers.
 */
export async function runVisualReviewWindow<T, R>(args: {
  candidates: readonly T[];
  reviewCandidate: (candidate: T) => Promise<R>;
  canAdmit: () => boolean;
}): Promise<{ results: R[]; admittedCount: number; deadlineReached: boolean }> {
  const results: R[] = [];
  let nextIndex = 0;
  let stopped = false;
  let deadlineReached = false;
  let fatal = false;
  let fatalError: unknown;

  const stopForFatal = (error: unknown) => {
    if (!fatal) {
      fatal = true;
      fatalError = error;
    }
    stopped = true;
  };

  const worker = async () => {
    while (!stopped && nextIndex < args.candidates.length) {
      let index: number;
      try {
        // No await between the gate and claim: every admitted index is unique
        // and the admitted set remains an original-queue prefix.
        if (!args.canAdmit()) {
          deadlineReached = true;
          stopped = true;
          return;
        }
        index = nextIndex++;
        results[index] = await args.reviewCandidate(args.candidates[index]);
      } catch (error) {
        stopForFatal(error);
        return;
      }
    }
  };

  await Promise.all(Array.from(
    { length: Math.min(VISUAL_REVIEW_WORKERS, args.candidates.length) },
    () => worker(),
  ));
  // A falsey thrown value is still a fatal callback failure. Every admitted
  // callback has settled before the caller snapshots evidence or returns.
  if (fatal) throw fatalError;
  return { results, admittedCount: nextIndex, deadlineReached };
}
