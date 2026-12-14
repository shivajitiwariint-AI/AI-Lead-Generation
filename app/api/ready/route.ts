export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

const DB_TIMEOUT_MS = 5000;

/**
 * Readiness probe (Master Phase 14): checks the database with a timeout.
 * Returns 503 when a dependency is unavailable so a load balancer or uptime
 * monitor can act on it. Liveness is /api/health.
 */
export async function GET() {
  const started = Date.now();
  let databaseOk = false;
  let error: string | null = null;

  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("database check timed out")), DB_TIMEOUT_MS)
      ),
    ]);
    databaseOk = true;
  } catch (err) {
    error = (err as Error).message;
    logger.error("readiness check failed", { check: "database", error });
  }

  const body = {
    status: databaseOk ? "ready" : "not_ready",
    checks: { database: databaseOk ? "ok" : "failed" },
    latencyMs: Date.now() - started,
    timestamp: new Date().toISOString(),
    ...(error && !databaseOk ? { error } : {}),
  };
  return NextResponse.json(body, {
    status: databaseOk ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
