/**
 * Structured, redacting logger (Master Phase 14).
 *
 * One JSON line per event so Vercel/host log drains can parse it. Sensitive
 * keys are redacted before serialization; errors keep their message and a
 * short stack. `LOG_LEVEL` controls verbosity (debug|info|warn|error).
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY =
  /(password|passwd|secret|token|authorization|cookie|api[_-]?key|credential|private[_-]?key|signature)/i;

const MAX_STRING = 2000;
const MAX_ARRAY = 50;
const MAX_DEPTH = 6;

/** Deep-redact a value for logging. Never throws on circular structures. */
export function redactValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message.slice(0, MAX_STRING),
      stack: value.stack?.split("\n").slice(0, 8).join("\n"),
    };
  }
  if (seen.has(value as object)) return "[circular]";
  seen.add(value as object);
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => redactValue(item, depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY.test(key) ? "[redacted]" : redactValue(item, depth + 1, seen);
  }
  return out;
}

export function formatLogLine(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
  now: Date = new Date()
): string {
  return JSON.stringify({
    level,
    time: now.toISOString(),
    msg: message,
    ...(context && Object.keys(context).length
      ? { context: redactValue(context) as Record<string, unknown> }
      : {}),
  });
}

export const logger = {
  debug: (...args: unknown[]) => log("debug", ...args),
  info: (...args: unknown[]) => log("info", ...args),
  warn: (...args: unknown[]) => log("warn", ...args),
  error: (...args: unknown[]) => log("error", ...args),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Error) &&
    !(value instanceof Date)
  );
}

/** Keep console-style call sites working while producing structured context. */
function splitArgs(args: unknown[]): {
  message: string;
  context?: Record<string, unknown>;
} {
  const [head, ...rest] = args;
  const message =
    typeof head === "string" ? head : head instanceof Error ? head.message : "unstructured log";
  const pool = typeof head === "string" ? rest : args;
  if (pool.length === 0) return { message };
  if (pool.length === 1 && isPlainObject(pool[0])) {
    return { message, context: pool[0] };
  }
  return { message, context: { args: pool } };
}

/**
 * Log with console-compatible arguments: `logger.error("msg", error)` or
 * `logger.error("msg", { context })`. Everything after the message is
 * redacted before it is written.
 */
export function log(level: LogLevel, ...args: unknown[]): void {
  const configured = (process.env.LOG_LEVEL ?? "info").toLowerCase() as LogLevel;
  const threshold = LEVELS[configured] ?? LEVELS.info;
  if (LEVELS[level] < threshold) return;
  const { message, context } = splitArgs(args);
  const line = formatLogLine(level, message, context);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
