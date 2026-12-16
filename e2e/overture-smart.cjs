// Authenticated Overture-in-Smart-Discovery browser acceptance (isolated
// scratch TiDB only). Run against a production server on the scratch DB:
//   node e2e/overture-smart.cjs
// DATABASE_URL must point at the scratch database (asserted at startup).
// The authorized-feed endpoint is fixture-mocked to an empty result so the
// live Overture path is isolated; TED/feed preservation is covered by
// e2e/smart-discovery.cjs.
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");
const { chromium } = require("@playwright/test");
const { spawn, execSync, execFileSync } = require("child_process");
const { PrismaClient } = require("@prisma/client");

const BASE = process.env.UI_BASE || "http://127.0.0.1:3100";
const LOGIN = { email: "ui-owner@example.com", password: "Test123!pass" };
const SHOTS = path.join("docs", "overture-smart");
const RESULTS = path.join("docs", "OVERTURE_SMART_BROWSER_RESULTS.json");
const ICP_NAME = "Website Development Prospects - Noida";
fs.mkdirSync(SHOTS, { recursive: true });

const prisma = new PrismaClient();

function installedChromium() {
  const root = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (!fs.existsSync(root)) return undefined;
  const candidates = fs.readdirSync(root).filter((n) => n.startsWith("chromium-")).sort().reverse();
  for (const candidate of candidates) {
    for (const sub of ["chrome-win/chrome.exe", "chrome-win64/chrome.exe"]) {
      const executable = path.join(root, candidate, sub);
      if (fs.existsSync(executable)) return executable;
    }
  }
  return undefined;
}

const STEPS = [];
async function step(name, fn) {
  try {
    await fn();
    STEPS.push({ name, status: "passed" });
    console.log("PASS", name);
  } catch (error) {
    STEPS.push({ name, status: "failed", error: String(error?.message || error).slice(0, 500) });
    console.error("FAIL", name, String(error?.message || error).slice(0, 500));
    throw error;
  }
}

let worker = null;
function startWorker() {
  worker = spawn(process.execPath, ["scripts/worker-local.js"], {
    env: { ...process.env, WORKER_TENANT_SLUG: "ui-test-co", WORKER_PYTHON: "python" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let tail = "";
  worker.stdout.on("data", (d) => { tail = (tail + d).slice(-6000); });
  worker.stderr.on("data", (d) => { tail = (tail + d).slice(-6000); });
  worker._tail = () => tail;
}
function stopWorker() {
  if (!worker) return;
  try { execSync(`taskkill /pid ${worker.pid} /T /F`, { stdio: "ignore" }); } catch { try { worker.kill(); } catch {} }
  worker = null;
}

/** Ensure no earlier acceptance run left a worker loop draining the queue. */
function killStrayWorkers() {
  try {
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'worker-local' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
      ],
      { stdio: "ignore", timeout: 30000 }
    );
  } catch { /* none running */ }
}

async function prepareFixture() {
  const rows = await prisma.$queryRaw`SELECT DATABASE() AS db`;
  const db = rows[0]?.db ?? "";
  assert.match(db, /ui_test|_it_|_icp_/, `expected scratch database, got ${db}`);
  const tenant = await prisma.tenant.findFirst({ where: { slug: "ui-test-co" }, select: { id: true } });
  assert.ok(tenant, "scratch tenant ui-test-co missing");

  // Fixture reset (scratch only): clear prior Overture jobs/runs so this
  // acceptance always exercises a fresh enqueue -> worker -> merge cycle
  // instead of the API's idempotent reuse of an earlier completed job.
  await prisma.automationJob.deleteMany({ where: { tenantId: tenant.id, jobType: "overture.places" } });
  await prisma.researchRun.deleteMany({ where: { tenantId: tenant.id, discoveryType: "overture_places" } });

  const company = await prisma.companyProfile.findUnique({ where: { tenantId: tenant.id } });
  const products = Array.isArray(company?.products) ? company.products : [];
  if (!products.some((p) => p?.name === "Website Development")) {
    await prisma.companyProfile.update({
      where: { tenantId: tenant.id },
      data: { products: [...products, { name: "Website Development" }] },
    });
  }
  const profile = await prisma.researchSource.findFirst({
    where: { tenantId: tenant.id, sourceType: "discovery_profile", approved: true },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(profile, "approved discovery profile missing in scratch fixture");
  const config = (profile.config ?? {});
  if (!Array.isArray(config.products) || !config.products.includes("Website Development")) {
    await prisma.researchSource.update({
      where: { id: profile.id },
      data: { config: { ...config, products: [...(config.products ?? []), "Website Development"] } },
    });
  }
  const offersNow = (await prisma.researchSource.findUnique({ where: { id: profile.id }, select: { config: true } }))?.config ?? {};
  if (!Array.isArray(offersNow.offers) || !offersNow.offers.some((o) => o?.name === "Website Development")) {
    await prisma.researchSource.update({
      where: { id: profile.id },
      data: {
        config: {
          ...offersNow,
          offers: [...(offersNow.offers ?? []), { name: "Website Development", offerType: "product", keywords: ["website", "web design"] }],
        },
      },
    });
  }

  let icp = await prisma.idealCustomerProfile.findFirst({ where: { tenantId: tenant.id, name: ICP_NAME } });
  if (!icp) {
    icp = await prisma.idealCustomerProfile.create({
      data: {
        tenantId: tenant.id,
        name: ICP_NAME,
        status: "approved",
        targetIndustries: [],
        locations: [{ city: "Noida" }],
        positiveKeywords: ["website"],
        negativeKeywords: [],
        scoreThreshold: 0,
      },
    });
  } else if (JSON.stringify(icp.locations) !== JSON.stringify([{ city: "Noida" }])) {
    icp = await prisma.idealCustomerProfile.update({
      where: { id: icp.id },
      data: { locations: [{ city: "Noida" }] },
    });
  }
  const link = await prisma.iCPProduct.findFirst({ where: { tenantId: tenant.id, icpId: icp.id, productName: "Website Development" } });
  if (!link) {
    await prisma.iCPProduct.create({ data: { tenantId: tenant.id, icpId: icp.id, productName: "Website Development" } });
  }
  // Isolate the fixture from other suites sharing the scratch DB: the approved
  // profile minimum is mutable scratch state (profile-persistence approves it
  // with 43), which would reject honest directory scores (~38) before the
  // merge workflow under test can be observed. The ICP threshold is 0 by
  // design here; align the profile minimum with it.
  const freshProfile = await prisma.researchSource.findUnique({ where: { id: profile.id }, select: { config: true } });
  const freshConfig = (freshProfile?.config ?? {});
  if (Number(freshConfig.minimum ?? 0) !== 0) {
    await prisma.researchSource.update({
      where: { id: profile.id },
      data: { config: { ...freshConfig, minimum: 0 } },
    });
  }
  return icp;
}

(async () => {
  const browser = await chromium.launch({ executablePath: installedChromium() });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const shot = async (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  let otherTenantJob = null;
  try {
    killStrayWorkers();
    const icp = await prepareFixture();
    console.log("fixture ICP", icp.id, ICP_NAME);

    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.fill("#email", LOGIN.email);
    await page.fill("#password", LOGIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 });
    await page.goto(`${BASE}/research`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#smart-discovery", { timeout: 30000 });

    await page.route("**/api/v1/research/evidence/feed", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ feed: { finalUrl: "https://feeds.fixture.local/feed.xml" }, entries: [], warnings: [] }),
      })
    );

    const card = page.locator("#smart-discovery");
    let mainJobId = null;

    await step("Select approved website-development ICP; Noida location defaults; Domestic market", async () => {
      await card.locator("label", { hasText: ICP_NAME }).locator("input").check();
      // The UI pre-selects the first approved ICP (Manufacturing ERP Buyers,
      // threshold 60); deselect it so this run uses only the website ICP.
      const erpBox = card.locator("label", { hasText: "Manufacturing ERP Buyers" }).locator("input");
      if (await erpBox.isChecked()) await erpBox.uncheck();
      await page.waitForFunction(
        () => /noida/i.test(document.querySelector("#smart-location")?.value ?? ""),
        undefined,
        { timeout: 10000 }
      );
      assert.equal(await page.locator("#smart-market").inputValue(), "domestic");
      await page.locator("[data-testid=overture-source-status]").waitFor({ timeout: 30000 });
      assert.match(await page.locator("[data-testid=overture-source-status]").innerText(), /Overture Places: ready/);
      assert.equal(await page.locator("[data-testid=overture-config-warning]").count(), 0);
      await shot("01-icp-selected");
    });

    await step("Government-only search does not enqueue Overture directory prospects", async () => {
      // "All permitted" renders every box checked, so uncheck it first, then
      // select Government tenders alone (explicit-demand-only).
      await card.locator("label", { hasText: "All permitted" }).locator("input").uncheck();
      await card.locator("label", { hasText: "Government tenders" }).locator("input").check();
      await page.click("#smart-find");
      await page.waitForFunction(
        () => document.body.innerText.includes("Overture directory prospects are not used"),
        undefined,
        { timeout: 90000 }
      );
      await page.waitForFunction(
        () => document.querySelectorAll("[data-testid=overture-status]").length === 0,
        undefined,
        { timeout: 30000 }
      );
      assert.equal(await page.locator("[data-testid=overture-status]").count(), 0);
      await shot("02-government-no-overture");
      // back to all-permitted, then direct + website below
      await card.locator("label", { hasText: "All permitted" }).locator("input").check();
    });

    await step("Direct/website search enqueues Overture job via API before worker starts (queued, waiting)", async () => {
      await card.locator("label", { hasText: "Direct customers" }).locator("input").check();
      await card.locator("label", { hasText: "Website prospects" }).locator("input").check();
      await page.selectOption("#smart-limit", "20");
      const beforeJobId = await page.locator("[data-testid=overture-status]").getAttribute("data-job-id").catch(() => null);
      await page.click("#smart-find");
      const panel = page.locator("[data-testid=overture-status]");
      await panel.waitFor({ timeout: 60000 });
      await page.waitForFunction(
        (before) => {
          const el = document.querySelector("[data-testid=overture-status]");
          return el && ["pending", "running"].includes(el.getAttribute("data-overture-status") ?? "") && el.getAttribute("data-job-id") !== before;
        },
        beforeJobId,
        { timeout: 60000 }
      );
      mainJobId = await panel.getAttribute("data-job-id");
      assert.ok(mainJobId, "no Overture job id on panel");
      const status = await panel.getAttribute("data-overture-status");
      assert.ok(status === "pending" || status === "running", `expected queued/running before worker start, got ${status}`);
      assert.ok(!worker, "worker process must not be started yet");
      assert.match(await panel.innerText(), /Queued|Waiting for local worker|Running on the local worker/);
      const apiStatus = await page.evaluate(async (id) => {
        const res = await fetch(`/api/v1/research/overture-jobs/${id}`);
        return { http: res.status, body: await res.json().catch(() => null) };
      }, mainJobId);
      assert.equal(apiStatus.http, 200);
      assert.ok(["pending", "running"].includes(apiStatus.body.status), `job must be queued, got ${apiStatus.body.status}`);
      assert.equal(typeof apiStatus.body.worker.online, "boolean");
      await shot("03-queded-waiting-worker");
    });

    await step("Re-clicking Find reuses the same Overture job (duplicate protection)", async () => {
      await page.click("#smart-find");
      await page.waitForFunction(
        (id) => document.querySelector("[data-testid=overture-status]")?.getAttribute("data-job-id") === id,
        mainJobId,
        { timeout: 90000 }
      );
      assert.equal(await page.locator("[data-testid=overture-status]").getAttribute("data-job-id"), mainJobId);
      await shot("04-duplicate-reused");
    });

    await step("Cross-tenant job access from browser session is 404", async () => {
      const tenant = await prisma.tenant.findFirst({ where: { slug: "ui-test-co" }, select: { id: true } });
      const other = await prisma.automationJob.create({
        data: {
          tenantId: "22222222-3333-4444-5555-666666666666",
          jobType: "overture.places",
          status: "pending",
          runAt: new Date(),
          payload: { bbox: { minLon: 77.28, minLat: 28.5, maxLon: 77.5, maxLat: 28.66 } },
        },
        select: { id: true },
      });
      otherTenantJob = other.id;
      const res = await page.evaluate(async (id) => {
        const r = await fetch(`/api/v1/research/overture-jobs/${id}`);
        return r.status;
      }, other.id);
      assert.equal(res, 404);
    });

    await step("Local worker executes; Overture completes and candidates appear for review", async () => {
      startWorker();
      await page.waitForFunction(
        () => document.querySelector("[data-testid=overture-status]")?.getAttribute("data-overture-status") === "completed",
        undefined,
        { timeout: 300000 }
      );
      const candidates = page.locator('[data-source="overture_places"][data-smart-candidate]');
      // Website intelligence runs BEFORE final scoring: up to 4 local
      // Lighthouse jobs execute serially on the worker (≈2 min each), then
      // the merge finalizes with evidence. Bound: 12-minute stage + buffer.
      await candidates.first().waitFor({ timeout: 660000 });
      const count = await candidates.count();
      assert.ok(count >= 1, `expected >=1 overture candidate, got ${count}`);
      const firstText = await candidates.first().innerText();
      assert.match(firstText, /Overture release 2026-11-18\.0/);
      assert.match(firstText, /Overture Maps Foundation/);
      assert.match(firstText, /Suggested next action/);
      assert.match(firstText, /Potential business customer|Website improvement prospect|International outsourcing/);
      assert.equal(await candidates.first().getAttribute("data-classification"), "inferred");
      assert.match(firstText, /Pending human review/);
      const panelText = await page.locator("[data-testid=overture-status]").innerText();
      assert.match(panelText, /record\(s\) retrieved/);
      await shot("05-overture-candidates");
    });

    await step("Overture candidate stays pending human review (never auto-imported to CRM)", async () => {
      const candidate = page.locator('[data-source="overture_places"][data-smart-candidate]').first();
      await candidate.getByRole("button", { name: "Review requirement" }).click();
      await page.waitForSelector("#smart-review", { timeout: 30000 });
      const reviewText = await page.locator("#smart-review").innerText();
      assert.match(reviewText, /Inferred potential customer/);
      assert.match(await candidate.innerText(), /Pending human review/);
      await shot("06-human-review-required");
    });

    await step("Approve evidence, prepare proposal draft, then add to CRM (explicit human actions)", async () => {
      // Close the previous review and open an HTTPS-sourced candidate
      // (evidence approval requires a public HTTPS source URL).
      await page.locator("#smart-review").getByRole("button", { name: "Close" }).click().catch(() => undefined);
      const candidate = page
        .locator('[data-source="overture_places"][data-smart-candidate]:has(a[href^="https://"])')
        .first();
      await candidate.getByRole("button", { name: "Review requirement" }).click();
      await page.waitForSelector("#smart-review", { timeout: 30000 });
      await page.locator('#smart-review input[name="authorized"]').check();
      await page.click("#smart-approve");
      await page.waitForFunction(
        () => document.querySelector('[data-stat="approved-qualified"] p')?.textContent?.trim() !== "0",
        undefined,
        { timeout: 30000 }
      );
      assert.match(await candidate.innerText(), /Evidence approved/);
      await candidate.getByRole("button", { name: "Review requirement" }).click();
      await page.waitForSelector("[data-testid=proposal-panel]", { timeout: 30000 });
      await page.locator("[data-testid=proposal-panel]").getByRole("button", { name: "Prepare proposal draft" }).click();
      await page.waitForFunction(
        () => /Human approval is required/.test(document.querySelector("[data-testid=proposal-panel]")?.textContent ?? ""),
        undefined,
        { timeout: 60000 }
      );
      await shot("06b-proposal-draft");
      await page.locator("#smart-review").getByRole("button", { name: "Add to lead workflow" }).click();
      const continueBtn = page.getByRole("button", { name: "Continue", exact: true });
      await continueBtn.waitFor({ timeout: 15000 }).catch(() => undefined);
      await continueBtn.click({ timeout: 5000 }).catch(() => undefined);
      await page.getByText("Lead added for manual review", { exact: true }).waitFor({ timeout: 30000 });
      await shot("06c-added-to-crm");
    });

    await step("Reopening the run shows the completed job without a duplicate", async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#smart-discovery", { timeout: 30000 });
      const panel = page.locator("[data-testid=overture-status]");
      await panel.waitFor({ timeout: 60000 });
      assert.equal(await panel.getAttribute("data-job-id"), mainJobId);
      assert.equal(await panel.getAttribute("data-overture-status"), "completed");
      assert.ok((await page.locator('[data-source="overture_places"][data-smart-candidate]').count()) >= 1);
      await shot("07-reopened-run");
    });

    await step("Multi-location search (Noida + Delhi) enqueues bounded jobs and merges both", async () => {
      await page.fill("#smart-location", "Noida, Delhi");
      await page.click("#smart-find");
      await page.waitForFunction(
        () => document.querySelectorAll("[data-testid=overture-status]").length >= 2,
        undefined,
        { timeout: 90000 }
      );
      const ids = await page.locator("[data-testid=overture-status]").evaluateAll((els) =>
        els.map((el) => el.getAttribute("data-job-id"))
      );
      assert.equal(new Set(ids).size, ids.length);
      await page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll("[data-testid=overture-status]")).every(
            (el) => el.getAttribute("data-overture-status") === "completed"
          ),
        undefined,
        { timeout: 600000 }
      );
      // Website intelligence runs before final scoring: the merged candidates
      // appear only after the local Lighthouse stage for this job finalizes.
      await page.locator('[data-source="overture_places"][data-smart-candidate]').first().waitFor({ timeout: 660000 });
      await shot("07b-multi-location");
    });

    await step("Cancellation via the UI panel cancels a newly queued job", async () => {
      // Deterministic: kill every worker loop so the new jobs stay queued,
      // use fresh locations (Delhi + Mumbai) so no completed job is reused,
      // then cancel through the panel (running-job cancellation is covered
      // by the Task 2 API acceptance).
      killStrayWorkers();
      stopWorker();
      worker = null;
      const patchLog = [];
      const onResp = (res) => {
        if (res.url().includes("/overture-jobs/") && res.request().method() === "PATCH") {
          patchLog.push(`${res.status()} ${res.url().split("/overture-jobs/")[1]}`);
        }
      };
      page.on("response", onResp);
      await page.fill("#smart-location", "Delhi, Mumbai");
      await page.selectOption("#smart-limit", "5");
      const beforeIds = await page.evaluate(() =>
        Array.from(document.querySelectorAll("[data-testid=overture-status]")).map((el) =>
          el.getAttribute("data-job-id")
        )
      );
      await page.click("#smart-find");
      await page.waitForFunction(
        (before) =>
          Array.from(document.querySelectorAll("[data-testid=overture-status]")).some(
            (el) =>
              el.getAttribute("data-overture-status") === "pending" &&
              !before.includes(el.getAttribute("data-job-id"))
          ),
        beforeIds,
        { timeout: 90000 }
      );
      const firstJobId = await page.evaluate((before) => {
        const el = Array.from(document.querySelectorAll("[data-testid=overture-status]")).find(
          (node) =>
            node.getAttribute("data-overture-status") === "pending" &&
            !before.includes(node.getAttribute("data-job-id"))
        );
        return el?.getAttribute("data-job-id");
      }, beforeIds);
      assert.ok(firstJobId);
      await page.locator(`[data-job-id="${firstJobId}"] [data-testid=overture-cancel]`).click({ timeout: 15000 });
      // The panel re-renders every second while queued; if the first click
      // raced a re-render, click the live button once more via the DOM.
      await page.waitForTimeout(4000);
      const afterFirstClick = await page.evaluate(async (id) => {
        const res = await fetch(`/api/v1/research/overture-jobs/${id}`);
        const json = await res.json().catch(() => null);
        return json?.status;
      }, firstJobId);
      if (afterFirstClick !== "cancelled" && afterFirstClick !== "expired") {
        await page.evaluate((id) => {
          document.querySelector(`[data-job-id="${id}"] [data-testid=overture-cancel]`)?.click();
        }, firstJobId);
      }
      await page.waitForFunction(
        async (id) => {
          const res = await fetch(`/api/v1/research/overture-jobs/${id}`);
          const json = await res.json().catch(() => null);
          return json?.status === "cancelled" || json?.status === "expired";
        },
        firstJobId,
        { timeout: 60000 }
      );
      const apiStatus = await page.evaluate(async (id) => {
        const res = await fetch(`/api/v1/research/overture-jobs/${id}`);
        return (await res.json().catch(() => null))?.status;
      }, firstJobId);
      page.off("response", onResp);
      console.log("cancel diagnostics: firstJobId", firstJobId, "patchLog", patchLog.join(" | "), "afterFirstClick", afterFirstClick, "apiStatus", apiStatus);
      assert.equal(apiStatus, "cancelled");
      await shot("08-cancelled");
    });

    fs.writeFileSync(RESULTS, JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS, mainJobId }, null, 2));
    console.log(`\n${STEPS.filter((s) => s.status === "passed").length}/${STEPS.length} steps passed`);
    console.log("screenshots:", SHOTS);
  } catch (error) {
    await shot("99-failure").catch(() => undefined);
    fs.writeFileSync(RESULTS, JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS }, null, 2));
    throw error;
  } finally {
    if (worker?._tail) console.log("--- worker tail ---\n" + worker._tail().slice(-1200));
    stopWorker();
    if (otherTenantJob) await prisma.automationJob.delete({ where: { id: otherTenantJob } }).catch(() => {});
    await prisma.$disconnect();
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
