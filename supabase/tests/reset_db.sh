#!/usr/bin/env bash
# Rebuild the throwaway test database from scratch: stub + every migration.
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql -h ${PGHOST:-/tmp/pg} -p ${PGPORT:-5433} -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "DROP DATABASE IF EXISTS crm_test" -c "CREATE DATABASE crm_test" >/dev/null
$P -d crm_test -f tests/supabase_stub.sql >/dev/null 2>&1
for f in $(ls migrations/*.sql | sort); do
  $P -d crm_test -f "$f" >/dev/null 2>/tmp/mig_err || { echo "FAILED: $f"; cat /tmp/mig_err; exit 1; }
done
echo "OK: $(ls migrations/*.sql | wc -l) migrations applied"
