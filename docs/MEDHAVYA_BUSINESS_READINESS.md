# Medhavya business readiness

**13 December 2026 · [Live audit evidence](LIVE_APPLICATION_AUDIT.md) · [Action list](OWNER_ACTION_REQUIRED.md)**

**Decision — use the workspace for review and internal preparation. Hold real prospecting, automated outreach and online payment activation.** The active Enterprise account has a catalogue and working read paths. The company still lacks a demonstrated journey from a real source to a qualified lead, approved message, delivered email and measurable sales outcome.

## What the owner can rely on today

| Business question | Evidence from Medhavya | Decision |
|---|---|---|
| Is the company set up? | [Profile](live-audit-2026-12-13/med-company.png) marked onboarded. Industry, site, description and targeting fields populated. One active member. | Review profile accuracy and assign an approver and backup if needed. |
| Is there an offer catalogue? | [Products](live-audit-2026-12-13/med-products.png) contains 15 active entries. [Services](live-audit-2026-12-13/med-services.png) is empty. No offer had a demo URL or numeric starting price. | Confirm which entries are services, which offers to lead with and where to use quote-only terms. No invented prices or demos. |
| Is a paid subscription required? | [Internal Enterprise](live-audit-2026-12-13/med-settings-subscription.png) active with no lifecycle write block or billing entries. | No plan purchase needed. The separate Campaigns switch is off. |
| Can we find customers? | Five inherited source configurations. Six enabled locations with previous runs and none due at capture. Twelve completed research runs, zero current leads and zero social signals. | No demonstrated acquisition. Diagnose previous outcomes before a new paid query. |
| Can the AI operate? | AI enabled, approval mode, automation unpaused. Eight company assignments. Three completed and three paused agent history entries. | Activity history exists. A real provider response is unverified. No current-month usage in the company summary. |
| Can we run campaigns? | [Campaign page](live-audit-2026-12-13/med-campaigns.png) shows an empty state while its API denies access. Subscription summary independently confirms zero campaigns. | Decide whether to enable the module. Fix the denied-state display regardless of that decision. |
| Can we send and handle replies? | SMTP configured and enabled. Zero outbound emails, pending reviews and replies. WhatsApp off. | Review filter works. No end-to-end send, consent, delivery, reply, bounce or unsubscribe evidence. |
| Can we forecast sales? | Empty [pipeline](live-audit-2026-12-13/med-pipeline.png), follow-ups and revenue views. [Reports](live-audit-2026-12-13/med-reports.png) shows zero genuine leads and zero wins. | There is no conversion baseline. Check attribution with isolated fixtures first. |
| Is scheduling reliable? | No queue records, including failures or completions. The repository's `vercel.json` declares one daily dispatch at 00:00 UTC, equivalent to 05:30 IST. | Schedule configuration and history exist. Actual cron invocation and any separate worker cadence remain unverified. |

## Why the lead count matters

“Completed” records the end of a research process. In `lib/ai/research.ts` a completed run may contain provider errors, candidates that fail quality checks, duplicates or zero creations. Twelve completions and an empty CRM do not establish that every run failed or that records were never created. This audit did not retain individual run diagnostics or query text. The root cause remains open.

First compare found, qualified, duplicate, rejected and created counts by run. Review only redacted provider outcome categories. Confirm whether each search requested supported business discovery, an actual intent signal or an unsupported source. Directory listings are prospects. A current buying requirement needs a separate observed signal. The local discovery policy directs inbound enquiries and manual imports to their own intake paths and blocks unsupported government procurement searches.

## Controls to close before outreach

1. **Prove the operating mode.** The Medhavya profile has pilot enabled and dry-run selected. `lib/pilot.ts` also requires the platform pilot switch. Its live value was not established. The orchestrator can still discover, qualify and create drafts during dry-run. Direct send has separate checks and uses pilot configuration for the cap. Do not rely on the profile flag as a universal send or spending block.
2. **Require consent and verified eligibility.** Research creates leads with marketing consent false. The [local fixture](live-audit-2026-12-13/local-fixtures.json) shows the outreach helper accepts a manual lead marked unverified. The reviewed email dispatch path checks suppression and provenance, but no positive marketing-consent check was found there. Require recorded permission, verification and a fresh suppression check before dispatch. Missing evidence should stop the send.
3. **Make approval durable.** Local generation queues review. Approval hashes message content and changed content can return to review. The legacy path binds a missing hash at first send. Require fresh approval for that case. Verify edits, rejection, retry and duplicate prevention in an isolated environment.
4. **Make costs visible.** Show source-level results, mock versus live AI output, effective quotas and the last successful scheduler run. The [subscription review](SUBSCRIPTION_ENFORCEMENT_REPORT.md) found a plan-only budget gap. Configure and validate a hard spending ceiling before enabling provider work.

## Minimum evidence for a controlled pilot

| Stage | Acceptance evidence | Authority |
|---|---|---|
| Offline rehearsal | Fictional records prove blocked modules, consent refusal, edits invalidating approval, duplicate protection and accurate genuine-versus-demo totals. No external calls. | Engineering can prepare independently. |
| Source validation | One approved, bounded query for a selected market. Record source, timestamp, observed facts, costs and reasons for every exclusion. | Owner approves provider, budget and any production writes first. |
| Draft review | An eligible, consented test record and approved offer produce a reviewable draft. Confirm real model identity or clearly label fallback. | Owner approves any provider usage and test records. |
| Delivery and response | A designated approver sends exactly one approved message to an owned test inbox. Correlate acceptance, receipt, reply and follow-up cancellation. Test suppression with fixtures. | Separate explicit send approval required. |
| Scheduled pilot | Demonstrate one scheduled run with tenant attribution, limits, failure handling and no duplicate work. Review results before expanding. | Owner approves timing, spend and activation. |

No stage grants permission for subsequent live activity. Online customer billing and optional social channels can remain off throughout an internal email pilot.
