// Standalone loopback preview. No channel, email, payment or other operator credentials loaded.
import { previewDelivery } from "./verification.js";
import { app } from "./server.js";
import { migrate } from "./migrate.js";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
const host = resolve(".private/stage34");
const postgres = {
  host,
  port: 57434,
  database: "postgres",
  user: "stage_owner",
  schema: "pillar_staging",
};
const db = new pg.Client(postgres);
await db.connect();
try {
  const result = await db.query(
    "SELECT current_setting('data_directory') AS root, to_regnamespace($1) IS NOT NULL AS installed",
    [postgres.schema],
  );
  if (result.rows[0].root !== host + "/db")
    throw Error("Expected local staging cluster");
  if (!result.rows[0].installed) await migrate(postgres);
} finally {
  await db.end();
}
const file = host + "/preview.key";
if (!existsSync(file))
  writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
const { server } = app(":memory:", Date.now, {
  postgres,
  signupDelivery: previewDelivery(host + "/Signup-preview.txt"),
  mfaKey: readFileSync(file),
  staging: true,
  packageOnly: true,
  transport: async () => {
    throw Error("Offline staging");
  },
});
server.listen(57134, "127.0.0.1", () =>
  console.log("Local staging preview at http://127.0.0.1:57134"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close());
