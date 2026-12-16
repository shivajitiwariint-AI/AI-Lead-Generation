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

---

# Step-by-step owner configuration (2026-12-16)

Production base URL: https://ai-lead-generation-lac.vercel.app

## 1. Start the local worker (Windows)

1. Install Node.js 20+, Python 3.10+ (`python -m pip install duckdb`), Ollama.
2. In the repo: `npm install` (installs Lighthouse 13.8 too).
3. Create `.worker.env` (never commit it):
   `DATABASE_URL=<app TiDB string>`, `WORKER_TENANT_SLUG=<your workspace slug>`,
   optional `WORKER_PYTHON=python`, `CHROME_PATH=<chrome.exe path>`.
4. Start: `node scripts/worker-local.js` (Ctrl+C stops cleanly).
   Full guide: `docs/LOCAL_WORKER_DISCOVERY_SETUP.md`. Cost: INR 0.

## 2. Verify Ollama connectivity

1. `ollama list` shows `qwen2.5:3b` (chat) and `nomic-embed-text` (embeddings);
   pull missing models with `ollama pull <model>`.
2. App: Settings → the Ollama worker card shows the worker online with
   installed models after the worker heartbeats (~10 s).
3. App: AI Assignments → run the model test for a chat model; expect a
   `connected` result with a short reply. Click-path: sign in → Settings.

## 3. Verify Overture connectivity

1. Worker running (step 1). Open Research → Smart Discovery.
2. Select an approved ICP with a supported location (e.g. Noida), Domestic,
   Direct customers, limit 20 → Find Customers with AI.
3. The Overture panel goes Queued → Running → Completed (about 1-3 minutes);
   records appear under Inferred potential customers with dataset release
   `2026-11-18.0` attribution. If it stays Queued, the worker is offline -
   see the panel instructions.

## 4. Verify Lighthouse connectivity

1. In Smart Discovery results, open any candidate with an HTTPS website and
   click **Check website (local Lighthouse)**.
2. Expect Performance/Accessibility/Best Practices/SEO scores, LCP/TBT/CLS/TTFB
   and failing audits within ~1 minute while the worker runs. No PageSpeed
   key is used or needed. Cost: INR 0.

## 5. Complete Company Profile configuration

1. Open `/company`. Fill name, website, description, industry.
2. Add products/services (name, description, keywords, features, price/currency
   only if real), properties (delivery, markets, currencies, languages),
   sales objectives, segments and locations.
3. Use **AI Business Setup** preview: review every suggestion, edit, then
   press Save profile yourself. Nothing saves automatically; certifications,
   turnover and legal details are never invented by the app.

## 6. Review and approve ICP drafts

1. Open `/icps`. Drafts show their status; unapproved drafts cannot run.
2. Open a draft, verify target industries, locations, keywords, products and
   score threshold, then Approve. Versions are preserved for runs that used them.

## 7. Configure an authorized SMTP test mailbox

1. Use only a mailbox you own/control (test mailbox you created for this).
2. App: Settings → SMTP settings: host, port, username, password (app
   password), sender name/address, TLS as provided by your mail host.
3. Send the built-in connection test **only to your own test address**.
   Drafts generated in-app still require explicit human approval per send;
   the platform never emails real prospects automatically.

## 8. SAM.gov API key (free)

1. Register/sign in at https://sam.gov/ (GOV.UK-style account for SAM.gov).
2. Account → **API Key**: generate a key (SAM.gov API keys are tied to your
   SAM.gov entity registration for entity APIs; opportunity APIs use the
   same key mechanism - follow the current prompts on sam.gov).
3. Developer documentation: https://open.gsa.gov/api/entity-api/
4. Store the key only as a server environment variable when the connector is
   enabled (name to be wired at enablement: `SAM_GOV_API_KEY`). Never paste
   it into chat or documents. Cost: free (key quota applies).

## 9. Upwork API access

1. Apply at https://www.upwork.com/developer (sign in, create a developer
   app, request the scopes the platform needs).
2. Acceptance is manual by Upwork; observe their AI-processing, retention
   and on-platform communication conditions exactly.
3. Store client id/secret only in server env (`UPWORK_CLIENT_ID`,
   `UPWORK_CLIENT_SECRET`) once approved. Buying Connects or submitting
   proposals is never automated by this platform. App cost: free
   (platform fees may apply per their terms).

## 10. Freelancer access

1. Create a developer app via https://www.freelancer.com/api documentation
   (sign in → developer settings → application).
2. Store the app key only in server env (`FREELANCER_APP_KEY`) once issued.
   Respect their terms; no scraping or automated bidding. Cost: free app
   (platform fees per their terms).

## 11. Indian government procurement access

- GeM: https://gem.gov.in/ · CPPP: https://eprocure.gov.in/
- No public open API is documented for automated discovery on either portal.
  Enablement path: written authorization from the portal owner specifying
  fields, retention and AI-processing permission; then provide the authorized
  dataset/feed location in app settings (no passwords in chat).
- Until then use the compliant manual path in-app: save an authorized feed,
  paste/import evidence, human review. State portals/NICSI/PSUs follow the
  same written-authorization route per portal.

## 12. Other registered sources

- **AusTender:** current datasets are published via data.gov.au (historical
  contract-notice dataset: https://data.gov.au/data/dataset/historical-australian-government-contract-data);
  no stable live releases API was verified (probed 2026-12-16). Owner action:
  confirm the current OCDS/download offering on data.gov.au; connector follows.
- **GeBIZ:** https://www.gebiz.gov.sg/ - account/terms route only; no open API verified.
- **UAE portals:** no single permitted API verified; per-emirate written terms required.
- **Connection test for every source:** open Research → Sources panel; each
  enabled source shows its live status/last retrieval. A registered source
  with `blocked` connectivity is intentionally not called automatically.
