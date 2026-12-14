import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const stabilizedPages = [
  "app/(app)/admin/data-sources/page.tsx",
  "app/(app)/admin/ai-credentials/page.tsx",
  "app/(app)/ai-assignments/page.tsx",
  "app/(app)/admin/payments/page.tsx",
];

describe("Phase 2 build stabilization", () => {
  it("preserves the four stabilized App Router pages", () => {
    for (const page of stabilizedPages) {
      expect(existsSync(join(process.cwd(), page)), `missing route page: ${page}`).toBe(true);
    }
  });
});
