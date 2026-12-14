# Medhavya first business discovery report

Date: 2026-12-14 (IST) · Tenant: Medhavya (`https-medhavya-com`) · Industry: Software & IT
Location: Noida / Greater Noida, Delhi NCR, India

## What was executed

- **Effective credential:** platform (global) Google Places key, inherited by Medhavya; no company
  override. Key resolution was read server-side; no key is shown here.
- The old HTTP 400 on an empty query was inconclusive. A separate valid, IDs-only query returned HTTP 200 and one identifier. [Probe details](SOURCE_CAPABILITY_REPORT.md).
- **Live discovery:** ONE `POST https://places.googleapis.com/v1/places:searchText` request,
  `pageSize: 5`, query `software development company in Noida, Uttar Pradesh, India`.
  HTTP 200. Five genuine businesses were returned.
- **Website intelligence:** homepage fetch plus PageSpeed mobile performance for each result
  (free endpoints). No contact enrichment credits were consumed.
- **No production writes:** no leads, campaigns, emails or messages were created. No outreach was
  sent.

Cost disclosure: one Text Search request was made. Google Maps Platform has a recurring free
usage credit, but the actual billing state could not be verified from this environment; the call
is therefore reported as "potentially billable, status unknown", not as confirmed free.

## Decision after review

**Five businesses discovered. Zero qualified sales opportunities. No contact approved.** The prior search asked for software development companies and found organizations selling services similar to Medhavya’s. It did not ask for organizations buying software. Billing of that earlier detailed Places request remains unknown. It was not repeated in this review.

| Organization | Independent public evidence on 14 December | Sales decision |
|---|---|---|
| [Rising IT Solutions](https://risingitsolutions.com/services.html) | Its service pages advertise development. A previous root-page 404 cannot establish a broken website or buyer demand. | Exclude as a direct buyer. No verified remediation request. |
| [Technanzia Infotech](https://technanziainfotech.com/) | Advertises web, mobile and software work. An earlier low mobile performance score is a technical observation. | Peer. No request for website optimization or outsourced development. |
| [BrancoSoft](https://brancosoft.com/) | Sells product engineering and development. A PageSpeed timeout supplies no performance evidence. | Exclude. No sourcing brief, budget or buying signal. |
| [AKS WebSoft](https://www.akswebsoft.com/) | Offers websites, mobile development and agency services. A performance score alone is insufficient. | Peer. No verified implementation requirement. |
| [Tekniko Global](https://www.teknikoglobal.com/) | Offers app development. A generic AI lead generation pitch supplies no evidence that they want it. | Exclude. No evidence of demand or approval to contact. |

A peer could become a partner only with a documented subcontracting request. No such request was observed in the reviewed material. No business was contacted, added to a campaign or treated as having consent. Historical heuristic scores below are retained for traceability only. Their stated maximum sums to 105. Do not use them for qualification.

## Original provider observations

Opportunity score uses the specification weights (product 25, verified intent 25, requirement
relevance 15, ICP 10, contact 10, location 5, source reliability 10, freshness 5). Explicit
requirement evidence was not available, so intent is 0 for every row - these are **inferred
website opportunities, not buying intent**.

| # | Business | Location | Official channel | Evidence | Classification | Primary match | Score |
|---|---|---|---|---|---|---|---|
| 1 | Rising IT Solutions | Sector 62, Noida | risingitsolutions.com (HTTP 404 at root) | Homepage returns "This Page Does Not Exist"; no enquiry form detected | Inferred business opportunity | Website Audit / Business Website Development | **60** (Warm by rubric) |
| 2 | Technanzia Infotech Pvt Ltd | Greater Noida | technanziainfotech.com | Mobile PageSpeed 0.39; site responds in 763 ms | Inferred business opportunity | Website Audit | **53** (Cold) |
| 3 | BrancoSoft | Sector 63, Noida | brancosoft.com | PageSpeed request timed out (result unknown); site 200 in 915 ms | Inferred business opportunity | Website Audit (evidence incomplete) | **48** (Cold) |
| 4 | AKS WebSoft | Sector 62, Noida | akswebsoft.com | Mobile PageSpeed 0.60; site 200 in 308 ms | Inferred business opportunity | Website Audit | **45** (Cold) |
| 5 | Tekniko Global | Sector 63, Noida | teknikoglobal.com | Mobile PageSpeed 0.89; fast, functioning site | Inferred business opportunity | AI Lead Generation (generic) | **37** (Low priority) |

All five are software/IT firms - a peer segment. The evidence-based fit is website-performance
work (and possibly an IT-outsourcing partnership), **not** an ERP/CRM purchase. No requirement was
observed for any of them.

## Required fields per accepted prospect

- **Genuine organization identity:** Google Places place IDs and official websites (above).
- **Authorized source evidence:** official Google Places Text Search response; website and
  PageSpeed observations made against the public sites.
- **Explicit vs inferred:** all are inferred. None has explicit buying intent.
- **Contact eligibility:** NOT eligible for outreach. Official website/phone exist, but no
  marketing consent was captured. Discovered contact data is not consent.
- **Verification timestamp:** 2026-12-14 (probe run).
- **Duplicate check:** five distinct place IDs and domains; Medhavya has zero existing leads, so
  no duplicates.
- **Recommended next action:** human review. Require fresh buyer evidence and independently authorized contact before any outreach.

## Explicit requirement discovery

Medhavya has four approved manual sources and zero inbound enquiries in the current read-only check. No authorized automated public tender feed is configured. The local application can now review existing first-party CRM enquiries, plus reviewed manual and CSV records. No first-party requirement was invented.

One separate Delhi NCR opportunity was found by reviewing the issuer’s [tender list](https://ihmcl.co.in/tenders/). This is outside the five Places businesses. Indian Highways Management Company Limited, Dwarka, New Delhi, published [IHMCL/UTA/Software/2026/001](https://ihmcl.co.in/wp-content/uploads/2026/10/Final-RFP-UTA_merged.pdf) for tolling application development and operations. [Corrigendum 1](https://ihmcl.co.in/wp-content/uploads/2026/11/CORRIGENDUM-1-1-1.pdf) gives **17 December 2026 at 15:00 IST**. The public schedule was open at review. [PQ 2, page 21](https://ihmcl.co.in/wp-content/uploads/2026/10/Final-RFP-UTA_merged.pdf#page=21) requires ₹20 crore average annual turnover over three consecutive fiscal years within FY 2022–23 to 2025–26. Medhavya eligibility is unknown. Verify amendments, qualifications and bid capacity before any decision.

The offline four-mode review in e2e/discovery-pilot.cjs scored this custom software match 80/100 (25 product, 25 intent, 15 relevance, 5 geography, 5 freshness, 5 evidence, 0 target industry, 0 contact). A 04:27:54 IST read-only check found no IHMCL match across 12 prior runs or the empty CRM. The [annulled ATMS procurement](https://ihmcl.co.in/wp-content/uploads/2026/12/2026_-NHAI_287325_1.pdf) and [expired chatbot notice](https://www.mdoner.gov.in/static/uploads/2026/11/183059f76cf9ee4ae9bc5de216e58482.pdf) were excluded. One human-review candidate, zero accepted bids or leads. Procurement procedures only. No permission for marketing.

## Honest result

Five genuine businesses were discovered in the earlier run with unconfirmed billing, but **zero** have
verified buying intent, so the pilot returns fewer than five *accepted opportunities* - the honest
outcome is: 5 discovered, 0 verified-intent, 0 accepted for outreach. The target of five accepted
prospects cannot be met without explicit requirement sources and contact consent.

## Remaining blockers

1. Authorized requirement sources (public RFP/tender feeds or first-party enquiries) for real
   buying intent.
- Contact consent / eligible contact channel for outreach.
- Owner-approved mailbox before any real email.
- Google Places billing state should be confirmed by the owner.

## Catalogue and pricing verification

All 15 active records sit in products. Services is empty. None of the 15 has a structured starting price or demo URL. No approved discovery profile is saved. Software & IT is the correct seller industry. Real Estate Websites and Real Estate CRM are vertical offerings.

| Proposed grouping for owner review | Existing records |
|---|---|
| Services and project work | Business Website Development, Real Estate Websites, Website Audit, AI Chatbots, Generative AI Solutions, RAG Solutions, Agentic AI, Business Automation, Custom CRM and ERP, IT Outsourcing, Technical Consulting |
| Confirm product versus custom engagement | Real Estate CRM, Society Management Software, Document AI Enterprise, AI Lead Generation |

[Services](https://medhavya.com/services) supports custom implementation. [AI Lead Assistant](https://medhavya.com/products/ai-lead-assistant) is an implementation service. [Document AI](https://medhavya.com/products/document-ai) describes a waitlist. Confirm whether similarly named catalogue records represent those offerings. [StockFlow](https://medhavya.com/products/stockflow) advertises guided demos and early access but does not appear by that name among the 15 entries. [Proposed pricing](https://medhavya.com/pricing) lists ₹999, ₹1,999 and ₹3,999 per month for 2, 5 and 10 users respectively. No price is approved by this review. The [booking page](https://medhavya.com/book-demo) and three product pages returned HTTP 200. A booking page is not a verified interactive demo. No forms were submitted.

Suggested campaigns remain inactive. Custom development, ERP and CRM, inventory, AI automation, document processing and government procurement each require a buyer-specific brief, target segment, authorized source, eligibility and human review. No production settings changed.

## Post-release relevance review (2026-12-14)

The five discovered businesses are software/IT firms in Noida (MLM software, mobile apps, web/mobile development). Against Medhavya's customer offerings (ERP/CRM, inventory, document processing, AI workflows, customer-operations automation) they are **peers, not qualified buyers**: no observed requirement and no intent evidence. An IT-outsourcing partnership is at most an inference.

| Business | Verdict | Reason |
|---|---|---|
| Rising IT Solutions | Rejected as a buyer | Software firm; broken homepage is a website-audit opportunity only |
| Technanzia Infotech | Rejected as a buyer | Software firm; slow site is a website-audit opportunity only |
| BrancoSoft | Rejected as a buyer | Software firm; PageSpeed timeout is inconclusive |
| AKS WebSoft | Rejected as a buyer | Digital agency; fast, functioning site |
| Tekniko Global | Rejected as a buyer | Mobile-app firm; fast site, no requirement evidence |

Accepted genuine customer opportunities: **0 of 5**. A targeted search for non-software businesses (manufacturers/wholesalers) would need another live Places request - potentially billable - and owner approval. No leads, campaigns or emails were created.
