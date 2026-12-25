// Additive migration shared by SQLite startup and the PostgreSQL upgrade command.
export const leadIntegrationDDL = `
CREATE TABLE IF NOT EXISTS lead_connections(
 id TEXT PRIMARY KEY,firm INTEGER NOT NULL REFERENCES firms,provider TEXT NOT NULL,
 account TEXT NOT NULL,config TEXT NOT NULL,sealed TEXT,status TEXT NOT NULL,
 generation INTEGER NOT NULL DEFAULT 1,verified INTEGER,last_success INTEGER,
 error TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL,
 UNIQUE(provider,account)
);
CREATE TABLE IF NOT EXISTS lead_mappings(
 id TEXT PRIMARY KEY,firm INTEGER NOT NULL REFERENCES firms,
 connection TEXT NOT NULL REFERENCES lead_connections,kind TEXT NOT NULL,
 external TEXT NOT NULL,project INTEGER NOT NULL REFERENCES items,
 UNIQUE(connection,kind,external)
);
CREATE TABLE IF NOT EXISTS lead_integration_events(
 id TEXT PRIMARY KEY,firm INTEGER NOT NULL REFERENCES firms,
 connection TEXT NOT NULL REFERENCES lead_connections,external TEXT NOT NULL,
 form_id TEXT,campaign_id TEXT,project INTEGER,lead INTEGER,batch TEXT,
 payload TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 due INTEGER NOT NULL,lease TEXT,error TEXT,received INTEGER NOT NULL,
 processed INTEGER,UNIQUE(connection,external)
);
CREATE INDEX IF NOT EXISTS lead_event_due ON lead_integration_events(status,due);
CREATE INDEX IF NOT EXISTS lead_event_workspace ON lead_integration_events(firm,received);
CREATE TABLE IF NOT EXISTS lead_integration_jobs(
 id TEXT PRIMARY KEY,firm INTEGER NOT NULL REFERENCES firms,
 connection TEXT NOT NULL REFERENCES lead_connections,kind TEXT NOT NULL,
 payload TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 due INTEGER NOT NULL,lease TEXT,error TEXT,summary TEXT,created INTEGER NOT NULL,
 finished INTEGER
);
CREATE INDEX IF NOT EXISTS lead_job_due ON lead_integration_jobs(status,due);
`;
export const leadIntegrationPostgresDDL = leadIntegrationDDL.replaceAll(" INTEGER", " BIGINT");
