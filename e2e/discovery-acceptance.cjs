// Local Windows integration suite. Pass only the name of an isolated .next/cache build.
// No application .env files, production DB, third-party APIs or public SMTP are used.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn,execFileSync}=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=process.cwd(), name=process.argv[2];
assert(/^discovery-verify-[a-f0-9]{32}$/.test(name));
const cwd=fs.realpathSync(path.join(root,".next","cache",name));
assert.equal(path.dirname(cwd),fs.realpathSync(path.join(root,".next","cache")));
assert(!fs.readdirSync(cwd).some(f=>f.startsWith(".env")));
assert(fs.existsSync(path.join(cwd,".next","BUILD_ID")));
const dbBin="C:\\xampp\\mysql\\bin\\";
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"lead-acceptance-"));
const token=()=>crypto.randomBytes(28).toString("hex");
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const env={};for(const k of ["SystemRoot","PATH","TEMP","TMP","USERPROFILE","APPDATA","LOCALAPPDATA","COMSPEC","PATHEXT"])env[k]=process.env[k];
const opts={cwd,windowsHide:true,env,stdio:"ignore"};
async function port(){
  const sock=net.createServer();
  await new Promise(resolve=>sock.listen(0,"127.0.0.1",resolve));
  const p=sock.address().port;await new Promise(resolve=>sock.close(resolve));return p;
}
let mysql,server,prisma,browser,smtp,step="init";
function mark(s){step=s;console.log("CHECK",s);}
async function run(){
 const dbPort=await port(),appPort=await port(),smtpPort=await port();
 assert.equal(new Set([dbPort,appPort,smtpPort]).size,3);
 const url="http://127.0.0.1:"+appPort;
 Object.assign(env,{NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",NEXTAUTH_URL:url,NEXTAUTH_SECRET:token(),WEBHOOK_SECRET:token(),
   DATABASE_URL:"mysql://root@127.0.0.1:"+dbPort+"/isolated_discovery",SMTP_HOST:"127.0.0.1",SMTP_PORT:String(smtpPort),SMTP_SECURE:"false",
   SMTP_USER:"sender@example.invalid",SMTP_FROM:"sender@example.invalid",SMTP_PASSWORD:token()});
 env.AUTH_SECRET=env.NEXTAUTH_SECRET;
 mark("empty loopback MariaDB");
 execFileSync(dbBin+"mysql_install_db.exe",["--datadir="+temp],opts);
 mysql=spawn(dbBin+"mysqld.exe",["--no-defaults","--datadir="+temp,"--port="+dbPort,"--bind-address=127.0.0.1","--skip-name-resolve","--local-infile=0"],opts);
 const mysqlArgs=["--no-defaults","--protocol=tcp","-h127.0.0.1","-P"+dbPort,"-uroot"];
 let ready=false;
 for(let i=0;i<35;i++){
   await wait(400);if(mysql.exitCode!==null)throw Error("db exited");
   try{
     const actual=execFileSync(dbBin+"mysql.exe",[...mysqlArgs,"-N","-B","-e","SELECT @@datadir"],{...opts,stdio:["ignore","pipe","ignore"]}).toString().trim().replaceAll("\\\\","\\");
     if(fs.realpathSync(actual)===fs.realpathSync(temp)){ready=true;break;}
   }catch{}
 }
 assert(ready);
 mark("apply schema to empty scratch database");
 execFileSync(process.execPath,[path.join(root,"node_modules/prisma/build/index.js"),"db","push","--skip-generate"],opts);
 Object.assign(process.env,env);
 const {PrismaClient}=require("@prisma/client");
 prisma=new PrismaClient({datasourceUrl:env.DATABASE_URL,log:[]});
 const p=prisma;
 const script=require("esbuild").buildSync({stdin:{contents:'export * from "./lib/industry"; export * from "./lib/ai/industry-store";export * from "./lib/smtp";export * from "./lib/followups";export * from "./lib/ai/discovery-strategy";export * from "./lib/prisma";',resolveDir:root},platform:"node",packages:"external",format:"cjs",bundle:true,write:false});
 const mod={};new Function("module","exports","require",script.outputFiles[0].text)(mod,mod,require);
 const lib=mod.exports;
 mark("ten templates, second run must be a no-op");
 assert.equal(await p.$transaction(lib.initializeDiscoveryTemplates),10);
 assert.equal(await p.$transaction(lib.initializeDiscoveryTemplates),0);
 const plan=await p.plan.create({data:{name:"Fixture",slug:"fixture",limits:{maxLeads:30},features:{},priceMonthly:1}});
 const permissions=["leads:read","leads:write","settings:write","campaigns:read","campaigns:write","reports:read"];
 const grants=await Promise.all(permissions.map(key=>p.permission.create({data:{key}})));
 const sessionPassword=token();
 const hash=await require("bcryptjs").hash(sessionPassword,10);
 async function account(slug,industry,readOnly=false){
   const tenant=await p.tenant.create({data:{name:slug,slug,planId:plan.id,enabledModules:["leads","company","research","campaigns","reports"],automationPaused:true}});
   const tenantId=tenant.id;
   await p.companyProfile.create({data:{tenantId,industry,onboardingCompleted:true,products:[{name:"Catalogue fixture",active:true}]}});
   const role=await p.role.create({data:{name:slug,tenantId,type:readOnly?"READ_ONLY_ANALYST":"COMPANY_OWNER"}});
   for(const grant of grants.filter(g=>!readOnly||g.key==="leads:read"))await p.rolePermission.create({data:{roleId:role.id,permissionId:grant.id}});
   const user=await p.user.create({data:{email:slug+"@example.invalid",password:hash,name:slug,status:"ACTIVE",emailVerified:new Date()}});
   await p.tenantUser.create({data:{tenantId,userId:user.id,roleId:role.id}});
   return {tenantId,email:user.email};
 }
 const a=await account("buyer-a","software_it"),b=await account("buyer-b","real_estate",true);
 mark("start isolated production build");
 server=spawn(process.execPath,[path.join(root,"node_modules/next/dist/bin/next"),"start","-p",String(appPort),"-H","127.0.0.1"],opts);
 for(let i=0;i<45;i++){await wait(400);if(server.exitCode!==null)throw Error("Next exited");try{if((await fetch(url+"/api/health")).ok)break;}catch{}}
 browser=await require("playwright").chromium.launch({channel:"chrome",headless:true});
 async function login(account){
   const page=await browser.newPage();
   page.setDefaultTimeout(12000);
   await page.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
   page.on("response",r=>{if(r.status()>=400)console.log("Status",new URL(r.url()).pathname.split("/").slice(0,4).join("/"),r.status())});
   await page.goto(url+"/auth/signin?callbackUrl=/leads/new");
   await page.locator("#email").fill(account.email);
   await page.locator("#password").fill(sessionPassword);
   await page.locator("button[type=submit]").click();
   await page.waitForURL(u=>u.pathname==="/leads/new");
   return page;
 }
 const api=async(page,route,data,method=data?"POST":"GET")=>{
   const resp=await page.request.fetch(url+"/api/v1/"+route,{method,data,maxRedirects:0});
   return {status:resp.status(),body:await resp.json().catch(()=>null)};
 };
 mark("two real NextAuth logins in separate browser contexts");
 const owner=await login(a),reader=await login(b);
 assert.equal((await api(reader,"leads",{name:"Denied"})).status,403);
 assert.equal((await api(owner,"campaigns")).status,200);
 assert.equal((await api(reader,"campaigns")).status,403);
 const disc=(action,params={})=>api(owner,"research/discovery",{scope:a.tenantId,action,...params});

 assert.equal((await api(owner,"admin/industries")).status,403);
 const tenantId=a.tenantId;
 mark("resume onboarding after reload, save dynamic field and preserve origin");
 await p.companyProfile.update({where:{tenantId},data:{onboardingCompleted:false}});
 await owner.goto(url+"/onboarding");
 await owner.getByRole("button",{name:"Next",exact:true}).click();
 await owner.getByText(/Step 2 of 5/).waitFor();
 await owner.reload();
 await owner.getByText(/Step 2 of 5/).waitFor();
 await p.companyProfile.update({where:{tenantId},data:{onboardingCompleted:true}});
 await owner.goto(url+"/leads/new");
 await owner.locator('[name="attribute0"]').fill("Local evidence");
 await owner.getByPlaceholder("e.g. Rahul Sharma").fill("Fixture contact");
 await owner.getByRole("button",{name:"Create Lead",exact:true}).click();
 await owner.waitForURL(/\/leads$/);
 const manual=await p.leadSource.findFirst({where:{tenantId,sourceType:"manual"}});
 assert.equal(JSON.parse(manual.attribution).attributes["Integration requirements"],"Local evidence");
 mark("all ten industries, browser forms, profile approvals and actual searches");
 for(const template of lib.industryDefaults()){
   const industry=template.industry;
   await p.companyProfile.update({where:{tenantId},data:{industry}});
   await owner.goto(url+"/leads/new");
   await owner.getByText(template.fields[0],{exact:true}).waitFor();
   const current=await api(owner,"research/discovery");
   assert.equal(current.body.industry,industry);
   const approved=await disc("approve",{version:current.body.profile?.version,profile:{industry,products:["Catalogue fixture"],buyers:["Fixture"],locations:["Delhi"],keywords:[],exclude:[],sources:["rfp","inbound","csv"]},confirm:true});
   assert.equal(approved.status,200);
   const version=(await api(owner,"research/discovery")).body.profile.version;
   const entry={authorized:true,explicit:true,company:"Review "+industry,industry:"Fixture",kind:"rfp",title:"Catalogue fixture",location:"Delhi",url:"https://example.invalid/"+industry,evidence:"Request for Catalogue fixture "+industry};
   assert.equal((await disc("evidence",{version,entries:[entry]})).status,200);
   const query={products:[],mode:"requirement",buyer:"",location:"Delhi",keywords:[industry],exclude:[],limit:5,minimum:0};
   const result=await disc("search",{version,search:query});
   assert.equal(result.status,200);
   assert.equal(result.body.run.results.length,1);
   assert.equal(result.body.run.results[0].company,entry.company);
   assert.equal(result.body.run.criteria.diagnostics.costINR,0);
   console.log("PASS",industry);
 }
 assert.equal((await disc("preview")).status,429);
 console.log("PASS discovery rate limit");
 mark("duplicate review, merge, negative tenant test and no inherited consent");
 const create=company=>p.lead.create({data:{tenantId,name:"Fixture",company,email:"recipient@example.invalid",dataOrigin:"manual"}});
 const first=await create("Example"),second=await create("Example");
 const foreign=await p.lead.create({data:{name:"Other tenant",tenantId:b.tenantId,email:first.email}});
 assert.equal((await api(owner,"leads/merge",{primaryId:first.id,duplicateIds:[foreign.id]})).status,404);
 assert.equal((await api(owner,"leads/merge",{primaryId:first.id,duplicateIds:[second.id],confirmConflicts:true})).status,200);
 assert.equal(await p.lead.count({where:{tenantId,email:first.email}}),1);
 assert.equal((await p.lead.findUnique({where:{id:first.id}})).consentMarketing,false);
 mark("loopback SMTP via application transport");
 let received=0;
 smtp=net.createServer(socket=>{
   socket.write("220 localhost ready\r\n");let buf="",content=false;
   socket.on("data",chunk=>{
     buf+=chunk.toString();
     while(buf.includes("\r\n")){
       const pos=buf.indexOf("\r\n"),line=buf.slice(0,pos);buf=buf.slice(pos+2);
       if(content){if(line!==".")continue;content=false;received++;socket.write("250 accepted\r\n");continue;}
       if(/^EHLO/i.test(line))socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
       else if(/^AUTH /i.test(line))socket.write("235 accepted\r\n");
       else if(line==="DATA"){content=true;socket.write("354 continue\r\n");}
       else if(line==="QUIT")socket.end("221 done\r\n");
       else socket.write("250 OK\r\n");
     }
   });
 });
 await new Promise(resolve=>smtp.listen(smtpPort,"127.0.0.1",resolve));
 await lib.sendSystemEmail({to:first.email,subject:"Local fixture",text:"Integration check"});
 assert.equal(received,1);
 mark("signed reply, replay protection, suppression and follow-up cancellation");
 const task=await p.followupTask.create({data:{tenantId,leadId:first.id,dueAt:new Date(),idempotencyKey:"local-task"}});
 const payload=JSON.stringify({tenantId,from:first.email,eventId:"local-fixture",subject:"Re: Local fixture",text:"Please unsubscribe me."});
 const signature=crypto.createHmac("sha256",env.WEBHOOK_SECRET).update(payload).digest("hex");
 const reply=sig=>fetch(url+"/api/webhooks/inbound-email",{method:"POST",body:payload,headers:{"content-type":"application/json","x-webhook-signature":sig}});
 assert.equal((await reply("invalid")).status,401);
 assert.equal((await reply(signature)).status,200);
 assert.equal((await reply(signature)).status,200);
 assert.equal(await p.message.count({where:{tenantId,direction:"inbound"}}),1);
 assert.equal((await p.lead.findUnique({where:{id:first.id}})).status,"unsubscribed");
 assert.equal((await lib.executeFollowupDispatch({tenantId,followupId:task.id})).processed,false);
 assert.equal((await p.followupTask.findUnique({where:{id:task.id}})).status,"canceled");
 assert.equal(received,1);
 mark("remote spend blocked, rate window expiry and real first-party ingestion");
 const cost=require("esbuild").buildSync({stdin:{contents:'export {meteredDataSourceCall} from "./lib/data-source-usage";',resolveDir:root},platform:"node",packages:"external",format:"cjs",bundle:true,write:false});
 const cfg={};new Function("module","exports","require",cost.outputFiles[0].text)(cfg,cfg,require);
 assert.equal(await cfg.exports.meteredDataSourceCall(tenantId,"google_places"),false);
 assert.equal(await p.dataSourceUsage.count({where:{tenantId}}),0);
 const intake=await api(owner,"leads/ingest",{source:"Local request",externalId:"fixture-1",company:{name:"Test inquiry",industry:"Fixture",location:"Delhi"},contact:{name:"Test"},requirement:"We need a Catalogue fixture for our shop"});
 assert([200,201].includes(intake.status));
 const version=(await api(owner,"research/discovery")).body.profile.version;
 await wait(61000);
 assert.equal((await disc("preview",{scope:b.tenantId})).status,409);
 const live=await disc("search",{version,search:{products:[],mode:"inbound",buyer:"",location:"Delhi",keywords:[],exclude:[],limit:5,minimum:0}});
 assert.equal(live.status,200);assert.equal(live.body.run.results[0].existingLead,true);
 const rating=await disc("feedback",{version,runId:live.body.run.id,evidenceId:live.body.run.results[0].id,rating:"relevant"});
 assert.equal(rating.status,200);
 assert.equal((await api(owner,"research/discovery")).body.feedback.inbound.relevant,1);
 mark("expired paid subscription rejects writes");
 await p.subscription.create({data:{tenantId,planId:plan.id,status:"EXPIRED",currentPeriodStart:new Date(0),currentPeriodEnd:new Date(1)}});
 assert.equal((await api(owner,"leads",{name:"Limit"})).status,403);
 await lib.prisma.$disconnect();
 console.log("PASS isolated authenticated acceptance");
}
run().catch(e=>{console.error("FAILED",step,e.name,e.code??"",e.name==="AssertionError"?[typeof e.actual==="number"?e.actual:typeof e.actual,typeof e.expected==="number"?e.expected:typeof e.expected]:"",String(e.stack).split("\n").find(l=>l.includes("discovery-acceptance.cjs:"))?.trim());process.exitCode=1;}).finally(async()=>{
 await browser?.close();smtp?.close();server?.kill();await prisma?.$disconnect();
 if(mysql && mysql.exitCode===null)mysql.kill();
});
