// Synchronous facade keeps existing single-process transaction boundaries intact.
// Only application-authored SQL passes through this adapter. Values stay bound.
import {
  Worker,
  MessageChannel,
  receiveMessageOnPort,
} from "node:worker_threads";
import { randomUUID } from "node:crypto";
const replacements = {
  routing: ["firm", "last"],
  estimates: ["firm", "quote,updated"],
  invites: ["firm,email", "hash,expires"],
  owner_weights: ["firm", "weights"],
  audience: ["firm,lead", "email,phone,WhatsApp,EmailOK,SMS,evidence,updated"],
};
export function names(s) {
  return s.replace(
    /'[^']*'|\b(user|untilAt|paidRef|WhatsApp|EmailOK|SMS|trialEnd|seatsUsed)\b/g,
    (whole, id) => (id ? '"' + id + '"' : whole),
  );
}
export function sql(s) {
  const m = s.match(/^INSERT OR REPLACE INTO (\w+)/);
  if (m) {
    const [keys, cols] = replacements[m[1]];
    s =
      s.replace("OR REPLACE ", "") +
      " ON CONFLICT (" +
      keys +
      ") DO UPDATE SET " +
      cols
        .split(",")
        .map((c) => c + "=excluded." + c)
        .join(",");
  }
  if (s.startsWith("INSERT OR IGNORE"))
    s = s.replace("OR IGNORE ", "") + " ON CONFLICT DO NOTHING";
  if (/^INSERT INTO (users|firms|items|deals|library|flows|turns)\b/.test(s))
    s += " RETURNING id";
  let i = 0;
  return names(
    s
      .replace(
        "ORDER BY rowid",
        "ORDER BY CASE name WHEN 'Free' THEN 1 WHEN 'Starter' THEN 2 WHEN 'Growth' THEN 3 ELSE 4 END",
      )
      .replace("used=used+1", "used=meter.used+1")
      .replace("(? IS NULL", "(?::text IS NULL")
      .replace("(? OR", "(?=1 OR")
      .replace("SELECT DISTINCT a.firm", "SELECT a.firm")
      .replace(
        "ORDER BY a.scheduled",
        "GROUP BY a.firm ORDER BY min(a.scheduled)",
      )
      .replace(/\?/g, () => "$" + ++i),
  );
}
export function postgres(config, test = false) {
  const { port1, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(8));
  const schema = test
    ? "spec_" + randomUUID().replaceAll("-", "")
    : config.schema || "pillar";
  if (!/^[a-z][a-z0-9_]{0,55}$/.test(schema))
    throw Error("Invalid PostgreSQL schema");
  const worker = new Worker(new URL("./pg-worker.js", import.meta.url), {
    workerData: { port: port2, config, schema, test, flag },
    transferList: [port2],
    execArgv: [],
  });
  let closed = false;
  function call(query, args = []) {
    if (closed) throw Error("PostgreSQL unavailable");
    Atomics.store(flag, 0, 0);
    port1.postMessage({ query, args });
    let progress = Atomics.load(flag, 1);
    while (Atomics.wait(flag, 0, 0, 30000) === "timed-out") {
      if (
        query === "ready" &&
        config.waitForPrimary &&
        Atomics.load(flag, 1) !== progress
      ) {
        progress = Atomics.load(flag, 1);
        continue;
      }
      closed = true;
      worker.terminate();
      throw Error("PostgreSQL worker timeout. Restart and reconcile writes.");
    }
    const { message } = receiveMessageOnPort(port1);
    if (message.error)
      throw Object.assign(Error(message.error), { code: message.code });
    return message;
  }
  try {
    call("ready");
  } catch (e) {
    worker.terminate();
    throw e;
  }
  return {
    prepare(q) {
      const text = sql(q);
      return {
        get: (...args) => call(text, args).rows[0],
        all: (...args) => call(text, args).rows,
        run: (...args) => {
          const r = call(text, args);
          return { changes: r.count, lastInsertRowid: r.rows[0]?.id };
        },
      };
    },
    exec(q) {
      // Base schema is provisioned by migrate.js before opening a service connection.
      if (/^\s*(CREATE |PRAGMA )/.test(q)) return;
      return call(q === "BEGIN IMMEDIATE" ? "BEGIN" : q);
    },
    close() {
      if (!closed) {
        try {
          call("shutdown");
        } finally {
          closed = true;
          port1.close();
          worker.terminate();
        }
      }
    },
  };
}
