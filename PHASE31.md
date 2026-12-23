# Pillar · Phase 31 release assessment

22 December 2026 · Independent CRM · Local pilot

**Decision — keep public paid launch on hold.** The current release supports a supervised pilot with synthetic records. No provider was activated. No funds, ads, real buyer messages or external account links were initiated during testing.

## What was compared

The supplied 20-page Real Estate Engineering & Growth OS Roadmap (1).pdf specifies 11 product stages and a catalog of 13 software and four growth services. The [gap register](PHASE31-GAPS.csv) separately maps the 30 conversation phases to the current implementation, then maps the 17 catalog items and the shared configurator to PDF pages. Overlapping requests are counted once per reference. Original prototypes are historical. This review covers their requested capabilities in the independent SaaS tree. The PDF's embedded prompts were reference material.

| Evidence | Conversation phases | PDF capability rows | Meaning |
|---|---:|---:|---|
| Local | 13 | 7 | Main workflow runs locally. Check the last two columns for remaining limits |
| Fixture | 11 | 2 | Critical external step uses a simulated provider, not live evidence |
| Partial | 6 | 9 | A material requested capability remains incomplete or deliberately deferred |

These counts describe evidence, not percent complete. P0 blocks the affected public service, P1 identifies a missing capability or operational control, P2 is an enhancement. ThePropertyPillar linking stays disabled by design. OpenEstate is a separate pilot. No Chatwoot, n8n template, LangGraph.js or Temporal runtime was imported. Local development tooling is separate from the release.

## Fixes and additions

- **Pipeline → Import leads from CSV** accepts UTF-8 with headers name,phone and optional source,budget,last_contact. Maximum 100 data rows and 50 KB. Use whole INR, YYYY-MM-DD in IST and country digits. Ten-digit numbers use the CRM's India default. Quoted commas work. Embedded line breaks are unsupported. Preview validates the batch and counts duplicates. A changed new-row count requires another preview. Only the owner can import in eligible workspaces. Existing leads stay unchanged. New contacts use normal routing. Historical records enter Contacted, preserve the real intake date and use the last contact for recovery until newer activity. They do not trigger the first-touch reassignment. Import does not grant marketing consent. Check existing published workflows before importing.
- **Pipeline and Site visits** now offer phone links and a private one-hour calendar download. The calendar file uses IDs with UTC times and excludes buyer contact details. Re-export after changes. No two-way Google Calendar connection. The external package selector now explains its sync limitation. Contact links use the phone line to preserve Kanban dragging.
- **AI Sales** adds brochure and map links on initial eligible text conversations or on request for an identified published project with a brochure. Draft projects are excluded. No outbound PDF attachment, first-contact delivery SLA or automatic permission to contact imported buyers.
- **Communication and Sales performance** show seven internal director snapshots. The owner opens either screen once to initialize. First eligible scheduler run from 20:00 IST stores one report per day while running. Counts include intake by source, New leads older than 30 minutes, visit creation log entries, eligible GPS check-ins excluding overrides and finished live calls by initiating user. New status is a proxy for unanswered leads. The call module is required. The 09:00 revenue report is separate. Only its original optional WhatsApp delivery is available.
- **Security** can revoke other CRM browser sessions after password and applicable factor checks. Other accounts are unaffected. This does not revoke provider access tokens or buyer portal codes. JSON size limits count UTF-8 bytes. Test restore now includes a workspace pause.

## Verification and boundaries

| Check | Result |
|---|---|
| Node suite with temporary PostgreSQL schemas | 83 passed, no skips. Includes five new Phase 31 cases for import, session revocation, brochure visibility and both digest setups |
| Chromium | CRM including Kanban and calendar, account MFA, owner, AI sales, workflow builder, workforce, ERP, communication, growth, packages and factory journeys |
| Storage | SQLite to PostgreSQL, schema ownership lock, ID sequence, encrypted dump and restore across 48 tables, restored session clearing, repeat upgrade |
| Media | 27 generated assets in a separate batch using editorial templates. Browser checks also exercise local AI and voice. This does not measure content quality |
| Local read smoke | 100 reads, ten concurrent, p95 615 ms. No hosted load capacity conclusion |
| Dependencies | npm production audit reported 0 advisories. pip-audit on the 25 explicit media pins reported one Pillow 13.0.0 advisory, CVE-2026-137940, with no listed fixed release at audit time. The reviewed scripts do not call ImageMath. Uploaded images in publish_media.py are restricted to JPEG/PNG. Track the fix and rerun before release. Optional narrator environment, OS packages, container layers and model files are outside this result |

Security review covered the application's role and tenant boundaries, plan checks, authentication and MFA, consent, signed billing fixtures, duplicate processing, delivery uncertainty, session lifecycle, backups and release contents. This is a local defensive review with regression tests. It does not establish that all paths are secure. No independent penetration test, live vendor assessment or cloud control review was performed.

## Recovery quarantine

Use the isolated database procedure in [Phase 19](PHASE19.md). Keep the service stopped and outbound connections disabled. The SQLite restore function applies recovery31.sql automatically to the restored copy. PostgreSQL unseal only produces a dump. After restoring that dump to an isolated empty database, apply the following **only on the restored copy** with psql from the release directory. Replace pillar with the exact restored schema if different.

~~~sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO pillar;
\i recovery31.sql
SELECT count(*) AS remaining_sessions FROM sessions;
SELECT count(*) AS unpaused_firms FROM firms WHERE paused=0;
COMMIT;
~~~

Both counts should be zero. This clears sessions and invitations, pauses workspaces and published workflows, disables workforce controls, clears conversation timers and marks pending or uncertain legacy sends for review. Retain the original snapshot. Other queues and saved policies can resume on unpause. Check social publishing, calls, campaigns, agency work, recovery messages, billing, OTP access and stored credentials before restoring connectivity. Reconcile balances and provider receipts first. Use platform administration to reopen reviewed workspaces individually.

## Release gates

1. **Platform and security** — build and scan the image, run the proxy and email/OTP flows over HTTPS, establish per-tenant messaging credentials, privileged access policy, upload sandbox, record retention, export and deletion. Exercise off-host restore and rollback. Demonstrate queue recovery, observability and peak load on a single supported server before considering multiple workers.
2. **Provider and finance operations** — verify sandbox payment, duplicate/refund, renewal, suspension, wallet and invoice reconciliation. Authorize test numbers for actual consent, STOP, delivery receipts and approved templates. Test advertising and publishing only in dedicated provider accounts. Validate model and media licensing before distribution. Docker and hosted checks remain open.
3. **Product** — use the register before advertising features. Prioritize portal ingestion and external CRM sync, live reporting, accounting, invoice and calendar connectors, offline conversion attribution and finance role separation. Establish a verified account-linking and consent contract before ThePropertyPillar trials.
4. **Repeat checks** — use npm ci and npm test for SQLite. Use the dedicated disposable PostgreSQL setup in PHASE19.md for the second run. Run migration-check.mjs and upgrade-check.mjs in the local drill environment only. Browser scripts use Playwright with Chromium, synthetic fixtures and local model/media dependencies. Run factory-render-check.mjs for the full batch. Keep logs, generated samples and keys out of the release.
