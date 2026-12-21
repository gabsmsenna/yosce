#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
unset PYTHONOPTIMIZE

run_dir=$(mktemp -d)
export COMPOSE_PROJECT_NAME="easy-osce-test-$(openssl rand -hex 6)"
api_pid=
web_pid=
database_started=

stop_api() {
    if [[ -n $api_pid ]]; then
        kill "$api_pid" 2>/dev/null || true
        wait "$api_pid" 2>/dev/null || true
        api_pid=
    fi
}

cleanup() {
    local result=$?
    trap - EXIT
    if [[ $result != 0 ]]; then
        for log in "$run_dir"/*.log; do
            if [[ -f $log ]]; then
                printf '\n%s\n' "${log##*/}" >&2
                tail -n 60 "$log" >&2
            fi
        done
    fi
    if [[ -n $web_pid ]]; then
        kill "$web_pid" 2>/dev/null || true
        wait "$web_pid" 2>/dev/null || true
    fi
    stop_api
    if [[ -n $database_started ]]; then
        docker compose --project-name "$COMPOSE_PROJECT_NAME" down --volumes || result=1
    fi
    rm -rf "$run_dir"
    exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_for() {
    local pid=$1 url=$2
    shift 2
    for ((i = 0; i < 120; i++)); do
        kill -0 "$pid" 2>/dev/null || break
        if curl --fail --silent --max-time 2 "$@" "$url" >/dev/null 2>&1; then
            return
        fi
        sleep 0.5
    done
    printf 'Serviço indisponível em %s\n' "$url" >&2
    return 1
}

mvn -B -f backend/pom.xml -Pcoverage clean package
test -s backend/target/jacoco.exec
coverage_agent="-javaagent:$PWD/backend/target/dependency/jacocoagent.jar=destfile=$PWD/backend/target/jacoco.exec,includes=br.com.easyosce.*,append=true"
export OSCE_COVERAGE_DATA="$run_dir/coverage"
mkdir "$OSCE_COVERAGE_DATA"
npm --prefix frontend ci --no-audit --no-fund
npm --prefix frontend test
OSCE_COVERAGE_DATA= npm --prefix frontend run build
npm --prefix frontend run build -- --mode authenticated --outDir "$run_dir/web"

read -r api_port web_port < <(python3 - <<'PYTHON'
from socket import socket

with socket() as api, socket() as web:
    api.bind(("127.0.0.1", 0))
    web.bind(("127.0.0.1", 0))
    print(api.getsockname()[1], web.getsockname()[1])
PYTHON
)

database_started=1
OSCE_DB_PORT=0 docker compose up -d --wait
db_address=$(docker compose port postgres 5432)
export OSCE_DB_PORT="${db_address##*:}"
export OSCE_DEMO_API="http://127.0.0.1:$api_port"
export OSCE_WEB_ORIGIN="https://localhost:$web_port"
export OSCE_TLS_KEY="$run_dir/localhost.key"
export OSCE_TLS_CERT="$run_dir/localhost.crt"
export VITE_API_TARGET="$OSCE_DEMO_API"
export OSCE_FIXTURE_PASSWORD=osce-avaliacao-demo
export OSCE_CROSS_INSTITUTION_FIXTURES=true
export OSCE_JWT_KEY OSCE_DB_APP_PASSWORD OSCE_TEST_TLS_SPKI
OSCE_JWT_KEY=$(openssl rand -base64 32)
OSCE_DB_APP_PASSWORD=$(openssl rand -hex 24)

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
    -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
    -keyout "$OSCE_TLS_KEY" -out "$OSCE_TLS_CERT" 2>"$run_dir/openssl.log"
OSCE_TEST_TLS_SPKI=$(openssl x509 -in "$OSCE_TLS_CERT" -pubkey -noout |
    openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)

api_jar=backend/target/easy-osce-0.1.0-SNAPSHOT.jar
java_cmd="${JAVA_HOME:+$JAVA_HOME/bin/}java"
"$java_cmd" "$coverage_agent" -jar "$api_jar" --spring.profiles.active=demo --server.port="$api_port" >"$run_dir/demo.log" 2>&1 &
api_pid=$!
wait_for "$api_pid" "$OSCE_DEMO_API/api/v1/stations" -H 'X-OSCE-Demo: 1'
python3 scripts/smoke-demo.py
stop_api

docker compose exec -T -e OSCE_DB_APP_PASSWORD postgres psql -U easyosce -d easyosce -v ON_ERROR_STOP=1 <<'SQL'
\getenv runtime_password OSCE_DB_APP_PASSWORD
select format('alter role easyosce_runtime login nosuperuser nobypassrls password %L', :'runtime_password') \gexec
SQL

"$java_cmd" "$coverage_agent" -jar "$api_jar" --spring.profiles.active=authenticated --server.port="$api_port" >"$run_dir/authenticated.log" 2>&1 &
api_pid=$!
# O endpoint protegido retorna 401 quando a API está pronta.
wait_for "$api_pid" "$OSCE_DEMO_API/api/v1/institutions" --no-fail

(
    cd frontend
    exec node node_modules/vite/bin/vite.js preview --mode authenticated --port "$web_port" --outDir "$run_dir/web"
) >"$run_dir/web.log" 2>&1 &
web_pid=$!
wait_for "$web_pid" "$OSCE_WEB_ORIGIN/" --cacert "$OSCE_TLS_CERT"

for scenario in authenticated management cohorts results reports; do
    python3 "scripts/smoke-$scenario.py"
done
npm --prefix frontend run test:e2e
stop_api
mvn -B -f backend/pom.xml -Pcoverage jacoco:report
node frontend/coverage/report.mjs
printf '\nRelatórios de cobertura em .local/coverage/backend e .local/coverage/frontend.\n'
