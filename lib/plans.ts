import type { Prisma } from "@prisma/client";

/** Turn a plan name into a URL-safe unique slug. */
export function slugifyPlanName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

/** Perks are stored in the existing `features` JSON column as a string array. */
export function serializePerks(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export type PlanPayload = { data: Prisma.PlanUncheckedCreateInput } | { error: string };

/**
 * Validate and normalise a plan create/update body.
 * The same shape powers both the POST and PATCH handlers.
 */
export function planPayload(body: Record<string, unknown>): PlanPayload {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { error: "Plan name is required" };
  if (name.length > 100) return { error: "Plan name must be 100 characters or fewer" };

  const parsePrice = (value: unknown): number | null | string => {
    if (value === undefined || value === null || value === "") return null;
    const raw = Number(value);
    if (!Number.isFinite(raw) || raw < 0) return "Price must be a positive number";
    return Math.round(raw);
  };
  const priceMonthly = parsePrice(body.priceMonthly);
  if (typeof priceMonthly === "string") return { error: priceMonthly };
  const priceAnnual = parsePrice(body.priceAnnual);
  if (typeof priceAnnual === "string") return { error: priceAnnual };

  const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Math.round(Number(body.sortOrder)) : 0;
  const slug =
    typeof body.slug === "string" && body.slug.trim()
      ? slugifyPlanName(body.slug)
      : slugifyPlanName(name);

  const data: Prisma.PlanUncheckedCreateInput = {
    name,
    slug: slug || undefined,
    description:
      typeof body.description === "string" && body.description.trim()
        ? body.description.trim().slice(0, 500)
        : null,
    priceMonthly,
    priceAnnual,
    supportLevel:
      typeof body.supportLevel === "string" && body.supportLevel.trim()
        ? body.supportLevel.trim().slice(0, 100)
        : null,
    currency:
      typeof body.currency === "string" && body.currency.trim()
        ? body.currency.trim().toUpperCase().slice(0, 10)
        : "INR",
    ctaLabel:
      typeof body.ctaLabel === "string" && body.ctaLabel.trim()
        ? body.ctaLabel.trim().slice(0, 60)
        : null,
    active: typeof body.active === "boolean" ? body.active : true,
    featured: typeof body.featured === "boolean" ? body.featured : false,
    sortOrder,
    features: serializePerks(body.features) as Prisma.InputJsonValue,
    limits: (body.limits && typeof body.limits === "object"
      ? body.limits
      : {}) as Prisma.InputJsonValue,
  };

  return { data };
}
