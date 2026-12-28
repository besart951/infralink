#!/usr/bin/env bash
# #92–#94, #96. Nur synthetische Daten. Startet eine isolierte Kopie ohne Host-Ports.
set -euo pipefail
cd "$(dirname "$0")/.."
unset COMPOSE_FILE COMPOSE_ENV_FILES
export COMPOSE_DISABLE_ENV_FILE=1
export APP_DOMAIN=app.ilqa.localhost API_DOMAIN=api.ilqa.localhost ACME_EMAIL=test@example.test
export SMTP_HOST=mail SMTP_PORT=1025 SMTP_USER="" SMTP_PASSWORD="" SMTP_FROM=infra@example.test
export ALERT_TO=ops@example.test MICROSOFT_CLIENT_ID="" MICROSOFT_CLIENT_SECRET="" MICROSOFT_TENANT_ID=""
export RESTIC_REPOSITORY=/repository PROBE_VOLUME=db-data
export AWS_ACCESS_KEY_ID="" AWS_SECRET_ACCESS_KEY="" AWS_DEFAULT_REGION=""
export INFRALINK_VERSION="${1:?Lokalen Image-Tag angeben}"
project="ilprobe-$(openssl rand -hex 6)"
for key in POSTGRES_PASSWORD OWNER_DB_PASSWORD APP_DB_PASSWORD MAINTENANCE_DB_PASSWORD BETTER_AUTH_SECRET RESTIC_PASSWORD; do
  value=$(openssl rand -hex 32)
  export "$key=$value"
done
dc() {
  docker compose --project-name "$project" -f compose.prod.yaml \
    -f deploy/compose.monitor.yaml -f deploy/compose.backup.yaml -f deploy/compose.probe.yaml "$@"
}
cleanup() {
  dc --profile backup down --volumes --remove-orphans
}
trap cleanup EXIT

source deploy/release-lib.sh
outside_business_hours 1 06
outside_business_hours 5 19
outside_business_hours 6 10
if outside_business_hours 1 07 || outside_business_hours 5 18 || outside_business_hours 0 00; then
  echo "Wartungsfenster falsch erkannt" >&2; exit 1
fi
# Für die isolierte Probe einen Sonntag als Uhrzeit vorgeben.
require_window() { outside_business_hours 7 20; }
dc config --quiet
dc up -d --no-build --wait --wait-timeout 160 mail web maintenance
dc exec -T api node -e 'fetch("http://localhost:3000/ready").then(async r=>{ if(!r.ok||(await r.json()).status!=="ok")process.exit(1) })'

# FA-103. Die lokale Entwicklungsanmeldung ist im Produktionsmodus weder registriert noch dokumentiert.
dc exec -T api node -e '
  fetch("http://localhost:3000/openapi.json").then(async response=>{
    if(!response.ok || Object.hasOwn((await response.json()).paths, "/dev/auth/sign-in")) process.exit(1)
  })'
echo "OK – Keine lokale Anmelderoute in der Produktions-API"

# #93. Unterbruch des Dumps und falsches Repository-Passwort dürfen nie als Erfolg gelten.
backup() {
  dc run -T --rm --no-deps backup "$@"
}
dc exec -T db psql -qX -U infralink -d infralink -v ON_ERROR_STOP=1 \
  -c "INSERT INTO tenant (name, naming_scheme) VALUES ('Wiederherstellungsprobe', '{}')"
backup init
if dc run -T --rm --no-deps -e PGDATABASE=nicht_vorhanden backup save >/dev/null 2>&1; then
  echo "Fehlerhafter Dump wurde akzeptiert" >&2; exit 1
fi
snapshot=$(backup save-id)
if dc run -T --rm --no-deps -e RESTIC_PASSWORD=falsches-testpasswort backup list >/dev/null 2>&1; then
  echo "Falsches Repository-Passwort wurde akzeptiert" >&2; exit 1
fi
# Das gebaute Release gibt den Sollstand vor, unabhängig vom zu prüfenden Datenbankziel.
from=$(dc exec -T api node -e 'process.stdout.write(require("./drizzle/meta/_journal.json").entries.at(-1).tag.split("_")[0])')
[[ "$from" =~ ^[0-9]{4}$ ]]
# T-31. Fehlbedienung muss vor dem Stopp des laufenden Dienstes auffallen.
if update_stack 9999; then
  echo "Falscher Ausgangsstand wurde akzeptiert" >&2; exit 1
fi
dc exec -T api node -e 'fetch("http://127.0.0.1:3000/ready").then(r=>{ if(!r.ok)process.exit(1) })'
migration=(node dist/migrate-cli.mjs --target db:5432/infralink --from "$from")
if dc run -T --rm --no-deps migrate "${migration[@]}"; then
  echo "Migration ohne Sicherung wurde akzeptiert" >&2; exit 1
fi
proof=$(backup verify db:5432/infralink)
dc exec -T db psql -Xq -U infralink -d infralink -v ON_ERROR_STOP=1 \
  -c "INSERT INTO tenant (name, naming_scheme) VALUES ('Änderung nach Sicherung', '{}')"
if printf '%s\n' "$proof" | dc run -T --rm --no-deps migrate "${migration[@]}" --proof - --snapshot "$snapshot"; then
  echo "Geänderter Datenstand wurde akzeptiert" >&2; exit 1
fi
echo "OK – Falscher Ausgangsstand, fehlender Nachweis und überholte Sicherung abgewiesen"
update_stack "$from"
[[ $(dc exec -T db psql -XAt -U infralink -d infralink -c "select count(*) from tenant where name='Wiederherstellungsprobe'") == 1 ]]
echo "OK – Wiederholte Migration erhielt den Testdatensatz"

# Ein vollständiges Journal alleine belegt noch kein intaktes Schema.
dc exec -T db psql -Xq -U infralink -d infralink -v ON_ERROR_STOP=1 \
  -c 'ALTER TABLE b5_reference RENAME TO missing_reference'
backup save
if result=$(backup verify 2>&1) || [[ "$result" != *"Schema unvollständig"* ]]; then
  echo "Unvollständiges Schema wurde nicht erkannt" >&2; exit 1
fi
dc exec -T db psql -Xq -U infralink -d infralink -v ON_ERROR_STOP=1 \
  -c 'ALTER TABLE missing_reference RENAME TO b5_reference'
echo "OK – Fehlende Referenztabelle erkannt"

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
restart_stopped api
probe
assert_mail 2
# Erholt sich die API vor dem SMTP-Server, bleiben Alarm und Entwarnung in dieser Reihenfolge fällig.
dc stop api
if dc run -T --rm --no-deps -e SMTP_PORT=1 monitor node dist/monitor-cli.mjs probe; then
  echo "SMTP-Ausfall wurde übersehen" >&2; exit 1
fi
assert_mail 2
restart_stopped api
probe
assert_mail 4
probe
assert_mail 4
echo "OK – Alarm und Entwarnung nach SMTP-Ausfall nachgeholt"
runner node dist/monitor-cli.mjs report "$(TZ=Europe/Zurich date +%Y-%m)"
echo "OK – Migration, HTTPS, Ausfall, genau ein Alarm und eine Entwarnung"

source deploy/recovery-probe.sh
