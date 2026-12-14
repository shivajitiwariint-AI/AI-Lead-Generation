# Discovery API

All operations use the application session. Do not put credentials in query strings. JSON mutation requests use the workspace returned by GET as scope, plus the approved version when present. A stale scope or version requires refresh.

| Endpoint | Contract |
|---|---|
| GET /api/v1/admin/industries | Super Admin only. Merged defaults and saved versions. |
| POST /api/v1/admin/industries | Super Admin only. Add missing defaults in a transaction. Writes data. |
| PUT /api/v1/admin/industries | Super Admin only. Submit validated template and current version. Conflict returns 409. |
| GET /api/v1/research/discovery | Approved profile, owner draft, catalogue names, templates, recent plans, permitted draft campaigns, counts, runs and feedback by source. |
| POST /api/v1/research/discovery | Tenant-scoped actions below. Requires research write access and active subscription. Limit 30 per minute at both company and user scopes. |
| POST /api/v1/research/runs | Existing live discovery, validated query and approved source ID. Provider status is in the result. |
| PATCH /api/v1/research/runs | action cancel and id. Pending runs only. |

Actions website, draft, approve, evidence, csv and accept require Company Owner. Website accepts page, excerpt and confirmation. Draft and approve take profile. Approval requires confirm true. Evidence accepts 1–20 authorized entries. CSV requires confirmation, at most 100,000 characters and 20 rows. Use the header shown in Research. Preserve original source kind. CSV is a transport.

Preview, save and search take search filters. Save requires a name. Search persists a run. Feedback takes runId, evidenceId and relevant or irrelevant. Accept takes matching identifiers and explicit confirmation. It rechecks CRM access and campaign write permission when needed. Missing authorization returns 403, invalid input 400, stale data 409 and rate limits 429. No action contacts a prospect.
