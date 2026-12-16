# Owner External Dependencies

Date: 2026-12-16
Scope: exact owner actions required for milestones that are externally blocked.
Additional paid API expenditure for everything already implemented: **INR 0**.

Never share passwords or secrets through chat. Configure credentials only in
the application settings / environment variables named below.

## Production deployment (M30)

- Latest development commit: see `docs/MASTER_COMPLETION_TRACKER.md`.
- Production still serves `7160461`. Deployment requires explicit owner
  approval of the final validated commit. After approval: verify health/ready,
  authenticated workflow and rollback readiness per `docs/RUNBOOK.md`.

## Worker machine (M03/M25)

- Windows machine with Node.js, Python + DuckDB (`pip install duckdb`),
  Ollama with `qwen2.5:3b` and `nomic-embed-text`, and Chromium (Playwright
  Chromium is auto-discovered; or set `CHROME_PATH`). Lighthouse 13.8 ships
  in `package.json` (`npm install`). Start: `node scripts/worker-local.js`.
  Full guide: `docs/LOCAL_WORKER_DISCOVERY_SETUP.md`. No paid services.

## Indian government procurement (M11)

- GeM, CPPP, state portals, NICSI and PSU portals have **no documented open
  API for automated discovery** (verified against their public documentation
  during programme audits). Automated collection requires written
  authorization from the portal owner.
- Owner action for each portal to enable: written permission letter scope
  (data fields, retention, AI processing), then provide the authorized feed
  URL or dataset credentials in app settings (never passwords in chat).
- Until then: compliant manual import is available (authorized feed save,
  evidence paste/import, CSV) with human source authorization + approval.

## SAM.gov (M12)

- Requires a free SAM.gov API key registered to the owner organization.
- Owner action: create key at SAM.gov API policies page, set it as an
  environment variable for the deployment (name to be wired when the
  connector is enabled), confirm the permitted-use conditions. Cost: free.

## AusTender (M12)

- No stable public releases API was verified (probed 2026-12-16:
  `/ocds/releases` returns 404). Next step is official-doc verification of
  the current OCDS/data.gov.au offering; no credentials known to be required
  for open datasets once the correct endpoint is identified.

## GeBIZ / UAE portals (M12)

- GeBIZ: no open API verified; account/terms applies. UAE federal/emirate
  portals: no single permitted API verified. Both remain registered,
  not integrated, until official access is confirmed in writing.

## Freelance marketplaces (M13)

- Upwork: owner OAuth app approval + terms acceptance (AI processing,
  retention and on-platform communication conditions apply).
- Freelancer.com: owner app key + terms acceptance.
- PeoplePerHour/Guru/Truelancer/Fiverr/Contra: no permitted discovery API
  verified; manual browsing only until written permission or a documented
  API exists. No scraping, no automated proposals, no purchased Connects.
- Owner action per platform: register the developer app, return the
  CLIENT_ID/CLIENT_SECRET via app settings/env (never chat), confirm budget
  (some platforms charge application fees - currently **INR 0 approved**).

## Job portals (M14)

- LinkedIn: automated discovery is prohibited by platform terms - permanently
  manual only. Indeed/Naukri/Dice/Fundit etc.: partner credentials required
  and not available; vacancies are never treated as commercial requirements.
- Remote OK / We Work Remotely feeds exist but attribution/permission terms
  must be confirmed by the owner before any connector is enabled.

## Email live verification (M22)

- Configure an approved test mailbox (SMTP settings in app), verify with an
  owner-controlled test recipient only. No real customer/test-external sends
  are performed by the platform team.

## Production data / acceptance (M26-M28)

- Approve Medhavya (and any tenant) ICP drafts and catalogue prices/demo URLs
  in the app for authenticated production acceptance. The platform team does
  not modify production records without approval.
