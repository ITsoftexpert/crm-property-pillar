// Bounded, single-line UTF-8 CSV. Never derive consent from a spreadsheet.
export function parseLeads(csv, check) {
  const valid = (ok, message) => check(ok, message, 400);
  valid(
    typeof csv === "string" && Buffer.byteLength(csv) <= 50000,
    "Upload a UTF-8 CSV up to 50 KB.",
  );
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r\n?|\n/);
  valid(
    lines.length >= 2 && lines.length <= 101,
    "Include 1–100 leads and one header.",
  );
  function fields(line, i) {
    const cells = [];
    let j = 0;
    for (;;) {
      let v = "";
      if (line[j] === '"') {
        j++;
        for (;;) {
          valid(j < line.length, "Unclosed quote on line " + i);
          if (line[j++] !== '"') {
            v += line[j - 1];
            continue;
          }
          if (line[j] !== '"') break;
          j++;
          v += '"';
        }
      } else {
        while (j < line.length && line[j] !== ",") {
          valid(line[j] !== '"', "Unexpected quote on line " + i);
          v += line[j++];
        }
      }
      valid(
        j === line.length || line[j] === ",",
        "Invalid separator on line " + i,
      );
      cells.push(v.trim());
      if (j === line.length) return cells;
      j++;
    }
  }
  const keys = fields(lines.shift(), 1).map((k) => k.toLowerCase());
  valid(
    keys.includes("name") &&
      keys.includes("phone") &&
      new Set(keys).size === keys.length &&
      keys.every((k) =>
        ["name", "phone", "source", "budget", "last_contact"].includes(k),
      ),
    "Use name,phone and optional source,budget,last_contact.",
  );
  return lines.map((line, i) => {
    const vals = fields(line, i + 2),
      error =
        "Check line " +
        (i + 2) +
        ". Use a name, phone, whole INR budget and optional YYYY-MM-DD date.";
    valid(vals.length === keys.length, error);
    const r = Object.fromEntries(keys.map((k, j) => [k, vals[j]]));
    const phone = r.phone.replace(/[\s()+-]/g, "");
    valid(
      /^[1-9]\d{6,14}$/.test(phone) &&
        r.name &&
        [r.name, r.source || ""].every(
          (v) => v.length <= 80 && !/^[=+@-]|[\u0000-\u001f\ufffd]/.test(v),
        ) &&
        (!r.budget || /^[1-9]\d{0,10}$/.test(r.budget)),
      error,
    );
    const date = r.last_contact;
    const at = date ? Date.parse(date + "T00:00:00Z") : null;
    valid(
      !date ||
        (/^\d{4}-\d\d-\d\d$/.test(date) &&
          at > 0 &&
          new Date(at).toISOString().slice(0, 10) === date),
      error,
    );
    return {
      name: r.name,
      phone: phone.length === 10 ? "91" + phone : phone,
      source: r.source || "CSV",
      budget: r.budget || "",
      last: date ? at - 19800000 : null,
    };
  });
}
export function intake({ b, check, one, run, now, crm, context, f, count }) {
  const rows = parseLeads(b.csv, check);
  const seen = new Set(),
    fresh = [];
  for (const r of rows) {
    check(
      !r.last || r.last <= now(),
      "Last contact cannot be in the future.",
      400,
    );
    if (
      seen.has(r.phone) ||
      one("SELECT id FROM prospects WHERE firm=? AND phone=?", f.id, r.phone)
    )
      continue;
    seen.add(r.phone);
    fresh.push(r);
  }
  check(
    count(f.id, "leads") + fresh.length <= f.leads,
    "Batch exceeds the remaining plan allowance.",
    409,
  );
  const result = {
    ready: fresh.length,
    duplicates: rows.length - fresh.length,
    historical: fresh.filter((r) => r.last).length,
  };
  if (b.op === "preview") return result;
  check(
    b.op === "import" && b.expected === fresh.length,
    "Import changed. Preview again.",
    409,
  );
  for (const { last, ...data } of fresh) {
    const { id } = crm.act({ op: "lead", ...data });
    if (last) {
      run("DELETE FROM first_touch WHERE firm=? AND lead=?", f.id, id);
      run(
        "UPDATE prospects SET stage='Contacted' WHERE firm=? AND id=?",
        f.id,
        id,
      );
      context.save("importContact", id, id, null, {
        last,
        through: one(
          "SELECT MAX(id) AS n FROM history WHERE firm=? AND lead=?",
          f.id,
          id,
        ).n,
      });
    }
  }
  if (fresh.length)
    context.note(
      null,
      "CSV leads imported · " +
        fresh.length +
        " · marketing permissions unchanged",
    );
  return result;
}
