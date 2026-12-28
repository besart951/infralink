-- Leeres Ziel vor pg_restore. Aufruf als Datenbankeigentümer ohne Superuserrechte.
CREATE ROLE infralink_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE infralink_maintenance NOLOGIN NOSUPERUSER NOBYPASSRLS;
ALTER ROLE infralink_app SET idle_in_transaction_session_timeout='60s';
ALTER ROLE infralink_app SET statement_timeout='30s';
REVOKE TEMPORARY ON DATABASE infralink FROM PUBLIC;
