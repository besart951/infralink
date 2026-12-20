#!/usr/bin/env bash
# Kapitel 7.2, #93. Kein temporärer Klartext-Dump. Die Probe läuft nur in einem frischen lokalen Cluster.
set -euo pipefail
umask 077
readonly archive=/infralink.dump
readonly selector=(--host infralink-db --tag infralink-pg18)
case "${RESTIC_REPOSITORY:?}" in
  s3:https://*) ;;
  /repository) [[ "${LOCAL_DRILL:-}" == "yes" ]] || exit 2 ;;
  *) echo "HTTPS-Objektspeicher erforderlich" >&2; exit 2 ;;
esac

# Der lokale Socket ist das einzige Datenbankziel innerhalb der Probe.
verify() {
  unset PGPASSWORD
  export PGDATA=/var/lib/postgresql/check PGHOST=/tmp PGUSER=postgres PGDATABASE=postgres
  initdb -D "$PGDATA" -U postgres --auth-local=trust --auth-host=reject --encoding=UTF8 >/dev/null
  pg_ctl -D "$PGDATA" -o "-c listen_addresses='' -c unix_socket_directories=/tmp" -w start -l /tmp/verify.log >/dev/null
  trap 'pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null' EXIT
  snapshot=$(restic snapshots --json "${selector[@]}" --latest 1 --path "$archive")
  id=$(psql -qXAt -v ON_ERROR_STOP=1 -v snapshots="$snapshot" <<'SQL'
SELECT item->>'id' FROM jsonb_array_elements(:'snapshots'::jsonb) AS item
WHERE (item->>'time')::timestamptz BETWEEN now() - interval '24 hours' AND now()
ORDER BY (item->>'time')::timestamptz DESC LIMIT 1;
SQL
)
  [[ "$id" =~ ^[a-f0-9]{64}$ ]] || { echo "Keine Sicherung der letzten 24 Stunden" >&2; exit 1; }
  psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE infralink LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS;
CREATE ROLE infralink_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE infralink_maintenance NOLOGIN NOSUPERUSER NOBYPASSRLS;
ALTER ROLE infralink_app SET idle_in_transaction_session_timeout='60s';
ALTER ROLE infralink_app SET statement_timeout='30s';
CREATE DATABASE infralink OWNER infralink;
REVOKE TEMPORARY ON DATABASE infralink FROM PUBLIC;
SQL
  export PGDATABASE=infralink
  restic dump "$id" "$archive" | pg_restore --exit-on-error --single-transaction --dbname=infralink
  # Der Eigentümer darf alles sehen. Die Anwendungsrolle darf ohne Mandantenkontext nichts sehen.
  psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.tenant'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.bacnet_object'::regclass)
     OR EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tableowner <> 'infralink') THEN
    RAISE EXCEPTION 'Schema, Eigentümer oder RLS fehlerhaft';
  END IF;
END $$;
SET ROLE infralink_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tenant) OR EXISTS (SELECT 1 FROM public.bacnet_object) THEN
    RAISE EXCEPTION 'Daten ohne Mandant sichtbar';
  END IF;
END $$;
SQL
  if [[ "${LOCAL_DRILL:-}" == "yes" ]]; then
    [[ $(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from tenant where name='Wiederherstellungsprobe'") == 1 ]]
  fi
  if (( SECONDS >= 28800 )); then echo "Wiederherstellung dauert mindestens acht Stunden" >&2; exit 1; fi
  echo "OK – Wiederherstellung geprüft. Dauer ${SECONDS}s, Snapshot ${id:0:12}"
}

case "${1:-}" in
  init) restic init ;;
  save)
    # restic übernimmt den Exitcode von pg_dump. Kein scheinbar gültiger Snapshot bei abgebrochenem Dump.
    restic backup "${selector[@]}" --stdin-filename infralink.dump --stdin-from-command -- \
      pg_dump --no-password --format=custom --compress=0 --lock-wait-timeout=60s
    ;;
  verify) verify ;;
  list) restic snapshots "${selector[@]}" ;;
  # Ausschliesslich für die bewusste Wiederherstellung in einen anderen, leeren Cluster.
  stream)
    [[ ! -t 1 && "${2:-}" =~ ^[a-f0-9]{64}$ ]] || exit 2
    restic dump "$2" "$archive"
    ;;
  *) echo "Erwartet wird init, save, verify, list oder stream mit Snapshot-ID" >&2; exit 2 ;;
esac
