// Startup safety check for local development.
// Refuses to let development workers / destructive scripts run against a
// non-local database. Usage: node scripts/check-local-db.js  (exit 0 = local)
const raw = process.env.DATABASE_URL || "";
let host = "";
try {
  host = new URL(raw).hostname;
} catch {
  /* unparseable */
}
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
if (!raw || !LOCAL_HOSTS.has(host)) {
  console.error(
    "SAFETY: DATABASE_URL is not a local database (expected 127.0.0.1/localhost). " +
      "Development workers and destructive test scripts must never target production. Aborting."
  );
  process.exit(1);
}
console.log(`local database confirmed (${host})`);
