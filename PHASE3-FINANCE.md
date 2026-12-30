# Phase 3: finance and optional connections

This delivery is in `Pillar-CRM-working`, on top of update `4757ee9`. It reuses the updated connection cards, encrypted workspace vault, owner/session/MFA checks, existing checkout and billing ledgers, ERP receipts, signed bridge, partner grants and lead ingestion. Phase 2 lead adapters and tables are unchanged.

The first accounting path is **Zoho Books**, and the primary payment acceptance path is **Razorpay sandbox**. Existing Stripe and Tally integrations remain available. No real gateway transaction, accounting write, email or website deployment was performed during implementation; automated provider calls use isolated fixtures.

## Start locally

Use Node 24.13+ and the existing local database and keys. The recent project update introduced `nodemailer` and `@simplewebauthn/server`; install the locked dependencies first.

```powershell
cd C:\Users\hp\Desktop\Itsoft\CRM-property-pillar\Pillar-CRM-working
npm.cmd ci --ignore-scripts
npm.cmd start
```

Open `http://127.0.0.1:57120`. Keep this terminal running; the same service processes finance jobs. Restart the service after installing these code updates.

Normal startup reuses the existing workspace vault key, or creates `.private/workspace-email.key` for a standalone installation when needed. Preserve that key and the existing MFA/file/backup keys. The Phase 2 `.private/lead-integrations.key` is independent and must also be preserved if lead connections use it. No additional finance encryption key or finance-specific credential environment file is required.

Use the application's existing signup/sign-in flow. Local signup verification follows `RUNTIME.md`; an unconfigured local preview writes codes to `.private/Signup-preview.txt`. Do not use the separate Performance Ads demo for setup: it intentionally blocks integration writes and uses synthetic data.

If the existing local setup needs an administrator, the established command is:

```powershell
npm.cmd run admin -- admin@example.com
```

Use an unused email and save the generated password privately. This creates a privileged account in the selected database. Configure an authenticator in **Security**, or Windows Hello in **Signup Delivery**. Every Payment Setup mutation requires fresh verification. Authenticator codes are single use; wait for the next code between actions. Windows Hello retains its existing localhost restriction.

## PostgreSQL migration

For an existing PostgreSQL installation, take the established backup, stop CRM and all matching workers, then use its migration role and verified TLS settings:

```powershell
$env:CRM_PG_FILE = 'C:\private\pillar\postgres.json'
npm.cmd run upgrade20
npm.cmd start
```

This is an additive, idempotent upgrade. Existing users, companies, leads, payments and receipts are retained. SQLite applies the same table additions on startup. Fresh PostgreSQL installations continue to use the existing `npm.cmd run migrate` workflow with the updated `schema20.sql`.

| Addition | Purpose |
| --- | --- |
| `platform_billing` | One platform merchant configuration, encrypted credentials, revision, test and enable state. It is managed by Super Admin, independently of workspace accounting. |
| `billing_inbox` | Verified normalized billing events, provider/event ID uniqueness, connection binding, processing state, attempts, retry time and redacted errors. |
| `billing_inbox_due` | Index for received/retry processing. |
| Existing `op_records` | Workspace `finance3Connection`, `finance3Mapping`, durable `finance3Job` and explicit `paymentRefund3` records. No separate customer/lead/receipt ledger is created. |

`finance-schema.js` supplies the additive DDL to startup and `upgrade20.js`; `node build-schema.js` regenerates the fresh PostgreSQL baseline. Docker packaging includes the new modules. Staging Caddy permits `/finance-hooks/*`, whose requests require their own signatures.

## 15. Platform payments

Open **Platform Super Admin → Payment Setup**, or `/payment-setup` after signing in. Workspace owners cannot read or change platform merchant secrets.

1. Choose Razorpay and Sandbox. Save the `rzp_test_...` Key ID, secret and a separate webhook signing secret of at least 16 characters. Stripe may be selected instead, using its matching test secret and webhook secret. Saving credentials disables checkout until API access is verified.
2. **Test provider API access** performs a real authenticated read: Razorpay payments or Stripe account identity. Invalid credentials show Setup required. It does not charge a card or prove webhook ownership.
3. Configure the canonical public HTTPS `CRM_ORIGIN` on the service and the displayed `/billing/razorpay` or `/billing/stripe` callback at the provider. A loopback-only instance can test API access but cannot enable hosted checkout. Test and live credentials cannot be mixed.
4. Enable checkout after the successful API test. Owners use the existing **Plans / Packages** checkout. Server pricing, workspace order identity and the existing charge/credit/entitlement services remain authoritative.
5. Complete an actual sandbox payment. Match amount, currency, provider payment ID and CRM order. The Payment Setup screen separately shows whether a signed payment webhook has been received and processed for the current connection revision.
6. Test a declined/cancelled checkout, a repeated provider webhook, a successful renewal, failed renewal and cancellation. Duplicate events/payment IDs must not add credits or activate a package twice. Existing package/subscription fixture tests remain in the full suite.
7. For a delayed webhook, use **Fetch verified provider status**, or **Check payment status** under the owner's orders. The adapter fetches the saved checkout/subscription and verifies its CRM reference before applying captured/paid data through the same billing service. Expired links are recorded as expired. If checkout creation was uncertain and the remote ID was not saved, supply the checkout/subscription ID from the provider dashboard; the provider record must prove the original CRM reference. This does not create another checkout.
8. For an unrefunded one-time credit top-up, enter its verified payment ID and confirm `REFUND`. The request is persisted before the provider write. A pending acknowledgement leaves credits unchanged. **Fetch refund status** performs a read and reverses credits only when a matching full refund is processed. Duplicate checks never submit another refund. Unknown outcomes stay Review.
9. Package, subscription and partial refunds retain the existing separate finance review/operator workflow. Recording a review is not an automatic balance or service-access adjustment. Supported full package refunds received through the existing signed webhook flow continue to work.

Verified events are persisted before processing. Temporary creation-order races retry in the background; other mismatches remain Review. Retry stored event reuses the saved normalized event. A corrected signed retry can replace an entirely rejected event before it has changed the billing ledger. Processed events are not processed again. A Super Admin may explicitly close a review with `CLOSE` and provider/ledger evidence; that records no balance adjustment and leaves an event tombstone.

Replacing/disconnecting a merchant is blocked while subscriptions, pending orders, unresolved inbox events or pending/uncertain refund requests still depend on it. Reconcile these first. Do not rotate to another merchant account while historical requests remain unresolved. Live setup additionally requires the explicit `LIVE PAYMENTS` confirmation, a non-staging HTTPS configuration and Razorpay merchant account binding. Keep the existing deployment preflight and provider permissions in force.

Dashboard payment settings override startup gateway credentials, including a disabled dashboard record. `CRM_BILLING_FILE` remains the existing operator configuration for pricing, pack and legacy gateway setup; it is not exposed to workspace owners.

References: [Razorpay webhooks](https://razorpay.com/docs/webhooks), [Payment Links API](https://razorpay.com/docs/api/payments/payment-links), [Stripe test mode](https://docs.stripe.com/testing).

## 16. Zoho Books reconciliation

Open **Owner → Integrations → Finance and partner connections**.

1. Save the Zoho data centre (`in`, `com` or `eu`), organisation ID, OAuth client ID/secret and refresh token. Use an active **INR** test organisation with access to organisation settings, invoice reads and customer-payment reads/creation.
2. Test connection, then refresh status. The worker refreshes OAuth access and reads the selected organisation. Missing access or a different/inactive organisation remains Setup required / Review.
3. Map an existing CRM deal to the exact Zoho customer and invoice IDs. The CRM deal must belong to this workspace. Create the customer/invoice in the test accounting system first; this delivery does not invent ledgers, customers or tax invoices.
4. Select a verified positive ERP receipt and confirm `POST`. No amount/customer/invoice from the browser is used as an independent financial record; these come from the saved ERP receipt and mapping.
5. The adapter searches bounded payment pages for the deterministic `pillar-WORKSPACE-receipt-RECEIPT` reference. An existing payment is read and matched. Before a new post it verifies invoice customer, INR currency, status and outstanding balance. The request's Sending phase is persisted before the external write.
6. After posting, the adapter reads the payment back and checks remote ID, exact amount, currency, customer, invoice allocation and reference. Only then is the job Matched and the remote ID saved in the existing `post33` record.
7. Repeat the same receipt action: no second post should occur. Simulate a timeout after provider acceptance: the job becomes Review, and **Retry / check remote status** performs lookup/readback. It does not blindly repost an uncertain payment.
8. If the remote ledger proves nothing was posted, an owner may supply its evidence reference and confirm `NOT POSTED` to authorize another attempt. The worker still searches before writing. A mismatched amount/customer/invoice stays Review. Do not authorize a second write based solely on a timeout.
9. An existing native Zoho remote ID is read back with its original receipt reference. A legacy attempt without a known outcome remains read-only until reviewed. The old direct Zoho posting control is disabled once this workspace uses Finance connections.

Negative/refund receipts require their existing separate reconciliation. TallyPrime XML/direct posting remains available through its existing card and operator configuration; the new native readback path in this delivery is Zoho Books. Avoid enabling another accounting relay to post the same receipts into the same organisation/company.

Reference: [Zoho customer payments](https://www.zoho.com/books/api/v3/customer-payments/), [Zoho invoices](https://www.zoho.com/books/api/v3/invoices/).

## Dedicated invoice email

The new Invoice email card is independent of signup and workflow sending. It reuses the existing Gmail/Resend transport and encrypted-vault helpers.

1. Configure a dedicated Resend sender/key or Gmail address/App Password. Alternatively, explicitly copy the **already verified** workspace sender with Use verified workspace sender. This does not inherit workflow enablement: test and enable invoice email separately.
2. Send a test to an inbox you control, refresh status, check that inbox/spam and enable invoice emails. Tests are limited to five per hour and at least one minute apart. Another test after an uncertain send needs explicit confirmation.
3. Billing documents are generated by the existing verified-charge → `invoice32` flow. Select one and send it. Its recipient is the workspace owner on record, and the PDF is generated from that workspace's verified billing document. A stale/changed recipient is rejected.
4. Repeating the same document action reuses its durable job and does not send again. An older legacy invoice-relay attempt that is Accepted/Sending/Review blocks a new duplicate send until that result is reconciled.
5. Resend acceptance saves the provider email ID. **Check delivery status** reads its provider status; Delivered appears only for a delivered result. Failed/bounced/complained/delayed outcomes are shown separately. Gmail SMTP acceptance cannot establish inbox delivery and has no delivery-status API in this integration.
6. A timeout, crash after sending or expired Sending lease remains Review. An uncertain email is not automatically resent. Check the provider and inbox first.

Saving the native invoice connection suppresses the old `billingmail` relay for this workspace, including after disconnect, so old settings cannot silently resume. Existing unrelated workflow, signup and WhatsApp settings remain independent. Invoice jobs are manual, explicit sends; there is no automatic bulk email of historical documents.

## 17. ThePropertyPillar.com account linking

The CRM-side setup, verification, pairing, login grant and unlink/revocation paths are implemented. The actual property website backend is a separate installation and must mount the supplied adapter with its own authenticated sessions and database mappings.

1. Website operator and CRM owner agree the workspace ID, a separate signing secret of at least 32 characters and the property website origin. The default approved origins are `https://thepropertypillar.com` and `https://www.thepropertypillar.com`. Workspace owners cannot approve another domain. For an authorised staging website, the platform operator may set `CRM_PARTNER_ORIGINS` to a comma-separated HTTPS origin allowlist before startup.
2. On the website backend, copy `partner-website-adapter.mjs` and `portal38.mjs`. They use only Node built-ins. Construct `partnerWebsite(...)` with the canonical CRM HTTPS origin, the website's real verified session/CSRF callback, a server-side subject → workspace mapping and a server-side workspace → signing-secret mapping.
3. Mount POST `/api/pillar/connection` using the **original raw JSON body**, method and headers. Return the result from `adapter.connection(...)`. This verifies the CRM's signature and returns proof bound to a fresh challenge and workspace. It performs no login or account linking.
4. Mount an authenticated POST exchange route using `adapter.exchange(...)`. Its `verifiedSession(request)` must use the actual current website session and CSRF/origin validation; its `resolveWorkspace(subject)` must look up the stable subject on the server. Never take verified identity, secret or workspace authority from the browser.
5. Save the approved origin and shared secret in the CRM Partner card, Test connection and refresh. Missing website implementation returns Setup required / Review. Enable account linking only after the website proves the connection.
6. Use the existing Messaging and partner access controls to create the five-minute pairing code. On the website, send `intent: "link"`, that code and explicit `consent: true` through the authenticated exchange handler.
7. For sign-in, the authenticated website sends `intent: "login"` through the same handler. Its one-minute grant is redeemed by the linked CRM owner with the existing authenticator requirement. Do not put grants in URLs or logs. Serve exchange responses with `Cache-Control: no-store` and rate-limit the website route.
8. Verify the correct workspace, another-workspace denial, expired/reused grants, unlink and disabled-route revocation. Direct CRM sessions remain independent. A Buyer Portal UI change is not the implementation of this separate main-website account link.

Illustrative backend wiring (use your site's actual authentication/mapping functions):

```javascript
import { partnerWebsite } from './partner-website-adapter.mjs';
const adapter = partnerWebsite({
  origin: process.env.CRM_HTTPS_ORIGIN,
  verifiedSession: verifyCurrentWebsiteSessionAndCSRF,
  resolveWorkspace: findApprovedWorkspaceByVerifiedSubject,
  connectionFor: findPrivateConnectionByWorkspace,
});
// POST /api/pillar/connection:
// await adapter.connection({ method: req.method,
//   headers: req.headers, rawBody: ORIGINAL_UTF8_REQUEST_BODY });
// Authenticated website exchange route:
// await adapter.exchange(req);
```

The functions are deliberate integration points, not simulated authentication. Actual website deployment cannot be completed without that site's backend code/access and verified account mapping.

## 18. Approved custom feeds

The Custom feed card supports signed inbound `lead.enquiry` and `connection.test` events, with an optional independently verified outbound relay.

1. Save a project in the active workspace, a unique shared signing secret and a field mapping such as `{"name":"contact.name","phone":"contact.phone","email":"contact.email"}`. Only these approved paths are read. Name and phone are required; email and campaign ID are optional.
2. Use the displayed `/finance-hooks/WORKSPACE/custom` callback. An inbound-only Test action explains that a real signed event is required; it does not claim successful provider connectivity.
3. The sender signs the original UTF-8 body with HMAC-SHA256 over `TIME + "\n" + PATH + "\n" + RAW_BODY`, using a 13-digit millisecond timestamp within five minutes. Send `x-pillar-time` and the hexadecimal `x-pillar-signature`, with JSON content type.
4. To verify transport without creating a lead, send `{"type":"connection.test","event":"unique-test-id","data":{}}`. For an enquiry use:

   ```json
   {
     "type": "lead.enquiry",
     "event": "stable-provider-event-id",
     "data": {
       "contact": {
         "name": "Fictitious Buyer",
         "phone": "+91 98765 43210",
         "email": "buyer@example.test"
       }
     }
   }
   ```

5. Accepted means durably queued. The worker resolves the project from saved server-side settings and calls existing lead ingestion/deduplication/assignment. Browser/payload workspace/project fields do not route the event. Repeated event IDs do not reprocess; changed data under the same ID is rejected. A new event with the same normalized phone adds enquiry history without replacing first touch or reassigning staff. Marketing consent is never inferred.
6. For outbound snapshots, supply an approved public HTTPS endpoint. Test it, return the connection-test proof below, then explicitly enable the outbound relay. Existing signed custom snapshots share lead/stage/visit data under their existing permission rules. Private-network DNS answers, IP literals, unsafe URLs and redirects are blocked for the managed relay; DNS is pinned into the TLS request.

Connection-test response contract:

```text
{ event: REQUEST.event, workspace: REQUEST.workspace, status: "accepted",
  proof: HMAC_SHA256(secret, "connection-response\n" + workspace + "\n" + event) }
```

Normal outbound acknowledgement contract:

```text
{ event: REQUEST.event, workspace: REQUEST.workspace, status: "accepted",
  receipt: STABLE_REMOTE_REFERENCE,
  proof: HMAC_SHA256(secret, "relay-response\n" + workspace + "\n" + event + "\n" + receipt) }
```

The receiver must durably deduplicate the supplied event/idempotency key. It must verify the original source before translating an external feed. MyOperator/Knowlarity and other feeds remain tied to their actual approved use case rather than being enabled implicitly.

## Jobs, logs and recovery

- Finance jobs persist in `op_records`, with encrypted payloads, stable identities, connection revisions, two-minute leases, attempts and redacted results/errors. The existing server polls every 2.5 seconds and processes one finance job per cycle. It must stay running for jobs/retries.
- Temporary pre-write provider reads retry with exponential backoff, up to five attempts. An external write moves to Sending before dispatch. Unknown accounting writes require lookup; unknown emails are held for review. A connection/owner revision is checked before external writes and before applying late results.
- Disconnect removes connection credentials, cancels waiting/in-flight local work and revokes an enabled partner/custom route. An external request already accepted by a provider cannot be recalled; its uncertain local outcome is reviewed rather than blindly repeated.
- `recovery31.sql` retains finance jobs, workspace connections, mappings and refund requests under `restore-finance3-*` kinds for manual inspection. Restored workspaces remain paused. Review these records and provider ledgers before re-authorizing connections or resuming work. Preserve the platform merchant configuration/key with the existing protected backup and reconcile any restored billing inbox before rollout.
- Existing Tally/XML imports, independent external operators and legacy adapters can have their own side effects. Keep one approved route per destination/receipt and reconcile existing remote references when transitioning.

## Commands and verification

```powershell
npm.cmd run test:finance
npm.cmd test
npm.cmd run test:performance-demo
```

For the same finance tests on an isolated QA PostgreSQL database (the account must be allowed to create/drop test schemas):

```powershell
$env:PILLAR_FINANCE_PG_FILE = 'C:\private\pillar\postgres-qa.json'
npm.cmd run test:finance
Remove-Item Env:PILLAR_FINANCE_PG_FILE
```

The PostgreSQL path also upgrades an existing schema twice and checks preservation of existing users. Never point the verification harness at the production service database. Implementation verification used an actual isolated PostgreSQL 19 server, including native receipt readback, payment/refund reconciliation and migration tests.

Browser checks follow the project's existing Playwright convention:

```powershell
npm.cmd install --prefix .private/verification --no-save --ignore-scripts @playwright/test
$env:PLAYWRIGHT_MODULE = './.private/verification/node_modules/@playwright/test/index.mjs'
$env:PLAYWRIGHT_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run check:finance-ui
```

The optional install command is only needed when Playwright is unavailable; it is not a new runtime dependency. Adjust the Chrome path to the installed browser. The browser harness uses an isolated in-memory CRM and provider fixtures, checks the real settings forms/MFA path, text contrast and desktop/mobile layout. Screenshots are saved under ignored `.private/finance-check/`.

Implementation verification:

| Check | Result |
| --- | --- |
| Full application suite | 224 tests: 221 passed, 3 optional audio tests skipped, 0 failed. |
| Finance checks on SQLite | 13 passed. |
| Finance checks and additive migration on actual PostgreSQL 19 | 14 passed, including applying the upgrade twice and retaining existing users. |
| Existing Performance Ads demo | 4 passed. |
| Browser | Workspace settings, signed mapped intake, Super Admin MFA, setup-required checkout, readable text and mobile layout passed. |

Manual acceptance must use real sandbox/test accounts: gateway success/failure/duplicate/renewal/refund, one mapped accounting receipt and its remote readback, invoice acceptance and delivery separately, website pair/login/unlink, one mapped custom enquiry plus duplicate and repeat-phone checks. Repeat with a member account and a different workspace; these controls and records must stay owner/workspace scoped.

## Environment and supplied access

| Setting/access | Purpose |
| --- | --- |
| Existing `CRM_ORIGIN` | Canonical public HTTPS host for checkout and provider callbacks. |
| Existing `CRM_PG_FILE` | Production/staging PostgreSQL connection with verified TLS. |
| Existing workspace/MFA vault key | Encrypts finance credentials in separate namespaces. No new finance key variable. |
| Existing `CRM_BILLING_FILE` | Legacy/operator gateway and pricing defaults; dashboard gateway settings take precedence. |
| Optional `CRM_PARTNER_ORIGINS` | Platform-approved comma-separated property-website HTTPS origins; defaults to the two official origins above. |
| `PILLAR_FINANCE_PG_FILE` | Test-only isolated PostgreSQL configuration. |
| `PLAYWRIGHT_MODULE`, `PLAYWRIGHT_EXECUTABLE` | Optional browser verification tools. |
| Provider accounts | Razorpay sandbox or Stripe test keys/webhook secret; Zoho test organisation/OAuth/customer/invoice; verified email sender. Enter secrets in the correct settings UI, not source or chat. |
| Website backend | Actual session/CSRF implementation, verified subject/workspace mapping and deployment access for the supplied adapter. |

## Modified files

New: `payment-setup.js`, `finance-integrations.js`, `finance-adapters.js`, `finance-http.js`, `finance-schema.js`, `public/finance-integrations.js`, `partner-website-adapter.mjs`, `finance-integrations-test.js`, `finance-integrations-check.mjs`, this guide.

Extended: `billing.js`, `providers.js`, `integrations.js`, `vendor33.js`, `workspace-email.js`, `server.js`, `upgrade20.js`, `schema20.sql`, `recovery31.sql`, `public/account.js`, `public/integrations.js`, `public/vendor33.js`, `public/ui.js`, `public/index.html`, `public/style.css` (scoped finance card styles), `package.json`, `Dockerfile`, `.dockerignore`, `Caddyfile.stage35`, `README.md`, `RUNTIME.md`.


## Payment Setup verification update — 29 December 2026

Open Platform Super Admin → Payment Setup (/payment-setup). On the existing local
runtime use http://localhost:57120/payment-setup for Windows Hello. If both an enrolled,
available Windows Hello passkey and an authenticator exist, each payment form provides
a **Verify with** choice. Select **Authenticator code** to enter a fresh TOTP. On hosted
HTTPS origins, use the enrolled authenticator; this build's Windows Hello RP remains
localhost. An unusable/missing factor shows Security setup instructions and blocks
submission. Do not reset existing passkeys or use the admin password as payment MFA.

The browser prepares the payment payload once: normalize an empty revision to null,
remove the UI-only verification selector, set workspace:null explicitly to match the
shared request helper, and include scope:paymentsetup in the exact approved payload.
After Windows Hello only passkeyProof is attached. The global passkey digest algorithm,
session/admin binding, expiry, single-use grants and user-verification requirement are
unchanged. Signup Delivery retains its own action scope and first/additional enrollment
checks. All nine supported payment operations (save, test, enable, disconnect, recover,
retryEvent, closeEvent, refund, refundStatus) have a payment-specific approval allowlist.
Approving one action/payload does not authorize another action, amount, field or screen.

Save does not enable checkout. A successful API test does not bypass the existing
verified-gateway and canonical HTTPS CRM_ORIGIN prerequisites. Localhost-only testing
therefore remains checkout-disabled even after Windows Hello and a successful test.
This authentication update adds no schema migration, runtime dependency or credentials.
Restart the normal backend and reload matching browser assets when ready to use it.

Verification commands remain npm.cmd run test:finance and npm.cmd run check:finance-ui,
using the Playwright setup above. The browser check includes finance-payment-auth-check.mjs:
actual form submission with a Chromium virtual WebAuthn authenticator; exact approved
versus submitted payloads; action/amount/field, session/admin, replay, expiry and cross-screen
rejection; local checkout blocking; Signup Delivery passkey smoke; and authenticator
selection when both factors are enrolled. The HTTPS test is an isolated local TLS proxy
with a synthetic host, Secure cookies, an in-memory hosted-mode backend, a retained
passkey and generated test TOTP. It does not contact a deployed staging host or a gateway.

The TLS test uses OpenSSL (Git for Windows supplies the default path). If needed, point
the process-scoped PILLAR_TEST_OPENSSL at the installed executable. Its short-lived test
certificate/key and encrypted signup fixture live in a private OS temporary directory
and are removed after the run. Synthetic credentials and OTPs are never logged; screenshots
are captured only after password/code fields are empty under ignored .private/finance-check/.

Results for this update: test:finance 16 passed; check:finance-ui passed for localhost
virtual Windows Hello and the isolated HTTPS authenticator fixture. Real deployed HTTPS
staging, actual Windows Hello hardware, Razorpay Sandbox credentials, checkout/payment,
and signed provider webhook verification remain manual checks; none were performed here.
