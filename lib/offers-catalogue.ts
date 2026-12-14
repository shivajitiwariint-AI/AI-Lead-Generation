/**
 * Offer catalogue (Master Phase 4).
 *
 * Tenant catalogue entries live in CompanyProfile.products / .services JSON.
 * This module is the single normalizer for that shape: it validates and
 * trims owner-entered values, drops unsafe URLs, never invents prices or
 * demo links, and preserves legacy keys (`priceHint`, custom fields are
 * dropped by the normalizer — see normalizeOffer).
 */

export interface CatalogueOffer {
  name: string;
  description?: string;
  industry?: string;
  targetCustomer?: string;
  problemSolved?: string;
  features: string[];
  keywords: string[];
  demoUrl?: string;
  screenshots: string[];
  videoDemoUrl?: string;
  startingPrice: number | null;
  currency?: string;
  billingModel?: string;
  monthlySubscription: boolean;
  serviceScope?: string;
  proposalTemplate?: string;
  /** Legacy free-text price hint kept for backward compatibility. */
  priceHint?: string;
  /** Inactive offerings stay in the catalogue but are excluded from matching. */
  active: boolean;
}

function cleanString(value: unknown, max = 2000): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, max);
  return trimmed || undefined;
}

function cleanUrl(value: unknown): string | undefined {
  const raw = cleanString(value, 500);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function cleanStringArray(value: unknown, maxItems = 30, maxLen = 200): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const s = cleanString(item, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Normalize one raw catalogue entry. Returns null when there is no usable
 * name. Unknown/unsafe values are dropped, never fabricated.
 */
export function normalizeOffer(raw: unknown): CatalogueOffer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = cleanString(r.name, 200);
  if (!name) return null;

  return {
    name,
    description: cleanString(r.description),
    industry: cleanString(r.industry, 100),
    targetCustomer: cleanString(r.targetCustomer),
    // Legacy alias used by some profiles.
    problemSolved: cleanString(r.problemSolved ?? r.problem),
    features: cleanStringArray(r.features),
    keywords: cleanStringArray(r.keywords),
    demoUrl: cleanUrl(r.demoUrl),
    screenshots: cleanStringArray(r.screenshots, 20, 500).filter((s) => cleanUrl(s) !== undefined),
    videoDemoUrl: cleanUrl(r.videoDemoUrl),
    startingPrice: cleanPrice(r.startingPrice),
    currency: cleanString(r.currency, 10)?.toUpperCase(),
    billingModel: cleanString(r.billingModel, 100),
    monthlySubscription: r.monthlySubscription === true,
    serviceScope: cleanString(r.serviceScope),
    proposalTemplate: cleanString(r.proposalTemplate, 5000),
    priceHint: cleanString(r.priceHint, 200),
    active: r.active !== false,
  };
}

/** Normalize a whole products/services array (null/undefined stays null-safe empty). */
export function normalizeCatalogue(value: unknown): CatalogueOffer[] {
  if (!Array.isArray(value)) return [];
  const out: CatalogueOffer[] = [];
  for (const item of value) {
    const offer = normalizeOffer(item);
    if (offer) out.push(offer);
  }
  return out;
}

/** Only active offerings may be used for lead matching / AI outreach content. */
export function activeOffers(offers: CatalogueOffer[]): CatalogueOffer[] {
  return offers.filter((o) => o.active);
}

/**
 * Idempotent catalogue merge: existing (owner-edited) entries always win;
 * seed entries are appended only when no entry with the same normalized
 * name exists. Safe to run repeatedly.
 */
export function mergeCatalogue(
  existing: CatalogueOffer[],
  seed: CatalogueOffer[]
): CatalogueOffer[] {
  const key = (name: string) => name.trim().toLowerCase();
  const present = new Set(existing.map((o) => key(o.name)));
  const merged = [...existing];
  for (const offer of seed) {
    if (!present.has(key(offer.name))) {
      merged.push(offer);
      present.add(key(offer.name));
    }
  }
  return merged;
}

/**
 * Medhavya starter catalogue (tenant data, applied via
 * scripts/setup-medhavya-catalogue.js). Deliberately contains NO demo URLs,
 * prices, screenshots, or capability superlatives — the Company Owner fills
 * those in. Nothing here is hardcoded into core matching logic.
 */
export const MEDHAVYA_CATALOGUE_SEED: CatalogueOffer[] = [
  {
    name: "Business Website Development",
    description: "Design and development of business websites for companies that need a credible online presence.",
    industry: "softwareit",
    targetCustomer: "Businesses without a website or with an outdated website",
    problemSolved: "No professional online presence to build trust or receive enquiries",
    features: ["Custom business website", "Mobile-responsive design", "Enquiry/contact forms", "Basic SEO setup"],
    keywords: ["website", "web design", "business website", "landing page"],
    serviceScope: "Design, development, and launch of a business website",
  },
  {
    name: "Real Estate Websites",
    description: "Property-focused websites for builders and real-estate businesses to present projects and listings.",
    industry: "realestate",
    targetCustomer: "Builders, developers, and real-estate agencies",
    problemSolved: "Property details are scattered and not presented in one professional place",
    features: ["Project and listing pages", "Property galleries", "Enquiry capture per listing", "Location and amenity sections"],
    keywords: ["real estate website", "property website", "builder website", "project listings"],
    serviceScope: "Property website design, development, and listing presentation",
  },
  {
    name: "Real Estate CRM",
    description: "CRM software for real-estate teams to manage enquiries, follow-ups, and site visits.",
    industry: "realestate",
    targetCustomer: "Real-estate sales teams and builders",
    problemSolved: "Enquiries are lost or follow-ups are missed across spreadsheets and calls",
    features: ["Enquiry management", "Follow-up reminders", "Site-visit scheduling", "Sales pipeline tracking"],
    keywords: ["real estate crm", "property crm", "lead management", "site visit"],
    serviceScope: "CRM setup and configuration for real-estate sales workflows",
  },
  {
    name: "Society Management Software",
    description: "Software to help housing societies manage residents, complaints, notices, and facility operations.",
    industry: "realestate",
    targetCustomer: "Housing societies and facility managers",
    problemSolved: "Society administration is manual and registers/notices are hard to track",
    features: ["Resident records", "Complaint tracking", "Notice circulars", "Visitor and facility coordination"],
    keywords: ["society management", "housing society software", "facility management"],
    serviceScope: "Society management software deployment and configuration",
  },
  {
    name: "Document AI Enterprise",
    description: "AI-based document processing for enterprises to extract, classify, and search information in business documents.",
    industry: "softwareit",
    targetCustomer: "Enterprises with high-volume document workflows",
    problemSolved: "Manual document handling is slow and error-prone",
    features: ["Document data extraction", "Classification and tagging", "Searchable document access"],
    keywords: ["document ai", "document processing", "ocr", "data extraction"],
    serviceScope: "Document AI solution design and implementation",
  },
  {
    name: "AI Lead Generation",
    description: "AI-assisted lead generation and sales automation platform for finding, qualifying, and engaging prospects.",
    industry: "softwareit",
    targetCustomer: "Businesses that need a systematic online client-acquisition process",
    problemSolved: "Lead generation and follow-up depend entirely on manual effort",
    features: ["Lead discovery workflows", "AI qualification scoring", "Personalized outreach drafts with human approval", "Pipeline tracking"],
    keywords: ["ai lead generation", "sales automation", "lead qualification", "b2b leads"],
    serviceScope: "Platform onboarding, configuration, and sales-workflow setup",
  },
  {
    name: "Website Audit",
    description: "A review of an existing website covering performance, experience, and conversion basics, with findings and recommendations.",
    industry: "softwareit",
    targetCustomer: "Businesses unsure why their website is not generating enquiries",
    problemSolved: "Website visitors leave without enquiring and the cause is unclear",
    features: ["Performance review", "Mobile experience review", "Conversion-path review", "Prioritized recommendations"],
    keywords: ["website audit", "website performance", "website review"],
    serviceScope: "One-time website audit and findings report",
  },
  {
    name: "AI Chatbots",
    description: "Chatbots for business websites that answer visitor questions and capture enquiries.",
    industry: "softwareit",
    targetCustomer: "Businesses receiving repetitive website questions",
    problemSolved: "Visitor questions go unanswered outside business hours and enquiries are missed",
    features: ["Website chat widget", "Knowledge-base answers", "Lead capture", "Human handoff"],
    keywords: ["ai chatbot", "website chatbot", "chat widget", "virtual assistant"],
    serviceScope: "Chatbot configuration, knowledge setup, and website integration",
  },
  {
    name: "Generative AI Solutions",
    description: "Generative AI implementations tailored to a business use case, such as content or support automation.",
    industry: "softwareit",
    targetCustomer: "Businesses evaluating AI for content or support workflows",
    problemSolved: "Content and support work is repetitive and time-consuming",
    features: ["Use-case discovery", "Model/provider selection", "Integration with existing tools"],
    keywords: ["generative ai", "gen ai", "ai solutions", "llm"],
    serviceScope: "Generative AI solution design and implementation",
  },
  {
    name: "RAG Solutions",
    description: "Retrieval-augmented generation systems that let AI answer from a company's own documents and knowledge base.",
    industry: "softwareit",
    targetCustomer: "Businesses whose answers live in internal documents",
    problemSolved: "Staff and customers cannot quickly find answers buried in documents",
    features: ["Document ingestion and indexing", "Grounded answers with sources", "Access controls"],
    keywords: ["rag", "retrieval augmented generation", "knowledge base ai", "document search"],
    serviceScope: "RAG pipeline design, indexing, and integration",
  },
  {
    name: "Agentic AI",
    description: "AI agents that perform multi-step business workflows under human approval and oversight.",
    industry: "softwareit",
    targetCustomer: "Businesses with repetitive multi-step operations",
    problemSolved: "Multi-step operational work consumes team time and is inconsistently followed up",
    features: ["Workflow automation design", "Human approval gates", "Audit logging"],
    keywords: ["agentic ai", "ai agents", "workflow automation", "automation"],
    serviceScope: "Agent workflow design and implementation with approval controls",
  },
  {
    name: "Business Automation",
    description: "Automation of repetitive business processes across existing tools and systems.",
    industry: "softwareit",
    targetCustomer: "Teams spending hours on repetitive manual tasks",
    problemSolved: "Repetitive manual work slows operations and introduces errors",
    features: ["Process analysis", "Automation implementation", "Tool integrations"],
    keywords: ["business automation", "process automation", "workflow automation"],
    serviceScope: "Process automation consulting and implementation",
  },
  {
    name: "Custom CRM and ERP",
    description: "Custom CRM and ERP-style systems built around a business's own sales and operations processes.",
    industry: "softwareit",
    targetCustomer: "Businesses whose processes do not fit off-the-shelf software",
    problemSolved: "Off-the-shelf tools force awkward workarounds on core processes",
    features: ["Requirements study", "Custom modules", "User roles and permissions", "Reports"],
    keywords: ["custom crm", "custom erp", "business software", "custom software"],
    serviceScope: "Custom CRM/ERP design, development, and deployment",
  },
  {
    name: "IT Outsourcing",
    description: "Outsourced IT services for businesses that need ongoing technical support and development capacity.",
    industry: "softwareit",
    targetCustomer: "Businesses without an in-house technology team",
    problemSolved: "No in-house capacity for ongoing software support and maintenance",
    features: ["Dedicated technical support", "Maintenance and updates", "Ongoing development assistance"],
    keywords: ["it outsourcing", "managed it", "technical support", "software maintenance"],
    serviceScope: "Ongoing outsourced IT support under an agreed scope",
  },
  {
    name: "Technical Consulting",
    description: "Technology consulting on architecture, tooling, and digital transformation decisions.",
    industry: "softwareit",
    targetCustomer: "Businesses planning technology initiatives",
    problemSolved: "Unclear technology direction risks wasted investment",
    features: ["Technology assessment", "Architecture guidance", "Roadmap recommendations"],
    keywords: ["technical consulting", "it consulting", "technology advisory"],
    serviceScope: "Advisory engagement scoped per requirement",
  },
].map((offer) => normalizeOffer(offer)!);
