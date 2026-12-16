import { describe, expect, it } from "vitest";
import {
  buildLeadPrompt,
  classifyOllamaInference,
  isOllamaRunPurpose,
  isWorkerDesiredState,
  ollamaDailyRunCap,
  parseOllamaTags,
  pickOnlineWorker,
  sanitizeOllamaError,
  selectTestModel,
  superviseDecision,
  workerOnline,
} from "@/lib/ollama-worker";

const tagsPayload = {
  models: [
    {
      name: "qwen2.5:3b",
      model: "qwen2.5:3b",
      size: 1929912432,
      modified_at: "2026-11-17T07:52:30.3106133+05:30",
      details: { family: "qwen2", parameter_size: "3.1B" },
      capabilities: ["completion", "tools"],
    },
  ],
};

describe("parseOllamaTags", () => {
  it("keeps real installed models with their facts", () => {
    const models = parseOllamaTags(tagsPayload);
    expect(models).toEqual([
      {
        name: "qwen2.5:3b",
        size: 1929912432,
        modifiedAt: "2026-11-17T07:52:30.3106133+05:30",
        family: "qwen2",
        parameterSize: "3.1B",
        capabilities: ["completion", "tools"],
      },
    ]);
  });

  it("never invents models from an empty or malformed payload", () => {
    expect(parseOllamaTags({ models: [] })).toEqual([]);
    expect(parseOllamaTags(null)).toEqual([]);
    expect(parseOllamaTags({ models: [{ size: 1 }] })).toEqual([]);
  });
});

describe("workerOnline", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  it("requires a fresh heartbeat", () => {
    expect(workerOnline(new Date("2026-12-13T09:59:30Z"), now)).toBe(true);
    expect(workerOnline("2026-12-13T09:59:30Z", now)).toBe(true);
    expect(workerOnline(new Date("2026-12-13T09:55:00Z"), now)).toBe(false);
    expect(workerOnline(null, now)).toBe(false);
    expect(workerOnline("not-a-date", now)).toBe(false);
  });
});

describe("selectTestModel", () => {
  const installed = [{ name: "qwen2.5:3b" } as any, { name: "llama3.2:latest" } as any];
  it("prefers an installed model the DB marks available", () => {
    expect(
      selectTestModel(installed, [
        { modelKey: "qwen2.5:3b", availability: "unavailable" },
        { modelKey: "llama3.2:latest", availability: "available" },
      ])
    ).toBe("llama3.2:latest");
  });

  it("falls back to an installed model and never to an uninstalled one", () => {
    expect(selectTestModel(installed, [{ modelKey: "gemma3:4b", availability: "available" }])).toBe(
      "qwen2.5:3b"
    );
    expect(selectTestModel([], [{ modelKey: "qwen2.5:3b", availability: "available" }])).toBeNull();
  });

  it("never selects an embedding-only model for chat when a chat model exists", () => {
    const mixed = [
      { name: "nomic-embed-text:latest", capabilities: ["embedding"] } as any,
      { name: "qwen2.5:3b", capabilities: ["completion"] } as any,
    ];
    expect(selectTestModel(mixed, [])).toBe("qwen2.5:3b");
  });
});

describe("pickOnlineWorker", () => {
  it("prefers an online+fresh row over a fresher offline row", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    const rows = [
      { status: "offline", lastHeartbeatAt: new Date("2026-12-15T23:59:55Z") },
      { status: "online", lastHeartbeatAt: new Date("2026-12-15T23:59:50Z") },
    ];
    expect(pickOnlineWorker(rows, now)).toBe(rows[1]);
  });

  it("falls back to the freshest row when none is online+fresh", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    const rows = [
      { status: "online", lastHeartbeatAt: new Date("2026-12-15T20:00:00Z") },
      { status: "offline", lastHeartbeatAt: new Date("2026-12-15T19:00:00Z") },
    ];
    expect(pickOnlineWorker(rows, now)).toBe(rows[0]);
    expect(pickOnlineWorker([], now)).toBeNull();
  });
});

describe("classifyOllamaInference", () => {
  it("reports real success only when ok", () => {
    expect(classifyOllamaInference({ ok: true })).toBe("CONNECTED");
  });

  it("distinguishes network failures", () => {
    expect(classifyOllamaInference({ ok: false, error: "fetch failed" })).toBe("NETWORK_ERROR");
    expect(classifyOllamaInference({ ok: false, error: "connect ECONNREFUSED 127.0.0.1:11434" })).toBe(
      "NETWORK_ERROR"
    );
    expect(classifyOllamaInference({ ok: false, error: "The operation was aborted due to timeout" })).toBe(
      "NETWORK_ERROR"
    );
  });

  it("distinguishes unavailable models", () => {
    expect(classifyOllamaInference({ ok: false, httpStatus: 404, error: "model not found" })).toBe(
      "MODEL_UNAVAILABLE"
    );
    expect(classifyOllamaInference({ ok: false, error: "model gemma3:4b does not exist" })).toBe(
      "MODEL_UNAVAILABLE"
    );
  });

  it("maps auth/rate failures and generic inference failures", () => {
    expect(classifyOllamaInference({ ok: false, httpStatus: 401, error: "unauthorized" })).toBe(
      "UNAUTHORIZED"
    );
    expect(classifyOllamaInference({ ok: false, httpStatus: 403, error: "forbidden" })).toBe(
      "PERMISSION_DENIED"
    );
    expect(classifyOllamaInference({ ok: false, httpStatus: 429, error: "busy" })).toBe(
      "RATE_LIMITED"
    );
    expect(classifyOllamaInference({ ok: false, httpStatus: 500, error: "runner crashed" })).toBe(
      "CONNECTION_FAILED"
    );
  });
});

describe("caps and sanitization", () => {
  it("reads the daily run cap with a safe default", () => {
    expect(ollamaDailyRunCap({})).toBe(200);
    expect(ollamaDailyRunCap({ OLLAMA_RUNS_DAILY_CAP: "50" })).toBe(50);
    expect(ollamaDailyRunCap({ OLLAMA_RUNS_DAILY_CAP: "nope" })).toBe(200);
    expect(ollamaDailyRunCap({ OLLAMA_RUNS_DAILY_CAP: "-1" })).toBe(200);
  });

  it("strips key-like strings from errors", () => {
    const clean = sanitizeOllamaError("bad key sk-abcdef1234567890 and Bearer abc.def");
    expect(clean).not.toContain("sk-abcdef1234567890");
    expect(clean).not.toContain("abc.def");
    expect(clean).toContain("[redacted]");
  });
});

describe("worker start/stop control", () => {
  it("accepts only running/stopped", () => {
    expect(isWorkerDesiredState("running")).toBe(true);
    expect(isWorkerDesiredState("stopped")).toBe(true);
    expect(isWorkerDesiredState("paused")).toBe(false);
    expect(isWorkerDesiredState(null)).toBe(false);
  });

  it("decides what the supervisor should do", () => {
    expect(superviseDecision({ desiredState: "running", workerAlive: false })).toBe("start");
    expect(superviseDecision({ desiredState: "running", workerAlive: true })).toBe("none");
    expect(superviseDecision({ desiredState: "stopped", workerAlive: true })).toBe("stop");
    expect(superviseDecision({ desiredState: "stopped", workerAlive: false })).toBe("none");
  });
});

describe("async job prompts", () => {
  it("recognizes supported purposes", () => {
    expect(isOllamaRunPurpose("research")).toBe(true);
    expect(isOllamaRunPurpose("embeddings")).toBe(true);
    expect(isOllamaRunPurpose("hack")).toBe(false);
  });

  it("builds prompts from stored facts only with an anti-invention instruction", () => {
    const prompt = buildLeadPrompt(
      {
        name: "Asha Rao",
        company: "Acme",
        status: "qualified",
        score: 81,
        requirement: "Needs lead automation",
      },
      "qualification"
    );
    expect(prompt).toContain("Name: Asha Rao");
    expect(prompt).toContain("Company: Acme");
    expect(prompt).toContain("Stated requirement: Needs lead automation");
    expect(prompt).not.toContain("Inferred requirement");
    expect(prompt).not.toContain("Website:");
    expect(prompt).toMatch(/never invent/i);
    expect(prompt).toContain("Assess fit");
  });

  it("falls back to the chat instruction and caps the prompt", () => {
    const prompt = buildLeadPrompt(
      { name: "Ravi", status: "new", aiSummary: "x".repeat(20_000) },
      "unknown-purpose"
    );
    expect(prompt).toContain("Answer the request");
    expect(prompt.length).toBeLessThanOrEqual(8000);
  });
});
