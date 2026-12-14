// Isolated browser exercise. No external requests or credentials.
const {chromium}=require("playwright");
const {buildSync}=require("esbuild");
const assert=require("node:assert/strict");
const make=(contents,platform)=>buildSync({stdin:{contents,resolveDir:process.cwd(),loader:"tsx"},
  define:{"process.env.NODE_ENV":'"production"'},platform,bundle:true,jsx:"automatic",write:false}).outputFiles[0].text;
const js=make(`
 import {createRoot} from "react-dom/client";
 import {DiscoveryWorkbench} from "./components/discovery-workbench";
 import Admin from "./app/(app)/admin/industries/page";
 const Page=location.pathname==="/admin"?Admin:DiscoveryWorkbench;
 createRoot(document.getElementById("root")).render(<Page/>);
`,"browser");
const mod={};
new Function("module","exports","require",make(`
 export * from "./lib/ai/discovery-strategy";
 export * from "./lib/ai/evidence-search";
 export * from "./lib/ai/discovery-import";
`,"node"))(mod,mod,require);
const {industryDefaults,profileInput,searchInput,templateSchema,parseEvidenceCSV,searchEvidence,csvHeaders}=mod.exports;
const templates=industryDefaults();
let error;
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
 const page=await browser.newPage();
 page.setDefaultTimeout(6000);
 page.on("pageerror",e=>error=e);
 page.on("dialog",d=>d.accept());
 const data={scope:"one",industry:"softwareit",owner:true,offers:["ERP","Stock"],templates,feedback:{},count:0,campaigns:[],plans:[],runs:[]};
 let records=[];
 await page.route("**/*",async r=>{
   const req=r.request(), url=new URL(req.url());
   if(url.origin!=="http://discovery.test")return r.abort();
   if(req.isNavigationRequest())return r.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/app.js"></script>'});
   if(url.pathname==="/app.js")return r.fulfill({contentType:"text/javascript",body:js});
   try{
     if(url.pathname.endsWith("/industries")){
       if(req.method()==="PUT"){
         const t=templateSchema.parse(req.postDataJSON());
         templates[templates.findIndex(item=>item.industry===t.industry)]={...t,version:t.version+1};
       }
       return r.fulfill({json:templates});
     }
     assert.equal(url.pathname,"/api/v1/research/discovery");
     if(req.method()==="GET")return r.fulfill({json:data});
     const body=req.postDataJSON();
     assert.equal(body.scope,data.scope);
     assert.equal(body.version,data.profile?.version);
     if(body.action==="approve"){
       const profile=profileInput.parse(body.profile);
       assert.deepEqual(profile.products,["ERP"]);
       assert.equal(profile.scheduled,false);
       data.profile={...profile,template:templates[0],version:"v1",offers:[{name:"ERP",offerType:"product"}]};
     } else if(body.action==="csv"){
       assert.equal(body.confirm,true);
       records=parseEvidenceCSV(body.csv).map((row,i)=>({row,id:String(i)}));data.count=records.length;
     } else if(body.action==="search"){
       const result=searchEvidence(data.profile,searchInput.parse(body.search),records,[]);
       data.runs=[{id:"run",results:result.matches,criteria:{diagnostics:result.diagnostics},status:result.status,foundCount:records.length,createdCount:0}];
     }else throw Error("Unexpected action");
     return r.fulfill({json:{ok:true}});
   }catch(e){error=e;return r.fulfill({status:500,json:{}});}
 });
 const button=name=>page.getByRole("button",{name,exact:true});
 await page.goto("http://discovery.test/");
 await page.getByLabel("ERP",{exact:true}).check();
 await page.locator('[name=buyers]').fill("Retail");
 await page.locator('[name=locations]').fill("Delhi");
 await button("Approve free-only profile").click();
 await page.locator("summary").filter({hasText:"Import reviewed CSV"}).click();
 await page.locator('[type=file]').setInputFiles({name:"test.csv",mimeType:"text/csv",buffer:Buffer.from(csvHeaders+"\nBrowser Fixture,Retail,Delhi,https://example.org/rfp,ERP,ERP implementation partner required,rfp,true,,,false")});
 await page.getByLabel(/verified each/).check();
 await button("Import reviewed records").click();
 await page.getByText(/1 reviewed sources/).waitFor();
 await page.reload();
 await button("Search reviewed sources").click();
 await page.getByText(/Browser Fixture/).waitFor();
 assert.equal(data.runs[0].createdCount,0);
 await page.goto("http://discovery.test/admin");
 await page.getByRole("button",{name:/Real Estate/}).click();
 await page.getByLabel("Name",{exact:true}).fill("Property market");
 await button("Save new version").click();
 await page.getByRole("button",{name:/Property market.*v2/}).waitFor();
 assert.equal(templates[0].name,"Software & IT");
 assert.equal(templates[1].version,2);
 if(error) throw error;
 console.log("PASS: approval, CSV, reload, search without acceptance, isolated industry save");
 } catch(e){throw error??e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
