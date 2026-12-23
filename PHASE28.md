# Phase 28 · Performance Ads

Open /performance in an owner workspace with the Ads module. The loopback pilot supports planning, audience recommendations and report previews. Provider features require the HTTPS setup in [Live channels](PHASE27.md). All external checks in this release used fixtures. No ad has been activated and no WhatsApp message has been sent to a real recipient.

## Local pilot

1. Choose a project in **Performance Ads** and enter an INR daily budget, a minimum daily budget and a target cost per lead. A draft does not incur spend.
2. For Meta traffic, supply an approved website ad creative ID. For Google Search, provide a city, HTTPS landing page, three unique headlines and two descriptions. Google phrase keywords include city terms and BHK layouts from unsold units. Geographic scope is India. The city affects search phrases, not the geographic boundary.
3. Choose prospecting, retargeting or AI recommendation. Retargeting uses an existing permitted audience ID in the connected ad account, plus an explicit authorization checkbox. The CRM does not upload contact lists. The estimator groups fresh seven-day results for Phase 28 campaigns by project, network and audience. It estimates the lead rate as (leads + 1) / (clicks + 20), capping leads at clicks per campaign. It selects retargeting only with an authorized list, 100 or more clicks per group and a higher rate. Otherwise it selects prospecting. This is a statistical recommendation, with no demographic inference, external LLM or AI credit consumption.
4. Review the generated draft. Local drafts can be cancelled. To revise an unsubmitted draft, cancel it and build another. Review the selected audience and housing eligibility in the provider before activation.

## Staging connections

Use a dedicated test account. Merge this disabled example into the private CRM_SOCIAL_FILE, replacing 12 with the workspace ID and supplying actual numeric account IDs as strings. Keep provider credentials in the existing meta and google sections.

~~~json
{
  "performance": {
    "12": {
      "meta": "META_AD_ACCOUNT_ID",
      "googleads": "GOOGLE_CUSTOMER_ID",
      "maxDailyINR": 1000,
      "create": false,
      "optimize": false
    }
  }
}
~~~

Enable create only after approval, restart and connect the exact account in **Live channels**. Reconnect Meta to request ads_management. The publish flag controls organic posts separately. The server checks workspace owner, service access, account, consent revision and per-campaign daily budget. The limit applies to budget settings, not total account spend. Set account spending controls separately in each network.

* Type CREATE on one reviewed draft. Approval expires after 15 minutes in the queue. The worker requests a paused [Meta housing campaign](https://developers.facebook.com/docs/graph-api/reference/adcampaigngroup/), paused ad set and paused ad using the referenced creative. It requests India targeting and no audience expansion. Provider restrictions may disallow a selected audience or configuration.
* Google uses a paused [Search campaign](https://developers.google.com/google-ads/api/samples/add-campaigns?hl=en) with its own budget, ad group, responsive search ad and keywords in a [single mutate request](https://developers.google.com/google-ads/api/docs/mutating/best-practices?hl=en). With retargeting, [user list targeting](https://developers.google.com/google-ads/api/docs/remarketing/overview) narrows the ad group. Child entities are enabled underneath the paused campaign.
* Successful creation opens a Growth Hub campaign with a planning budget of 30 times the starting daily budget and maps the Meta ad ID or Google campaign ID. Created is a historical receipt. Activation, final eligibility and provider status must be checked in the ad console. Review indicates an uncertain result. Inspect the provider by the unique campaign label before attempting another draft. Meta can leave partial paused resources. Do not duplicate them.
* For a published CRM project page, use the OTP tracking link shown in draft details. Google automatically adds pillar_ad to a matching hosted /p/slug URL. Meta needs the tracking link configured on the provider creative before launch. An OTP-verified buyer login creates one ad event per plan and buyer. Partner referrals remain separate. A shared URL can also generate credit. This is campaign attribution and does not prove an individual paid click. External landing pages need their own capture integration or the [configured lead webhooks](PHASE27.md).

## Measurement and automatic reductions

Synced INR spend covers seven calendar dates ending today in IST. Use IST accounts and check provider lag. CPL uses distinct leads per campaign. Lead totals across campaigns may include repeat buyers. A booking receives credit only for the latest recorded ad touch at or before booking when both touch and booking are in the sync window and the project matches. Cancelled bookings are excluded. Booked ROAS divides active contract value by spend. Cash ROAS divides net CRM receipts on those bookings by spend. Missing spend has no calculated ratio. The aggregate digest excludes unmatched or stale snapshots. No manual ad costs are added.

Keep optimize false until conversion tracking is reconciled. Missing lead events can otherwise look like poor performance. Enabling optimize in server configuration makes the REDUCE confirmation available per campaign. The rule requires all of the following.

- A current account binding, active campaign, fresh sync under 30 minutes old, 48 hours since creation, 100 clicks and spend of at least three times the target CPL.
- CPL above target or zero leads, and collections below spend.
- An unchanged provider budget. The [Google budget](https://developers.google.com/google-ads/api/fields/v26/campaign_budget) must have a single reference and be unshared.

Each reduction is at most 10% and respects the daily floor and 24-hour cooldown. There are no automatic increases or launches. Stop budget automation in the dashboard. A changed account or lost access invalidates automation. Check provider settings after any in-flight change or ambiguous response. Disable external integrations before restoring a backup.

## Daily WhatsApp digest

Merge these fields into the workspace entry in the private channels.json described in Phase 27. Keep live false until the owner has consented and the approved [WhatsApp template](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text) has one positional text parameter in the body. Enabling live can also affect other configured workflows, so review those first.

~~~json
{
  "12": {
    "live": false,
    "waNumber": "PHONE_NUMBER_ID",
    "waToken": "SECRET",
    "version": "v27.0",
    "performanceReport": {
      "owner": 1,
      "consent": false,
      "phone": "COUNTRY_CODE_AND_NUMBER_DIGITS",
      "template": "owner_performance",
      "language": "en_US"
    }
  }
}
~~~

The matching owner needs WhatsApp access, a verified number, consent set to true and the REPORT confirmation in the UI. Choose hour 0 through 23 IST. The single server worker attempts delivery once during that hour, with no backfill. Accepted means a provider message ID was received. If the process stops during sending or no receipt arrives, check the network before sending manually. The report contains aggregate spend, campaign leads, bookings, collections and cash ROAS. The last seven attempts appear on the dashboard.

## Tests and remaining release checks

Run npm test. Phase 28 tests share the HTTPS and OAuth fixture in phase27-test.js. factory-check.mjs covers the mobile planner in Chromium. Before production, separately verify real OAuth scopes, account eligibility, review status, conversion counts, provider budget settings, approved template delivery and cloud deployment. Only use authorized test accounts for these checks.
