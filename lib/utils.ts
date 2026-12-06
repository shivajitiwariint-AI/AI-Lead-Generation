import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Sanitize error messages before sending to the client.
 * Never leak internal stack traces, DB errors, file paths, or secret fragments.
 */
export function safeError(err: any): string {
  const safeCodes = new Set([
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "FORBIDDEN",
    "UNAUTHENTICATED",
    "UNAUTHORIZED",
    "RATE_LIMIT",
  ]);
  if (err?.code && safeCodes.has(err.code)) {
    return err.message;
  }
  // Prisma P20xx errors and other internal errors should not leak details.
  if (err?.code?.startsWith("P")) return "Database error";
  return "Internal server error";
}
