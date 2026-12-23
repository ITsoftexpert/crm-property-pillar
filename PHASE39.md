# Phase 39 • Owner analytics, connectors and deletion

Private staging release. This guide supersedes overlapping limits in PHASE38.md. Use synthetic data first. Leave external actions disabled. Host installation, live linking, real transactions and compliance approval are separate.

## Owner analytics

Use Command Center → Explore CRM data. Compare net collections by project and source this month versus previous month. Check the displayed dimensions, period and sample counts. Verify with a manual report from the same records. Test another workspace and a non-owner. An optional local model sees the question, so keep personal details out of prompts. Model plans may miss filters. Choose the fields manually for decisions. PILLAR_AI=off disables private model inference.

Use POST /api/bi through the authenticated app with op explore and text for AI planning or op aggregate and a plan such as

    {"op":"aggregate","plan":{"metric":"collections","group":"project","split":"source","period":"month","compare":true}}

The allowlist and metric-specific grouping rules are in analytics39.js. No free-form SQL. Amounts use CRM records. Conversion measures the current booked outcome of leads created in the selected period. Collections include signed adjustments. Prior periods follow the IST date windows in analytics39.js. Avoid interpreting an incomplete month as a full month.

## Connector setup

Use the per-workspace operator configuration, signing and separation in PHASE38.md. Keep all tokens outside the repository and private volumes outside the web root. One key per service. Start with a one-off contacts or pull command. Then use `node operator38.mjs schedule CONFIG` with intervalMinutes from 15 to 1440. Search and Business Profile use lagDays (default 3). Monitor failed cycles and reconcile missed dates with pull. Repeated contact scans rely on stable source IDs.

* Zoho, Salesforce and Google clients accept oauth with clientId, clientSecret and refreshToken in place of token. Test expiry and revocation. Bound contact runs with maxPages (default 25, maximum 100). Compare results to [Zoho records](https://www.zoho.com/crm/developer/docs/api/v8/get-records.html) and [Salesforce queries](https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_query.htm). Check total coverage against the source account.
* For exotel, myoperator, knowlarity, 99acres, magicbricks, housing, bayut, propertyfinder, sell-do, leadsquared and sheets use a trusted HTTPS feed and bearer token. Supply rows and an optional next cursor token for the same endpoint. Match the fields in contacts39 and phase39-test.js. These inputs require the vendor export or a translation endpoint. Test duplicate IDs, malformed phones and pagination before scheduling.
* Run `node operator38.mjs serve CONFIG` with key conversions, dedicated dir and port behind a signed route. enabled must be true for submission. Google needs customer and action digit strings, OAuth, version and developerToken for adjustments. Check [Google ingestion](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events) and [adjustments](https://developers.google.com/google-ads/api/docs/conversions/upload-adjustments). Meta needs version, dataset, token and optional testCode. Check [event parameters](https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/server-event). Verify consent, network IDs, currency, order and cancellation. Meta BookingCancelled is a custom signal. Reconcile revenue separately. A .started file without .ack requires investigation before retry. Accepted events still need attribution checks.
* For [Exotel agent calls](https://developer.exotel.com/api/make-a-call-api) use CRM_VOICE_FILE with provider exotel, firm numeric ID, sid, key, token, from (Exophone), agent (first leg), region india or singapore, allow (E.164 destination list) and live false until authorized. Use a hosted origin. The adapter only records submission. Confirm the outcome with the operator. Recording and automated speech callbacks remain Twilio features. Test withdrawal and provider changes while scheduled.

## Deletion runbook

1. Owner opens Integrations, selects a Lost lead and inspects its current revision, recipients and holds. Compare the list with the external processor inventory. A missing recipient requires manual reconciliation. Do not proceed under a retention obligation.
2. Use HOLD and the lead ID to suspend. For an eligible test case confirm PURGE and the ID with the exact recipient list. The CRM scheduler waits 24 hours and checks eligibility again. A changed record can require a fresh review. Check the case before separately approving any remote job. A hold cannot recall an in-flight request.
3. Run the isolated erasure service and approve command described in PHASE38.md. For permanent deletion set processors keyed by provider with url, token and mapping from lead ID to verified remote ID. The trusted processor must implement POST with Idempotency-Key, event, workspace, provider, remote and operation permanent-erasure. Require matching event, status purged and receipt. Test mismatched receipts. Native Zoho and Salesforce DELETE may leave recoverable data. Use the processor route when permanent removal is required.
4. Verify all confirmations and local clearance. CRM anonymizes the lead, clears supported linked rows and retains case evidence and a tenant-specific suppression tag. Test re-import. Financial links, files and other blockers need review. Check free text, external copies, exports and audit logs separately. Restore only into quarantine and reconcile deletions after the snapshot before enabling workers.
5. Run `node retention39.mjs POLICY.json` against an isolated backup folder. Example preview

        {"dir":"/private/backups","prefix":"postgres","days":90,"keep":3,"holds":[],"enabled":false}

   Review every filename. Use pillar or postgres daily encrypted files. Test a recent restore, set verified to an object with name and sha256 for a retained file, then obtain operator approval before scheduling with enabled true. Enabled runs unlink eligible files. Keep holds as exact filenames. Verify offsite copies separately. No retention period is implied by this example.

## Reproduce

Use npm ci with the supplied lockfile. Run node --test --test-concurrency=4 test.js crew-test.js phase*-test.js against disposable storage. Run phase39-test.js for the adapter fixtures and phase32-test.js for integrated privacy and owner checks. See Local-test-results.txt in the kit for the tested scope. Never run failover, restore or load tests against a production database.
