import { app } from "./server.js";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const { server, factoryTick } = app(":memory:", Date.now, {
  manualFactory: true,
  mfaKey: randomBytes(32),
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
let cookie = "",
  workspace;
async function call(action, data = {}) {
  const r = await fetch(origin + "/api/" + action, {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json" },
    body: JSON.stringify({ workspace, ...data }),
  });
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  const v = await r.json();
  assert(r.ok, v.error);
  return v;
}
try {
  await call("signup", {
    email: "factory@example.test",
    company: "Pillar Demo",
    password: "example-owner-26",
    trial: true,
  });
  const state = await call("state");
  workspace = state.f.id;
  const project = (
    await call("crm", { op: "project", name: "Pillar Demo Residences" })
  ).id;
  const { ref: campaign } = await call("growth", {
    op: "create",
    network: "Organic",
    name: "Demo month",
    external: "factory26",
    project,
    editor: state.u.id,
    budget: 5000,
    posts: 15,
    reels: 12,
    social: true,
    video: true,
    ads: true,
  });
  await call("growth", {
    op: "brief",
    campaign,
    audience: "Homebuyers",
    goal: "Provide a practical tip for planning a site visit",
    access: "None",
  });
  await call("factory", {
    op: "create",
    campaign,
    format: "Both",
    channel: "Instagram",
    start: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    cap: 3000,
  });
  const dir = ".private/factory-samples/";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (let n = 0; n < 27; n++) {
    await factoryTick();
    const b = (await call("factory", { op: "state" })).batches[0];
    const x = b.slots[n];
    assert(x.creative, x.error || x.status);
    const result = await call("growth", {
      op: "file",
      campaign,
      ref: x.creative,
      rev: 1,
    });
    const bytes = Buffer.from(result.download, "base64");
    assert(bytes.length > 5000);
    await writeFile(
      dir + "day-" + x.day + (x.kind === "Post" ? ".png" : ".mp4"),
      bytes,
    );
    console.log(x.day, x.kind, x.copy.engine, bytes.length);
    if (n === 26) {
      assert.equal(b.status, "Ready");
      await writeFile(
        dir + "calendar.json",
        JSON.stringify(
          b.slots.map((x) => ({
            day: x.day,
            kind: x.kind,
            arm: x.arm,
            topic: x.topic,
            body: x.copy.body,
            cta: x.copy.cta,
            engine: x.copy.engine,
          })),
          null,
          2,
        ),
      );
    }
  }
  console.log("27 rendered assets passed");
} finally {
  server.close();
}
