import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import twilio from "twilio";
import { app } from "./server.js";
import { analyze, classifyFile } from "./communication.js";
const sid = "AC" + "1".repeat(32),
  callSid = "CA" + "2".repeat(32),
  phone = "919000001234",
  token = "testing",
  base = "https://voice.example.test";
async function fixture(t, opts = {}) {
  let time = Date.now(),
    sent = [];
  const hosted = !!opts.origin;
  const { server, voiceTick } = app(":memory:", () => time, {
    mfaKey: randomBytes(32),
    classify: async () => ({}),
    voiceClient: {
      calls: {
        create: async (data) => {
          sent.push(data);
          return { sid: callSid };
        },
      },
    },
    transcribe: async () => "2 BHK 60 lakh need loan and site visit",
    ...opts,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const url = "http://127.0.0.1:" + server.address().port,
    origin = opts.origin || url;
  const post = async (path, body, headers = {}) => {
    const { request } = await import("node:http");
    return new Promise((resolve, reject) => {
      const req = request(
        url + path,
        {
          method: "POST",
          headers: {
            origin,
            host: new URL(origin).host,
            "content-type": "application/json",
            ...headers,
          },
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () =>
            resolve({ status: res.statusCode, headers: res.headers, text }),
          );
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  };
  function client() {
    let cookie = "";
    return async (route, data = {}, status = 200) => {
      const r = await post("/api/" + route, JSON.stringify(data), { cookie });
      if (r.headers["set-cookie"])
        cookie = r.headers["set-cookie"][0].split(";")[0];
      assert.equal(
        r.status,
        status,
        route + " " + data.op + " " + r.text.slice(0, 170),
      );
      return JSON.parse(r.text);
    };
  }
  const a = client();
  await a("signup", {
    company: "Demo",
    email: "sales@example.test",
    password: "synthetic-21-password",
    trial: true,
  });
  const state = () => a("state"),
    workspace = (await state()).f.id;
  const crm = (op, data) => a("crm", { op, workspace, ...data });
  const comm = (op, data = {}, status = 200) =>
    a("comm", { op, workspace, ...data }, status);
  const { id: project } = await crm("project", { name: "Blue Park" });
  await crm("unit", {
    project,
    label: "E-02",
    layout: "2 BHK",
    price: 5000000,
  });
  const { id: lead } = await crm("lead", { name: "Buyer", phone });
  const start = {
    lead,
    lang: "en-IN",
    live: hosted,
    consent: true,
    confirm: "CALL",
    evidence: "Requested demo",
    record: true,
  };
  return {
    url,
    voiceTick,
    start,
    comm,
    post,
    crm,
    state,
    a,
    workspace,
    client,
    lead,
    project,
    sent,
    now: () => time,
    advance: (n) => (time += n),
  };
}
test("voice inventory, Hindi budget, explicit keypad confirmation, STOP and workspace isolation", async (t) => {
  const { comm, client, state, start, workspace, a } = await fixture(t);
  await comm("start", { ...start, live: true }, 409);
  const { ref } = await comm("start", { ...start, lang: "hi-IN" });
  const ask = (text, keypad = false) => comm("turn", { ref, text, keypad });
  const r = await ask("मुझे ६० लाख में दो बीएचके चाहिए");
  assert.match(r.lines[0].answer, /E-02/);
  await ask("visit tomorrow");
  await ask("confirm");
  assert.equal((await state()).crm.tours.length, 0);
  await ask("visit tomorrow");
  await ask("CONFIRM", true);
  assert.equal((await state()).crm.tours.length, 1);
  assert.equal((await ask("do not call")).status, "Stopped");
  await comm("start", start, 409);
  const b = client();
  await b("signup", {
    company: "Other",
    email: "other@example.test",
    password: "synthetic-21-password",
    trial: true,
  });
  await b(
    "comm",
    { workspace: (await b("state")).f.id, op: "turn", ref, text: "hello" },
    403,
  );
  await a("comm", { op: "state", workspace: 999 }, 403);
});
test("post-call analysis, consent and native preview journey through receipt", async (t) => {
  const { comm, crm, state, lead, now } = await fixture(t);
  assert.equal(analyze("मुझे ८० लाख में घर, लोन चाहिए").budget, "80 लाख");
  assert.equal(classifyFile("Net salary"), "Income proof");
  await comm("install");
  await comm("install");
  assert.equal((await state()).automation.flows.length, 17);
  await comm("record", { lead, bytes: "QQ==" }, 403);
  const r = await comm("record", { lead, bytes: "QQ==", consent: true });
  assert.deepEqual(r.analysis.objections, ["Finance"]);
  const unit = (await state()).crm.units[0].id;
  const { id: deal } = await crm("book", {
    unit,
    lead,
    price: 5000000,
    due: now() + 86400000,
  });
  await crm("payment", {
    deal,
    amount: 50000,
    reference: "UPI-1",
    method: "Bank",
  });
  const automation = (await state()).automation;
  for (const event of [
    "RecordingAnalyzed",
    "BookingConfirmed",
    "PaymentReceived",
  ])
    assert(
      automation.runs.some((x) => x.event === event),
      event,
    );
  assert(!automation.deliveries.some((x) => x.status === "Pending"));
});
const voice = {
  sid,
  token,
  from: "+15555550123",
  live: true,
  firm: 1,
  allow: ["+" + phone],
};
test("Twilio adapter, signed speech turns, duplicate webhook, recorded call and review", async (t) => {
  const { voiceTick, comm, start, post, sent } = await fixture(t, {
    origin: base,
    voice,
    voiceFetch: async () => new Response("test"),
  });
  await comm("start", { ...start, consent: false }, 403);
  const { ref } = await comm("start", start);
  await voiceTick();
  await voiceTick();
  assert.equal(sent.length, 1);
  async function hook(part, data = {}, invalid = false) {
    const path = "/voice/" + ref + "/" + part;
    const p = { AccountSid: sid, CallSid: callSid, To: "+" + phone, ...data };
    const sig = twilio.getExpectedTwilioSignature(token, base + path, p);
    const r = await post(path, new URLSearchParams(p).toString(), {
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": invalid ? "bad" : sig,
    });
    assert.equal(r.status, invalid ? 403 : 200, r.text);
    return r.text;
  }
  await hook("answer", {}, true);
  assert.match(await hook("answer"), /Gather/);
  for (let i = 0; i < 2; i++)
    assert.match(
      await hook(0, { SpeechResult: "2 bhk under 60 lakh" }),
      /E-02/,
    );
  await hook("status", { CallStatus: "completed", CallDuration: "55" });
  await hook("recording", {
    RecordingSid: "RE" + "3".repeat(32),
    RecordingStatus: "completed",
  });
  await voiceTick();
  const s = await comm("state");
  assert.equal(s.calls[0].seconds, 55);
  assert.equal(s.calls[0].lines.length, 1);
  assert.equal(s.calls[0].review, "Analyzed");
  assert.equal(s.reviews.length, 1);
});
test("signed WhatsApp PDF routes to one loan file only after review", async (t) => {
  const wa = {
    firm: 1,
    secret: "demo",
    verify: "test",
    version: "v99.0",
    number: "54321",
    token: "test",
  };
  const pdf = "%PDF-1.4\nsynthetic\n%%EOF";
  const transport = async (url) =>
    String(url).includes("graph.facebook")
      ? Response.json({
          url: "https://lookaside.fbsbx.com/fixture",
          file_size: pdf.length,
        })
      : new Response(pdf);
  const { post, comm, now, crm, state, lead, a, workspace } = await fixture(t, {
    wa,
    transport,
  });
  const unit = (await state()).crm.units[0].id;
  const { id: deal } = await crm("book", {
    lead,
    unit,
    price: 5000000,
    due: now() + 86400000,
  });
  await a("erp", {
    workspace,
    op: "loan",
    deal,
    bank: "Loan Bank",
    employment: "Salaried",
    rate: 0.5,
  });
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: wa.number },
              messages: [
                {
                  id: "wamid1",
                  from: phone,
                  timestamp: String(Math.floor(now() / 1000)),
                  type: "document",
                  document: { id: "123" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await post("/whatsapp", body, {
          "x-hub-signature-256":
            "sha256=" +
            createHmac("sha256", wa.secret).update(body).digest("hex"),
        })
      ).status,
      200,
    );
  const s = await comm("state");
  assert.equal(s.docs.length, 1);
  assert.equal(s.docs[0].status, "Review");
  assert.equal(
    Buffer.from(
      (await comm("file", { ref: "wamid1" })).download,
      "base64",
    ).toString(),
    pdf,
  );
  const data = {
    ref: "wamid1",
    loan: s.loans[0].ref,
    document: s.loans[0].missing[0],
  };
  await comm("attach", data);
  await comm("attach", data, 403);
  assert(!(await comm("state")).loans[0].missing.includes(data.document));
});
test("missed callback replay schedules exactly one follow-up and one preview run", async (t) => {
  const { comm, voiceTick, start, post, state } = await fixture(t, {
    origin: base,
    voice,
  });
  await comm("install");
  const { ref } = await comm("start", start);
  await voiceTick();
  const path = "/voice/" + ref + "/status",
    p = { AccountSid: sid, CallSid: callSid, CallStatus: "no-answer" };
  const sig = twilio.getExpectedTwilioSignature(token, base + path, p);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await post(path, new URLSearchParams(p).toString(), {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": sig,
        })
      ).status,
      200,
    );
  const s = await state();
  assert(s.crm.leads[0].follow);
  assert.equal(
    s.automation.runs.filter((x) => x.event === "CallMissed").length,
    1,
  );
  assert.equal((await comm("state")).calls[0].status, "Missed");
});
test("live call rechecks consent at dispatch after STOP on WhatsApp", async (t) => {
  const wa = {
    firm: 1,
    secret: "demo",
    verify: "test",
    version: "v99.0",
    number: "54321",
    token: "test",
  };
  const { comm, voiceTick, start, post, sent, advance, now } = await fixture(
    t,
    { origin: base, voice, wa },
  );
  await comm("start", { ...start, due: now() + 120000 });
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: wa.number },
              messages: [
                {
                  id: "stop1",
                  from: phone,
                  timestamp: String(Math.floor(now() / 1000)),
                  type: "text",
                  text: { body: "STOP" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(
    (
      await post("/whatsapp", body, {
        "x-hub-signature-256":
          "sha256=" +
          createHmac("sha256", wa.secret).update(body).digest("hex"),
      })
    ).status,
    200,
  );
  advance(125000);
  await voiceTick();
  assert.equal(sent.length, 0);
  assert.equal((await comm("state")).calls[0].status, "Suppressed");
});
test("uncertain provider result is held for review and never redialled", async (t) => {
  let attempts = 0;
  const { comm, voiceTick, start } = await fixture(t, {
    origin: base,
    voice,
    voiceClient: {
      calls: {
        create: async () => {
          attempts++;
          throw Error("timeout");
        },
      },
    },
  });
  await comm("start", start);
  await voiceTick();
  await voiceTick();
  assert.equal((await comm("state")).calls[0].status, "Review");
  assert.equal(attempts, 1);
});
test("Exotel connects an agent once and distinguishes submission from completion", async (t) => {
  const attempts = [];
  const { comm, start, voiceTick, sent } = await fixture(t, {
    origin: base,
    voice: {
      ...voice,
      provider: "exotel",
      sid: "demo",
      key: "test",
      agent: "+15555550125",
    },
    voiceFetch: async (url, opts) => {
      attempts.push([url, opts]);
      return Response.json({ Call: { Sid: "example" } });
    },
  });
  await comm("start", { ...start, record: true }, 409);
  await comm("start", { ...start, record: false });
  await voiceTick();
  await voiceTick();
  assert.equal(sent.length, 0);
  assert.equal(attempts.length, 1);
  const [url, { body }] = attempts[0];
  assert.equal(
    url,
    "https://api.exotel.com/v1/Accounts/demo/Calls/connect.json",
  );
  assert.equal(body.get("To"), "+" + phone);
  assert.equal(body.get("Record"), "false");
  assert.equal((await comm("state")).calls[0].status, "Submitted");
});

for (const speaker of ["hm_omega", "indic:female", "indic:male"])
  test(
    speaker +
      " renders Twilio disclosure and speech, with expiring private phone audio",
    {
      skip:
        (speaker === "hm_omega"
          ? process.env.TEST_KOKORO
          : process.env.TEST_LIVE_INDIC) !== "yes",
    },
    async (t) => {
      const { comm, voiceTick, post, start, sent, url, advance, crm, state } =
        await fixture(t, { voice, origin: base });
      await comm("start", { ...start, speaker: "bad" }, 400);
      const { ref } = await comm("start", {
        ...start,
        speaker,
        lang: "hinglish",
      });
      if (speaker.startsWith("indic"))
        await comm("start", { ...start, speaker, lang: "en-IN" }, 400);
      const before = performance.now();
      await voiceTick();
      const dial = performance.now();
      assert.equal(sent.length, 1);
      let nextClip;
      async function turn(part, extra = {}) {
        const path = "/voice/" + ref + "/" + part;
        const params = {
          AccountSid: sid,
          CallSid: callSid,
          To: "+" + phone,
          ...extra,
        };
        const r = await post(path, new URLSearchParams(params).toString(), {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": twilio.getExpectedTwilioSignature(
            token,
            base + path,
            params,
          ),
        });
        assert.equal(r.status, 200);
        assert.match(r.text, /<Play>/);
        assert.doesNotMatch(r.text, /<Say>/);
        nextClip = [...r.text.matchAll(/<Play>(.*?)<\/Play>/g)][1]?.[1];
        return new URL(r.text.match(/<Play>(.*?)<\/Play>/)[1]).pathname;
      }
      const read = async (path, status = 200) => {
        const { get } = await import("node:http");
        const r = await new Promise((resolve, reject) =>
          get(url + path, { headers: { host: new URL(base).host } }, (res) => {
            const chunks = [];
            res.on("data", (x) => chunks.push(x));
            res.on("end", () =>
              resolve(
                new Response(Buffer.concat(chunks), {
                  headers: res.headers,
                  status: res.statusCode,
                }),
              ),
            );
          }).on("error", reject),
        );
        assert.equal(r.status, status);
        if (status === 200) {
          const bytes = Buffer.from(await r.arrayBuffer());
          assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
          assert.equal(bytes.readUInt32LE(24), 8000);
          assert.ok(bytes.length > 9000);
          assert.match(r.headers.get("cache-control"), /no-store/);
          return bytes;
        }
      };
      const intro = await turn("answer");
      const greeting = await read(intro);
      const answered = performance.now();
      const reply = await turn(0, { SpeechResult: "2 bhk under 60 lakh" });
      const wav = await read(reply);
      if (speaker.startsWith("indic")) {
        console.log(
          speaker,
          "pre-dial, intro, inventory ms",
          [dial - before, answered - dial, performance.now() - answered].map(
            Math.round,
          ),
        );
        assert.ok(wav.length > 100000);
        if (process.env.EXPORT_CALL_DEMO === "yes") {
          const fs = await import("node:fs");
          const path =
            "../output/Pillar-Instant-Calls/" +
            (speaker.endsWith("female") ? "Divya" : "Rohit");
          fs.writeFileSync(path + "-intro.wav", greeting);
          fs.writeFileSync(path + "-reply.wav", wav);
        }
      }
      await read(intro, 404);
      let step = 1;
      if (speaker.startsWith("indic")) {
        await crm("price", {
          unit: (await state()).crm.units[0].id,
          price: 5500000,
        });
        const startTime = performance.now();
        const hold = await turn(step++, {
          SpeechResult: "2 bhk under 60 lakh",
        });
        const prefix = await read(hold);
        assert.ok(prefix.length > 50000);
        assert.ok(nextClip);
        const wait = performance.now();
        const suffix = await read(new URL(nextClip).pathname);
        const fresh = Buffer.concat([prefix, suffix.subarray(44)]);
        fresh.writeUInt32LE(fresh.length - 8, 4);
        fresh.writeUInt32LE(fresh.length - 44, 40);
        console.log(
          speaker,
          "prefix, updated price, prefix duration ms",
          Math.round(wait - startTime),
          Math.round(performance.now() - wait),
          Math.round((prefix.length - 44) / 16),
        );
        assert.notDeepEqual(fresh, wav);
        const call = (await comm("state")).calls[0];
        assert.match(call.lines.at(-1).answer, /55,00,000/);
        assert.equal(call.status, "Connected");
        assert.ok(fresh.length > 100000);
        if (process.env.EXPORT_CALL_DEMO === "yes")
          (await import("node:fs")).writeFileSync(
            "../output/Pillar-Instant-Calls/" +
              (speaker.endsWith("female") ? "Divya" : "Rohit") +
              "-updated.wav",
            fresh,
          );
      }
      const end = await turn(step, { Digits: "9" });
      await read(reply, 404);
      await read(end);
      advance(46000);
      await read(end, 404);
      assert.equal((await comm("state")).calls[0].status, "Stopped");
    },
  );
