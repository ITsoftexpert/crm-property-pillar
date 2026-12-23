# Pillar | Phase 23 · Self-service packages

Historical release. See [Phase 24](PHASE24.md) for current staffing, sign-off, deadlines and optional auto-renewal.
Private pilot. Keep live package sales disabled until the pricing, fulfilment commitments, taxes, refunds and real provider events have been validated in staging. This release uses the existing schema 20 orders and operational records. Take an encrypted backup before updating.

## Try the customer journey

1. Sign in as an existing workspace owner or register first. Open **Packages**. Choose a preset or a custom selection. The catalog has 13 software options and four managed services. Software needs Lead inbox & sync. A partner marketing kit requires Partner portal. External mode excludes Lite CRM and does not provision a third-party connection.
2. Select INR or AED, choose Monthly or Annual and save. A saved quote creates no access. The server recalculates the selection and total before creating an order. See [pricing code](public/estimate.js). Pilot assumptions are 15% off annual purchases, then 10% off a combined software and services order. The illustrative tax rates are 18% for INR and 5% for AED. Confirm your rates before selling.
3. Select a project for services and a configured provider. Stripe handles INR or AED in this app. Razorpay handles INR. Reuse the same saved selection, provider and project for an open order. Resolve orders marked Review with the provider before trying again. Packages are prepaid single payments for a calendar term in UTC. Renewal requires another purchase. Keep regular plan subscriptions and module packages separate.
4. After provider confirmation, refresh Packages for access, dates, task status and **Receipt PDF**. The receipt is a payment record, not a statutory tax invoice. The return page alone cannot activate a purchase. A successful package replaces a trial with Growth usage limits and individual module permissions. It does not buy AI credits or turn on live sending.
5. Managed services create a Growth Hub kickoff campaign, a client brief request and one agency task per purchased service. Without a chosen project the first project is used, or Growth onboarding is created. Submit the brief and assets in Growth Hub. Delivery is tracked in the app. No staff emails or WhatsApp alerts are sent.
6. To add software, select just the extra modules with matching currency, mode and term. The charge uses remaining days rounded up and access ends with the original software order. The last hour is closed to upgrades. Buy extra services separately for their own term. Expiry or confirmed full refund closes the affected delivery work and removes access. A refunded base can leave associated upgrades in Review for manual reconciliation. The last package ends on Free.

## Operator setup

Use the [billing and webhook setup](PHASE19.md) with an isolated HTTPS staging origin, test keys and signed events at /billing/stripe or /billing/razorpay. Keep CRM_BILLING_FILE outside the release. Without gateway credentials the pilot supports estimates only. Live package checkout requires an explicit allowLivePackages boolean set to true in that private configuration. This does not replace separate provider onboarding. Check [Stripe fulfilment](https://docs.stripe.com/checkout/fulfillment) and [Razorpay payment link events](https://razorpay.com/docs/webhooks/payment-links/).

Add an optional agency property alongside the gateway configuration. The example uses placeholders.

```json
{
  "agency": {
    "service_ads": ["ads@example.invalid"],
    "service_seo": ["seo@example.invalid"],
    "service_social": ["content@example.invalid"],
    "service_video": ["content@example.invalid"]
  }
}
```

Only trusted platform admins are eligible. All platform admins can view the cross-company **Agency tasks** board and client briefs. Routing selects the eligible admin with the fewest open assignments, then the lowest account ID. Omitted lists consider all platform admins. No eligible user leaves the task in the queue. Admins can reassign, start and complete work. This does not add the assignee as a client workspace member. Never provision a contractor as a platform admin for task access alone. A separate limited staff role is outside this pilot.

Hosting with CRM_ORIGIN enables package restrictions for Free workspaces. Set CRM_PACKAGE_ONLY=yes to reproduce this locally. Otherwise local workspaces without package history retain legacy access. Active regular subscriptions and trials use their own rules. For a clean test use a separate workspace and verify access after refund as well as after purchase.

## Verification

Run npm test for the backend suite and node package-check.mjs with Playwright and Chromium available for the mobile owner and admin journey. Tests use synthetic orders and signed local events. No funds move. Before opening sales, check actual hosted checkout, refunds, webhook delivery, provider account currency support, invoice requirements and agency staffing.
