# API connectivity report

**13 December 2026 · [Live application](https://ai-lead-generation-lac.vercel.app/) · [Browser audit](LIVE_APPLICATION_AUDIT.md)**

**First-party connectivity is established for the reads listed here. No external integration was independently tested successfully in this audit.** Authentication, response status, configuration flags, historic activity and a confirmed downstream result are different kinds of evidence. No credential values, endpoints containing tenant IDs, message bodies or user records are included.

## Public and authenticated API evidence

| Check | Result | Interpretation |
|---|---|---|
| `GET /` | 200, four pricing cards linking to sign-up | Public site reachable. No paid checkout on those links. |
| `GET /api/health` | 200, ok, revision `ce3f5c4` | Liveness only. |
| `GET /api/ready` | 200, database ok, 9 ms reported in the sample | The readiness handler performs a simple database query. No third-party checks. |
| Signed-out `/dashboard`, `/api/v1/admin/companies`, `/api/v1/company-profile` | 307 to sign-in on all three | Protected. API clients following redirects can receive HTML and must check content type. |
| Signed-in admin and company sessions | Workspace and profile reads succeeded. Admin company list and Medhavya detail agreed with the company session. | Separate authorized scopes. No cross-tenant probing. |
| Medhavya `GET /api/v1/campaigns` | 403, MODULE_DISABLED | Correctly gated. The direct page hides the denial behind a false empty state. |
| Medhavya `GET /api/v1/emails?status=pending_review` and jobs refresh | 200, zero each | Verified through the filter and refresh controls. |
| `GET /api/v1/admin/public-docs` and `GET /api/v1/research/sources` | Withheld, local empty responses only | The first can seed rows. The second can add, update or reapprove manual sources. Move initialization to explicit administrative setup, preserve disapprovals, then verify both reads. |

The [public summary](live-audit-2026-12-13/public.json), [admin browser requests](live-audit-2026-12-13/admin.json), [admin detail checks](live-audit-2026-12-13/admin-checks.json), [company browser requests](live-audit-2026-12-13/med.json) and [company follow-up reads](live-audit-2026-12-13/med-checks.json) contain filtered results. Names in the browser logs omit `/api/v1/` and queries. A repeated `agent/run` read is a history fetch made by the shell. No workflow was started. The [page matrix](LIVE_APPLICATION_AUDIT.md) maps individual routes to evidence.

## Integration register

| Integration | Production evidence | Evidence still needed before relying on it |
|---|---|---|
| Google Places | Global configuration enabled and inherited by Medhavya. Company API agrees. | One approved query with source outcome, candidate count, duplicate and quality exclusions, and provenance. Verify project entitlement, quota and restrictions if it fails. |
| PageSpeed, Apollo, Hunter | Enabled and inherited. Local discovery code includes website analysis and optional enrichment. | Verify each selected provider separately with authorized data and a spending ceiling. A Places result cannot validate enrichment. |
| YouTube | Enabled and inherited. Social signal list empty. | Approved search result and attribution. This is separate from Meta or LinkedIn form intake. |
| BuiltWith, X, Reddit, TikTok, email verifier, phone verifier | No enabled configuration identified in the remaining six source slots. | Optional. Confirm supported connector behavior before buying access. Manual directories provide reference links only. |
| Anthropic, Google Gemini, Groq, OpenAI | Present and enabled in platform and company credential status. Five provider cards including Ollama report “Not set.” | Run a bounded call for each model actually selected. Require provider identity, success, latency and evidence that no local fallback supplied the result. |
| Ollama | Configuration signal present. The helper supplies a loopback default even without a saved URL. | Confirm a reachable, authorized inference service from the deployed runtime. A local desktop service has no implied connection to this deployment. |
| Sixth LLM provider | Disabled and no configuration signal. Three of the 35 enabled model rows belong to it. | Avoid presenting disabled-provider models as available. No setup required unless selected. |
| Company SMTP | Both company and Super Admin checks returned configured and enabled. No outbound messages in the company list. | Owner-authorized mailbox verification, one approved test to an owned inbox, evidence of acceptance, then independent receipt. |
| Inbound replies, bounces and platform mail fallback | Zero replies. Repository has inbound and mail-event handlers. No live forwarding, signature validation or event receipt established. | Verify routing and signing in the provider console. First use local fixtures, then an approved correlated reply and bounce test. |
| Meta, Instagram, LinkedIn | Zero configured social campaign connections. Two page errors observed. | Only configure channels selected for the pilot. Require verified callback handling and duplicate protection before intake. |
| WhatsApp | Company config absent, disabled, credential set incomplete. | Optional. Business account setup, authorized channel, inbound signature proof, consent and explicit approval before outbound testing. |
| Online and manual payments | Razorpay selected in TEST and disabled. No key ID, secret or webhook secret indicated by admin settings. Manual UPI enabled and PayPal disabled. | Environment fallback status unknown. No payment, gateway test, webhook or reconciliation performed. Manual instructions do not prove settlement. |
| Scheduler | Six enabled country schedules with history, zero currently due. Queue summary zero across statuses. | Confirm scheduler invocations and completion timestamps against intended cadence. No cron or worker was started. |

## Why the dashboard can overstate readiness

- **Credentials.** `app/(app)/ai-providers/page.tsx` uses the stored credential count. `app/api/v1/admin/ai/providers/route.ts` also returns an effective global flag. `lib/ai/credentials.ts` includes environment defaults. Show the source, enabled state, and last verified result separately. In `app/(app)/admin/data-sources/page.tsx`, “Connected” currently derives from enabled configuration alone.
- **AI execution.** `lib/ai-gateway.ts` can invoke the local generator after disabled AI, absent assignment, missing credential or provider failure. When a model resolves, estimated token and cost records can also be written for mock output. The default 30-day admin view returned 35 rows, 14 with positive output, none identified as Medhavya. A separate company-scoped admin read without a date filter returned 20 positive-output records. The company dashboard reports zero this month. These windows differ. Usage totals are capped by the handler's latest 100 rows and its cost formula is an estimate. Do not infer successful live calls or invoices.
- **Research.** `lib/ai/research.ts` can finish with zero created leads and an error note. The audit counted statuses only. It did not retain provider error text or individual candidates. Review safe error categories, found, qualified, duplicate and created counts before spending more. Synthetic discovery requires both a platform switch and per-run opt-in in `lib/lead-provenance.ts`. No synthetic result was established in this audit.
- **Social page.** The list response was filtered in memory to exclude verification tokens. It contained zero connections. Local code constructs the initial preview differently on the server and browser, so test hydration with identical initial text. The actual cause of the two page errors remains unconfirmed. The social handler and UI can return and display a saved verification token when configured. Replace routine disclosure with presence flags and a controlled setup flow.
- **Email.** `lib/ai/email.ts` distinguishes simulated, provider-accepted, delivered, failed and suppressed paths. A simulated send delivers nothing. A provider acceptance alone cannot establish inbox delivery. No live message was available to verify transitions.

For authorized follow-up tests, record only scope, time, selected provider, action, outcome class, latency and redacted counts. Keep secret material in the existing protected configuration flow. Stop when a provider falls back, a cap is reached or the result cannot be attributed.
