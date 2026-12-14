// Offline replay of the 14 December 2026 public-document review. No DB, network or sends.
const { buildSync } = require("esbuild");
const assert = require("node:assert/strict");
const bundle = buildSync({stdin:{contents:`
 export * from "./lib/ai/discovery-strategy";
 export * from "./lib/ai/evidence-search";
`,resolveDir:process.cwd()},platform:"node",format:"cjs",bundle:true,write:false});
const out={};
new Function("exports","module","require",bundle.outputFiles[0].text)(out,out,require);
const { industryDefaults,searchInput,evidenceInput,searchEvidence }=out.exports;
const template=industryDefaults().find(t=>t.industry==="softwareit");
const otherOffers=["Custom web applications","ERP","CRM","Inventory management","Document processing","AI workflows"];
const profile={version:"owner-review-2026-12-14",template,industry:template.industry,approvedBy:"",
  products:["Custom software development",...otherOffers],offers:[{name:"Custom software development",offerType:"service",
    keywords:["software development","application development"]},...otherOffers.map(name=>({name,offerType:"service"}))],buyers:["Distribution","Retail","Manufacturing"],
  keywords:["application development","software development"],locations:["New Delhi","Noida","Greater Noida","Ghaziabad","Gurugram","Delhi"],exclude:[]};
const base={industry:"Transport infrastructure",location:"New Delhi",company:"Indian Highways Management Company Limited",
  kind:"rfp",explicit:true,authorized:true};
const records=[
 { ...base, title:"Unified tolling application",published:"2026-10-29",deadline:"2026-12-17",
   url:"https://ihmcl.co.in/wp-content/uploads/2026/10/Final-RFP-UTA_merged.pdf",
   evidence:"Tolling software development, deployment, handover and ongoing operation are included in the procurement.",
   eligibility:"PQ 2 turnover and other conditions require review" },
 { ...base,title:"Unified ATMS software",deadline:"2026-12-21",withdrawn:true,
   url:"https://ihmcl.co.in/wp-content/uploads/2026/12/2026_-NHAI_287325_1.pdf",
   evidence:"An official annulment supersedes the advertised software development closing date." },
 { ...base,company:"Ministry of Development of North Eastern Region",title:"Bilingual chatbot",deadline:"2026-12-10",
   url:"https://www.mdoner.gov.in/static/uploads/2026/11/183059f76cf9ee4ae9bc5de216e58482.pdf",
   evidence:"Bilingual chatbot implementation. The official closing date passed and no later official date was verified." },
].map((r,i)=>({id:String(i),row:evidenceInput.parse(r)}));
for (const mode of ["business","requirement","product","rfp"]) {
  const search=searchInput.parse({mode,products:profile.products,location:"",buyer:"",keywords:[],exclude:[],limit:5,minimum:35});
  const result=searchEvidence(profile,search,records,[],new Date("2026-12-13T22:57:54Z"));
  assert.equal(result.matches.length,1);
  assert.equal(result.matches[0].id,"0");
  assert.equal(result.matches[0].contactEligible,false);
  assert.equal(result.diagnostics.costINR,0);
  console.log(mode,result.matches[0].score,result.matches[0].breakdown,result.diagnostics.rejected);
}
