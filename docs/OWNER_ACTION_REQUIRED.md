# Owner Action Required

Date: 2026-12-13. Nothing here exposes a credential. Items are ordered by what unblocks genuine
Medhavya customer acquisition fastest.

## Ready for owner-initiated testing (no action needed)

These integrations have working credentials and passed non-billable live checks:
**Apollo.io, Hunter.io, PageSpeed Insights, YouTube Data API**. Open
Super Admin -> Data Sources and press **Test** (or **Test All Configured Integrations**) to record
a fresh status at any time.

## 1. Google Places (New) - blocking genuine discovery

Verified: HTTP 403 `PERMISSION_DENIED`, reason `ACCESS_DENIED`, "Permission denied on the service."
The same key works for YouTube, so the key itself is valid.

Please check, in order, in Google Cloud Console for the project that owns the key:

1. **APIs & Services -> Library:** enable **Places API (New)** (not the legacy "Places API").
2. **APIs & Services -> Credentials -> your key -> API restrictions:** either "Don't restrict
   key" or include **Places API (New)** in the allowed list.
3. **Application restrictions:** allow the server (IP restriction: "None" or the Vercel egress IPs).
4. **Billing:** confirm the project has an active billing account.
5. Back in the app: Super Admin -> Data Sources -> Google Places -> **Test**. The status should
   become CONNECTED.

No Google Cloud configuration was changed automatically.

## 2. Approve (or decline) billable AI inference tests

Production has environment keys for OpenAI, Gemini, Groq and Anthropic (plus Ollama). The new Test
buttons make **one minimal real inference call** per provider/model, which can consume tokens or
credits. Additional paid API budget is currently **INR 0**, so no AI test was executed.

- To approve: say which providers/models may be tested and the max spend, then run
  AI Providers -> Test (or Test All Configured Integrations). The AI budget is enforced first.
- Without approval the AI cards stay "Configured - not tested", which is the honest state.

## 3. Optional credentials for the remaining integrations

BuiltWith, X/Twitter, Reddit, TikTok and the phone-verifier have no stored keys. Save them in
Super Admin -> Data Sources only if you need those sources; they will show NOT_CONFIGURED until
then.

## 4. Other outstanding owner actions (from earlier phases)

- Real mailbox + approved test recipient; inbound mail routed to the signed reply webhook.
- WhatsApp Cloud API credentials in Integrations (the code is ready).
- Payment gateway keys if online plan activation is wanted.
- A dedicated `CALENDAR_FEED_SECRET` for independent calendar-feed rotation.
- TiDB backup-retention verification and a restore drill on a scratch cluster.
- Approval for the Next.js 16 major upgrade (framework advisories from `npm audit`).
- Legal basis/consent review before cold outreach.

## Owner-initiated test checklist

| Integration | Can be tested now? | Cost |
|---|---|---|
| Apollo.io | Yes | Free auth endpoint |
| Hunter.io | Yes | Free account endpoint |
| PageSpeed Insights | Yes | Free |
| YouTube Data API | Yes | Free quota |
| Google Places (New) | No - fix section 1 first | - |
| OpenAI / Gemini / Groq / Anthropic / Ollama | Only with spend approval | Inference tokens |

## Pre-deployment verification (2026-12-14)

- Approve production migration `20261213210000_missing_schema_objects` (scratch-database test passed; fresh init matches the schema exactly).
- Valid Super Admin test password for authenticated browser verification (the password currently in `.env` does not match the stored hash).
- Approved test mailbox for the email end-to-end workflow.
- Authorized requirement/tender sources for genuine requirement discovery.
- Paid AI inference remains disabled (INR 0 additional budget).


## Authorized requirement-source discovery (2026-12-15)

Investigation of publicly available RFP/tender/RFQ sources (no requests were made to them):

| Source | Access finding | Status |
|---|---|---|
| Central Public Procurement Portal (eprocure.gov.in) | No documented public API for this use; automated collection needs written authorization | BLOCKED |
| GeM (gem.gov.in) | Public opportunity pages, no open API documented; seller/buyer account terms apply | BLOCKED |
| State government procurement portals | Varies by state; some publish feeds, each needs its own terms review | BLOCKED |
| Official organization procurement pages | Public pages but no blanket reuse permission | BLOCKED |
| Corporate procurement notices / RFQs | Mostly HTML; require site-specific permission | BLOCKED |
| RSS / XML / JSON requirement feeds | Implemented end-to-end and verified with an isolated fixture; a real feed still needs authorization | READY when provided |
| First-party enquiries | Existing inbound webhook/chatbot paths | AVAILABLE |
| Manual research / CSV import | Discovery workbench evidence + CSV import | AVAILABLE |

**Owner action required:** provide one or more authorized feed URLs (RSS/XML/JSON) or written permission for a specific source, with its commercial-use and retention terms. Until then, requirement discovery stays on manual/CSV/first-party evidence and no scraping is performed. The feed path is described in `docs/AUTOMATED_REQUIREMENT_DISCOVERY_REPORT.md`; no live third-party feed was fetched during validation.

Zero-cost policy: no Google Places, Apollo or Hunter request was made for this investigation.

