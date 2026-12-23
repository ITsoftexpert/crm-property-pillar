# Phase 32 · Production SaaS and integration pilot

22 December 2026 · Independent CRM · [Open local Integration Center](http://127.0.0.1:57120/integrations)

**Release decision — supervised local pilot only.** This build supplies working integration paths and a private staging package. No live credential was provisioned, provider account connected, external message sent, ad purchased or customer record imported. Do not promise automatic access to vendor accounts based on a connector name. [Priority 1 status](PHASE32-GATES.csv) updates the earlier [gap register](PHASE31-GAPS.csv).

## Workspace owner

Open Integrations. The counters display the current screen's data, including at most 20 inbound events, 80 latest entity delivery states and 100 billing documents. Use Refresh status after changes. Hosted owners must enroll an authenticator to operate controls. Never paste secrets into the dashboard. In production use a private operator-controlled configuration. Setup required indicates missing server configuration. An enabled route is authorized to work. Accepted records only an HTTP acknowledgement. Verify delivery in the target application.

| Area | Delivered locally | Next acceptance step |
|---|---|---|
| Lead sources | 99acres, MagicBricks, Housing, Property Finder, Bayut and website routes with JSON mapping or labelled mail text, phone dedupe and normal CRM assignment | Configure the provider or an authorized mailbox adapter to sign the normalized contract below. No mailbox login, HTML extraction or scraping |
| CRM sync | Sell.Do, LeadSquared, Zoho CRM, Salesforce and Sheets adapter routes. Current lead and visit snapshots out. Signed enquiries, stage updates and visit creation in | Supply the vendor-specific adapter and external ID mapping. Only these fields and actions sync. No transcript or arbitrary record mirror |
| Messaging | Separate WhatsApp number, verification, sender and signed receipt handling for each configured inbox | Register the number, callback and tokens with the provider. Operator-configured onboarding. Embedded Signup and production template delivery remain open |
| Employee permissions | Member, Sales manager, Finance and Read only in addition to Owner. Existing agency permissions remain separate | Check role changes with real team responsibilities and refresh after changes |
| Accounting | SaaS charges generate persistent commercial invoices. Refunds generate credit notes. Download PDFs, send new documents to an email relay and send billing records plus ERP receipts to an accounting adapter | No statutory tax issuance, bank reconciliation or native Tally/Zoho Books login. Validate document numbering, seller details, tax and ledger mappings in staging |
| Calendar and API | Private Google events, one-hour reschedules with version checks, optional inbound time updates. A fixed HTTPS route receives minimal custom events | Validate the actual Google account and conflicting changes. No general no-code connector designer or arbitrary outbound URL field |
| Production controls | Hosted preflight, workspace-scoped checks, review queue, recovery quarantine, data export, review intervals and controlled erasure | Build and scan container, verify network restrictions, test load, provider recovery, media isolation, retention and off-host restore |
| ThePropertyPillar | Owner code, signed verified partner callback, attribution, unlink and one optional eligible trial | Partner website implementation, identity verification and explicit cross-site lead sync are still required. This is not SSO |

## Safe staging sequence

1. Follow [PostgreSQL and identity setup](PHASE19.md), [hosted staging](STAGING.md) and [recovery](PHASE31.md). Use a new private staging database, one application instance, canonical HTTPS origin, verified PostgreSQL TLS or private socket, distinct binary MFA and backup keys, email provider settings and durable storage. There is no schema upgrade from Phase 31. Keep software dependencies and approved model files outside public paths.
2. Store a JSON object keyed by numeric workspace ID in the file named by CRM_INTEGRATIONS_FILE. Configure the private .private/channels.json separately for messaging. For Compose, use INTEGRATIONS_PATH and CHANNELS_PATH pointing to private files. Start with empty JSON objects. Example below is deliberately incomplete. Replace every placeholder outside the repository. Use independent random signing secrets of at least 32 characters. Configure only destinations you control. Restrict outbound network access at the host. Deny access to private, metadata and link-local destinations from relay workers. The application does not follow redirects.
3. Run npm run preflight in a configured environment. For Docker use the following from the release folder. To add social tools include compose.social.yaml with the same channel file. The preflight does not contact external services.

~~~sh
docker compose -f compose.yaml -f compose.integrations.yaml config --quiet
docker compose -f compose.yaml -f compose.integrations.yaml build
docker compose -f compose.yaml -f compose.integrations.yaml run --rm crm npm run preflight
~~~

4. Keep outbound delivery off during a restore. The updated recovery31.sql clears connector grants and unfinished partner requests along with the earlier quarantine actions. Use only on an isolated restored copy. Audit all other stored policies before unpausing. The SQL assumes the current application schema with op_records. Backups and external systems have separate lifecycles.
5. Owner activation requires ENABLE. Confirm the destination in the private configuration first. CRM and accounting sync can include historical records. Email relay starts with documents dated at or after activation. STOP pauses future work, not in-flight requests. Change the account or version field when remapping credentials to another provider account so a fresh approval is required. Never reuse a destination for a different workspace.
6. Run the payment, calendar, inbox and provider acceptance cases with synthetic data before any real onboarding. Existing Stripe and Razorpay adapters and signed billing events remain in use. Check the test-mode provider ledger, receipt, credit note and workspace activation independently. Do not assume approval just because fixture tests pass.

~~~json
{
  "1": {
    "housing": {"secret":"REPLACE_UNIQUE_KEY"},
    "bayut": {"secret":"REPLACE_ANOTHER_KEY","fields":{"name":"enquiry.name","phone":"enquiry.mobile","budget":"enquiry.amount"}},
    "zoho": {"url":"https://adapter.example.test/zoho","secret":"REPLACE_CRM_KEY","account":"staging"},
    "custom": {"url":"https://adapter.example.test/events","secret":"REPLACE_CUSTOM_KEY"},
    "books": {"url":"https://adapter.example.test/ledger","secret":"REPLACE_LEDGER_KEY"},
    "billingmail": {"url":"https://adapter.example.test/mail","secret":"REPLACE_EMAIL_KEY"},
    "calendar": {"calendarId":"primary","clientId":"REPLACE","clientSecret":"REPLACE","refreshToken":"REPLACE","pull":false},
    "pillar": {"secret":"REPLACE_PARTNER_KEY"}
  }
}
~~~

## Signed adapter contract

Post JSON to /bridge/{workspace}/{key}. Keys are 99acres, magicbricks, housing, propertyfinder, bayut, website, zoho, salesforce, sell-do, leadsquared, sheets and pillar. Source authentication and forwarding belong on a trusted server. Verify the original provider event before translating it. The relay secret must never be included in the body, browser or URL.

Use Content-Type application/json, x-pillar-time containing the current Unix timestamp in milliseconds, and x-pillar-signature containing lowercase hex HMAC-SHA256 of the timestamp, newline, request path without query, newline and exact UTF-8 request body. Maximum body 32 KiB. Five-minute clock window. Use a unique event identifier of 1–120 letters, digits, underscores, dots, colons or hyphens. Retries must preserve the original event body and ID with a fresh signature. Reusing a key with a changed payload returns a conflict. The record is scoped to the firm and source.

~~~json
{"event":"form-100","name":"Example Buyer","phone":"919000000001","budget":5000000}
~~~

Incoming budget is in whole currency units. Ten-digit numbers use India as the default. Otherwise supply country digits. A text field containing separate Name, Mobile and Budget lines also works. The optional fields map uses dot-separated own property names. Keep event and op at the root. The response supplies the CRM lead ID. Matching phones do not create another lead. The import never grants marketing consent. Check published workflows before accepting live records.

For CRM callbacks use the current CRM lead id and rev from the outbound snapshot. Allowed stages are Contacted, Qualified and Negotiation. Booking and loss decisions stay inside the CRM. Visits require a valid project, available host and a future epoch millisecond time. Maintain the vendor-to-CRM ID map and suppress echoes in the adapter.

~~~json
{"event":"crm-102","op":"stage","id":7,"rev":3,"stage":"Qualified"}
~~~

~~~json
{"event":"crm-103","op":"visit","id":7,"rev":4,"project":1,"host":2,"at":1893501000000}
~~~

Outbound HTTPS posts use the same signing contract on the destination path. The idempotency-key equals event. Persist the event before acknowledging. Payload includes workspace, entity and data. Amounts and budgets in outbound records use minor currency units. The accounting route includes payment references and commercial PDF records. The email adapter receives recipient and document.download as base64. Validate the approved sender and restrict the adapter to transactional documents. Protect these records as personal data. Custom events omit names and phone numbers. Exports of erased leads use an ID and erased marker. External deletion requires adapter support.

The worker checks for changes every 15 seconds, processes at most one changed entity per connector per pass, and stores the latest status per entity. Snapshots can coalesce intermediate edits. Review indicates uncertain delivery or a conflict. Investigate the provider before typing RETRY. A retry submits current data with the same idempotency key for the same version. A stale Sending record becomes Review after five minutes. This is a single-process pilot and the current scan-based approach requires load testing before large imports.

## Messaging and partner identity

For each tenant use a separate private channel entry with waNumber as a unique phone number ID string, waToken, version, live and an inbox object with secret, verify, send and optional vaultSender. Set live and send false during configuration. The callback is /whatsapp/{workspace}. Keep the legacy /whatsapp handler for its own distinct WA_FIRM only. Test a challenge, signed inbound text, duplicate, STOP, sender selection and status progression with two test workspaces. Delivery callbacks are matched to their recorded message, number and recipient. A provider's acceptance does not prove reading.

The partner route binds the current CRM owner to a verified external subject. After enabling pillar, type LINK and optionally request the trial. The partner backend must authenticate the partner user separately and submit event, code, subject, verified true and optional campaign within five minutes. The code is single-use. Only eligible Free accounts without prior trial or conflicting billing receive 14 days. Unlink clears the association, while prior attribution and trial history remain. No site-side deployment or contact sharing occurs by default.

## Calendar and privacy

Use a dedicated Google calendar and account. The connector supports an offline user refresh token or a short-lived access token for testing. No Google sign-in token is reused. CRM is the source for event creation and removal when a visit leaves Scheduled. Optional pull polls one eligible future event after at least five minutes without a local change, when no outbound calendar update is waiting. A private, confirmed, non-recurring one-hour appointment without attendees can move. CRM availability rules still apply. Other remotely changed or missing events can require review. References include [event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), [event retrieval](https://developers.google.com/workspace/calendar/api/v3/reference/events/get) and [event updates](https://developers.google.com/workspace/calendar/api/v3/reference/events/update).

Sales managers can see the team pipeline and assign leads. Finance can view booking and payment records and post receipts but cannot refund or cancel. Read only is for inventory review. Finance and read-only seats are excluded from new sales routing and newly calculated targets. Recalculate an existing monthly target after a role change. Existing invitations use the standard Member role until updated. The owner retains administration.

Export contains the lead profile, history, messages, consent, tours and deals. It excludes raw files, backups and external data. Review intervals list up to 100 inactive Lost leads. This list never deletes automatically. ERASE followed by a space and the ID removes selected local personal fields, notes and audience records only after a revision check. Financial, file, conversation, workflow and other linked records require separate review. The audit trail and anonymous record remain. No blanket deletion assurance is made.

## Verification

Run npm test on the unpacked release. Use the disposable PostgreSQL procedure for a second run. phase32-test.js covers tenant scope, source field mapping, CRM version checks, retry, messaging, calendar, role enforcement, privacy review, partner trials and startup checks. phase23-test.js includes automatic invoice and refund cases. browser-check.mjs includes the mobile Integration Center. Use the dedicated fixture environment described in README for browser and recovery drills. Live verification remains separate.
