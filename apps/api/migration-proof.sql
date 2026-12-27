-- T-31 · Eine Zeile je Tabelle bzw. Sequenz, unabhängig von der physischen Reihenfolge.
-- In der restaurierten Kopie und auf dem angehaltenen Ziel mit UTC und ISO-Datumsformat lesen.
-- query_to_xml führt nur die hier aus qualifizierten Bezeichnern gebildeten SELECTs aus.
WITH objects AS (
  SELECT format('%I.%I', n.nspname, c.relname) AS object_name, c.relkind
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r','S')
), checks AS (
  SELECT object_name, query_to_xml(
    CASE WHEN relkind='S' THEN format('SELECT last_value, is_called FROM %s', object_name)
    ELSE format($stmt$
      SELECT count(*) AS rows, encode(sha256(coalesce(string_agg(h, ''::bytea ORDER BY h), ''::bytea)), 'hex') AS content
        FROM (SELECT sha256(convert_to(to_jsonb(t)::text, 'UTF8')) AS h FROM %s AS t) s
    $stmt$, object_name) END, true, true, '')::text AS checksum
  FROM objects
)
SELECT encode(sha256(convert_to(
   string_agg(jsonb_build_array(object_name, checksum)::text, E'\n' ORDER BY object_name COLLATE "C"), 'UTF8'
)), 'hex') AS digest FROM checks;
