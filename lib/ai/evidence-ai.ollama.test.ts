import { describe, expect, it } from "vitest";
import { extractEvidence } from "@/lib/ai/evidence-extract";
import { buildEvidenceAiPrompt, mergeAiEvidence, parseAiEvidenceJson } from "@/lib/ai/evidence-ai";

/**
 * Optional real-local-model check. The normal suite skips it; run with
 * OLLAMA_LIVE=1 when Ollama and a completion model are installed. No paid API.
 */
const live = process.env.OLLAMA_LIVE === "1";

describe.skipIf(!live)("live local Ollama evidence extraction", () => {
  it(
    "returns schema-valid JSON and accepts only source-grounded facts",
    async () => {
      const source = [
        "Acme Robotics Pvt Ltd has issued a request for proposal for a warehouse automation platform at its Pune facility.",
        "Bids close on 30 January 2027.",
        "Please share your proposal with tenders@acme-robotics.com.",
        "The estimated budget is INR 25,00,000.",
      ].join("\n");
      const response = await fetch("http://127.0.0.1:11434/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || "qwen2.5:3b",
          prompt: buildEvidenceAiPrompt(source),
          stream: false,
          format: "json",
          options: { temperature: 0, num_predict: 1200 },
        }),
      });
      expect(response.ok).toBe(true);
      const completion = (await response.json()) as { response?: string };
      console.log("OLLAMA_RAW", String(completion.response ?? "").slice(0, 3000));
      const parsed = parseAiEvidenceJson(String(completion.response ?? ""));
      expect(parsed).not.toBeNull();

      const deterministic = extractEvidence(source);
      const merged = mergeAiEvidence(deterministic, parsed!, source);
      console.log("OLLAMA_ACCEPTED", JSON.stringify(merged.accepted));
      console.log("OLLAMA_REJECTED", JSON.stringify(merged.rejected));
      for (const key of merged.accepted) {
        const field = (merged.evidence as unknown as Record<string, { value: string | null; kind: string; excerpt?: string | null }>)[key];
        expect(field?.kind).toBe("inferred");
        expect(field?.value).toBeTruthy();
      }
      // Deterministic demand detection must survive the merge.
      expect(merged.evidence.explicitDemand.value).toBe("true");
      expect(merged.accepted.length + merged.rejected.length).toBeGreaterThan(0);
    },
    180_000
  );
});
