# Phase 2: integration foundation and lead intake

Work is in `Pillar-CRM-working`. This delivery adds Meta Lead Ads, Google Ads lead forms and Google Sheets intake. Existing CRM, publishing, reporting and signed portal adapters are retained; this delivery does not implement new external CRM, publishing, reporting or portal adapters.

## What was reused

- Node 24 HTTP server, sessions, workspace membership, owner checks, hosted MFA and module/plan permissions.
- `workflows.js` ingestion and `estate.js` lead creation, normalized-phone deduplication and round-robin assignment. Incoming integration leads appear in the existing Pipeline.
- Existing `audience`, `ad_events`, `history` and `op_records`. Importing a lead never grants marketing consent.
- Existing SQLite startup migrations, PostgreSQL schema generator and `upgrade20.js` deployment upgrade.
- Existing Integration center, forms, cards, notifications and responsive styles.

## Start on Windows / PowerShell

From this repository's `Pillar-CRM-working` directory:

```powershell
cd C:\Users\hp\Desktop\Itsoft\CRM-property-pillar\Pillar-CRM-working
node --version
npm.cmd ci --ignore-scripts
npm.cmd run setup:lead-integrations
$env:CRM_INTEGRATION_KEY_FILE = (Resolve-Path .private\lead-integrations.key).Path
npm.cmd start
```

Node 24.13+ is required. Use `npm.cmd` if PowerShell blocks `npm.ps1`. The setup command creates a 32-byte binary key only when absent and preserves an existing key. A local key was generated during implementation in the ignored `.private` directory. Never commit it or send it in chat. Back it up separately from the database and preserve it across restarts. Losing it prevents decrypting credentials, queued events and import previews. Key rotation is not automated.

The variable above applies to that PowerShell session; configure it in the service environment for persistent operation. This application does not automatically read `.env` files. Without the variable, the Integration center shows Setup required and cannot save provider credentials.

Open `http://127.0.0.1:57120/integrations` and sign in as the workspace owner. Use an active lead-intake package or an eligible Growth trial. Existing local registration uses the application's verification flow; local preview codes are in `.private/Signup-preview.txt`. Create a project in Inventory before configuring a mapping. Hosted owners must complete Security → authenticator setup.

## Existing PostgreSQL upgrade

Back up the existing database and keys using the established backup procedure. Stop the CRM before upgrading. Keep the existing verified TLS configuration and other service settings.

```powershell
$env:CRM_PG_FILE = 'C:\private\pillar\postgres.json'
$env:CRM_INTEGRATION_KEY_FILE = 'C:\private\pillar\lead-integrations.key'
npm.cmd run upgrade20
npm.cmd start
```

`upgrade20` is additive and idempotent. It creates four tables and three indexes without rewriting existing leads:

| Table | Purpose |
| --- | --- |
| `lead_connections` | Workspace/provider/account, AES-256-GCM encrypted credentials, connection generation, verification and sync status. Provider/account is globally unique to prevent cross-workspace ownership ambiguity. |
| `lead_mappings` | Verified connection's form/campaign/account → project. Project ownership is checked against the authenticated workspace. |
| `lead_integration_events` | Encrypted normalized data or Meta lead reference, unique `(connection,external)` event identity, processing state, attempts, lease, batch, lead and project. |
| `lead_integration_jobs` | Durable tests, import previews, imports and recurring Sheets sync, with encrypted job data and redacted summaries. |

SQLite applies the same additive definitions on startup. PostgreSQL definitions use BIGINT and are included in `schema20.sql` for a fresh installation through the existing `npm.cmd run migrate` workflow. Do not run `migrate` over an existing schema. `lead-integration-schema.js` is the shared source for the additive upgrade; regenerate the fresh baseline with `node build-schema.js` after changing the schema.

Container deployments can mount the new key using the supplied override:

```powershell
$env:INTEGRATION_KEY_PATH = 'C:\private\pillar\lead-integrations.key'
docker compose -f compose.yaml -f compose.lead-intake.yaml config --quiet
docker compose -f compose.yaml -f compose.lead-intake.yaml build crm
docker compose -f compose.yaml -f compose.lead-intake.yaml stop crm
docker compose -f compose.yaml -f compose.lead-intake.yaml run --rm crm npm run upgrade20
docker compose -f compose.yaml -f compose.lead-intake.yaml up -d crm
```

Keep the existing Compose variables and any other overrides used by your installation. Hosted preflight checks that the integration key is distinct from the MFA and backup keys. Docker packaging includes the new modules. The staging Caddy allowlist now permits `/lead-hooks/*`; these routes authenticate provider requests independently of staff sessions.

## Provider setup and manual UI verification

### Meta Lead Ads

1. Integration center → Lead intake connections → Connect a provider → Meta Lead Ads.
2. Supply the Page ID, a currently supported Graph API version (`vNN.0`), Page access token, App secret and a private verify token of at least 16 characters. Save. The status starts as Setup required.
3. Test connection queues real Graph API reads of the Page identity, an accessible lead form and its lead-ID list. Refresh status to see the result. Missing forms or denied access remain Setup required; complete the lead-generation test below to verify end-to-end delivery as well.
4. Configure the displayed callback URL, `https://YOUR_CRM_HOST/lead-hooks/meta`, in the Meta App. Enter the same verify token. Subscribe the Page object to `leadgen` and install/subscribe the app on the intended Page. Multiple Pages may use the shared callback: each Page resolves to its own saved workspace connection, and every Page's signature is verified before the batch commits. A connection-specific `/lead-hooks/meta/{connectionId}` URL is also supported.
5. Give the app and token approved Page/lead access, including `leads_retrieval` and the permissions required by Meta for subscription and campaign fields. Business verification, app review, Leads Access Manager permissions and token renewal remain account-owner responsibilities.
6. Configure mapping using the form ID, campaign ID or an explicit whole-account fallback and select the project. Form mapping has priority over campaign, then account fallback.
7. Use Meta's Lead Ads Testing Tool with fictitious contact information. Refresh status. The event should become Processed and appear in Pipeline with a staff assignee. In Notes & history, verify the mapped project and enquiry count.
8. Send the same event again: there must be one lead, one enquiry and one assignment. A different provider lead ID with the same phone must add a repeat enquiry to that lead while preserving its original source and assignee.
9. Try a form without a matching form/campaign/account mapping. Its authenticated event waits as Pending mapping and creates no lead. Save a valid mapping; the worker requeues pending events automatically.

Meta POSTs require a valid `X-Hub-Signature-256` over the original request body. The worker retrieves lead details from the Graph API using the saved Page token; unverified webhook fields cannot set workspace/project. Full-width numeric provider IDs retain their digits rather than rounding through JavaScript numbers.

References: [Meta lead retrieval](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/), [Page lead webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-leadgen/).

### Google Ads lead forms

1. Connect Google Ads lead forms with the Google Ads account ID and a private webhook key of at least 16 characters. Use a separate key for each account. Saving credentials does not verify the connection.
2. Copy the displayed `https://YOUR_CRM_HOST/lead-hooks/google/{connectionId}` callback into the lead form's webhook integration. Set its key to the same value saved in CRM.
3. Configure the form/campaign-to-project mapping. A Google webhook does not independently prove an Ads customer ID; authority comes from the saved connection-specific key and callback, with project routing from server-side mappings.
4. Test connection explains the remaining step. Use **Send test data in Google Ads**. A valid `is_test: true` payload is durably logged as Test received, verifies the connection, and creates no lead or assignment. Refresh the CRM screen to check it.
5. Submit a controlled real enquiry. Verify Processed, the Pipeline entry, project, source and staff assignment. Repeat the same provider ID and then use a different ID with the same phone to verify replay protection and repeat history.
6. A wrong key returns 403 and creates no event. An authenticated event with an invalid phone becomes Failed with a redacted reason. Configure or correct the source and use Retry event when appropriate.

The configured `google_key` is Google's supported webhook verification mechanism. Ads lead-form intake does not require a Google Ads reporting developer token. The key is removed from the normalized event payload and is never returned by the settings API.

References: [Google webhook implementation](https://developers.google.com/google-ads/webhook/docs/implementation), [Google test payloads](https://developers.google.com/google-ads/webhook/docs/testing).

### Google Sheets

1. Enable Google Sheets API for a Google Cloud project. Use a service account and share the spreadsheet with its `client_email`, or obtain a dedicated OAuth client ID, client secret and offline refresh token with Sheets read permission. Google sign-in credentials are not reused.
2. Add permanent enquiry IDs to the sheet, for example:

   ```csv
   Enquiry,Buyer,Mobile,Email
   enquiry-001,Test Buyer,9876543210,buyer@example.test
   enquiry-002,Repeat Buyer,+91 98765 43210,buyer@example.test
   enquiry-bad,Invalid Buyer,not-a-phone,
   ```

3. Connect Google Sheets. Use the spreadsheet ID from its URL, a bounded range starting with headers at row 1 (for example `'Leads'!A1:H1000`) and exact column headers. Map the stable enquiry ID, name and phone. Email and an ISO timestamp with timezone are optional. A service account JSON may be pasted into the credential field; for OAuth use `{"clientId":"...","clientSecret":"...","refreshToken":"..."}`. Credentials are encrypted and the form resets after saving.
4. Set interval to 0 for manual sync or 15–1440 minutes for automatic sync. Automatic sync begins only after the first reviewed import. There is a 10,000-row limit per connection.
5. Configure the spreadsheet account-to-project mapping. Test connection performs a real API read. Preview latest sheet queues a read and validation without creating leads. Refresh status and expand Recent jobs and import summaries.
6. Inspect valid/new/repeat/duplicate/invalid counts, a masked-phone sample and row errors. Invalid rows are skipped, and duplicate IDs within a sheet are flagged. Confirm by selecting **Sync now — import reviewed rows**. This imports the reviewed snapshot; previewing again fetches newer changes. Previews expire after 24 hours or a connection change.
7. Refresh status until intake results show processed/failed/pending counts. The two valid example rows must create one lead and two enquiries. The invalid phone must be reported and skipped.
8. Preview and sync unchanged rows again. There should be no extra lead, enquiry or assignment. Reordering or editing a row while keeping its enquiry ID does not create a new enquiry. Add a genuinely new enquiry with a new ID to record a repeat on the same phone. Do not use phone numbers or row positions as enquiry IDs.
9. For automatic sync, keep the server running, append a new enquiry and wait for the configured interval. A durable scheduled job should appear. Read failures retain their error/retry state; missing credentials or permissions show Setup required.

The adapter calls Google OAuth token endpoints through `google-auth-library` and reads `sheets.googleapis.com/v4/spreadsheets/.../values/...` with read-only Sheets scope for service accounts. No simulated connection or import success is returned by runtime code.

Reference: [Sheets values.get](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get).

## Processing and recovery

- The application's existing server process polls durable integration tables every 2.5 seconds, processing one job and at most ten events per cycle. No Redis, external queue service or separate worker installation is required. Work resumes after server restart. The server must remain running for imports, retries and recurring sync.
- Each claim has a two-minute lease. An expired Processing lease is recoverable. Only its current lease and connection generation may commit, preventing a disconnected or replaced connection's in-flight response from creating a lead.
- Transient provider/network errors retry after 30 seconds, 1 minute, 2 minutes and 4 minutes, with at most five attempts. Missing access, bad data and exhausted retries remain Failed for review. Retry event / Retry job explicitly requeues them.
- Disconnect removes stored credentials and cancels waiting/in-flight work and previews. Existing lead history and event-ID tombstones remain. Reconnect the same provider/account to preserve replay protection. Cancelled events require an explicit retry after reconnecting.
- First-touch source and attribution are recorded separately from each genuine enquiry in `op_records`. Repeat enquiries do not reassign the lead, replace its original source/stage or restart first-contact deadlines. Staff can see the project and enquiry count in the existing Notes & history dialog.
- Server-side owner/session/workspace and hosted MFA checks protect all controls. Received events and job summaries are returned only for the active owner's workspace. Events keep encrypted payloads; errors expose bounded application reasons rather than provider response bodies, credentials or contact fields. Samples in the owner's import preview intentionally show names and masked phones.
- Existing `/ads/meta`, `/ads/google` and signed `/bridge/...` routes remain for compatibility with older operator-managed configurations. To move an existing source to the new foundation, configure its encrypted connection and mappings, switch the provider's callback to `/lead-hooks/...`, then remove its old lead-form credentials from the private channels configuration and restart. The old routes retain their previous behavior and do not gain the new mapping/retry controls.
- Use the established restore/quarantine workflow. Restored firms are paused, so intake cannot ingest leads until workspace access is restored. Review provider connections, queued events, mappings and the restored encryption key before resuming. Restoring the wrong key does not produce successful syncs.

## Environment variables

| Variable | Use |
| --- | --- |
| `CRM_INTEGRATION_KEY_FILE` | New: private file containing exactly 32 binary bytes; required to save/decrypt provider credentials and run jobs. |
| `CRM_PG_FILE` | Existing: explicit PostgreSQL configuration. Hosted TCP connections require verified TLS through the existing configuration loader. |
| `CRM_ORIGIN` | Existing: canonical HTTPS CRM origin for hosted operation. The displayed callback must be publicly reachable by providers. Local loopback alone cannot receive real provider webhooks. |
| `INTEGRATION_KEY_PATH` | New Compose override: host path to the private integration key. |
| `PILLAR_LEAD_PG_FILE` | Test-only: isolated PostgreSQL configuration; tests create/drop random schemas. Never point verification at the production service database. |
| `PLAYWRIGHT_MODULE` | Optional browser verification: path/package resolving Playwright, matching the existing project's browser-check convention. |
| `PLAYWRIGHT_EXECUTABLE` | Optional browser verification: installed Chromium/Chrome executable. |

Provider tokens, webhook keys and Sheets credential JSON are saved via the owner settings UI and encrypted in the database. No provider environment variables are required for these new adapters. Existing hosted mail, MFA, backup and billing settings continue to apply.

## Automated verification

Implementation verification: the full suite passed **177 tests**, with **3 existing optional audio tests skipped** and no failures. The isolated PostgreSQL run passed **13 checks**, including an idempotent upgrade of an existing schema. Desktop/mobile browser verification passed. Provider traffic in automated checks uses fixtures; live account acceptance is pending the owner's credentials and configuration.

```powershell
npm.cmd run test:lead-integrations
npm.cmd test
```

Tests use isolated fixtures and synthetic identities. Runtime adapters remain real. The test suite covers encrypted credential/API redaction, owner/member access, workspace isolation, foreign mappings, unsigned/invalid requests, concurrent duplicate events, existing-phone repeats, mapping precedence, atomic shared Meta batches, stable Sheet IDs, previews, row errors, scheduled sync, failed-job retry, expired leases, disconnect races and SQLite restart durability.

With a separate QA PostgreSQL database and account permitted to create/drop schemas:

```powershell
$env:PILLAR_LEAD_PG_FILE = 'C:\private\pillar\postgres-qa.json'
npm.cmd run test:lead-integrations
Remove-Item Env:PILLAR_LEAD_PG_FILE
```

This also verifies upgrading an existing schema twice without replacing its data. During implementation these checks were run against an isolated actual PostgreSQL 19.0 server; fixture transports were used for provider calls. Hosted TLS, production deployment and real provider acceptance require the account configuration above.

With Playwright available (the example installs optional tools outside application dependencies):

```powershell
npm.cmd install --prefix .private/verification --no-save --package-lock=false --ignore-scripts @playwright/test
$env:PLAYWRIGHT_MODULE = './.private/verification/node_modules/@playwright/test/index.mjs'
$env:PLAYWRIGHT_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run check:lead-integrations-ui
```

The browser check uses its own in-memory CRM and provider fixtures. It checks Google connection/mapping, repeat history, Sheets preview/import, result summaries and mobile overflow. Screenshots are written under ignored `.private/lead-intake-check/`.

## Changed files

| Files | Change |
| --- | --- |
| `lead-integrations.js` | Connections, encryption, request verification/routing, mappings, durable jobs/events, retries and recovery. |
| `lead-adapters.js` | Real Meta/Google/Sheets adapters, provider verification and normalization. |
| `lead-integration-schema.js`, `schema20.sql`, `upgrade20.js` | Shared additive definitions, fresh PostgreSQL baseline and existing-schema upgrade. |
| `server.js`, `preflight32.js` | Authenticated settings endpoint, signed callbacks, scheduler, key configuration and hosted key separation. |
| `workflows.js`, `estate.js`, `public/crm.js` | Reused ingestion/assignment with enquiry history, first touch and existing lead history display. |
| `public/lead-integrations.js`, `public/integrations.js`, `public/index.html`, `public/ui.js` | Existing-design connection, mapping, preview, sync, error/retry and disconnect controls. |
| `Dockerfile`, `.dockerignore`, `compose.lead-intake.yaml`, `Caddyfile.stage35` | Include modules and key mount; allow authenticated provider callbacks in staging. |
| `setup-lead-integrations.mjs`, `package.json` | Idempotent local key setup and verification commands. |
| `lead-integrations-test.js`, `lead-integrations-check.mjs` | API/database/recovery and desktop/mobile verification. |
| `README.md`, `RUNTIME.md`, this guide | Setup and handover documentation. |

## Needed from the account owner

- Meta App/Page access, approved lead/subscription permissions, supported Graph version, Page token and App secret.
- Google Ads lead-form access to configure the callback/key and send a provider test.
- Google Cloud Sheets API access and a service account shared on the sheet, or dedicated offline OAuth credentials.
- Spreadsheet ID/range/header choices, stable enquiry IDs and actual provider form/campaign → CRM project mappings.
- A reachable HTTPS callback host for real webhooks, active workspace/module access and preserved private encryption key.

Real account connectivity cannot be verified until these are supplied in the settings UI. Do not paste secrets into source control, chat or screenshots.
