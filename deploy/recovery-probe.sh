# T-37. Ausschliesslich aus probe.sh aufrufen. Die ursprüngliche DB bleibt auf ihrem eigenen Volume.
[[ "${BASH_SOURCE[0]}" != "$0" && "$project" =~ ^ilprobe-[a-f0-9]{12}$ &&
   "$RESTIC_REPOSITORY" == /repository && "$PROBE_VOLUME" == db-data &&
   "$APP_DOMAIN" == app.ilqa.localhost && "$API_DOMAIN" == api.ilqa.localhost ]] || exit 2

sql() { dc exec -T db psql -XqAt -U infralink -d infralink -v ON_ERROR_STOP=1 "$@"; }
controller=$(sql <<'SQL'
BEGIN;
INSERT INTO tenant(name,naming_scheme)
VALUES ('Wiederanlauf T-37','{"separator":"_","segments":["iws","buildingGroup","plant","gaDevice","deviceTag","object"]}') RETURNING id AS tenant \gset
INSERT INTO company(tenant_id,name,type) VALUES (:'tenant','MTE T-37','owner') RETURNING id AS owner \gset
INSERT INTO company(tenant_id,name,type) VALUES (:'tenant','Planung T-37','planner') RETURNING id AS planner \gset
INSERT INTO auth_user(name,email,email_verified) VALUES ('Test MTE','owner-37@example.test',true) RETURNING id AS editor \gset
INSERT INTO auth_user(name,email,email_verified) VALUES ('Test Lesezugriff','reader-37@example.test',true) RETURNING id AS reader \gset
INSERT INTO tenant_member(tenant_id,user_id,company_id,display_name,is_admin) VALUES
  (:'tenant',:'editor',:'owner','Test MTE',true),(:'tenant',:'reader',:'planner','Test Lesezugriff',false);
INSERT INTO project(tenant_id,name,start_date,end_date) VALUES (:'tenant','Wiederanlauf',current_date-1,current_date+10) RETURNING id AS project \gset
INSERT INTO project_member(tenant_id,project_id,user_id,access) VALUES (:'tenant',:'project',:'reader','read-only');
INSERT INTO building_group(tenant_id,number,name) VALUES (:'tenant',228,'Probe') RETURNING id AS bg \gset
INSERT INTO control_cabinet(tenant_id,building_group_id,first_plant,name)
VALUES (:'tenant',:'bg',1111,'Probe') RETURNING id AS cabinet \gset
INSERT INTO project_control_cabinet(tenant_id,project_id,control_cabinet_id) VALUES (:'tenant',:'project',:'cabinet');
INSERT INTO sps_controller(tenant_id,control_cabinet_id,letter,device_instance,status)
VALUES (:'tenant',:'cabinet','A',1500228,'released-phase-3') RETURNING id AS controller \gset
INSERT INTO controller_revision(tenant_id,controller_id,number,name,status,created_by,snapshot)
VALUES (:'tenant',:'controller',0,'Rev. A Probe','released-phase-3',:'editor',
  '{"objects":[{"id":"de07bc39-1add-4ac7-a072-fda065d2e7b5","fieldDevice":"B015_228_2111_AAA_R03Tem01","type":"AI","address":1,
     "objectName":"B015_228_2111_AAA_R03Tem01_AI01","description":"Wiederanlauf","stateText":null,
     "notificationClass":null,"alarmDefinition":null,"refObject":null,"hwPoints":{"AI":1},
     "gmsVisible":true,"bmk":null,"unit":"°C","remark":null,"size":null,"instanceNumber":27,"responsibility":"P"}]}');
COMMIT;
SELECT :'controller';
SQL
)
[[ "$controller" =~ ^[a-f0-9-]{36}$ ]]

check_app() {
  runner node --input-type=module - "$controller" "$1" < deploy/recovery-probe.mjs
}
check_activity() {
  local activity
  activity=$(sql -c "SELECT (SELECT count(*) FROM auth_session WHERE expires_at > now()),
                            (SELECT count(*) FROM export_job WHERE status IN ('queued','running'))")
  [[ "$activity" == "$1|0" ]] || { echo "Unerwartete aktive Sitzungen oder offene Exporte" >&2; exit 1; }
}
before=$(check_app before)
[[ "$before" =~ ^[a-f0-9]{64}$ ]]
check_activity 2
id=$(backup save-id)
[[ "$id" =~ ^[a-f0-9]{64}$ ]]
check_app lost
check_activity 3

# RTO beginnt vor dem Ausfall. Bis zur letzten Bedienprüfung gibt es keinen erfolgreichen Wiederanlauf.
outage=$(date +%s%3N)
dc stop web api maintenance db
running=$(dc ps --status running -q web api maintenance db)
[[ -z "$running" ]]
proof=$(backup verify db:5432/infralink)
[[ "$proof" == *"\"snapshot\":\"$id\""* && "$proof" =~ \"savedAt\":([0-9]{13}) ]]
saved=${BASH_REMATCH[1]}
loss=$((outage - saved))
(( loss >= 0 && loss <= 86400000 )) || { echo "T-37 · Sicherungsalter unzulässig" >&2; exit 1; }

# Compose ersetzt nur den gestoppten Container. Der alte Datenträger bleibt bis zum Ende der Probe erhalten.
export PROBE_VOLUME=recovery-data
dc up -d --no-deps --no-build --wait --wait-timeout 160 db
[[ "$(sql -c "SELECT to_regclass('public.tenant') IS NULL AND to_regnamespace('drizzle') IS NULL")" == t ]]
sql < deploy/recovery-roles.sql
backup stream "$id" | dc exec -T db pg_restore --exit-on-error --single-transaction -U postgres -d infralink
printf '%s\n' "$proof" | dc run -T --rm --no-deps migrate "${migration[@]}" --proof - --snapshot "$id"
check_activity 2
echo "OK – T-37 Zwei Sitzungen aus der Sicherung, keine offenen Exportaufträge"
restart_stopped api maintenance
restart_stopped web
probe
after=$(check_app restored)
[[ "$before" == "$after" ]] || { echo "Geänderte Revision oder anderer CSV-Export" >&2; exit 1; }
ready=$(date +%s%3N)
duration=$((ready - outage))
(( duration > 0 && duration <= 28800000 )) || { echo "T-37 · Zeit bis zur Wiederaufnahme unzulässig" >&2; exit 1; }
echo "OK – T-37 Gesamtausfall · Sicherung $saved, Ausfall $outage, wieder benutzbar $ready (Unix-ms)"
echo "OK – T-37 Datenverlustfenster ${loss} ms, Gesamtdauer ${duration} ms. Ein Kommentar verloren (T-37 nach der Sicherung)."
echo "OK – T-37 Zwei neue Anmeldungen, Leserechte und Schreibrechte bestätigt. Revision und Export unverändert: $after"
