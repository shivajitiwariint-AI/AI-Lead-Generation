export const dynamic = "force-dynamic";

/**
 * Liveness probe (Master Phase 14). Must stay dependency-free and fast:
 * it answers "is the process serving requests?", never "is the database up?"
 * (that is /api/ready). No secrets or tenant data are exposed.
 */
export async function GET() {
  return new Response(
    JSON.stringify({
      status: "ok",
      service: "ai-lead-generation",
      version: (process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 7),
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    }
  );
}
