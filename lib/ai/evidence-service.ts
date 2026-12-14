import {
  autoFilledFields,
  extractEvidence,
  extractionWarnings,
  fieldsNeedingReview,
  type ExtractedEvidence,
} from "@/lib/ai/evidence-extract";
import { extractWithLocalAi } from "@/lib/ai/evidence-ai";

export interface EvidenceExtractionResult {
  data: ExtractedEvidence;
  autoFilled: string[];
  needsReview: string[];
  warnings: string[];
  engine: "deterministic" | "local_ai";
  modelKey?: string;
  aiNotice?: string;
  aiAccepted?: string[];
  aiRejected?: string[];
  aiTruncated?: boolean;
  note: string;
}

/**
 * Shared extraction pipeline used by paste, document and URL imports.
 * AI is optional and always falls back to deterministic extraction with an
 * explicit notice; nothing is approved or source-certified here.
 */
export async function runEvidenceExtraction(params: {
  tenantId: string;
  text: string;
  sourceUrl?: string;
  useLocalAi?: boolean;
}): Promise<EvidenceExtractionResult> {
  const deterministic = extractEvidence(params.text, { sourceUrl: params.sourceUrl });
  const base: EvidenceExtractionResult = {
    data: deterministic,
    autoFilled: autoFilledFields(deterministic),
    needsReview: fieldsNeedingReview(deterministic),
    warnings: extractionWarnings(deterministic),
    engine: "deterministic",
    note:
      "Source-grounded extraction, not independently verified facts. Review every value, confirm source authorization yourself, and approve evidence manually.",
  };
  if (!params.useLocalAi) return base;

  try {
    const ai = await extractWithLocalAi({
      tenantId: params.tenantId,
      text: params.text,
      deterministic,
    });
    const warnings = extractionWarnings(ai.evidence);
    if (ai.truncated) warnings.push("Only the first 6,000 characters were sent to the local model.");
    if (ai.rejected.length) {
      warnings.push(
        `The local model proposed facts without a verbatim source excerpt; these were ignored: ${ai.rejected.join(", ")}.`
      );
    }
    return {
      ...base,
      data: ai.evidence,
      autoFilled: autoFilledFields(ai.evidence),
      needsReview: fieldsNeedingReview(ai.evidence),
      warnings,
      engine: "local_ai",
      modelKey: ai.modelKey,
      aiAccepted: ai.accepted,
      aiRejected: ai.rejected,
      aiTruncated: ai.truncated,
      note:
        "Local AI extracted facts must be backed by a verbatim source excerpt. Deterministic values win; ungrounded model values are discarded. Review before approval.",
    };
  } catch (error) {
    return {
      ...base,
      aiNotice:
        (error instanceof Error ? error.message : "Local AI is unavailable.") +
        " Deterministic extraction was used instead.",
    };
  }
}
