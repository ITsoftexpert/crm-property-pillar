#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
base="$PWD/.private/stage34"
bin="${PGBIN:-$PWD/../oe-lab/node_modules/@embedded-postgres/darwin-arm64/native/bin}"
test -x "$bin/pg_ctl" || { echo "Set PGBIN to PostgreSQL binaries"; exit 2; }
mkdir -p "$base"
export LC_ALL=C
if ! test -s "$base/db/PG_VERSION"; then
 "$bin/initdb" -D "$base/db" -U stage_owner --encoding=UTF8 --no-locale --auth-local=trust --auth-host=reject >"$base/init.log"
fi
if ! "$bin/pg_ctl" -D "$base/db" status >/dev/null; then
 "$bin/pg_ctl" -D "$base/db" -l "$base/pg.log" -o "-k '$base' -p 57434 -c listen_addresses=''" -w start
fi
if ! openssl x509 -in "$base/local.crt" -checkend 3600 -noout >/dev/null 2>&1; then
 openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout "$base/local.key" -out "$base/local.crt" 2>"$base/tls.log"
fi
export PILLAR_AI=off
unset PILLAR_PG_TEST
case "${1:-check}" in
  check) exec node stage34.mjs ;;
  serve) exec node stage-local34.mjs ;;
  *) echo "Expected check or serve"; exit 2 ;;
esac
