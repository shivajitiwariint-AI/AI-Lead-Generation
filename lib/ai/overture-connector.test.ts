import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

// The local worker runs on the owner's machine with Python + DuckDB. This test
// validates the connector's input guards without touching the network; it is
// skipped where Python is unavailable.
const python = process.env.WORKER_PYTHON || "python";
const available = spawnSync(python, ["--version"], { encoding: "utf8" }).status === 0;

const run = (payload: unknown) => {
  const result = spawnSync(python, [path.join("scripts", "overture_places.py"), "--validate"], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: result.status, json: JSON.parse(result.stdout || "{}") };
};

const valid = {
  bbox: { minLon: 77.28, minLat: 28.5, maxLon: 77.5, maxLat: 28.66 },
  country: "IN",
  locality: "Noida",
  categories: ["software_development"],
  maxResults: 20,
  release: "2026-11-18.0",
  timeoutMs: 90_000,
};

describe.skipIf(!available)("overture places connector", () => {
  it("accepts a bounded Noida request", () => {
    const out = run(valid);
    expect(out.json.ok).toBe(true);
    expect(out.json.mode).toBe("validate");
    expect(out.json.params.maxResults).toBe(20);
    expect(out.json.params.bbox).toEqual(valid.bbox);
  });

  it("rejects unbounded or unsafe inputs", () => {
    expect(run({ ...valid, maxResults: 999 }).json.error.code).toBe("INVALID_INPUT");
    expect(
      run({ ...valid, bbox: { minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 } }).json.error.code
    ).toBe("BBOX_TOO_LARGE");
    expect(run({ ...valid, release: "latest" }).json.error.code).toBe("INVALID_INPUT");
    expect(
      run({ ...valid, categories: Array.from({ length: 11 }, (_, index) => `category_${index}`) }).json.error.code
    ).toBe("INVALID_INPUT");
    expect(run({ ...valid, timeoutMs: 999_999 }).json.error.code).toBe("INVALID_INPUT");
  });

  it("never selects personal contact columns", () => {
    const source = require("node:fs").readFileSync(path.join("scripts", "overture_places.py"), "utf8");
    expect(source).not.toMatch(/emails|phones/);
  });
});
