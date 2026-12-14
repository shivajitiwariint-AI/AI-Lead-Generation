import crypto from "crypto";

/**
 * Email policy helpers (Master Phase 6) — pure functions, unit-tested.
 *
 * - Approval is bound to the exact recipient/subject/body/attachments via
 *   a content hash stored at approval time. Any later edit changes the
 *   hash and dispatch requires fresh approval.
 * - Daily sending is capped per tenant (pilot default 10/day), configurable
 *   via EMAIL_DAILY_CAP_PER_TENANT (0 blocks all sends).
 * - Simulated delivery exists only in explicit demo/test mode
 *   (ALLOW_SIMULATED_EMAIL=true). Production never falls back to it.
 */

export const DEFAULT_DAILY_EMAIL_CAP = 10;

export function getDailyEmailCap(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.EMAIL_DAILY_CAP_PER_TENANT?.trim();
  if (raw === undefined || raw === "") return DEFAULT_DAILY_EMAIL_CAP;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_DAILY_EMAIL_CAP;
  return n;
}

export function simulatedEmailAllowed(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.ALLOW_SIMULATED_EMAIL ?? "").trim().toLowerCase() === "true";
}

export function startOfUtcDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Deterministic JSON with sorted object keys (for attachment hashing). */
export function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export interface EmailContentFields {
  toAddress?: string | null;
  subject?: string | null;
  body?: string | null;
  attachments?: unknown;
}

/**
 * Hash of exactly what was approved: recipient (case-insensitive),
 * subject, body, and attachments. Any change produces a different hash.
 */
export function emailContentHash(fields: EmailContentFields): string {
  const payload = {
    to: (fields.toAddress ?? "").trim().toLowerCase(),
    subject: fields.subject ?? "",
    body: fields.body ?? "",
    attachments: fields.attachments ?? [],
  };
  return crypto.createHash("sha256").update(stableStringify(payload)).digest("hex");
}
