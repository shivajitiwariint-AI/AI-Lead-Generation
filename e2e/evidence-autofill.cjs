// Authenticated Evidence Auto-Fill acceptance (isolated scratch TiDB only).
// Run: node e2e/evidence-autofill.cjs
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");
const { chromium } = require("@playwright/test");
const { PrismaClient } = require("@prisma/client");

const BASE = process.env.UI_BASE || "http://127.0.0.1:3002";
const LOGIN = { email: "ui-owner@example.com", password: "Test123!pass" };
const SHOTS = path.join("docs", "evidence-autofill");
const RESULTS = path.join("docs", "EVIDENCE_AUTOFILL_BROWSER_RESULTS.json");
const FIXTURES = path.join("e2e", "fixtures", "evidence-autofill");
fs.mkdirSync(SHOTS, { recursive: true });

function installedChromium() {
  const root = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (!fs.existsSync(root)) return undefined;
  const candidates = fs.readdirSync(root).filter((name) => name.startsWith("chromium-")).sort().reverse();
  for (const candidate of candidates) {
    for (const sub of ["chrome-win/chrome.exe", "chrome-win64/chrome.exe"]) {
      const executable = path.join(root, candidate, sub);
      if (fs.existsSync(executable)) return executable;
    }
  }
  return undefined;
}

function scratchUrl() {
  const env = fs.readFileSync(".env", "utf8");
  const base = env
    .split(/\r?\n/)
    .find((line) => line.startsWith("DATABASE_URL="))
    ?.slice("DATABASE_URL=".length)
    .trim()
    .replace(/^"|"$/g, "");
  return base.replace(/\/ai_lead_gen(\?|$)/, "/ai_lead_gen_ui_test$1");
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

const requirement = fs.readFileSync(path.join(FIXTURES, "northstar-rfp.txt"), "utf8");

(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: scratchUrl() } } });
  const otherTenant = await prisma.tenant.findUnique({ where: { slug: "other-ui-test" }, select: { id: true } });
  const otherIcp = otherTenant
    ? await prisma.idealCustomerProfile.findFirst({
        where: { tenantId: otherTenant.id, name: "Other Tenant Secret ICP" },
        select: { id: true },
      })
    : null;
  await prisma.$disconnect();

  const browser = await chromium.launch({ executablePath: installedChromium() });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept().catch(() => undefined));
  const shot = async (name) => {
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  };

  try {
    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.fill("#email", LOGIN.email);
    await page.fill("#password", LOGIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 });
    await page.goto(`${BASE}/research`, { waitUntil: "domcontentloaded" });
    await page.locator("#advanced-settings > summary").click();
    await page.waitForSelector("text=Evidence search", { timeout: 30000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page
      .locator('select[name="industry"], #auto-text')
      .first()
      .waitFor({ timeout: 20000 })
      .catch(() => undefined);

    const hasAuto = await page.locator("#auto-text").count();
    if (!hasAuto && (await page.getByRole("button", { name: "Approve free-only profile" }).count())) {
      await step("Approve free-only discovery profile for fictional tenant", async () => {
        await page.getByLabel("Seller industry").selectOption("softwareit");
        await page.locator('label:has-text("ERP Suite") input[type="checkbox"]').first().check();
        await page.getByLabel("Target industries").fill("Manufacturing & B2B");
        await page.locator('input[name="locations"]').fill("Noida");
        await page.getByRole("button", { name: "Approve free-only profile" }).click();
        const confirm = page.getByRole("button", { name: "Continue", exact: true });
        await confirm.click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForSelector("#auto-text", { timeout: 30000 });
        await shot("01-profile-approved-evidence-tab");
      });
    }

    await step("Open Evidence tab with Auto-Fill above the evidence form", async () => {
      if (!(await page.locator("#auto-text").count())) {
        await page.getByRole("button", { name: "Evidence", exact: true }).click();
      }
      await page.waitForSelector("#auto-text");
      assert.equal(await page.locator("form#evidence-form").count(), 1);
      assert.equal(await page.locator("input[name=authorized]").isChecked(), false);
      await shot("02-autofill-panel");
    });

    await step("Approved ICP preview derives configuration without changing the ICP", async () => {
      const icpOption = await page
        .locator("#icp-evidence-select option", { hasText: "Manufacturing ERP Buyers" })
        .first()
        .getAttribute("value");
      assert.ok(icpOption, "approved ICP option missing");
      await page.selectOption("#icp-evidence-select", icpOption);
      const preview = page.getByTestId("icp-evidence-preview");
      await preview.waitFor();
      const text = await preview.innerText();
      assert.match(text, /ERP Suite/);
      assert.match(text, /Manufacturing & B2B/);
      assert.match(text, /Noida/);
      assert.match(text, /Qualification threshold/);
      assert.match(text, /v1/);
      await page.click("#icp-evidence-apply");
      assert.equal(await page.inputValue('input[name="industry"]'), "Manufacturing & B2B");
      assert.equal(await page.inputValue('input[name="location"]'), "Noida");
      await shot("03-approved-icp-preview-applied");
    });

    await step("Paste, extract and preserve a manually entered value", async () => {
      await page.fill('input[name="company"]', "Manual Buyer Ltd");
      await page.fill("#auto-text", requirement);
      await page.click("#auto-extract");
      await page.getByTestId("auto-result").waitFor({ timeout: 30000 });
      const organization = page.locator('[data-field="organization"] [data-value]');
      assert.equal((await organization.innerText()).trim(), "Northstar Precision Works Pvt Ltd");
      assert.match(await page.locator('[data-field="organization"]').innerText(), /Source excerpt/);
      assert.equal((await page.locator('[data-field="deadline"] [data-value]').innerText()).trim(), "2026-12-20");
      assert.match(await page.locator('[data-field="budget"]').innerText(), /18,00,000/);
      assert.equal((await page.locator('[data-field="explicitDemand"] [data-value]').innerText()).trim(), "Yes");
      assert.equal((await page.locator('[data-field="withdrawn"] [data-value]').innerText()).trim(), "No");
      await shot("04-extraction-result");
    });

    await step("Apply extracted values without overwriting manual data", async () => {
      await page.click("#auto-apply");
      assert.equal(await page.inputValue('input[name="company"]'), "Manual Buyer Ltd");
      assert.equal(await page.inputValue('input[name="title"]'), "Northstar Precision Works invites proposals for ERP implementation and inventory management.");
      assert.equal(await page.inputValue('input[name="published"]'), "2026-12-01");
      assert.equal(await page.inputValue('input[name="deadline"]'), "2026-12-20");
      assert.equal(await page.inputValue('input[name="budget"]'), "18,00,000");
      assert.equal(await page.inputValue('input[name="contactChannel"]'), "procurement@northstar.example");
      assert.equal(await page.locator("input[name=explicit]").isChecked(), true);
      assert.equal(await page.locator("input[name=withdrawn]").isChecked(), false);
      assert.equal(await page.locator("input[name=authorized]").isChecked(), false);
      assert.match(await page.locator("textarea[name=evidence]").inputValue(), /Northstar Precision Works invites proposals/);
      const integration = await page
        .locator('label:has-text("Integration requirements") input[name^="field-"]')
        .first()
        .inputValue()
        .catch(() => "");
      assert.match(integration, /SAP and Tally/);
      await shot("05-applied-evidence-form");
    });

    await step("Explicit replacement overwrites the manual value", async () => {
      await page.locator("label:has-text('Replace values I already entered') input").check();
      await page.click("#auto-apply");
      assert.equal(await page.inputValue('input[name="company"]'), "Northstar Precision Works Pvt Ltd");
      await page.locator("label:has-text('Replace values I already entered') input").uncheck();
      await shot("06-replaced-manual-value");
    });

    await step("Changing source text invalidates a stale extraction", async () => {
      await page.fill("#auto-text", `${requirement}\nEdited after extraction.`);
      assert.equal(await page.getByTestId("auto-result").count(), 0);
      assert.equal(await page.locator("#auto-apply").count(), 0);
    });

    await step("Conflicting closing dates require a manual decision", async () => {
      await page.fill(
        "#auto-text",
        "Organization: Conflict Buyer Ltd\nTitle: ERP support requirement\nClosing date: 2026-12-20\nDeadline: 2026-12-28\nConflict Buyer Ltd requires ERP support."
      );
      await page.click("#auto-extract");
      await page.getByTestId("auto-result").waitFor();
      const conflict = page.locator('[data-field="deadline"]');
      assert.match(await conflict.innerText(), /conflict - manual review/);
      await page.fill('input[name="deadline"]', "");
      await page.click("#auto-apply");
      assert.equal(await page.inputValue('input[name="deadline"]'), "");
      await page.selectOption('select[aria-label="Resolve Closing date"]', "2026-12-28");
      await page.click("#auto-apply");
      assert.equal(await page.inputValue('input[name="deadline"]'), "2026-12-28");
      await shot("07-conflict-manual-resolution");
    });

    await step("Local Ollama toggle falls back transparently when the worker is offline", async () => {
      await page.locator("label:has-text('Use local Ollama for unstructured text') input").check();
      await page.fill(
        "#auto-text",
        "Organization: Fallback Buyer Ltd\nFallback Buyer Ltd requires a CRM proposal. Closing date: 2026-12-30"
      );
      await page.click("#auto-extract");
      await page.getByTestId("auto-result").waitFor({ timeout: 40000 });
      const text = await page.getByTestId("auto-result").innerText();
      assert.match(text, /Deterministic parser|Local Ollama/);
      assert.match(text, /offline|disabled|unavailable|Deterministic/i);
      await page.locator("label:has-text('Use local Ollama for unstructured text') input").uncheck();
      await shot("08-local-ai-fallback");
    });

    for (const [format, file, expected] of [
      ["TXT", "northstar-rfp.txt", /Northstar Precision Works/],
      ["PDF", "northstar-rfp.pdf", /Northstar Precision Works/],
      ["DOCX", "northstar-rfp.docx", /Northstar Precision Works/],
    ]) {
      await step(`Upload and extract ${format} document`, async () => {
        await page.getByRole("button", { name: "Upload document" }).click();
        await page.setInputFiles("#auto-file", path.join(FIXTURES, file));
        await page.locator("label:has-text('authorized to process this document') input").check();
        await page.click("#auto-extract");
        await page.getByTestId("auto-result").waitFor({ timeout: 40000 });
        const text = await page.getByTestId("auto-result").innerText();
        assert.match(text, new RegExp(`${format}`));
        assert.match(text, expected);
        await page.click("#auto-apply");
        assert.match(await page.inputValue('input[name="company"]'), /Northstar Precision Works/);
        await shot(`09-document-${format.toLowerCase()}`);
      });
    }

    await step("URL import blocks private/local hosts (SSRF)", async () => {
      await page.getByRole("button", { name: "Authorized URL" }).click();
      await page.fill("#auto-fetch-url", "https://127.0.0.1/private");
      await page.locator("label:has-text('authorized to retrieve this public page') input").check();
      await page.click("#auto-extract");
      await page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll('p[role="alert"]')).some((element) =>
            /Private, local and IP-literal hosts are blocked/i.test(element.textContent || "")
          ),
        undefined,
        { timeout: 30000 }
      );
      const alert = page.locator('p[role="alert"]');
      assert.match(await alert.innerText(), /Private, local and IP-literal hosts are blocked/i);
      await shot("10-url-ssrf-blocked");
    });

    await step("Requirement feed import blocks private hosts (SSRF)", async () => {
      await page.getByRole("button", { name: "Requirement feed" }).click();
      await page.fill("#auto-feed-url", "https://127.0.0.1/feed");
      await page.locator("#advanced-settings label:has-text('authorized to retrieve this feed') input").check();
      await page.click("#auto-feed-load");
      await page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll('p[role="alert"]')).some((element) =>
            /Private, local and IP-literal hosts are blocked/i.test(element.textContent || "")
          ),
        undefined,
        { timeout: 30000 }
      );
      await shot("10b-feed-ssrf-blocked");
    });

    await step("Authorized feed lists entries and extracts a selected requirement", async () => {
      const feedHandler = async (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            feed: {
              finalUrl: "https://feeds.example.test/requirements.xml",
              contentType: "application/rss+xml",
              bytes: 1200,
              format: "rss",
              count: 2,
              skipped: 0,
            },
            entries: [
              {
                id: "feed-1",
                title: "Feed ERP requirement",
                url: "https://feed-buyer.com/rfp/1",
                summary:
                  "Organization: Feed Buyer Ltd\nLocation: Noida, Uttar Pradesh\nClosing date: 2026-12-31\nFeed Buyer Ltd invites proposals for ERP implementation.",
                published: "2026-12-02",
                feedUrl: "https://feeds.example.test/requirements.xml",
              },
              {
                id: "feed-2",
                title: "Feed CRM requirement",
                url: "https://feed-buyer.com/rfp/2",
                summary: "Feed Buyer Ltd seeks a CRM proposal.",
                feedUrl: "https://feeds.example.test/requirements.xml",
              },
            ],
            warnings: ["Feed entries are untrusted. Review the original source."],
          }),
        });
      await page.route("**/api/v1/research/evidence/feed", feedHandler);
      try {
        await page.fill("#auto-feed-url", "https://feeds.example.test/requirements.xml");
        await page.click("#auto-feed-load");
        const entries = page.getByTestId("feed-entries");
        await entries.waitFor({ timeout: 30000 });
        assert.match(await entries.innerText(), /Feed ERP requirement/);
        assert.match(await entries.innerText(), /2 requirement entries/);
        await page
          .locator('[data-feed-entry="https://feed-buyer.com/rfp/1"]')
          .click();
        await page.getByTestId("auto-result").waitFor({ timeout: 40000 });
        assert.match(await page.getByTestId("auto-result").innerText(), /Feed Buyer Ltd/);
        await page.click("#auto-apply");
        assert.equal(await page.inputValue('input[name="company"]'), "Feed Buyer Ltd");
        assert.equal(await page.inputValue('input[name="url"]'), "https://feed-buyer.com/rfp/1");
        await shot("10c-authorized-feed-entry");
      } finally {
        await page.unroute("**/api/v1/research/evidence/feed", feedHandler);
      }
    });

    await step("CSV import writes a reviewed fictional record", async () => {
      await page.getByRole("button", { name: "Evidence", exact: true }).click();
      await page.locator("summary:has-text('Import reviewed CSV')").click();
      const csv =
        "company,industry,location,url,title,evidence,kind,explicit,published,deadline,withdrawn\n" +
        "CSV Buyer Ltd,Manufacturing & B2B,Pune,https://csv-buyer.example/rfp/1,ERP procurement notice,CSV Buyer Ltd requests an ERP quotation for its factory.,request,true,2026-12-02,2026-12-27,false\n";
      const file = path.join(FIXTURES, "reviewed.csv");
      fs.writeFileSync(file, csv);
      await page.locator('details input[type="file"][accept*="csv"]').setInputFiles(file);
      await page.locator("label:has-text('I verified each organization and source') input").check();
      await page.getByRole("button", { name: "Import reviewed records" }).click();
      await page.waitForTimeout(1500);
      await shot("11-csv-import");
    });

    await step("Add reviewed evidence keeps source authorization manual", async () => {
      await page.getByRole("button", { name: "Upload document" }).click();
      await page.setInputFiles("#auto-file", path.join(FIXTURES, "northstar-rfp.txt"));
      await page.locator("label:has-text('authorized to process this document') input").check();
      await page.click("#auto-extract");
      await page.getByTestId("auto-result").waitFor({ timeout: 40000 });
      await page.locator("label:has-text('Replace values I already entered') input").check();
      await page.click("#auto-apply");
      assert.equal(await page.locator("input[name=authorized]").isChecked(), false);
      // The fixture deliberately has no URL; supply a fictional source and
      // keep the source-verification checkbox manual.
      await page.fill('input[name="url"]', "https://northstar.example/rfp/1");
      await page.locator("input[name=authorized]").check();
      await page.getByRole("button", { name: "Add reviewed evidence" }).click();
      // A successful save resets the form; this avoids matching a stale toast.
      await page.waitForFunction(
        () => {
          const input = document.querySelector('#evidence-form input[name="company"]');
          return input instanceof HTMLInputElement && input.value === "";
        },
        undefined,
        { timeout: 30000 }
      );
      await page.waitForTimeout(500);
      await shot("12-evidence-added");
    });

    await step("Execute Evidence Search with the approved ICP and show qualification reasons", async () => {
      await page.getByRole("button", { name: "Search", exact: true }).click();
      const icpCheck = page.locator('#advanced-settings label:has-text("Manufacturing ERP Buyers") input[type="checkbox"]').first();
      if (!(await icpCheck.isChecked())) await icpCheck.check();
      await page.getByRole("button", { name: "Search reviewed sources" }).click();
      await page.getByText(/Last \d+ evidence searches/).waitFor({ timeout: 30000 });
      const results = await page.locator("text=Northstar Precision Works").count();
      assert.ok(results > 0, "expected Northstar evidence in results");
      const body = await page.locator("body").innerText();
      assert.match(body, /Verified buyer requirement/);
      assert.match(body, /Matched product "ERP Suite"/);
      assert.match(body, /Explicit buyer demand with closing date 2026-12-20/);
      assert.match(body, /85\/100/);
      await shot("13-qualification-results");
    });

    await step("Duplicate handling after accepting into CRM", async () => {
      const accept = page.getByRole("button", { name: "Accept into CRM" }).first();
      await accept.click();
      await page.getByRole("button", { name: "Continue", exact: true }).click({ timeout: 5000 }).catch(() => undefined);
      await page.getByText("Lead added for manual review", { exact: true }).waitFor({ timeout: 30000 });
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await page.getByRole("button", { name: "Search reviewed sources" }).click();
      await page.getByText(/Duplicates skipped/).waitFor({ timeout: 30000 });
      const body = await page.locator("body").innerText();
      assert.match(body, /Duplicates skipped/);
      assert.match(body, /Already in CRM or this search/);
      await shot("14-duplicate-handling");
    });

    await step("Cross-tenant ICP id is not usable by this workspace", async () => {
      assert.ok(otherIcp?.id, "other tenant ICP fixture missing");
      const response = await page.request.post(`${BASE}/api/v1/icps/${otherIcp.id}/preview`, { data: {} });
      assert.equal(response.status(), 404);
    });

    await step("Unauthenticated extraction is rejected", async () => {
      const anon = await browser.newContext();
      const response = await anon.request.post(`${BASE}/api/v1/research/evidence/extract`, {
        data: { text: requirement },
      });
      assert.equal(response.status(), 401);
      await anon.close();
    });

    fs.writeFileSync(
      RESULTS,
      JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS }, null, 2)
    );
    console.log(`\n${STEPS.filter((s) => s.status === "passed").length}/${STEPS.length} steps passed`);
    console.log("screenshots:", SHOTS);
  } catch (error) {
    await shot("99-failure");
    fs.writeFileSync(
      RESULTS,
      JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS }, null, 2)
    );
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
