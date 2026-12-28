// Synthetic fixtures for the dedicated local demo database only.
import { randomBytes, scryptSync } from "node:crypto";
export const DEMO_APPLICATION_ID = 0x5041444d;
export const DEMO_EMAIL = "presenter@pillar-demo.example.test";
export const DEMO_PASSWORD = "PillarDemo-Only-2026!";
export const DEMO_WORKSPACE = "Pillar Demo";
const day = 86400000;
const date = t => new Date(t + 19800000).toISOString().slice(0, 10);
export function assertDemoDatabase(db) {
  const id = db.prepare("PRAGMA application_id").get().application_id;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  if (id !== DEMO_APPLICATION_ID && (id !== 0 || tables.length))
    throw Error("This is not an empty or marked Performance Ads demo database. No data was seeded.");
}
export function seedPerformanceDemo(db, now = Date.now()) {
  assertDemoDatabase(db);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("PRAGMA application_id=" + DEMO_APPLICATION_ID);
    let user = db.prepare("SELECT id,admin FROM users WHERE email=?").get(DEMO_EMAIL);
    if (user?.admin) throw Error("Demo owner must not be a platform administrator.");
    if (!user) {
      const salt = randomBytes(32).toString("hex");
      const hash = scryptSync(DEMO_PASSWORD, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
      user = { id: Number(db.prepare("INSERT INTO users(email,salt,hash,admin) VALUES(?,?,?,0)").run(DEMO_EMAIL, salt, hash).lastInsertRowid) };
    }
    let firm = db.prepare("SELECT id FROM firms WHERE name=?").get(DEMO_WORKSPACE);
    if (!firm) firm = { id: Number(db.prepare("INSERT INTO firms(name,created,plan,expires) VALUES(?,?,'Growth',NULL)").run(DEMO_WORKSPACE, now).lastInsertRowid) };
    if (db.prepare("SELECT id FROM firms WHERE id<>? LIMIT 1").get(firm.id) ||
        db.prepare("SELECT id FROM users WHERE id<>? LIMIT 1").get(user.id))
      throw Error("The demo database must contain only its synthetic workspace and owner.");
    db.prepare("INSERT OR IGNORE INTO members(firm,user,role) VALUES(?,?,'Owner')").run(firm.id, user.id);
    let project = db.prepare("SELECT id FROM items WHERE firm=? AND kind='projects' AND name=?").get(firm.id, "Demo Azure Gardens");
    if (!project) project = { id: Number(db.prepare("INSERT INTO items(firm,kind,name,created) VALUES(?,'projects',?,?)").run(firm.id, "Demo Azure Gardens", now).lastInsertRowid) };
    const put = (kind, ref, body) => db.prepare("INSERT INTO op_records(firm,kind,ref,lead,project,body,at) VALUES(?,?,?,NULL,?,?,?) ON CONFLICT(firm,kind,ref) DO UPDATE SET body=excluded.body,at=excluded.at").run(firm.id, kind, ref, project.id, JSON.stringify(body), now);
    const revision = "demo-meta-synthetic-v1";
    put("campaign", "demo-meta-campaign-v1", {
      name: "Demo data - Azure Gardens Meta campaign", network: "Meta",
      external: "demo-meta-ad-0001", editor: user.id, services: ["ads"],
      budget: 2205000, posts: 0, reels: 0, active: true, brief: null, demo: true,
    });
    put("socialLink", "meta", {
      ads: "demo-meta-account-0001", accountName: "Demo data - synthetic Meta account",
      revision, actor: user.id, last: now, next: null, error: false,
      demo: true, write: false,
    });
    const impressions = [8200, 9100, 10500, 9800, 12000, 11300, 12600];
    const clicks = [102, 118, 136, 121, 157, 148, 171];
    const spendINR = [820, 910, 1050, 980, 1200, 1130, 1260];
    const daily = impressions.map((views, i) => ({ date: date(now - (6 - i) * day), views, clicks: clicks[i], spend: spendINR[i] * 100 }));
    const sum = key => daily.reduce((total, row) => total + row[key], 0);
    put("socialInsights", "demo-meta-campaign-v1", {
      revision, since: daily[0].date, until: daily[6].date, synced: now,
      matched: true, views: sum("views"), clicks: sum("clicks"), spend: sum("spend"),
      daily, demo: true,
    });
    db.exec("COMMIT");
    return { workspace: firm.id, user: user.id, project: project.id };
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}
