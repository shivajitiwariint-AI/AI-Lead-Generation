import { describe, it, expect } from "vitest";
import { humanizeCode, humanizeMessage, humanizeRunSummary, titleCaseWords } from "@/lib/humanize";

describe("humanizeCode", () => {
  it("turns operating modes into plain words", () => {
    expect(humanizeCode("AI_WITH_APPROVAL")).toBe("AI with approval");
    expect(humanizeCode("FULLY_AI_AUTOMATED")).toBe("Fully AI automated");
    expect(humanizeCode("FULLY_MANUAL")).toBe("Fully manual");
  });

  it("turns snake_case and CAPS enums into sentence-case words", () => {
    expect(humanizeCode("meeting_scheduled")).toBe("Meeting scheduled");
    expect(humanizeCode("ACTIVE")).toBe("Active");
    expect(humanizeCode("load_context")).toBe("Load context");
  });
});

describe("titleCaseWords", () => {
  it("capitalizes each word (UCword)", () => {
    expect(titleCaseWords("shivaji group")).toBe("Shivaji Group");
    expect(titleCaseWords("  shivaji   group ")).toBe("Shivaji Group");
  });
});

describe("humanizeMessage", () => {
  it("humanizes code tokens inside sentences", () => {
    expect(humanizeMessage("Mode: AI_WITH_APPROVAL.")).toBe("Mode: AI with approval.");
    expect(humanizeMessage("Status is ACTIVE.")).toBe("Status is active.");
    expect(humanizeMessage("AI WITH APPROVAL")).toBe("AI with approval");
  });

  it("leaves normal text and acronyms alone", () => {
    expect(humanizeMessage("Automation paused.")).toBe("Automation paused.");
    expect(humanizeMessage("Check your SMTP settings")).toBe("Check your SMTP settings");
  });
});

describe("humanizeRunSummary", () => {
  it("drops the internal load_context segment from legacy summaries", () => {
    expect(humanizeRunSummary("load_context: Mode: AI_WITH_APPROVAL.")).toBe("");
    expect(
      humanizeRunSummary("load_context: Mode: AI_WITH_APPROVAL. | research: 2 run(s) executed, 3 new lead(s).")
    ).toBe("Research: 2 run(s) executed, 3 new lead(s).");
  });

  it("humanizes remaining segments", () => {
    expect(humanizeRunSummary("discover: Created 1 discovery run(s): India.")).toBe(
      "Discover: Created 1 discovery run(s): India."
    );
    expect(humanizeRunSummary(null)).toBe("");
    expect(humanizeRunSummary("")).toBe("");
  });
});
