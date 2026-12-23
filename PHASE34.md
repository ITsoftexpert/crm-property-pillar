# Phase 34 · Staging and launch decision

**Hold public launch.** Local acceptance and external vendor acceptance are separate. No vendor test account or public hostname is bundled.

## Local rehearsal

Install Node 24.13+, OpenSSL 3 and PostgreSQL 16. Run npm ci. Set PGBIN to the absolute PostgreSQL bin directory if the adjacent Mac development binaries are absent. Use a short project path for the PostgreSQL Unix socket.

- npm run stage starts a socket-only cluster under .private/stage34 and runs a disposable schema through a locally certified HTTPS listener. The client explicitly trusts the generated certificate for this test. Nothing is added to the system trust store. Synthetic email, signed Stripe events and an offline sales assistant are used. The test exercises registration, MFA, AI-assisted inventory search, visit confirmation, booking, duplicate handling, ERP refund, voucher export, paid access with inventory, GST draft PDF and re-login. It uses a test schema and does not modify the persistent preview.
- npm run stage -- serve opens the persistent offline preview at http://127.0.0.1:57134. Register a separate synthetic user. The preview uses schema pillar_staging, its own key and local HTTP. Preview data remains in the private directory. It does not load hosted credentials. Stop the preview before stopping the cluster with "$PGBIN/pg_ctl" -D "$PWD/.private/stage34/db" -m fast -w stop.
- npm test uses temporary storage by default. Browser journeys additionally need the development Playwright, media, speech and Ollama fixtures. No real messages, credentials, transactions or private databases are part of the release.

## Hosted staging

Use a separate host and database. Do not share published ports, keys, volumes, customer data or provider accounts with production. Set CRM_ENV=staging explicitly in the shell before invoking cloud33.sh. Without it the historical production project is selected. Use a dedicated private staging hostname, network access restriction and verified TLS PostgreSQL client JSON with schema pillar_staging. Use a test email sink and dedicated email identity. Email OTP can leave the hosted application. Restrict recipients at the mail provider.

Follow [configuration and cloud commands](PHASE33.md). Start with empty integration routes, disabled live channels, post flags false and test payment keys. The staging preflight rejects live billing mode, outbound channel flags, direct accounting posting, social/growth/voice files and configured relays. Booking and ledger writes to external services require a separately controlled vendor test environment. Production Razorpay requires the matching account field. Verify backups off-host and rehearse rollback before activating a release.

Run the following only on the configured staging host. Replace 1 with the staging workspace. The checks use direct API reads, OAuth refresh and a Tally export request. They never create payments, vouchers or messages. They require a private test bridge, a manually mapped test number in channels.json and permission to read the Zoho organisation. Embedded signup needs its own browser acceptance. Missing, mismatched and failed results block acceptance.

```sh
export CRM_ENV=staging
sh cloud33.sh check
# For a new, empty staging database only
sh cloud33.sh init-empty
sh cloud33.sh up
docker compose -p pillar-staging -f compose.yaml -f compose.integrations.yaml -f compose.cloud.yaml run --rm --no-deps crm npm run vendor-check -- 1
sh cloud33.sh status
```

## Required external evidence

| Area | Record before launch |
|---|---|
| WhatsApp | Dedicated [Meta signup](https://www.postman.com/meta/whatsapp-business-platform/documentation/du6gzjv/embedded-signup), callback validation, inbound message, consented test reply, opt-out and revocation on a test number |
| Payments | [Stripe sandbox](https://docs.stripe.com/keys) and [Razorpay](https://razorpay.com/docs/api/payments/fetch-all-payments/) test checkout, failed payment, signed callback, renewal, refund and reconciliation with order and entitlement IDs |
| Accounting | [Zoho organisation](https://www.zoho.com/books/api/v3/organizations/) and test invoice match, isolated [Tally](https://help.tallysolutions.com/sample-xml/) company import and comparison of debit and credit totals. Never import an exported voucher twice |
| GST | Finance sign-off on seller, place of supply, rate, SAC, credit note and statutory issuance process. Draft PDFs are internal |
| Infrastructure | Container build and scan, DNS and public TLS, readiness, monitored backup, off-host recovery, load target, rollback and independent review |
| Other integrations | Carry forward open [Phase 32 gates](PHASE32-GATES.csv) for portals, calendar, partner links, privacy and custom relays |

Keep evidence free of tokens, OTPs, financial details and customer data. No localhost test closes an external gate.
