import { readdirSync, lstatSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
export function retention39(dir, policy, now = Date.now()) {
  const { prefix, days, keep, holds, verified, enabled } = policy;
  if (
    !["postgres", "pillar"].includes(prefix) ||
    !Number.isSafeInteger(days) ||
    days < 7 ||
    days > 3650 ||
    !Number.isSafeInteger(keep) ||
    keep < 2 ||
    !Array.isArray(holds) ||
    lstatSync(dir).isSymbolicLink()
  )
    throw Error("Invalid retention policy");
  const files = readdirSync(dir)
    .filter((name) =>
      new RegExp("^" + prefix + "-\\d{4}-\\d{2}-\\d{2}\\.enc$").test(name),
    )
    .sort()
    .reverse();
  const eligible = [];
  if (!files.length) return eligible;
  const cutoff = now - days * 86400000;
  const valid = (name) => {
    const stat = lstatSync(join(dir, name));
    return stat.isFile() && stat.nlink === 1 && stat.size > 36;
  };
  const recent = files
    .filter(valid)
    .filter((n) => Date.parse(n.slice(-14, -4)) <= now);
  const verifiedFile = recent
    .slice(0, keep)
    .find((n) => n === verified?.name && Date.parse(n.slice(-14, -4)) > cutoff);
  if (
    enabled === true &&
    (!verifiedFile ||
      createHash("sha256")
        .update(readFileSync(join(dir, verifiedFile)))
        .digest("hex") !== verified.sha256)
  )
    throw Error("A recent restore-verified backup is required");
  for (const name of recent.slice(keep)) {
    const path = join(dir, name);
    if (
      holds.includes(name) ||
      Date.parse(name.slice(-14, -4)) + 86400000 >= cutoff ||
      lstatSync(path).mtimeMs >= cutoff
    )
      continue;
    eligible.push(name);
    if (enabled === true && valid(name)) unlinkSync(path);
  }
  return eligible;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const p = JSON.parse(readFileSync(process.argv[2], "utf8"));
  console.log(
    JSON.stringify({
      deleted: p.enabled === true,
      files: retention39(p.dir, p),
    }),
  );
}
