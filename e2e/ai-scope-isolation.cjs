// Run with node e2e/ai-scope-isolation.cjs. Every request goes to a local fixture.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { buildSync } = require("esbuild");
const modules = ["chatbot", "lead_extraction", "lead_qualification", "company_research",
  "complex_analysis", "email_drafting", "conversation_summary", "embeddings"];
const scopes = ["platform", "one", "two"].map(id => ({ id, slug:id, name:id === "platform" ? "Global" : "Demo "+id }));
const companies = scopes.slice(1);
const providers = ["alpha", "beta"].map(id => ({ id, providerKey:id, enabled:true, displayName:id, modelCount:2 }));
const models = ["Red", "Blue", "Green", "Yellow", "EmbedRed", "EmbedGreen", "EmbedYellow", "EmbedBlue"].map((id,i) => ({
  id, provider:providers[i % 2], modelKey:id, displayName:id, enabled:true,
}));
const rows = modules.map(moduleKey => ({ tenantId:"platform", moduleKey, modelId:moduleKey==="embeddings"?"EmbedRed":"Red", fallbackModelId:moduleKey==="embeddings"?null:"Blue" }));
const saves = [], keys = [], unexpected = [];
const bundle = buildSync({
  stdin: { contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import Assignments from "./app/(app)/ai-assignments/page";
    import Keys from "./app/(app)/admin/ai-credentials/page";
    const Page = location.pathname === "/keys" ? Keys : Assignments;
    createRoot(document.getElementById("app")).render(<Page />);
  `, loader:"tsx", resolveDir:process.cwd() },
  define:{ "process.env.NODE_ENV":'"production"' }, jsx:"automatic", bundle:true, write:false,
}).outputFiles[0].text;

(async () => {
  const browser = await chromium.launch({channel:"chrome",headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => unexpected.push(error.message));
    page.on("dialog", dialog => dialog.accept());
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      if (url.origin !== "http://assignment.test") return route.abort();
      if (request.isNavigationRequest()) return route.fulfill({ contentType:"text/html",body:'<div id="app"></div><script src="/client.js"></script>' });
      if (path === "/client.js") return route.fulfill({ contentType:"text/javascript",body:bundle });
      const json = value => route.fulfill({json:value});
      if (path.endsWith("/companies")) return json({data:companies});
      if (path.endsWith("/settings")) return json({aiEnabled:true});
      if (path.endsWith("/models")) return json(models);
      if (path.endsWith("/credentials")) {
        if (request.method() === "POST") {
          const {tenantId,providerId}=request.postDataJSON();
          keys.push([tenantId,providerId]);
          return json({ok:true});
        }
        return json({scopes,providers,statuses:[]});
      }
      if (path.endsWith("/assignments")) {
        if (request.method() === "GET") return json(rows);
        const payload = request.postDataJSON();
        if (request.method() === "DELETE") {
          const i = rows.findIndex(x => x.tenantId === payload.tenantId && x.moduleKey === payload.moduleKey);
          if (i>=0) rows.splice(i,1);
          return json({count:1});
        }
        saves.push(payload);
        for (const change of payload.assignments) {
          const item = {...change,tenantId:change.tenantId??"platform"};
          const row = rows.find(r => r.tenantId === item.tenantId && r.moduleKey === item.moduleKey);
          if (row) Object.assign(row,item); else rows.push(item);
        }
        return json(payload.assignments);
      }
      unexpected.push(path);
      return route.abort();
    });
    const card = key => page.locator('[data-module="'+key+'"]');
    const button = (root,name) => root.getByRole("button",{name,exact:true});
    const select = async (trigger, label) => {
      await trigger.click();
      await page.getByRole("option",{name:new RegExp("^"+label)}).click();
    };
    const ready = () => button(card("chatbot"),"Configure").waitFor();
    await page.goto("http://assignment.test/assignments");
    await ready();
    for (const scope of scopes) {
      if(scope.id !== "platform") {
        await select(page.getByRole("combobox").first(),scope.name);
        await card("chatbot").getByText("Inherited from global").waitFor();
      }
      for (const [i, key] of modules.entries()) {
        const before = structuredClone(rows);
        const selected = (key==="embeddings"?"Embed":"") + (scope.id==="platform" ? "Green" : scope.id==="one" ? "Yellow" : "Blue");
        const fallback = i%2 && key!=="embeddings" ? "Red" : null;
        const c = card(key);
        await button(c,"Configure").click();
        const triggers = c.getByRole("combobox");
        if (key!=="embeddings" && await triggers.nth(1).innerText() !== "No fallback") await select(triggers.nth(1),"No fallback");
        await select(triggers.first(),selected);
        if (fallback) await select(triggers.nth(1),fallback);
        await button(c, i%2 ? "Save" : "Save Assignment").click();
        await button(c,"Configure").waitFor();
        assert.deepEqual(saves.at(-1),{assignments:[{
          moduleKey:key, modelId:selected, fallbackModelId:fallback, tenantId:scope.id==="platform"?null:scope.id,
        }]});
        const untouched = r => r.tenantId !== scope.id || r.moduleKey !== key;
        assert.deepEqual(rows.filter(untouched),before.filter(untouched));
        await page.reload();
        await ready();
        await c.getByText(new RegExp("^"+selected+" \\(")).waitFor();
        if (scope.id!=="platform" && i===0) await card(modules[1]).getByText("Inherited from global").waitFor();
      }
      console.log(scope.id, "8 single saves and reloads passed");
    }
    await button(card("chatbot"),"Configure").click();
    await button(card("chatbot"),"Use global default").click();
    await card("chatbot").getByText("Inherited from global").waitFor();
    assert.equal(rows.length,23);
    await button(card("chatbot"),"Configure").click();
    await select(page.getByRole("combobox").first(),"Demo one");
    await card("chatbot").getByText("Override · Demo one").waitFor();
    assert.equal(await page.getByRole("combobox").count(),1);
    await page.goto("http://assignment.test/keys");
    const input = page.locator('input[type=password]').first();
    await input.fill("fixture");
    await page.selectOption("#scope","one");
    assert.equal(await input.inputValue(),"");
    await input.fill("fixture");
    await button(page,"Save key").first().click();
    await page.selectOption("#scope","two");
    await page.locator('input[type=password]').last().fill("fixture");
    await button(page,"Save key").last().click();
    await page.selectOption("#scope","platform");
    await input.fill("fixture");
    await button(page,"Save key").first().click();
    await page.waitForFunction(()=>!document.querySelector("#scope").disabled);
    assert.deepEqual(keys,[["one","alpha"],["two","beta"],[null,"alpha"]]);
    assert.deepEqual(unexpected,[]);
    console.log("Scoped reset, editor switch and three credential saves passed");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
