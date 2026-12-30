const PlatformPasskeys = (() => {
  const bytes = value => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const encoded = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function api(data) {
    const response = await fetch("/api/passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Windows Hello request failed.");
    return result;
  }
  async function supported() {
    try {
      return location.protocol === "http:" && location.hostname === "localhost" && !!window.isSecureContext && !!window.PublicKeyCredential &&
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch { return false; }
  }
  async function available() {
    if (location.hostname !== "localhost") throw Error("Open the localhost link above and sign in with your existing admin account first.");
    if (!window.isSecureContext || !window.PublicKeyCredential || !await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
      throw Error("Windows Hello is unavailable. Set up a Windows Hello PIN, fingerprint or face sign-in in Windows, then try again.");
  }
  function serialize(c, enroll) {
    return { id: c.id, rawId: encoded(c.rawId), type: c.type, authenticatorAttachment: c.authenticatorAttachment,
      clientExtensionResults: c.getClientExtensionResults(), response: enroll ? {
        clientDataJSON: encoded(c.response.clientDataJSON), attestationObject: encoded(c.response.attestationObject), transports: c.response.getTransports?.() || ["internal"],
      } : { clientDataJSON: encoded(c.response.clientDataJSON), authenticatorData: encoded(c.response.authenticatorData), signature: encoded(c.response.signature), userHandle: c.response.userHandle ? encoded(c.response.userHandle) : null } };
  }
  async function verify(intent) {
    await available();
    const options = await api({ op: "auth-options", intent });
    const publicKey = { ...options, challenge: bytes(options.challenge), allowCredentials: options.allowCredentials.map(k => ({ ...k, id: bytes(k.id) })) };
    const c = await navigator.credentials.get({ publicKey });
    if (!c) throw Error("Windows Hello was cancelled.");
    return (await api({ op: "auth-finish", credential: serialize(c, false) })).proof;
  }
  function view(x, compact = false) {
    const canonical = "http://localhost:" + (location.port || "57120") + "/signup-delivery";
    return `<section><h4>${compact ? "Windows Hello" : "Verify on this laptop"}</h4><p>${x.hasPasskey ? "Windows Hello passkey saved. Use your PIN, fingerprint or face to authorize changes." : "Set up Windows Hello with your existing admin password. No phone authenticator is needed for a first setup without an existing factor."}</p>
      ${location.hostname !== "localhost" ? `<p>For Windows Hello, <a href="${canonical}">open Signup Delivery on localhost</a> and sign in with the same admin account. Passkeys are bound to that address.</p>` : ""}
      ${compact ? "" : `<details><summary>${x.hasPasskey ? "Add another Windows Hello passkey" : "Set up Windows Hello"}</summary>`}
      <form data-platform-passkey="enroll"><label>Current admin password<input name="password" type="password" autocomplete="current-password" required></label>
      ${x.mfa && !x.hasPasskey ? '<label>Existing authenticator or recovery code<input name="otp" type="password" autocomplete="one-time-code" required></label><small>Your existing factor must authorize first enrollment. A recovery code works without the phone app.</small>' : ""}
      <button type="submit">Set up Windows Hello</button><p role="status" aria-live="polite" data-passkey-status></p></form>${compact ? "" : "</details>"}</section>`;
  }
  async function enroll(form) {
    if (form.dataset.pending) return;
    const button = form.querySelector("button"), status = form.querySelector("[data-passkey-status]");
    button.disabled = true; form.dataset.pending = "true"; status.textContent = "Preparing Windows Hello…";
    try {
      await available();
      const data = Object.fromEntries(new FormData(form));
      if (s.platformSignup.hasPasskey) data.passkeyProof = await verify({ op: "enroll" });
      const options = await api({ ...data, op: "enroll-options" });
      form.elements.password.value = "";
      const publicKey = { ...options, challenge: bytes(options.challenge), user: { ...options.user, id: bytes(options.user.id) },
        excludeCredentials: options.excludeCredentials.map(k => ({ ...k, id: bytes(k.id) })) };
      const c = await navigator.credentials.create({ publicKey });
      if (!c) throw Error("Windows Hello setup was cancelled.");
      await api({ op: "enroll-finish", credential: serialize(c, true) });
      await refresh();
    } catch (e) {
      if (form.isConnected) status.textContent = e.name === "NotAllowedError" ? "Windows Hello was cancelled or timed out. Try again." : e.message;
    } finally {
      if (form.isConnected) { form.elements.password.value = ""; if (form.elements.otp) form.elements.otp.value = ""; delete form.dataset.pending; button.disabled = false; }
    }
  }
  return { view, verify, enroll, supported };
})();
