# Pillar SaaS | Phase 18 release review

22 December 2026 · Independent CRM · Local pilot

**Decision — private synthetic pilot only. Public launch blocked.** The sales team can rehearse the lead-to-booking process, review AI actions and simulate campaigns. A customer cannot yet purchase and independently activate the original roadmap bundle. Do not import portal users, accept real payments, promise all 17 catalog items or enable customer campaigns.

Scope includes all 20 pages of Real Estate Engineering & Growth OS Roadmap (1).pdf, the 17 conversation phases, ROADMAP.md and the current independent application. The PDF numbers its builds differently. The two matrices below keep those sequences separate. The original OpenEstate prototype's results belong to a different repository. They were excluded from coverage. This review covers first-party code paths, local functional regression, configuration and a Python package scan. It is not an independent penetration test, legal review or production certification.

## What was verified

| Check | Evidence | Boundary |
|---|---|---|
| Node 24.19 local regression | 16/16 passed, 0 skipped, 15.2 s on the final run | test.js, crew-test.js, phase18-test.js. Synthetic data and simulated providers |
| Account, ERP, pricing and mobile | browser-check.mjs passed registration, email challenge, sales, estimate, plan/admin, narrow viewport and offline recovery | In-memory test mailbox, Chromium |
| AI sales | ai-check.mjs passed stock response, PDF citation, visit confirmation, audio and handoff journey | Local Ollama and Whisper, synthetic fixture |
| Workflow editor | flow-check.mjs passed desktop and mobile | No paid ad or messaging provider |
| Owner reports | owner-check.mjs passed AI answer, CSV and responsive views | Sample costs and deals |
| Workforce | crew-check.mjs passed local planning, confirmations and approval draft | No external execution |
| Concurrent reads | 100/100 completed at concurrency 10, p95 20 ms, 25 leads in one workspace in final run | Single local process, in-memory DB, no network SLA. A separate run under concurrent browser work measured 111 ms |
| Recovery | Live pilot copy restored separately, migrated and SQLite quick check OK. Synthetic test rejected corruption, blocked overwrite and quarantined queued sends | Same host. First automatic encrypted snapshot observed after restart |
| Media | 3 flagged packages in previous lock. New environment passed pip check and pip-audit against 24 pinned distributions. Four Whisper checksum checks passed | Scan of known Python package advisories only. Old private environment retained for rollback and unused by the new app |
| Packaging | JS and launcher syntax passed. Compose parsed as YAML. Local manifest and application served on 57120 | Docker unavailable. Container build, TLS proxy, actual mobile installation and provider delivery unverified |

## Conversation traceability

Local means the named core path is implemented with synthetic evidence. Partial means a requested path is missing or relies on unverified adapters. Missing means no operational implementation was found. A catalog entry never counts as delivery.

| Phase | Status | Independent implementation | Remaining acceptance criteria |
|---|---|---|---|
| 1 AI engine | Partial | sales.js, whatsapp.js use live workspace stock and conversation history | Real WhatsApp onboarding per business, provider receipts and monitored latency |
| 2 Conversation | Local | Project facts, scoring, scheduled follow-up, confirmed visits and rescheduling | Broader language evaluation, team calendars and multi-step nurture |
| 3 AI dashboard | Local | AI Sales, hot leads, staff takeover, approved PDF excerpts and voice notes | OCR, isolated upload processing, noisy audio and multilingual validation |
| 4 AI sales manager | Partial | Meta and Google lead intake, routing, campaigns and team metrics | AI calling, telephony event reconciliation, provider acceptance and actual ad management |
| 5 Visual builder | Local | Native drag/drop rules, branches, delays and run logs | Durable cross-worker recovery, replay and connector coverage |
| 6 Marketing Studio | Partial | WhatsApp templates, email, SMS, previews and manual acquisition ROI | Automatic brochure/map, AI creative production, Google Calendar, governed custom APIs and live spend |
| 7 Intelligence | Local | Owner daily summary, pipeline scenarios, project costs, team and CRM questions | Forecast calibration, accounting validation and automated data reconciliation |
| 8 CEO operations | Partial | Internal digest, CEO questions, confirmed workforce commands and recovery draft | WhatsApp delivery at 8 pm, voice CRM actions, automatic targets, Tally and Zoho Books |
| 9 Agents | Partial | Five in-process specialists with approval and escalation | External actions, resilient job ownership, overdue escalation delivery and continuity across replicas |
| 10 Unified portal | Partial | Owner, staff, admin screens, PWA shell, encrypted backup, private staging files | Secrets lifecycle UI, off-site disaster recovery, real devices, TLS and deployment drill |
| 11 Quality | Partial | New independent checks rerun here | Independent security sign-off and full-scale staging. No reliance on old pilot numbers |
| 12 Independent SaaS | Partial | Workspaces, memberships, super admin, Free, 14-day Growth trial, plan limits, hosted email challenge | Paid subscriptions and wallet, verified business trial eligibility, account recovery, federated login and portal linking |
| 13 CRM and ERP | Local | Kanban, assignment, visits, units, booking, receipts, refunds and broker ledger | Finance reconciliation, token evidence, broker and buyer self-service |
| 14 AI sales | Local | Reviewed knowledge, model intent with rules fallback, conversational stock and typed confirmation | Verified production WhatsApp, language quality, consent retention and audit |
| 15 Marketing | Partial | Seven triggers, workflow publication, opted-in contact channels and ad leads | Automated spend/campaign control, custom integrations and verified attribution |
| 16 Command Center | Local | Owner-only reports, CSV and read-only questions with limited intents | Financial close and audit evidence, external accounting feeds |
| 17 Workforce | Local | Sales, marketing, recovery, inventory, support, CEO supervision, pause and stale-data checks | Internal operations only. Financial changes and binding commitments remain human responsibilities |

## Original roadmap and commercial catalog

| PDF pages and item | Status | Current evidence | Missing work to accept |
|---|---|---|---|
| 1–6,16 lead_aggregator | Partial | channels.js and workflows.js, phone matching and signed or keyed ad intake | Website API, portal email parser, 99acres, MagicBricks, Housing, Property Finder, Bayut, immutable attribution, repeat inquiry flags and bidirectional Sell.Do, LeadSquared, Zoho CRM, Salesforce and Sheets |
| 2,5–6,16 native_lite_crm | Partial | estate.js, Kanban, history, role filtering, initial 15-minute reassignment | Exact six-stage and list options, team manager hierarchy, rep call and WhatsApp shortcuts, manager alerts, configurable handoff and unified recording/document history |
| 6–7,16 whatsapp_ai | Partial | sales.js, WhatsApp staging, inventory and follow-up | Approved five-second brochure and pin, CSV reactivation, deduplicated Meta CAPI and Google offline conversions, timed SLA proof |
| 7–8,16 microsite_costsheet | Missing | Inventory can supply prices | Project microsites, reviewed disclosures, schema markup, OTP gate, branded payment-plan and charge calculation PDFs |
| 8–9,16 call_digest | Partial | insights.js daily internal snapshots | Telephony, outcome/recording matching, missed or long call templates and actual 20:00 IST WhatsApp report |
| 9,17 cp_portal | Partial | Broker records and paid-reference controls | Broker accounts, OTP lock window, QR pass and validation, disputes and reviewed sanction documentation |
| 11,17 cp_marketing_kit | Missing | Estimate requires partner portal | Branded links, contact overlays, poster packs and protected attribution |
| 10,17 inventory_clp | Partial | Live availability, 15-minute holds, single active unit sale, balances | Approved 48-hour token hold with evidence, management blocks, construction milestones, demand letters, 7/14/21-day stop-on-payment reminders and registered-buyer bot |
| 12–13,17 geo_checkin | Missing | Staff can manually complete visits | Consent, site radius, proof, audited override and buyer rating |
| 12–13,17 incentive_split | Missing | Existing broker commission is separate | Deal sheet, house and staff splits, builder receipt and UTR release controls |
| 12–13,17 resale_vault | Missing | No vault | WhatsApp ingestion, owner masking, private search and leasing |
| 13–14,18 eoi_queue | Missing | No queue | Verified payment, token order, receipt, priority allocation, cancellation, refund and contention tests |
| 13–14,18 dsa_copilot | Missing | No loan vault | Document permissions, bank pipeline, 48-hour escalation and disbursement commissions |
| 14–15,18 service_ads | Partial | Lead capture and manually costed marketing reports | Agency workspace, live spend, conversions, client reporting, campaign optimization and deliverable tracking |
| 14–15,18 service_seo | Missing | Estimate only | Search Console and Business Profile, local rankings, content delivery, AEO/GEO reports |
| 14–15,18 service_social | Missing | Estimate only | Content calendar, creative queue, revision history, approvals and publishing |
| 14–15,19 service_video | Missing | Estimate only | Media storage, previews, time-coded edits, monthly quotas and sign-off |
| 11,15–20 self-service | Partial | Plans, role presets, 17 selectable items, dependency checks, INR/AED monthly and annual estimate, admin visibility | Subscription checkout, Razorpay/Stripe verified billing events, precise feature grants, renewals, invoice PDF, email alias, magic link, agency kickoff tasks and delivery tracking |

**Catalog result** — 7 partial and 10 missing across 13 software items and 4 services. Pricing uses the proposed PDF figures for estimates only. Annual savings apply first and mixed bundle savings second. Tax percentages are illustrative and require local review. The four subscription tiers are independent of this estimate. No price, compliance or availability promise is made.

## Security and reliability changes

- Enforced workspace binding for previously unscoped writes. Members can access only assigned buyers, conversations, timeline and visits. Owners retain finance access. Platform activity excludes customer activity. Team directory, project and inventory visibility remain shared. Host changes still need operational review.
- Added hosted email verification on registration and login, including platform login. Eight-digit codes expire after five minutes, allow five attempts and are consumed once. The local pilot keeps its existing password-only mode. Account throttling no longer shares one small counter for all companies. HTTPS origin and Secure cookie settings were tested with simulated proxy headers.
- Added an inbound timestamp check and a second message-ID check in the transaction. STOP clears channel permissions and cancels waiting work for that lead. START does not restore campaign consent. Interrupted sends go to review. An already transmitted request cannot be recalled.
- Moved PDF and speech to a new Python 3.14 environment with updated anyio, filelock and fsspec. The application has no installed npm runtime dependencies. This does not cover the interpreter, native libraries, Ollama, model supply chain, operating system or future advisories.
- Added encrypted snapshots, fresh-file recovery, a service worker that stores no buyer records and a no-network screen. The scheduler relies on the process being alive. The key and archive on one machine do not provide disaster recovery.

Review references include [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) and [session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). No certification is implied.

## Decisions and launch gates

| Priority | Area | Evidence needed before enabling it |
|---|---|---|
| P0 | Identity and privacy | Verify hosted email delivery, recovery, privileged MFA, session revocation, tenant-specific secrets and file isolation, rate limits at gateway, upload sandbox, consent, retention, deletion/export and regional review. Test previous clients after reassignment. Keep all lab conversations in synthetic workspaces because they write CRM records |
| P0 | Service operations | Migrate and reconcile PostgreSQL or independently validate a bounded single-node target. Replace per-request global sweeps, paginate, test two workers, monitor queues and backup age, restore off host, rehearse rollback, validate proxy and scan the image |
| P0 | External channels | Prove sandbox-to-provider acceptance, receipts, opt-outs, quotas, provider rotation and safe retry. Verify one business cannot send under another business’s account. Current live conversational adapter maps one business per process |
| P0 for paid access | Billing | Test payment success, duplicate receipts, refunds, cancellation, downgrades, wallet ceilings, feature dependencies and reconciliation before taking money |
| P1 | Product delivery | Implement missing modules in the second matrix before advertising their availability. Test live workflow replay, handoffs, realistic concurrency, calendar conflicts and finance approvals |
| Deferred by request | ThePropertyPillar.com | Keep integration disabled until launch gates pass. Contract for verified identity, explicit linking, workspace authorization, one grant per eligible business, attribution and unlinking. Separate consents for data sync. Measure offer, verified signup, activation, first useful automation and paid conversion |

The five discussed projects are not installed as independent CRM runtime components. OpenEstate remains a separate reference pilot. Native inbox, builder, orchestration and SQL jobs cover parts of Chatwoot, the n8n real-estate template, LangGraph.js and Temporal respectively. The specific n8n Gemini/Airtable/Calendar workflow was not imported. No license or feature parity is assumed. Playwright and formatting tools were reused locally as development tools only.

See [staging and restore guide](STAGING.md) and [feature guide](README.md).
