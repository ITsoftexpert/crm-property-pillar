# Pillar CRM

Start with [Runtime configuration and verification](RUNTIME.md).

For the new Meta/Google lead intake, Google Sheets sync and connection foundation, follow [Phase 2 setup, migrations and verification](PHASE2-LEAD-INTAKE.md).

For payment setup/recovery, Zoho receipt reconciliation, invoice email, property website linking and custom feeds, follow [Phase 3 finance setup and verification](PHASE3-FINANCE.md).

One checkout contains the entire CRM. Keep all application modules and numbered support files together.

## Developer references

- [Internal security review and verification](PHASE41.md)
- [Partner data and erasure](PHASE40.md)
- [Analytics and connectors](PHASE39.md)
- [Operator controls](PHASE38.md)
- [Operations](PHASE37.md)
- [Models and media](PHASE36.md)
- [Cloud staging](PHASE35.md)
- [Local rehearsal](PHASE34.md)
- [Vendors](PHASE33.md)
- [Integration Center](PHASE32.md)

## Earlier module notes

The latest runtime guide, handover and status register take precedence over historical notes and test counts.

Open [Sales performance](PHASE30.md) for scoring, coaching, leakage, forecasts, monthly targets, incentive locks and daily reports.

Open [Lead conversion](PHASE29.md) for booking estimates, cold lead and missed-visit recovery, objections and OTP-confirmed unit bookings.

Open [Performance Ads](PHASE28.md) for paused campaign creation, audience selection, optional automatic budget reductions, CRM cash ROAS and daily WhatsApp reports.

Open [Live channels](PHASE27.md) for social OAuth, publishing, read-only ads sync, lead attribution and Hindi or Hinglish narration. The loopback pilot keeps external providers disabled.

Open the [Phase 26 Content Factory guide](PHASE26.md) for calendar production, neural narration, review, publishing and campaign testing.

Open the [Phase 25 AI Agency Manager guide](PHASE25.md) for monthly work, generation, quality checks, video exports, optimization and client reports.

Open the [Phase 24 agency guide](PHASE24.md) for employee permissions, workload, client sign-off, escalations and opt-in renewal.

Open the [Phase 23 package guide](PHASE23.md) for owner checkout, activation and agency task routing.

Open the [Phase 22 Growth Hub guide](PHASE22.md) for creative generation, review links, social scheduling, SEO, campaign reporting and release limits.

Open the [Phase 21 communication guide](PHASE21.md) for voice, WhatsApp files, preview journeys and provider configuration.

Start with the [Phase 20 ERP guide](PHASE20.md) for ten modules, setup, upgrade, recovery and limits.

See [Phase 19 guide](PHASE19.md) for PostgreSQL, Google sign-in, OTP, MFA, billing, AI credits, recovery and current release limits. The Phase 18 reports are historical.

Use Node 24.19 and run `npm ci --ignore-scripts` in a fresh copy. This Mac uses PostgreSQL. New standalone copies default to SQLite until configured.

## Phase 18 additions

- Read [release review](PHASE18-READINESS.md), [gap register](PHASE18-GAPS.csv) and [staging guide](STAGING.md) before any deployment. This build is for a private pilot only.
- Owners can save a selection under Packages. Checkout requires a configured provider. Only a verified payment unlocks purchased services.
- Local sign-in uses passwords. New local accounts use simulated email and WhatsApp codes from .private/Signup-preview.txt. Hosted registration requires the authentication template settings in RUNTIME.md. Hosted mode requires an email-code provider and backup key. Email codes are single use and expire after five minutes. Restart sign-in if a challenge expires.
- Setup Media.command now needs Python 3.14 on Apple Silicon. It installs the new pins under .private/media18. The previous media environment is unused. The PWA shows a reconnect screen when offline.
- STOP also revokes marketing channel consent and cancels waiting workflow journeys for that lead. START re-enables the conversational follow-up only. Record fresh channel consent separately.

## Start on this Mac

1. With Node 24.19 available, double-click **Start CRM.command** or run `npm start` here. Open http://127.0.0.1:57120. Only run one copy per port. Stop with Ctrl+C in that terminal.
2. Use Register with synthetic data. Select the optional Growth trial or start on Free. Invite a colleague under Team by sharing the generated code privately. New users choose Invitation. Existing accounts can join through Team. Share invitations privately. Hosted welcome email is queued only after a new account is created.
3. For local platform controls double-click **Create Admin.command** or run `npm run admin -- admin@example.test` with an unused email. Save the generated password privately. Sign in through the same page in a separate browser profile. This local command creates a privileged account, never expose it as a signup route.
4. In Plans request a tier. As admin, use Companies to approve a grant or suspend access. Assign replaces the current term immediately. Plan edits change limits for all companies in that tier. Changes apply on the next request. Activity records actions.
5. Keep .private/ outside source control and release packages. The launcher uses the local key when present. Follow [staging and recovery](STAGING.md) for encrypted snapshots and restore procedures.

## Semantics and test scope

- Trial lasts 336 hours from activation, once per workspace and owner account. A person creating independent accounts with different emails is not detected. Expiry runs on access and once a minute while running. A session lasts 12 hours. Reopen the view to refresh displayed values.
- Manual paid-tier grants last 30 days from assignment and do not collect money. Free downgrade preserves records, blocks new records over quota and locks surplus members in owner-first then user-ID order. Provider-backed billing is separate. See the Phase 19 guide.
- Owners manage invites, assignments, finance and plan requests. Members see assigned leads and conversations, shared inventory, projects and team directory. Platform admins see company metadata, estimates and platform actions. SQLite uses application-level filtering.
- Phase 12 name-only records are carried forward. Edit legacy leads to add phone details. Seats, project and lead quotas are enforced. AI replies and scheduled follow-ups consume monthly credits. Published workflows count against the current plan. External delivery defaults off.
- Run `npm test` for the isolated in-memory HTTP lifecycle suite. Run `node browser-check.mjs` with Playwright and Chromium installed for the browser journey. PLAYWRIGHT_MODULE can point at an existing Playwright entry file. The browser test uses a separate in-memory database.
- Use synthetic data. See [Phase 18 release gates](PHASE18-READINESS.md) for the complete local verification scope and public launch blockers.

## ThePropertyPillar.com integration boundary

Disabled. The schema reserves partner_links for verified provider subject to user mappings, firms.source and campaign for attribution, and trial_grants for eligibility history. Signup always writes direct acquisition and ignores submitted source, provider identity, role and tier. The integration screen is informational only.

Before enabling, agree an identity contract with the portal. Verify provider identity server-side, obtain approval to link with an authenticated CRM user, verify workspace authority separately, and record campaign attribution from trusted evidence. Require an idempotent trial redemption per eligible verified business across both channels. Reuse the same trial clock, never restart an existing trial. Account linking must not grant lead or listing sync. Test revocation, replay, existing accounts, duplicate businesses, conversion attribution and withdrawal of consent before launch.

## Phase 13 sales workflow

1. Use a company owner login. The platform administrator operates the SaaS catalogue and has no tenant sales dashboard. Create a project and units in Inventory. Enter INR amounts with up to two decimal places. Register a broker if applicable.
2. Add buyers in Pipeline. Ten-digit phone numbers default to India (+91). Use country code for other numbers. Search by phone digits, name, source, agent or broker. Click the name to edit or set a follow-up. Notes and history shows entries from the latest 500 workspace events. Drag cards or use their mobile stage selector. Booking alone sets Booked. Lost clears holds and pending visits.
3. Automated and owner-created leads use round robin across active seats. Leads entered directly by members start assigned to that member. New leads untouched for 15 minutes get one automatic handoff or a logged overdue event if alone. Updates, notes, stage changes, holds, visits or booking count as touch. The server checks on requests and every minute. Refresh Pipeline to see changes. Removed or over-limit lead assignees are replaced on the next active workspace access. Reschedule visits manually if a host leaves.
4. Schedule a site visit with a buyer, project and host. Times use the browser clock zone. Slots last an hour. Visit completion moves an open lead to Negotiation. No external calendar or message is sent.
5. Stock polls every five seconds in the foreground. Place a 15-minute hold or book an available unit at list price as owner. One active booking per buyer record and per unit. Booking clears the buyer's other holds and scheduled visits. New projects without units appear on page reload. Current balances have one due date per booking.
6. Record receipts and refunds in Bookings with unique references. Print slips from Payments. Refund to zero before cancelling. Record commissions from Brokers only after full collection. A recorded payout locks further reversals. These are internal entries only. No tax invoice, bank reconciliation, payout reversal, instalment schedule, external broker portal or fund transfer.
7. Members manage their assigned buyers, visits and holds. Owners manage units, bookings, finance, broker records and reassignment. The booking and receipt ledgers are restricted to owners.

## Phase 14 • AI Sales

Use a separate synthetic company. Test conversations create real workspace records, consume credits, and can update a matching phone's lead and site visits. Do not use client phone numbers. No messages go to Meta in Pilot chats.

1. Add a project and available units in Inventory. Include a layout like 2 BHK. In AI Sales use + PDF, select a project and upload a text PDF. Open the draft, remove sensitive information, stale or unsupported claims and prices, select Publish approved content and save. Only owners manage documents. Only extracted text is retained. Max 8 MiB, 60 pages, 60,000 characters. No scanned PDF OCR. Page markers are used to reference excerpts. Search is lexical with optional model keywords, so review accuracy.
2. Start a test chat. Try “Mujhe 2 BHK 65 lakh tak chahiye”, “Is there a pool?”, “visit tomorrow 2 pm”, “CONFIRM”, “RESCHEDULE tomorrow 4 pm”, “CANCEL VISIT”. Filtered inventory excludes held and sold units. MORE pages through matches. Name a project to focus results. Slots are one hour, 10 am–5 pm IST with at least one hour notice. The assistant proposes a time, not a reservation. Typed CONFIRM within 15 minutes rechecks the lead, host, conflicts and matching stock. No calendar or travel-time sync. Use Take over to handle exceptions.
3. Voice note accepts audio files up to two minutes or 8 MiB. Review the transcript before sending in Pilot. WhatsApp audio uses automatic transcription with handover on processing errors. Only text is saved. Voice cannot confirm, cancel or opt into a follow-up. English and Hinglish prompts are supported through patterns and local intent classification, not unrestricted language generation. Verify Hindi and regional accents before external use.
4. START opts into a single follow-up after each eligible inbound conversation turn. STOP suppresses responses and follow-ups. Hot leads get a two-hour delay, others six hours. New messages replace the due time. Visit, takeover, pause, loss, conversion, credit limits and stale windows suppress scheduling or execution. Refresh inbox to fetch current activity. Scores combine budget, layout, stock match, engagement, AI interest and visit signals. The explanation is expandable. A score is a heuristic, not a probability. Each automated answer or follow-up uses one workspace credit per IST calendar month. Media and manual replies are not metered. The inbox displays the last 500 workspace turns.
5. Local inference uses Ollama at 127.0.0.1:11434 with qwen2.5:1.5b by default. Override PILLAR_MODEL with a locally installed model. Set PILLAR_AI=off for deterministic-only routing. If unavailable, rule-based replies continue. For a fresh install use Setup Media.command on compatible Apple Silicon macOS with Python 3.9. The script downloads Python dependencies and verifies the multilingual Whisper tiny model against recorded hashes. The archive excludes private models and credentials. See [Ollama chat](https://docs.ollama.com/api/chat) and [Whisper model](https://huggingface.co/Systran/faster-whisper-tiny).
6. Browser test ai-check.mjs uses an in-memory CRM and the actual local model and media processors. First generate the synthetic fixture with `say -o .private/testvoice.aiff "I want a two bedroom apartment. Please arrange a site visit tomorrow."`. Run with the same Playwright setup as browser-check.mjs. No real provider requests in automated tests.

### WhatsApp staging boundary

The optional adapter is for one mapped paid or trial workspace per process. Default is disconnected. Keep the application local. In a separate test environment route only /whatsapp over HTTPS to the local adapter. Configure WA_FIRM (numeric firm ID), WA_NUMBER_ID (Meta phone number ID), WA_VERIFY_TOKEN and WA_APP_SECRET via private environment. WA_ACCESS_TOKEN and WA_VERSION (supported Graph API version with v prefix) are required for audio fetch or sending. Outbound requires WA_SEND=enabled. Keep disabled until sender ownership, account policy, opt-in, templates, authorization and staging have been verified. Never commit credentials.

Inbound text and audio events use signed webhook requests, message IDs for deduplication and workspace mapping. Outbound text uses a local queue. Pending items older than five minutes are suppressed. Accepted means the provider returned an ID, not confirmed delivery. Review ambiguous transfers manually. Callback delivery tracking, per-company onboarding, durable inbound workers, live verification, template campaigns, opt-in evidence export and production media isolation remain open. Check [Meta webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) and [Cloud API](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api) before staging.

## Phase 15 • Automations

Sign in as a workspace owner. Choose Automations, then a starter template or New workflow. The editor is native to this project. It requires no n8n server or GoHighLevel account.

- Drag a palette step onto the canvas, or tap to add it after the selected step. Move steps by dragging. Connect a bottom dot to another step or choose a target in the inspector. Conditions have independent Yes and No paths. Remove a step to clear its links. Start with one trigger, use up to 32 steps and avoid loops. A condition checks the current CRM record when reached.
- Triggers cover new leads, pipeline changes, AI scores crossing 65, new visits, Meta and Google lead forms and manual campaigns. Filter Meta by ad ID or Google by campaign ID. A new ad lead can activate both its network trigger and a separate new lead workflow. Use distinct audiences or only one trigger if overlapping messages are unwanted.
- Audience records channel-specific consent against phone and email. Record real authorisation with a reference. Ad intake never grants consent. Existing contacts retain prior consent unless revoked. Sales chat STOP, staff takeover, lost or booked leads, invalidated phone consent and cancelled or past visits block applicable sends. Email and SMS unsubscribe changes must be recorded manually in this pilot.
- Test path simulates one selected lead, skips waits, reports skipped messages and writes no notes or sends. Publish defaults to local previews. Preview workflows do execute internal CRM note steps. Manual campaigns take up to 100 selected leads. Filter by stage, optionally choose a local date within 90 days and launch. Delays are 1 minute to 30 days and persist in SQLite. The local process must be running for scheduled work. View steps in Run history, refresh for recent activity and cancel waiting runs as needed. History displays the newest 100 runs and 100 delivery records.
- Pausing stops new runs and holds waiting runs. Already queued unsent external messages are suppressed. Resuming without changing mode or draft continues elapsed waits. Saving an edited graph cancels waiting runs on the previous revision. Archiving also cancels waits. The plan limit applies to published workflows. Downgrades pause overflow, and Free cannot publish external delivery.
- For a safe demo use a fictional lead in an isolated company, record synthetic preferences, open Meta lead nurture and choose Test path. At ₹50 lakh or above the sample routes to WhatsApp, waits 30 minutes and sends an SMS. Otherwise it uses Email. The manual Audience campaign template produces local previews without an ad provider.

### Optional staging connectors

No provider credentials ship with this package. In this local pilot a trusted operator prepares a private `.private/channels.json` keyed by company ID, then restarts the server. Do not place credentials in UI fields, code, logs or source control. Keep the file readable only by the server account. Example structure with empty values follows.

```json
{
  "1": {
    "live": false,
    "googleForm": "", "googleKey": "",
    "page": "", "metaForm": "", "pageToken": "", "version": "", "appSecret": "", "verify": "",
    "emailFrom": "", "emailKey": "",
    "smsFrom": "", "smsSid": "", "smsToken": "",
    "waNumber": "", "waToken": "",
    "templates": {
      "visit_invite": {"language": "en", "body": "Hi {{name}}, would you like to schedule a site visit?"}
    }
  }
}
```

Use unique mappings per company. The Channels tab reports configuration presence, not provider verification. In an isolated HTTPS staging environment forward only the intended webhook paths. The local app binds to loopback. Meta uses /ads/meta with page subscription verification, signature checks, page token and Graph version (v plus version number). Google uses /ads/google with a form ID and key. Google test events are acknowledged without import. Both require phone, match by normalized phone, deduplicate external IDs and preserve original lead source. Meta is available on paid tiers or the Growth trial. Google requires Growth or Pro. These integrations capture leads. There is no ad creation, spend control or conversion upload.

External sends require mapped provider credentials, workspace live enabled, eligible plan, separate owner confirmation at publishing and current recipient consent. For WhatsApp the template name must match the local approved catalogue. Use a static body or one name parameter. Provider approval and language must be verified separately. Sender configuration uses Meta Cloud API, Twilio SMS and Resend email. Accepted means a provider returned an ID. Delivery receipts, bounces, automatic unsubscribe synchronization, external reconciliation and production throughput tests are pending. Unknown outcomes require manual review. The worker processes one external request per 2.5 second tick, suppresses stale queued sends after 15 minutes and does not blindly retry ambiguous sends.

Run npm test for synthetic HTTP checks. Use node flow-check.mjs with Playwright as described above to exercise the canvas, branching, preferences, publish, pause, campaign preview and mobile layout. Provider transport is mocked in tests.

Provider references include [Google lead form webhooks](https://developers.google.com/google-ads/webhook/docs/implementation), [Meta lead retrieval](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/), [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource), [Resend](https://resend.com/docs/api-reference/emails/send-email) and [WhatsApp Cloud API](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api).

## Phase 16 • Owner Command Center

Use an active workspace owner account and choose Command Center. Members and platform administrators have no access to the owner reporting endpoint. The report shares CRM transactions and reads the active workspace at request time. Refresh after other users make changes.

- Briefing shows today's activity in IST, selectable daily records, a 14-day trend, current exceptions and a 30-day CSV. Dates affect the daily summary, while headline totals are current and cumulative. Net booking change subtracts cancellations on the cancellation date. Net cash subtracts refunds on the refund date. Visits use slot dates and their most recently recorded status. Current day is partial.
- The local worker automatically stores the previous day's in-app brief after IST midnight. On restart it reconstructs up to 30 missed days from available CRM records. The archive holds snapshots. Live reports can change as visit outcomes are entered later. No WhatsApp or email digest is sent.
- Forecast uses open lead budgets multiplied by editable 30-day probabilities per stage. Initial values for New, Contacted, Qualified, Visit and Negotiation are 5%, 10%, 25%, 40% and 60%. These are pilot assumptions. Downside and upside use 0.75 and 1.25 times the stage probabilities capped at 100%. Unsold list value including temporary holds caps each scenario. Budgetless leads are excluded. It does not match individual units to buyers. Contractually due payments from existing bookings are shown separately. The model has not been backtested and does not predict recognised accounting revenue.
- Costs records one positive basis per unit and multiple entries for project overhead or marketing, in INR. Use a unique reference per entry. Void mistakes before entering corrections. Unit costs enter calculations when the unit has an active booking. Marketing and overhead are included immediately, including for unsold projects. Bookings store gross value and broker commission in paise.
- Projects shows active booked value less sold unit costs, booking commissions, recorded overhead and project marketing. Margin divides that result by active booked value. Missing sold unit costs suppress the estimate. Unentered overhead, spend and taxes are excluded. This is an operational estimate.
- Team ranks by active sales value. Agent and CRM source are captured at booking. Earlier deals use values available during Phase 16 migration. Current conversion uses the current assignee's booked leads divided by their assigned leads. Visits belong to the host. Reassignment can change current conversion without moving past sales.
- Marketing groups by source across projects. Enter spend manually under Marketing → Add spend using the lead source. Meta, Facebook and Instagram aliases roll up to Meta. Lead counts use current CRM source. Sales use source at booking. CPL divides recorded spend by leads. ROAS divides active booked value by spend. Contribution ROI divides active booked value minus direct unit costs, broker commission and spend by spend. Shared overhead is excluded from channel ROI. No spend means no ROI. Ad events show recent campaign identifiers but do not independently claim sales. No automatic spend import or multi-touch attribution.
- AI CEO Assistant supports read-only questions about daily activity, 7/30 day activity, payments, projects, overdue amounts, forecasts, marketing and sales performance. Local Ollama receives only the question for topic classification. Explicit matching rules take priority. The server calculates and formats results. Rules still work if the model is offline. There is no general SQL generation or tool execution. Follow-up questions should name the project or source again. The last five answers stay in page memory until sign-out, workspace change or reload.
- Run npm test for synthetic transactions and permission checks. Run node owner-check.mjs with the local model and Playwright configured as above for browser, export and mobile coverage. Test data and screenshots are separate from the pilot database. Use synthetic data only until production review.

## Phase 17 • AI Workforce

Open Workforce as the company owner and choose Enable workforce → Start internal operations. Each company starts disabled. Activation affects the real workspace, including lead notes and follow-up dates. Use a separate test company and fictional information. The screen refreshes every five seconds when visible. To stop internal work, choose Pause workforce. This leaves previously scheduled CRM follow-ups and saved notes intact. The separate AI Sales, workflow and provider workers retain their own controls.

### CEO supervision

The scheduler checks enabled workspaces every ten seconds while the local server runs. Each specialist keeps an independent next-run time and can be paused, run manually or configured via Manage. The five specialists share a local Ollama planner and SQLite store. Aggregated counts, urgency indicators and stock totals go to the local model. Customer names, messages, phone numbers and financial details are excluded from planning. The planner chooses from known specialist strategies and a focus department. Rule-based defaults apply if the model is unavailable or output validation fails. Plans are reused until the input changes or one hour passes. Internal planning does not consume customer messaging credits.

Balanced prioritisation lets the CEO set the first department and break ties in the queue. An owner can choose a priority. The CEO escalates unresolved items on the next relevant agent run once the review threshold passes. Open Escalations or Runs to check results. A change in CRM facts can retire an old item and replace it. The screen shows up to 500 work items and 100 recent runs. Each specialist creates at most 25 items per run. Failed specialist transactions roll back separately and retry after a minute.

| Agent | Default interval | Escalation threshold | Internal work |
|---|---:|---:|---|
| Sales | 5 minutes | 1 hour | Prioritises hot and overdue leads. Sets a missing follow-up for 15 minutes on a hot lead or 60 minutes on a qualified opportunity. Leaves existing dates intact. |
| Marketing | 60 minutes | 24 hours | Groups eligible contacts by verified channel preference and prepares campaign copy. Owner approval creates a Manual workflow draft only. Review recipients, publishing and launch separately. |
| Recovery | 30 minutes | 4 hours | Reconciles active overdue bookings against receipts and refunds. Prepares internal balance reminders. No automatic collections or accounting entries. |
| Inventory | 15 minutes | 4 hours | Flags limited remaining stock and matches budget, known project and bedroom preferences. Excludes sold and held units. Hands matches to Sales and records a lead note. No holds or price changes. |
| Support | 2 minutes | 30 minutes | Triages unanswered Human inbox conversations. Routes billing to Recovery and visits to Sales. Produces a review draft, leaving the conversation under human control. |

Open a work item to review it. Approval of support or recovery drafts saves an internal lead note. No customer message is sent. The staff member can open AI Sales to handle an inquiry. Review before sharing any content. Dismissed tasks may be reopened while their underlying facts remain valid. Completed approvals cannot be replayed. STOP and human takeover suppress sales and marketing outreach candidates. Stale balances, changed inventory, new replies and withdrawn consent are checked again when reviewing a work item.

In Command Center, ask Workforce status. For management, use a supported instruction such as "Run all agents", "Pause marketing agent", "Resume support", "Prioritize recovery" or "Pause workforce". Commands use explicit matching and display a confirmation screen before changing anything. Ordinary reporting questions remain read-only. Workspace controls and approvals require the company owner.

### Verification and limits

Run npm test for isolated API and scheduler tests. Run node crew-check.mjs using the Playwright and local model setup above for desktop/mobile UI, AI planning and approval checks. The browser journey uses an isolated in-memory company. The local pilot is designed for one server process. Multi-server worker coordination, production load testing, external delivery verification and review of real support conversations remain pending. The agents do not autonomously send messages, publish campaigns, commit ad spend, issue refunds, change prices or book units.
