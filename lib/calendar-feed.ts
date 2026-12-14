import { createHash, createHmac, timingSafeEqual } from "crypto";

/**
 * Signed calendar feed tokens (Master Phase 12, server-only).
 *
 * The feed URL is a bearer secret for a tenant's read-only ICS calendar:
 *  - token = `<tenantId>.<base64url HMAC-SHA256("calendar-feed:<tenantId>")>`
 *  - the secret is CALENDAR_FEED_SECRET when configured, else CRON_SECRET
 *  - no secret => the feed fails closed (503), never open by default.
 */
export function calendarFeedSecret(env: Record<string, string | undefined> = process.env): string | null {
  const dedicated = (env.CALENDAR_FEED_SECRET ?? "").trim();
  if (dedicated.length >= 16) return dedicated;
  const fallback = (env.CRON_SECRET ?? "").trim();
  return fallback.length >= 16 ? fallback : null;
}

function feedSignature(tenantId: string, secret: string): string {
  return createHmac("sha256", secret).update(`calendar-feed:${tenantId}`).digest("base64url");
}

export function signCalendarFeedToken(tenantId: string, secret: string): string {
  return `${tenantId}.${feedSignature(tenantId, secret)}`;
}

export function verifyCalendarFeedToken(
  token: string,
  secret: string
): { valid: boolean; tenantId?: string } {
  const [tenantId, signature, ...rest] = String(token ?? "").split(".");
  if (!tenantId || !signature || rest.length) return { valid: false };
  const expected = feedSignature(tenantId, secret);
  const a = createHash("sha256").update(signature).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) ? { valid: true, tenantId } : { valid: false };
}

export function calendarFeedUrl(baseUrl: string, tenantId: string, secret: string): string {
  return `${baseUrl.replace(/\/$/, "")}/api/calendar/${signCalendarFeedToken(tenantId, secret)}`;
}
