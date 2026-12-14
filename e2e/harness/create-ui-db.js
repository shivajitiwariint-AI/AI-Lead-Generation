const { PrismaClient } = require("@prisma/client");
const base = process.env.DATABASE_URL;
const scratchName = "ai_lead_gen_ui_test";
const scratchUrl = base.replace(/\/ai_lead_gen(\?|$)/, `/${scratchName}$1`);
if (scratchUrl === base) throw new Error("Could not derive scratch URL");
const p = new PrismaClient();
(async () => {
  await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${scratchName}\``);
  await p.$executeRawUnsafe(`CREATE DATABASE \`${scratchName}\``);
  console.log("scratch database ready:", scratchName);
  await p.$disconnect();
})();
