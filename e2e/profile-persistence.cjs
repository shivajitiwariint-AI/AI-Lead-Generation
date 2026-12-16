// Evidence-profile persistence acceptance (isolated scratch TiDB only).
// Run: node e2e/profile-persistence.cjs  (server on UI_BASE, scratch DATABASE_URL)
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");
const { chromium } = require("@playwright/test");

const BASE = process.env.UI_BASE || "http://127.0.0.1:3100";
const SHOTS = path.join("docs", "profile-persistence");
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
  const openProfile = async () => {
    if (!(await page.locator("#advanced-settings[open]").count())) {
      await page.locator("#advanced-settings > summary").click();
    }
    await page.waitForSelector("text=Evidence search", { timeout: 30000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.waitForSelector('input[name="minimum"]', { timeout: 30000 });
  };
  try {
    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.fill("#email", "ui-owner@example.com");
    await page.fill("#password", "Test123!pass");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 });
    await page.goto(`${BASE}/research`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#smart-discovery", { timeout: 30000 });

    await step("Edit profile fields, save draft, hard refresh shows persisted draft values", async () => {
      await openProfile();
      const minimum = page.locator('input[name="minimum"]');
      await minimum.fill("43");
      const buyers = page.locator('input[name="buyers"]');
      const buyersNow = await buyers.inputValue();
      if (!buyersNow.includes("Hospitality")) await buyers.fill(`${buyersNow}, Hospitality`);
      const docBox = page.locator("label", { hasText: "Document AI" }).locator("input[type=checkbox]").first();
      if ((await docBox.count()) && !(await docBox.isChecked())) await docBox.check();
      await page.getByRole("button", { name: "Save draft" }).click();
      await page.getByText("Saved", { exact: true }).waitFor({ timeout: 30000 });
      await shot("01-draft-saved");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#smart-discovery", { timeout: 30000 });
      await openProfile();
      assert.equal(await page.locator('input[name="minimum"]').inputValue(), "43");
      assert.match(await page.locator('input[name="buyers"]').inputValue(), /Hospitality/);
      await shot("02-draft-persisted-after-refresh");
    });

    await step("Approve profile, hard refresh, Smart Discovery consumes approved threshold", async () => {
      await page.getByRole("button", { name: "Approve free-only profile" }).click();
      const confirmBtn = page.getByRole("button", { name: "Continue", exact: true });
      await confirmBtn.waitFor({ timeout: 15000 });
      await confirmBtn.click();
      await page.getByText("Saved", { exact: true }).waitFor({ timeout: 30000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("[data-testid=smart-context]", { timeout: 30000 });
      assert.match(await page.locator("[data-testid=smart-context]").innerText(), /qualification threshold 43\/100/);
      assert.match(await page.locator("[data-testid=overture-source-status]").innerText(), /Overture Places: ready/);
      await shot("03-approved-threshold-in-smart");
    });

    fs.writeFileSync(
      path.join("docs", "PROFILE_PERSISTENCE_BROWSER_RESULTS.json"),
      JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), steps: STEPS }, null, 2)
    );
    console.log(`\n${STEPS.filter((s) => s.status === "passed").length}/${STEPS.length} steps passed`);
  } catch (error) {
    await shot("99-failure").catch(() => undefined);
    fs.writeFileSync(
      path.join("docs", "PROFILE_PERSISTENCE_BROWSER_RESULTS.json"),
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
