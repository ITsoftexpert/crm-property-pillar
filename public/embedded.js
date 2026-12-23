(async () => {
  const workspace = Number(location.hash.slice(1));
  const el = (id) => document.getElementById(id);
  const status = (s) => (el("status").textContent = s);
  const api = async (op, data = {}) => {
    const r = await fetch("/api/vendor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspace, op, ...data }),
    });
    const out = await r.json();
    if (!r.ok) throw Error(out.error || "Unable to link.");
    return out;
  };
  try {
    const { appId, configId, version, nonce } = await api("start");
    el("workspace").textContent = "Workspace #" + workspace;
    let code,
      number,
      waba,
      started = false;
    const ready = () => {
      if (code && number && waba) {
        status(
          "Business " +
            waba +
            " · Number ID " +
            number +
            ". Verify both before confirming.",
        );
        el("finish").hidden = false;
      }
    };
    window.addEventListener("message", (e) => {
      if (
        !started ||
        !["https://www.facebook.com", "https://web.facebook.com"].includes(
          e.origin,
        )
      )
        return;
      try {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (m.type !== "WA_EMBEDDED_SIGNUP") return;
        if (m.event === "FINISH") {
          number = m.data.phone_number_id;
          waba = m.data.waba_id;
          ready();
        }
        if (["CANCEL", "ERROR"].includes(m.event)) {
          started = false;
          el("finish").hidden = true;
          status("Signup stopped. Reload to restart.");
        }
      } catch {}
    });
    window.fbAsyncInit = () => {
      FB.init({ appId, version, xfbml: false, autoLogAppEvents: false });
      el("start").disabled = false;
      status("Ready for authorization.");
    };
    const sdk = document.createElement("script");
    sdk.src = "https://connect.facebook.net/en_US/sdk.js";
    sdk.onerror = () => status("Meta SDK unavailable.");
    document.head.append(sdk);
    el("start").onclick = () => {
      started = true;
      el("start").disabled = true;
      FB.login(
        (r) => {
          code = r.authResponse?.code;
          if (!code) {
            started = false;
            status("No authorization. Reload to try again.");
            return;
          }
          ready();
        },
        {
          config_id: configId,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {}, sessionInfoVersion: "3" },
        },
      );
    };
    el("link").onclick = async () => {
      if (!started || !number || !code || !waba) return;
      el("link").disabled = true;
      try {
        await api("finish", {
          nonce,
          code,
          number,
          waba,
          pin: el("pin").value,
        });
        location.replace("/integrations");
      } catch (e) {
        status(e.message + " Check the provider and reload before retrying.");
      } finally {
        el("pin").value = "";
        code = null;
        started = false;
      }
    };
  } catch (e) {
    status(e.message);
  }
})();
