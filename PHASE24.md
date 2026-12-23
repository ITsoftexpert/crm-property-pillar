# Phase 24 | Agency operations and client deliveries

Historical release. [Phase 25](PHASE25.md) adds monthly assignments for annual orders and opt-in AI production.
Private local pilot. The Phase 23 catalogue, one-time purchases and module rules remain available. This guide supersedes the earlier admin-only routing, fixed kickoff deadline and prepaid-only rules. The release uses PostgreSQL schema 20 with existing orders, charges and operational records. Back up the database and stop older application instances before upgrading. Avoid running the old billing handler against new recurring orders.

## Run a delivery

1. A staff member signs up separately with a normal account and provides their account number and email through a trusted channel. Verify identity before granting access. Use a dedicated account outside client workspaces. Hosted staff must set up MFA.
2. A platform administrator opens **Agency tasks** and saves the account ID, email, service and capacity. Use one specialty or all four services. Reuse the form to change capacity, set zero to pause new work, or remove access to requeue open work. Reassign open tasks before changing the specialty.
3. The client owner selects services in **Packages** and submits the **Growth Hub** brief after payment. Each verified paid period creates one assignment per managed service. An annual period creates one set of assignments, not monthly batches. Existing campaign briefs are retained on renewal.
4. Staff open **My assignments**, start work and submit a summary with an optional HTTPS link. They can see the goal, audience and shared drive reference for assigned briefs. Shared folders and external file permissions remain the agency's responsibility. Do not put credentials in briefs. No client CRM seat is granted. Staff cannot assign work, approve their submissions or pick up another employee's tasks.
5. The client workspace owner opens **Deliveries** to approve or request changes. Feedback is required for changes. The assignee resubmits for review. Only approval closes the task as Done. The last 30 actions are retained on each task. This approval does not authorize social publishing, ad spend or external messaging.
6. The admin can reassign and inspect progress across all clients. Routing favours the lowest ratio of active assignments to capacity, with account ID as a tie break. Pending client reviews count toward capacity. Full specialist teams leave new work queued. When no staff are configured for a service the Phase 23 admin fallback applies. Set the private billing agency list to an empty array for that service to disable fallback. Employees already in the client workspace cannot receive its tasks.

## Pilot deadlines

| Stage | Deadline from entry |
| --- | --- |
| Performance marketing | 48 hours |
| SEO or social media | 72 hours |
| Video | 120 hours |
| Client review | 48 hours |
| Revision | 24 hours |

Elapsed calendar hours apply, including weekends. Prior tasks keep their stored deadlines. The server checks deadlines during requests and roughly once a minute while running. Overdue items rise to the top and appear in the admin Companies alert. They become critical after another 24 hours. Each level records an audit event. Refresh the dashboard for current status. Escalations stay in the app. There is no outbound email or WhatsApp notification.

## Renewal controls

Checkout defaults to a single payment. Customers can opt into monthly or annual renewals at the saved package total. Prorated software additions remain one-time. This build sets Razorpay to 60 monthly or five annual cycles in INR. Stripe uses monthly or yearly subscription checkout for INR or AED. Actual account eligibility, payment amounts and mandates need provider testing.

Use [Phase 19 configuration](PHASE19.md) with test credentials in an isolated HTTPS environment. Refer to [Stripe subscription events](https://docs.stripe.com/billing/subscriptions/webhooks), [Razorpay plan configuration](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) and [subscription events](https://razorpay.com/docs/webhooks/subscriptions/). Both allowLivePackages and allowLiveRenewals must be explicitly true in the private billing configuration for live recurring package checkout. Leave both off in the pilot.

Only signed, matching paid periods activate or renew services. Failed renewal keeps existing access up to the paid end. After that the order goes on hold until payment or cancellation. Owners can inspect renewal history and stop future renewals from Packages. The PDF reflects the latest paid period. Subscription refunds, unmatched payments and ambiguous events require operator reconciliation with the provider. Verify actual mandates, retries, cancellations, refunds, invoice requirements and tax treatment before enabling live sales.

## Verification

Run npm test for the API suite, including Phase 24 scenarios in phase23-test.js. Run node package-check.mjs with Playwright and Chromium for the separate admin, employee and client journeys. The test creates synthetic accounts and signed events. The operator's live account, production gateway and external destinations are not used.
