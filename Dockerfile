FROM node:24-trixie-slim
WORKDIR /srv/pillar
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client ca-certificates python3 python3-venv poppler-utils tesseract-ocr tesseract-ocr-hin espeak-ng fonts-dejavu-core && apt-get clean
COPY requirements.txt ./
RUN python3 -m venv /opt/factory && /opt/factory/bin/pip install --no-cache-dir --only-binary=:all: -r requirements.txt
ENV PILLAR_FACTORY_PYTHON=/opt/factory/bin/python PILLAR_MEDIA_PYTHON=/opt/factory/bin/python PILLAR_OCR_LANG=eng+hin
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir .private && chown node:node .private && chmod 700 .private
COPY call-prompts/ ./call-prompts/
COPY live-indic.js live_indic.py indic_mlx.py indic.js indic_worker.py setup-indic.sh kokoro_worker.py kokoro.js setup-kokoro.sh ./
ARG WITH_KOKORO=0
RUN if [ "$WITH_KOKORO" = 1 ]; then apt-get update && apt-get install -y --no-install-recommends curl && apt-get clean && mkdir /opt/pillar-speech && cp setup-kokoro.sh kokoro_worker.py /opt/pillar-speech/ && PYTHON=python3 sh /opt/pillar-speech/setup-kokoro.sh && chmod -R a+rX /opt/pillar-speech; fi
ENV PILLAR_KOKORO_ROOT=/opt/pillar-speech
COPY feeds40.mjs proof40.js analytics39.js privacy39.js vendor39.mjs retention39.mjs engine38.js operator38.mjs portal38.mjs desk37.js worker37.mjs media37.py model36.js media.py server.js estate.js sales.js insights.js workflows.js workforce.js channels.js whatsapp.js intelligence.js backup.js verification.js database.js pg-store.js pg-worker.js pg-backup.js migrate.js recovery31.sql schema20.sql operations.js upgrade20.js communication.js growth.js monetization.js agency.js fulfilment.js factory.js factory_media.py social.js social-providers.js performance.js ad-providers.js conversion.js revenue.js intake.js integrations.js preflight32.js vendor-check34.mjs vendor33.js narration.js publish_media.py providers.js identity.js billing.js ./
COPY workspace-email.js ./
COPY workspace-gmail.js ./
COPY workspace-calendar.js ./
COPY workspace-search-console.js ./
COPY buyer-sms.js ./
COPY workspace-whatsapp.js gemini-qualification.js whatsapp-qualification.js ./
COPY local-voice.js ./
COPY platform-signup.js ./
COPY platform-passkeys.js gmail-signup.js ./
COPY platform-email-file.js ./
COPY google-signin.js ./
COPY public/ ./public/
COPY lead-integrations.js lead-adapters.js lead-integration-schema.js ./
COPY finance-schema.js finance-http.js finance-adapters.js finance-integrations.js payment-setup.js partner-website-adapter.mjs ./
COPY test41.py ./
ENV NODE_ENV=production CRM_CONTAINER=1 PILLAR_AI=off PORT=57120
USER node
RUN node --check server.js && /opt/factory/bin/python -I -B test41.py --ocr
EXPOSE 57120
CMD ["node","server.js"]
