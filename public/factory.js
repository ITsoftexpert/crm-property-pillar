const Factory = (() => {
  const hidden = (n, v) =>
    '<input type="hidden" name="' + n + '" value="' + esc(v) + '">';
  const money = (n) =>
    "₹" + (n / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const dateOf = (t) =>
    new Date(t).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
    });
  const command = (b, op, label, extra = "") =>
    form(
      "factory",
      hidden("ref", b.ref) +
        hidden("version", b.version) +
        hidden("op", op) +
        extra,
      label,
    );
  function create(data) {
    const list = data.campaigns.filter((c) => c.ready);
    const start = new Date(Date.parse(data.today) + 86400000)
      .toISOString()
      .slice(0, 10);
    return (
      '<article class="batch26"><small>CONTENT FACTORY &nbsp; / &nbsp; 30 DAYS</small><h2>Plan the next month</h2><p>15 posts, 12 narrated reels and three review days. Each slot is set for 6 pm IST. The team can edit and approve drafts in Growth Hub.</p><div class="buttons26">' +
      btn("Open Growth Hub", "nav", "Growth Hub", "ghost") +
      btn("Refresh queue", "nav", "Content Factory", "ghost") +
      "</div>" +
      (!data.ready
        ? "<p>Install the private media runtime to enable rendering.</p>"
        : !list.length
          ? "<p>Choose a campaign with Social or Video in Growth Hub. Activate it and save a brief to start.</p>"
          : form(
              "factory",
              hidden("op", "create") +
                '<label>Active campaign<select name="campaign">' +
                list
                  .map(
                    (c) =>
                      '<option value="' +
                      esc(c.ref) +
                      '">' +
                      esc(
                        c.project +
                          " · " +
                          c.name +
                          " · " +
                          c.posts +
                          " posts / " +
                          c.reels +
                          " reels",
                      ) +
                      "</option>",
                  )
                  .join("") +
                '</select></label><label>First day<input name="start" type="date" required value="' +
                start +
                '"></label><label>Channel<select name="channel"><option>Instagram</option><option>Facebook</option><option value="YouTube">YouTube Shorts · Reels only</option></select></label><label>Reel narration<select name="voice"><option>English</option><option>Hindi</option><option>Hinglish</option></select></label>' +
                window.PillarVoice.picker(
                  "Reel voice",
                  "Studio default",
                  "en",
                  true,
                ) +
                '<label>Production<select name="format"><option value="Both">15 posts + 12 reels</option><option value="Post">15 posts</option><option value="Reel">12 reels</option></select></label><label>Test cap · INR<input type="number" min="0" step="0.01" name="cap" value="0" required></label>',
              "Build calendar",
            ) +
            "<p>Uses up to 15 AI units for the full calendar, including template fallback. Ads access is required for a nonzero test cap. This sets an internal limit and does not buy ads.</p>") +
      "</article>"
    );
  }
  function experiment(b) {
    const p = b.plan;
    if (!b.ads)
      return "<p>Activate performance marketing to record A/B results.</p>";
    return (
      '<section class="ab26"><small>CTA TEST · ' +
      esc(b.source || "Awaiting results") +
      "</small><h3>Remaining test budget · " +
      money(p.left) +
      "</h3><p>" +
      p.pairs +
      " matched pairs · " +
      esc(p.reason) +
      '</p><div class="pair26">' +
      ["A", "B"]
        .map((k) => {
          const r = p.total[k];
          return (
            "<section><b>" +
            k +
            " · " +
            (k === "A" ? "Plan a site visit" : "Ask for a call back") +
            "</b><h3>" +
            money(k === "A" ? p.a : p.b) +
            " · " +
            (k === "A" ? p.share : 100 - p.share) +
            "%</h3><p>" +
            r.views +
            " impressions · " +
            r.clicks +
            " clicks · " +
            r.leads +
            " leads</p><p>CTR " +
            (r.views ? ((r.clicks * 100) / r.views).toFixed(2) + "%" : "—") +
            " · Cost per lead " +
            (r.leads ? money(r.spend / r.leads) : "—") +
            "</p></section>"
          );
        })
        .join("") +
      "</div>" +
      (p.lift
        ? "<p>Lead rate A minus B · " +
          (p.lift.gap * 100).toFixed(2) +
          " percentage points. Approximate 95% interval " +
          (p.lift.low * 100).toFixed(2) +
          " to " +
          (p.lift.high * 100).toFixed(2) +
          ". " +
          (p.lift.direction
            ? "Higher observed rate for " + p.lift.direction
            : "No clear difference") +
          ". Assumes independent impressions. Repeat exposure can bias this estimate. No spend changes.</p>"
        : "") +
      "<p>Enter cumulative results on the original previewed or published cards. Only complete pairs count. The remaining cap deducts the higher of campaign spend and reported test spend. Splits are planning estimates.</p></section>"
    );
  }
  function cell(b, i) {
    const x = b.slots.find((t) => t.day === i),
      day = dateOf(b.start + (i - 1) * 86400000);
    if (!x)
      return (
        '<div class="rest26"><small>' +
        day +
        "</small><p>" +
        (i % 10 === 0 ? "Review results" : "Open") +
        "</p></div>"
      );
    const usable =
      b.ads &&
      x.arm &&
      !x.changed &&
      ["Previewed", "Published"].includes(x.stage);
    return (
      '<section class="day26 ' +
      x.kind +
      '"><small>' +
      day +
      " · " +
      x.kind +
      (x.arm ? " " + x.arm : "") +
      "</small><strong>" +
      esc(x.topic) +
      "</strong><span>" +
      esc(x.error || x.stage) +
      (x.live ? " · Live enabled" : "") +
      "</span>" +
      (x.creative
        ? "<details><summary>Inspect</summary>" +
          (x.changed
            ? "<p>Edited in Growth Hub. Excluded from the test.</p>"
            : "<p>" +
              esc(x.copy.body) +
              "</p><b>" +
              esc(x.copy.cta) +
              "</b><p>" +
              esc(x.copy.engine) +
              "</p>") +
          btn("Preview", "factorypreview", b.ref + "|" + i, "ghost") +
          btn("Download", "factoryfile", b.ref + "|" + i, "ghost") +
          (usable
            ? command(
                b,
                "metrics",
                "Save totals",
                hidden("day", i) +
                  ["views", "clicks", "leads", "spend"]
                    .map(
                      (k, j) =>
                        "<label>" +
                        ["Impressions", "Clicks", "Leads", "Spend INR"][j] +
                        '<input required min="0" type="number" name="' +
                        k +
                        '" step="' +
                        (j === 3 ? "0.01" : "1") +
                        '" value="' +
                        (x.stats?.[k] || 0) / (j === 3 ? 100 : 1) +
                        '"></label>',
                    )
                    .join(""),
              )
            : "") +
          "</details>"
        : "") +
      "</section>"
    );
  }
  function batch(b) {
    const done = b.slots.filter((t) => t.creative).length;
    return (
      '<article class="batch26"><small>' +
      esc(b.channel) +
      " · " +
      esc(b.voice) +
      (b.speaker
        ? " · " + esc(window.PillarVoice.speakerName(b.speaker))
        : "") +
      " · " +
      dateOf(b.start) +
      " – " +
      dateOf(b.start + 29 * 86400000) +
      "</small><h2>" +
      esc(b.name) +
      "</h2><p>" +
      esc(b.status) +
      " · " +
      done +
      " of " +
      b.slots.length +
      ' rendered</p><progress value="' +
      done +
      '" max="' +
      b.slots.length +
      '"></progress><div class="buttons26">' +
      btn("Export calendar", "factorycsv", b.ref, "ghost") +
      (b.status === "Running" ? command(b, "pause", "Pause production") : "") +
      (b.status === "Paused"
        ? command(b, "resume", "Retry remaining") +
          command(b, "stop", "Stop production")
        : "") +
      (b.status === "Ready" &&
      b.slots.some((t) => t.stage === "Draft" && !t.changed)
        ? command(b, "review", "Send drafts to review")
        : "") +
      (b.status === "Ready" &&
      b.bridge &&
      b.slots.some((t) => t.stage === "Scheduled" && !t.live && !t.changed)
        ? command(
            b,
            "arm",
            "Enable auto publishing",
            '<label>Approved revisions only<input name="confirm" required pattern="PUBLISH" placeholder="Type PUBLISH"></label>',
          )
        : "") +
      "</div><p>" +
      (b.bridge
        ? "Approved items preview until live publishing is explicitly enabled."
        : "Preview only · No publishing relay is connected.") +
      '</p><div class="calendar26">' +
      Array.from({ length: 30 }, (_, i) => cell(b, i + 1)).join("") +
      "</div>" +
      experiment(b) +
      "</article>"
    );
  }
  async function download(value, preview = false) {
    const [ref, n] = value.split("|"),
      b = s.factory.batches.find((x) => x.ref === ref),
      slot = b.slots.find((x) => x.day === +n);
    const result = await api("growth", {
      op: "file",
      campaign: b.campaign,
      ref: slot.creative,
      rev: slot.rev,
    });
    if (preview) {
      const win = document.createElement("dialog"),
        close = document.createElement("button");
      const node = document.createElement(
        result.mime === "video/mp4" ? "video" : "img",
      );
      node.src = "data:" + result.mime + ";base64," + result.download;
      if (node.tagName === "VIDEO") node.controls = true;
      else node.alt = slot.topic;
      close.textContent = "Close preview";
      close.onclick = () => win.close();
      win.className = "preview26";
      win.append(node, close);
      document.body.append(win);
      win.onclose = () => {
        node.removeAttribute("src");
        win.remove();
      };
      win.showModal();
      return;
    }
    ERP.download({ ...result, name: "day-" + n + "-" + result.name });
  }
  return {
    download,
    csv(ref) {
      const b = s.factory.batches.find((x) => x.ref === ref);
      const rows = [
        [
          "Day",
          "Date IST",
          "Time IST",
          "Type",
          "Test",
          "Topic",
          "Copy",
          "CTA",
          "Stage",
        ],
      ];
      for (let i = 1; i <= 30; i++) {
        const x = b.slots.find((t) => t.day === i);
        const date = new Date(b.start + (i - 1) * 86400000 + 19800000)
          .toISOString()
          .slice(0, 10);
        rows.push([
          i,
          date,
          x ? "18:00" : "",
          x?.kind || (i % 10 ? "Open" : "Review"),
          x?.arm,
          x?.topic,
          x?.changed ? "Edited in Growth Hub" : x?.copy?.body,
          x?.changed ? "" : x?.copy?.cta,
          x?.stage,
        ]);
      }
      const text = rows
        .map((row) =>
          row
            .map((v) => {
              const value = String(v ?? "");
              return (
                '"' +
                (/^\s*[=+@-]/.test(value) ? "'" : "") +
                value.replaceAll('"', '""') +
                '"'
              );
            })
            .join(","),
        )
        .join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }),
      );
      a.download = "calendar-" + ref.slice(0, 8) + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    },
    view: () => create(s.factory) + s.factory.batches.map(batch).join(""),
  };
})();
