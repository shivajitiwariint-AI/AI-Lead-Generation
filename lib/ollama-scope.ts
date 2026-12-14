import { NextResponse } from "next/server";
import type { AuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

/** Resolve only after the caller passes the route's existing auth and permission checks. */
export async function resolveWorkerScope(req: Request, ctx: AuthContext) {
  const values = new URL(req.url).searchParams.getAll("tenantId");
  const requested = values[0]?.trim();
  if (values.length > 1 || (values.length && (!requested || requested.length > 36))) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Choose one workspace." } },
      { status: 400 }
    );
  }
  if (!requested || requested === ctx.tenantId) return ctx.tenantId!;
  if (!ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "This worker belongs to another workspace." } },
      { status: 403 }
    );
  }
  const tenant = await prisma.tenant.findUnique({
    where: requested === "platform" ? { slug: "platform" } : { id: requested },
    select: { id: true, status: true },
  });
  if (!tenant) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Workspace not found." } },
      { status: 404 }
    );
  }
  if (req.method !== "GET" && !["ACTIVE", "TRIAL"].includes(tenant.status)) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "This company is inactive." } },
      { status: 403 }
    );
  }
  return tenant.id;
}
