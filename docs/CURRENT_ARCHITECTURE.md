# Current Architecture

## Runtime

- Next.js 14 App Router
- React 18
- TypeScript
- Tailwind CSS and Radix UI
- NextAuth 4 JWT credentials plus Google/GitHub providers
- Prisma 5
- MySQL 8
- Redis optional shared rate limiting
- Nodemailer/SMTP and optional Resend
- Vitest and Playwright

The application is a server-rendered Next.js monolith. API routes perform data access directly through Prisma; there is no separate backend service.

## Repository layout

- `app/`: UI pages, authentication pages, public pages, and API route handlers.
- `app/(app)/`: authenticated application shell and feature pages.
- `app/api/v1/`: tenant-facing and admin APIs.
- `app/api/webhooks/`: Meta, LinkedIn, and Resend receivers.
- `app/api/cron/`: authenticated cron dispatcher.
- `components/`: application shell and feature components.
- `lib/`: auth, Prisma, AI gateway, discovery, qualification, outreach, social signals, jobs, encryption, and rate limiting.
- `prisma/schema.prisma`: 60 Prisma models covering identity, CRM, AI, integrations, consent, jobs, and billing.
- `prisma/migrations/`: incremental MySQL migrations.
- `scripts/`: AI assignment and browser test utilities.

## Authentication and tenancy

`lib/auth.ts` configures NextAuth JWT sessions and credentials, Google, and GitHub providers. `lib/auth-helpers.ts` loads active memberships, workspace selection, role, permissions, tenant status, and module access.

Tenant isolation is enforced in many route implementations by applying `ctx.tenantId` to queries. Super admins may bypass tenant restrictions for selected platform operations. However, permission enforcement is inconsistent across routes: some routes authenticate only, and some have no role/permission check.

## Database

MySQL is the source of truth. Major model groups:

- Identity/RBAC: Tenant, User, TenantUser, Role, RolePermission, Permission.
- Billing: Plan, Subscription, Payment, PaymentGatewayConfig.
- CRM: Lead, LeadSource, LeadActivity, Campaign, CampaignLead, LeadRequirementValue.
- Qualification: LeadQualificationResult, ScoringProfile.
- AI: AIProvider, AIModel, AICredential, AIModuleAssignment, AIUsageLog, AICostLog, budget/settings.
- Conversations/content: Chatbot, Conversation, ChatMessage, KnowledgeDocument, KnowledgeChunk, PublicDoc.
- Outreach: Message, MessageTemplate, FollowupTask, Meeting, ApprovalItem.
- Integrations: Integration, SmtpConfig, SocialCampaignSource, DataSourceCredential.
- Jobs/events: AutomationJob, OutboxEvent, WebhookEvent.
- Security/compliance: ConsentRecord, SuppressionEntry, AuditLog.
- Sales discovery: ResearchSource, ResearchRun.

Stringly typed enums/status fields exist in several models instead of Prisma enums. This increases transition and validation risk.

## Lead discovery

Official live discovery:

- Google Places.
- Google PageSpeed.
- Apollo/Hunter enrichment.
- X, YouTube, and Reddit intent sources.
- Meta/LinkedIn lead-form webhooks.
- Instagram/TikTok official account APIs for social signals.
- Optional YouTube/Reddit/X discovery.

Website analysis performs HTTP reachability checks and optional PageSpeed/BuiltWith enrichment.

If live sources do not return candidates, `executeResearchRun` falls back to AI generation. The local/mock engine generates plausible but fictitious leads when no provider/model/key is configured or a provider call fails. These leads are marked mock in research and lead-source attribution.

No internet-scraping fallback is implemented for Google, LinkedIn, Justdial, IndiaMART, or TradeIndia.

## AI architecture

`lib/ai-gateway.ts` resolves per-module/per-tenant model assignments, provider credentials, global AI settings, tenant settings, and budgets. Provider support exists for Anthropic, OpenAI, Google Gemini, xAI, Groq, Ollama, and seeded providers.

The gateway can return real provider output or deterministic mock output. Provider errors fall back to mock output rather than fail closed. Mock output is marked in metadata and in many lead/message models.

Key AI flows:

- Company research.
- Lead qualification and offer matching.
- Email drafting.
- Chatbot and public chat.
- Conversation summary.
- Local deterministic test/fallback engine.

## Approval, outreach, and CRM

Email generation creates a `pending_review` message and approval item. Approval APIs set message status and settle queue items. Sending prioritizes company SMTP, system SMTP, Resend, and finally simulated/local delivery.

The sending route requires authentication but should receive further permission/ownership checks. If no real provider is configured, approved email is recorded as `simulated`, not `sent`.

CRM supports leads, sources, activities, campaigns, qualifications, follow-up tasks, meetings, messages, conversations, and audit logs. Campaign execution is not a complete delivery engine.

## Agent and jobs

`runWorkflow` orchestrates discovery, qualification, outreach draft generation, meeting proposals, and follow-up marking. It respects tenant operating mode and kill-switches.

`drainJobs` supports atomic job claims, retries/backoff, and handlers for workflow, research, email, follow-up, and document ingest. A cron route authenticates with `CRON_SECRET`, schedules due follow-ups, runs tenant workflows, and drains jobs.

The in-database queue is not a durable external worker architecture; it has no distributed lock beyond status claims and no queue dead-letter/metrics surface.

## Integrations

SMTP credential encryption and Resend support are implemented. Meta and LinkedIn lead-form webhooks are implemented for receiving authorized submissions. Social discovery uses official APIs.

WhatsApp environment variables exist, but no real WhatsApp send implementation or webhook receiver was found. The generic message model can store WhatsApp drafts but is not a functioning WhatsApp delivery channel.

