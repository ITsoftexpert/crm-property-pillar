// Standalone loopback demo, following stage-local34.mjs. Never loads operator settings.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, existsSync, lstatSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { app } from "./server.js";
import { assertDemoDatabase, DEMO_APPLICATION_ID, DEMO_EMAIL, DEMO_PASSWORD, seedPerformanceDemo } from "./performance-demo-seed.mjs";
export const DEMO_PORT = 57130;
export function startPerformanceDemo({ port = DEMO_PORT, database } = {}) {
  if (process.env.NODE_ENV === "production" || process.env.CRM_ORIGIN || process.env.CRM_ENV === "staging")
    throw Error("Performance Ads demo is local-only. Start it from a normal local Windows session.");
  const dir = fileURLToPath(new URL("./.private/performance-demo/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  const path = database || dir + "demo.sqlite";
  if (path !== ":memory:" && existsSync(path) && lstatSync(path).isSymbolicLink())
    throw Error("Demo database must not be a link to another database.");
  const db = new DatabaseSync(path);
  try { assertDemoDatabase(db); } catch (error) { db.close(); throw error; }
  db.exec("PRAGMA application_id=" + DEMO_APPLICATION_ID);
  process.env.PILLAR_AI = "off";
  const offline = async () => { throw Error("External delivery is disabled in the Performance Ads demo."); };
  // Even an accidental adapter fetch in this dedicated process cannot reach a provider.
  globalThis.fetch = offline;
  const runtime = app(path, Date.now, {
    db, product: "Pillar Demo", trialDays: 0, packageOnly: false,
    requireSignupVerification: true, manualSocial: true, manualPerformance: true,
    manualBridge: true, manualConversion: true, manualFactory: true,
    manualRevenue: true, manualLeadSources: true,
    transport: offline, socialFetch: offline, growthFetch: offline,
  });
  try { seedPerformanceDemo(db); } catch (error) { runtime.server.emit("close"); throw error; }
  const refresh = setInterval(() => seedPerformanceDemo(db), 60000);
  refresh.unref();
  runtime.server.once("close", () => clearInterval(refresh));
  // Prevent setup of other integrations or outbound authorizations in this report demo.
  const [handler] = runtime.server.listeners("request");
  runtime.server.removeListener("request", handler);
  runtime.server.on("request", (req, res) => {
    const path = req.url.split("?")[0];
    if ((path.startsWith("/api/") && !["/api/features", "/api/login", "/api/logout", "/api/state", "/api/performance"].includes(path)) ||
        path.startsWith("/oauth/") || path.startsWith("/voice/") || path.startsWith("/ads/")) {
      res.writeHead(403, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Demo data: this isolated runtime is for Performance Ads reporting only." }));
      return;
    }
    return handler(req, res);
  });
  runtime.server.once("error", error => {
    console.error(error.code === "EADDRINUSE" ? "Demo port is already in use. Open http://127.0.0.1:" + port + "/performance or close the previous demo window." : "Could not start the local demo listener.");
    if (!runtime.server.listening) runtime.server.emit("close");
  });
  runtime.server.listen(port, "127.0.0.1");
  return { ...runtime, db };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { server } = startPerformanceDemo();
    await once(server, "listening");
    if (process.argv.includes("--open") && process.platform === "win32") {
      const browser = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", "http://127.0.0.1:" + DEMO_PORT + "/performance"], { windowsHide: true, stdio: "ignore" });
      browser.on("error", () => console.log("Open the demo URL in your browser."));
      browser.unref();
    }
    console.log("Demo data - isolated Pillar Demo workspace");
    console.log("Open http://127.0.0.1:" + DEMO_PORT + "/performance");
    console.log("Demo-only email: " + DEMO_EMAIL);
    console.log("Demo-only password: " + DEMO_PASSWORD);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  } catch { console.error("Performance Ads demo did not start. Check the demo port or its dedicated database; the normal CRM was not changed."); process.exitCode = 1; }
}
