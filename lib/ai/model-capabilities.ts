/**
 * Model capability rules (Master task: embedding integration).
 *
 * Ollama reports capabilities per installed model (`completion`, `tools`,
 * `embedding`). A chat model must never be used for embeddings and an
 * embedding-only model must never be used for chat. Vectors from different
 * models/dimensions must never share one index.
 */

export function modelCapabilities(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((value) => String(value).toLowerCase().replace(/^embeddings$/, "embedding"));
  if (raw && typeof raw === "object") {
    const value = (raw as Record<string, unknown>).capabilities;
    if (Array.isArray(value)) return value.map((item) => String(item).toLowerCase().replace(/^embeddings$/, "embedding"));
  }
  return [];
}

const CHAT_CAPABILITIES = ["completion", "chat", "tools"];

export interface CapabilitySubject {
  modelKey?: string | null;
  capabilities?: unknown;
}

/**
 * True when the model can produce embeddings. Explicit provider capabilities
 * win; a name hint is used only when no capability information exists.
 */
export function isEmbeddingCapable(model: CapabilitySubject): boolean {
  const caps = modelCapabilities(model.capabilities);
  if (caps.includes("embedding")) return true;
  if (caps.some((cap) => CHAT_CAPABILITIES.includes(cap))) return false;
  return /embed/i.test(String(model.modelKey ?? ""));
}

/** True when the model can run chat/completion. */
export function isChatCapable(model: CapabilitySubject): boolean {
  const caps = modelCapabilities(model.capabilities);
  if (caps.some((cap) => CHAT_CAPABILITIES.includes(cap))) return true;
  if (caps.includes("embedding")) return false;
  // No capability metadata: everything except an obvious embedding model is
  // treated as a chat model (legacy rows keep working).
  return !/embed/i.test(String(model.modelKey ?? ""));
}

/**
 * Identity of the vector space: same model AND same dimensions. Vectors with
 * different keys must never be compared or stored in the same index.
 */
export function vectorSpaceKey(modelKey: string, dimensions: number): string {
  return `${String(modelKey).trim().toLowerCase()}@${Math.max(0, Math.floor(dimensions))}`;
}

export function sameVectorSpace(
  a: { modelKey: string; dimensions: number },
  b: { modelKey: string; dimensions: number }
): boolean {
  return vectorSpaceKey(a.modelKey, a.dimensions) === vectorSpaceKey(b.modelKey, b.dimensions);
}
