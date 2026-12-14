import { describe, expect, it } from "vitest";
import {
  isChatCapable,
  isEmbeddingCapable,
  modelCapabilities,
  sameVectorSpace,
  vectorSpaceKey,
} from "@/lib/ai/model-capabilities";

describe("modelCapabilities", () => {
  it("normalizes arrays and object payloads", () => {
    expect(modelCapabilities(["Completion", "Tools"])).toEqual(["completion", "tools"]);
    expect(modelCapabilities({ capabilities: ["embedding"] })).toEqual(["embedding"]);
    expect(modelCapabilities(null)).toEqual([]);
    expect(modelCapabilities("embedding")).toEqual([]);
  });
});

describe("embedding vs chat capability", () => {
  it("uses explicit capabilities first", () => {
    expect(isEmbeddingCapable({ modelKey: "nomic-embed-text:latest", capabilities: ["embedding"] })).toBe(true);
    expect(isChatCapable({ modelKey: "nomic-embed-text:latest", capabilities: ["embedding"] })).toBe(false);
    expect(isEmbeddingCapable({ modelKey: "qwen2.5:3b", capabilities: ["completion", "tools"] })).toBe(false);
    expect(isChatCapable({ modelKey: "qwen2.5:3b", capabilities: ["completion", "tools"] })).toBe(true);
  });

  it("falls back to the model name only without capability metadata", () => {
    expect(isEmbeddingCapable({ modelKey: "nomic-embed-text:latest" })).toBe(true);
    expect(isChatCapable({ modelKey: "nomic-embed-text:latest" })).toBe(false);
    expect(isEmbeddingCapable({ modelKey: "gpt-4.1" })).toBe(false);
    expect(isChatCapable({ modelKey: "gpt-4.1" })).toBe(true);
    // Legacy rows with no metadata stay usable for chat.
    expect(isChatCapable({ modelKey: "legacy-model" })).toBe(true);
  });
});

describe("vector spaces", () => {
  it("keys vectors by model and dimension", () => {
    expect(vectorSpaceKey("Nomic-Embed-Text:latest", 768)).toBe("nomic-embed-text:latest@768");
    expect(
      sameVectorSpace(
        { modelKey: "nomic-embed-text:latest", dimensions: 768 },
        { modelKey: "nomic-embed-text:latest", dimensions: 768 }
      )
    ).toBe(true);
    expect(
      sameVectorSpace(
        { modelKey: "nomic-embed-text:latest", dimensions: 768 },
        { modelKey: "text-embedding-3-small", dimensions: 1536 }
      )
    ).toBe(false);
    expect(
      sameVectorSpace(
        { modelKey: "nomic-embed-text:latest", dimensions: 768 },
        { modelKey: "nomic-embed-text:latest", dimensions: 512 }
      )
    ).toBe(false);
  });
});
