# Phase 40 • Operator guide

Private staging build. Use clean test tenants and synthetic contacts. Never run load, restore or deletion drills against a live database. This guide supersedes the Phase 39 managed erasure contract. Keep PHASE38.md for general operator configuration and PHASE39.md for reporting, search and retention.

## Feed onboarding

The 11 profiles in feeds40.mjs describe supported JSON exports. Match them to the contracted account export. They are fixture-tested formats, with no promise that all partner plans expose these fields or provide public endpoints. Partner authentication and export access remain external. Zoho and Salesforce use their separate paginated clients.

1. Copy an anonymized sample into a private JSON file. For the offline preview, CONFIG only needs key and optional field overrides. For example

       {"key":"housing","rowsField":"response.leads","phoneField":"buyer.mobile","nameField":"buyer.name","idField":"ref"}

       {"response":{"leads":[{"ref":"SAMPLE-1","buyer":{"name":"Sample","mobile":"919999000001"}}]}}

2. Run `node operator38.mjs preview CONFIG SAMPLE`. The output only contains counts and rejected data row numbers starting at 1. Resolve missing IDs, duplicate numbers and rejected rows before live import. Require an external ID by setting idField. Configure complete international numbers. The CRM treats 10 digits as Indian domestic numbers.
3. Export arrays, rows envelopes and the paths below are supported. A vertical bar inside a field override separates fallback paths. Dotted paths resolve own properties. Repeated ID with the same normalized number collapses within a page. Conflicting IDs with different numbers block that page. The same ID on separate pages must be reconciled upstream. The CRM uses the normalized phone for matching and a signed event digest for retries. An error after forwarding previous pages does not roll them back.
4. Supply per-tenant key, workspace, origin, secret and the credential for a trusted HTTPS feed as in PHASE38.md. Use `node operator38.mjs contacts CONFIG` for one run and `node operator38.mjs schedule CONFIG` after acceptance. For cursor feeds send next as an opaque string. Limit each page to 2,000 rows and 4 MiB. Choose only trusted endpoints and restrict operator network egress.
5. For the Google Sheets API set key sheets, spreadsheet, range such as Leads!A1:C2001 and either token or oauth. The first row contains unique field names. Use text format for phone numbers. See the [Sheets values endpoint](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get). Split larger sheets into approved ranges.

| Profile | Envelope | Example name | Phone | ID |
|---|---|---|---|---|
| exotel | Calls | CallerName | From | Sid |
| myoperator | data.calls | caller_name | caller_number | call_id |
| knowlarity | objects | customer_name | customer_number | call_uuid |
| 99acres | leads | NAME | MOBILE | LEAD_ID |
| magicbricks | responses | sender_name | sender_mobile | response_id |
| housing | data.leads | full_name | phone_number | lead_id |
| bayut | results | name | mobile | reference |
| propertyfinder | data | name | phone | lead_id |
| sell-do | data.leads | full_name | mobile | lead_id |
| leadsquared | Prospects | FirstName | Phone | ProspectID |
| sheets | values | Name | Phone | ID |

## Managed permanent deletion

**Boundary.** A CRM purge physically deletes the eligible prospect row and supported child rows from the active relational tables. A blank retired item reserves the numeric ID because SQLite may reuse a deleted maximum ID. Case and receipt evidence, a tenant HMAC suppression tag and non-contact identifiers remain. This operation does not sanitize disk sectors, backups, WAL, free text, logs or independent exports. Use the Phase 39 retention policy and reconcile restored snapshots while isolated.

1. Review and pause old operator jobs before upgrading the CRM and operator together. Old managed cases without a case ID need review after the next due tick. Previously cleared records need separate reconciliation. Legacy one-off local anonymization and stand-alone provider deletion do not prove permanent removal.
2. In Integrations → Privacy review inspect a Lost lead. Compare detected recipients to the actual inventory of processors. Manually reconcile any missing recipients. Resolve finance, document, active visit, ERP and outstanding delivery holds with the responsible reviewer. Confirm the exact recipient list and PURGE followed by a space and the ID. Inspect pending deliveries. Scheduled outreach is suppressed. Wait 24 hours. Changes to eligibility or a hold can require another review. A hold cannot revoke requests already sent.
3. Set the erasure service URL path to /erasure. Use the signed operator service described in PHASE38.md with key erasure, a private directory per workspace, a distinct secret and enabled false until authorized. For each provider configure processors[provider] with url, token, verifyUrl, verifyToken and mapping from CRM lead IDs to verified remote ID strings. Use different HTTPS endpoints and separate credentials for deletion and read-only verification. The managed route refuses an ordinary recoverable DELETE. Use a trusted processor that can inspect all copies within the agreed scope.
4. After reviewing identity, eligibility and remote mapping, approve the exact current request using `node operator38.mjs approve CONFIG EVENT HASH`. Both the signed request and local receipt of that request must be under five minutes old. Await a fresh CRM poll if expired. The write follows the PHASE39 permanent-erasure contract and uses the event as Idempotency-Key. A .started marker blocks duplicate writes. Investigate an ambiguous submission with the processor. Never remove the marker to force a retry.
5. The status endpoint receives POST with operation verify-erasure, event, workspace, provider and remote. Echo those identifiers exactly. Return status pending or recoverable true while processing. Final confirmation requires status purged, recoverable false and an opaque receipt of 1–120 letters, digits, dots, underscores, colons or hyphens. Keep personal data out of receipts. The service polls on subsequent signed requests without repeating the write. It authenticates the final receipt for the CRM using the shared route key and binds it to the workspace, event, case, provider and lead. Verify actual downstream coverage separately. The receipt represents the configured processor's assertion.
6. Investigate jobs in Review before authorizing Retry. An invalid identity, changed mapping, missing proof or incomplete recipient prevents clearance. Confirm CRM purged, disappearance from CRM and rejected re-import. For a restored database, run recovery31.sql only on the isolated restore as directed, compare with current deletion evidence and reapply outstanding cases before reconnecting.

## Security and acceptance

Use per-route secrets, separate operator permissions, a restricted outbound network and encrypted storage. Keep operator request and receipt files private. Validate reverse proxy header handling and microphone permission on staging using the [OWASP response header guide](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html). Check the local npm audit snapshot in the kit and repeat the audit at deployment.

Run npm ci and npm test with Node 24.13 or later in a disposable environment. The focused command is node --test phase40-test.js phase32-test.js. Browser tests use the separate Playwright, Whisper and synthetic audio prerequisites in README.md. No live credentials or customer data are supplied. Independent assessment, production infrastructure, processor evidence and real account acceptance remain release gates.
