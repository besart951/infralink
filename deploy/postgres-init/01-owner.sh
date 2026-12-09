#!/bin/sh
# Läuft einmal beim ersten Start des leeren Datenbank-Volumes (docker-entrypoint-initdb.d).
# Der Superuser «postgres» dient nur der Initialisierung. Eigentümerin von Datenbank und Schema ist «infralink»,
# ohne Superuser-Rechte: Migrationen und SECURITY-DEFINER-Funktionen laufen so mit beschränkten Rechten (Review #91).
# CREATEROLE braucht die Migration 0001 für infralink_app und infralink_maintenance.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_password="$OWNER_DB_PASSWORD" <<'SQL'
CREATE ROLE infralink LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS PASSWORD :'owner_password';
ALTER DATABASE infralink OWNER TO infralink;
ALTER SCHEMA public OWNER TO infralink;
SQL
