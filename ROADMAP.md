# Independent real estate SaaS | Product requirements

Status — requirements baseline. [Phase 38 controls](PHASE38.md). [Phase 37 scope and tests](PHASE37.md). [Phase 36 additions and limits](PHASE36.md). [Phase 34 acceptance](PHASE34.md) tracks staging and real vendor gates. [Phase 33 native connectors and acceptance steps](PHASE33.md) supersede the earlier relay-only plan for supported accounting receipts. See [Phase 32 integration pilot](PHASE32.md), [Phase 31 audit](PHASE31.md), [Phase 30 Sales performance](PHASE30.md), [Phase 29 Lead conversion](PHASE29.md), [Phase 28 Performance Ads](PHASE28.md), [Phase 27 Live channels](PHASE27.md), [Phase 26 Content Factory](PHASE26.md), [Phase 25 AI Agency Manager](PHASE25.md), [Phase 24 Agency operations](PHASE24.md), [Phase 23 Packages](PHASE23.md), [Phase 22 Growth Hub](PHASE22.md), [Phase 21 Communication](PHASE21.md), [Phase 20 ERP](PHASE20.md) and [Phase 18 review](PHASE18-READINESS.md) for current delivery evidence. Build independently from business requirements. Keep the OpenEstate pilot separate. Review provenance and licences before importing any code. The original roadmap is reference material. Pricing, quotas, vendors and trial duration remain configurable proposals.

## Release checklist

Unchecked groups have remaining release criteria. Individual features may already be in the pilot. Split each into testable stories and link each to implementation, automated tests, staging evidence and an owner for exceptions. Track gaps explicitly before release. A demo or simulated provider response does not establish live readiness.

- [ ] SaaS foundation — verified signup, workspace isolation across data, credentials, files, queues and AI retrieval, role permissions, super admin, onboarding, freemium, trial, paid tiers, add-ons, usage caps, AI wallet, payment webhooks, cancellation, export and retention. India and UAE localization and compliance review.
- [ ] Capture — Meta, Google, real estate portals, forms, email and API ingestion, duplicate handling, attribution, Kanban, external CRM sync, routing and configurable 15-minute reassignment.
- [ ] AI sales — multilingual WhatsApp text and voice, reviewed project PDFs, live inventory and price verification, qualification, lead scores, brochure and map delivery, follow-ups, reactivation, human takeover and resume. No fixed question limit.
- [ ] Conversion — project microsites, reviewed disclosures, OTP-gated cost sheets, payment plans, calendar availability, automatic visit booking, rescheduling, reminders, consent-based location check-in and feedback.
- [ ] Calls and campaigns — AI calling, call logs and outcomes, post-call actions, email, SMS, WhatsApp, ads, offline conversions, AI creatives and ROI.
- [ ] Developer and buyer operations — units, token holds, expiry, concurrency, EOI queue, allotment, bookings, buyer portal, receipts, dues, recovery, reconciliation, Tally and Zoho Books.
- [ ] Partners and finance — broker registration, OTP protection windows, QR attribution, disputes, co-branded kits, resale, commission splits, payouts, loan documents and multi-bank DSA status.
- [ ] Agency — client approvals, creative delivery, ad spend imports, SEO work, retainers and performance reporting.
- [ ] Automation — visual workflow builder, triggers, conditions, scheduling, custom APIs, versioning, pause, replay and run history. Coordinate sales, inventory, marketing, recovery and relationship agents with named human owners.
- [ ] Management — live inbox and hot leads, targets, performance, owner digest over WhatsApp, forecasting, profitability, permission-aware CRM Q&A and confirmed voice commands.
- [ ] Operations — mobile PWA, integration configuration, monitoring, backup and restore, deployment rollback, load tests, privacy and security review.

## Automation acceptance tests

For each workflow specify trigger, tenant, permissions, consent, cost limit, action, success evidence, stop condition, retries and escalation. Show pending, failed and completed actions with an audit trail. Require approval for sensitive financial actions and binding commitments.

1. Replay a lead event and restart the worker during follow-up. Verify one lead, one assignment and no duplicate delivery. Route unresolved delivery failures to staff.
2. Verify STOP, human takeover and trial expiry suppress ineligible queued sends. A conversion or cancellation must stop obsolete reminders.
3. Compete for the last slot or unit. Confirm a single reservation and offer alternatives. Escalate stale inventory or unknown prices.
4. Run two companies with the same buyer phone. Verify isolation through search, AI answers, exports, background work and outbound credentials.

## ThePropertyPillar.com partnership

**Prepare now.** Keep standalone CRM signup. Model acquisition source, campaign, verified external identity, workspace membership, trial grant, expiry, usage and funnel events separately. Keep integration disabled. No production connection or user import until CRM readiness.

**Connect after readiness.** Confirm the portal's identity interface and eligible user roles. Offer existing eligible members a CRM trial from the portal. Give new visitors a tracked path to sign up on ThePropertyPillar.com, verify and activate the trial. Explain the benefit before signup. Require explicit account linking and workspace authorization. Never infer company access from an email match. Trial access does not authorize listing, lead or contact sync.

**Proposed pilot.** One 14-day premium trial per eligible business, starting at activation. Prevent duplicate claims across retries and linked accounts. Show expiry and limits upfront. Default to Free without automatic charges, stop paid jobs, retain records under the disclosed policy and offer an upgrade. Test linking an existing CRM account, rejected linking, repeated activation, expiry, upgrade and unlinking.

**Measure both products.** Separate existing members from new registrations. Track unique offer views → verified new portal signups → trial activations → first successful automation → weekly active workspaces → paid conversions. Compare new verified registrations per eligible visitor with a control group. Monitor duplicate accounts, unsubscribes and cost per activated workspace.

## Phase 12 local pilot

See [pilot guide](README.md) for implemented scope, verification and launch gaps. The independent pilot now includes registration, workspace memberships, manual platform administration, plan catalogue, trial lifecycle, basic record quotas and a disabled partner integration boundary. Full SaaS release criteria above remain open.

## Phase 13 local pilot

Sales workspace, Kanban, first-touch routing, units, visits, holds, bookings, receipt and commission ledgers are available. See README for permissions and remaining scope. Automated coverage in test.js and browser-check.mjs uses synthetic data. Production, partner identity, financial integrations, broker self-service and messaging are still open.

## Phase 14 local pilot

AI Sales includes a local conversation simulator, WhatsApp staging adapter, inventory-based responses, reviewed text PDF excerpts, local voice transcription, score explanations, follow-ups, staff takeover and confirmation-based site visits. See README for the test scope and remaining integration work. No live Meta traffic enabled. Public deployment, multilingual accuracy evaluation, live provider checks, calendar sync and production controls remain pending.

## Phase 15 local pilot

Native graph editor with seven triggers, yes/no conditions, timers, CRM notes, WhatsApp, SMS and email, per-channel consent, ad webhook mapping, scheduling, campaign previews, publish limits and execution logs. See README for test scope and operational limits. Live onboarding, provider acceptance and delivery testing, spend management, attribution reporting, production queue hardening and full subscription enforcement remain open.

## Phase 16 local pilot

Owner-only BI includes daily snapshots and CSV, pipeline scenarios, outstanding dues, project profitability estimates, team performance, source-level contribution ROI, expense tracking and read-only CRM questions. The reporting assumptions and test scope are in README. Automatic ad spend imports, verified accounting integration, forecast calibration and external digest delivery remain open.

## Phase 17 local pilot

The owner-controlled Workforce screen and Command Center integrate five independently scheduled specialists with one local planning model. Internal follow-ups, stock matches, campaign and recovery drafts, support triage, inter-agent handoffs, escalation, approvals, pause controls and activity history are implemented. See README for operational boundaries and tests. Live customer delivery, production scale-out, accounting integrations and ThePropertyPillar identity rollout remain separate work.

## Phase 19

The [Phase 19 operator guide](PHASE19.md) supersedes earlier status notes on PostgreSQL, provider billing, OTP, MFA, Google authentication and AI wallet. External acceptance and public release gates remain open.
