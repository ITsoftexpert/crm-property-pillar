import { randomBytes, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
const form = (o) => new URLSearchParams(o);
const auth = (t) => ({ Authorization: "Bearer " + t });
const json = { "Content-Type": "application/json" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function requireValue(x) {
  if (!x) throw Error("Provider response incomplete");
  return x;
}
const digits = (v) => /^\d{1,30}$/.test(String(v));
export const providers = ["meta", "youtube", "googleads"];
export function prepareMedia(media, channel, kind) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.env.PILLAR_FACTORY_PYTHON || root + ".private/media18/bin/python",
      [root + "publish_media.py", channel, kind],
      {
        timeout: 20000,
        env: { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },
        maxBuffer: 8388608,
        encoding: "buffer",
      },
      (err, out) => (err ? reject(err) : resolve(out)),
    );
    child.stdin.on("error", () => {});
    child.stdin.end(Buffer.from(media.download, "base64"));
  });
}
export function adapters(options, now) {
  const cfg = options.social || {},
    transport = options.socialFetch || fetch;
  const ver = "v27.0",
    graph = "https://graph.facebook.com/" + ver + "/";
  const redirect = (p) => options.origin + "/oauth/social/" + p;
  const client = (p) => (p === "meta" ? cfg.meta : cfg.google);
  const googleToken = "https://oauth2.googleapis.com/token";
  const enabled = (p) =>
    !!(
      providers.includes(p) &&
      options.origin &&
      options.mfaKey &&
      client(p)?.id &&
      client(p)?.secret &&
      (p !== "googleads" || cfg.google.developerToken)
    );
  const credentials = (p) => ({
    client_id: client(p).id,
    client_secret: client(p).secret,
  });
  async function request(url, opts = {}) {
    const res = await transport(url, {
      ...opts,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    requireValue(res.ok);
    const body = await res.json();
    requireValue(body && !body.error);
    return body;
  }
  function start(r) {
    const p = r.provider,
      meta = p === "meta";
    const scope = meta
      ? [
          ...(r.page
            ? [
                "pages_show_list",
                "pages_read_engagement",
                "pages_manage_posts",
                "instagram_basic",
                "instagram_content_publish",
              ]
            : []),
          ...(r.ads
            ? [
                "ads_read",
                ...(cfg.performance?.[r.id]?.create === true &&
                cfg.performance[r.id].meta === r.ads
                  ? ["ads_management"]
                  : []),
              ]
            : []),
          ...(r.leads ? ["leads_retrieval"] : []),
        ].join(",")
      : p === "youtube"
        ? "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"
        : "https://www.googleapis.com/auth/adwords";
    const extra = meta
      ? {}
      : {
          access_type: "offline",
          prompt: "consent",
          code_challenge_method: "S256",
          code_challenge: createHash("sha256")
            .update(r.verifier)
            .digest("base64url"),
        };
    return (
      (meta
        ? "https://www.facebook.com/" + ver + "/dialog/oauth"
        : "https://accounts.google.com/o/oauth2/v2/auth") +
      "?" +
      form({
        client_id: client(p).id,
        response_type: "code",
        redirect_uri: redirect(p),
        state: r.state,
        scope,
        ...extra,
      })
    );
  }
  async function googleAccess(p, values) {
    const x = await request(googleToken, {
      method: "POST",
      body: form({ ...credentials(p), ...values }),
    });
    return {
      access: requireValue(x.access_token),
      expires: now() + Number(x.expires_in || 3600) * 1000,
      refresh: x.refresh_token,
    };
  }
  const googleReport = async (link, query) => {
    const headers = {
      ...auth(link.access),
      ...json,
      "developer-token": cfg.google.developerToken,
    };
    if (cfg.google.manager)
      headers["login-customer-id"] = String(cfg.google.manager);
    const body = await request(
      "https://googleads.googleapis.com/v26/customers/" +
        link.ads +
        "/googleAds:searchStream",
      { method: "POST", headers, body: JSON.stringify({ query }) },
    );
    requireValue(Array.isArray(body) && body.every((x) => !x.error));
    return body.flatMap((x) => x.results || []);
  };
  async function connect(r, code) {
    const p = r.provider;
    if (p === "meta") {
      const token = async (args) =>
        request(graph + "oauth/access_token", {
          method: "POST",
          body: form({ ...credentials(p), ...args }),
        });
      const short = await token({ redirect_uri: redirect(p), code });
      const user = await token({
        grant_type: "fb_exchange_token",
        fb_exchange_token: requireValue(short.access_token),
      });
      const access = requireValue(user.access_token);
      const link = {
        access,
        expires: now() + Number(user.expires_in || 5184000) * 1000,
        ads: r.ads,
        page: r.page,
        leads: r.leads,
        write: !!(
          r.ads &&
          cfg.performance?.[r.id]?.create === true &&
          cfg.performance[r.id].meta === r.ads
        ),
      };
      if (r.page) {
        const page = await request(
          graph +
            r.page +
            "?fields=id,name,access_token,instagram_business_account{id,username}",
          { headers: auth(access) },
        );
        requireValue(page.id === r.page && page.access_token);
        Object.assign(link, {
          pageToken: page.access_token,
          name: page.name,
          ig: page.instagram_business_account?.id,
          username: page.instagram_business_account?.username,
        });
      }
      if (r.ads) {
        const a = await request(
          graph + "act_" + r.ads + "?fields=account_id,currency,name",
          { headers: auth(access) },
        );
        requireValue(a.account_id === r.ads && a.currency === "INR");
        link.accountName = a.name;
      }
      return link;
    }
    const link = await googleAccess(p, {
      code,
      redirect_uri: redirect(p),
      grant_type: "authorization_code",
      code_verifier: r.verifier,
    });
    requireValue(link.refresh);
    if (p === "youtube") {
      const me = await request(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: auth(link.access) },
      );
      requireValue(me.items?.length === 1 && me.items[0].id);
      link.channel = me.items[0].id;
      link.name = me.items[0].snippet.title;
    } else {
      link.ads = r.ads;
      const rows = await googleReport(
        link,
        "SELECT customer.id, customer.currency_code, customer.descriptive_name FROM customer LIMIT 1",
      );
      const a = rows[0]?.customer;
      requireValue(a?.id === r.ads && a.currencyCode === "INR");
      link.accountName = a.descriptiveName;
    }
    return link;
  }
  async function refresh(p, link) {
    if (link.expires > now() + 120000) return link;
    requireValue(p !== "meta" && link.refresh);
    const updated = await googleAccess(p, {
      grant_type: "refresh_token",
      refresh_token: link.refresh,
    });
    return { ...link, ...updated, refresh: updated.refresh || link.refresh };
  }
  async function ads(p, link, since, until) {
    const rows = [];
    if (p === "googleads") {
      for (const row of await googleReport(
        link,
        "SELECT campaign.id, campaign.name, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '" +
          since +
          "' AND '" +
          until +
          "'",
      )) {
        rows.push({
          external: row.campaign.id,
          date: row.segments.date,
          views: +(row.metrics.impressions || 0),
          clicks: +(row.metrics.clicks || 0),
          spend: Math.round(Number(row.metrics.costMicros || 0) / 10000),
        });
      }
    } else {
      let after = "";
      for (let i = 0; i < 50; i++) {
        const q = form({
          fields: "ad_id,date_start,impressions,clicks,spend",
          level: "ad",
          time_increment: "1",
          time_range: JSON.stringify({ since, until }),
          limit: "500",
          ...(after ? { after } : {}),
        });
        const page = await request(
          graph + "act_" + link.ads + "/insights?" + q,
          { headers: auth(link.access) },
        );
        requireValue(Array.isArray(page.data));
        for (const r of page.data)
          rows.push({
            external: r.ad_id,
            date: r.date_start,
            views: +(r.impressions || 0),
            clicks: +(r.clicks || 0),
            spend: Math.round(Number(r.spend || 0) * 100),
          });
        if (!page.paging?.next) break;
        after = requireValue(page.paging.cursors?.after);
        requireValue(i < 49);
      }
    }
    for (const x of rows)
      requireValue(
        digits(x.external) &&
          x.date >= since &&
          x.date <= until &&
          [x.views, x.clicks, x.spend].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          ),
      );
    return rows;
  }
  async function publish(link, r, media, host, valid) {
    const video = r.kind === "Reel";
    const bytes = await (options.socialMedia || prepareMedia)(
      media,
      r.channel,
      r.kind,
    );
    const caption = [r.headline, r.caption, r.cta, r.brand, r.rera]
      .filter(Boolean)
      .join("\n\n");
    const send = (url, o) => {
      requireValue(valid());
      return request(url, o);
    };
    if (r.channel === "YouTube") {
      requireValue(video && link.channel);
      const boundary = "pillar" + randomBytes(18).toString("hex");
      const meta = {
        snippet: {
          title: (r.headline.slice(0, 88) + " #Shorts").replace(/[<>]/g, ""),
          description: caption.replace(/[<>]/g, ""),
          categoryId: "22",
        },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      };
      const body = Buffer.concat([
        Buffer.from(
          "--" +
            boundary +
            "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
            JSON.stringify(meta) +
            "\r\n--" +
            boundary +
            "\r\nContent-Type: video/mp4\r\n\r\n",
        ),
        bytes,
        Buffer.from("\r\n--" + boundary + "--\r\n"),
      ]);
      const post = await send(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status&notifySubscribers=false",
        {
          method: "POST",
          headers: {
            ...auth(link.access),
            "Content-Type": "multipart/related; boundary=" + boundary,
          },
          body,
        },
      );
      return {
        remote: requireValue(post.id),
        visibility: post.status?.privacyStatus || "Processing",
      };
    }
    const headers = auth(requireValue(link.pageToken));
    const graphPost = (path, body) =>
      send(graph + path, { method: "POST", headers, body });
    if (r.channel === "Facebook") {
      if (!video) {
        const data = new FormData();
        data.set(
          "source",
          new Blob([bytes], { type: "image/jpeg" }),
          "post.jpg",
        );
        data.set("message", caption);
        const result = await graphPost(link.page + "/photos", data);
        return { remote: requireValue(result.post_id || result.id) };
      }
      const path = link.page + "/video_reels";
      const init = await graphPost(path, form({ upload_phase: "start" }));
      requireValue(digits(init.video_id));
      const uploaded = await send(
        "https://rupload.facebook.com/video-upload/" +
          ver +
          "/" +
          init.video_id,
        {
          method: "POST",
          headers: {
            Authorization: "OAuth " + link.pageToken,
            "Content-Type": "application/octet-stream",
            offset: "0",
            file_size: String(bytes.length),
          },
          body: bytes,
        },
      );
      requireValue(uploaded.success);
      const result = await graphPost(
        path,
        form({
          upload_phase: "finish",
          video_id: init.video_id,
          video_state: "PUBLISHED",
          description: caption,
        }),
      );
      requireValue(result.success);
      return { remote: init.video_id };
    }
    requireValue(r.channel === "Instagram" && digits(link.ig));
    const url = host(bytes, video ? "video/mp4" : "image/jpeg");
    const created = await graphPost(
      link.ig + "/media",
      form({
        ...(video
          ? { media_type: "REELS", video_url: url }
          : { image_url: url }),
        caption,
      }),
    );
    requireValue(digits(created.id));
    for (let i = 0; i < 12; i++) {
      const status = await send(graph + created.id + "?fields=status_code", {
        headers,
      });
      if (status.status_code === "FINISHED") {
        const post = await graphPost(
          link.ig + "/media_publish",
          form({ creation_id: created.id }),
        );
        return { remote: requireValue(post.id) };
      }
      requireValue(status.status_code === "IN_PROGRESS");
      await wait(5000);
    }
    throw Error("Container unavailable");
  }
  return { enabled, start, connect, refresh, ads, publish };
}
