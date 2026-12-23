# Phase 27 · Live channels

Open **Live channels** at /social as a workspace owner. Local pilot mode shows setup status, campaign mappings and the delivery queue. It does not contact social providers without hosted settings. The local checks use synthetic accounts and HTTP responses. No live provider approval, public publication or billing changes have been verified.

## Try a voiceover

In Growth Hub, select an active campaign with Video, a saved brief and 12 available reel slots. In Content Factory select YouTube Shorts, Instagram or Facebook and choose Hindi, Hinglish or English. YouTube selects reels only. Inspect the rendered video and audio before approval. Hindi and Hinglish use six prepared homebuyer tips with two CTA variants each. They use Devanagari phonetics and do not translate arbitrary captions. Graphics remain in English.

Run Setup Narration.command on the Mac for local Piper voices. The installer verifies the English and Hindi model files. Model weights are outside the ZIP. Review voice and runtime licenses for commercial deployment. The container defaults to espeak-ng. See [Content Factory](PHASE26.md) for the media environment and calendar limits.

## Hosted setup

1. Use the existing [staging procedure](STAGING.md), PostgreSQL, a persistent 32-byte MFA key, one server instance and a canonical HTTPS CRM_ORIGIN without a trailing slash. Pending OAuth requests and temporary Instagram media URLs are process-local. Preserve the Host header. Exclude /oauth/social/* and /social-media/* paths and query strings from access logs, caching and analytics.
2. Store the following JSON outside the source tree and point CRM_SOCIAL_FILE at it. Omit unused providers. For Compose, set SOCIAL_PATH and CHANNELS_PATH to absolute paths and use both -f compose.yaml and -f compose.social.yaml. The latter file mounts the complete channels configuration over the volume copy. Use {} if no webhook channels are required. Keep publish false during setup.

~~~json
{
  "publish": false,
  "meta": {"id":"APP_ID","secret":"APP_SECRET"},
  "google":{"id":"WEB_CLIENT_ID","secret":"WEB_CLIENT_SECRET","developerToken":"GOOGLE_ADS_DEVELOPER_TOKEN"}
}
~~~

3. Register exact HTTPS callback URLs under your origin with paths /oauth/social/meta, /oauth/social/youtube and /oauth/social/googleads. This Google client is separate from sign-in. Enable the relevant APIs and complete applicable review, consent, access and quota checks. A Google Ads manager can supply google.manager as digits. See [Google Ads authentication](https://developers.google.com/google-ads/api/rest/auth) and [reporting](https://developers.google.com/google-ads/api/rest/common/search).
4. Connect from an active trial or paid workspace with the relevant service. Meta accepts a numeric Page ID, ad account ID without act_, or both. A linked professional Instagram account is detected on the Page. Choose a YouTube channel separately. Google Ads requires a customer ID without dashes. One connection per provider per workspace. Only INR ads accounts are supported. The adapters target Graph v27.0 and Google Ads v26. Verify supported versions in staging before rollout.
5. Each consent attempt expires after five minutes and is bound to the initiating browser, owner session and workspace. OAuth credentials are encrypted with a tenant and provider specific key derived from the MFA key. Preserve this key separately from backups. Google refresh runs on use. Reconnect Meta before expiry. Replacing or disconnecting an account clears pending direct schedules to preview mode. Revoke grants separately at the provider. In-flight uploads may already have reached the network.

## Attribution

Create a Growth Hub campaign with Ads enabled. Map the Meta ad ID or Google campaign ID to its external tracking ID. Use the existing /ads/meta and /ads/google endpoints with private workspace configuration. Example for workspace 12 in .private/channels.json follows. Subscribe the Meta Page to leadgen and configure Google lead form delivery separately. Set useOAuth before connecting to request lead retrieval and use the encrypted Page token. Existing static Page tokens still work when useOAuth is absent.

~~~json
{
  "12": {
    "page":"PAGE_ID","version":"v27.0","useOAuth":true,
    "appSecret":"META_APP_SECRET","verify":"WEBHOOK_VERIFY_TOKEN",
    "googleForm":"FORM_ID","googleKey":"GOOGLE_LEAD_FORM_KEY"
  }
}
~~~

The worker queues an initial read and repeats every 15 minutes. Queue sync requests a fresh read on the next worker pass. Failures retain the last snapshot and retry after five minutes. Refresh the screen for results. Seven calendar dates are chosen in IST. Use IST ad accounts for comparable date boundaries. Provider reporting delays can affect recent spend. Only active mapped campaigns are included. The snapshot replaces prior results and never posts expenses or modifies ad budgets.

Cost per lead uses spend and distinct webhook leads through the last sync. Lifetime figures include verified leads and associated active project bookings. Multiple campaigns may have touched one lead. Do not add campaign counts to estimate unique people. There is no click-level or multi-touch attribution model.

## Controlled publication

Only after authorized staging verification, set publish to true and restart. Use the Growth Hub review process, then check the exact account and approved version in Live channels and type PUBLISH for that item. Use Return to preview before the due time to cancel. The existing external relay is a separate delivery option. Do not arm both for one item. Restore backups with outbound connections disabled and review scheduled work before re-enabling.

* Image uploads are converted to JPEG. Instagram accepts a 4:5 to 1.91:1 image in this implementation. The CRM issues a random ten-minute media URL for [Instagram container publishing](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/content-publishing/). Anyone possessing the URL can read the approved asset during that window.
* Vertical H.264 MP4 reels with AAC audio, 23–60 fps and 3–90 seconds are accepted locally, subject to the CRM upload cap and provider checks. Facebook uses [Reels upload and finish](https://www.postman.com/meta/facebook/request/juhnm3q/4-publish-reel).
* YouTube accepts up to 180 seconds here. [Video insert](https://developers.google.com/youtube/v3/docs/videos/insert) requests public visibility, disables subscriber notifications and declares real-estate content as not made for kids. Only use this route for videos matching that audience setting. YouTube determines [Shorts classification](https://support.google.com/youtube/answer/15424877) and final visibility.
* Accepted records a provider receipt. Check actual visibility and save the public permalink in Growth Hub. Review delivery means verify the provider before retrying manually. The CRM avoids automatic duplicate public uploads after ambiguous outcomes.

## Verification

Run npm test for the Node suites, including phase27-test.js and the narration cases in phase22-test.js. factory-check.mjs covers mobile navigation, connection failure feedback and format selection using Playwright. Before launch, confirm provider app review, real redirects, signed lead delivery, metrics reconciliation, destination permissions, media processing, expiry and revocation with authorized test accounts.
