#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p ../output
target=${1:-../output/Pillar-CRM-Source-$(date +%Y%m%d-%H%M%S).zip}
test ! -e "$target" || { echo "Use a new output path"; exit 1; }
zip -q "$target" .gitignore .dockerignore Dockerfile compose.yaml compose.social.yaml release.sh *.command README.md RUNTIME.md ROADMAP.md PHASE19.md package-lock.json schema19.sql schema20.sql operations.js upgrade20.js phase20-test.js PHASE20.md PHASE21.md PHASE22.md PHASE23.md PHASE24.md PHASE25.md recovery31.sql PHASE41.md phase41-test.js test41.py PHASE40.md feeds40.mjs proof40.js phase40-test.js PHASE39.md phase39-test.js analytics39.js privacy39.js vendor39.mjs retention39.mjs PHASE38.md engine38.js operator38.mjs portal38.mjs phase38-test.js PHASE37.md worker37.mjs desk37.js media37.py test37.py PHASE36.md phase36-test.js ocr36.swift model36.js PHASE35.md stage35.py zoho35.py stage35.sh stage35-db.sh compose.stage35.yaml Caddyfile.stage35 test35.py PHASE34.md stage34.sh stage34.mjs stage-local34.mjs vendor-check34.mjs phase34-test.js PHASE33.md vendor33.js phase33-test.js public/embedded.html compose.cloud.yaml cloud33.sh Caddyfile PHASE32.md PHASE32-GATES.csv preflight32.js compose.integrations.yaml integrations.js phase32-test.js PHASE31.md PHASE31-GAPS.csv intake.js PHASE30.md revenue.js phase30-test.js PHASE29.md conversion.js PHASE28.md performance.js ad-providers.js PHASE27.md social.js social-providers.js narration.js publish_media.py PHASE26.md factory.js factory_media.py fulfilment.js agency.js monetization.js phase23-test.js phase27-test.js growth.js phase22-test.js public/review.html communication.js phase21-test.js public/portal.html build-schema.js pg-store.js pg-worker.js database.js migrate.js pg-backup.js providers.js billing.js identity.js phase19-test.js STAGING.md PHASE18-READINESS.md PHASE18-GAPS.csv server.js sales.js workforce.js channels.js estate.js insights.js intelligence.js verification.js whatsapp.js workflows.js backup.js test.js crew-test.js phase18-test.js *-check.mjs media.py requirements.txt whisper.sha256 package.json public/*.js public/*.css public/*.png public/index.html public/app.webmanifest
zip -q "$target" workspace-email.js
zip -q "$target" workspace-gmail.js
zip -q "$target" workspace-calendar.js
zip -q "$target" buyer-sms.js
zip -q "$target" workspace-whatsapp.js workspace-whatsapp-test.js
zip -q "$target" local-voice.js
zip -q "$target" platform-signup.js
zip -q "$target" platform-passkeys.js gmail-signup.js
zip -q "$target" platform-email-file.js configure-platform-email.mjs "Setup Gmail.ps1"
zip -q "$target" google-signin.js google-signin-test.js "Start Pillar Google.cmd" "Start Pillar Google.ps1"
zip -q "$target" lead-integrations.js lead-adapters.js lead-integration-schema.js lead-integrations-test.js setup-lead-integrations.mjs PHASE2-LEAD-INTAKE.md compose.lead-intake.yaml
zip -q "$target" workspace-search-console.js workspace-search-console-test.js
zip -q "$target" finance-schema.js finance-http.js finance-adapters.js finance-integrations.js finance-integrations-test.js payment-setup.js partner-website-adapter.mjs PHASE3-FINANCE.md DEMO-TESTING.md
zip -q "$target" gemini-qualification.js whatsapp-qualification.js whatsapp-qualification-test.js
unzip -tq "$target"
shasum -a 256 "$target" > "$target.sha256"
