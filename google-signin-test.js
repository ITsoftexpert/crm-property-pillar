import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request, createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync, copyFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { TOTP, Secret } from "otpauth";
import { app } from "./server.js";
import { googleSignInOrigin, readGoogleSettings } from "./google-signin.js";

const account = { email: "google-test@example.test", password: "offline-google-test-password", company: "Google test workspace" };

async function fixture(t, options = {}) {
  let time = Date.now(), claims = {}, exchanges = 0;
  const { server } = app(":memory:", () => time, {
    mfaKey: randomBytes(32),
    google: {
      clientId: "offline-fixture", clientSecret: "offline-fixture",
      testExchange: async (record) => {
        exchanges++;
        assert.equal(record.redirect, origin + "/oauth/google");
        assert.equal(record.verifier.length, 64);
        return { sub: "offline-subject", email: account.email, email_verified: true, nonce: record.nonce, ...claims };
      },
    },
    ...options,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = options.origin || "http://127.0.0.1:" + server.address().port;
  t.after(() => new Promise(resolve => server.close(resolve)));
  function client() {
    const cookies = new Map();
    const send = async (path, body = {}, status = 200, headers = {}) => {
      const response = await new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port: server.address().port,
          path: path.startsWith("/") ? path : "/api/" + path,
          method: body === null ? "GET" : "POST", headers: {
            host: new URL(origin).host, origin, "content-type": "application/json",
            cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "), ...headers,
          } }, resolve);
        req.on("error", reject);
        req.end(body === null ? undefined : JSON.stringify(body));
      });
      let raw = "";
      for await (const chunk of response) raw += chunk;
      for (const cookie of response.headers["set-cookie"] || []) {
        const [key, value] = cookie.split(";")[0].split("="); cookies.set(key, value);
      }
      assert.equal(response.statusCode, status, path + " " + raw.slice(0, 120));
      return body === null ? response.headers.location : JSON.parse(raw);
    };
    send.cookies = cookies;
    send.oauth = async (link = false) => {
      const url = new URL((await send(link ? "googlelink" : "googlestart")).url);
      assert.equal(url.searchParams.get("redirect_uri"), origin + "/oauth/google");
      assert.equal(url.searchParams.get("scope"), "openid email");
      assert.equal(url.searchParams.get("code_challenge_method"), "S256");
      const callback = "/oauth/google?code=offline&state=" + url.searchParams.get("state");
      assert.equal(await send(callback, null, 303), "/#google");
      return send("googleinfo");
    };
    return send;
  }
  return { client, origin, time: () => time, advance: (ms = 61000) => time += ms,
    claims: value => claims = value, exchanges: () => exchanges };
}

test("Google redirect origin is the trusted IPv4 listener or the hosted origin", () => {
  assert.equal(googleSignInOrigin(undefined, { address: "127.0.0.1", port: 57120 }), "http://127.0.0.1:57120");
  assert.equal(googleSignInOrigin("https://crm.example.test", null), "https://crm.example.test");
  for (const address of [null, "pipe", { address: "0.0.0.0", port: 57120 }, { address: "192.168.1.1", port: 57120 }, { address: "127.0.0.1", port: 0 }])
    assert.equal(googleSignInOrigin(undefined, address), undefined);
});

test("Private Google settings handle BOM, disabled/missing files and safe validation errors", t => {
  const dir = mkdtempSync(join(tmpdir(), "pillar-google-signin-"));
  const file = join(dir, "google.json");
  t.after(() => { unlinkSync(file); rmdirSync(dir); });
  assert.equal(readGoogleSettings(), undefined);
  assert.throws(() => readGoogleSettings(file), /could not be read/);
  writeFileSync(file, "null");
  assert.equal(readGoogleSettings(file), undefined);
  const settings = { clientId: "123-offline.apps.googleusercontent.com", clientSecret: "offline-secret-not-for-delivery" };
  writeFileSync(file, "\uFEFF" + JSON.stringify({ ...settings, testExchange: "must not be loaded" }));
  assert.deepEqual(readGoogleSettings(file), settings);
  for (const invalid of ["{\"clientSecret\":\"DO_NOT_ECHO_SECRET\",", JSON.stringify({ ...settings, clientId: "YOUR_CLIENT_ID.apps.googleusercontent.com" }), "[]", "{}", JSON.stringify({ ...settings, clientSecret: "bad\nsecret" })]) {
    writeFileSync(file, invalid);
    assert.throws(() => readGoogleSettings(file), error => !error.message.includes("DO_NOT_ECHO_SECRET") && !error.message.includes("bad\nsecret"));
    const result = spawnSync(process.execPath, ["google-signin.js", "--check", file], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 1);
    assert(!result.stderr.includes("DO_NOT_ECHO_SECRET"));
    assert(!result.stdout.includes("DO_NOT_ECHO_SECRET"));
  }
});

test("Windows launcher privately opens first-run/invalid settings and never stops an occupied backend", { skip: process.platform !== "win32" }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "pillar-google-launcher-"));
  const privateDir = join(dir, ".private"), appData = mkdtempSync(join(tmpdir(), "pillar-google-appdata-"));
  const settingsDir = join(appData, "PillarCRM", "GoogleSignIn");
  const settings = join(settingsDir, "google.json"), marker = join(dir, "editor.txt");
  mkdirSync(privateDir);
  writeFileSync(join(privateDir, "pilot.sqlite"), "offline fixture: never opened");
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(join(dir, "server.js"), "throw Error('The launcher must not start a backend during this check');");
  for (const file of ["google-signin.js", "Start Pillar Google.ps1"]) copyFileSync(file, join(dir, file));
  t.after(() => {
    for (const file of [settings, marker, join(privateDir, "pilot.sqlite"), ...["package.json", "server.js", "google-signin.js", "Start Pillar Google.ps1"].map(file => join(dir, file))])
      if (existsSync(file)) unlinkSync(file);
    for (const path of [settingsDir, join(appData, "PillarCRM"), appData, privateDir, dir])
      if (existsSync(path)) rmdirSync(path);
  });
  const env = { ...process.env, LOCALAPPDATA: appData, NODE_ENV: "development",
    PILLAR_TEST_LAUNCHER: join(dir, "Start Pillar Google.ps1"), PILLAR_TEST_EDITOR: marker };
  for (const name of ["CRM_ORIGIN", "CRM_ENV", "CRM_GOOGLE_FILE", "PORT"]) delete env[name];
  // Notepad is mocked; no real editor, credentials or application is opened.
  const command = `function Start-Process { param([string]$FilePath, [string[]]$ArgumentList)
    if ($FilePath -ne 'notepad.exe') { throw 'Unexpected process in launcher check' }
    [System.IO.File]::WriteAllText($env:PILLAR_TEST_EDITOR, 'editor requested')
  }; & $env:PILLAR_TEST_LAUNCHER`;
  const launch = () => spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-Command", command],
    { env, cwd: dir, encoding: "utf8", windowsHide: true, timeout: 20000 });
  const first = launch();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /First-time Google Sign-In setup/);
  assert(existsSync(marker));
  assert.match(readFileSync(settings, "utf8"), /YOUR_CLIENT_ID/);
  unlinkSync(marker);
  writeFileSync(settings, '{"clientSecret":"DO_NOT_ECHO_PRIVATE_VALUE",');
  const invalid = launch();
  assert.equal(invalid.status, 1, invalid.stdout + invalid.stderr);
  assert.match(invalid.stdout, /settings are missing or invalid/);
  assert(!(invalid.stdout + invalid.stderr).includes("DO_NOT_ECHO_PRIVATE_VALUE"));
  assert(existsSync(marker));
  unlinkSync(marker);
  writeFileSync(settings, JSON.stringify({ clientId: "123-offline.apps.googleusercontent.com", clientSecret: "offline-not-a-real-secret" }));
  // Occupy the fixed launcher port only if no local instance already owns it.
  const blocker = createServer();
  await new Promise((resolve, reject) => {
    blocker.once("error", error => error.code === "EADDRINUSE" ? resolve() : reject(error));
    blocker.listen(57120, "127.0.0.1", resolve);
  });
  t.after(() => blocker.listening ? new Promise(resolve => blocker.close(resolve)) : undefined);
  const busy = launch();
  assert.equal(busy.status, 1, busy.stdout + busy.stderr);
  assert.match(busy.stdout, /Port 57120 is already in use/);
  assert.match(busy.stdout, /No process was stopped automatically/);
  assert.equal(existsSync(marker), false);
});

test("Local OAuth ignores forwarded headers and rejects a different Host/localhost", async t => {
  const { client, origin } = await fixture(t);
  const c = client();
  assert.equal((await c("features")).google, true);
  const value = await c("googlestart", {}, 200, { "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" });
  assert.equal(new URL(value.url).searchParams.get("redirect_uri"), origin + "/oauth/google");
  assert.equal(new URL(value.url).searchParams.has("client_secret"), false);
  await c("googlestart", {}, 403, { host: "evil.example" });
  const localHost = "localhost:" + new URL(origin).port;
  const blocked = await c("googlestart", {}, 403, { host: localHost, origin: "http://" + localHost });
  assert.match(blocked.error, /Open http:\/\/127\.0\.0\.1:/);
  await c("/oauth/google?code=offline&state=wrong", null, 403, { host: localHost });
});

test("Google remains off without credentials; hosted HTTPS callback is unchanged", async t => {
  const local = await fixture(t, { google: undefined });
  const c = local.client();
  assert.equal((await c("features")).google, false);
  await c("googlestart", {}, 503);
  const hosted = await fixture(t, { origin: "https://crm.example.test" });
  const value = await hosted.client()("googlestart");
  assert.equal(new URL(value.url).searchParams.get("redirect_uri"), "https://crm.example.test/oauth/google");
});

test("Local Google match requires explicit session-bound linking, then signs in to the same workspace", async t => {
  const { client } = await fixture(t);
  const c = client(), other = client();
  await c("signup", account);
  const before = await c("state");
  await c("logout");
  assert.equal((await c.oauth()).conflict, true);
  await c("googlelogin", account, 409);
  await c("login", account);
  await other("login", account);
  assert.equal((await c.oauth(true)).link, true);
  other.cookies.set("pillar_oauth", c.cookies.get("pillar_oauth"));
  await other("security", { op: "link", password: account.password }, 409);
  await c("security", { op: "link", password: "wrong-password" }, 403);
  await c("security", { op: "link", password: account.password });
  await c("googleinfo", {}, 400); // Successful linking consumes the ticket.
  await other("state", {}, 401); // Reauthentication retains existing revocation.
  await c("logout");
  assert.equal((await c.oauth()).existing, true);
  await c("googlelogin");
  const after = await c("state");
  assert.equal(after.u.id, before.u.id);
  assert.equal(after.f.id, before.f.id);
  assert.equal(after.owner, true);
  assert.equal(after.u.security.linked, true);
  await c("googlelogin", {}, 400); // Successful login consumes the ticket too.
});

test("Local Google linking and sign-in retain enrolled MFA and password checks", async t => {
  const { client, time, advance } = await fixture(t);
  const c = client();
  await c("signup", account);
  const before = await c("state");
  const setup = await c("security", { op: "begin", password: account.password });
  const factor = new TOTP({ secret: Secret.fromBase32(setup.secret) });
  await c("security", { op: "confirm", code: factor.generate({ timestamp: time() }) });
  advance();
  await c.oauth(true);
  await c("security", { op: "link", password: account.password }, 400);
  await c("security", { op: "link", password: account.password, otp: factor.generate({ timestamp: time() }) });
  await c("logout");
  advance();
  await c.oauth();
  assert.equal((await c("googlelogin")).factor, true);
  await c("googlelogin", { otp: "invalid" }, 400);
  await c("googlelogin", { otp: factor.generate({ timestamp: time() }) });
  assert.equal((await c("state")).f.id, before.f.id);
});

test("Local Google callback rejects state, nonce, unverified email, expiry and replay", async t => {
  const { client, claims, advance, exchanges } = await fixture(t);
  const c = client();
  const start = () => c("googlestart").then(value => new URL(value.url));
  const callback = url => "/oauth/google?code=offline&state=" + url.searchParams.get("state");
  const first = await start();
  assert.equal(await c("/oauth/google?code=offline&state=wrong", null, 303), "/#google-error");
  assert.equal(exchanges(), 0);
  claims({ nonce: "incorrect" });
  assert.equal(await c(callback(first), null, 303), "/#google-error");
  claims({ email_verified: false });
  assert.equal(await c(callback(await start()), null, 303), "/#google-error");
  claims({ sub: "" });
  assert.equal(await c(callback(await start()), null, 303), "/#google-error");
  claims({});
  const expired = await start();
  advance(300001);
  assert.equal(await c(callback(expired), null, 303), "/#google-error");
  const valid = await start();
  assert.equal(await c(callback(valid), null, 303), "/#google");
  assert.equal(await c(callback(valid), null, 303), "/#google-error");
  advance(180001);
  await c("googleinfo", {}, 400);
});
