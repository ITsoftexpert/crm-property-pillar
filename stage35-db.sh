#!/bin/sh
# Sourced by the official Postgres entrypoint on initial database creation.
(
  set -eu
  role_password="$(cat /run/secrets/dbapp)"
  case "$role_password" in ''|*[!a-f0-9]*) exit 1;; esac
  psql -v ON_ERROR_STOP=1 --username postgres --dbname pillar_test <<SQL
CREATE ROLE pillar_stage LOGIN PASSWORD '$role_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT, CREATE ON DATABASE pillar_test TO pillar_stage;
SQL
)
