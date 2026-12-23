# Phase 18 | Private staging and recovery

This package is for synthetic-data acceptance behind a private TLS gateway. Do not open public registration, place production data here or set up real customer traffic. Use a separate staging origin and database. Never share a writable SQLite volume between replicas.

## Local recovery

In the project directory, use Node 24.19 and a private directory outside the archive. Keep a separate secured copy of the binary key. Losing it makes the archive unrecoverable.

```sh
umask 077
mkdir -p .private
# Only for a new installation. Existing keys are never overwritten.
node backup.js keygen .private/backup.key
export CRM_BACKUP_KEY_FILE="$PWD/.private/backup.key"
node backup.js save .private/pilot.sqlite .private/manual.enc
node backup.js restore .private/manual.enc .private/recovered.sqlite
```

Start CRM.command uses the local key if present. For npm start set CRM_BACKUP_KEY_FILE. The scheduler runs on startup and checks hourly for a missing UTC-day archive while the process is running. CRM_BACKUP_DIR defaults to .private/backups. Snapshots contain all tenants and password hashes. The single-process pilot supports databases up to 128 MiB. The temporary snapshot is plaintext in a private subdirectory, so require encrypted disk storage and inspect for leftovers after a crash. Never use the backup directory as a public web root.

Restore verifies authentication and SQLite integrity before linking a fresh file. Sessions and invitations are cleared, workers and published flows paused, AI reminders cleared, and pending or uncertain sends put in Review. Verify the copy in an isolated checkout with provider configuration absent. Compare business records against the last known checkpoint. Reconcile changes and provider receipts after the snapshot, including paid entitlements and previously disabled accounts. Preserve the original database, stop the application, and use a reviewed replacement only after verification. Re-enable approved workflows individually. No automated off-site copy, retention, pruning, missed-backup alerting, key rotation or point-in-time recovery is included.

## Hosted deployment

Use the [Phase 19 guide](PHASE19.md) for current PostgreSQL setup, migration, server-only credentials and restoration. The SQLite commands above only apply to legacy or offline SQLite copies.

## Local checks

Run `npm test` in a clean checkout. For browser tests install Playwright and Chromium as test tools, set PLAYWRIGHT_MODULE to its index.mjs if necessary, create .private and follow the synthetic media fixture steps in README. Run browser-check.mjs, ai-check.mjs, flow-check.mjs, owner-check.mjs and crew-check.mjs with Node. Model and media checks require local dependencies. Rerun dependency and image scans for each release.

For Phase 20 read [the ERP migration and recovery instructions](PHASE20.md) before deployment.
