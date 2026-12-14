/**
 * Bounded retry for transient TiDB/MySQL transaction failures.
 *
 * Row-lock waits can deadlock or time out under concurrency. Retrying the
 * whole transaction is safe because a failed transaction is rolled back.
 * Only known transient errors are retried - never validation or business
 * errors.
 */

const RETRYABLE_PATTERNS = [
  /deadlock/i,
  /lock wait timeout/i,
  /try again/i,
  /write conflict/i,
  /P2034/,
  /P2028/,
  /8027/, // TiDB: information schema is out of date
  /9007/, // TiDB: write conflict
  /1213/, // MySQL: deadlock
  /1205/, // MySQL: lock wait timeout
];

export function isRetryableDbError(error: unknown): boolean {
  const text = [ (error as any)?.code, (error as any)?.message ].filter(Boolean).join(" ");
  return RETRYABLE_PATTERNS.some((pattern) => pattern.test(text));
}

export async function withDbRetry<T>(
  fn: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const baseDelay = Math.max(0, options.baseDelayMs ?? 150);
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isRetryableDbError(error) || attempt === attempts) throw error;
      const delay = baseDelay * attempt + Math.floor(Math.random() * 50);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
