#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local

if [[ ! -f .local/auth.env ]]; then
    {
        printf 'export OSCE_JWT_KEY=%s\n' "$(openssl rand -base64 32)"
        printf 'export OSCE_DB_APP_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    } > .local/auth.env
fi
# shellcheck disable=SC1091
source .local/auth.env
export OSCE_FIXTURE_PASSWORD="${OSCE_FIXTURE_PASSWORD:-osce-avaliacao-demo}"

if [[ ! -f .local/localhost.key || ! -f .local/localhost.crt ]]; then
    openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=localhost \
        -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
        -keyout .local/localhost.key -out .local/localhost.crt
fi

docker compose up -d --wait
docker compose exec -T -e OSCE_DB_APP_PASSWORD postgres psql -U easyosce -d easyosce -v ON_ERROR_STOP=1 <<'SQL'
\getenv runtime_password OSCE_DB_APP_PASSWORD
select 'create role easyosce_runtime nologin' where not exists
    (select from pg_roles where rolname = 'easyosce_runtime') \gexec
select format('alter role easyosce_runtime login nosuperuser nobypassrls password %L', :'runtime_password') \gexec
SQL

exec mvn -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=authenticated
