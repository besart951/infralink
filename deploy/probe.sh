#!/usr/bin/env bash
# #92–#94, #96. Nur synthetische Daten. Startet eine isolierte Kopie ohne Host-Ports.
set -euo pipefail
cd "$(dirname "$0")/.."
unset COMPOSE_FILE COMPOSE_ENV_FILES
export COMPOSE_DISABLE_ENV_FILE=1
export APP_DOMAIN=app.ilqa.localhost API_DOMAIN=api.ilqa.localhost ACME_EMAIL=test@example.test
export SMTP_HOST=mail SMTP_PORT=1025 SMTP_USER="" SMTP_PASSWORD="" SMTP_FROM=infra@example.test
export ALERT_TO=ops@example.test MICROSOFT_CLIENT_ID="" MICROSOFT_CLIENT_SECRET="" MICROSOFT_TENANT_ID=""
export INFRALINK_VERSION="${1:?Lokalen Image-Tag angeben}"
project="ilprobe-$(openssl rand -hex 6)"
for key in POSTGRES_PASSWORD OWNER_DB_PASSWORD APP_DB_PASSWORD MAINTENANCE_DB_PASSWORD BETTER_AUTH_SECRET; do
  value=$(openssl rand -hex 32)
  export "$key=$value"
done
dc() {
  docker compose --project-name "$project" -f compose.prod.yaml \
    -f deploy/compose.monitor.yaml -f deploy/compose.probe.yaml "$@"
}
cleanup() {
  dc down --volumes --remove-orphans
}
trap cleanup EXIT

dc config --quiet
dc up -d --no-build --wait --wait-timeout 160 mail web maintenance
dc exec -T api node -e 'fetch("http://localhost:3000/ready").then(async r=>{ if(!r.ok||(await r.json()).status!=="ok")process.exit(1) })'

# Nur die beiden öffentlichen lokalen Zertifikate in den Prüfcontainer übernehmen.
runner() {
  dc run -T --rm --no-deps monitor "$@"
}
{
  dc exec -T web cat /data/caddy/pki/authorities/local/root.crt
  dc exec -T db cat /tmp/probe/cert.pem
} | runner sh -ec 'cat > /home/node/ca.pem'
probe() {
  runner node dist/monitor-cli.mjs probe
}
assert_mail() {
  runner node -e 'fetch("http://mail:8025/api/v1/messages").then(r=>r.json()).then(box=>{ if(box.total!==Number(process.argv[1])) throw Error("Falsche Zahl an Alarmen: "+box.total) })' "$1"
}
probe
assert_mail 0
dc stop api
probe
probe
assert_mail 1
dc start --wait api
probe
assert_mail 2
runner node dist/monitor-cli.mjs report "$(TZ=Europe/Zurich date +%Y-%m)"
echo "OK – Migration, HTTPS, Ausfall, genau ein Alarm und eine Entwarnung"
