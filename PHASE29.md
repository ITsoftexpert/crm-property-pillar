# Phase 29 · Lead conversion

Open /conversion as the workspace owner. The local pilot starts with recovery off. Use Preview to inspect the queue without sending. External delivery was tested only with simulated WhatsApp responses. Keep private settings outside the source package.

## Reading the queue

The dashboard filters open leads by name, ID, stage, source, eligibility or recovery type. It displays 20 buyers at a time. Booked and lost leads are excluded. A lead can show a preview and still be blocked. Check the reason on its card.

The 30-day estimate uses the workspace's own lead history. For each weekly lead-age band it counts comparable older leads that were not yet booked at the start of the band and have 30 subsequent days of observation. An active deal in that window is a win. Cancelled deals do not count. Source counts are smoothed with ten observations at the workspace rate. Below 20 historical examples, the dashboard displays Learning. This estimate is an age and source baseline. Current source values can change and historical stage changes are not reconstructed. Validate calibration against later bookings before using it to forecast revenue.

The separate 0–100 priority score uses conversation score, recorded budget, stage, missed visit and recency. The worker takes the highest priority eligible buyer per pass. Neither metric can approve a booking or override consent.

## Recovery and AI Sales

- A recorded No-show becomes eligible two hours after the scheduled visit time and remains a missed-visit candidate for up to seven days. A later WhatsApp response or another scheduled visit suppresses that reminder. Replying VISIT starts a fresh availability check for the missed project. CONFIRM accepts a valid 15-minute visit proposal.
- A follow-up becomes eligible after two days without tracked contact. Cold reactivation starts at seven days. The clock uses lead creation, incoming WhatsApp activity, staff history and tour time. The existing short-window AI Sales reminders remain separate.
- Recovery checks current phone and documented marketing consent in Automations, human takeover, opt-outs, planned staff follow-ups, recent WhatsApp activity, pending follow-ups, holds and scheduled visits. STOP clears channel consent. START alone never restores documented marketing consent.
- Attempts are spaced by at least 48 hours and limited to two recovery attempts per buyer in 30 days. Each inactivity milestone or missed visit is attempted once. Workflow marketing sends check for a recovery attempt in the last 24 hours. Transactional workflows remain separate. Accepted indicates provider acknowledgement. Review signals an uncertain delivery and requires reconciliation before further contact.
- English and Hinglish responses handle price, financing, timing, location, trust and comparisons. The optional local classifier assists with ambiguous concerns. Rules handle direct phrases, live inventory and conservative responses when no model is available. Requests for more time pause sales reminders for 30 days. START clears that conversation's pause. Financing and discounts require an advisor.

## WhatsApp configuration

Recovery needs an active paid plan or trial with WhatsApp AI and Lead Aggregator access. The existing inbound adapter is bound to one WA_FIRM per process. Other tenants can use Preview. For a hosted test use a verified inbound webhook, the matching WA_NUMBER_ID, WA_APP_SECRET, WA_VERIFY_TOKEN, WA_ACCESS_TOKEN, WA_VERSION and WA_SEND settings, along with CRM_ORIGIN. Check that the same sender handles STOP and VISIT before enabling live traffic.

Merge the following fields into the matching workspace entry in .private/channels.json or the channels secret. Keep live false and WA_SEND disabled until separately authorized. The template names can be replaced with approved names. The three configured bodies must match exactly. They have no dynamic parameters.

~~~json
{
  "12": {
    "live": false,
    "waNumber": "PHONE_NUMBER_ID",
    "waToken": "PRIVATE_TOKEN",
    "version": "v27.0",
    "conversion": {
      "Followup": "property_followup",
      "Cold": "property_reactivation",
      "Missed": "property_missed_visit"
    },
    "templates": {
      "property_followup": {
        "language": "en_US",
        "body": "Would you like a fresh property shortlist? Reply with your budget or STOP to opt out."
      },
      "property_reactivation": {
        "language": "en_US",
        "body": "Are you still looking for a home? Reply with your preferred location or STOP to opt out."
      },
      "property_missed_visit": {
        "language": "en_US",
        "body": "We missed you at the site visit. Reply VISIT for another slot or STOP to opt out."
      }
    }
  }
}
~~~

Test the sender, channel preferences and opt-outs with authorized recipients before enabling this workspace. Changing the shared live flag can enable other workflows. The owner must type ENABLE in Lead conversion to authorize automatic recovery. The worker checks every 15 seconds and only sends between 10 am and 7 pm IST. Stop recovery prevents subsequent attempts. A request already sent to a provider cannot be recalled.

## Booking sequence

1. Publish the project page and configure buyer OTP. The workspace needs inventory and microsite access. Select a buyer with a phone number and an available unit in Lead conversion. Review list price and set a payment deadline of 1–90 days from offer creation.
2. Type OFFER to approve a 15-minute inventory hold. Verified EOI priority must be processed first. The buyer can request the project link with BOOK. No offer or transaction is created by a chat command.
3. The buyer signs into the project page with the same phone and OTP. An already signed-in buyer can refresh stock. Review unit, list price, expiry and due date, type BOOK and confirm. The CRM rechecks identity, project, lead revision, owner authority, hold, deadline, price, EOI priority and availability. A single transaction creates the deal and emits existing booking events.
4. No money is charged. Record verified receipts separately. Revoke blocks acceptance immediately. The hold expires at its original deadline. Expired, stale, replayed and wrong-buyer confirmations fail.

## Verification

Run npm test. Phase 29 cases share the buyer portal fixture in phase20-test.js. erp-check.mjs covers the mobile owner and buyer sequence, and ai-check.mjs covers inventory, objections, voice and a confirmed visit. Real provider template approval, live OTP delivery, WhatsApp delivery and cloud rollout remain staging checks.
