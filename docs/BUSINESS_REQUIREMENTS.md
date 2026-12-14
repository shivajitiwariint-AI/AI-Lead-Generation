# Business Requirements

## Product objective

Build and operate a production-ready AI Sales Automation platform for Medhavya.com that:

1. Discovers genuine, relevant business opportunities.
2. Verifies or clearly qualifies the confidence of discovered contacts.
3. Matches prospects to Medhavya products and services.
4. Qualifies fit, intent, urgency, and data completeness.
5. Drafts personalized outreach for human approval.
6. Tracks follow-ups, meetings, replies, outcomes, and revenue.
7. Keeps AI activity controlled, auditable, consent-aware, and tenant-safe.
8. Helps sales teams convert qualified prospects into paying customers without misleading or sending unapproved communications.

## Required business outcomes

- Establish Medhavya's company profile, offers, target markets, and sales goals.
- Discover prospects using official APIs or first-party sources.
- Reject irrelevant, duplicate, unverifiable, suppressed, or consent-invalid prospects.
- Assign clear ownership and source attribution to every lead.
- Support manual, approval-assisted, and controlled automated operating modes.
- Generate drafts using real or clearly labeled local/mock AI output.
- Enforce human approval before email delivery.
- Respect opt-outs and suppression across channels.
- Record the complete lifecycle from discovery through won/lost outcome.
- Provide dashboards for pipeline, activity, source quality, response, conversion, and revenue.
- Preserve multitenancy and RBAC.

## User roles

- Super administrator: platform configuration, tenant/module control, credentials, usage limits, and platform health.
- Company owner/admin: onboarding, offers, targets, integrations, team, approvals, and reporting.
- Sales manager: lead assignment, qualification review, campaign control, approval, follow-ups, and reporting.
- Sales representative: owned leads, drafts, approvals delegated appropriately, meetings, and follow-ups.
- Read-only analyst: reporting and audit visibility without mutation.

## Lead lifecycle

`New -> Unreviewed -> Qualified -> Contacted -> Engaged -> Meeting -> Proposal -> Won`

`Disqualified`, `Rejected`, `Suppressed`, `Nurture`, and `Lost` must remain explicit terminal or re-entry states.

## Qualification rules

Every lead must retain:

- Provenance/source URL or first-party webhook identifier.
- Discovery time and source.
- Relevance score and data-quality score.
- Verification state for email and phone.
- Offer match and explanation.
- AI confidence and fallback/mock state.
- Human review state and reviewer.
- Consent and suppression state.
- Owner and activity history.

No lead is a “genuine opportunity” solely because an AI model produced plausible data.

## Approval and communication

- AI may draft, score, recommend, and schedule proposed meetings.
- Human approval is required for external delivery until a formal approved policy enables another mode.
- Email and WhatsApp must track provider, provider ID, delivery, bounce, open/reply events where authorized, and opt-out.
- Mock/simulated sends must be visibly labeled and excluded from real delivery/conversion metrics.
- Follow-up copy must use approved context and never impersonate a real person without configuration.

## CRM and reporting

The platform must provide:

- Lead, company, contact, owner, status, source, score, and requirement views.
- Campaign membership and campaign outcomes.
- Activities and notes.
- Follow-up queues.
- Meeting lifecycle.
- Email/WhatsApp lifecycle.
- Contact consent and suppression.
- Audit trail.
- Conversion funnel and source quality.
- Real vs mock vs failed outcome reporting.
- Revenue/won-payment outcomes.

## Compliance and safety

- Use only lawful, authorized, and documented data sources.
- Store consent and show it in lead context.
- Support unsubscribe, deletion, correction, and suppression.
- Encrypt credentials at rest and secrets in memory only as necessary.
- Do not expose provider keys or personal data in logs, prompts, URLs, or responses.
- Record every external action and outcome.

