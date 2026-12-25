# Pillar CRM • Current release

This is one integrated source tree. Install it once. Numbered files inside it are modules, migrations, tests or historical engineering references. They are part of this application. Never install older release ZIPs on top of it.

## Start and upgrade

For Meta Lead Ads, Google Ads lead forms and Google Sheets, follow [Phase 2 lead intake](PHASE2-LEAD-INTAKE.md). Set `CRM_INTEGRATION_KEY_FILE` to a separate private 32-byte key. Existing PostgreSQL deployments must stop the CRM and run `npm run upgrade20` before using these connections; SQLite adds the four integration tables on startup.

- Develop in one checkout. Keep the packaged source snapshot unchanged so you can verify it later. Use Node 24.13 or later and run `npm ci --ignore-scripts` from the source directory.
- For a new local instance run `npm start`. Default loopback is http://127.0.0.1:57120. Use another PORT when the existing pilot is running. A fresh directory has separate data. Do not transfer .private, keys, database dumps or credentials with a handover.
- For an existing installation, preserve the database and private volume. Make a verified encrypted backup. Replace application code and restart the backend and workers together. Reload browser tabs. New client assets require the matching features response.
- Use PHASE41.md for security findings and test reproduction, PHASE40.md for erasure and mapping, PHASE35.md for the staging procedure. Review Status-register.csv in the kit. This update adds signup_contacts, tour_progress and voice_preferences. Follow the upgrade procedure below before restarting an existing PostgreSQL installation.

## Editable controls

| Setting | Source | Behavior |
|---|---|---|
| Workspace product name | CRM_PRODUCT_NAME | Default Pillar. Up to 40 characters. Controls main workspace logo text, page title and install manifest. Legal names, external portal name, icons and invoice identity are separate. |
| Growth trial | CRM_TRIAL_DAYS | Default 14. Use a whole number through 365 or 0 to disable new trials. Existing grants retain their recorded expiry. Signup, later activation and partner grants share the policy. |
| Login options | Google and integrations configuration | The sign-in page shows Google when configured and the partner option when an SSO route exists. Each workspace must still authorize the connection. |
| Plan limits and prices | Platform admin | Edit persisted plan records. Module packages use the pricing controls below. |
| Credit pack | pack in CRM_BILLING_FILE | Use amount in minor units and credits as a positive integer. |
| Module prices | modulePricing in CRM_BILLING_FILE | Applies to package previews, stored estimates, server checkout checks and order line items. |
| Internal API origin | CRM_ORIGIN, PORT | Use a canonical HTTPS origin in hosted mode. Set up PostgreSQL, separate MFA keys and other secrets outside source control. |

The included compose.yaml passes through the product name and trial period. Restart after configuration changes. The browser reads the public settings from POST /api/features on startup. Private provider keys are excluded.

## Optional billing configuration

Merge only the following example property into the private billing file. These are illustrative values for a test deployment.

    {
      "modulePricing": {
        "prices": {
          "service_video": {"INR": 21000, "AED": 1299},
          "lead_aggregator": {"INR": 5200}
        },
        "annualPercent": 12,
        "bundlePercent": 8,
        "inrTaxPercent": 18,
        "aedTaxPercent": 5
      }
    }

Prices are whole currency units per month from 1 to 1,000,000. Discounts are whole percentages from 0 to 90. Illustrative tax percentages range from 0 to 40. Validate actual taxes with finance and align with the approved invoice profile. Unspecified properties use the existing defaults in public/estimate.js. Invalid fields or ranges stop startup. Preserve module IDs and dependency rules. Existing order snapshots remain unchanged. After a price change refresh, save and confirm an updated quote before a new payment. Never send provider secrets through modulePricing.

## Verification and limits

Run npm test on disposable data. browser-check.mjs verifies custom branding and a nine-day offer. package-check.mjs verifies non-default AED pricing, annual discount, signed test payment, activation and agency delivery. The companion kit includes the local evidence. Limits on file size, role permissions, billing validation, supported currencies, workflow definitions and external API contracts remain code-enforced. Media processing, independent security acceptance, real vendor connections and production capacity need the target environment. Keep the open Pillow advisory tracked until reviewed and patched.

## Signup verification and welcome delivery

1. Back up the database and stop all CRM processes for an existing PostgreSQL installation. With the intended CRM_PG_FILE, run `npm run upgrade20` using a migration role. This idempotent upgrade adds signup_contacts, tour_progress and voice_preferences to older v20 schemas. Fresh migrations already include the table. The local loopback simulator also adds the table on first use. Never promote a pilot database with simulated accounts to production.
2. Use a verified Resend sender and a dedicated platform WhatsApp Cloud API number. Obtain an approved [Meta authentication template with a copy-code button](https://www.postman.com/meta/whatsapp-business-platform/request/6vkv46u/create-authentication-template-w-otp-copy-code-button). Set a five-minute expiration and match the approved language exactly. Tenant marketing permissions and credentials are separate.
3. Extend the existing server-only CRM_EMAIL_FILE JSON, mounted as the email secret in Compose. Replace every placeholder privately. Keep the key file out of source, logs, and handover archives. Use a currently supported Graph API version in vNN.0 format.

```json
{
  "key": "<Resend key>",
  "from": "<verified sender address>",
  "whatsapp": {
    "numberId": "<numeric sender phone number ID>",
    "token": "<WhatsApp messaging access token>",
    "version": "<Graph API version>",
    "template": "<approved authentication template name>",
    "language": "<approved locale>",
    "testOnly": true,
    "allowedPhones": ["<authorised test phone including + and country code>"]
  }
}
```

4. Staging requires testOnly and an exact allowlist when WhatsApp is configured. Limit staging access and use a test email provider account. After authorised live delivery tests, remove the two testing fields for production. Run `npm run preflight`, restart and check readiness. Inspect POST /api/features with an empty JSON object using the same origin. signupVerification must be live for a connected provider. This signals configuration only. Missing WhatsApp settings pause hosted registration. Existing sign-ins retain their prior checks. Invalid provider settings can prevent startup.
5. Test Register and Invitation using controlled addresses and numbers. Verify email first, then WhatsApp. A new Google account uses Google's verified email and still needs WhatsApp. Each eight-digit code expires in five minutes, with five failed attempts, a one-minute cooldown and five sends per destination per hour per running instance. Restarting the process clears challenges and in-memory limits. Configure gateway rate limiting and vendor spend alerts. Existing accounts have no retroactive verified number. One normalized number per new account is enforced across workspaces.
6. Confirm successful registration in Security and inspect the actual welcome inbox and provider record. The queue uses [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys). Accepted means the provider accepted the request. Check bounces separately. Failed requests retry with backoff up to six attempts. Investigate persistent failures using `SELECT uid, status, tries, due FROM signup_contacts WHERE status IN ('pending','failed')`. Do not recreate accounts to trigger a welcome message. Restrict access to this table and backups as they contain account phone numbers.
7. For offline checks use `node --test phase19-test.js` and `node signup-check.mjs` with Playwright installed or PLAYWRIGHT_MODULE set. With no provider configured, the default local pilot writes the latest simulated message to .private/Signup-preview.txt. The isolated preview on port 57134 uses .private/stage34/Signup-preview.txt. Open the file again at each step. No vendor messages leave the local simulator. Use one simulated registration at a time. OTP verification demonstrates access to the channel at that time and cannot establish legal identity or marketing consent.

## First-time tour and multilingual AI help

New accounts see a welcome card after signup. Existing users can select Help Centre → Start tour. The available menu and ERP tabs determine the route. The tour opens screens and highlights controls. Users perform all form submissions themselves. Tour steps sync to the user account and workspace. Wait for Saved to account before changing devices. Sign in to the same workspace, then open Help Centre → Resume tour. The previous local checkpoint imports once on that browser if the account has no saved step. A newer server revision wins when devices disagree. The tour and saved guides support English and Hinglish.

Help Centre → AI Help Assistant accepts a question up to 400 characters. Pick Auto, English, Hinglish or Hindi. The model receives the typed question with basic email and number masking, plus public guide text or titles. Never include confidential data. The assistant has no tools to change records. Chat history stays in memory and clears on reload, workspace or account change, or Clear. Provider logging and retention depend on the configured inference service.

Use an Ollama-compatible private service at PILLAR_MODEL_ORIGIN. The local pilot uses loopback port 11434. In a container, configure an accessible private model host. PILLAR_HELP_MODEL selects an installed model, otherwise PILLAR_MODEL or qwen3:4b is used. Set PILLAR_AI=off for guide matching only. The assistant limits requests to 12 per user per minute, one in flight per user, and three in flight per process. If the model is slow or unavailable, a guide match can still open a screen. Confirm the linked guide before following AI suggestions. Show me navigates through the visible menu only. Missing controls can require a permission or prerequisite record.

Run node onboarding-check.mjs with PLAYWRIGHT_MODULE configured for isolated checks. For local model checks set HELP_LOCAL_MODEL=yes with PILLAR_AI enabled and a trusted private inference endpoint. Recheck guided navigation after changing screen names or form button labels.

## Voice questions and account checkpoints

Run the PostgreSQL upgrade above with the service stopped on an existing deployment. The tour_progress table stores a menu and ERP tab identifier, revision and timestamp per account and workspace. Resume requires an available menu and an online save. Completion and Skip sync as done. A failed save displays a warning. Reopen the step after reconnecting to save it. No voice recordings or chat history are stored with tour progress.

Use HTTPS or loopback and permit the microphone for the CRM origin. Configure the existing offline media runtime and Whisper model for the app user. The media worker loads .private/whisper and PILLAR_MEDIA_PYTHON or .private/media18/bin/python. For improved Hindi accuracy, optionally set PILLAR_HELP_WHISPER_DIR to a trusted local directory containing a larger multilingual faster-whisper model. Choosing Hindi or Hinglish before recording supplies a Hindi recognition hint. English supplies an English hint. Use Auto for other languages. Keep audio request bodies out of proxy logs. Support POST /api/helpvoice with a JSON request under 2.8 MB. Signed-in users can record up to 30 seconds at a time and submit up to six transcription requests per minute. Audio is processed in memory. Review the transcript before Ask AI. Listen uses installed local browser speech voices. Install English and Hindi voices on supported devices. Text input and written replies remain available without audio.

Run node voice-tour-check.mjs with PLAYWRIGHT_MODULE set for independent device sessions, a simulated microphone and instrumented speech controls. For real Whisper processing set HELP_TEST_WAV to a short synthetic English WAV asking how to schedule a site visit. The PostgreSQL and SQLite tests in phase19-test.js cover workspace isolation, conflicting devices, authentication and audio limits.

## Tour narration and personal voice settings

For existing PostgreSQL deployments stop the CRM after a verified backup and run npm run upgrade20 as the migration role before restarting. This version adds voice_preferences keyed by user. The speaker control beside Help Centre saves listening language, separate mic language, preferred installed voices, rate and automatic tour narration. Sign in again or refresh on a second device to load changed settings. Device voices and optional Kokoro voices are listed separately. For device playback add Hindi speech support for Hindi and Hinglish narration and an English voice for English. Devices missing the saved voice use a compatible local voice when available. Existing recordings and customer-facing campaign languages remain independent.

Start tour or Resume tour starts spoken guidance if enabled. Each highlighted step has a reviewed narration. AI explain requests additional detail from the configured help model for just the current guide. The tour works without the model. Use Replay if a browser requires direct user interaction. Text language, mic recognition and narration are independent. The assistant reply selector can override the saved listening language for individual questions.

After Setup Media.command on macOS run Setup Speech.command from the same checkout. It downloads and verifies a fixed multilingual faster-whisper-small model, roughly 486 MB, into .private/speech-small. Model weights are excluded from the source ZIP. On Linux provision the same four verified files privately using the revision and checksums in Setup Speech.command. Mount the verified directory read-only and set PILLAR_HELP_WHISPER_DIR to its path inside the service. If unset, the local verified speech-small directory is preferred over .private/whisper for short voice notes and help questions. The call recording pipeline retains its existing model. Budget for model memory and test concurrency on the target server. Test with real speakers and accents before launch. Hindi and Hinglish share Hindi language recognition with a CRM vocabulary hint. Expect occasional errors, especially for names and numbers, and review transcripts.

Run node speech-settings-check.mjs on a device with local English and Hindi voices and Playwright configured. This instruments playback and checks speaker selection, synced preferences and step navigation. Also listen on the actual client device before rollout.

## Local male and female AI voices

From the source folder on macOS or Linux with Python 3.12, venv and curl, run `sh setup-kokoro.sh` under the CRM service account. Set PYTHON to override python3.12. The first run needs internet for Python packages and about 340 MB of weights and voices. The script verifies both hashes and renders a test clip. Keep the verified files and runtime dependencies in private backups for offline reinstalls. Private data and weights are excluded from both ZIPs. In Docker opt in with `docker compose build --build-arg WITH_KOKORO=1`. The image stores the runtime outside the CRM data volume. Test the image on your target architecture before deployment.

Restart the CRM, refresh and open Voice settings. Choose English, Hindi or Hinglish and select a speaker from the Kokoro group. Preview and repeat for each language before saving. Auto uses the language of the reply. Mute silences tour, assistant and local session speech until unchecked. The automatic tour checkbox only controls auto-play. It does not mute manual replay. No setting changes live customer calls or campaign audio.

Speech is generated on the authenticated CRM server. The browser sends short text chunks, including assistant answers, to /api/speak. Keep HTTPS enabled and exclude request and response bodies from logging. No external TTS API, audio archive or customer voice cloning is used. Each process queues up to five waiting requests behind one worker and expires it after 90 idle seconds. Monitor CPU, memory and latency before increasing traffic. Run `TEST_KOKORO=yes node speech-settings-check.mjs` with Playwright and English and Hindi device voices installed. This plays real previews in a muted browser.

[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) weights use Apache 2.0. [Kokoro ONNX model files](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) and runtime dependencies including eSpeak NG and phonemizer have their own terms. Keep notices and review redistribution requirements before shipping any packaged runtime or image. No metered TTS provider is required. Infrastructure costs still apply. Hinglish is a mixed-language pronunciation layer using Hindi voices. Test names, numbers and local vocabulary with speakers of your target dialect.

## Indian speech for customer calls and reel production

Run the Kokoro setup above on the service host. Open Communication → Calls, choose English, Hindi or Hinglish and preview Alpha, Beta, Omega or Psi. Practice voice controls local reply playback. Pick Customer call voice explicitly for a consented Twilio call. Exotel continues to connect a human agent. The provider default remains available. English uses the Hindi speaker timbre for these four profiles. Hinglish uses Hindi recognition with mixed-language prompts and local pronunciation rules. Assess names, prices and regional pronunciation with a native listener before use.

Twilio must reach the same HTTPS CRM instance for signed callback POSTs and media GET or HEAD requests under /voice/. Reserve capacity for call synthesis. Calls take priority over waiting reel jobs. A selected AI greeting is prepared before dialing and includes AI identification and any recording notice. A failed render blocks dialing or ends the active call for review. No automatic redial. The temporary URL is a bearer link to a mono 8 kHz WAV in process memory for up to 45 seconds. Do not log or cache those URLs. Use one instance until routing or shared storage can guarantee the right worker. Live telephony, provider speech recognition and network charges are separate from model inference. Confirm audio quality, keypresses, opt-out and response latency with a consented test number before rollout.

In Content Factory set Reel narration and Reel voice before Build calendar. The selected speaker stays with that batch through retry. Posts have no voice. AI reels are rendered with 24 kHz speech and encoded as AAC in MP4. Review drafts before approval. Personal mute stops CRM playback and previews only. It does not cancel any scheduled calls, remove audio from the exported media or grant permission for distribution.

For offline vendor simulation set TEST_KOKORO=yes and PILLAR_AI=off. Run node --test phase21-test.js, node communication-check.mjs and node factory-check.mjs with Playwright configured. Tests use temporary CRM data and a simulated Twilio client. The browser factory test uses stub media to exercise the queue. Render and inspect a real draft separately.

## Indic Parler and CRM voice routing

The optional studio engine uses the [Apache 2.0 FP16 ONNX conversion](https://huggingface.co/naklitechie/indic-parler-tts-ONNX) of [AI4Bharat Indic Parler-TTS](https://huggingface.co/ai4bharat/indic-parler-tts), the [FLAN-T5 tokenizer](https://huggingface.co/google/flan-t5-large) and [DAC vocoder](https://huggingface.co/onnx-community/dac_44khz-ONNX). Credit AI4Bharat and the original Hugging Face Parler-TTS authors. Retain NOTICE.md and applicable licenses when redistributing. Only the installer and code travel in the ZIP. Generated speech is synthetic. Review script accuracy and names before approving a draft.

Run `sh setup-indic.sh` with Python 3.12 and curl on the service host. The script verifies pinned files under .private/indic and creates .private/indic-env. Budget about 2.6 GB for the FP16 model files plus runtime and working memory. Keep one render at a time on an 8 GB Mac. Refresh after setup. For a separate install root set PILLAR_INDIC_ROOT to its absolute directory containing .private. Use an environment built for the target OS and architecture. The default image does not bundle these optional weights.

For reproducible tests from the source folder run these commands separately.

```sh
.private/kokoro-env/bin/python voice-benchmark.py Kokoro
.private/indic-env/bin/python voice-benchmark.py Indic
```

Check results under .private/benchmark. Listen to every take against its transcript. If a take ends early, try another seed with --seed 17. Do not publish a take on the basis of file duration alone. For instant previews, copy only reviewed sample clips into .private/indic/examples with names like hi-female-Indic.wav, dropping the seed suffix. Valid language prefixes are hi (Hinglish), hindi and en. Without a saved preview the server renders the sample on demand.

Voice settings offers device voices, Kokoro and optional Indic Parler. The latter uses Divya or Rohit for Hindi and Hinglish, Mary or Thoma for English. Choose Use this voice for all three languages to save one profile across languages. This applies to new narration and assistant playback. New reel forms suggest the saved profile with independent overrides. The slower engine can take over a minute for speech. A single render has a 180 second limit. Extremely short output is rejected but errors and omissions are still possible. On hosts without live Indic acceleration, select Kokoro for calls. A studio preference then suggests Beta or Omega. No speaker change affects a scheduled call, previous recording, or existing batch. Always check consent and the selected speaker before authorizing a call.

### Accelerated Divya and Rohit calls on Apple Silicon

Run `sh setup-indic.sh` once and then `sh setup-live-indic.sh` in the source folder on the Mac running the CRM. Use a native arm64 Python with Metal access. The live installer tests both voices before enabling them. Restart the CRM and refresh the page. Dependencies, voice model weights and the readiness marker stay in .private and must be installed separately on each machine. The 24 bundled phone prompts were rendered locally from the AI4Bharat model above. Linux VPS and Docker cannot run this Apple GPU engine. Use Kokoro there. Keep the Mac pilot on loopback.

Open Communication → Calls. Select Hindi or Hinglish, then Divya or Rohit under Practice voice. Preview plays the actual phone greeting without recording disclosure. A local session uses CRM data and credits. Use a test lead. For a separately configured Twilio deployment choose Customer call voice and verify consent. The recording notice is included for recorded calls. Exotel remains an agent bridge. This engine needs no cloud speech synthesis key. Phone service, recognition, recording and connectivity may cost money.

A single worker loads the pinned weights, quantizes decoder projections to 8 bits and uses the GPU for waveform decoding. It closes after five idle minutes. Before dialing, the CRM prepares up to three lowest priced available units and rechecks permission. Preparation may delay the dial or move the call to Review if it fails. Descriptions and amounts have separate keys scoped to the call reference and speaker. Only exact matches in the current sales reply are reused. A changed amount can render while the unchanged description plays. The process retains at most 64 such entries for up to ten minutes. Phone clips are mono 8 kHz with a 45 second link lifetime and call state checks. For an uncached reply the CRM plays the available opening audio or a short acknowledgement while rendering. If the reply fails or exceeds eight seconds it requests advisor follow-up when the next clip is fetched. This is asynchronous follow-up, not a live transfer. Test names, numbers and amounts before deployment. Generated speech can mispronounce or omit details. Avoid simultaneous calls on one Mac until independently load tested.

Run `PILLAR_AI=off TEST_LIVE_INDIC=yes TEST_KOKORO=yes node --test phase21-test.js` for signed mock calls including a price change. Use `TEST_LIVE_INDIC=yes node communication-check.mjs` with Playwright installed for browser previews. These tests do not measure carrier latency. Stop scheduling Indic calls and finish existing calls before disabling the engine by moving .private/indic/.live-mlx-ready outside that folder and restarting.
