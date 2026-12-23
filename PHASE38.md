# Pillar CRM | Phase 38 operator guide

Private release candidate. Keep PHASE35.md for deployment and provider account setup. PHASE37.md describes the previous signed relay contract. This release supersedes its single-membership sign-in restriction and snapshot-only failover description. Keep test and production configuration separate. Never put provider tokens or portal secrets in browser code.

## Reproduce the checks

1. Use Node 24.13+ in the 24 release series. In an empty extracted folder run npm ci and PILLAR_AI=off npm test. Run npm audit --omit=dev separately. Test Python helpers with python3 -B test35.py and the pinned media environment with python -B test37.py.
2. For PostgreSQL set PGHOST to an isolated Unix socket directory, PGPORT, PGUSER, PGDATABASE and PILLAR_PG_TEST=yes. Use a disposable test cluster. Run npm test and node failover-check.mjs. Point CRM_PG_FILE at a private PostgreSQL config using the local socket and test database pillar_19 for node load38-check.mjs, node migration-check.mjs and node upgrade-check.mjs. The load harness creates a random schema, starts two local test processes, stops the first, verifies sessions and committed writes, then drops only its own schema. The migration drill requires matching PostgreSQL client utilities. Never run against production.
3. Use sh stage34.sh with PGBIN set as described in PHASE37.md. For browser scripts use Chromium, Playwright and the model and media prerequisites from PHASE36.md. The handover includes the exact journeys and test results. The main PostgreSQL suite and the SQLite suite use the same scenarios.

## Active and standby CRM

Set CRM_STANDBY=yes on a second identical web process pointing to the same PostgreSQL database and schema. Use separate listen endpoints, matching keys, credentials, binaries and canonical origin. At startup the standby waits for the same PostgreSQL advisory lock used by the primary. Only the leader starts the HTTP listener and embedded schedulers. The waiting instance does not serve readiness. Configure the supervisor so a waiting standby is not treated as a crash. Route requests only to the ready endpoint. Test proxy handover, database outages, attachment availability and backups on the target system. A live process which hangs while retaining the lock requires intervention. Use a single primary writer and a separate supervisor for worker37.mjs.

The load drill covers process loss and resumption against a healthy local database. It does not reproduce a network partition, database loss, traffic spikes, vendor latency or concurrent AI generation. Reconcile in-flight external effects with providers before authorizing retries. Repeated state reads share a maintenance pass for up to 500 ms. Mutations invalidate this shortcut. Session, access and tenant records are read on each request.

On restore use recovery31.sql inside a transaction on an isolated copy. Portal links and grants are cleared. Prior finance requests, conversion permissions, provider deletion requests and snapshot jobs are preserved under restore38- kinds for manual review. Reconcile all outstanding requests, renew consent and re-authorize connections before enabling any delivery. Old backups and operator files need their own retention schedule.

## ThePropertyPillar integration

Import portal from portal38.mjs on the portal server. Create an exchange handler with origin, verifiedSession and resolveWorkspace. The first callback must verify the actual current authenticated portal session, CSRF token and origin, returning verified, csrfValid and a stable subject. The second must look up the workspace and secret from a server-side mapping by that subject. Never trust a browser-supplied workspace ID, identity or verification flag. The adapter accepts POST with body intent link, the CRM pairing code and explicit consent true, or intent login. Require recent portal authentication and rate limiting. Return the result to the authenticated user over HTTPS with Cache-Control no-store. Never log the response or place grants in URLs.

The grant lasts one minute and is consumed with the owner's authenticator. A linked owner can also belong to other companies. The partner session stays in the linked company. Switching companies, joining a company, agency access and account changes require direct sign-in. Unlinking or disabling the route revokes associated portal sessions. Direct sessions remain independent. The portal account still links to one owner workspace at a time.

## Daily reports, CRM intake and finance operators

operator38.mjs is an optional isolated Node service and CLI. Run it outside the web application under a separate user. Restrict configuration and storage to the designated operator. Use per-workspace, per-route configuration files with origin, workspace, key and a distinct secret matching CRM_INTEGRATIONS_FILE. Do not enable external actions in the locked staging stack. All adapter tests used simulated responses.

| Command | Required operator setup |
| --- | --- |
| node operator38.mjs pull CONFIG YYYY-MM-DD | Use key searchconsole and site, or businessprofile and numeric location string. Supply a short-lived OAuth token from the operator's credential service. Schedule daily for a complete reporting date. Review late source corrections. |
| node operator38.mjs contacts CONFIG | For zoho set region in, eu or com and page 1–10. For salesforce set the tenant my.salesforce.com host and API version such as v60.0. Supply token. Up to 100 rows per invocation. Salesforce reads the latest 100. Reconcile pagination and source deletions separately. |
| node operator38.mjs forward CONFIG INPUT | Supply one normalized JSON event supported by the selected CRM, portal, call, metrics, taxack or settlements route. Validate source identity and consent upstream. Identical payloads generate the same event ID. |
| node operator38.mjs serve CONFIG | Use key financeops or erasure, port above 1024 and a dedicated private dir. Put an authenticated HTTPS proxy in front of this loopback service. Preserve path /financeops or /erasure and signed headers. Use separate spools per workspace. |
| node operator38.mjs approve CONFIG EVENT HASH | Only a separate authorized operator should execute this after reviewing the signed request, identity, amount and destination. Use the full event ID and hash from the request. The approval config needs enabled true. Requests expire after 24 hours. A started marker prevents automatic re-execution. Review ambiguous outcomes before any new action. |

Refund approval requires currency, payments keyed by commercial ref with verified provider, order, amount in minor units and id from the provider. Stripe requires a test secret under stripe and payment intent ID. Razorpay uses razorpay.id, razorpay.secret and payment ID. These adapters accept test credentials only. Refund confirmation depends on the independent signed CRM payment webhook. Admin Billing review records evidence for partial or recurring exceptions without automatically changing credits or entitlements.

For an issuance request configure issuer.url and issuer.token for an authorized external relay. It receives the draft, workspace, event and order identifiers. Require a receipt, matching serial and IRN. Verify with finance before forwarding the taxack record. The commercial PDF remains a draft. An operator receipt is not a statutory invoice.

For deletion configure zoho.region or salesforce.host and version, token and mapping keyed by CRM lead ID containing the independently verified remote ID. Only Zoho CRM and Salesforce lead deletion are implemented here. Never infer a remote record from a phone match alone. Pending erasure is polled every five minutes using the original event until a receipt arrives. Outbound lead and visit sync to that CRM stops on request. Other processors, prior exports, backups, linked records and retention holds require separate review. Provider deletion and permanent purge may be different operations.

## Owner and creative tools

Try payments by project, average payments by agent last 30 days, project wise outstanding, visits by source or bookings by broker. Payments include negative entries. Active bookings exclude cancellations. The date window follows the measured record. Confirm commands before writing. Supported forms include remind me to call lead 12 in 30 minutes and lead 12 te note call tomorrow. Queries are restricted to permitted entities, supported joins and aggregates.

In Growth Studio select Reel, upload an MP4 up to 8 MiB, enable Trim a reel, choose start and a 3–60 second duration, then save and preview. The owner needs video access. The cut is centered, vertical and silent. Review the crop and audio before publishing. Configure the pinned isolated Python runtime under PILLAR_FACTORY_PYTHON. Run the deployment with CPU, memory and temporary storage limits. Retain a private copy of the original. See PHASE37.md for mounted storage expiry.

Booking conversion events include latest ad network, source event and campaign when available. A Google click ID is included only if matched to that source event. Confirm mapping and attribution with the target network. Real vendor posting, statutory checks, portal deployment and external security sign-off are outside the local evidence.
