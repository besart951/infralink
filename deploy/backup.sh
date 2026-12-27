#!/usr/bin/env bash
# Kapitel 7.2, #93. Kein temporärer Klartext-Dump. Die Probe läuft nur in einem frischen lokalen Cluster.
set -euo pipefail
umask 077
readonly archive=/infralink.dump
readonly selector=(--host infralink-db --tag infralink-pg18)
case "${1:-}:${RESTIC_REPOSITORY:-}" in
  verify-file:) [[ "${LOCAL_DRILL:-}" == "yes" && -r /source.dump && -n "${2:-}" ]] || exit 2 ;;
  *:s3:https://*) [[ "$1" != verify-file ]] || exit 2 ;;
  *:/repository) [[ "${LOCAL_DRILL:-}" == "yes" && "$1" != verify-file ]] || exit 2 ;;
  *) echo "HTTPS-Objektspeicher erforderlich" >&2; exit 2 ;;
esac

# Der lokale Socket ist das einzige Datenbankziel innerhalb der Probe.
verify() {
  local source=$1 target=$2 id saved digest from verified
  [[ -z "$target" || "$target" =~ ^[a-zA-Z0-9_.-]+:[0-9]{1,5}/infralink$ ]] || exit 2
  unset PGPASSWORD
  export PGDATA=/var/lib/postgresql/check PGHOST=/tmp PGUSER=postgres PGDATABASE=postgres
  initdb -D "$PGDATA" -U postgres --auth-local=trust --auth-host=reject --encoding=UTF8 >/dev/null
  pg_ctl -D "$PGDATA" -o "-c listen_addresses='' -c unix_socket_directories=/tmp" -w start -l /tmp/verify.log >/dev/null
  trap 'pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null' EXIT
  if [[ "$source" == file ]]; then
    id=$(sha256sum /source.dump | cut -d' ' -f1)
    saved=$(stat -c '%Y000' /source.dump)
  else
    snapshot=$(restic snapshots --json "${selector[@]}" --latest 1 --path "$archive")
    pair=$(psql -qXAt -v ON_ERROR_STOP=1 -v snapshots="$snapshot" <<'SQL'
SELECT item->>'id', floor(extract(epoch from (item->>'time')::timestamptz)*1000)::bigint
FROM jsonb_array_elements(:'snapshots'::jsonb) AS item
WHERE (item->>'time')::timestamptz BETWEEN now() - interval '24 hours' AND now()
ORDER BY (item->>'time')::timestamptz DESC LIMIT 1;
SQL
)
    IFS='|' read -r id saved <<< "$pair"
  fi
  [[ "$id" =~ ^[a-f0-9]{64}$ && "$saved" =~ ^[0-9]{13}$ ]] &&
    (( saved <= $(date +%s%3N) && saved > $(date +%s%3N) - 86400000 )) || { echo "Keine Sicherung der letzten 24 Stunden" >&2; exit 1; }
  psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE infralink LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS;
CREATE DATABASE infralink OWNER infralink;
REVOKE TEMPORARY ON DATABASE infralink FROM PUBLIC;
\connect infralink infralink
CREATE ROLE infralink_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE infralink_maintenance NOLOGIN NOSUPERUSER NOBYPASSRLS;
ALTER ROLE infralink_app SET idle_in_transaction_session_timeout='60s';
ALTER ROLE infralink_app SET statement_timeout='30s';
SQL
  export PGDATABASE=infralink
  if [[ "$source" == file ]]; then
    pg_restore --exit-on-error --single-transaction --dbname=infralink /source.dump
    [[ "$id" == "$(sha256sum /source.dump | cut -d' ' -f1)" ]] || exit 1
  else
    restic dump "$id" "$archive" | pg_restore --exit-on-error --single-transaction --dbname=infralink
  fi
  # Der Eigentümer darf alles sehen. Die Anwendungsrolle darf ohne Mandantenkontext nichts sehen.
  psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
-- Bei einer Sicherung vor dem Update muss das vorherige Schema vollständig sein.
DO $$
DECLARE
  journal jsonb := pg_read_file('/opt/infralink/schema/_journal.json')::jsonb->'entries';
  version integer;
  tables jsonb;
BEGIN
  SELECT (entry->>'idx')::integer INTO version
    FROM jsonb_array_elements(journal) AS entry
   WHERE (entry->>'when')::bigint = (SELECT max(created_at) FROM drizzle.__drizzle_migrations);
  IF version IS NULL OR version < 1 OR
     (SELECT array_agg(created_at ORDER BY created_at) FROM drizzle.__drizzle_migrations)
     IS DISTINCT FROM
     (SELECT array_agg((entry->>'when')::bigint ORDER BY (entry->>'idx')::integer)
        FROM jsonb_array_elements(journal) AS entry WHERE (entry->>'idx')::integer <= version) THEN
    RAISE EXCEPTION 'Unbekannter oder lückenhafter Migrationsstand';
  END IF;
  tables := pg_read_file('/opt/infralink/schema/' || lpad(version::text, 4, '0') || '_snapshot.json')::jsonb->'tables';
  -- outbox_state wird direkt in der SQL-Migration 0001 angelegt.
  tables := tables || '{"public.outbox_state":{"name":"outbox_state","columns":{"singleton":{},"pruned_through":{}},"isRLSEnabled":true}}'::jsonb;
  IF EXISTS (
    SELECT FROM jsonb_each(tables) t
    LEFT JOIN pg_class c ON c.relnamespace='public'::regnamespace AND c.relname=t.value->>'name'
    WHERE c.oid IS NULL OR c.relkind <> 'r' OR NOT has_table_privilege('infralink_app', c.oid, 'SELECT')
       OR ((t.value->>'isRLSEnabled')::boolean AND (NOT c.relrowsecurity
         OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=c.oid)))
       OR NOT ARRAY(SELECT jsonb_object_keys(t.value->'columns')) <@
           ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)
  ) THEN
    RAISE EXCEPTION 'Schema unvollständig oder RLS fehlerhaft';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tableowner <> 'infralink') THEN
    RAISE EXCEPTION 'Schema oder Eigentümer fehlerhaft';
  END IF;
END $$;
SQL
  # Die Migration muss beide Anmeldungen mit der Eigentümerrolle aktivieren können.
  # Die zufälligen Prüfpasswörter gelten nur bis zum Ende dieses lokalen Clusters.
  psql -Xq -v ON_ERROR_STOP=1 -U infralink <<'SQL'
SELECT gen_random_uuid() AS application, gen_random_uuid() AS maintenance \gset
ALTER ROLE infralink_app LOGIN PASSWORD :'application';
ALTER ROLE infralink_maintenance LOGIN PASSWORD :'maintenance';
SQL
  psql -Xq -v ON_ERROR_STOP=1 -U infralink_maintenance <<'SQL'
DO $$
BEGIN
  IF NOT has_function_privilege('public.prune_domain_events(interval)', 'EXECUTE')
     OR has_table_privilege('public.tenant', 'SELECT') THEN
    RAISE EXCEPTION 'Wartungsrechte fehlerhaft';
  END IF;
END $$;
SQL
  psql -Xq -v ON_ERROR_STOP=1 -U infralink_app <<'SQL'
DO $$
BEGIN
  IF current_setting('statement_timeout')::interval <> interval '30 seconds'
     OR current_setting('idle_in_transaction_session_timeout')::interval <> interval '60 seconds'
     OR has_database_privilege(current_database(), 'TEMP') THEN
    RAISE EXCEPTION 'Laufzeitgrenzen oder temporäre Rechte fehlerhaft';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tenant) OR EXISTS (SELECT 1 FROM public.bacnet_object) THEN
    RAISE EXCEPTION 'Daten ohne Mandant sichtbar';
  END IF;
END $$;
SQL
  if [[ "$source" == restic && "${LOCAL_DRILL:-}" == "yes" ]]; then
    [[ $(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from tenant where name='Wiederherstellungsprobe'") == 1 ]]
  fi
  if (( SECONDS >= 28800 )); then echo "Wiederherstellung dauert mindestens acht Stunden" >&2; exit 1; fi
  echo "OK – Wiederherstellung geprüft. Dauer ${SECONDS}s, Snapshot ${id:0:12}" >&2
  if [[ -n "$target" ]]; then
    # T-31. Nur die Rücksicherung liefert den Datenstand, den das Ziel vor dem Schreiben belegen muss.
    digest=$(PGOPTIONS='-c timezone=UTC -c datestyle=ISO,MDY' psql -XqAt -v ON_ERROR_STOP=1 -f /opt/infralink/migration-proof.sql)
    from=$(psql -XqAt -v ON_ERROR_STOP=1 -c "select lpad((count(*)-1)::text,4,'0') from drizzle.__drizzle_migrations")
    verified=$(date +%s%3N)
    [[ "$digest" =~ ^[a-f0-9]{64}$ && "$from" =~ ^[0-9]{4}$ ]] || exit 1
    printf '{"target":"%s","from":"%s","snapshot":"%s","savedAt":%s,"verifiedAt":%s,"digest":"%s"}\n' \
      "$target" "$from" "$id" "$saved" "$verified" "$digest"
  fi
}

# restic übernimmt den Exitcode von pg_dump. Kein scheinbar gültiger Snapshot bei abgebrochenem Dump.
save() {
  restic backup "$@" "${selector[@]}" --stdin-filename infralink.dump --stdin-from-command -- \
    pg_dump --no-password --format=custom --compress=0 --lock-wait-timeout=60s
}

case "${1:-}" in
  init) restic init ;;
  save) save ;;
  save-id)
    # Unabhängiger Sicherungsbezug für die anschliessende Rücksicherung.
    snapshot=$(save --json | sed -nE 's/.*"snapshot_id":[[:space:]]*"([0-9a-f]{64})".*/\1/p')
    [[ "$snapshot" =~ ^[0-9a-f]{64}$ ]] || exit 1
    printf '%s\n' "$snapshot"
    ;;
  verify) verify restic "${2:-}" ;;
  verify-file) verify file "$2" ;;
  list) restic snapshots "${selector[@]}" ;;
  # Ausschliesslich für die bewusste Wiederherstellung in einen anderen, leeren Cluster.
  stream)
    [[ ! -t 1 && "${2:-}" =~ ^[a-f0-9]{64}$ ]] || exit 2
    restic dump "$2" "$archive"
    ;;
  *) echo "Erwartet wird init, save, verify, verify-file, list oder stream mit Snapshot-ID" >&2; exit 2 ;;
esac
