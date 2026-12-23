import pg from "pg";
import { randomUUID } from "node:crypto";
import { pgSettings } from "./database.js";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
export async function connect(config = pgSettings()) {
  const schema = config?.schema || "pillar";
  if (!config || !/^[a-z][a-z0-9_]{0,55}$/.test(schema))
    throw Error("Check CRM_PG_FILE");
  const db = new pg.Client({
    ...config,
    statement_timeout: 15000,
    connectionTimeoutMillis: 5000,
  });
  await db.connect();
  await db.query("SET search_path TO " + schema + ",pg_catalog");
  return db;
}
export async function claim(db) {
  const token = randomUUID();
  const result = await db.query(
    `WITH candidate AS (
 SELECT o.id FROM op_records o JOIN firms f ON f.id=o.firm
 WHERE f.paused=0 AND kind='job37' AND body::jsonb->>'status' IN ('Pending','Running')
 AND (body::jsonb->>'next')::bigint <= extract(epoch from clock_timestamp())*1000
 ORDER BY o.id FOR UPDATE OF o SKIP LOCKED LIMIT 1)
 UPDATE op_records j SET body=(body::jsonb || jsonb_build_object('status', CASE WHEN (body::jsonb->>'attempts')::int>=4 THEN 'Review' ELSE 'Running' END,'attempts',(body::jsonb->>'attempts')::int+1,'token',$1::text,'next',floor(extract(epoch from clock_timestamp())*1000)+60000))::text
 FROM candidate c WHERE j.id=c.id RETURNING j.*`,
    [token],
  );
  const row = result.rows[0];
  if (row && JSON.parse(row.body).status === "Running")
    return { ...row, token };
}
export async function finish(db, job, summary) {
  const attempts = JSON.parse(job.body).attempts;
  const status = summary ? "Done" : attempts >= 4 ? "Review" : "Pending";
  return (
    await db.query(
      `UPDATE op_records SET body=((body::jsonb-'token') || $3::jsonb || jsonb_build_object('next',floor(extract(epoch from clock_timestamp())*1000)+$4::int))::text
 WHERE id=$1 AND kind='job37' AND body::jsonb->>'token'=$2 AND body::jsonb->>'status'='Running' AND (body::jsonb->>'next')::bigint>extract(epoch from clock_timestamp())*1000`,
      [
        job.id,
        job.token,
        JSON.stringify({ status, summary }),
        1000 * 2 ** attempts,
      ],
    )
  ).rowCount;
}
export async function work(db) {
  const job = await claim(db);
  if (!job) return false;
  let rows;
  try {
    rows = (
      await db.query(
        "SELECT stage,count(*) AS count FROM prospects WHERE firm=$1 AND source<>'Erased' GROUP BY stage ORDER BY stage",
        [job.firm],
      )
    ).rows;
  } catch {
    await finish(db, job, null);
    return false;
  }
  await finish(db, job, rows);
  return true;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const db = await connect();
  try {
    do {
      if (!(await work(db)) && !process.argv.includes("--once"))
        await sleep(3000);
    } while (!process.argv.includes("--once"));
  } finally {
    await db.end();
  }
}
