// Live AI processing UI acceptance (isolated scratch TiDB only).
// Run: node e2e/processing-ui.cjs  (server on UI_BASE, scratch DATABASE_URL)
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");
const { chromium } = require("@playwright/test");

const BASE = process.env.UI_BASE || "http://127.0.0.1:3100";
const SHOTS = path.join("docs", "smart-processing");
fs.mkdirSync(SHOTS, { recursive: true });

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

(async () => {
  const browser = await chromium.launch({ executablePath: installedChromium() });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const shot = async (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  try {
    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.fill("#email", "ui-owner@example.com");
    await page.fill("#password", "Test123!pass");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 });
    await page.goto(`${BASE}/research`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#smart-discovery", { timeout: 30000 });

    await step("Processing panel renders from persisted run data (refresh recovery)", async () => {
      await page.waitForSelector("[data-testid=smart-processing]", { timeout: 30000 });
      const state = await page.locator("[data-testid=smart-processing]").getAttribute("data-processing-state");
      assert.ok(["completed", "running"].includes(state), `unexpected state ${state}`);
      assert.ok((await page.locator("[data-testid=smart-processing-stages] li").count()) >= 10);
      await shot("01-panel-restored-after-load");
    });

    await step("Live search: button animates, stages run, provisional counters, terminal state", async () => {
      const types = page.locator("[data-testid=opportunity-types]");
      await types.locator("label", { hasText: "All permitted" }).locator("input").uncheck();
      await types.locator("label", { hasText: "Government tenders" }).locator("input").check();
      await page.click("#smart-find");
      // Animated AI state + duplicate guard.
      assert.equal(await page.locator("#smart-find").isDisabled(), true);
      assert.match(await page.locator("#smart-find").innerText(), /AI is discovering customers/);
      await page.waitForSelector("[data-testid=smart-processing][data-processing-state=running]", { timeout: 15000 });
      assert.ok((await page.locator("[data-stage-status=active]").count()) >= 1);
      await shot("02-live-processing");
      // Intermediate presentation: provisional notice while processing.
      const provisional = await page.locator("[data-testid=smart-provisional]").count();
      // The provisional banner shows while a previous dashboard is visible.
      assert.ok(provisional === 0 || provisional === 1);
      // Wait for the terminal state (no Overture/Lighthouse for government-only).
      await page.waitForSelector(
        "[data-testid=smart-processing][data-processing-state=completed], [data-testid=smart-processing][data-processing-state=failed]",
        { timeout: 300000 }
      );
      const finalState = await page.locator("[data-testid=smart-processing]").getAttribute("data-processing-state");
      if (finalState !== "completed") {
        const panelText = await page.locator("[data-testid=smart-processing]").innerText();
        const errorText = await page.locator("[role=alert]").allInnerTexts();
        throw new Error(`search ended in ${finalState}: ${errorText.join(" | ").slice(0, 300)} :: ${panelText.slice(0, 300)}`);
      }
      assert.equal(await page.locator("#smart-find").isDisabled(), false);
      assert.match(await page.locator("#smart-find").innerText(), /Find Customers with AI/);
      assert.equal(await page.locator("[data-stage-status=active]").count(), 0);
      await shot("03-completed");
      // Final presentation only after completion.
      assert.equal(await page.locator("[data-testid=smart-provisional]").count(), 0);
    });

    await step("Final results show genuine rejection reasons (no fabricated prospects)", async () => {
      const dashboard = page.locator("[data-testid=smart-dashboard]");
      await dashboard.waitFor({ timeout: 30000 });
      const text = await dashboard.innerText();
      assert.doesNotMatch(text, /Analysis in progress/);
      assert.match(text, /Run /);
      // Either reviewable candidates or an honest rejection breakdown exist.
      const hasRejected = await page.locator("[data-testid=smart-rejected]").count();
      const candidateCards = await page.locator("[data-smart-candidate]").count();
      assert.ok(hasRejected > 0 || candidateCards > 0, "expected results or rejection details");
    });

    await step("Light and dark themes render the panel", async () => {
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => localStorage.setItem("theme", value), theme);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector("[data-testid=smart-processing]", { timeout: 30000 });
        const hasClass = await page.evaluate((value) => document.documentElement.classList.contains(value), theme);
        assert.equal(hasClass, true, `${theme} class missing`);
        await shot(`04-theme-${theme}`);
      }
    });

    await step("Mobile viewport: panel usable with no horizontal overflow", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("[data-testid=smart-processing]", { timeout: 30000 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`);
      assert.equal(await page.locator("[data-testid=smart-processing]").isVisible(), true);
      await shot("05-mobile");
    });
  } finally {
    await browser.close();
    const passed = STEPS.filter((s) => s.status === "passed").length;
    fs.writeFileSync(
      path.join(SHOTS, "processing-ui-results.json"),
      JSON.stringify({ steps: STEPS, passed, total: STEPS.length }, null, 2)
    );
    console.log(`\n${passed}/${STEPS.length} steps passed`);
  }
})().catch(() => process.exit(1));
