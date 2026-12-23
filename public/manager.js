// Agency workbench. The browser renders only the version supplied by the session.
const Manager = (() => {
  const hid = (key, value) =>
    '<input type="hidden" name="' + key + '" value="' + esc(value) + '">';
  const command = (ref, op, body, label) =>
    form("manager", hid("ref", ref) + hid("op", op) + body, label);
  function panel() {
    const active = s.manager || [];
    return (
      '<article class="mgr25"><small>AGENCY OPERATIONS</small><h2>Monthly production</h2><p>Each paid service opens one assignment per service month. Automation prepares one editable draft per assignment using the project brief. Each generation attempt uses one AI unit, including template fallback. Review all claims before approval.</p>' +
      btn("Refresh production", "nav", "AI Agency Manager", "ghost") +
      btn("View deliveries", "nav", "Deliveries", "ghost") +
      "</article>" +
      (active
        .map(
          (x) =>
            '<article class="mgr25"><small>' +
            esc(x.period) +
            " · " +
            esc(x.ref.slice(0, 8)) +
            "</small><h2>" +
            esc(x.project) +
            "</h2><p>" +
            (x.ready
              ? "Brief received"
              : "Complete the brief and activate the campaign in Growth Hub") +
            " · " +
            (x.enabled
              ? "Automation on · " + esc(x.language)
              : "Manual delivery") +
            "</p>" +
            btn("Growth Hub", "nav", "Growth Hub", "ghost") +
            (x.enabled
              ? command(x.ref, "pause", "", "Pause automation")
              : x.ready
                ? command(
                    x.ref,
                    "enable",
                    '<label>Creative language<select name="language"><option>English</option><option>Hindi</option><option>Hinglish</option></select></label>',
                    "Enable automation",
                  )
                : "") +
            (x.tracking
              ? "<details><summary>Tracking and budget · " +
                esc(x.tracking.network) +
                "</summary><p>Uses existing CRM events. The tracking ID is fixed after linking. The budget is internal only.</p>" +
                command(
                  x.ref,
                  "tracking",
                  (x.tracking.network === "Organic"
                    ? '<label>Source<select name="network"><option>Organic</option><option>Meta</option><option>Google</option></select></label><label>Meta ad ID or Google campaign ID<input required name="external" maxlength="120" value="' +
                      esc(x.tracking.external) +
                      '"></label>'
                    : hid("network", x.tracking.network) +
                      hid("external", x.tracking.external) +
                      esc(x.tracking.external)) +
                    '<label>Planned budget · INR<input type="number" step="0.01" min="0" required name="budget" value="' +
                    x.tracking.budget / 100 +
                    '"></label>',
                  "Save tracking",
                ) +
                "</details>"
              : "") +
            "<h3>Production queue</h3>" +
            x.tasks
              .map(
                (t) =>
                  '<section class="job25"><div><strong>' +
                  esc(t.title) +
                  "</strong><p>" +
                  date(t.created) +
                  " · " +
                  esc(t.status) +
                  "</p></div><em>" +
                  esc(t.phase) +
                  "</em>" +
                  (x.enabled &&
                  ["Assigned", "In progress", "Changes requested"].includes(
                    t.status,
                  ) &&
                  t.phase !== "Waiting" &&
                  t.phase !== "Generating"
                    ? command(
                        x.ref,
                        "reset",
                        hid("task", t.ref) + hid("version", t.version),
                        "New draft",
                      )
                    : "") +
                  "</section>",
              )
              .join("") +
            "<h3>Client report</h3>" +
            x.lines.map((l) => "<p>" + esc(l) + "</p>").join("") +
            form(
              "clientreport",
              hid("ref", x.ref) +
                '<label>Report month<input type="month" name="period" max="' +
                esc(x.period) +
                '" required value="' +
                esc(x.period) +
                '"></label>',
              "Download report PDF",
            ) +
            "</article>",
        )
        .join("") ||
        "<article><h3>No active service package</h3><p>Choose a managed service to start production.</p>" +
          btn("Select a package", "nav", "Packages") +
          "</article>")
    );
  }
  function asset(t, client) {
    const d = client ? t.delivery : t.draft;
    if (!d)
      return !client && t.job
        ? "<p>Production · " + esc(t.job.status) + "</p>"
        : "";
    const seo = d.key === "service_seo",
      video = d.key === "service_video";
    const editable =
      !client &&
      !t.paused &&
      t.assignee === s.u.id &&
      ["Assigned", "In progress", "Changes requested"].includes(t.status);
    const editor = editable
      ? "<details><summary>Edit draft</summary>" +
        form(
          "delivery",
          hid("op", "Edit") +
            hid("id", t.firm) +
            hid("ref", t.ref) +
            hid("version", t.version) +
            [
              ["headline", 90],
              ["caption", 1200],
              ["cta", 60],
              ...(seo
                ? [
                    ["description", 165],
                    ["article", 5000],
                  ]
                : []),
            ]
              .map(
                ([k, n]) =>
                  "<label>" +
                  esc(k) +
                  '<textarea name="' +
                  k +
                  '" maxlength="' +
                  n +
                  '" required>' +
                  esc(d[k]) +
                  "</textarea></label>",
              )
              .join(""),
          "Save and check",
        ) +
        "</details>"
      : "";
    const apply =
      client &&
      t.active &&
      t.status === "Done" &&
      !t.applied &&
      d.key !== "service_ads"
        ? command(
            t.order,
            "apply",
            hid("task", t.ref),
            seo ? "Apply SEO to microsite" : "Create Growth Hub draft",
          )
        : "";
    return (
      '<div class="asset25"><small>' +
      esc(d.engine) +
      " · " +
      (d.issues.length ? "Quality hold" : "Automated checks passed") +
      "</small><h3>" +
      esc(d.headline) +
      "</h3><p>" +
      esc(d.caption) +
      "</p><strong>" +
      esc(d.cta) +
      "</strong>" +
      (d.plan ? "<p>" + esc(d.plan) + "</p>" : "") +
      (seo
        ? "<p>Meta description · " +
          esc(d.description) +
          '</p><div class="article25">' +
          esc(d.article) +
          "</div>"
        : '<canvas aria-label="Concept illustration" data-art="' +
          esc(t.ref) +
          '"></canvas><p>Concept illustration · ' +
          (video ? "12-second silent reel" : "Social poster") +
          '</p><button type="button" data-export="' +
          esc(t.ref) +
          '">' +
          (video ? "Render video" : "Save poster PNG") +
          "</button>") +
      d.issues.map((i) => '<p class="flag25">' + esc(i) + "</p>").join("") +
      editor +
      apply +
      (t.applied ? "<p>" + esc(t.applied) + "</p>" : "") +
      "</div>"
    );
  }
  function item(ref) {
    if (page === "Deliveries")
      return s.billing.packages
        .flatMap((x) => x.tasks)
        .find((x) => x.ref === ref)?.delivery;
    return (s.agency || s.u.agency)?.tasks.find((x) => x.ref === ref)?.draft;
  }
  function paint(canvas, d, time = 0) {
    const reel = d.key === "service_video",
      w = 1080,
      h = reel ? 1920 : 1350;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = canvas.getContext("2d");
    const [ink, sky, light] = {
      Clay: ["#45292c", "#cd7155", "#ffdfa7"],
      Jade: ["#103837", "#338578", "#e4ebb7"],
      Midnight: ["#101d37", "#415788", "#f7ce94"],
    }[d.theme] || ["#143833", "#237979", "#fbd39d"];
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, ink);
    g.addColorStop(0.62, sky);
    g.addColorStop(1, light);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    function rect(x, y, a, b, color) {
      c.fillStyle = color;
      c.fillRect(x, y, a, b);
    }
    c.fillStyle = light;
    c.beginPath();
    c.arc(810 - time * 7, h * 0.56 - time * 4, 155, 0, 7);
    c.fill();
    for (let i = -1; i < 15; i++) {
      const x = i * 90 - time * 3,
        y = h * 0.72 - Math.sin(i * 8) * 90;
      rect(x, y, 84, h - y, sky);
    }
    c.save();
    c.translate(540 - time * 9, h * 0.88);
    c.scale(1 + time * 0.009, 1 + time * 0.009);
    for (const [x, height, width] of [
      [-570, 360, 210],
      [170, 385, 298],
      [-310, 540, 292],
      [-34, 450, 220],
      [452, 300, 240],
    ]) {
      rect(x, -height, width, height + 32, ink);
      rect(x, -height, 12, height, light);
      for (let y = -height + 22; y < -10; y += 44) {
        rect(x - 9, y + 26, width + 18, 5, light);
        for (let k = 22; k < width - 14; k += 36)
          rect(x + k, y, 22, 24, (k + y) % 7 === 0 ? light : sky);
      }
    }
    c.restore();
    rect(0, h - 210, w, 210, ink);
    function block(text, y, size, limit, maxLines, color) {
      let lines = [];
      do {
        c.font = "600 " + size + "px system-ui";
        lines = [""];
        for (const word of text.split(/\s+/)) {
          const i = lines.length - 1,
            full = lines[i] ? lines[i] + " " + word : word;
          if (c.measureText(full).width > limit && lines[i]) lines.push(word);
          else lines[i] = full;
        }
        if (
          lines.length <= maxLines &&
          lines.every((l) => c.measureText(l).width <= limit)
        )
          break;
        size -= 2;
      } while (size >= 24);
      c.fillStyle = color;
      lines
        .slice(0, maxLines)
        .forEach((l, i) => c.fillText(l, 74, y + i * size * 1.2, limit));
    }
    block(d.project, 101, 38, 932, 1, light);
    rect(74, 146, 108, 5, light);
    const scene = Math.floor(time / 4),
      text = [d.headline, d.caption, d.cta][scene] || d.headline;
    c.save();
    if (reel) c.globalAlpha = Math.min(1, 0.12 + (time % 4) * 2);
    block(
      text,
      285 + (reel ? 18 * Math.exp(-3 * (time % 4)) : 0),
      scene === 1 ? 62 : 88,
      920,
      reel ? 8 : 4,
      "#fffaf1",
    );
    c.restore();
    block(d.cta, h - 118, 51, 922, 2, light);
    block("CONCEPT ILLUSTRATION", h - 25, 21, 900, 1, "#fffaf1");
    if (reel) rect(0, h - 7, (w * time) / 12, 7, light);
  }
  function draw() {
    for (const el of root.querySelectorAll("canvas[data-art]")) {
      const d = item(el.dataset.art);
      if (d) paint(el, d, d.key === "service_video" ? 1 : 0);
    }
  }
  async function download(button) {
    const ref = button.dataset.export,
      d = item(ref),
      canvas = root.querySelector('canvas[data-art="' + ref + '"]');
    if (!d || !canvas) return;
    button.disabled = true;
    const label = button.textContent;
    let stream,
      blob,
      ext = "png";
    try {
      if (d.key === "service_video") {
        const mime = [
          "video/mp4;codecs=avc1.420028",
          "video/webm;codecs=vp9",
          "video/webm",
        ].find((x) => window.MediaRecorder?.isTypeSupported(x));
        if (!mime || !canvas.captureStream)
          throw Error("Use a browser supporting canvas recording.");
        ext = mime.includes("mp4") ? "mp4" : "webm";
        stream = canvas.captureStream(24);
        const recorder = new MediaRecorder(stream, {
            mimeType: mime,
            videoBitsPerSecond: 4600000,
          }),
          parts = [];
        const ready = new Promise((resolve, reject) => {
          recorder.ondataavailable = (e) => {
            if (e.data.size) parts.push(e.data);
          };
          recorder.onerror = () => reject(Error("Recording failed"));
          recorder.onstop = () => resolve(new Blob(parts, { type: mime }));
        });
        recorder.start();
        const start = performance.now();
        while (performance.now() - start < 12000) {
          if (!canvas.isConnected || document.hidden) {
            recorder.stop();
            throw Error("Keep this tab open while rendering.");
          }
          const time = (performance.now() - start) / 1000;
          paint(canvas, d, time);
          button.textContent =
            "Rendering · " + Math.floor((time / 12) * 100) + "%";
          await new Promise((r) => setTimeout(r, 40));
        }
        recorder.stop();
        blob = await ready;
        paint(canvas, d, 1);
      } else blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if (!blob?.size) throw Error("No frames captured");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "pillar-" + ref.slice(0, 8) + "." + ext;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } finally {
      stream?.getTracks().forEach((x) => x.stop());
      button.textContent = label;
      button.disabled = false;
    }
  }
  return { panel, asset, draw, download };
})();
