#!/bin/sh
set -eu
cd "$(dirname "$0")"
test "$(id -u)" = 0 || { echo "Run via sudo on the staging server"; exit 2; }
export STAGE_DIR=/etc/pillar-stage35 CRM_ENV=staging
CRM_DOMAIN=$(python3 -c 'import json; print(json.load(open("/etc/pillar-stage35/host.json"))["domain"])')
STAGE_CLIENT=$(python3 -c 'import json,ipaddress;print(ipaddress.ip_address(json.load(open("/etc/pillar-stage35/host.json"))["client"]))')
export CRM_DOMAIN STAGE_CLIENT CRM_ORIGIN="https://$CRM_DOMAIN"
export POSTGRES_PATH="$STAGE_DIR/postgres.json" MFA_PATH="$STAGE_DIR/mfa.key" KEY_PATH="$STAGE_DIR/backup.key"
export GOOGLE_PATH="$STAGE_DIR/google.json" BILLING_PATH="$STAGE_DIR/billing.json" EMAIL_PATH="$STAGE_DIR/email.json"
export VENDORS_PATH="$STAGE_DIR/vendors.json" INTEGRATIONS_PATH="$STAGE_DIR/integrations.json" CHANNELS_PATH="$STAGE_DIR/channels.json"
stack(){
 docker compose --env-file /dev/null -p pillar-stage35 -f compose.yaml -f compose.integrations.yaml -f compose.cloud.yaml -f compose.stage35.yaml "$@"
}
case "${1:-}" in
  check|init-empty|up|status|verify) ;;
  *) echo "Usage: sudo sh stage35.sh check|init-empty|up|status|verify [WORKSPACE_ID]"; exit 2 ;;
esac
stack config -q
case "$1" in
  status) stack ps; curl -fsS --max-time 10 "$CRM_ORIGIN/readyz"; exit ;;
  verify) stack run --rm --no-deps crm node vendor-check34.mjs "${2:?provide numeric workspace ID}"; exit ;;
esac
for file in postgres.json mfa.key backup.key google.json billing.json email.json vendors.json integrations.json channels.json; do
 chown 1000:1000 "$STAGE_DIR/$file"
 chmod 400 "$STAGE_DIR/$file"
done
stack build crm
stack run --rm --no-deps edge caddy validate --config /etc/caddy/Caddyfile
stack run --rm --no-deps crm npm run preflight
test "$1" != check || exit 0
stack up -d --wait --wait-timeout 120 db
if test "$1" = init-empty; then
 stack run --rm --no-deps crm node migrate.js --empty
 exit 0
fi
stack up -d --no-deps --force-recreate --wait --wait-timeout 180 crm
stack up -d --no-deps --force-recreate --wait edge
curl --retry 8 --retry-delay 5 --retry-all-errors --max-time 10 -fsS "$CRM_ORIGIN/readyz"
