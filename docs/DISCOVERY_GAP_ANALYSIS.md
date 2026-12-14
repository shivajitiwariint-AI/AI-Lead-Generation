# Discovery gaps at Phase 0

| Finding | Evidence class | Priority and disposition |
|---|---|---|
| HTTP 403 recorded as completed | Confirmed | P0. Classify permission failures, partial outcomes and downstream job status. Preserve old rows. |
| Cause within provider console, quotas, key validity, endpoint restrictions | Blocked | Owner account evidence required. Never infer billing status from a test badge. |
| Zero results attributed to scheduling | Inferred | No reliable trigger marker in existing rows. Distinguish campaign, scheduler and manual runs going forward. |
| Duplicates vs filtering vs failed writes | Not tested historically | Count candidate outcomes before accepting records. |
| Profile completeness and source authorization | Partial, confirmed | Require owner review and a versioned catalogue snapshot. Separate seller from buyer. |
| Automatic free live search | Blocked | No verified free external entitlement. Use first-party records and authorized manual evidence at zero cost. |
| Website ingestion, user-controlled source selection and secret handling | Confirmed review risks | Restrict inputs, avoid arbitrary fetch, preserve original evidence and redact provider failures. No active security probing. |
| Agent routing, product campaigns, data-source quotas, delivery and conversion | Partial, confirmed | Reuse gateway, current campaign settings, pipeline and plan limits. No new auto-send route. Reservation and end-to-end live evidence needed. |
| Industry editor, saved plans, dynamic qualification and outcome analytics | Partial or missing | Reuse industry tables, research records and configured CRM. Test tenant bounds first. |

A no-match is a successful, authorized query with no suitable evidence. It cannot represent a denied, exhausted, unreachable, unconfigured or blocked source.
