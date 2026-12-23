import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  hkdfSync,
} from "node:crypto";
import { providers, adapters } from "./social-providers.js";
import { permits } from "./monetization.js";

const nonce = () => randomBytes(32).toString("hex");
const date = (t) => new Date(t + 19800000).toISOString().slice(0, 10);
const target = (l, ch) =>
  l && { Instagram: l.ig, Facebook: l.page, YouTube: l.channel }[ch];
const provider = (ch) => (ch === "YouTube" ? "youtube" : "meta");
const video = (f) => permits(f, "service_video");
const posts = (f) => permits(f, "service_social");
export function socialEngine({
  one,
  all,
  run,
  tx,
  firm,
  ops,
  now,
  check,
  options,
  scope,
}) {
  const api = adapters(options, now),
    pending = new Map(),
    files = new Map();
  const publishing = () => options.social?.publish === true;
  const active = (f) =>
    f && !f.paused && f.plan !== "Free" && (!f.expires || f.expires > now());
  const owner = (id, user) =>
    !!one(
      "SELECT role FROM members WHERE firm=? AND user=? AND role='Owner'",
      id,
      user,
    );
  const db = (f) => ops.context(f, { id: null }, true, null);
  const allowed = (f, p, r) =>
    active(f) &&
    api.enabled(p) &&
    (!r.ads || permits(f, "service_ads")) &&
    (!r.page || posts(f) || video(f)) &&
    (p !== "youtube" || video(f));
  function key(id, p) {
    return hkdfSync(
      "sha256",
      options.mfaKey,
      "pillar-social-v1",
      id + "/" + p,
      32,
    );
  }
  function pack(id, p, link) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key(id, p), iv);
    return Buffer.concat([
      iv,
      c.update(JSON.stringify(link)),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64");
  }
  function unpack(id, r) {
    const b = Buffer.from(r.sealed, "base64"),
      c = createDecipheriv("aes-256-gcm", key(id, r.ref), b.subarray(0, 12));
    c.setAuthTag(b.subarray(-16));
    return JSON.parse(
      Buffer.concat([c.update(b.subarray(12, -16)), c.final()]),
    );
  }
  function prune() {
    for (const map of [files, pending])
      for (const [k, x] of map) if (x.until <= now()) map.delete(k);
  }
  function revoke(f, p) {
    for (const [k, r] of pending)
      if (r.id === f.id && r.provider === p) pending.delete(k);
    for (const [k, x] of files)
      if (x.id === f.id && x.provider === p) files.delete(k);
    const d = db(f);
    for (const x of d.many("creative"))
      if (x.direct?.provider === p && x.status === "Scheduled")
        d.update("creative", x, { direct: null, live: false });
    run(
      "DELETE FROM op_records WHERE firm=? AND kind='socialLink' AND ref=?",
      f.id,
      p,
    );
  }
  function act(f, u, b, h) {
    const id = f.id,
      d = db(f),
      p = b.provider,
      ctx = scope(f);
    if (b.op === "state") {
      const links = providers.map((ref) => {
        const r = d.rec("socialLink", ref);
        return {
          ref,
          ready: api.enabled(ref),
          connected: !!r,
          page: r?.page,
          ig: r?.ig,
          username: r?.username,
          ads: r?.ads,
          name: r?.name,
          channel: r?.channel,
          account: r?.accountName,
          last: r?.last,
          next: r?.next,
          error: r?.error,
          expires: ref === "meta" ? r?.expires : null,
          revision: r?.revision,
        };
      });
      const queue = d
        .many("creative")
        .filter(
          (x) =>
            ["Instagram", "Facebook", "YouTube"].includes(x.channel) &&
            x.file &&
            ["Scheduled", "Sending", "Accepted", "Review delivery"].includes(
              x.status,
            ) &&
            ctx.entitled(d.rec("campaign", x.campaign)),
        )
        .map((x) => {
          const l = links.find((y) => y.ref === provider(x.channel));
          return {
            ref: x.ref,
            rev: x.rev,
            due: x.due,
            channel: x.channel,
            title: x.headline,
            status: x.status,
            direct: !!x.direct,
            live: x.live,
            remote: x.remote,
            visibility: x.visibility,
            destination: x.direct?.destination || target(l, x.channel),
            revision: l.revision,
          };
        })
        .sort((a, b) => b.due - a.due);
      const reports = [];
      for (const c of d.many("campaign")) {
        if (
          !c.active ||
          !c.services.includes("ads") ||
          !ctx.entitled(c) ||
          !["Meta", "Google"].includes(c.network)
        )
          continue;
        const link = links.find(
          (y) => y.ref === (c.network === "Meta" ? "meta" : "googleads"),
        );
        const r = d.rec("socialInsights", c.ref),
          m = ctx.metrics(c);
        const report = {
          name: c.name,
          network: c.network,
          external: c.external,
          leads: m.leads,
          bookings: m.bookings,
        };
        if (r && r.revision === link.revision) {
          const leads = one(
            "SELECT COUNT(DISTINCT lead) AS total FROM ad_events WHERE firm=? AND network=? AND campaign=? AND at>=? AND at<=?",
            id,
            c.network,
            c.external,
            Date.parse(r.since + "T00:00:00+05:30"),
            r.synced,
          ).total;
          Object.assign(report, {
            since: r.since,
            until: r.until,
            views: r.views,
            clicks: r.clicks,
            spend: r.spend,
            matched: r.matched,
            windowLeads: Number(leads),
            cpl: +leads ? Math.round(r.spend / leads) : null,
          });
        }
        reports.push(report);
      }
      return {
        links,
        queue,
        reports,
        paid: !!active(f),
        publish: publishing(),
      };
    }
    if (b.op === "arm" || b.op === "disarm") {
      const x = d.rec("creative", String(b.ref));
      check(
        x &&
          x.status === "Scheduled" &&
          x.due > now() &&
          x.rev === Number(b.rev) &&
          x.file,
      );
      const direct = b.op === "arm";
      let binding = null;
      if (direct) {
        const ref = provider(x.channel),
          l = d.rec("socialLink", ref),
          c = d.rec("campaign", x.campaign);
        check(
          publishing() &&
            l &&
            allowed(f, ref, l) &&
            owner(id, l.actor) &&
            (ref !== "meta" || l.expires > x.due) &&
            l.revision === b.revision &&
            target(l, x.channel) &&
            target(l, x.channel) === b.destination &&
            b.confirm === "PUBLISH" &&
            !x.live &&
            c.active &&
            ctx.entitled(c),
        );
        check(
          x.kind === "Reel" ? video(f) : posts(f) && x.channel !== "YouTube",
        );
        binding = {
          provider: ref,
          destination: b.destination,
          revision: l.revision,
          actor: u.id,
        };
      } else check(x.direct);
      d.update("creative", x, { direct: binding, live: direct });
      d.note(
        null,
        (direct ? "Direct delivery enabled · " : "Delivery disabled · ") +
          x.headline +
          " · owner #" +
          u.id,
      );
      return {};
    }
    check(providers.includes(p));
    if (b.op === "disconnect") {
      revoke(f, p);
      d.note(null, "Disconnected " + p + " · owner #" + u.id);
      return {};
    }
    if (b.op === "sync") {
      const l = d.rec("socialLink", p);
      check(l?.ads && allowed(f, p, l) && owner(id, l.actor));
      d.update("socialLink", l, { next: now() });
      return {};
    }
    check(b.op === "connect");
    const page = p === "meta" ? String(b.page || "").trim() : "",
      ads = p === "youtube" ? "" : String(b.ads || "").trim();
    check(
      (page || ads || p === "youtube") &&
        [page, ads].every((v) => !v || /^\d{1,30}$/.test(v)) &&
        allowed(f, p, { page, ads }),
      "Check numeric account IDs, plan and provider configuration.",
    );
    prune();
    for (const [k, r] of pending)
      if (r.id === id && r.provider === p) pending.delete(k);
    const cookie = nonce(),
      r = {
        id,
        h,
        actor: u.id,
        page,
        ads,
        provider: p,
        state: nonce(),
        verifier: nonce(),
        until: now() + 300000,
        leads: !!page && options.marketing?.[id]?.useOAuth === true,
      };
    pending.set(cookie, r);
    return { url: api.start(r), cookie };
  }
  async function callback(p, cookie, q) {
    const r = pending.get(cookie);
    const valid = () =>
      r &&
      pending.get(cookie) === r &&
      r.provider === p &&
      r.until > now() &&
      owner(r.id, r.actor) &&
      allowed(firm(r.id), p, r) &&
      one(
        "SELECT hash FROM sessions WHERE hash=? AND expires>? AND firm=? AND user=?",
        r.h,
        now(),
        r.id,
        r.actor,
      );
    check(
      valid() &&
        !r.started &&
        q.get("state") === r.state &&
        q.get("code") &&
        !q.has("error"),
    );
    r.started = true;
    try {
      const link = await api.connect(r, q.get("code"));
      check(Number.isFinite(link.expires) && link.expires > now());
      tx(() => {
        check(valid());
        const f = firm(r.id),
          d = db(f);
        revoke(f, p);
        const { access, pageToken, refresh, ...publicFields } = link;
        d.save("socialLink", p, null, null, {
          ...publicFields,
          sealed: pack(r.id, p, link),
          actor: r.actor,
          revision: nonce(),
          next: link.ads ? now() : null,
        });
        d.note(null, "Connected " + p + " · owner #" + r.actor);
      });
    } finally {
      pending.delete(cookie);
    }
  }
  function current(id, l) {
    const f = firm(id);
    return (
      allowed(f, l.ref, l) &&
      owner(id, l.actor) &&
      db(f).rec("socialLink", l.ref)?.revision === l.revision
    );
  }
  async function access(id, l) {
    check(current(id, l));
    const old = unpack(id, l),
      link = await api.refresh(l.ref, old);
    check(current(id, l));
    if (link !== old)
      tx(() => {
        const d = db(firm(id));
        d.update("socialLink", d.rec("socialLink", l.ref), {
          sealed: pack(id, l.ref, link),
          expires: link.expires,
        });
      });
    return link;
  }
  let busy = false;
  async function tick() {
    prune();
    if (busy || !options.social) return;
    busy = true;
    try {
      for (const row of all(
        "SELECT firm,ref FROM op_records WHERE kind='socialLink'",
      )) {
        const id = row.firm,
          p = row.ref,
          f = firm(id),
          d = db(f),
          l = d.rec("socialLink", p);
        if (!l?.ads || l.next > now() || !current(id, l)) continue;
        try {
          const since = date(now() - 6 * 86400000),
            until = date(now()),
            link = await access(id, l);
          const rows = await api.ads(p, link, since, until);
          tx(() => {
            if (!current(id, l)) return;
            const ctx = scope(firm(id)),
              synced = now();
            for (const c of d.many("campaign")) {
              if (
                !c.active ||
                !ctx.entitled(c) ||
                !c.services.includes("ads") ||
                c.network !== (p === "meta" ? "Meta" : "Google")
              )
                continue;
              const hits = rows.filter((x) => x.external === c.external),
                sum = (k) => hits.reduce((n, x) => n + x[k], 0);
              d.save(
                "socialInsights",
                c.ref,
                null,
                c.project,
                {
                  revision: l.revision,
                  since,
                  until,
                  synced,
                  matched: !!hits.length,
                  views: sum("views"),
                  clicks: sum("clicks"),
                  spend: sum("spend"),
                },
                true,
              );
            }
            d.update("socialLink", d.rec("socialLink", p), {
              last: synced,
              next: synced + 900000,
              error: false,
            });
          });
        } catch {
          if (current(id, l))
            tx(() =>
              d.update("socialLink", d.rec("socialLink", p), {
                next: now() + 300000,
                error: true,
              }),
            );
        }
      }
    } finally {
      busy = false;
    }
  }
  async function publish(id, r, c, media) {
    const a = r.direct,
      l = db(firm(id)).rec("socialLink", a.provider);
    function valid() {
      if (
        !publishing() ||
        !l ||
        a.revision !== l.revision ||
        !current(id, l) ||
        !owner(id, a.actor) ||
        target(l, r.channel) !== a.destination
      )
        return false;
      const f = firm(id),
        d = db(f),
        x = d.rec("creative", r.ref),
        campaign = d.rec("campaign", c.ref);
      return (
        x?.rev === r.rev &&
        x.status === "Sending" &&
        x.direct?.revision === l.revision &&
        campaign?.active &&
        scope(f).entitled(campaign)
      );
    }
    check(valid() && media);
    const link = await access(id, l);
    function host(bytes, mime) {
      check(valid());
      prune();
      check(
        [...files.values()].reduce(
          (total, file) => total + file.bytes.length,
          bytes.length,
        ) <=
          64 * 1024 * 1024,
      );
      const k = nonce();
      files.set(k, { id, provider: l.ref, bytes, mime, until: now() + 600000 });
      return options.origin + "/social-media/" + k;
    }
    return api.publish(link, r, media, host, valid);
  }
  function serve(req, res, k) {
    prune();
    const x = files.get(k);
    if (!x || !["GET", "HEAD"].includes(req.method)) {
      res.writeHead(404);
      return res.end();
    }
    const size = x.bytes.length,
      range = req.headers.range,
      m = range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = m ? Number(m[1]) : 0,
      end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (range && (!m || start > end)) {
      res.writeHead(416, { "Content-Range": "bytes */" + size });
      return res.end();
    }
    res.writeHead(range ? 206 : 200, {
      "Content-Type": x.mime,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      ...(range
        ? { "Content-Range": "bytes " + start + "-" + end + "/" + size }
        : {}),
    });
    res.end(
      req.method === "HEAD" ? undefined : x.bytes.subarray(start, end + 1),
    );
  }
  function pageToken(id, page) {
    const f = firm(Number(id)),
      l = f && db(f).rec("socialLink", "meta");
    if (
      l?.leads &&
      l.page === String(page) &&
      l.expires > now() &&
      current(f.id, l)
    )
      return unpack(f.id, l).pageToken;
  }
  return { act, callback, tick, publish, serve, pageToken, current, access };
}
