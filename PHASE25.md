# Phase 25 | AI Agency Manager

For full creative batches, see [Phase 26](PHASE26.md). Phase 25 service assignments remain separate.
Private pilot. Uses the Phase 24 assignment queue and the Phase 22 Growth Hub. Take an encrypted backup and stop older application processes before upgrading. No new database schema is required.

## Start a service

1. Sign into a workspace with an active paid service package as its owner. Open Packages, then Open Growth Hub. Confirm the project and submit a brief under Brief & assets. Avoid credentials or personal data in copy prompts.
2. Open **AI Agency Manager** and choose a creative language. Enable automation separately for each order. An enabled campaign needs a current payment, an active workspace and a brief. Pause automation to stop new AI work. An in-flight result is discarded if its configuration or brief changes.
3. While the server runs the production worker checks the queue every 15 seconds, one draft at a time. Refresh production to see progress. The worker passes the project name, summary, service, month, goal, audience and any revision feedback to the local copy generator. Each attempt consumes one allowance unit or wallet credit, including template fallback. The container defaults to template mode. Interrupted or exhausted jobs require an explicit retry with New draft. This replaces any existing working copy. Check available credits first.
4. Staff use **My assignments**, or **Agency tasks** for assigned platform administrators. Open Edit draft, correct flags and save. Start the task, add delivery notes and submit. The client can request changes or approve from **Deliveries**. Brief changes require a fresh draft. Recheck language, property facts, brand permissions and registration details manually. The automatic checks cover selected claims, links, contact details, missing copy and length. They cannot establish factual accuracy.
5. A client owner can copy approved social or reel copy into Growth Hub as an Instagram draft. The draft defaults to tomorrow and still requires media attachment and the regular Growth Hub scheduling and publishing approvals. Approved SEO metadata and FAQ can be applied to an existing published project microsite with explicit confirmation. This replaces its existing metadata. Blog publication stays manual.

## Output and scope

- One assignment per managed service per paid service month. An annual package creates the first set on activation, then up to eleven more sets on its UTC calendar anniversaries. Short months clamp to their last day. The scheduler catches up missed anniversaries while the order is active. Monthly subscriptions still require verified renewal. Pausing AI leaves contractual assignments and deadlines in place.
- One editable draft per assignment in this pilot. Additional volume in the service brief, such as 15 social posts, is a planning target. The worker does not deliver that entire batch automatically.
- AI generates copy and selects a theme. The browser draws original architectural concept illustrations. Download a 1080 × 1350 PNG or render a silent 12-second 1080 × 1920 reel with three animated text scenes. Keep the tab visible during recording. Browser support determines MP4 or WebM. Growth Hub accepts MP4 for video submission. These are illustrative motion graphics. Actual property footage, voiceover, conversion and external video hosting are outside the pilot.
- SEO combines copy, project facts, an English buyer guide template, metadata and a live microsite audit. Verify translations before use.
- For an ads package, expand Tracking and budget. Enter the exact Meta ad ID or Google campaign ID already present in CRM events. Link once. The planned INR cap is internal and editable. Use Growth Hub to record spend, clicks and lead verification. Recommendations use recorded attribution, visits, bookings, remaining budget and booked value. The suggested test reserve is an internal estimate. No bids, budgets or external campaigns change.
- Owners select a report month and download a PDF. Calendar months use IST. The report separates monthly spend, clicks, verifications, calendar items and tasks from current SEO checks and cumulative sales figures. Historical reports use current task statuses and may change after corrections. Reports are available in-app for active service orders. No emails or WhatsApp messages are sent.

## Operational checks

Run npm test for the backend suite. Phase 25 scenarios share phase23-test.js with paid package fixtures. Run node package-check.mjs with Playwright and Chromium for separate admin, employee and owner sessions, PDF and PNG downloads, reel playback, revision and approval. Synthetic tests make no real payment. Before any hosted rollout, verify local model reachability, capacity, real payment events, access controls and delivery quality in staging.
