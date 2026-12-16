#!/usr/bin/env bash
# Rebuilds the test DB and runs all database test suites.
set -euo pipefail
cd "$(dirname "$0")/.."
./tests/reset_db.sh
for t in tenant_isolation_test billing_test ai_test manager_test base_fields_test storage_test session_context_test indexes_rls_test scope_audit_test whatsapp_credentials_test whatsapp_inbound_test whatsapp_inbox_test whatsapp_addon_test; do
  echo "== $t"
  psql -h ${PGHOST:-/tmp/pg} -p ${PGPORT:-5433} -U postgres -d crm_test -f tests/$t.sql 2>&1 | grep -E "pass:|FAIL|ERROR|PASSED"
done
