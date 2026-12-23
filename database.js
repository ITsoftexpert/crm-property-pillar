import { readFileSync, existsSync } from "node:fs";
export function pgSettings(
  file = process.env.CRM_PG_FILE || ".private/postgres.json",
) {
  if (!existsSync(file)) {
    if (process.env.CRM_PG_FILE || process.env.NODE_ENV === "production")
      throw Error("PostgreSQL configuration required");
    return null;
  }
  const config = JSON.parse(readFileSync(file, "utf8"));
  if (
    !config.host ||
    !config.database ||
    !config.user ||
    config.connectionString
  )
    throw Error("Use explicit PostgreSQL settings");
  if (
    !config.host.startsWith("/") &&
    (!config.ssl || config.ssl.rejectUnauthorized === false)
  )
    throw Error("PostgreSQL TCP requires TLS verification");
  return config;
}
