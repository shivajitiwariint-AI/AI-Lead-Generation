import { normalizeCampaignSettings } from "@/lib/campaigns";
import { searchInput, type Search } from "./discovery-strategy";

export function campaignSearch(
  input: Search,
  campaign: {
    settings: unknown;
    objective: string | null;
    targetAudience: string | null;
    locations: unknown;
  },
) {
  const settings = normalizeCampaignSettings(campaign.settings);
  const locations = Array.isArray(campaign.locations)
    ? campaign.locations.filter((l): l is string => typeof l === "string" && !!l.trim())
    : [];
  if (settings.productName && input.products.some((p) => p !== settings.productName))
    throw new Error("Product outside campaign strategy");
  if (input.location && locations.length && !locations.includes(input.location))
    throw new Error("Location outside campaign strategy");
  return searchInput.parse({
    ...input,
    products: settings.productName ? [settings.productName] : input.products,
    buyer: input.buyer || settings.industries[0] || campaign.targetAudience?.slice(0, 100) || "",
    objective: input.objective || campaign.objective?.slice(0, 100) || undefined,
    location: input.location || locations[0] || "",
    keywords: Array.from(new Set([...input.keywords, ...settings.keywords])),
    icpIds: Array.from(new Set([...(input.icpIds ?? []), ...settings.icpIds])).slice(0, 5),
    limit: Math.min(input.limit, settings.dailyDiscoveryLimit),
  });
}
