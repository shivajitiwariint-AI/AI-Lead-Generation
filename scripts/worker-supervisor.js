/**
 * Local worker supervisor.
 *
 * Enforces the Super Admin Start/Stop control from the cloud app:
 *  - desiredState "running" + worker not alive  -> start scripts/worker-local.js
 *  - desiredState "stopped" + worker alive       -> stop it
 * It runs on the owner's machine (Task Scheduler at logon) and never exposes
 * Ollama. The worker writes `.worker.pid`; the supervisor checks that PID.
 *
 * Usage:
 *   node scripts/worker-supervisor.js          # loop every 10s
 *   node scripts/worker-supervisor.js --once   # one check, then exit
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PID_FILE = path.join(ROOT, ".worker.pid");
const WORKER = path.join(__dirname, "worker-local.js");
const LOG_FILE = path.join(ROOT, ".worker-supervisor.log");
const INTERVAL_MS = 10_000;
const SPAWN_COOLDOWN_MS = 30_000;

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    if (process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, `${line}\n`);
  } catch {}
}

function readPid() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, "utf8").trim());
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  loadEnvFile(path.join(ROOT, ".env"));
  loadEnvFile(path.join(ROOT, ".worker.env"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  const once = process.argv.includes("--once");

  let tenantId = (process.env.WORKER_TENANT_ID || "").trim();
  const tenantSlug = (process.env.WORKER_TENANT_SLUG || "").trim();
  if (!tenantId && tenantSlug) {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true },
    });
    if (!tenant) throw new Error(`No workspace with slug "${tenantSlug}"`);
    tenantId = tenant.id;
  }
  if (!tenantId) {
    throw new Error("Set WORKER_TENANT_ID or WORKER_TENANT_SLUG in .worker.env");
  }

  let lastSpawnAt = 0;
  const check = async () => {
    const control = await prisma.localWorkerControl.findUnique({
      where: { tenantId },
      select: { desiredState: true },
    });
    const desiredState = control?.desiredState === "stopped" ? "stopped" : "running";
    const pid = readPid();
    const alive = pidAlive(pid);

    if (desiredState === "running" && !alive) {
      if (Date.now() - lastSpawnAt < SPAWN_COOLDOWN_MS) return;
      lastSpawnAt = Date.now();
      log("starting worker");
      const child = spawn(process.execPath, [WORKER], {
        cwd: ROOT,
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env: process.env,
      });
      child.unref();
      return;
    }

    if (desiredState === "stopped" && alive && pid) {
      log(`stopping worker pid ${pid}`);
      try {
        process.kill(pid);
      } catch (err) {
        log(`could not stop pid ${pid}: ${err.message}`);
      }
      return;
    }
  };

  log(`supervisor tenant=${tenantId} interval=${INTERVAL_MS}ms`);
  if (once) {
    await check();
    await prisma.$disconnect();
    return;
  }
  for (;;) {
    try {
      await check();
    } catch (err) {
      log(`check failed: ${err.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
  }
}

main().catch((err) => {
  console.error("[worker-supervisor] FAILED:", err.message);
  process.exit(1);
});
