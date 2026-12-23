import { claim, finish, work } from "./worker37.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import pg from "pg";
assert.equal(process.env.PILLAR_PG_TEST, "yes");
const schema = "test37_" + randomUUID().replaceAll("-", "");
const a = new pg.Client(),
  b = new pg.Client();
await a.connect();
await b.connect();
try {
  await a.query("CREATE SCHEMA " + schema);
  for (const c of [a, b]) await c.query("SET search_path TO " + schema);
  await a.query(`CREATE TABLE firms(id bigint,paused int);INSERT INTO firms VALUES(1,0);
 CREATE TABLE prospects(firm bigint,stage text,source text);INSERT INTO prospects VALUES(1,'New','Web'),(2,'Lost','Web');
 CREATE TABLE op_records(id bigint PRIMARY KEY,firm bigint,kind text,body text);
 INSERT INTO op_records VALUES(1,1,'job37','{"status":"Pending","attempts":0,"next":0}')`);
  const jobs = (await Promise.all([claim(a), claim(b)])).filter(Boolean);
  assert.equal(jobs.length, 1);
  const expire = () =>
    a.query(
      "UPDATE op_records SET body=jsonb_set(body::jsonb,'{next}','0')::text",
    );
  await expire();
  assert(await work(b));
  assert.equal(await finish(a, jobs[0], []), 0);
  const current = async () =>
    JSON.parse((await a.query("SELECT body FROM op_records")).rows[0].body);
  assert.deepEqual((await current()).summary, [{ stage: "New", count: "1" }]);
  await a.query(
    "UPDATE op_records SET body=jsonb_set(body::jsonb,'{status}','\"Pending\"')::text",
  );
  for (let i = 0; i < 2; i++) {
    await expire();
    await finish(b, await claim(b), null);
  }
  assert.equal((await current()).status, "Review");
  console.log(
    "Concurrent claim, stale completion, tenant counts and retry limit passed",
  );
} finally {
  await a.query("DROP SCHEMA " + schema + " CASCADE");
  await a.end();
  await b.end();
}
