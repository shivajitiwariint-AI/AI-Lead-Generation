import { describe, expect, it } from "vitest";
import { orchestrateSources, type SourceRequest } from "@/lib/ai/source-orchestration";

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    }, { once: true });
  });

describe("multi-source orchestration", () => {
  it("keeps successful results when another source fails", async () => {
    const requests: SourceRequest<string>[] = [
      { key: "a", name: "Feed A", run: async () => ["a1", "a2"] },
      { key: "b", name: "Feed B", run: async () => { throw new Error("HTTP 500"); } },
      { key: "c", name: "TED", run: async () => ["c1"] },
    ];
    const batch = await orchestrateSources(requests);
    expect(batch.items).toEqual(["a1", "a2", "c1"]);
    expect(batch.errors).toEqual(["Feed B: HTTP 500"]);
    const byKey = Object.fromEntries(batch.outcomes.map((outcome) => [outcome.key, outcome]));
    expect(byKey.a).toMatchObject({ status: "ok", count: 2 });
    expect(byKey.b).toMatchObject({ status: "failed", count: 0 });
    expect(byKey.c).toMatchObject({ status: "ok", count: 1 });
  });

  it("times out one slow source without blocking the others", async () => {
    const batch = await orchestrateSources(
      [
        { key: "fast", name: "Fast", run: async () => ["ok"] },
        { key: "slow", name: "Slow", run: async (signal) => { await wait(5_000, signal); return ["late"]; } },
      ],
      { timeoutMs: 1_000 }
    );
    expect(batch.items).toEqual(["ok"]);
    expect(batch.outcomes.find((outcome) => outcome.key === "slow")?.status).toBe("timeout");
  });

  it("bounds concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    const requests: SourceRequest<number>[] = Array.from({ length: 6 }, (_, index) => ({
      key: String(index),
      name: `Source ${index}`,
      run: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await wait(20);
        active--;
        return [index];
      },
    }));
    const batch = await orchestrateSources(requests, { concurrency: 2 });
    expect(batch.items).toHaveLength(6);
    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it("cancels the batch through the shared signal", async () => {
    const controller = new AbortController();
    const requests: SourceRequest<string>[] = [
      {
        key: "long",
        name: "Long source",
        run: async (signal) => {
          await wait(5_000, signal);
          return ["never"];
        },
      },
    ];
    setTimeout(() => controller.abort(), 50);
    const batch = await orchestrateSources(requests, { signal: controller.signal, timeoutMs: 10_000 });
    expect(batch.cancelled).toBe(true);
    expect(batch.items).toEqual([]);
    expect(batch.outcomes[0].status).toBe("cancelled");
  });
});
