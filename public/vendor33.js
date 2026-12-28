const NativeVendors = (() => {
  function view(v, documents) {
    const button = (op, data, title, fields = "") =>
      form(
        "vendor",
        hidden("op", op) +
          Object.entries(data)
            .map(([k, x]) => hidden(k, x))
            .join("") +
          fields,
        title,
      );
    const card = (title, body) =>
      "<article><h3>" + title + "</h3>" + body + "</article>";
    const receipts = v.entries.map((r) => [
      r.id,
      "#" + r.id + " · " + r.reference + " · ₹" + (r.amount / 100).toFixed(2),
    ]);
    const accounting = (key, name, desc) =>
      card(
        name,
        "<p>" +
          desc +
          "</p>" +
          (key === "zoho" && v.zohoManaged
            ? '<p>Managed in Finance and partner connections above. Use its verified receipt reconciliation controls.</p>'
            : !v[key]
            ? "<small>Setup required</small>"
            : !receipts.length
              ? "No receipts yet."
              : (key === "tally"
                  ? button(
                      "xml",
                      {},
                      "Download voucher XML",
                      choose("ERP receipt", "receipt", receipts, ""),
                    )
                  : "") +
                v.entries
                  .slice(0, 100)
                  .map(
                    (r) =>
                      "<details><summary>#" +
                      r.id +
                      " · " +
                      esc(r.reference) +
                      " · " +
                      esc(r.postings[key]) +
                      "</summary>" +
                      (r.postings[key] === "New" &&
                      v[key + "Post"] &&
                      (key !== "zoho" || r.amount > 0)
                        ? button(
                            "post",
                            { target: key, receipt: r.id },
                            "Post to " + name,
                            input(
                              "Type POST to send to the connected ledger",
                              "confirm",
                            ),
                          )
                        : r.postings[key] === "Review"
                          ? button(
                              "resolve",
                              { target: key, receipt: r.id },
                              "Record finance decision",
                              choose(
                                "Verified ledger result",
                                "outcome",
                                [
                                  ["Matched", "Matched"],
                                  ["Not posted", "Not posted"],
                                ],
                                "Matched",
                              ) + input("Ledger reference", "evidence"),
                            )
                          : "<p>No automatic resubmission.</p>") +
                      "</details>",
                  )
                  .join("")),
      );
    return (
      '<div class="cards30">' +
      card(
        "WhatsApp Embedded Signup",
        v.workspaceManaged
          ? '<p>This sender is managed in the Workspace WhatsApp card. Use its per-flow controls; platform signup delivery remains separate.</p><a href="#workspace-whatsapp">Open Workspace WhatsApp</a>'
          : v.linked
          ? "<p>Inbox linked · replies " +
              (v.send ? "enabled" : "paused") +
              "</p>" +
              (v.send
                ? button("inbox", { confirm: "STOP" }, "Pause replies")
                : v.canSend
                  ? button(
                      "inbox",
                      {},
                      "Enable replies",
                      input("Type SEND", "confirm"),
                    )
                  : "<small>Outbound disabled on this server</small>") +
              button(
                "unlink",
                {},
                "Unlink locally",
                input("Type UNLINK", "confirm"),
              ) +
              "<small>Revoke access separately at Meta.</small>"
          : v.embedded
            ? '<p>Authorize a business number with Meta. Replies start paused.</p><a class="ghost" href="/embedded#' +
              s.f.id +
              '">Connect WhatsApp ↗</a>'
            : "<p>New connections require the hosted Meta app, an eligible plan and an unassigned inbox.</p>",
      ) +
      card(
        v.sandbox ? "Payment sandbox" : "Live payments",
        "<p>" +
          (v.gateways.length
            ? esc(v.gateways.join(" · "))
            : "No payment keys configured") +
          "</p><p>" +
          (v.sandbox
            ? "Use test credentials and test checkout only."
            : "Real charges are possible.") +
          "</p>" +
          btn("Billing and checkout", "nav", "Plans", "ghost"),
      ) +
      accounting(
        "tally",
        "TallyPrime",
        "Export receipt and refund vouchers. Direct posting uses the configured Tally endpoint.",
      ) +
      accounting(
        "zoho",
        "Zoho Books",
        "Apply a receipt to its mapped customer invoice. Review refunds separately.",
      ) +
      card(
        "GST billing",
        "<p>INR software packages · draft for finance review. No IRN or tax filing.</p>" +
          (!v.gst
            ? "<small>Configure supplier, recipient, SAC and place of supply.</small>"
            : documents
                .filter((r) => r.currency === "INR" && r.tax !== null)
                .map((r) =>
                  button(
                    "gst",
                    { ref: r.ref },
                    "Download draft · " +
                      esc(
                        v.documents.find((x) => x.ref === r.ref)?.serial ||
                          r.number,
                      ),
                  ),
                )
                .join("") || "No eligible paid packages."),
      ) +
      "</div>"
    );
  }
  return { view };
})();
