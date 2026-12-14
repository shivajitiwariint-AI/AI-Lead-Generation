/**
 * Logical TiDB backup with optional restore verification.
 *
 *   node scripts/db-backup.js --out "C:\path\ai_lead_gen-backup.sql" --verify
 *
 * Dumps every table (SHOW CREATE TABLE + INSERTs) of the database in
 * DATABASE_URL to one SQL file, then (with --verify) restores it into a scratch
 * database on the same server, compares per-table row counts, and drops the
 * scratch database. Never prints the database URL or any row data.
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "boolean") return value ? "1" : "0";
  if (value instanceof Date) {
    return `'${value.toISOString().slice(0, 23).replace("T", " ")}'`;
  }
  if (Buffer.isBuffer(value)) return `X'${value.toString("hex")}'`;
  // Prisma Decimal (DECIMAL columns) is an object with toFixed().
  if (typeof value === "object" && value !== null && typeof value.toFixed === "function") {
    return value.toFixed();
  }
  const text =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\0/g, "\\0")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\x1a/g, "\\Z");
  return `'${escaped}'`;
}

async function main() {
  loadEnvFile(".env");
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const out = outIndex >= 0 ? args[outIndex + 1] : null;
  const verify = args.includes("--verify");
  if (!out) throw new Error("Usage: node scripts/db-backup.js --out <file.sql> [--verify]");

  const databaseName = (process.env.DATABASE_URL.match(/\/([^/?]+)(\?|$)/) || [])[1];
  if (!databaseName) throw new Error("Cannot determine database name");
  const scratchName = `${databaseName}_restore_verify`;

  const prisma = new PrismaClient();
  const tables = await prisma.$queryRawUnsafe(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME"
  );
  const dependencies = await prisma.$queryRawUnsafe(
    "SELECT TABLE_NAME AS child, REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL GROUP BY TABLE_NAME, REFERENCED_TABLE_NAME"
  );

  // Parents before children so the dump can be restored with FK checks on.
  const names = tables.map((t) => t.name);
  const order = [];
  const emitted = new Set();
  while (order.length < names.length) {
    const ready = names.filter(
      (name) =>
        !emitted.has(name) &&
        dependencies
          .filter((d) => d.child === name)
          .every((d) => emitted.has(d.parent) || d.parent === name)
    );
    const next = ready.length ? ready : names.filter((name) => !emitted.has(name));
    for (const name of next) {
      order.push(name);
      emitted.add(name);
    }
  }

  const ddlLines = ["SET FOREIGN_KEY_CHECKS=0;", "SET UNIQUE_CHECKS=0;", "SET NAMES utf8mb4;"];
  const insertLines = [];
  const counts = {};
  for (const name of order) {
    const create = await prisma.$queryRawUnsafe(`SHOW CREATE TABLE \`${name}\``);
    const ddl = create[0]["Create Table"];
    ddlLines.push(`DROP TABLE IF EXISTS \`${name}\`;`, `${ddl};`);
    const rows = await prisma.$queryRawUnsafe(`SELECT * FROM \`${name}\``);
    counts[name] = rows.length;
    for (const row of rows) {
      const columns = Object.keys(row).map((c) => `\`${c}\``).join(", ");
      const values = Object.values(row).map(sqlLiteral).join(", ");
      insertLines.push(`INSERT INTO \`${name}\` (${columns}) VALUES (${values});`);
    }
  }
  const lines = [...ddlLines, ...insertLines, "SET FOREIGN_KEY_CHECKS=1;", "SET UNIQUE_CHECKS=1;"];

  fs.writeFileSync(out, lines.join("\n") + "\n", "utf8");
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`backup written: ${out}`);
  console.log(`tables: ${tables.length} · rows: ${total} · size: ${(fs.statSync(out).size / 1024).toFixed(1)} KB`);
  console.log(`rows per table: ${Object.entries(counts).filter(([, n]) => n > 0).map(([t, n]) => `${t}=${n}`).join(", ") || "(all empty)"}`);
  await prisma.$disconnect();

  if (!verify) return;

  // ---- Restore into a scratch database and compare counts ----
  const admin = new PrismaClient();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${scratchName}\``);
  await admin.$executeRawUnsafe(`CREATE DATABASE \`${scratchName}\``);
  await admin.$disconnect();

  const scratchBaseUrl = process.env.DATABASE_URL.replace(
    new RegExp(`/${databaseName}(\\?|$)`),
    `/${scratchName}$1`
  );
  // One connection so the session-level SET FOREIGN_KEY_CHECKS=0 applies to
  // every restored statement.
  const scratchUrl =
    scratchBaseUrl + (scratchBaseUrl.includes("?") ? "&" : "?") + "connection_limit=1";
  const scratch = new PrismaClient({ datasources: { db: { url: scratchUrl } } });
  const statements = fs
    .readFileSync(out, "utf8")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await scratch.$executeRawUnsafe(statement);
  }

  let mismatches = 0;
  for (const { name } of tables) {
    const result = await scratch.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${name}\``);
    const restored = Number(result[0].n);
    if (restored !== counts[name]) {
      mismatches++;
      console.log(`MISMATCH ${name}: original ${counts[name]} vs restored ${restored}`);
    }
  }
  await scratch.$disconnect();

  const cleanup = new PrismaClient();
  await cleanup.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${scratchName}\``);
  await cleanup.$disconnect();

  if (mismatches > 0) {
    console.log(`restore verification FAILED (${mismatches} table(s) mismatched)`);
    process.exit(1);
  }
  console.log(`restore verification PASSED: ${tables.length} tables match in ${scratchName} (dropped afterwards)`);
}

main().catch((err) => {
  console.error("BACKUP FAILED:", String(err.message).replace(/mysql:\/\/[^\s]+/g, "[database-url]"));
  process.exit(1);
});
