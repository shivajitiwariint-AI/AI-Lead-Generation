/**
 * Bounded multi-source retrieval.
 *
 * Connectors (authorized feeds, TED, future official APIs) are independent:
 * one failing, timing out or being cancelled must never erase another source's
 * results. Callers receive per-source outcomes plus the combined items, and a
 * shared abort signal cancels the whole batch.
 */

export type SourceRequest<T> = {
  key: string;
  name: string;
  run: (signal: AbortSignal) => Promise<T[]>;
};

export type SourceOutcome<T> = {
  key: string;
  name: string;
  status: "ok" | "failed" | "timeout" | "cancelled";
  items: T[];
  count: number;
  error: string | null;
  durationMs: number;
};

export type SourceBatch<T> = {
  outcomes: SourceOutcome<T>[];
  items: T[];
  errors: string[];
  cancelled: boolean;
};

export async function orchestrateSources<T>(
  requests: SourceRequest<T>[],
  options: { concurrency?: number; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<SourceBatch<T>> {
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 10));
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? 30_000);
  const outer = options.signal;
  const outcomes: SourceOutcome<T>[] = new Array(requests.length);
  let cursor = 0;
  let cancelled = false;

  const runOne = async (request: SourceRequest<T>, index: number): Promise<void> => {
    const started = Date.now();
    if (outer?.aborted) {
      cancelled = true;
      outcomes[index] = {
        key: request.key,
        name: request.name,
        status: "cancelled",
        items: [],
        count: 0,
        error: "Search cancelled",
        durationMs: 0,
      };
      return;
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    outer?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const items = await request.run(controller.signal);
      if (!Array.isArray(items)) throw new Error("The source returned an invalid result.");
      outcomes[index] = {
        key: request.key,
        name: request.name,
        status: "ok",
        items,
        count: items.length,
        error: null,
        durationMs: Date.now() - started,
      };
    } catch (error) {
      const aborted = controller.signal.aborted;
      const timedOut = aborted && !outer?.aborted;
      if (aborted && outer?.aborted) cancelled = true;
      outcomes[index] = {
        key: request.key,
        name: request.name,
        status: aborted && outer?.aborted ? "cancelled" : timedOut ? "timeout" : "failed",
        items: [],
        count: 0,
        error: timedOut
          ? `The source did not answer within ${Math.round(timeoutMs / 1000)}s`
          : error instanceof Error
            ? error.message.slice(0, 300)
            : "The source failed",
        durationMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    }
  };

  const worker = async () => {
    while (cursor < requests.length && !outer?.aborted) {
      const index = cursor++;
      await runOne(requests[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, requests.length) }, () => worker()));
  const settled = outcomes.filter(Boolean);
  return {
    outcomes: settled,
    items: settled.flatMap((outcome) => outcome.items),
    errors: settled.filter((outcome) => outcome.error).map((outcome) => `${outcome.name}: ${outcome.error}`),
    cancelled,
  };
}
