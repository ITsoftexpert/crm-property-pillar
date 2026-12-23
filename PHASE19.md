# Pillar | Phase 19 operator guide

22 December 2026 · Private acceptance build · Public registration remains closed

## What is running

The original Mac pilot was migrated to PostgreSQL 16.16 in the local pillar_19 database, schema pillar, with an application role separate from the cluster administrator. The cluster accepts only a Unix socket inside the private directory. Local trust depends on the OS account and directory permissions. Do not reuse that cluster configuration on a network. The service is loopback-only on port 57120. The old SQLite file remains a rollback checkpoint. New writes go exclusively to PostgreSQL.

The source contained one account, four plans and zero customer workspaces. Migration copied five rows across 37 eligible tables, including empty tables. Old sessions and invitations are deliberately invalidated. Sign in again and reissue outstanding invitations. Synthetic migration tests cover leads and workspaces separately.

Use Start CRM.command on this Mac. The launcher locates the existing local PostgreSQL binaries and Homebrew client. On a new machine, install dependencies with Node 24.19 and `npm ci --ignore-scripts` first. A new unpacked folder without PostgreSQL configuration runs an empty local SQLite pilot. Generate distinct MFA and backup keys before enabling their features. The release excludes private data, models, credentials and database binaries.

## Sign-in and freemium

- Register on Free or select Growth for 14 days. An owner can start an unused trial later. No payment method or automatic charge is required. Trial eligibility is once per workspace and owner account. Business-level duplicate checking across identities remains open.
- The monthly INR defaults are Free ₹0, Starter ₹999, Growth ₹2,999 and Pro ₹5,999. Limits are editable in platform admin. The current catalog is authoritative at checkout. Existing recurring charges use the agreed price until the contract ends. Changing plan limits also changes the corresponding service limits.
- Owners use Plans for checkout, credit history, receipts and renewal cancellation. Security supports authenticator setup by QR or manual key, eight single-use recovery codes and account linking. Save recovery codes privately. Setup and removal revoke other sessions. Hosted administrators must enroll before managing the platform. For a lost device use one recovery code to sign in and a different one to change settings. Hosted admins cannot disable MFA through this UI. Operator-assisted credential recovery and privileged factor replacement require a reviewed support process.
- Hosted password signups and password logins without TOTP require an eight-digit email code with five attempts and a five-minute lifetime. Local email sending is off. TOTP is the second step once enrolled. Google sign-in checks the verified Google identity and still requires enrolled MFA. Google-only signups set a backup password. To link an existing account, first sign in, then choose Security → Connect Google and confirm the password and enrolled second factor. An email match alone never attaches an existing account. No customer contact, calendar or portal scopes are requested.
- Payment providers, Google and email are off on the current local pilot. Registration and password sign-in remain available locally. All real provider secrets stay outside the repository. ThePropertyPillar.com linking remains disabled.

## Billing behavior

Plans and one-time AI top-ups are separate from the Phase 18 catalog estimator. The estimator never grants feature access. The server fixes price, pack size and workspace before redirecting to a hosted checkout. Only verified payment events change entitlements. Do not mark an order paid from a browser redirect. Repeated events and repeated payment references cannot grant the same credit twice.

| Event | Result |
|---|---|
| First paid recurring invoice or subscription charge | Activate the selected plan up to the verified period end |
| Paid renewal | Advance the entitlement once. Older periods cannot shorten current access |
| Failed payment | Record past due. No paid extension. Expired access returns to Free and records stay |
| Cancel renewal | Request end-of-cycle cancellation. Existing paid access runs through its paid date |
| Provider cancellation | Close that subscription. A late charge for a closed order goes to review |
| Paid credit pack | Credit the workspace ledger once. The default example is 100 credits for ₹199 |
| Full matching credit-pack refund | Reverse the original credits once. Credits previously spent can leave a negative balance |
| Partial, unmatched or plan refund | Reconcile manually under platform billing review. No automated money movement |
| Uncertain creation, missing webhook or mismatched payment | Block overlapping purchases or reject the event. Reconcile the order and provider records before attempting another purchase |

The credit wallet first uses the included monthly AI sales allowance with rollover at the IST month boundary. Additional AI conversation replies and eligible follow-ups consume one purchased credit each. Purchased units carry forward across months and downgrades. They do not enable paid-only channels. There is no automatic wallet refill. PDF extraction, transcription, executive questions and workforce planning are outside this meter. The balance is a service quota, with no cash withdrawal. In-place proration, annual subscriptions, tax invoices, coupons, dispute management and automatic subscription refund reconciliation remain outside this release. Razorpay subscriptions are configured for up to 60 monthly cycles. Stripe renews monthly until cancelled. Currency is INR for both providers. Confirm commercial defaults, merchant capabilities and tax treatment before accepting real payments.

## Provider setup in private staging

Use one merchant account per platform provider for CRM subscriptions. These credentials are separate from company marketing accounts. Use test mode and a dedicated staging origin. Never put files under public, in a ZIP, in logs or in chat.

| Environment variable | Server-only file or value |
|---|---|
| CRM_ORIGIN | Canonical HTTPS origin without trailing slash. Register this origin plus /oauth/google as the exact callback |
| CRM_PG_FILE | JSON object with host, port, database, user, password, schema and ssl. For TCP use ssl with rejectUnauthorized true and trusted ca PEM. Use a direct connection, no transaction pooling |
| CRM_MFA_FILE | Independent binary 32-byte encryption key for enrolled secrets. Keep it available across restarts and recovery |
| CRM_BACKUP_KEY_FILE | Different binary 32-byte key for backups |
| CRM_EMAIL_FILE | JSON with key and from for the platform Resend identity |
| CRM_GOOGLE_FILE | JSON with clientId and clientSecret for Google OAuth web client, or a file containing null when disabled |
| CRM_BILLING_FILE | JSON as below. An empty object disables payments |
| CRM_PG_DUMP | Optional absolute pg_dump executable. Use a client matching the server version |
| CRM_BACKUP_DIR | Optional private backup destination. Default .private/backups |

Illustrative structure, with placeholders only

```json
{
  "stripe": {"key":"sk_test_PLACEHOLDER","webhook":"whsec_PLACEHOLDER"},
  "razorpay": {"id":"rzp_test_PLACEHOLDER","key":"PLACEHOLDER","webhook":"PLACEHOLDER","account":"acc_PLACEHOLDER"},
  "pack": {"credits":100,"amount":19900}
}
```

The pack amount is in paise. Register these signed POST endpoints. The ingress proxy must preserve raw request bytes and signature headers.

- /billing/stripe — invoice.payment_succeeded, invoice.payment_failed, checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired, customer.subscription.updated, customer.subscription.deleted and charge.refunded.
- /billing/razorpay — subscription.charged, subscription.pending, subscription.halted, subscription.cancelled, subscription.completed, subscription.expired, payment_link.paid, payment_link.expired and refund.processed. Use separate API and webhook secrets. Confirm event availability for the merchant account.
- Verify success, abandonment, decline, retry, out-of-order delivery, duplicate IDs, cancellation, refund and provider-dashboard reconciliation with test merchants. Check that the period, subscription identifier, order metadata and amount in each delivered payload match the adapter before opening access. Review provider retries and signed event failures. Live use remains gated on this evidence.

Implementation references include [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [Google token verification](https://developers.google.com/identity/sign-in/web/backend-auth), [Stripe subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks), [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create), [Razorpay subscription events](https://razorpay.com/docs/webhooks/subscriptions/), [payment link events](https://razorpay.com/docs/webhooks/payment-links/) and [webhook verification](https://razorpay.com/docs/webhooks/validate-test/).

## Deployment and migration

1. Provision a private PostgreSQL database and a dedicated schema owner. Restrict runtime privileges to required DML, sequences and function execution. Keep migration and restore privileges separate. Use verified TLS on TCP. Test against an isolated database and preserve a fresh backup. Never point migration at an active source. The migration refuses an existing target schema.
2. Generate separate keys in a protected directory using `node backup.js keygen PATH` for each. Do not regenerate existing keys. Set the variables above. For Docker Compose, export CRM_ORIGIN plus POSTGRES_PATH, MFA_PATH, KEY_PATH, EMAIL_PATH, GOOGLE_PATH and BILLING_PATH as absolute secret file paths readable by the container user.
3. For an empty target run `npm run migrate -- --empty`. For a stopped Phase 18 or Phase 19 source use `npm run migrate -- /path/to/pilot.sqlite`. The tool checks SQLite integrity, creates a versioned PostgreSQL schema inside a transaction, binds row values, compares each table count, sets identity sequences and then installs triggers. In-flight sends enter review. Check totals, permissions and scheduled actions before enabling outbound integrations. Do not import a Phase 19 MFA database without its original key.
4. For Compose use `docker compose config --quiet`, `docker compose build --pull`, then `docker compose run --rm crm node migrate.js --empty` only if the target is new. Start with `docker compose up -d`. The image expects an external PostgreSQL instance. Match the image's pg_dump major to the database. Configure the TLS gateway for loopback 57121 and preserve Host and Origin. Do not log query strings or request bodies. Restrict access to staging users, enforce ingress limits and monitor GET /readyz. Create a platform admin in a private terminal using `docker compose exec crm node server.js admin ADMIN_EMAIL` and store the generated password privately.
5. This build admits one active app instance per database schema. PostgreSQL is accessed through a single worker connection with synchronous transaction boundaries. The hosted watchdog exits after losing database access so a supervisor can restart the process. The image runs the core with deterministic AI fallback. Provision Linux media dependencies, local inference and model isolation separately. Horizontal scaling, highly available scheduling and production load validation remain open.

## Recovery

The PostgreSQL scheduler creates an encrypted custom-format dump on startup if today's snapshot is missing and checks hourly thereafter. The daily boundary is UTC. Monitor backup age and errors. Keep an independently secured off-site copy plus separately escrowed MFA and archive keys. PostgreSQL backups contain all tenants and credential records. Archive storage, retention, rotation and recovery objectives require operator configuration.

```sh
umask 077
node pg-backup.js save /private/path/unique.enc
node pg-backup.js unseal /private/path/unique.enc /private/path/new.dump
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname=EMPTY_RECOVERY_DATABASE /private/path/new.dump
```

Only restore trusted snapshots into an isolated empty recovery database. Use matching PostgreSQL tools. The Mac fixture used pg_restore 18 against PostgreSQL 16, so the test removed the unsupported transaction_timeout statement from the fixture's SQL prologue before loading it through psql. The regular custom archive remains unchanged. Follow [Phase 31 recovery quarantine](PHASE31.md) on the isolated restored copy. After restore, keep network delivery off, revoke sessions and outstanding invitations, pause workflows and agents, inspect pending and uncertain sends and reconcile changes since the snapshot. Compare all monetary balances and provider subscriptions. Re-enable traffic after sign-off. A rollback to SQLite after any new PostgreSQL writes requires reconciliation first.

## Validation and limits

The automated suite covers 23 cases. Normal runs use SQLite. For PostgreSQL, use a dedicated test database with PGHOST, PGPORT, PGUSER and PGDATABASE, then run `PILLAR_PG_TEST=yes npm test`. In-memory fixtures use disposable PostgreSQL schemas. SQLite-specific file recovery tests retain SQLite. migration-check.mjs is a separate local disposable schema and restore drill for the private pillar_19 cluster. Six Chromium scripts cover the desktop, mobile, AI/media, workflow, owner, workforce and security/credit screens. Use the Playwright and media setup in README. Tests use synthetic contacts, fake exchanges, provider request fixtures and signed test events.

No real payments, external OTP deliveries, Google token exchanges, public deployments or customer imports were performed. Docker is unavailable on this Mac. The Compose configuration was parsed as YAML only. Public readiness still depends on actual test-merchant and Google acceptance, TLS and image verification, restore exercises off-host, monitoring, operational account recovery, privacy review, load and independent security testing. See PHASE18-GAPS.csv for earlier product gaps outside Phase 19.
