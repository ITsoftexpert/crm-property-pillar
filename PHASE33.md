# Phase 33 · Native integrations and staging

Use Integration Center as the workspace owner. The local pilot starts offline. A connected account, successful tax filing or public launch cannot be inferred from a green test suite. Keep separate staging and production databases, keys, vendor accounts and callback domains.

## Operator setup

Set CRM_VENDORS_FILE to an operator-only JSON file outside the release. Use {} to disable integrations. Omit unused blocks. Replace all examples with verified details, including a Graph version supported by the approved app. Numeric IDs are strings. The workspace key refers to the internal firm ID. Party and deal keys refer to ERP deal IDs. Keep keys out of browser code and Git.

```json
{
  "meta":{"appId":"123","configId":"456","version":"vNN.N","secret":"REPLACE","verify":"REPLACE","send":false},
  "workspaces":{
    "1":{
      "tally":{"post":false,"company":"Example","accounts":{"Bank":"Bank A"},"parties":{"1":"Example Customer"},"url":"http://127.0.0.1:9000"},
      "zoho":{"post":false,"region":"in","organization":"123","clientId":"REPLACE","clientSecret":"REPLACE","refreshToken":"REPLACE","deals":{"1":{"customer":"21","invoice":"31"}}},
      "gst":{
        "seller":{"name":"Example Supplier","address":"Test address","state":"03","stateName":"Punjab","gstin":"03ABCDE1234F1Z5"},
        "buyer":{"name":"Example Buyer","address":"Test address","state":"03","stateName":"Punjab"},
        "place":{"code":"03","name":"Punjab"},"sac":"998314","rate":18
      }
    }
  }
}
```

## Staging acceptance

1. Configure [Meta Embedded Signup](https://www.postman.com/meta/whatsapp-business-platform/documentation/du6gzjv/embedded-signup), app permissions, approved HTTPS origin and webhook messages subscription. Use a dedicated WABA per workspace. A callback override can replace a previous route. Ensure the number has no manual mapping. Enable the WhatsApp plan and enrol the owner in MFA. Connect within ten minutes, verify the business and number, and confirm registration. The server checks the first 100 numbers, registers if needed and subscribes /whatsapp/WORKSPACE_ID. Check an inbound test message, restart and verify routing again. Outbound needs both meta.send and owner SEND. Pause before unlinking. UNLINK clears the current local token. Also revoke access and remove the subscription at Meta, including after partial onboarding failures. Retain the original MFA encryption key on restart.
2. Use a disposable [TallyPrime company](https://help.tallysolutions.com/sample-xml/) with precreated ledgers. Compare the downloaded XML against the bank and party balances for a receipt and refund. Import once or use direct posting. Loopback is local to the CRM process. For cloud use a private authenticated HTTPS bridge to the office network with tally.token for bearer authentication. Keep port 9000 private.
3. For [Zoho Books](https://www.zoho.com/books/api/v3/customer-payments/) provision an OAuth refresh token with customer payment creation access for the organisation. Supported regions are in, com and eu. Check the customer, invoice currency and outstanding balance manually before applying a receipt. Refunds need separate reconciliation. No ledger creation or two-way sync.
4. Only set post to true after mapping validation. Enter POST for each direct submission. Accepted indicates a positive API response. For Review or interrupted Sending, reconcile against the remote ledger using the receipt reference before manual correction. Duplicate direct attempts are blocked. Manual XML imports and Phase 32 relays are independent. Disable overlapping automations.
5. Run npm run sandbox for simulated billing and vendor tests with no transactions. Follow [billing setup and webhook events](PHASE19.md) with mode set to sandbox in the billing JSON, [Stripe test keys](https://docs.stripe.com/keys) and [Razorpay test credentials](https://razorpay.com/docs/payments/payment-gateway/quick-integration/integration-steps). Omit unused providers. Verify a paid order, declined payment, duplicate delivery, refund and renewal against provider dashboards and reconcile charge IDs and credits. Key prefixes cannot establish webhook secret ownership. Live credentials require explicit live mode. Review existing package and renewal switches separately.
6. For an INR SaaS package with a verified tax amount, download the original GST draft and then its linked full-refund credit draft. Check the split against the declared place of supply. The example rate and SAC are illustrative. Draft IDs are internal. No automatic GSTIN verification, property invoicing, UTGST, signature, IRN, QR generation or filing. Obtain tax review against applicable [CBIC rules](https://cbic-gst.gov.in/pdf/01042019-CGST-Rules-2017-Part-A-Rules.pdf#page=51) and [IRP guidance](https://einvoice6.gst.gov.in/content/e-invoice-qr-code-what-is-b2b-qr-code/) before issuing through an appropriate invoicing system.

## Single-instance cloud package

Provision a Docker Compose v2 host and a private TLS PostgreSQL service. Point the staging hostname to the host. Expose TCP 80 and 443 for [Caddy HTTPS](https://caddyserver.com/docs/automatic-https). Reserve UDP 443 for HTTP/3. Keep application and database ports private. Use an isolated host per environment. Review [staging](STAGING.md), [identity and database](PHASE19.md) and [recovery](PHASE31.md).

Export CRM_DOMAIN as the hostname and CRM_ORIGIN as https:// followed by the same hostname without trailing slash. Supply absolute paths POSTGRES_PATH, MFA_PATH, KEY_PATH, EMAIL_PATH, GOOGLE_PATH, BILLING_PATH, CHANNELS_PATH, INTEGRATIONS_PATH and VENDORS_PATH. Files must be readable by the container node user. Use separate 32-byte MFA and backup keys. Empty optional channel, integration, billing and vendor files should contain {}. Use JSON null for disabled Google login. Hosted email is required.

```sh
sh cloud33.sh check
# Only for a brand new staging schema
sh cloud33.sh init-empty
sh cloud33.sh up
sh cloud33.sh status
```

Check builds the image, validates Caddy and runs configuration preflight. Up starts the stack and checks the public readiness URL. For upgrades preserve the existing schema, volumes, keys and prior release. Take and restore-test a backup into a separate environment before rollout. Do not initialise an existing database. Keep one application replica. Local encrypted backup volume needs a separately monitored off-host copy. Verify restore quarantine and re-authorize integrations. On failed rollout stop external delivery, redeploy the previous compatible image with its configuration and reconcile in-flight posts before resuming. Check image scans, DNS, certificate renewal, alerting, capacity and provider evidence before production approval.
