# Local demo accounts and testing checklist

Created on 28 December 2026 in the **existing** `Pillar-CRM-working/.private/pilot.sqlite`. This is the main local application, not the separate restricted Performance Ads demo. No production database or real provider account was used.

## Open and sign in

Open **http://127.0.0.1:57120** and use **Sign in**, not Register. The local server was already running when the accounts were created. If it is stopped:

```powershell
cd C:\Users\hp\Desktop\Itsoft\CRM-property-pillar\Pillar-CRM-working
npm.cmd start
```

| Login | Email | Use |
| --- | --- | --- |
| Demo Owner | `demo.owner@pillar.example.test` | Main workspace, CRM, ERP, integrations, packages and owner tools. Start here. |
| Demo Staff | `demo.staff@pillar.example.test` | Assigned leads and staff permission checks. |
| Demo Super Admin | `demo.admin@pillar.example.test` | Companies, plan administration and Payment Setup. This is a separate platform role. |

Passwords are in **`.private/demo-testing/accounts.json`**, which is ignored by Git. Copy the password for the matching role. These are local demo accounts; no MFA was pre-enrolled and no production authorization rules were relaxed. After enrolling an authenticator, future sign-ins additionally require its code.

The owner workspace is **Pillar Demo Testing**, workspace ID **1**, with the existing **Pro** plan assigned through the normal admin service for 30 days. Its current access ends on **27 January 2027**. If it later expires, use Demo Super Admin → Companies → assign Pro to this company again; that is a manual local entitlement, not a gateway payment.

If Help Centre onboarding appears, choose **Skip** to explore, or follow its tour. Use separate browser profiles or a normal window plus Incognito for simultaneous Owner/Staff/Admin testing. Tabs in the same profile share the login cookie.

## Prepared records

| Area | Prepared data |
| --- | --- |
| Projects | `DEMO Azure Gardens`, `DEMO Lakeview Heights`. |
| Inventory | Six units: A-101/A-102/A-103 and B-101/B-102/B-103. A-101 is booked; others are available. |
| Pipeline | Seven fictitious buyers across New, Contacted, Qualified, Visit, Negotiation, Booked and Lost. Some are assigned to Demo Staff and others to Owner. |
| Site visits | One scheduled visit for DEMO Kabir. |
| Booking | DEMO Neha, Azure Gardens A-101, price ₹55,00,000. |
| ERP receipt | `DEMO-RECEIPT-001`, ₹10,000 by Bank against that booking. Outstanding ₹54,90,000 before further changes. |
| Integrations | Provider credentials have not been populated. Missing setup correctly remains Setup required. |

The buyers and contact numbers are fictitious testing records. The ERP receipt is a manual local demo ledger entry, not evidence of a bank/gateway transaction. It does not create a paid Pillar billing invoice, wallet top-up or gateway success.

## 1. Basic workspace checks — Owner

1. Sign in as Demo Owner. **Overview** should show Pillar Demo Testing, Pro access, two team seats, two projects and seven leads.
2. Open **Inventory**. Check the two projects, unit layouts/prices and booked A-101. Add a temporary project or unit and verify it persists after refresh.
3. Open **Pipeline**. Open a DEMO buyer and inspect its source, assigned user, stage, notes and history. Every seeded buyer has a DEMO ONLY note.
4. Add a new fictitious lead with a different phone. Refresh and confirm the same record remains. Attempting another manual lead with that phone should be rejected, without adding a second lead.
5. Move an active lead between Contacted and Qualified; add a note and reminder. Confirm history records the change. A booked lead requires its booking to be cancelled before incompatible stage changes.
6. **Team** should show Owner and Staff. Use the normal assignment controls to assign an active lead to Demo Staff; check its history.
7. Sign out and back in. Your local records should remain. Restarting the service also preserves this SQLite database.

## 2. Site visits, bookings and collections — Owner

1. **Site visits:** open DEMO Kabir's visit, reschedule it and confirm the new date survives refresh. Try scheduling two visits for the same host within the same hour; the conflict should be rejected.
2. Mark the visit Completed with feedback. Confirm the buyer's history and stage update.
3. **Bookings:** inspect DEMO Neha/A-101. The same unit must not be bookable to another active buyer.
4. **Payments:** inspect `DEMO-RECEIPT-001`. Record another small **manual demo** collection with a unique reference, for example `DEMO-RECEIPT-002`; check collected/outstanding amounts. Reusing that reference must fail.
5. **Real Estate ERP:** open project/inventory/collection tabs. Confirm these are the same underlying records, rather than a separate lead or receipt system. Public project/portal flows require their own publishing/authentication setup.
6. **Command Center / Sales performance:** inspect pipeline, visit and collection totals; changes above should be reflected after refresh.

## 3. Other workspace screens — Owner

These screens are accessible in this local Pro workspace. They start without invented provider output or paid service orders.

| Screen | Try | Expected result |
| --- | --- | --- |
| AI Sales | Add project knowledge, open a local test chat, review the resulting lead/thread. | Local conversation is distinct from actual WhatsApp delivery. Missing model/channel setup is shown honestly. |
| Automations | Open a template, edit a draft and use Test path. | Preview execution can be inspected; external message delivery requires its sender, consent and explicit enablement. |
| Communication | Inspect call settings and conversation history. | An actual call needs the configured voice provider and an approved test number. |
| Growth Hub / Content Factory | Create a campaign/brief and inspect drafting/approval controls. | Real generation/rendering needs its configured tools; publishing needs a connected social account. |
| Live channels / Performance Ads | Inspect connection and campaign controls. | No real spend, post or reporting success appears without provider setup. The separate Performance Ads report demo is available via its existing launcher if synthetic charts are wanted. |
| Lead conversion | Inspect lead details, stages and conversion controls. | Actions use this workspace's actual local leads. |
| Brokers | Add a fictitious broker and inspect referral/commission controls. | No payout is implied by adding a broker. |
| Workforce / AI Agency Manager / Deliveries | Inspect tasks, approvals and delivery screens. | Actual paid service delivery requires a matching order/assignment. Empty queues are valid. |
| Packages / Plans | Change selected modules/cycle and inspect the quote. | A preview or admin Pro grant is not a paid gateway checkout. |
| Security | Inspect registration and set up your authenticator if needed. | Registration is marked local preview. Enabling MFA changes subsequent login requirements. |

## 4. Staff permissions

1. Sign in as Demo Staff in a separate browser profile/window.
2. Open Pipeline: only the leads assigned to this user should appear. Open one and add a permitted note or stage change.
3. Open Integrations: it should say **Managed by the workspace owner**. Platform Payment Setup is unavailable to this role.
4. Return to Owner and reassign an active lead away from Staff. Refresh the Staff screen and confirm its access changes.
5. For a second-workspace isolation check, register a separate local workspace using another test email/phone and the preview verification file `.private/Signup-preview.txt`. It must not see Pillar Demo Testing's projects, leads or receipts. The existing automated finance tests also cover cross-workspace denial.

## 5. Phase 3 platform payments — Super Admin

1. Sign in as Demo Super Admin. **Companies** should list Pillar Demo Testing. **Payment Setup** should initially show **Setup required**.
2. Set up an authenticator in **Security**, scanning its QR code and saving recovery codes privately. Alternatively, use the existing Windows Hello enrollment at **http://localhost:57120/signup-delivery**; sign in on that host first. Passkeys remain bound to localhost.
3. Open **Payment Setup** and choose **Razorpay / Sandbox**. Supply your real sandbox Key ID/API secret and a separate webhook secret. Each change needs fresh authentication. Authenticator codes are single use: wait for the next code between actions.
4. **Test provider API access** verifies actual API credentials. This does not create a charge or verify webhook delivery.
5. Hosted checkout additionally requires the canonical public HTTPS `CRM_ORIGIN` and the exact callback configured at the provider. A localhost callback cannot receive an external provider webhook. Use the established staging deployment; setting `CRM_ORIGIN` on this SQLite instance alone is insufficient because hosted startup requires PostgreSQL and other deployment settings.
6. With a fully configured sandbox deployment, use Owner → Plans/Packages for a real sandbox checkout. Check success and declined/cancelled payment, duplicate signed webhook, renewal and cancellation.
7. A delayed webhook can be reconciled using **Check payment status** / **Fetch verified provider status**. Payment IDs must match the stored order.
8. Test a **one-time credit top-up** refund: request its full refund and fetch its status. A pending refund must leave credits unchanged; a matching processed refund must reverse them once. Package/subscription/partial refunds use their separate finance review workflow.

No gateway, fake captured payment or billing invoice was seeded in this main local database. Provider scenarios can also be checked with the isolated automated finance fixtures below, without real charges.

## 6. Phase 3 Zoho Books and invoice email — Owner

1. Open **Integrations → Finance and partner connections**. Configure Zoho with a real **test organisation**, matching data centre and OAuth access. Test connection, then refresh status.
2. Map **deal #1 / DEMO Neha** to the exact test Zoho customer and invoice IDs. The accounting invoice must exist and match the currency/outstanding balance.
3. Select `DEMO-RECEIPT-001` and explicitly confirm POST. This writes a ₹10,000 receipt to that test organisation, then reads it back. Confirm amount/customer/invoice/reference and the saved remote ID.
4. Repeat reconciliation: no second remote payment should be created. On an uncertain write use remote lookup/review rather than a blind repost.
5. For **Invoice email**, configure a verified sender or explicitly copy an already verified workspace sender. Test to an inbox you control, check it, then enable this separate invoice connection.
6. Invoice emails require an existing **verified Pillar billing document**. The manual ERP demo receipt above does not create one. Complete a verified sandbox billing payment first; use an owner email inbox you control for an actual delivery check. The reserved demo email cannot receive mail.
7. Repeating the selected billing document action must reuse its job. Resend provider acceptance and actual Delivered status are different; Gmail SMTP does not offer inbox-delivery verification here.

## 7. Website linking and custom feeds — Owner

1. **ThePropertyPillar.com:** the actual website must deploy `partner-website-adapter.mjs` with real verified website sessions, CSRF and server-side account/workspace mappings. Saving a URL alone does not complete the link.
2. After its shared-secret test succeeds, enable account linking; verify pair → correct workspace → sign-in → unlink → revoked grant. An unimplemented website should remain Setup required / Review.
3. **Approved custom feed:** choose one DEMO project, create a separate signing secret and save the field mapping. Use the displayed workspace-specific callback.
4. Follow the request/signature example in `PHASE3-FINANCE.md`. Send one signed `connection.test`, then one signed `lead.enquiry` with a unique event ID and a fictitious phone.
5. Wait for processing and refresh. Confirm the new lead belongs to the saved project/workspace and uses existing assignment.
6. Send the identical event ID/body again: lead count, history and assignment must not change. Change the body under that same ID: reject the request.
7. Send a **new event ID with the same phone**: retain the lead and its first source, add re-enquiry history and preserve assignment. This is different from the manual duplicate-phone validation in section 1.
8. Try an invalid/missing signature: reject without creating a lead. Inspect Finance processing log for actual errors/retries. Inbound-only Test explains that a signed event is needed; it does not simulate provider connectivity.

Phase 2 Meta/Google/Sheets setup and provider permissions are documented separately in `PHASE2-LEAD-INTAKE.md`. Use actual test events, form/project mappings and a test Sheet when those accounts are available.

## Automated verification

These commands use isolated test fixtures, not the demo account's leads or real provider payments:

```powershell
npm.cmd run test:finance
npm.cmd run test:lead-integrations
npm.cmd test
```

Optional existing browser verification, using the installed Chrome path:

```powershell
$env:PLAYWRIGHT_MODULE = './.private/verification/node_modules/@playwright/test/index.mjs'
$env:PLAYWRIGHT_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run check:finance-ui
```

Detailed provider permissions, migration commands, recovery behaviour and environment requirements are in [PHASE3-FINANCE.md](PHASE3-FINANCE.md).

The created accounts were checked in the actual local browser: all 27 Owner navigation screens rendered, Staff saw assigned leads and the owner-only integration restriction, and Super Admin reached Payment Setup with its MFA setup requirement. Login/logout and mobile integrations were checked; no browser JavaScript errors were recorded. Local evidence is saved in `.private/demo-testing/verification.json` and `.private/demo-testing/screenshots/`.
