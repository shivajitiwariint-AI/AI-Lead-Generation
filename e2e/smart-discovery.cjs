// Authenticated Smart Discovery acceptance (isolated scratch TiDB only).
// Run: node e2e/smart-discovery.cjs
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");
const { chromium } = require("@playwright/test");

const BASE = process.env.UI_BASE || "http://127.0.0.1:3002";
const LOGIN = { email: "ui-owner@example.com", password: "Test123!pass" };
const SHOTS = path.join("docs", "smart-discovery");
const RESULTS = path.join("docs", "SMART_DISCOVERY_BROWSER_RESULTS.json");
const FEED_URL = "https://feeds.acme-requirements.com/requirements.xml";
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

// Untrusted feed content: relevant, unrelated hardware, negative keyword,
// expired, inferred listing (no demand) and a duplicate of the first entry.
const FIXTURE_ENTRIES = [
  {
    id: "e1",
    title: "ERP implementation RFP",
    url: "https://northstar.acme-requirements.com/rfp/1",
    summary:
      "Organization: Northstar Precision Works Pvt Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nNorthstar invites proposals for ERP implementation.\nClosing date: 2026-12-31",
    published: "2026-12-01",
  },
  {
    // Production-like: the buyer is only named in prose inside the title and
    // description, with no labelled organization field.
    id: "e2",
    title: "Supply of Desktop Computers, Printers and CCTV Cameras - Health and Family Welfare Department Kerala",
    url: "https://health-kerala.acme-requirements.com/tender/2",
    summary:
      "Health and Family Welfare Department Kerala invites tenders for supply of desktop computers, printers and CCTV cameras.\nLocation: Noida\nIndustry: Manufacturing & B2B",
  },
  {
    id: "e3",
    title: "ERP support role",
    url: "https://noida-traders.acme-requirements.com/rfp/3",
    summary:
      "Organization: Noida Traders\nLocation: Noida\nIndustry: Manufacturing & B2B\nERP requirement.\nClosing date: 2026-12-31\nThis is a job vacancy.",
  },
  {
    id: "e4",
    title: "Old ERP tender",
    url: "https://legacy-buyer.acme-requirements.com/rfp/4",
    summary:
      "Organization: Legacy Buyer Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nLegacy Buyer invites proposals for ERP.\nClosing date: 2020-01-01",
  },
  {
    id: "e5",
    title: "ERP Suite available",
    url: "https://noida-trading.acme-requirements.com/catalogue/5",
    summary:
      "Organization: Noida Trading Co\nLocation: Noida\nIndustry: Manufacturing & B2B\nERP Suite for sale.\nContact: sales@example.com",
  },
  {
    id: "e6",
    title: "ERP implementation RFP (mirror)",
    url: "https://northstar.acme-requirements.com/rfp/1b",
    summary:
      "Organization: Northstar Precision Works Pvt Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nNorthstar invites proposals for ERP implementation.\nClosing date: 2026-12-31",
  },
  {
    // No organization anywhere in the source: must stay a distinct reason.
    id: "e7",
    title: "General announcement",
    url: "https://unnamed.acme-requirements.com/notice/7",
    summary:
      "ERP requirement from an unnamed buyer.\nLocation: Noida\nIndustry: Manufacturing & B2B\nInvites proposals.\nClosing date: 2026-12-31",
  },
];

(async () => {
  const browser = await chromium.launch({ executablePath: installedChromium() });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const shot = async (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  const stat = async (key) =>
    (await page.locator(`[data-stat="${key}"] p`).first().innerText()).trim();
  const confirm = async () => {
    const button = page.getByRole("button", { name: "Continue", exact: true });
    await button.waitFor({ timeout: 15000 }).catch(() => undefined);
    await button.click({ timeout: 5000 }).catch(() => undefined);
  };
  try {
    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.fill("#email", LOGIN.email);
    await page.fill("#password", LOGIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 });
    await page.goto(`${BASE}/research`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#smart-discovery", { timeout: 30000 });

    await step("Smart Discovery is the default experience and Advanced settings starts collapsed", async () => {
      assert.equal(await page.locator("#advanced-settings[open]").count(), 0);
      await page.waitForSelector("#smart-find");
      await shot("01-smart-default");
    });

    await step("Approve the free-only discovery profile in Advanced settings", async () => {
      await page.locator("#advanced-settings > summary").click();
      await page.waitForSelector("text=Evidence search", { timeout: 30000 });
      await page.getByRole("button", { name: "Profile", exact: true }).click();
      if (await page.getByRole("button", { name: "Approve free-only profile" }).count()) {
        await page.getByLabel("Seller industry").selectOption("softwareit");
        await page.locator('label:has-text("ERP Suite") input[type="checkbox"]').first().check();
        await page.getByLabel("Target industries").fill("Manufacturing & B2B");
        await page.locator('input[name="locations"]').fill("Noida");
        await page.getByRole("button", { name: "Approve free-only profile" }).click();
        await confirm();
      }
      await page.waitForSelector("[data-testid=smart-context]", { timeout: 30000 });
      await page.locator("#advanced-settings > summary").click();
      await shot("02-profile-approved");
    });

    await step("Approved ICP is selectable, unapproved ICP is unavailable, location defaults", async () => {
      const card = page.locator("#smart-discovery");
      await card.locator("label", { hasText: "Manufacturing ERP Buyers" }).locator("input").check();
      const draft = card.locator("label", { hasText: "Document-Intensive Finance Teams" }).locator("input");
      assert.equal(await draft.isDisabled(), true);
      await page.waitForFunction(
        () => document.querySelector("#smart-location")?.value === "Noida",
        undefined,
        { timeout: 10000 }
      );
      await shot("03-icp-selected");
    });

    await step("Save an authorized feed and reuse it without pasting the URL again", async () => {
      await page.locator("[data-testid=smart-sources] summary").click();
      await page.fill("#smart-feed-url", FEED_URL);
      await page.locator("label:has-text('authorized to retrieve this feed') input").check();
      await page.click("#smart-feed-save");
      await page
        .locator("[data-testid=smart-sources]", { hasText: FEED_URL })
        .waitFor({ timeout: 30000 });
      assert.equal(await page.locator("#smart-feed-url").inputValue(), "");
      await shot("04-feed-saved");
    });

    await step("Find Customers filters irrelevant entries and ranks relevant ones", async () => {
      await page.route("**/api/v1/research/evidence/feed", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            feed: {
              finalUrl: FEED_URL,
              contentType: "application/rss+xml",
              bytes: 2000,
              format: "rss",
              count: FIXTURE_ENTRIES.length,
              skipped: 0,
            },
            entries: FIXTURE_ENTRIES.map((entry) => ({ ...entry, feedUrl: FEED_URL })),
            warnings: [],
          }),
        })
      );
      await page.click("#smart-find");
      await page.waitForSelector("[data-testid=smart-dashboard]", { timeout: 90000 });
      assert.equal(await stat("total-scanned"), "7");
      assert.equal(await stat("relevant"), "2");
      assert.equal(await stat("rejected"), "4");
      assert.equal(await stat("duplicates"), "1");
      assert.equal(await stat("pending-review"), "2");
      assert.equal(await stat("approved-qualified"), "0");
      assert.equal(
        await page.locator('[data-company="Northstar Precision Works Pvt Ltd"][data-classification="explicit_active"]').count(),
        1
      );
      assert.equal(
        await page.locator('[data-company="Noida Trading Co"][data-classification="inferred"]').count(),
        1
      );
      await shot("05-smart-results");
    });

    await step("Rejected entries stay available with their reasons", async () => {
      const details = page.locator("[data-testid=smart-rejected]");
      await details.locator("summary").click();
      const text = await details.innerText();
      assert.match(text, /Health and Family Welfare Department/);
      assert.match(text, /keyword/);
      assert.match(text, /Legacy Buyer Ltd/);
      assert.match(text, /expired/);
      assert.match(text, /Noida Traders/);
      assert.match(text, /excluded keyword/);
      // The anonymous entry is the only one reported as missing organization.
      assert.match(text, /General announcement/);
      assert.match(text, /missing organization/);
      await shot("06-rejected-reasons");
    });

    await step("Review and approve evidence - approval is never automatic", async () => {
      const card = page.locator('[data-company="Northstar Precision Works Pvt Ltd"]');
      await card.getByRole("button", { name: "Review requirement" }).click();
      await page.waitForSelector("#smart-review");
      await page.locator("#smart-review input[name=authorized]").check();
      await page.click("#smart-approve");
      await page.waitForFunction(
        () => document.querySelector('[data-stat="pending-review"] p')?.textContent?.trim() === "1",
        undefined,
        { timeout: 30000 }
      );
      assert.match(
        await page.locator('[data-company="Northstar Precision Works Pvt Ltd"]').innerText(),
        /Evidence approved/
      );
      assert.equal(await stat("approved-qualified"), "1");
      await shot("07-evidence-approved");
    });

    await step("Reject an inferred listing", async () => {
      const card = page.locator('[data-company="Noida Trading Co"]');
      await card.getByRole("button", { name: "Reject" }).click();
      await confirm();
      await page.waitForFunction(
        () => document.querySelector('[data-stat="pending-review"] p')?.textContent?.trim() === "0",
        undefined,
        { timeout: 30000 }
      );
      const reviewed = page.locator("[data-testid=smart-rejected-reviewed]");
      await reviewed.locator("summary").click();
      assert.match(await reviewed.innerText(), /Noida Trading Co/);
      await shot("08-listing-rejected");
    });

    await step("Approved evidence can be added to the lead workflow", async () => {
      const card = page.locator('[data-company="Northstar Precision Works Pvt Ltd"]');
      await card.getByRole("button", { name: "Add to lead workflow" }).click();
      await confirm();
      await page.getByText("Lead added for manual review", { exact: true }).waitFor({ timeout: 30000 });
      await shot("09-accepted-into-crm");
    });

    await step("International search pulls official TED notices into the main workflow", async () => {
      const tedHandler = async (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            total: 1,
            query: 'FT ~ ("ERP")',
            notices: [
              {
                id: "999999-2026",
                title: "ERP implementation and inventory management services",
                buyer: "Nordic Manufacturing AB",
                buyerCountry: "SWE",
                published: "2026-12-10",
                deadline: "2027-01-15",
                cpvCodes: ["72212424"],
                noticeType: "cn-standard",
                category: "active_notice",
                url: "https://ted.europa.eu/en/notice/999999-2026",
              },
            ],
            source: { key: "ted", name: "TED - EU procurement notices" },
          }),
        });
      await page.route("**/api/v1/research/ted", tedHandler);
      try {
        await page.selectOption("#smart-market", "international");
        await page.click("#smart-find");
        await page.waitForFunction(
          () => document.body.innerText.includes("Nordic Manufacturing AB"),
          undefined,
          { timeout: 120000 }
        );
        assert.ok(Number(await stat("total-scanned")) >= 8);
        const rejectedText = await page.locator("[data-testid=smart-rejected]").innerText();
        assert.match(rejectedText, /Nordic Manufacturing AB/);
        assert.match(rejectedText, /Buyer industry is not stated in the source/);
        await shot("12b-international-ted-workflow");
      } finally {
        await page.unroute("**/api/v1/research/ted", tedHandler);
      }
    });

    await step("Advanced settings keep the full workbench accessible", async () => {
      if (!(await page.locator("#advanced-settings[open]").count())) {
        await page.locator("#advanced-settings > summary").click();
      }
      await page.waitForSelector("text=Evidence search", { timeout: 30000 });
      for (const tab of ["Profile", "Evidence", "Search", "Results"]) {
        assert.equal(await page.getByRole("button", { name: tab, exact: true }).count(), 1);
      }
      await page.getByRole("button", { name: "Evidence", exact: true }).click();
      await page.waitForSelector("#auto-text");
      await shot("10-advanced-settings");
    });

    await step("Feed authorization is revocable", async () => {
      const sources = page.locator("[data-testid=smart-sources]");
      if (!(await page.locator("[data-testid=smart-sources][open]").count())) {
        await sources.locator("summary").click();
      }
      await sources.getByRole("button", { name: "Revoke" }).click();
      await confirm();
      await page.waitForFunction(
        (url) => !document.querySelector("[data-testid=smart-sources]")?.textContent?.includes(url),
        FEED_URL,
        { timeout: 30000 }
      );
      await shot("11-feed-revoked");
    });

    await step("AI Business Setup suggests missing context and applies it for review", async () => {
      await page.goto(`${BASE}/company`, { waitUntil: "domcontentloaded" });
      await page.getByText("Business context completeness").waitFor({ timeout: 30000 });
      await page.getByRole("button", { name: /AI Business Setup/ }).click();
      const apply = page.getByRole("button", { name: "Apply selected to form" });
      await apply.waitFor({ timeout: 30000 });
      await apply.click();
      await page.getByText(/Applied to the form/).waitFor({ timeout: 10000 });
      const locations = page.locator('input[placeholder="India, UAE, UK"]');
      assert.match(await locations.inputValue(), /Noida/);
      const segments = page.locator('input[placeholder="SMEs, Enterprise, Agencies"]');
      assert.match(await segments.inputValue(), /Manufacturing/i);
      await shot("12-business-setup-suggestions");
    });

    fs.writeFileSync(
      RESULTS,
      JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS }, null, 2)
    );
    console.log(`\n${STEPS.filter((s) => s.status === "passed").length}/${STEPS.length} steps passed`);
    console.log("screenshots:", SHOTS);
  } catch (error) {
    await shot("99-failure").catch(() => undefined);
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
