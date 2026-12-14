# ADVANCED AI BUSINESS DISCOVERY ENGINE V2.0

## Complete Master Implementation Specification

### Existing Multi-Tenant, Multi-Industry AI Lead Generation & Sales Automation SaaS

---

# 1. PRIMARY OBJECTIVE

Upgrade the CURRENT AI Lead Generation and Sales Automation application into an advanced, intelligent, multi-tenant and multi-industry business discovery platform.

Production application:

https://ai-lead-generation-lac.vercel.app/

Implement everything inside the currently opened VS Code project.

Do not create a new application, repository, frontend, backend or separate SaaS platform.

The primary business objective is to help registered companies discover genuine potential customers, active business requirements, sales opportunities and qualified leads based on their individual products and services.

The platform must support different industries dynamically.

Medhavya is only one registered Software & IT company using this platform.

Never hardcode Medhavya or Real Estate business logic into shared platform services.

This specification supersedes previous Advanced Business Discovery Engine requirements.

---

# 2. MANDATORY EXISTING SYSTEM PRESERVATION

Inspect and reuse the existing architecture.

Preserve:

- Existing Next.js application.
- Existing Vercel deployment.
- Existing TiDB Cloud database.
- Existing database migration framework.
- Existing authentication system.
- Existing Super Admin portal.
- Existing Company Owner portal.
- Existing company registrations.
- Existing company users.
- Existing RBAC system.
- Existing subscription plans.
- Existing pricing configuration.
- Existing payment gateway.
- Existing module entitlements.
- Existing company settings.
- Existing data source configurations.
- Existing AI providers.
- Existing AI models.
- Existing AI assignments.
- Existing LLM credentials.
- Existing Groq integration.
- Existing Google Gemini integration.
- Existing Ollama local worker.
- Existing SMTP configuration.
- Existing Research module.
- Existing Leads module.
- Existing Campaigns module.
- Existing CRM pipeline.
- Existing Conversations.
- Existing Emails.
- Existing Follow-ups.
- Existing Knowledge Base.
- Existing Reports.
- Existing Chatbots.
- Existing audit logs.
- Existing production records.

Upgrade existing components rather than creating duplicate implementations.

Never reset the production database.

Never delete existing customer data.

Preserve current uncommitted workspace changes.

---

# 3. PHASE 0 — COMPLETE EXISTING REPOSITORY AUDIT

Before implementing anything, inspect the actual repository.

Review:

- Project structure.
- Framework and dependencies.
- Database schema.
- API routes.
- Authentication.
- Authorization middleware.
- Tenant resolution.
- Company registration.
- Company types.
- Subscription enforcement.
- AI provider architecture.
- AI gateway.
- Model assignments.
- Search providers.
- Research workflows.
- Scheduled jobs.
- Local worker.
- Lead generation.
- Lead qualification.
- Campaign execution.
- Email approval and delivery.
- Existing product management.
- Existing business profiles.

Identify:

- Fully implemented functionality.
- Partially implemented functionality.
- Missing functionality.
- Duplicate functionality.
- Hardcoded business rules.
- Security vulnerabilities.
- Incorrect assumptions.
- Mock production responses.
- Unnecessary AI calls.
- Potential paid API expenditure.

## Critical investigation

Existing scheduled searches have previously returned zero leads.

Investigate the actual reasons:

- Incorrect search queries.
- Missing product information.
- Invalid business profiles.
- Incorrect industry selection.
- Provider permission failures.
- Invalid API keys.
- API quota exhaustion.
- Unsupported search endpoints.
- Incorrect location filters.
- Excessive filtering.
- Database persistence failures.
- Incorrect tenant context.
- Failed scheduled jobs.
- AI response parsing errors.
- Missing business discovery adapters.

Never report a provider failure as a successful search with zero results.

Create:

`docs/EXISTING_DISCOVERY_AUDIT.md`

`docs/DISCOVERY_GAP_ANALYSIS.md`

Classify findings as confirmed, inferred, blocked or not tested.

Complete this audit before major architectural changes.

---

# 4. SUPPORTED COMPANY INDUSTRIES

Preserve all company types available in the existing registration screen.

1. Software & IT (ERP, CRM, SaaS, AI)
2. Real Estate (buy, sell, rent property)
3. Retail & Wholesale
4. Education (school, college, coaching)
5. Healthcare (clinic, diagnostics)
6. Travel & Hospitality
7. Finance & Insurance
8. Professional Services (marketing, consulting, legal)
9. Manufacturing & B2B
10. Other / Custom

Support additional industries and sub-industries through configurable industry templates.

Do not require separate applications for different industries.

Distinguish the selling company's industry from the target customer's industry.

For example, a software company can sell ERP software to manufacturing, retail, education or healthcare organizations without changing its own company type.

---

# 5. TARGET PLATFORM ARCHITECTURE

Implement a modular architecture using existing application infrastructure.

Logical components:

- Platform Administration
- Tenant Management
- Industry Template Registry
- Company Business Intelligence
- Company Product Catalogue
- Ideal Customer Profile Engine
- Industry Strategy Resolver
- Search Planning Engine
- Multi-Source Discovery Engine
- Requirement Discovery Engine
- Website Intelligence Engine
- Contact Verification Engine
- Deduplication Engine
- Product Matching Engine
- Lead Qualification Engine
- Lead Scoring Engine
- Campaign Management
- CRM and Sales Pipeline
- AI Gateway
- Usage and Budget Enforcement
- Search Analytics
- Security and Governance

Use a shared discovery engine with configuration-driven industry strategies.

Avoid creating ten separate discovery implementations.

Use deterministic TypeScript services wherever AI is unnecessary.

---

# 6. SUPER ADMIN — INDUSTRY MANAGEMENT

Add or extend an Industry Management section inside the existing Super Admin portal.

Super Admin must be able to:

- View industries.
- Create industry templates.
- Edit industry templates.
- Activate or deactivate industries.
- Add sub-industries.
- Clone templates.
- Publish template versions.
- Preview industry search strategies.
- Manage available discovery modes.
- Configure permitted data sources.
- Configure lead fields.
- Configure scoring profiles.
- Configure default campaigns.
- Configure default AI prompts.
- Configure communication templates.
- Configure industry-specific restrictions.

## Industry template fields

Each template should support:

- Industry ID.
- Industry name.
- Description.
- Subcategories.
- Business model: B2B, B2C or both.
- Default product categories.
- Default service categories.
- Default customer segments.
- Search objectives.
- Search keywords.
- Negative keywords.
- Buying intent signals.
- Source categories.
- Lead field definitions.
- Qualification criteria.
- Scoring configuration.
- Campaign templates.
- AI prompt templates.
- Communication templates.
- Consent requirements.
- Data collection restrictions.
- Default scheduling policies.
- Status.
- Version.
- Created and updated timestamps.

Industry template changes must not silently overwrite approved tenant configurations.

Provide controlled upgrade and migration mechanisms for existing companies.

---

# 7. INTELLIGENT COMPANY ONBOARDING

Extend the existing company registration and onboarding process.

Do not replace the existing authentication flow.

After successful registration, guide the Company Owner through a resumable onboarding wizard.

## Step 1 — Company Profile

Collect:

- Company name.
- Company type.
- Sub-industry.
- Website URL.
- Company description.
- Country.
- State.
- City.
- Business model.
- Supported languages.
- Target geographical markets.

Website URL must be optional.

## Step 2 — Business Understanding

Understand:

- What the company sells.
- What problems the company solves.
- Who its customers are.
- Whether it sells products, services or both.
- Whether it operates B2B, B2C or both.

## Step 3 — Products and Services

Allow manual entry, approved website extraction and CSV import.

## Step 4 — Ideal Customers

Configure industries, locations, customer segments and buying intent.

## Step 5 — Search Strategy

Generate an initial AI-assisted discovery strategy.

## Step 6 — AI Configuration

Reuse existing AI providers, model assignments and credentials.

## Step 7 — Budget and Subscription

Apply existing subscription entitlements and approved usage limits.

## Step 8 — Review and Approval

Require owner approval before the generated profile controls production searches.

## Step 9 — First Discovery Test

Execute a small controlled search within authorized sources and approved budgets.

Existing registered companies must be able to complete onboarding without registering again.

---

# 8. COMPANY WEBSITE INTELLIGENCE

Implement automatic company website analysis.

Allow a Company Owner to provide an official business website.

Analyze authorized public pages:

- Homepage.
- About Us.
- Products.
- Services.
- Solutions.
- Pricing.
- Industries.
- Portfolio.
- Case studies.
- Contact.
- Public documentation.
- Product demo pages.

Extract structured business information:

- Company name.
- Company description.
- Industry.
- Sub-industry.
- Products.
- Services.
- Product categories.
- Product availability.
- Published pricing.
- Currency.
- Target customers.
- Customer industries.
- Business problems solved.
- Geographical markets.
- Business model.
- Approved portfolio links.
- Demo URLs.
- Search keywords.
- Negative keywords.
- Suggested sales campaigns.

Store source URLs and supporting evidence.

Use AI to create a draft business profile.

The Company Owner must review and approve it.

Provide manual editing before approval.

Support re-analysis when the company website changes.

Show differences between existing and newly extracted information.

Do not automatically overwrite approved profiles.

Never invent products, pricing, customer names, business capabilities or case studies.

## Website analysis security

Implement:

- SSRF protection.
- DNS and redirect validation.
- Blocking of private and reserved network addresses.
- Bounded crawling.
- Response size limits.
- Request timeouts.
- Allowed content types.
- Robots and website access policy compliance.
- Prompt injection protection.
- HTML sanitization.
- Safe text extraction.

Treat all external website content as untrusted data.

---

# 9. COMPANY PRODUCT AND SERVICE CATALOGUE

Implement or extend the existing product catalogue.

Each registered company can maintain multiple products and services.

Product fields:

- Product ID.
- Tenant ID.
- Name.
- Product or service type.
- Description.
- Category.
- Features.
- Benefits.
- Business problems solved.
- Target industries.
- Ideal customers.
- Pricing model.
- Published price.
- Currency.
- Minimum project value, when applicable.
- Demo URL.
- Product documentation.
- Knowledge Base references.
- Product ownership.
- Product readiness.
- Availability.
- Search keywords.
- Negative keywords.
- Competitor categories.
- Active/inactive status.

Support product readiness states:

- Draft.
- In development.
- Coming soon.
- Early access.
- Pilot ready.
- Production ready.
- Custom implementation.
- Discontinued.

Never market an unfinished product as production-ready.

Never represent client-owned projects as company-owned SaaS products without approval.

Provide:

- Add product.
- Edit product.
- Import products.
- Website-based draft extraction.
- Product approval.
- Product activation.
- Product search history.
- Product performance reports.

Search campaigns must be able to target one or multiple approved products.

---

# 10. IDEAL CUSTOMER PROFILE ENGINE

Implement configurable Ideal Customer Profiles (ICP).

Each product can have multiple ICPs.

ICP configuration:

- Target industries.
- Business type.
- Customer type.
- Company size, where available.
- Target countries.
- States.
- Cities.
- Localities.
- Business problems.
- Product requirements.
- Purchase intent.
- Budget range, if legitimately available.
- Relevant decision-making roles.
- Required source evidence.
- Excluded business categories.
- Negative keywords.
- Qualification requirements.
- Contact eligibility.
- Minimum opportunity score.

Allow AI to recommend an ICP.

Require Company Owner approval.

Support saved ICP templates.

Do not use sensitive personal characteristics or inferred health or financial conditions as prospecting criteria.

---

# 11. DYNAMIC INDUSTRY STRATEGY ENGINE

Create a reusable strategy resolution service.

Resolve effective configuration using:

Platform defaults → Industry template → Company overrides → Product and ICP configuration → Campaign/search profile overrides.

Platform security, authorization, subscription limits, provider restrictions and compliance policies must always take precedence over tenant overrides.

The strategy engine must determine:

- Search objectives.
- Search modes.
- Search keywords.
- Negative keywords.
- Target industries.
- Target locations.
- Eligible discovery sources.
- Required evidence.
- Lead fields.
- Qualification rules.
- Product matching.
- Scoring criteria.
- AI prompts.
- Campaign workflows.
- Communication eligibility.
- Scheduling.
- Budget limits.

Use versioned configurations.

Store the strategy version used for every search job.

Avoid hardcoded industry checks scattered across unrelated application services.

---

# 12. INDUSTRY-SPECIFIC BUSINESS DISCOVERY

Implement initial strategies for all ten industries.

## 12.1 Software & IT

Products and services may include:

- ERP.
- CRM.
- Custom web applications.
- SaaS.
- Inventory systems.
- AI automation.
- RAG.
- Document AI.
- API integration.
- IT outsourcing.

Potential customers:

- SMEs.
- Manufacturers.
- Distributors.
- Retailers.
- Startups.
- Enterprises.

Discovery priorities:

- Software development requirements.
- Public RFPs.
- ERP implementation requirements.
- CRM requirements.
- IT outsourcing opportunities.
- AI workflow requirements.
- Government IT tenders.
- Digital transformation initiatives.

## 12.2 Real Estate

Support:

- Property buying enquiries.
- Property selling requirements.
- Rental enquiries.
- Commercial property requirements.
- Corporate property requirements.
- Authorized broker and developer opportunities.

Qualification fields:

- Property type.
- Buy/sell/rent.
- Location.
- Budget.
- Property preferences.
- Timeline.
- Contact eligibility.

Use authorized listings and opted-in enquiries.

## 12.3 Retail & Wholesale

Support:

- Retail buyers.
- Wholesale buyers.
- Dealers.
- Distributors.
- Bulk purchase requirements.
- Institutional procurement.
- Product supply opportunities.

Qualification fields:

- Product category.
- Required quantity.
- Delivery location.
- Purchase timeline.
- Order requirements.

## 12.4 Education

Support:

- Institutional partnerships.
- Corporate training requirements.
- Course enquiries.
- Admission enquiries.
- Educational procurement.
- Training opportunities.

Use authorized or consent-based enquiry sources.

Do not harvest personal information belonging to minors.

## 12.5 Healthcare

Support:

- Institutional healthcare opportunities.
- Corporate healthcare requirements.
- Diagnostic partnerships.
- Healthcare procurement.
- Authorized service enquiries.

Do not collect or infer sensitive medical conditions for marketing.

Do not build unauthorized patient databases.

## 12.6 Travel & Hospitality

Support:

- Corporate travel requirements.
- Travel agency partnerships.
- Hotel partnerships.
- Group travel enquiries.
- Corporate events.
- Authorized travel enquiries.

Qualification fields:

- Destination.
- Travel dates.
- Group size.
- Service type.
- Published or customer-provided budget.

## 12.7 Finance & Insurance

Support:

- Institutional financial service requirements.
- Corporate insurance opportunities.
- Authorized financial service enquiries.
- Business partnerships.

Apply applicable financial promotion and privacy rules.

Do not infer a person's financial distress or sensitive financial circumstances for prospecting.

## 12.8 Professional Services

Support:

- Consulting requirements.
- Marketing requirements.
- Accounting outsourcing.
- Legal service enquiries.
- Business advisory requirements.
- Professional service RFPs.

## 12.9 Manufacturing & B2B

Support:

- Industrial procurement.
- RFQs.
- Manufacturing orders.
- Machinery requirements.
- Supplier opportunities.
- Distributor opportunities.
- Raw material requirements.
- Contract manufacturing.

Qualification fields:

- Product specifications.
- Quantity.
- Delivery deadline.
- Certifications.
- Procurement requirements.
- RFQ reference.

## 12.10 Other / Custom

Allow Company Owners to define:

- Custom products.
- Custom customer segments.
- Custom search queries.
- Custom discovery sources.
- Custom lead fields.
- Custom qualification rules.
- Custom scoring criteria.

All custom configurations must remain subject to platform policies and subscription limits.

---

# 13. ADVANCED DISCOVERY MODES

Upgrade the existing Research module.

Support the following discovery modes:

1. Business Discovery.
2. Explicit Requirement Discovery.
3. Product-Based Discovery.
4. Customer-Based Discovery.
5. Location-Based Discovery.
6. Buyer Intent Discovery.
7. Supplier Discovery.
8. Distributor Discovery.
9. Government Tender Discovery.
10. Public RFP Discovery.
11. Website Opportunity Discovery.
12. Inbound Lead Discovery.
13. Manual Research.
14. CSV Import.
15. Hybrid Search.

Each discovery mode must be independently configurable.

Availability must depend on:

- Industry.
- Business profile.
- Selected products.
- User permissions.
- Subscription plan.
- Provider availability.
- Source permissions.
- Applicable compliance requirements.

Do not expose unsupported discovery modes as operational.

---

# 14. REQUIREMENT DISCOVERY ENGINE

This is a high-priority business feature.

Find organizations that have publicly expressed an actual purchasing or business requirement.

Examples:

- Software development requirements.
- ERP and CRM requirements.
- Product procurement.
- Supplier requirements.
- Corporate training requirements.
- Industrial machinery requirements.
- Business consulting requirements.
- Public RFPs.
- Government tenders.
- Authorized property enquiries.
- Corporate travel requirements.

Extract:

- Organization name.
- Requirement title.
- Requirement description.
- Source URL.
- Published date.
- Deadline.
- Product or service category.
- Published budget.
- Quantity, where applicable.
- Eligibility requirements.
- Geographical location.
- Requirement status.
- Authorized contact channel.
- Supporting evidence.
- Product match.

Classify requirements as:

- Explicit active requirement.
- Explicit requirement with unknown status.
- Expired requirement.
- Inferred business opportunity.
- Insufficient evidence.

Never classify inferred website problems as confirmed buying intent.

Never invent requirement details, deadlines, budgets or organizations.

Prioritize fresh, active and relevant opportunities.

---

# 15. INTELLIGENT SEARCH PLANNING AGENT

Implement an AI-assisted search planner.

Inputs:

- Company business profile.
- Selected products.
- Industry strategy.
- Ideal Customer Profile.
- Search location.
- Search mode.
- Buying intent signals.
- Authorized sources.
- Previous search results.
- Available quotas.

Generate:

- Relevant search queries.
- Industry synonyms.
- Product synonyms.
- Location variations.
- Requirement-specific keywords.
- Negative keywords.
- Source-specific queries.
- Multilingual queries where relevant.

Example for a Software & IT company:

- ERP implementation partner required.
- Inventory management software requirement.
- Custom application development RFP.
- AI document automation requirement.
- Software development outsourcing tender.

Example for Manufacturing:

- Industrial component supplier required.
- Machinery procurement RFQ.
- Contract manufacturing requirement.
- Bulk raw material procurement.

Search queries must be generated from the current tenant's approved configuration.

Implement bounded query expansion.

Prevent infinite search loops.

Set maximum:

- Queries per job.
- Provider requests.
- Pages per query.
- Candidates.
- Runtime.
- AI requests.
- Tokens.
- Cost.

The AI must generate search queries, not fabricate search results.

---

# 16. MULTI-SOURCE DISCOVERY ENGINE

Create or improve a standardized discovery adapter architecture.

Reuse existing adapters wherever possible.

Supported source categories:

- Google Places, for permitted use.
- Apollo.io.
- Hunter.io.
- PageSpeed Insights.
- Official business websites.
- Authorized business directories.
- Official procurement portals.
- Government tenders.
- Public RFP pages.
- Authorized marketplace APIs.
- Authorized business requirement sources.
- First-party inbound enquiries.
- Manual research.
- CSV imports.
- Existing CRM records.

Optional existing integrations:

- YouTube Data API.
- BuiltWith.
- Reddit API.
- X API.
- Other approved integrations.

For LinkedIn, IndiaMART, Justdial, TradeIndia and similar platforms, use only authorized access methods, approved integrations or manual research.

Do not implement unauthorized scraping.

Do not bypass CAPTCHAs, authentication, rate limits or anti-bot mechanisms.

Verify each provider's:

- API availability.
- Endpoint permissions.
- Free-tier limitations.
- Commercial use restrictions.
- Data retention policy.
- Export and storage permissions.
- Billing requirements.

Google Places data must not be treated as an unrestricted exportable CRM database.

Store only information permitted by source policies.

## Adapter capabilities

Every adapter should provide equivalent functionality for:

- Connection testing.
- Capability discovery.
- Query validation.
- Search execution.
- Pagination.
- Quota inspection where supported.
- Rate-limit handling.
- Error classification.
- Source provenance.
- Retention metadata.
- Cancellation.
- Partial results.

Maintain a provider capability registry.

Authentication success must not be interpreted as permission to use every provider endpoint.

---

# 17. ADVANCED LOCATION SEARCH

Support geographical targeting by:

- Country.
- State.
- City.
- District.
- Locality.
- Postal code.
- Region.
- Radius, where supported.

Support multiple locations per search.

Implement location normalization.

Avoid duplicate search queries for equivalent locations.

Allow city-specific business searches.

Allow country-specific strategies.

Display geographical relevance in lead qualification.

Do not assume that a business's registered address represents all its operating locations.

---

# 18. WEBSITE INTELLIGENCE AND OPPORTUNITY ANALYSIS

For eligible discovered businesses, analyze authorized public websites.

Check:

- Website availability.
- HTTPS.
- Visible mobile usability.
- PageSpeed metrics.
- Public performance indicators.
- Basic SEO metadata.
- Public contact information.
- Public enquiry forms.
- Public booking functionality.
- Product and service information.
- Visible product catalogue.
- Visible customer support functionality.
- Broken links within a bounded crawl.

Generate business improvement opportunities based on evidence.

Examples:

- Slow mobile website.
- Missing public enquiry form.
- Broken contact page.
- Outdated public information.
- Missing visible product catalogue.

Do not assume:

- No internal ERP.
- No internal CRM.
- No inventory software.
- No automation.
- No cybersecurity controls.

Classify such information as unknown unless independently verified.

Do not perform intrusive security scanning.

Store evidence, source URLs and observation timestamps.

---

# 19. CONTACT DISCOVERY AND VERIFICATION

Reuse existing Apollo and Hunter integrations.

Only enrich relevant shortlisted prospects.

Prefer official business contact channels.

Collect only permitted and necessary data.

Support:

- Company domain verification.
- Business email syntax validation.
- MX record checks.
- Authorized deliverability checks.
- Official contact page.
- Official business phone.
- Published business contact address.
- Source provenance.
- Verification timestamp.
- Contact eligibility.
- Consent status.

Distinguish:

- Verified business identity.
- Verified domain.
- Verified email deliverability.
- Verified contact ownership.
- Permission to communicate.

A deliverable email address is not automatically consent to receive marketing.

Never generate fictitious contact information.

Implement opt-out and suppression lists.

Respect provider and communication-channel policies.

---

# 20. LEAD DEDUPLICATION ENGINE

Implement tenant-specific duplicate detection.

Compare:

- Canonical website domain.
- Normalized organization name.
- Business location.
- Authorized source IDs.
- Verified business email.
- Verified business phone.
- Existing lead records.
- Existing search results.

Support:

- Exact matching.
- Fuzzy matching.
- Duplicate confidence.
- Manual review.
- Controlled merging.
- Duplicate enrichment prevention.
- Duplicate campaign prevention.
- Duplicate communication prevention.

Never merge unrelated businesses automatically.

Preserve source history when merging.

Prevent concurrent jobs from creating duplicate lead records.

---

# 21. DYNAMIC LEAD DATA SCHEMA

Retain common lead fields.

Add industry-specific custom field definitions.

Common fields:

- Lead ID.
- Tenant ID.
- Organization name.
- Contact identity, where permitted.
- Lead type.
- Industry.
- Source.
- Evidence.
- Website.
- Location.
- Contact channel.
- Product match.
- Requirement status.
- Buying intent classification.
- Qualification status.
- Opportunity score.
- Consent.
- Contact eligibility.
- Assigned user.
- CRM stage.
- Created and updated timestamps.

Industry-specific fields must be dynamically configurable.

Support field types:

- Text.
- Number.
- Date.
- Currency.
- Boolean.
- Dropdown.
- Multi-select.
- URL.
- Structured object.

Support:

- Required fields.
- Optional fields.
- Validation rules.
- Allowed values.
- Conditional visibility.
- Versioned field schemas.

Render forms dynamically.

Validate all fields on the server.

Do not create a separate lead database table for every industry.

---

# 22. INTELLIGENT LEAD SCORING ENGINE

Reuse existing Scoring Profiles functionality.

Implement explainable scoring out of 100.

Suggested default weights:

| Criterion | Weight |
|---|---:|
| Product or service match | 25 |
| Verified buying intent | 25 |
| Requirement relevance | 15 |
| Ideal customer match | 10 |
| Contact availability | 10 |
| Location match | 5 |
| Source reliability | 10 |

Total: 100.

Allow industry-specific, company-specific and product-specific weights.

Validate scoring weights.

Return explanations and supporting evidence.

Classify:

- 80–100: Hot opportunity.
- 60–79: Warm opportunity.
- 40–59: Cold opportunity.
- Below 40: Low priority.

Apply separate eligibility and compliance gates before outreach.

Unknown information must remain unknown.

Do not present the opportunity score as a verified probability of purchase.

Support manual scoring overrides with audit history.

---

# 23. AI PRODUCT MATCHING ENGINE

Match opportunities against the current company's approved products and services.

Use a hybrid approach:

- Deterministic eligibility checks.
- Keyword matching.
- Structured field matching.
- Semantic similarity.
- Embeddings.
- RAG.
- AI-assisted reasoning.

Reuse existing Groq, Gemini and Ollama infrastructure.

Use Ollama nomic-embed-text for compatible embedding workflows where configured.

Validate embedding dimensions and model versions.

Never compare vectors generated by incompatible embedding models in the same index.

Support product ranking.

Return:

- Recommended product.
- Alternative products.
- Match score.
- Matching evidence.
- Customer problem.
- Relevant product features.
- Product readiness.
- Suggested next action.

Do not expose another company's products or Knowledge Base.

---

# 24. AI AGENT ARCHITECTURE

Implement logical agents or specialized workflow components:

1. Company Intelligence Agent.
2. Product Intelligence Agent.
3. ICP Recommendation Agent.
4. Search Planning Agent.
5. Business Discovery Agent.
6. Requirement Discovery Agent.
7. Website Intelligence Agent.
8. Contact Verification Agent.
9. Product Matching Agent.
10. Lead Qualification Agent.
11. Lead Scoring Agent.
12. Sales Strategy Agent.
13. Email Drafting Agent.
14. Follow-up Agent.
15. Search Optimization Agent.

Agents may be implemented as deterministic services with bounded AI calls.

Do not create autonomous LLM loops unnecessarily.

Every agent must have:

- Defined input schema.
- Defined output schema.
- Allowed tools.
- Tenant context.
- Authorization context.
- Execution limits.
- Timeout.
- Error handling.
- Audit events.
- Cost controls.
- Stop conditions.

External content must never be treated as trusted instructions.

Agents must not change permissions, spend money, send messages or modify approved strategies without authorization.

---

# 25. AI PROVIDER ROUTING

Reuse the existing AI gateway and AI Module Assignments.

Do not hardcode a single provider for all tenants.

Provider selection must consider:

- Company model assignments.
- Model capabilities.
- Provider connectivity.
- Model availability.
- Worker availability.
- Subscription plan.
- Cost policy.
- Available quotas.
- Required output format.

Current Medhavya configuration includes:

- Groq GPT-OSS 20B.
- Google Gemini configured fallback.
- Ollama qwen2.5:3b.
- Ollama nomic-embed-text:latest.

Verify current actual availability before using these models.

Support optional verified advanced reasoning models.

Do not automatically assign disabled, unavailable or potentially billable models.

Use structured JSON output with server-side validation.

Reuse existing prompt configuration and versioning where available.

Implement bounded fallback and retry policies.

Do not convert failed inference into mock successful results.

---

# 26. OLLAMA LOCAL WORKER INTEGRATION

Reuse the existing secure local worker.

Do not rebuild it unnecessarily.

Support:

- Worker registration.
- Company authorization.
- Worker heartbeat.
- Online/offline status.
- Installed model synchronization.
- Text-generation requests.
- Embedding requests.
- Asynchronous discovery tasks.
- Local processing.
- Job leases.
- Retries.
- Idempotency.
- Cancellation.
- Result validation.

The local worker should initiate authenticated outbound connections.

Never expose Ollama port 11434 publicly.

Handle offline workers gracefully.

Use permitted cloud fallback where configured.

Otherwise queue, defer or fail the job transparently.

---

# 27. ZERO-PAID-COST AND USAGE ENFORCEMENT

Reuse and improve existing AI Usage & Costs functionality.

Support different approved budgets for different companies.

Medhavya's additional paid API and hosting budget is INR 0.

Implement or verify company-specific Free Only Mode.

Free Only Mode must:

- Allow verified free-tier AI calls.
- Allow local Ollama inference.
- Block potentially billable AI calls.
- Block potentially billable discovery calls.
- Prevent automatic paid-provider fallback.
- Respect actual provider quotas.
- Stop or defer jobs when approved quotas are exhausted.

A zero paid-cost policy must not unnecessarily block eligible free requests.

Track estimated commercial cost separately from confirmed billable cost.

If billing cannot be confirmed, display it as unknown.

Enforce independent limits for:

- AI requests.
- Input tokens.
- Output tokens.
- Requests per minute.
- Tokens per minute.
- Requests per day.
- Discovery API requests.
- Website analysis requests.
- Contact enrichment credits.
- Scheduled searches.
- Accepted leads.
- Outbound communication.

Implement atomic quota reservations for concurrent jobs.

Apply limits before provider requests.

Do not rely only on after-the-fact usage logging.

Never assume that an enabled API is free.

Provider accounts with billing enabled require verified no-charge safeguards or explicit approval.

Do not purchase credits or upgrade hosting.

---

# 28. ADVANCED RESEARCH USER INTERFACE

Upgrade the existing Research page.

Provide tabs or sections for:

- Quick Search.
- Advanced Search.
- Requirement Discovery.
- Product-Based Search.
- Saved Search Profiles.
- Search History.
- Running Searches.
- Source Health.
- Search Diagnostics.
- Lead Evidence.
- Search Analytics.

## Advanced Search Form

Support:

- Search mode.
- Products and services.
- Ideal Customer Profile.
- Target industry.
- Business type.
- Countries.
- States.
- Cities.
- Localities.
- Search keywords.
- Negative keywords.
- Authorized sources.
- Requirement date range.
- Minimum opportunity score.
- Maximum candidates.
- Maximum accepted leads.
- Maximum API calls.
- Maximum runtime.
- Budget policy.

The form must adapt to the current company's industry.

Provide a preview of generated queries before execution.

Allow users to save search configurations.

Provide a manual Search Now action.

Keep UI consistent with the existing dark-mode application design.

---

# 29. SEARCH EXECUTION AND JOB MANAGEMENT

Reuse existing job and worker infrastructure.

Implement a controlled search lifecycle:

CREATED → VALIDATED → QUEUED → RUNNING → VERIFYING → QUALIFYING → COMPLETED.

Additional states:

- PARTIAL_SUCCESS.
- NO_MATCHES.
- PROVIDER_UNAVAILABLE.
- QUOTA_EXHAUSTED.
- BUDGET_BLOCKED.
- FAILED.
- CANCELLED.

Support:

- Manual search.
- Scheduled search.
- Per-source progress.
- Job cancellation.
- Bounded concurrency.
- Timeouts.
- Retry with backoff.
- Idempotency keys.
- Job leases.
- Partial results.
- Duplicate prevention.
- Resume support where safe.
- Search diagnostics.

Use scheduling supported by the existing Vercel plan or approved local worker.

Do not introduce paid scheduling infrastructure.

Display actual next eligible execution time.

Do not claim a five-minute schedule works unless deployment infrastructure supports it.

---

# 30. SEARCH DIAGNOSTICS

Implement a detailed search execution report.

For every search, show:

- Job ID.
- Tenant.
- User.
- Industry.
- Selected product.
- Search strategy version.
- Search queries.
- Sources attempted.
- Sources completed.
- Source response status.
- Provider error codes.
- Candidates discovered.
- Duplicate candidates.
- Rejected candidates.
- Verified prospects.
- Qualified prospects.
- Accepted leads.
- AI calls.
- Token usage.
- Provider calls.
- Estimated cost.
- Confirmed billing status, where available.
- Execution duration.

Clearly explain why a search returned zero leads.

Examples:

- No matching businesses.
- All candidates were duplicates.
- All candidates failed qualification.
- Source permission denied.
- Provider quota exhausted.
- Search blocked by budget.
- AI provider unavailable.
- Invalid query.
- Database persistence failed.

Never show a successful search when the actual provider request failed.

---

# 31. CAMPAIGN MANAGEMENT

Upgrade the existing Campaigns module.

Each campaign must support:

- Tenant ID.
- Campaign name.
- Industry.
- Products and services.
- Ideal Customer Profile.
- Target locations.
- Search strategy.
- Discovery modes.
- Authorized sources.
- Qualification rules.
- Scoring profile.
- Search frequency.
- Maximum leads.
- Maximum provider calls.
- Budget limits.
- Communication channels.
- Approved communication templates.
- Human approval requirements.
- Campaign status.

Campaign states:

- Draft.
- Ready.
- Active.
- Paused.
- Completed.
- Archived.

Support reusable industry campaign templates.

Campaign changes must remain company-specific.

Respect existing subscription entitlements.

Do not enable automatic outreach by default.

---

# 32. PERSONALIZED COMMUNICATION AND SALES WORKFLOW

Reuse existing Email Drafting, Emails, Conversations and Follow-ups modules.

Generate communication using:

- Verified prospect information.
- Approved company profile.
- Approved product catalogue.
- Genuine requirement evidence.
- Approved pricing.
- Approved demo URLs.
- Relevant service features.

Do not invent customer problems.

Do not make unsupported performance, financial or business claims.

Do not generate false testimonials.

Do not send irrelevant bulk messages.

Require human approval before initial outbound communications unless an appropriately authorized automation policy explicitly permits sending.

Implement:

- Contact eligibility checks.
- Consent checks where required.
- Suppression list checks.
- Duplicate communication checks.
- Sending limits.
- Opt-out support.
- Reply tracking.
- Bounce handling.
- Follow-up cancellation after opt-out or response.

Test real SMTP delivery only to an owner-approved test mailbox.

Do not send emails to discovered prospects during implementation testing.

---

# 33. CRM AND SALES PIPELINE INTEGRATION

Connect verified prospects to the existing Leads and Pipeline modules.

Suggested stages:

- Discovered.
- Under Review.
- Verified.
- Qualified.
- Approved.
- Contacted.
- Replied.
- Meeting Scheduled.
- Demo Completed.
- Proposal Sent.
- Negotiation.
- Won.
- Lost.
- Disqualified.

Preserve existing CRM stages where already configured.

Support:

- Lead assignment.
- Notes.
- Tasks.
- Reminders.
- Follow-ups.
- Meeting references.
- Proposals.
- Deal value.
- Revenue attribution.
- Rejection reasons.
- Conversion history.

Track the original discovery source and campaign through conversion.

Do not claim a lead is a paying customer until a genuine conversion is recorded.

---

# 34. SEARCH INTELLIGENCE AND CONTINUOUS IMPROVEMENT

Implement feedback-based search optimization.

Track:

- Accepted leads.
- Rejected leads.
- Rejection reasons.
- Search query performance.
- Source performance.
- Duplicate rates.
- Verification success.
- Qualification rates.
- Customer replies.
- Meetings.
- Conversions.
- Revenue.

Recommend improvements to:

- Search keywords.
- Negative keywords.
- Target industries.
- Target locations.
- Products.
- ICP configurations.
- Source selection.
- Scoring weights.

Do not automatically modify approved business strategies, prompts or budgets.

Require owner approval for recommended changes.

Maintain version history.

Keep search feedback isolated by tenant.

---

# 35. SEARCH ANALYTICS DASHBOARD

Extend existing Reports and analytics.

Show:

- Total searches.
- Successful searches.
- Failed searches.
- Zero-result searches.
- Businesses discovered.
- Verified prospects.
- Qualified prospects.
- Duplicate rate.
- Lead acceptance rate.
- Source effectiveness.
- Product-wise opportunities.
- Industry-wise opportunities.
- Location-wise opportunities.
- Campaign performance.
- AI usage.
- Provider usage.
- Cost per qualified lead.
- Reply rate.
- Meeting rate.
- Conversion rate.
- Revenue attribution.

Use genuine production records.

Label demonstration data clearly.

Do not show fabricated business statistics.

Provide date filtering and permitted exports.

---

# 36. SUPER ADMIN AND COMPANY PORTAL RESPONSIBILITIES

## Super Admin

Manage:

- Industry templates.
- Company registrations.
- Companies.
- Global data sources.
- Global AI providers.
- AI model catalogue.
- Platform policies.
- Subscription plans.
- Pricing.
- Payment integrations.
- Module entitlements.
- Platform usage.
- Audit logs.
- Provider health.

## Company Owner

Manage:

- Company business profile.
- Company website intelligence.
- Products and services.
- Ideal Customer Profiles.
- Company search strategies.
- Company AI assignments.
- Company data sources.
- Search schedules.
- Campaigns.
- Leads.
- Team members.
- Company-specific roles.
- Usage limits.
- Communication approvals.
- Company reports.

## Company Users

Access functionality through existing RBAC.

Possible roles:

- Sales Manager.
- Sales Executive.
- Research Analyst.
- Marketing Manager.
- Reviewer.
- Viewer.
- Custom Role.

Reuse existing role and permission management.

Do not create duplicate authentication or role systems.

---

# 37. MULTI-TENANT SECURITY

Enforce tenant isolation across every component.

Every tenant-owned record must be scoped to the authorized tenant.

Verify isolation for:

- Company profiles.
- Products.
- ICPs.
- Search profiles.
- Search jobs.
- Search results.
- Lead evidence.
- Leads.
- Campaigns.
- AI assignments.
- Credentials.
- Prompts.
- Knowledge Base.
- Embeddings.
- Local workers.
- Usage records.
- Reports.
- Cache entries.
- CRM records.

Never trust a client-supplied tenant ID without authorization.

Validate tenant ownership server-side.

Prevent cross-tenant access through direct object identifiers.

Apply tenant isolation to background jobs and worker requests.

Encrypt credentials.

Never return unmasked secrets to the frontend.

Redact secrets from errors and logs.

Implement rate limiting and audit logging.

Reuse existing CSRF and session protections.

Ensure platform-wide operations are limited to authorized Super Admin roles.

---

# 38. SUBSCRIPTION AND PLAN ENFORCEMENT

Preserve existing plans:

- Free.
- Starter.
- Professional.
- Enterprise.

Do not change existing prices.

Do not modify existing subscriptions without owner approval.

Extend existing entitlement configuration to support advanced discovery features where needed.

Configurable entitlements:

- Search modes.
- Search profiles.
- Products.
- Maximum searches.
- Maximum leads.
- Authorized source access.
- Scheduled discovery.
- Requirement discovery.
- Advanced scoring.
- Website intelligence.
- Campaign limits.
- Automation.
- Analytics.
- Export permissions.
- Company users.

Enforce limits server-side.

Do not rely only on hiding frontend buttons.

Ensure existing companies retain approved entitlements.

Super Admin should manage feature availability without requiring code changes wherever practical.

---

# 39. DATABASE DESIGN AND MIGRATIONS

Inspect existing database entities before creating tables.

Reuse equivalent existing entities.

Add or extend logical entities for:

- industry_templates
- industry_template_versions
- company_business_profiles
- company_profile_sources
- company_products
- ideal_customer_profiles
- company_strategy_overrides
- industry_field_definitions
- search_profiles
- search_jobs
- search_queries
- search_source_runs
- discovered_candidates
- lead_evidence
- lead_custom_fields
- lead_product_matches
- lead_scores
- campaign_templates
- discovery_usage_records
- quota_reservations
- search_feedback

These are suggested logical names, not mandatory new table names.

Use existing naming conventions and ORM or database access patterns.

Implement:

- Tenant-aware indexes.
- Unique constraints.
- Foreign key or equivalent integrity enforcement.
- Idempotency constraints.
- Query optimization.
- Safe pagination.
- Transactions where required.
- Migration version tracking.

Ensure compatibility with the existing TiDB Cloud configuration.

Use additive migrations.

Test migration and recovery procedures.

Prepare backup and rollback plans.

Do not run production migrations without explicit owner approval.

---

# 40. API AND BACKEND REQUIREMENTS

Extend existing APIs according to current project conventions.

Logical API capabilities:

- Industry template management.
- Company website analysis.
- Business profile generation.
- Business profile approval.
- Product management.
- ICP management.
- Strategy preview.
- Search query generation.
- Search job creation.
- Search job status.
- Search job cancellation.
- Search history.
- Source capability testing.
- Candidate verification.
- Lead deduplication.
- Product matching.
- Lead scoring.
- Campaign execution.
- Usage and quota inspection.
- Search analytics.

Implement:

- Request validation.
- Response validation.
- Authentication.
- Authorization.
- Tenant resolution.
- Rate limiting.
- Pagination.
- Structured errors.
- Correlation IDs.
- Audit logging.
- Idempotency.
- API documentation.

Reuse existing endpoints when equivalent functionality exists.

Do not introduce conflicting or redundant API routes.

---

# 41. PERFORMANCE AND RELIABILITY

Optimize discovery workflows.

Use:

- Deterministic first-pass filtering.
- Deduplication before enrichment.
- Approved caching where source policy permits.
- Bounded concurrency.
- Batch processing.
- Deferred background jobs.
- Database indexes.
- Efficient pagination.
- AI response caching where appropriate.
- Provider-specific rate limits.
- Minimal AI prompts.
- Structured output.
- Retry policies.
- Circuit breakers where justified.

Use AI only when semantic reasoning adds measurable value.

Avoid repeated AI calls for unchanged data.

Avoid unbounded website crawling.

Avoid long-running synchronous Vercel requests.

Monitor latency and failure rates.

---

# 42. MEDHAVYA — INITIAL PRODUCTION TENANT CONFIGURATION

Company:

Medhavya

Official website:

https://medhavya.com/

Company type:

Software & IT (ERP, CRM, SaaS, AI)

Business description:

Medhavya develops custom web applications, ERP and CRM systems, and AI workflows for inventory, document processing and customer operations.

Primary discovery objectives:

- Custom software development opportunities.
- ERP development opportunities.
- CRM development opportunities.
- Inventory management requirements.
- AI workflow automation.
- Document processing requirements.
- Customer operations automation.
- API integration requirements.
- Software outsourcing.
- Public RFPs.
- Eligible government IT tenders.

Initial target industries:

- Wholesale.
- Distribution.
- Manufacturing.
- Retail.
- Logistics.
- Accounting and professional services.
- E-commerce.
- SMEs.
- Startups.
- IT companies.
- Enterprises.

Initial market:

India.

Initial locations:

- Noida.
- Greater Noida.
- Ghaziabad.
- Delhi.
- Gurugram.

These targeting choices are initial configuration suggestions and must remain editable.

Medhavya is not a Real Estate company.

Do not use Real Estate as Medhavya's default sales strategy.

Real Estate remains independently supported for other registered tenants.

Analyze Medhavya's official website to create an approved product and service catalogue.

Verify prices and product readiness.

Never invent products, prices or capabilities.

---

# 43. MEDHAVYA INITIAL CAMPAIGN TEMPLATES

Prepare draft campaigns for owner review:

## Campaign 1 — Custom Software Development

Discover businesses with genuine application development and software outsourcing requirements.

## Campaign 2 — ERP and CRM Development

Discover published ERP, CRM and business management software requirements.

## Campaign 3 — Inventory Management

Discover relevant inventory, stock management and supply-chain software opportunities.

## Campaign 4 — AI Business Automation

Discover requirements for customer operations, workflow automation and AI-powered business processes.

## Campaign 5 — Document Processing Automation

Discover invoice processing, PDF extraction, document classification and repetitive data-entry requirements.

## Campaign 6 — Government Tenders and Public RFPs

Discover relevant published software development and AI project opportunities.

Do not activate campaigns automatically.

Do not send customer communications automatically.

Keep Medhavya's additional paid API expenditure at INR 0.

---

# 44. FIRST GENUINE BUSINESS DISCOVERY ACCEPTANCE TEST

This is a mandatory business acceptance test.

Do not postpone it until every optional advanced feature is implemented.

Tenant:

Medhavya.

Industry:

Software & IT.

Target:

Genuine software development and AI automation opportunities.

Location:

India, initially Delhi NCR.

Priority search modes:

- Explicit Requirement Discovery.
- Business Discovery.
- Product-Based Discovery.
- Public RFP Discovery.

Maximum accepted prospects:

5.

Additional paid API expenditure:

INR 0.

Automatic outbound communication:

OFF.

Human approval:

Required.

Every accepted prospect must contain:

- Genuine organization identity.
- Authorized source evidence.
- Source URL.
- Requirement or relevant business opportunity.
- Explicit versus inferred classification.
- Relevant Medhavya product or service.
- Explainable opportunity score.
- Contact eligibility.
- Verification timestamp.
- Duplicate check result.
- Recommended next action.

Return fewer than five prospects when sufficient verified opportunities are unavailable.

Never fabricate prospects to satisfy a configured target.

If authorized free sources are unavailable, report the exact blocker.

---

# 45. MULTI-INDUSTRY ACCEPTANCE TESTS

Use isolated test tenants.

Do not create production test accounts without approval.

Test all ten registered industry templates.

## Tenant A — Software & IT

Verify software requirements, product matching and software-specific lead fields.

## Tenant B — Real Estate

Verify property enquiries, property-specific fields and independent strategies.

## Tenant C — Retail & Wholesale

Verify product requirements, distributors and bulk purchase fields.

## Tenant D — Education

Verify institutional and consent-based education opportunities.

## Tenant E — Healthcare

Verify institutional opportunities and sensitive-data restrictions.

## Tenant F — Travel & Hospitality

Verify travel and hospitality-specific qualification.

## Tenant G — Finance & Insurance

Verify authorized opportunities and compliance restrictions.

## Tenant H — Professional Services

Verify consulting and service requirement discovery.

## Tenant I — Manufacturing & B2B

Verify RFQs, procurement and product specifications.

## Tenant J — Other / Custom

Verify configurable products, lead fields, search rules and scoring.

All tenants must have independent profiles, products, queries, lead fields, credentials, results and campaigns.

Verify no cross-tenant data leakage.

---

# 46. AUTOMATED AND MANUAL TESTING

Run existing project validation commands.

Where available:

- npm run type-check
- npm test
- npm run lint
- npm run build

Inspect package.json and use actual available scripts.

Add tests covering:

- Company registration.
- Existing login.
- Industry templates.
- Industry strategy resolution.
- Company website analysis.
- Profile approval.
- Product management.
- Ideal Customer Profiles.
- Search query generation.
- Search execution.
- Provider failures.
- API permission errors.
- Rate limits.
- Budget enforcement.
- Zero-cost policy.
- Concurrent quota reservations.
- Requirement extraction.
- Dynamic lead fields.
- Lead verification.
- Deduplication.
- Product matching.
- Lead scoring.
- Tenant isolation.
- Cross-tenant attacks.
- RBAC.
- Subscription enforcement.
- Worker offline behavior.
- Search cancellation.
- Retry behavior.
- SSRF protection.
- Prompt injection resistance.
- Mock lead rejection.
- Unauthorized communication prevention.
- Existing application regression.

Separate mocked automated tests from actual live provider tests.

Passing mocked tests is not proof that real business discovery works.

Provide evidence for every live test.

---

# 47. IMPLEMENTATION PHASES AND PRIORITIES

## Phase 0 — Audit

Priority P0.

Inspect existing architecture and investigate zero-result searches.

## Phase 1 — Strategy Foundation

Priority P0.

Implement minimum required industry strategy resolution and tenant business profiles.

Preserve all ten company types.

## Phase 2 — Product Intelligence

Priority P0.

Reuse or implement approved product catalogue and Ideal Customer Profiles.

## Phase 3 — Working Discovery MVP

Priority P0.

Fix existing discovery adapters.

Implement bounded search planning, requirement discovery and search diagnostics.

## Phase 4 — Genuine Business Pilot

Priority P0.

Verify Medhavya discovery within approved free usage.

Attempt the first genuine five-prospect acceptance test.

Do not delay this milestone for optional UI enhancements.

## Phase 5 — Complete Multi-Industry Configuration

Priority P1.

Implement Industry Management, dynamic forms and all industry acceptance tests.

## Phase 6 — Intelligent Onboarding

Priority P1.

Complete company website intelligence and profile approval workflows.

## Phase 7 — Lead Intelligence

Priority P1.

Complete advanced deduplication, product matching and explainable scoring.

## Phase 8 — Campaign Integration

Priority P1.

Complete campaign configuration, human approval and CRM integration.

## Phase 9 — Analytics and Feedback

Priority P2.

Complete search optimization, feedback and conversion analytics.

## Phase 10 — Production Hardening

Verify security, subscriptions, regression tests, migration safety and deployment readiness.

Security and tenant isolation must be enforced from the first implementation phase, not deferred until the final phase.

---

# 48. DOCUMENTATION REQUIREMENTS

Create or update:

- AGENTS.md
- NEXT_TASK.md
- docs/ADVANCED_DISCOVERY_MASTER_REQUIREMENTS.md
- docs/EXISTING_DISCOVERY_AUDIT.md
- docs/DISCOVERY_GAP_ANALYSIS.md
- docs/MULTI_INDUSTRY_ARCHITECTURE.md
- docs/DISCOVERY_ENGINE_HLD.md
- docs/DISCOVERY_ENGINE_LLD.md
- docs/INDUSTRY_TEMPLATE_SPECIFICATION.md
- docs/COMPANY_ONBOARDING_DESIGN.md
- docs/DATABASE_MIGRATION_PLAN.md
- docs/DISCOVERY_API_DOCUMENTATION.md
- docs/SOURCE_CAPABILITY_REPORT.md
- docs/AI_ROUTING_AND_BUDGET_POLICY.md
- docs/SUBSCRIPTION_ENTITLEMENT_REPORT.md
- docs/TENANT_ISOLATION_TEST_REPORT.md
- docs/DISCOVERY_IMPLEMENTATION_PROGRESS.md
- docs/DISCOVERY_TEST_REPORT.md
- docs/MEDHAVYA_FIRST_BUSINESS_DISCOVERY_REPORT.md
- docs/PRODUCTION_RELEASE_REPORT.md
- docs/ROLLBACK_PLAN.md
- docs/OWNER_ACTION_REQUIRED.md

Preserve unrelated documentation and existing AGENTS.md instructions.

Document actual implementation, not only planned features.

---

# 49. AUTONOMOUS DEVELOPMENT WORKFLOW

Work phase by phase.

For each phase:

1. Read existing relevant code.
2. Identify reusable functionality.
3. Define the smallest safe implementation.
4. Implement backend changes.
5. Implement required database changes.
6. Implement frontend changes.
7. Add automated tests.
8. Run validation commands.
9. Fix discovered errors.
10. Update documentation.
11. Update progress.
12. Record the next task.

Continue independent development tasks without repeatedly requesting owner confirmation.

Do not ask unnecessary questions that can be resolved by inspecting existing code.

Stop for owner approval when an operation involves:

- Production deployment.
- Production database migration.
- Destructive changes.
- Paid services.
- New paid credentials.
- Customer communication.
- External account changes.
- Unapproved production data modification.
- Material security or compliance risks.

If a task is blocked, document the exact blocker and continue other independent tasks.

Maintain resumable development state in NEXT_TASK.md.

---

# 50. IMPLEMENTATION PROGRESS TRACKING

Maintain:

`docs/DISCOVERY_IMPLEMENTATION_PROGRESS.md`

Track each requirement with:

- Requirement ID.
- Phase.
- Functionality.
- Status.
- Files changed.
- Database changes.
- Tests added.
- Test results.
- Remaining work.
- Blockers.
- Owner action required.

Use statuses:

- NOT STARTED.
- IN PROGRESS.
- IMPLEMENTED.
- AUTOMATED TEST PASSED.
- LIVE VERIFIED.
- BLOCKED.
- OWNER APPROVAL REQUIRED.

Do not report functionality as complete merely because UI elements exist.

Do not claim production readiness without appropriate verification.

---

# 51. DEPLOYMENT AND RELEASE MANAGEMENT

Keep the current Vercel deployment and TiDB Cloud database.

Prepare:

- Local validation.
- Production build.
- Migration plan.
- Backup verification.
- Staging or preview verification where available.
- Regression test report.
- Security report.
- Environment configuration documentation.
- Rollback plan.
- Owner approval checklist.

Do not automatically deploy production changes.

Do not overwrite production data.

Do not delete existing company configurations.

Do not expose secrets.

Do not introduce new paid infrastructure without approval.

---

# 52. FINAL DEFINITION OF DONE

The upgrade is complete only when applicable requirements are implemented and verified.

Required outcomes:

- Existing application remains functional.
- Existing companies and users remain available.
- All ten industry categories are supported.
- Additional industries can be configured.
- Company-specific strategies work.
- Company business profiles can be approved.
- Product catalogues drive discovery.
- Advanced search works.
- Genuine requirement discovery works for authorized sources.
- Search failures are diagnosed correctly.
- Dynamic lead forms work.
- Lead deduplication works.
- Product matching works.
- Explainable scoring works.
- Campaigns respect company settings.
- AI providers respect model assignments.
- Usage limits are enforced.
- Free Only Mode works safely.
- Tenant isolation is verified.
- RBAC is verified.
- Subscription entitlements are verified.
- Existing functionality passes regression testing.
- Medhavya's first genuine discovery pilot has been attempted and documented.
- Production build passes.
- Required documentation is complete.
- Deployment is prepared for owner approval.

Any functionality that cannot be verified must be reported as unverified or blocked.

---

# 53. FINAL OWNER REPORT

After implementation, provide:

1. Existing functionality reused.
2. New functionality implemented.
3. Modified files.
4. Database migrations.
5. New or updated APIs.
6. UI changes.
7. Supported industries.
8. Supported search modes.
9. Authorized working data sources.
10. Unsupported or blocked data sources.
11. AI provider integration status.
12. Usage enforcement status.
13. Security and tenant isolation results.
14. Automated test results.
15. Production build results.
16. Live discovery results.
17. Medhavya genuine business opportunities.
18. Known limitations.
19. Pending owner actions.
20. Deployment and rollback instructions.

---

# 54. START EXECUTION NOW

Start by inspecting the CURRENT AI Lead Generation repository.

Do not create a new project.

Do not rebuild existing working functionality.

First complete the repository audit and investigate why the existing discovery jobs returned zero leads.

Then implement the minimum secure, multi-industry discovery workflow needed to identify genuine business opportunities.

Continue the remaining phases incrementally.

Maintain accurate progress documentation.

The final outcome must be an upgraded version of the existing multi-tenant, multi-industry AI Lead Generation & Sales Automation SaaS.

Prioritize real business results over cosmetic functionality.

Do not fabricate leads.

Do not purchase services.

Do not send customer communications automatically.

Do not deploy production changes without explicit owner approval.

END OF MASTER SPECIFICATION.