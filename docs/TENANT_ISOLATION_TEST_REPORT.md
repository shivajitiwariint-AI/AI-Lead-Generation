# Tenant isolation checks

The automated suite exercises the actual discovery POST handler with a mocked session, audit, rate limit, permission guard and database. It verifies rejection of stale workspace input, ignores an untrusted tenantId, verifies scoping of approved sources, existing leads, campaigns and run IDs, and denies non-owner evidence writes and non-admin initialization. A separate existing suite covers the real guard. Industry tests cover all ten registered labels and isolation of software and property defaults. The initialization harness covers existing aliases and reruns without altering existing settings.

Playwright uses intercepted local responses. The industry editor saves one configuration without changing Software & IT. The AI regression fixture exercises 24 independent assignment saves across three scopes, reloads, removal of an override and credential editor switches. No live keys are used.

Outstanding work includes real two-session isolation with a dedicated test database, concurrent approvals, duplicate CRM acceptance races and stale catalog or role changes during writes. No real customer sessions were used for V2 mutations.
