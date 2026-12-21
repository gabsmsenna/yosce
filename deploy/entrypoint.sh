#!/bin/sh
set -eu

if [ -d /opt/java/openjdk/bin ]; then
    export PATH="/opt/java/openjdk/bin:${PATH}"
fi

if [ -z "${OSCE_DB_URL:-}" ] && [ -n "${PGHOST:-}" ] && [ -n "${PGDATABASE:-}" ]; then
    export OSCE_DB_URL="jdbc:postgresql://${PGHOST}:${PGPORT:-5432}/${PGDATABASE}"
fi
if [ -z "${OSCE_DB_MIGRATION_USER:-}" ] && [ -n "${PGUSER:-}" ]; then
    export OSCE_DB_MIGRATION_USER="${PGUSER}"
fi
if [ -z "${OSCE_DB_MIGRATION_PASSWORD:-}" ] && [ -n "${PGPASSWORD:-}" ]; then
    export OSCE_DB_MIGRATION_PASSWORD="${PGPASSWORD}"
fi

if [ "${1:-}" = "provision" ]; then
    shift
    exec java -jar /app/app.jar \
        --spring.profiles.active=preview,provision \
        --spring.main.web-application-type=none \
        --spring.flyway.enabled=false \
        "$@"
fi

if [ -z "${OSCE_DB_APP_PASSWORD:-}" ]; then
    echo "OSCE_DB_APP_PASSWORD is required." >&2
    exit 1
fi

if [ -n "${PGHOST:-}" ] && [ -n "${PGDATABASE:-}" ] && [ -n "${OSCE_DB_MIGRATION_USER:-}" ] && [ -n "${OSCE_DB_MIGRATION_PASSWORD:-}" ]; then
    PGPASSWORD="${OSCE_DB_MIGRATION_PASSWORD}" psql \
        -h "${PGHOST}" \
        -p "${PGPORT:-5432}" \
        -U "${OSCE_DB_MIGRATION_USER}" \
        -d "${PGDATABASE}" \
        -v ON_ERROR_STOP=1 <<'SQL'
\getenv runtime_password OSCE_DB_APP_PASSWORD
select 'create role easyosce_runtime nologin nosuperuser nobypassrls' where not exists
    (select from pg_roles where rolname = 'easyosce_runtime') \gexec
select format('alter role easyosce_runtime login nosuperuser nobypassrls password %L', :'runtime_password') \gexec
SQL
fi

exec java -jar /app/app.jar --spring.profiles.active=authenticated,preview "$@"
