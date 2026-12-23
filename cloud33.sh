#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "${1:-}" in check|init-empty|up|status) ;; *) echo "Usage: sh cloud33.sh check|init-empty|up|status"; exit 2;; esac
case "${CRM_DOMAIN:?export CRM_DOMAIN}" in *[!a-z0-9.-]*|.*|*.) echo "Invalid hostname"; exit 2;; esac
test "${CRM_ORIGIN:?export CRM_ORIGIN}" = "https://$CRM_DOMAIN" || { echo "Domain and origin differ"; exit 2; }
case "${CRM_ENV:-production}" in
  staging) project=pillar-staging ;;
  production) project=pillar ;;
  *) echo "Unknown CRM_ENV"; exit 2 ;;
esac
stack() {
  docker compose -p "$project" -f compose.yaml -f compose.integrations.yaml -f compose.cloud.yaml "$@"
}
stack config -q
if [ "$1" = status ]; then
  stack ps
  curl --fail --silent --show-error --max-time 10 "$CRM_ORIGIN/readyz"
  exit
fi
stack build crm
stack run --rm --no-deps edge caddy validate --config /etc/caddy/Caddyfile
stack run --rm --no-deps crm npm run preflight
case "$1" in
  init-empty) stack run --rm --no-deps crm node migrate.js --empty ;;
  up) stack up -d --wait --wait-timeout 180
      curl --retry 8 --retry-delay 5 --retry-all-errors --max-time 10 -fsS "$CRM_ORIGIN/readyz" ;;
esac
