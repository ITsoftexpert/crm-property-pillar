# Pillar Phase 20 | Real Estate ERP pilot

This release groups the ERP requirements on roadmap pages 7–14 into ten workspace tabs. It builds on the independent CRM, PostgreSQL, permissions and workflow builder. The original roadmap also describes separate telephony, agency and marketing services outside these ten tabs.

## Try it locally

1. Open [Pillar](http://127.0.0.1:57120) and create a synthetic trial workspace or sign in as its owner. The platform admin has a separate console. Use fictional records and sample files.
2. Add a project, units and an active broker in the CRM. Open **Real Estate ERP → Projects**. Enter charges, location and disclosures, add tower and floor data, then publish. Check the public fields before sharing the link. A loopback URL works on the same computer only.
3. In **Buyer portal**, issue a code for the project, role and test phone. In a separate browser window open the project link and enter the same role and phone with the code. Try a PDF, a partner registration, a visit and a booking. The manual code fallback depends on independent verification by the owner. It cannot prove phone possession by itself.
4. In the workflow builder publish a preview workflow with trigger QuoteReady and a Task. Generate another quote. Check the lead timeline and journey history. Workflows listen for new events after publication.

## Module map

| Tab | Connected records and actions | Control or limit |
| --- | --- | --- |
| Projects | Public project page, registration disclosure, brochure, plan and tour links, live availability, floor and PLC charges, payment options, quote PDF and 48-hour proof hold | Prices gated. Staff enter and check registration, charges and illustrative taxes. No regulatory verification |
| Partners | Active broker registration, 45-day protection, attribution and status, sanction PDF after 10% collection | Sanction is separate from final settlement in the broker ledger. No transfer |
| Check-in | CRM visit pass, QR from camera file or code, 500 m location check, visit completion, buyer feedback | Requires a configured site. Owner reason for exception. Browser GPS can be spoofed |
| Recovery | Tower milestones, optional progress images, cumulative demand PDFs, receipts and outstanding balances, day 7/14/21 alerts | Collection or closed deal suppresses obsolete reminders. Operator supplies payment instructions |
| Incentives | Four percentage shares per booking, builder clearance reference, payroll confirmation, monthly CSV by clearance month in IST | Staff amounts locked until clearance. No salary transfer |
| Resale | Paste a listing or receive a signed WhatsApp forward, review extraction, search private stock, masked phone for staff | Optional local Ollama suggestions and rule fallback. Verify all values and remove personal details from free text |
| EOI | Buyer, partner or staff application, proof, finance verification order, unit choices, atomic booking and receipt, non-allotment refund register | Last four identity characters only. No bank settlement, cheque clearance or identity verification |
| Loans | Parallel bank files, employment-specific checklist, encrypted documents, 48-hour escalation, sanction, one disbursement and commission | Staff record lender decisions. No bank API or automated underwriting |
| Buyer portal | Project-scoped access, PDFs, demand photos, receipts, statements, visit passes, EOI, feedback, loan upload, EMI and yield estimates | Six-digit codes expire in five minutes, five attempts, sessions expire after 30 minutes. Restart clears sessions |
| Marketing kit | Partner logo, contact, referral URL, attribution and ten downloadable poster styles | Use approved public assets. Sharing is initiated by the user |

## Automation and delivery

The scheduler processes QuoteReady, VisitFeedback, DemandIssued, PaymentReminder, EOIVerified, LoanChecklist and LoanOverdue. Without a matching published workflow the alert remains internal. Check the actual journey and delivery status separately. Test delays, opt-outs and stale balances in preview. Live messages require an eligible plan, active workflow, current channel consent, credentials and provider acceptance. Files are available inside the portal. Automatic WhatsApp PDF attachment delivery and inbound WhatsApp KYC processing are outside this release.

For the current buyer SMS pilot, use **Workspace Owner → Integrations → Buyer Portal SMS OTP**. Save the Twilio Account SID, Auth Token, SMS From sender and allowed test phones, then explicitly enable Buyer Portal SMS. This sends only buyer codes, independently of the general messaging live switch; saving sends nothing. See the Buyer Portal SMS section in RUNTIME.md for the local Azure Residence check and lifecycle controls. Legacy workspaces that never save or disable the UI connection retain the private channels.json behavior using live, portalOTP, smsFrom, smsSid and smsToken; that legacy live switch can affect other workflows. Partner OTP keeps that existing configuration. For WhatsApp intake configure the existing signed Meta webhook and WA_VAULT_SENDER as the exact sender digits including country code for the configured WA_FIRM. Only that sender's text starting with VAULT and a space is routed to owner review. Avoid forwarding sensitive data. Other texts use the normal conversation flow. PILLAR_AI=off disables model suggestions.

## Installation and recovery

Use Node 24.19 with npm ci --ignore-scripts. Follow [Phase 19](PHASE19.md) for database settings, auth and key storage. For an empty PostgreSQL schema run npm run migrate -- --empty. For an existing Phase 19 PostgreSQL schema use the procedure below in the new release directory with CRM_PG_FILE and CRM_BACKUP_KEY_FILE configured. Stop writes, keep the prior build, and use unique archive names.

```sh
node pg-backup.js save /secure/path/before20.enc
# Stop the old app and verify that the database lease is released.
npm run upgrade20
node pg-backup.js save /secure/path/after20.enc
npm start
```

The upgrade adds four tables and two indexes transactionally and advances the schema marker. Verify /readyz and sign in. For rollback restore the pre-upgrade archive to an isolated database using the Phase 19 instructions and matching keys, validate it, then point the previous build at that database. Reconcile any writes made since the checkpoint first. Retain the original MFA key separately from the backup key. ERP files derive workspace encryption keys from the MFA key. Losing or replacing it without re-encrypting breaks document access.

## Verification and release boundaries

Run npm test for the local suite. With the dedicated test variables documented in Phase 19 use PILLAR_PG_TEST=yes npm test for PostgreSQL fixtures. Use upgrade-check.mjs and migration-check.mjs only on a disposable local database. Run erp-check.mjs with the Playwright setup alongside the six existing browser checks. These checks use synthetic data and mock provider exchanges.

Keep the pilot private. Before real customer use, validate live OTP, Meta templates and delivery receipts, isolate and scan uploaded documents, test supported PDF languages, validate finance rules and retention with the business, and exercise recovery off-host. The app uses a single PostgreSQL writer lease and process-local OTP state. Load tests, shared session infrastructure for horizontal scaling, independent security review and container deployment checks remain open. See the earlier gap register for unrelated roadmap items including telephony, scheduled external director reports and agency delivery.
