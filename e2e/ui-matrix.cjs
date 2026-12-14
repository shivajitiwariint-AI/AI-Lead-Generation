// Reusable authenticated UI verification matrix (isolated scratch database).
// Usage:
//   node e2e/ui-matrix.cjs
//   $env:UI_VIEWPORTS="1366x768,390x844"; node e2e/ui-matrix.cjs
// Results are appended to docs/UI_VERIFICATION_MATRIX.json (per route+viewport).
const fs = require("fs");
const path = require("path");
const { chromium } = require("@playwright/test");

const BASE = process.env.UI_BASE || "http://localhost:3002";
const LOGIN = { email: "ui-owner@example.com", password: "Test123!pass" };
const MATRIX = path.join("docs", "UI_VERIFICATION_MATRIX.json");

const DEFAULT_ROUTES = [
  "/dashboard", "/leads", "/campaigns", "/pipeline", "/revenue", "/icps",
  "/follow-ups", "/research", "/emails", "/emails/replies", "/activity",
  "/knowledge-base", "/scoring-profiles", "/company", "/team", "/reports",
  "/integrations", "/settings", "/settings/subscription", "/ai-assignments",
  "/ai-usage", "/ai-providers",
];
const ROUTES = process.env.UI_ROUTES ? process.env.UI_ROUTES.split(",") : DEFAULT_ROUTES;
const VIEWPORTS = (process.env.UI_VIEWPORTS || "1366x768").split(",").map((value) => {
  const [width, height] = value.split("x").map(Number);
  return { value, width, height };
});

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

function readMatrix() {
  try {
    return JSON.parse(fs.readFileSync(MATRIX, "utf8"));
  } catch {
    return { generatedAt: null, results: [] };
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: installedChromium() });
  const results = [];
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();

    await page.goto(`${BASE}/auth/signin`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#email");
    await page.waitForTimeout(800);
    await page.fill("#email", LOGIN.email);
    await page.fill("#password", LOGIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.includes("/auth/signin"), { timeout: 30000 }).catch(() => {});

    for (const route of ROUTES) {
      const pageErrors = [];
      const onError = (error) => pageErrors.push(String(error).slice(0, 180));
      page.on("pageerror", onError);
      const response = await page
        .goto(BASE + route, { waitUntil: "domcontentloaded" })
        .catch(() => null);
      await page.waitForTimeout(1200);
      const info = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll("label"));
        return {
          url: location.pathname,
          h1: document.querySelector("h1")?.textContent?.trim().slice(0, 80) ?? null,
          labels: labels.length,
          emptyLabels: labels.filter(
            (label) => !(label.textContent || "").trim() || label.getBoundingClientRect().height === 0
          ).length,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
          bodyText: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 160),
        };
      });
      page.off("pageerror", onError);
      results.push({
        route,
        viewport: viewport.value,
        theme: "dark",
        status: response ? response.status() : null,
        ...info,
        pageErrors,
      });
    }
    await context.close();
  }
  await browser.close();

  const existing = readMatrix();
  const kept = (existing.results || []).filter(
    (row) => !results.some((next) => next.route === row.route && next.viewport === row.viewport)
  );
  const all = [...kept, ...results];
  fs.writeFileSync(
    MATRIX,
    JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, results: all }, null, 2)
  );

  for (const row of results) {
    console.log(
      `${row.viewport} ${row.route} -> ${row.status} h1=${JSON.stringify(row.h1)} labels=${row.labels} emptyLabels=${row.emptyLabels} overflow=${row.overflowX} errors=${row.pageErrors.length}`
    );
  }
  console.log(
    `summary: ${results.filter((r) => r.status === 200).length}/${results.length} pages 200 · ${results.filter((r) => r.overflowX).length} horizontal-overflow · ${results.filter((r) => r.pageErrors.length).length} with page errors`
  );
})().catch((error) => {
  console.error("UI MATRIX FAILED:", String(error.message).slice(0, 300));
  process.exit(1);
});
