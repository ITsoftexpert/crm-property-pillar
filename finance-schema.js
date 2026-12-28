// SQLite startup and PostgreSQL upgrade share this additive schema.
export const financeDDL = `
CREATE TABLE IF NOT EXISTS platform_billing(id INTEGER PRIMARY KEY,body TEXT NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS billing_inbox(provider TEXT NOT NULL,eventid TEXT NOT NULL,payload TEXT NOT NULL,digest TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL,error TEXT,created INTEGER NOT NULL,ref TEXT,binding TEXT,PRIMARY KEY(provider,eventid));
CREATE INDEX IF NOT EXISTS billing_inbox_due ON billing_inbox(status,due);
`;
export const financePostgresDDL = financeDDL.replaceAll(" INTEGER", " BIGINT");
