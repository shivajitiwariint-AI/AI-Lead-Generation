# Live application audit

**13 December 2026 · [Production](https://ai-lead-generation-lac.vercel.app/) · Playwright with Chrome**

**Decision — hold live outreach and paid self-service.** Medhavya can review its profile, sales records and subscription. The production API denies campaign access, provider connectivity remains unproven, and the current pipeline contains no leads. The strongest evidence for fixing the campaign experience is the [empty-state screenshot](live-audit-2026-12-13/med-campaigns.png) paired with the [403 response summary](live-audit-2026-12-13/med.json).

Start with [owner decisions and engineering work](OWNER_ACTION_REQUIRED.md). See also [connectivity](API_CONNECTIVITY_REPORT.md), [subscription enforcement](SUBSCRIPTION_ENFORCEMENT_REPORT.md) and [business readiness](MEDHAVYA_BUSINESS_READINESS.md).

## What was verified

The owner signed in manually in isolated browser sessions. The first session returned Super Admin status. A separate company session showed active Medhavya membership and company data consistent with the admin view. No claim is made about the precise company role or other users' permissions. All 16 requested admin pages rendered. A company detail page and 20 company views or interactions were also captured. **Two list reads were withheld** because their GET handlers can write production records. The rest of those screens was reviewed.

- **Working read** means the page rendered and the observed read returned usable data or a valid empty result. It says nothing about saving, sending, billing or background execution.
- **Blocked** means the API denied access. **Partial** identifies an intercepted read, conflicting signals or insufficient workflow evidence. **Simulated** describes an implemented fallback unless a live record explicitly proves its use.
- The browser allowed authentication and same-origin reads. No business records were intentionally written, no test accounts were created, and no deployment, provider test, cron trigger, message, payment or paid discovery was initiated. Normal authentication audit events and transient request counters can occur. No passwords, session files, raw request bodies, traces or credential values were retained.
- Each linked PNG is a viewport capture. Authenticated images retain selected static labels and hide most dynamic text, form contents, IDs and personal data. Blank portions are deliberate. Public pricing is shown as published. See the [admin observations](live-audit-2026-12-13/admin.json) and [company observations](live-audit-2026-12-13/med.json) for status codes, counts and flags. No page-level horizontal overflow was detected at 1440 × 960. This is not a mobile regression suite.
- The [public probe](live-audit-2026-12-13/public.json) reported revision `ce3f5c4`, matching local HEAD. The workspace contains extensive uncommitted and untracked work and changed during review. Source explanations below are local evidence. Matching revision strings cannot establish exact deployed source parity.

Across 37 authenticated captures, Playwright recorded **101 application API responses** including repeated history reads and the two refresh/filter interactions. All 44 admin responses succeeded. Of the 57 company responses, 56 succeeded and Campaigns returned 403. This count excludes sign-in, standalone follow-up checks and the two withheld endpoints. It measures responses, not unique integrations. The evidence set contains 38 screenshots including public pricing.

## Super Admin

Numbers link to sanitized screenshots. API paths in the tables are relative to `/api/v1/`. Except where flagged, the listed browser API reads returned 200.

| View | Browser and backend evidence | Assessment |
|---|---|---|
| [01](live-audit-2026-12-13/admin-01.png) Overview | `/dashboard` rendered platform cards and three company rows. The server component queries Prisma directly. | Working read. Aggregate activity cannot validate provider health. |
| [02](live-audit-2026-12-13/admin-02.png) Companies | `admin/companies` returned three. [Medhavya detail](live-audit-2026-12-13/admin-17.png) and related SMTP, model and schedule reads succeeded. | Working read. Tenant is active, AI enabled, automation unpaused, 14 allowed module entries. |
| [03](live-audit-2026-12-13/admin-03.png) Plans & Pricing | `admin/plans` returned four active plans. [Public pricing](live-audit-2026-12-13/pricing.png) matches prices but includes “Internal — Medhavya” under Enterprise. | Public content defect. Remove the tenant marker from shared features. |
| [04](live-audit-2026-12-13/admin-04.png) Subscriptions | `admin/subscriptions` returned three companies. Medhavya tenant and subscription plan IDs agree. | Active Enterprise confirmed on both sides. Assignment, renewal and expiry untested live. |
| [05](live-audit-2026-12-13/admin-05.png) Payments | `admin/payments` returned zero rows. Related plan and gateway data loaded. | Working empty history. No proof of settlement. |
| [06](live-audit-2026-12-13/admin-06.png) Payment Gateway | `admin/payment-gateway` reports Razorpay test mode, disabled. Manual UPI flag on. | Online collection unconfigured in admin. No payment attempted. |
| [07](live-audit-2026-12-13/admin-07.png) AI Providers | `admin/ai/providers` returned six. Five active cards display “Not set” despite five true global configuration flags. | **Broken status display.** The card checks stored row count and ignores the effective configuration flag. |
| [08](live-audit-2026-12-13/admin-08.png) LLM Keys | `admin/ai/credentials` returned 24 provider/scope states, including five effective configurations for Medhavya. | Configuration only. Environment defaults can count as configured. |
| [09](live-audit-2026-12-13/admin-09.png) AI Models | `admin/ai/models` returned 35 enabled rows with provider records. The page rendered 35 rows. | Three belong to a disabled provider. Enabled model count overstates availability. |
| [10](live-audit-2026-12-13/admin-10.png) AI Assignments | `admin/ai/assignments` returned 16 mappings, eight for Medhavya. All had primary and secondary references. | Real mappings. Local generation code can switch to a mock directly on failure. Secondary execution unverified. |
| [11](live-audit-2026-12-13/admin-11.png) AI Usage | `admin/ai/usage` returned 35 rows in the default date window. `admin/ai/budgets` returned one budget with enforcement off. | Historical telemetry. Cost is estimated and fallback activity can count. |
| [12](live-audit-2026-12-13/admin-12.png) Data Sources | `admin/data-sources` returned 44 scope/provider states. Medhavya inherits five enabled configurations. | “Connected” reflects settings. Successful discovery is unverified. |
| [13](live-audit-2026-12-13/admin-13.png) Social Integrations | `admin/social-campaigns` returned zero connections. Two uncaught browser errors occurred, though the form rendered. | Partial. Error text was not retained. Server and client initially render different webhook previews, a possible cause to reproduce. |
| [14](live-audit-2026-12-13/admin-14.png) Public Docs | The editor rendered. Playwright supplied an empty list locally in place of `admin/public-docs`. | Partial. The GET can seed an empty table. No evidence of production document count or search quality. |
| [15](live-audit-2026-12-13/admin-15.png) Roles | `admin/roles` returned five roles and 22 permissions. | Working read. Permission changes and a complete role matrix were outside the live test. |
| [16](live-audit-2026-12-13/admin-16.png) Audit Logs | `audit-logs` returned 88 rows. The UI describes platform activity while the handler filters by the active tenant. | Partial coverage. Platform-wide and tenantless event visibility cannot be assumed. |

## Medhavya company workspace

| View | Browser and backend evidence | What remains |
|---|---|---|
| [Overview](live-audit-2026-12-13/med-dashboard.png) and [settings](live-audit-2026-12-13/med-settings.png) | Dashboard and workspace settings rendered. One member was returned. | No settings changed. |
| [Company profile](live-audit-2026-12-13/med-company.png) | `company-profile` reports onboarding complete, industry, site, description and target market present. | Owner to validate content and intended audience. |
| [Products](live-audit-2026-12-13/med-products.png) and [services](live-audit-2026-12-13/med-services.png) | 15 active product entries and zero separate services. Zero demo URLs or numeric starting prices. | Validate classification, demos and pricing policy. |
| [Lead discovery](live-audit-2026-12-13/med-leads.png) and [social signals](live-audit-2026-12-13/med-social-signals.png) | `leads` and `social/signals` returned zero. Social Signals loaded by direct URL despite being absent from the sidebar. | No live search or conversion. Align sidebar access with the API's leads module check. |
| [Research](live-audit-2026-12-13/med-research.png) | `research/runs` returned 12 completed runs. Live profile, schedule and provider reads succeeded. The approved-source list was replaced with a local empty list. | Partial. `research/sources` can insert or reapprove sources. Completed runs can record zero results and provider errors. |
| [AI agents](live-audit-2026-12-13/med-activity.png) | `agent/takeover` showed AI with approval, unpaused. Activity returned 80 records and the longer run list had three completed and three paused. | No agent started. No proof of provider success. |
| [Campaigns](live-audit-2026-12-13/med-campaigns.png) | Direct page 200, `campaigns` **403 MODULE_DISABLED**. Sidebar hides it and the admin switch is off. The page shows “No campaigns” and creation guidance. | Access is intentionally gated. The page incorrectly treats denial as empty data. Owner must authorize any enablement. |
| [Email](live-audit-2026-12-13/med-emails.png), [replies](live-audit-2026-12-13/med-emails-replies.png) and [SMTP](live-audit-2026-12-13/med-integrations.png) | Outbound and reply lists empty. `smtp` configured and enabled. WhatsApp unconfigured. | No SMTP handshake, delivery, bounce or inbound event proved. |
| [Approval](live-audit-2026-12-13/med-approval.png) | Clicking **Needs approval** issued `emails?status=pending_review` and returned 200 with zero messages. | Filter works. No draft, approval, edit, rejection or send was performed. |
| [Pipeline](live-audit-2026-12-13/med-pipeline.png), [follow-ups](live-audit-2026-12-13/med-follow-ups.png) and [revenue](live-audit-2026-12-13/med-revenue.png) | Empty leads and follow-ups. Revenue read succeeded. Pipeline requests the first 100 leads. | No transitions or deal attribution tested. Check pagination before larger use. |
| [Subscription](live-audit-2026-12-13/med-settings-subscription.png) | `subscriptions/me` shows active internal Enterprise, writes allowed by lifecycle, one user, zero billing rows. | Feature access is a separate check. Campaigns demonstrates the distinction. |
| [Scheduler and jobs](live-audit-2026-12-13/med-jobs.png) | Six enabled locations, all with history, zero due. Jobs refresh returned 200. Queue summary was empty. | No cron invoked. Recurring execution and retry behavior remain unproven. |
| [Reports](live-audit-2026-12-13/med-reports.png) | `reports` returned zero total leads, genuine leads, genuine wins and excluded wins. | Consistent with the empty CRM. Conversion and revenue calculations need populated fixtures. |

## Follow-up checks

1. In an isolated environment, prove the disabled-module screen, provider status labels, social page hydration and read-only source lists. A denied response must never appear as an empty success.
2. Use synthetic fixtures to exercise subscription lifecycle, consent, approval invalidation, duplicate dispatch, source failures and revenue attribution. The [local policy probes](live-audit-2026-12-13/local-fixtures.json) already identify gaps.
3. Only after explicit approval, schedule a bounded real-provider pilot with an owner-controlled inbox. Keep paid activation and public outreach on separate approval tracks.
