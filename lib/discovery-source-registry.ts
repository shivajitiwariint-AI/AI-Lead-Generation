/**
 * Runtime discovery source registry.
 *
 * One extensible catalogue of every source the platform knows about, with
 * honest statuses: a source is never "operational" just because it is listed.
 * Tenant runtime state (saved authorized feeds, last successful retrieval) is
 * layered on top of the static definitions; no duplicate source settings are
 * created - feeds still live in ResearchSource.
 */

export type SourceStatus =
  | "verified"
  | "authorization_required"
  | "manual_only"
  | "unsupported"
  | "documented_not_integrated"
  | "unavailable";

export type OpportunityKind =
  | "direct_customer"
  | "freelance_project"
  | "contract_project"
  | "government_tender"
  | "corporate_procurement"
  | "website_prospect"
  | "inbound_enquiry";

export type SourceCategory =
  | "government_procurement"
  | "freelance_marketplace"
  | "job_contract_portal"
  | "corporate_procurement"
  | "business_directory"
  | "feed"
  | "inbound"
  | "website"
  | "data_provider";

export type AccessMethod =
  | "open_api"
  | "authorized_feed"
  | "api_credentials"
  | "webhook"
  | "document_upload"
  | "csv_import"
  | "manual"
  | "local_worker_open_data";

export type DiscoverySourceDefinition = {
  id: string;
  name: string;
  website: string;
  category: SourceCategory;
  countries: string[];
  industries: string[];
  opportunityTypes: OpportunityKind[];
  accessMethod: AccessMethod;
  capabilities: string[];
  filters: string[];
  pagination: string | null;
  authorization: "none" | "owner_feed_url" | "api_credentials" | "written_permission" | "platform_account";
  cost: "free" | "paid" | "unknown";
  rateLimit: string;
  attribution: string;
  termsUrl: string | null;
  status: SourceStatus;
  limitations: string;
  /** Retention conditions for retrieved records (defaults applied at runtime). */
  dataRetention?: string;
  /** Whether AI processing of retrieved content is permitted/assessed. */
  aiProcessing?: string;
  /** True when execution requires the owner's local worker. */
  workerRequired?: boolean;
  /** Operational connectivity, distinct from registration status. */
  connectivity?: "connected" | "configured" | "blocked_external" | "registered" | "manual_only";
};

const ALL = ["*"];

export const DISCOVERY_SOURCES: DiscoverySourceDefinition[] = [
  {
    id: "ted",
    name: "EU TED - Tenders Electronic Daily",
    website: "https://ted.europa.eu",
    category: "government_procurement",
    countries: ["EU", "EEA"],
    industries: ALL,
    opportunityTypes: ["government_tender", "contract_project"],
    accessMethod: "open_api",
    capabilities: ["full-text expert query", "CPV filter", "date range", "pagination"],
    filters: ["FT", "classification-cpv", "PD"],
    pagination: "page + limit (max 50 per request)",
    authorization: "none",
    cost: "free",
    rateLimit: "No published per-minute limit; the platform enforces 6 requests/min per tenant and user",
    attribution: "Publications Office of the European Union - TED",
    termsUrl: "https://ted.europa.eu/en/legal-notice",
    status: "verified",
    limitations: "Open API verified live; notices are displayed for review and are only evaluated by the Smart run when market scope is international or both.",
  },
  {
    id: "overture_places",
    name: "Overture Maps Places (open data)",
    website: "https://overturemaps.org",
    category: "business_directory",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["direct_customer", "website_prospect"],
    accessMethod: "local_worker_open_data",
    capabilities: [
      "bounded bbox places query",
      "country and locality filters",
      "taxonomy category filter",
      "dataset release, provenance and confidence per record",
    ],
    filters: ["bbox (span <= 2 degrees)", "country", "locality", "taxonomy.primary"],
    pagination: "Bounded single query (max 20 records); no worldwide download",
    authorization: "none",
    cost: "free",
    rateLimit: "Local worker only: max 20 records per query, query timeout <= 120s, jobs expire after 30 minutes queued",
    attribution: "Overture Maps Foundation - Places (open data; upstream providers Meta, Microsoft; CDLA-Permissive-2.0)",
    termsUrl: "https://overturemaps.org",
    status: "verified",
    limitations:
      "Connector verified live (release 2026-11-18.0) but executes only on the owner's local worker via DuckDB - connector availability is separate from worker online status. Records are inferred business prospects, never confirmed buying intent, and no personal contact data (emails/phones) is selected.",
    workerRequired: true,
    connectivity: "connected",
    dataRetention: "Tenant ResearchRun records retained under the platform data policy; records carry dataset attribution and must not be redistributed beyond licence terms.",
    aiProcessing: "Organization-level open data only; no personal contact fields are selected, so AI summarisation of listings is permitted under the dataset licence.",
  },
  {
    id: "authorized_feed",
    name: "Owner-authorized RSS / Atom / JSON feed",
    website: "https://www.rssboard.org/rss-specification",
    category: "feed",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["government_tender", "corporate_procurement", "direct_customer", "contract_project"],
    accessMethod: "authorized_feed",
    capabilities: ["RSS 2.0", "Atom", "JSON Feed", "structured buyer metadata", "entry normalization"],
    filters: ["source-side query parameters only when the source documents them"],
    pagination: "Source-dependent; the app reads one authorized URL per saved feed",
    authorization: "owner_feed_url",
    cost: "free",
    rateLimit: "Platform: 6 feed retrievals/min per tenant and user",
    attribution: "Every candidate keeps its original source URL",
    termsUrl: null,
    status: "verified",
    limitations: "The owner must confirm authorization and terms for each saved URL; entry links are never followed.",
  },
  {
    id: "inbound_enquiry",
    name: "First-party inbound enquiries",
    website: "/leads",
    category: "inbound",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["inbound_enquiry", "direct_customer"],
    accessMethod: "webhook",
    capabilities: ["signed webhook", "chatbot capture", "CRM lead linkage"],
    filters: ["status", "verification"],
    pagination: "Bounded batch (101)",
    authorization: "none",
    cost: "free",
    rateLimit: "Existing webhook limits",
    attribution: "First-party enquiry stored in the tenant CRM",
    termsUrl: null,
    status: "verified",
    limitations: "A submission alone never establishes buying intent; demand language is detected from the text.",
  },
  {
    id: "csv_reviewed",
    name: "Reviewed CSV import",
    website: "/research",
    category: "business_directory",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["direct_customer", "corporate_procurement", "contract_project"],
    accessMethod: "csv_import",
    capabilities: ["validated headers", "max 20 rows"],
    filters: ["source type", "dates", "explicit/withdrawn"],
    pagination: null,
    authorization: "none",
    cost: "free",
    rateLimit: "Existing discovery limit",
    attribution: "Each row keeps its original source URL and kind",
    termsUrl: null,
    status: "verified",
    limitations: "The reviewer confirms each record was manually verified and permitted.",
  },
  {
    id: "website_review",
    name: "Company website review",
    website: "/research",
    category: "website",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["website_prospect", "direct_customer"],
    accessMethod: "document_upload",
    capabilities: ["authorized excerpt review", "catalogue comparison", "PageSpeed (when configured)"],
    filters: ["registered website only"],
    pagination: null,
    authorization: "none",
    cost: "free",
    rateLimit: "Existing discovery limit",
    attribution: "Reviewer-supplied official page",
    termsUrl: null,
    status: "verified",
    limitations: "A website problem is an observed signal, not buying intent; no page is fetched by this review.",
  },
  {
    id: "google_places",
    name: "Google Places (New)",
    website: "https://developers.google.com/maps/documentation/places/web-service/op-overview",
    category: "data_provider",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["direct_customer", "website_prospect"],
    accessMethod: "api_credentials",
    capabilities: ["business search", "details"],
    filters: ["query", "location", "type"],
    pagination: "Up to 20 per page with next-page tokens",
    authorization: "api_credentials",
    cost: "paid",
    rateLimit: "Provider quotas apply",
    attribution: "Google Maps attribution required",
    termsUrl: "https://cloud.google.com/maps-platform/terms",
    status: "authorization_required",
    limitations: "Places API (New) must be enabled and billed; stored content is restricted by Google's terms.",
  },
  {
    id: "apollo",
    name: "Apollo.io",
    website: "https://www.apollo.io",
    category: "data_provider",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["direct_customer"],
    accessMethod: "api_credentials",
    capabilities: ["organization and people search", "enrichment"],
    filters: ["location", "industry", "size"],
    pagination: "Provider pagination",
    authorization: "api_credentials",
    cost: "paid",
    rateLimit: "Plan-based credits",
    attribution: "Provider terms",
    termsUrl: "https://www.apollo.io/terms",
    status: "authorization_required",
    limitations: "Paid plan and credit budget required; contact consent is never implied.",
  },
  {
    id: "hunter",
    name: "Hunter.io",
    website: "https://hunter.io",
    category: "data_provider",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["direct_customer"],
    accessMethod: "api_credentials",
    capabilities: ["domain search", "verification"],
    filters: ["domain"],
    pagination: "Provider pagination",
    authorization: "api_credentials",
    cost: "paid",
    rateLimit: "Plan-based credits",
    attribution: "Provider terms",
    termsUrl: "https://hunter.io/terms-of-service",
    status: "authorization_required",
    limitations: "Paid plan required for volume; personal contact harvesting is not permitted.",
  },
  {
    id: "contracts_finder",
    name: "UK Contracts Finder",
    website: "https://www.contractsfinder.service.gov.uk",
    category: "government_procurement",
    countries: ["GB"],
    industries: ALL,
    opportunityTypes: ["government_tender", "corporate_procurement"],
    accessMethod: "open_api",
    capabilities: ["OCDS search", "keyword", "date range", "pagination"],
    filters: ["keywords", "status", "published dates", "CPV"],
    pagination: "Cursor pagination via links.next (limit + cursor token)",
    authorization: "none",
    cost: "free",
    rateLimit: "Open data - use courteously; platform enforces 6 searches/min per tenant and user",
    attribution: "Cabinet Office / Crown Commercial Service - Contracts Finder (OGL)",
    termsUrl: "https://www.gov.uk/government/publications/open-contracting",
    status: "verified",
    limitations:
      "Official OCDS endpoint verified live 2026-12-15. The endpoint does not filter by keyword server-side (verified), so the connector scans bounded recent pages (max 5x100) and filters client-side to active tenders/amendments matching ICP keywords; awards are excluded and a search may legitimately return zero matches on a given day.",
  },
  {
    id: "find_a_tender",
    name: "UK Find a Tender",
    website: "https://www.find-tender.service.gov.uk",
    category: "government_procurement",
    countries: ["GB"],
    industries: ALL,
    opportunityTypes: ["government_tender", "corporate_procurement"],
    accessMethod: "open_api",
    capabilities: ["OCDS releases", "search"],
    filters: ["keywords", "dates", "CPV"],
    pagination: "Cursor pagination via links.next (limit + cursor token)",
    authorization: "none",
    cost: "free",
    rateLimit: "Open data - use courteously; API may return 429 with Retry-After (honored as a failed source)",
    attribution: "Crown Copyright - Find a Tender (OGL v3)",
    termsUrl: "https://www.gov.uk/government/publications/open-contracting",
    status: "verified",
    limitations:
      "Official OCDS API 1.0 verified live 2026-12-15 (legacy /api/2/releases returns 404). Above-threshold notices UK-wide under the Procurement Act 2023; server filters by stage, keywords filter client-side over bounded pages. Overlap with Contracts Finder is deduped by buyer+title before qualification.",
  },
  {
    id: "canadabuys",
    name: "CanadaBuys open procurement data",
    website: "https://canadabuys.canada.ca",
    category: "government_procurement",
    countries: ["CA"],
    industries: ALL,
    opportunityTypes: ["government_tender", "corporate_procurement"],
    accessMethod: "open_api",
    capabilities: ["open tender notices dataset", "search"],
    filters: ["keywords", "dates"],
    pagination: "Official daily CSV dataset (bounded download, client-side filtering)",
    authorization: "none",
    cost: "free",
    rateLimit: "Open data - use courteously; platform enforces 6 searches/min per tenant and user",
    attribution: "Government of Canada - CanadaBuys open data (Open Government Licence - Canada)",
    termsUrl: "https://open.canada.ca/en/open-government-licence-canada",
    status: "verified",
    limitations:
      "Official open-data CSV verified live 2026-12-15 (open.canada.ca dataset CanadaBuys tender notices). Client-side keyword filtering over the current open file; the file has no estimated-value column (values reported unknown, never invented) and personal contact columns are never selected or returned.",
  },
  {
    id: "sam_gov",
    name: "SAM.gov Contract Opportunities",
    website: "https://sam.gov",
    category: "government_procurement",
    countries: ["US"],
    industries: ALL,
    opportunityTypes: ["government_tender"],
    accessMethod: "api_credentials",
    capabilities: ["opportunities search", "attachments"],
    filters: ["keywords", "dates", "NAICS", "status"],
    pagination: "API pagination",
    authorization: "api_credentials",
    cost: "free",
    rateLimit: "API key quota",
    attribution: "US Government",
    termsUrl: "https://sam.gov/content/about",
    status: "authorization_required",
    limitations: "An API key and account are required; foreign supplier eligibility varies per notice.",
  },
  {
    id: "austender",
    name: "AusTender",
    website: "https://www.tenders.gov.au",
    category: "government_procurement",
    countries: ["AU"],
    industries: ALL,
    opportunityTypes: ["government_tender"],
    accessMethod: "open_api",
    capabilities: ["OCDS export", "search"],
    filters: ["keywords", "dates", "agency"],
    pagination: "OCDS pagination",
    authorization: "none",
    cost: "free",
    rateLimit: "Open data - use courteously",
    attribution: "Australian Government",
    termsUrl: "https://www.tenders.gov.au",
    status: "documented_not_integrated",
    limitations: "Connector not implemented yet.",
  },
  {
    id: "gebiz",
    name: "Singapore GeBIZ",
    website: "https://www.gebiz.gov.sg",
    category: "government_procurement",
    countries: ["SG"],
    industries: ALL,
    opportunityTypes: ["government_tender"],
    accessMethod: "manual",
    capabilities: ["public opportunity browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Portal terms",
    attribution: "Government of Singapore",
    termsUrl: "https://www.gebiz.gov.sg",
    status: "authorization_required",
    limitations: "No open API verified; account/terms may be required.",
  },
  {
    id: "gem",
    name: "GeM - Government e-Marketplace (India)",
    website: "https://gem.gov.in",
    category: "government_procurement",
    countries: ["IN"],
    industries: ALL,
    opportunityTypes: ["government_tender"],
    accessMethod: "manual",
    capabilities: ["bid listing"],
    filters: [],
    pagination: null,
    authorization: "written_permission",
    cost: "unknown",
    rateLimit: "Portal terms",
    attribution: "Government of India",
    termsUrl: "https://gem.gov.in",
    status: "authorization_required",
    limitations: "No documented open API for this use; automated collection needs written authorization.",
  },
  {
    id: "cppp",
    name: "CPPP - Central Public Procurement Portal (India)",
    website: "https://eprocure.gov.in",
    category: "government_procurement",
    countries: ["IN"],
    industries: ALL,
    opportunityTypes: ["government_tender"],
    accessMethod: "manual",
    capabilities: ["tender listing"],
    filters: [],
    pagination: null,
    authorization: "written_permission",
    cost: "unknown",
    rateLimit: "Portal terms",
    attribution: "Government of India",
    termsUrl: "https://eprocure.gov.in",
    status: "authorization_required",
    limitations: "No documented public API for this use; needs written authorization.",
  },
  {
    id: "upwork",
    name: "Upwork",
    website: "https://www.upwork.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project", "contract_project"],
    accessMethod: "api_credentials",
    capabilities: ["official API with approved app"],
    filters: ["documented API scopes"],
    pagination: "API pagination",
    authorization: "api_credentials",
    cost: "unknown",
    rateLimit: "App-based",
    attribution: "Upwork terms",
    termsUrl: "https://www.upwork.com/legal",
    status: "authorization_required",
    limitations: "OAuth app approval, data-retention/AI conditions and on-platform communication rules apply; no scraping.",
  },
  {
    id: "freelancer",
    name: "Freelancer.com",
    website: "https://www.freelancer.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project", "contract_project"],
    accessMethod: "api_credentials",
    capabilities: ["official API with app key"],
    filters: ["documented API filters"],
    pagination: "API pagination",
    authorization: "api_credentials",
    cost: "unknown",
    rateLimit: "App-based",
    attribution: "Freelancer terms",
    termsUrl: "https://www.freelancer.com/terms",
    status: "authorization_required",
    limitations: "App key and terms acceptance required; no scraping.",
  },
  {
    id: "peopleperhour",
    name: "PeoplePerHour",
    website: "https://www.peopleperhour.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.peopleperhour.com/terms",
    status: "manual_only",
    limitations: "No permitted discovery API verified.",
  },
  {
    id: "fiverr",
    name: "Fiverr",
    website: "https://www.fiverr.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.fiverr.com/terms_of_service",
    status: "manual_only",
    limitations: "No permitted buyer-requirement discovery API verified.",
  },
  {
    id: "guru",
    name: "Guru",
    website: "https://www.guru.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.guru.com/terms",
    status: "manual_only",
    limitations: "Permitted API access not verified.",
  },
  {
    id: "truelancer",
    name: "Truelancer",
    website: "https://www.truelancer.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.truelancer.com",
    status: "manual_only",
    limitations: "No permitted discovery API verified.",
  },
  {
    id: "contra",
    name: "Contra",
    website: "https://contra.com",
    category: "freelance_marketplace",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["freelance_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://contra.com",
    status: "manual_only",
    limitations: "No permitted discovery API verified.",
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    website: "https://www.linkedin.com",
    category: "job_contract_portal",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["contract_project", "direct_customer"],
    accessMethod: "manual",
    capabilities: ["manual profile review"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.linkedin.com/legal/user-agreement",
    status: "unsupported",
    limitations: "No permitted automated discovery; scraping and automation are prohibited.",
  },
  {
    id: "indeed",
    name: "Indeed",
    website: "https://www.indeed.com",
    category: "job_contract_portal",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "api_credentials",
    capabilities: ["publisher/partner API possibilities"],
    filters: ["partner-dependent"],
    pagination: "Partner-dependent",
    authorization: "api_credentials",
    cost: "unknown",
    rateLimit: "Partner-dependent",
    attribution: "Indeed terms",
    termsUrl: "https://www.indeed.com/legal",
    status: "authorization_required",
    limitations: "No partner credentials available; vacancies are never treated as commercial requirements.",
  },
  {
    id: "naukri",
    name: "Naukri",
    website: "https://www.naukri.com",
    category: "job_contract_portal",
    countries: ["IN"],
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "api_credentials",
    capabilities: ["employer/partner services"],
    filters: ["partner-dependent"],
    pagination: "Partner-dependent",
    authorization: "api_credentials",
    cost: "unknown",
    rateLimit: "Partner-dependent",
    attribution: "Naukri terms",
    termsUrl: "https://www.naukri.com",
    status: "authorization_required",
    limitations: "Recruiter data is personal data and is not harvested; vacancies are separated from sales opportunities.",
  },
  {
    id: "foundit",
    name: "Foundit",
    website: "https://www.foundit.in",
    category: "job_contract_portal",
    countries: ["IN"],
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://www.foundit.in",
    status: "manual_only",
    limitations: "No permitted discovery API verified.",
  },
  {
    id: "wellfound",
    name: "Wellfound",
    website: "https://wellfound.com",
    category: "job_contract_portal",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://wellfound.com",
    status: "manual_only",
    limitations: "No permitted discovery API verified.",
  },
  {
    id: "internshala",
    name: "Internshala",
    website: "https://internshala.com",
    category: "job_contract_portal",
    countries: ["IN"],
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "manual",
    capabilities: ["manual browsing"],
    filters: [],
    pagination: null,
    authorization: "platform_account",
    cost: "unknown",
    rateLimit: "Platform terms",
    attribution: "Platform",
    termsUrl: "https://internshala.com",
    status: "manual_only",
    limitations: "Internships and jobs are not commercial requirements.",
  },
  {
    id: "dice",
    name: "Dice",
    website: "https://www.dice.com",
    category: "job_contract_portal",
    countries: ["US"],
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "api_credentials",
    capabilities: ["partner data"],
    filters: ["partner-dependent"],
    pagination: "Partner-dependent",
    authorization: "api_credentials",
    cost: "unknown",
    rateLimit: "Partner-dependent",
    attribution: "Dice terms",
    termsUrl: "https://www.dice.com",
    status: "authorization_required",
    limitations: "No partner credentials available.",
  },
  {
    id: "remoteok",
    name: "Remote OK",
    website: "https://remoteok.com",
    category: "job_contract_portal",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "authorized_feed",
    capabilities: ["public JSON feed"],
    filters: [],
    pagination: "Feed",
    authorization: "written_permission",
    cost: "free",
    rateLimit: "Feed etiquette",
    attribution: "Remote OK attribution required",
    termsUrl: "https://remoteok.com",
    status: "documented_not_integrated",
    limitations: "Attribution terms must be confirmed before use.",
  },
  {
    id: "weworkremotely",
    name: "We Work Remotely",
    website: "https://weworkremotely.com",
    category: "job_contract_portal",
    countries: ALL,
    industries: ALL,
    opportunityTypes: ["contract_project"],
    accessMethod: "authorized_feed",
    capabilities: ["public RSS feed"],
    filters: [],
    pagination: "Feed",
    authorization: "written_permission",
    cost: "free",
    rateLimit: "Feed etiquette",
    attribution: "We Work Remotely attribution",
    termsUrl: "https://weworkremotely.com",
    status: "documented_not_integrated",
    limitations: "Terms must be confirmed; jobs are not commercial requirements.",
  },
];

export function selectDiscoverySources(params: {
  opportunityTypes?: OpportunityKind[];
  country?: string;
  statuses?: SourceStatus[];
  category?: SourceCategory;
}): DiscoverySourceDefinition[] {
  const countries = params.country?.toUpperCase();
  return DISCOVERY_SOURCES.filter((source) => {
    if (params.category && source.category !== params.category) return false;
    if (params.statuses?.length && !params.statuses.includes(source.status)) return false;
    if (
      params.opportunityTypes?.length &&
      !params.opportunityTypes.some((type) => source.opportunityTypes.includes(type))
    ) {
      return false;
    }
    if (countries) {
      const supported = source.countries.map((country) => country.toUpperCase());
      if (!supported.includes("*") && !supported.includes(countries)) return false;
    }
    return true;
  });
}

export function summarizeRegistry(): Record<SourceStatus, number> {
  const summary: Record<SourceStatus, number> = {
    verified: 0,
    authorization_required: 0,
    manual_only: 0,
    unsupported: 0,
    documented_not_integrated: 0,
    unavailable: 0,
  };
  for (const source of DISCOVERY_SOURCES) summary[source.status]++;
  return summary;
}

export type RuntimeSourceState = {
  id: string;
  name: string;
  status: SourceStatus;
  authorized: boolean;
  lastRetrieval: string | null;
  /** Local-worker execution marker (present only for overture_places). */
  execution?: string;
  /** Actual worker online state for this tenant; null when unknown here. */
  workerOnline?: boolean | null;
  /** Operational connectivity distinct from registration (M16). */
  connectivity: string;
  workerRequired: boolean;
  dataRetention: string;
  aiProcessing: string;
};

function deriveConnectivity(source: DiscoverySourceDefinition): string {
  if (source.connectivity) return source.connectivity;
  switch (source.status) {
    case "verified":
      return "connected";
    case "authorization_required":
      return "blocked_external";
    case "documented_not_integrated":
      return "registered";
    case "manual_only":
      return "manual_only";
    case "unsupported":
      return "blocked_external";
    default:
      return "registered";
  }
}

/**
 * Layer tenant runtime state over the static registry: saved authorized feeds
 * and the last Smart run that retrieved each source.
 */
export function runtimeSourceStates(input: {
  sources: Array<{ sourceType: string; url?: string | null; approved: boolean }>;
  runs: Array<{ createdAt: Date | string; criteria?: unknown }>;
  overtureRuns?: Array<{ createdAt: Date | string; criteria?: unknown }>;
}): Record<string, RuntimeSourceState> {
  const feeds = input.sources.filter(
    (source) => source.sourceType === "discovery_feed" && source.approved && source.url
  );
  const state: Record<string, RuntimeSourceState> = {};
  for (const source of DISCOVERY_SOURCES) {
    const lastRetrieval = (() => {
      if (source.id === "overture_places") {
        const overture = (input.overtureRuns ?? []).find(
          (run) => (run.criteria as { source?: unknown } | null)?.source === "overture_maps" ||
            (run.criteria as { jobId?: unknown } | null)?.jobId
        );
        return overture ? new Date(overture.createdAt).toISOString() : null;
      }
      for (const run of input.runs) {
        const feedsUsed = (
          (run.criteria as { smart?: { feeds?: Array<{ url?: string }> } } | null)?.smart?.feeds ?? []
        ).map((feed) => feed.url);
        if (source.id === "ted" && feedsUsed.some((url) => /api\.ted\.europa\.eu/.test(String(url)))) {
          return new Date(run.createdAt).toISOString();
        }
        if (
          (source.id === "authorized_feed" || source.id === "freetender") &&
          feedsUsed.some((url) => feeds.some((feed) => feed.url === url))
        ) {
          return new Date(run.createdAt).toISOString();
        }
      }
      return null;
    })();
    state[source.id] = {
      id: source.id,
      name: source.name,
      status: source.status,
      authorized:
        source.id === "authorized_feed"
          ? feeds.length > 0
          : ["ted", "inbound_enquiry", "csv_reviewed", "website_review", "overture_places"].includes(source.id)
            ? source.status === "verified"
            : false,
      lastRetrieval,
      connectivity: deriveConnectivity(source),
      workerRequired: source.workerRequired ?? false,
      dataRetention: source.dataRetention ?? "Per source terms; see limitations",
      aiProcessing: source.aiProcessing ?? "Not assessed - confirm source terms before AI processing",
      ...(source.id === "overture_places"
        ? { execution: "local_worker", workerOnline: null }
        : {}),
    };
  }
  return state;
}
