# Owner Production Testing Guide

Date: 2026-12-16
Production: https://ai-lead-generation-lac.vercel.app
Deployed release: `8d5499a` (`dpl_gdLF2gmb3sjBQDGbRW4cCYCSxG2e`)
Rollback target: `dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT` (commit `44159fe`)

Sign in at `/auth/signin` with your owner account. The local worker must be
running on your Windows machine for Overture/Lighthouse/Ollama steps
(`node scripts/worker-local.js`); cloud sources work without it.

## 1. Company Business Setup (5 min)

1. Open `/company`.
2. Confirm name, website, description, industry; add products/services with
   real descriptions, keywords, features, prices only if real.
3. Fill properties (delivery models, markets, currencies, languages),
   sales objectives, segments, locations.
4. Click **AI Business Setup**, review suggestions, edit anything doubtful,
   apply to form, then press **Save profile** yourself.

## 2. Approved ICP (3 min)

1. Open `/icps`. Open a draft, verify industries/locations/keywords/products/
   threshold, click Approve. Drafts cannot run searches.

## 3. Worker connection (2 min)

1. Start the worker (`docs/LOCAL_WORKER_DISCOVERY_SETUP.md`).
2. Open Settings → Ollama worker card: expect online + installed models
   (`qwen2.5:3b`, `nomic-embed-text`).

## 4. Domestic discovery - website development (5 min)

1. Open `/research`. Select your approved website-development ICP.
2. Market: **Domestic**. Opportunity types: **Direct customers** and/or
   **Website prospects**. Location: a supported city (e.g. Noida).
   Maximum results: 20.
3. Click **Find Customers with AI**. Watch the Overture panel:
   Queued → Running → Completed (1-3 min). Candidates appear under
   *Inferred potential customers* with release/provenance/attribution.
   They are prospects, not confirmed requirements.

## 5. International discovery (5 min)

1. Market: **International (remote delivery)** or **Both**.
2. Location: an approved international city from your ICP (e.g. London).
3. Find Customers. Government sources (TED, Contracts Finder, Find a Tender,
   CanadaBuys) run in the same search; check the run's source warnings for
   per-source failures. Partial failures never erase other results.

## 6. ERP/CRM and AI/automation opportunities (10 min)

1. Select ERP/CRM or AI-automation ICPs you own; repeat step 4/5.
2. For explicit requirements, select **Government tenders** or **All permitted**
   and an international market - directory (Overture) prospects are
   deliberately excluded from explicit-demand-only searches.
3. Zero relevant results is a valid honest outcome; rejected entries list
   their reasons under *Filtered out automatically*.

## 7. Government procurement (5 min)

1. Same search with Government tenders included (All permitted or Government).
2. Review verified-requirement candidates separately from inferred prospects;
   open the original notice from each card to confirm closing dates/values.

## 8. Website intelligence (3 min)

1. On any candidate with an HTTPS website, click
   **Check website (local Lighthouse)**.
2. Expect scores + LCP/TBT/CLS/TTFB + failing audits from your local worker.
   Scores are observations, not buying intent.

## 9. Human review → CRM → Proposal → Email draft (10 min)

1. Open a candidate → **Review requirement**: correct fields from the source
   excerpt if needed, check the verification box, **Approve evidence**.
2. Reopen it → **Prepare proposal draft**: review capabilities, scope,
   eligibility split (source/declared/not established), questions and risks;
   edit the draft text locally as needed. Nothing is sent.
3. **Add to lead workflow** (confirm) → the lead appears under `/leads` with
   source, evidence, matched product/ICP preserved. Adding the same candidate
   again is prevented as a duplicate.
4. Email draft: open the lead and use the email-draft action (local Ollama);
   review the draft text. Sending always needs your explicit approval and
   your configured test mailbox - never send to real prospects from this guide.

## Notes

- Supported Overture cities are listed in the planner message if your location
  cannot be resolved (coordinates are never guessed).
- Queued jobs expire after 30 minutes if the worker stays offline; cloud
  results remain usable regardless.
