#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -f .private/backup.key ]]; then export CRM_BACKUP_KEY_FILE="$PWD/.private/backup.key"; fi
if [[ -f .private/postgres.json && -d .private/pg19 ]]; then
  ctl="${CRM_PG_CTL:-$PWD/../oe-lab/node_modules/@embedded-postgres/darwin-arm64/native/bin/pg_ctl}"
  if [[ -x "$ctl" ]] && ! "$ctl" -D "$PWD/.private/pg19" status >/dev/null; then
    "$ctl" -D "$PWD/.private/pg19" -o "-k '$PWD/.private/pg19' -p 57419 -c listen_addresses=''" -l "$PWD/.private/pg19.log" -w start
  fi
fi
exec node server.js
