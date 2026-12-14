/**
 * Medhavya starter catalogue setup (Master Phase 4).
 *
 * Merges the Medhavya offering catalogue into a tenant's
 * CompanyProfile.products JSON. Idempotent: entries matched by
 * case-insensitive name; existing (owner-edited) entries always win.
 * Contains NO demo URLs, prices, or screenshots — the Company Owner fills
 * those in via Company settings after setup.
 *
 * SAFE BY DEFAULT: without `--execute` this is a dry run that prints the
 * catalogue and touches no database.
 *
 * Usage:
 *   node scripts/setup-medhavya-catalogue.js                (dry run)
 *   node scripts/setup-medhavya-catalogue.js --execute --tenant-slug=medhavya
 *   node scripts/setup-medhavya-catalogue.js --execute --tenant-id=<uuid>
 */

const SEED = [
  ["Business Website Development", "Design and development of business websites for companies that need a credible online presence.", "softwareit", "Businesses without a website or with an outdated website", "No professional online presence to build trust or receive enquiries", ["Custom business website", "Mobile-responsive design", "Enquiry/contact forms", "Basic SEO setup"], ["website", "web design", "business website", "landing page"], "Design, development, and launch of a business website"],
  ["Real Estate Websites", "Property-focused websites for builders and real-estate businesses to present projects and listings.", "realestate", "Builders, developers, and real-estate agencies", "Property details are scattered and not presented in one professional place", ["Project and listing pages", "Property galleries", "Enquiry capture per listing", "Location and amenity sections"], ["real estate website", "property website", "builder website", "project listings"], "Property website design, development, and listing presentation"],
  ["Real Estate CRM", "CRM software for real-estate teams to manage enquiries, follow-ups, and site visits.", "realestate", "Real-estate sales teams and builders", "Enquiries are lost or follow-ups are missed across spreadsheets and calls", ["Enquiry management", "Follow-up reminders", "Site-visit scheduling", "Sales pipeline tracking"], ["real estate crm", "property crm", "lead management", "site visit"], "CRM setup and configuration for real-estate sales workflows"],
  ["Society Management Software", "Software to help housing societies manage residents, complaints, notices, and facility operations.", "realestate", "Housing societies and facility managers", "Society administration is manual and registers/notices are hard to track", ["Resident records", "Complaint tracking", "Notice circulars", "Visitor and facility coordination"], ["society management", "housing society software", "facility management"], "Society management software deployment and configuration"],
  ["Document AI Enterprise", "AI-based document processing for enterprises to extract, classify, and search information in business documents.", "softwareit", "Enterprises with high-volume document workflows", "Manual document handling is slow and error-prone", ["Document data extraction", "Classification and tagging", "Searchable document access"], ["document ai", "document processing", "ocr", "data extraction"], "Document AI solution design and implementation"],
  ["AI Lead Generation", "AI-assisted lead generation and sales automation platform for finding, qualifying, and engaging prospects.", "softwareit", "Businesses that need a systematic online client-acquisition process", "Lead generation and follow-up depend entirely on manual effort", ["Lead discovery workflows", "AI qualification scoring", "Personalized outreach drafts with human approval", "Pipeline tracking"], ["ai lead generation", "sales automation", "lead qualification", "b2b leads"], "Platform onboarding, configuration, and sales-workflow setup"],
  ["Website Audit", "A review of an existing website covering performance, experience, and conversion basics, with findings and recommendations.", "softwareit", "Businesses unsure why their website is not generating enquiries", "Website visitors leave without enquiring and the cause is unclear", ["Performance review", "Mobile experience review", "Conversion-path review", "Prioritized recommendations"], ["website audit", "website performance", "website review"], "One-time website audit and findings report"],
  ["AI Chatbots", "Chatbots for business websites that answer visitor questions and capture enquiries.", "softwareit", "Businesses receiving repetitive website questions", "Visitor questions go unanswered outside business hours and enquiries are missed", ["Website chat widget", "Knowledge-base answers", "Lead capture", "Human handoff"], ["ai chatbot", "website chatbot", "chat widget", "virtual assistant"], "Chatbot configuration, knowledge setup, and website integration"],
  ["Generative AI Solutions", "Generative AI implementations tailored to a business use case, such as content or support automation.", "softwareit", "Businesses evaluating AI for content or support workflows", "Content and support work is repetitive and time-consuming", ["Use-case discovery", "Model/provider selection", "Integration with existing tools"], ["generative ai", "gen ai", "ai solutions", "llm"], "Generative AI solution design and implementation"],
  ["RAG Solutions", "Retrieval-augmented generation systems that let AI answer from a company's own documents and knowledge base.", "softwareit", "Businesses whose answers live in internal documents", "Staff and customers cannot quickly find answers buried in documents", ["Document ingestion and indexing", "Grounded answers with sources", "Access controls"], ["rag", "retrieval augmented generation", "knowledge base ai", "document search"], "RAG pipeline design, indexing, and integration"],
  ["Agentic AI", "AI agents that perform multi-step business workflows under human approval and oversight.", "softwareit", "Businesses with repetitive multi-step operations", "Multi-step operational work consumes team time and is inconsistently followed up", ["Workflow automation design", "Human approval gates", "Audit logging"], ["agentic ai", "ai agents", "workflow automation", "automation"], "Agent workflow design and implementation with approval controls"],
  ["Business Automation", "Automation of repetitive business processes across existing tools and systems.", "softwareit", "Teams spending hours on repetitive manual tasks", "Repetitive manual work slows operations and introduces errors", ["Process analysis", "Automation implementation", "Tool integrations"], ["business automation", "process automation", "workflow automation"], "Process automation consulting and implementation"],
  ["Custom CRM and ERP", "Custom CRM and ERP-style systems built around a business's own sales and operations processes.", "softwareit", "Businesses whose processes do not fit off-the-shelf software", "Off-the-shelf tools force awkward workarounds on core processes", ["Requirements study", "Custom modules", "User roles and permissions", "Reports"], ["custom crm", "custom erp", "business software", "custom software"], "Custom CRM/ERP design, development, and deployment"],
  ["IT Outsourcing", "Outsourced IT services for businesses that need ongoing technical support and development capacity.", "softwareit", "Businesses without an in-house technology team", "No in-house capacity for ongoing software support and maintenance", ["Dedicated technical support", "Maintenance and updates", "Ongoing development assistance"], ["it outsourcing", "managed it", "technical support", "software maintenance"], "Ongoing outsourced IT support under an agreed scope"],
  ["Technical Consulting", "Technology consulting on architecture, tooling, and digital transformation decisions.", "softwareit", "Businesses planning technology initiatives", "Unclear technology direction risks wasted investment", ["Technology assessment", "Architecture guidance", "Roadmap recommendations"], ["technical consulting", "it consulting", "technology advisory"], "Advisory engagement scoped per requirement"],
].map(([name, description, industry, targetCustomer, problemSolved, features, keywords, serviceScope]) => ({
  name,
  description,
  industry,
  targetCustomer,
  problemSolved,
  features,
  keywords,
  serviceScope,
  startingPrice: null,
  active: true,
}));

function parseArgs(argv) {
  const args = { execute: false, tenantSlug: null, tenantId: null };
  for (const a of argv) {
    if (a === "--execute") args.execute = true;
    else if (a.startsWith("--tenant-slug=")) args.tenantSlug = a.slice("--tenant-slug=".length);
    else if (a.startsWith("--tenant-id=")) args.tenantId = a.slice("--tenant-id=".length);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.execute) {
    console.log(`[dry-run] Medhavya catalogue: ${SEED.length} offerings (no prices/demo URLs — owner fills those in).`);
    for (const o of SEED) console.log(`  - ${o.name}`);
    console.log("[dry-run] No database was contacted. Re-run with --execute --tenant-slug=<slug> to apply.");
    return;
  }

  if (!args.tenantSlug && !args.tenantId) {
    throw new Error("Refusing to guess the tenant: pass --tenant-slug=<slug> or --tenant-id=<id> with --execute.");
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const tenant = args.tenantId
      ? await prisma.tenant.findUnique({ where: { id: args.tenantId } })
      : await prisma.tenant.findUnique({ where: { slug: args.tenantSlug } });
    if (!tenant) throw new Error("Tenant not found for the given slug/id.");
    if (tenant.slug === "platform") throw new Error("Refusing to write the catalogue into the platform tenant.");

    const profile = await prisma.companyProfile.findUnique({ where: { tenantId: tenant.id } });
    const existing = Array.isArray(profile?.products) ? profile.products : [];
    const key = (n) => String(n || "").trim().toLowerCase();
    const present = new Set(existing.map((p) => key(p?.name)));
    const merged = [...existing];
    let added = 0;
    for (const offer of SEED) {
      if (!present.has(key(offer.name))) {
        merged.push(offer);
        present.add(key(offer.name));
        added++;
      }
    }

    await prisma.companyProfile.upsert({
      where: { tenantId: tenant.id },
      create: { tenantId: tenant.id, products: merged },
      update: { products: merged },
    });

    console.log(
      `[execute] tenant=${tenant.slug} (${tenant.id}): ${added} offering(s) added, ${existing.length} existing kept, ${merged.length} total.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[setup-medhavya-catalogue] FAILED:", err.message);
  process.exit(1);
});
