# Gemeinsamer Pfad für den Betriebsablauf und die lokale Probe (#92).
# Der Aufrufer definiert dc als Docker-Compose-Aufruf für genau ein Projekt.
outside_business_hours() {
  local day=$1 hour=$2
  [[ $day =~ ^[1-7]$ && $hour =~ ^([01][0-9]|2[0-3])$ ]] || return 1
  (( day > 5 || 10#$hour < 7 || 10#$hour >= 19 ))
}

require_window() {
  local day hour
  read -r day hour < <(TZ=Europe/Zurich date '+%u %H')
  if ! outside_business_hours "$day" "$hour"; then
    echo "Aktualisierung während der Geschäftszeiten gesperrt" >&2
    return 1
  fi
}

update_stack() {
  # Ausschliesslich bestehenden Datenbestand aktualisieren. Keine Ersteinrichtung im Fehlerfall.
  dc exec -T db psql -Xq -v ON_ERROR_STOP=1 -U infralink -d infralink \
    -c 'SELECT 1 FROM public.tenant LIMIT 0' >/dev/null
  dc stop web api maintenance
  # Vor der ersten Schemaänderung kann der alte Stand gefahrlos wieder gestartet werden.
  if ! dc run -T --rm --no-deps backup save ||
     ! dc run -T --rm --no-deps backup verify ||
     ! require_window; then
    dc start api maintenance web
    echo "Sicherung oder Wartungsfenster nicht bestätigt. Keine Migration." >&2
    return 1
  fi
  # Ab hier kein automatischer Rücksprung auf ein potenziell inkompatibles Datenbankschema.
  dc run -T --rm --no-deps migrate
  dc up -d --no-deps --no-build --wait --wait-timeout 180 api maintenance
  dc up -d --no-deps --no-build --wait --wait-timeout 90 web
  dc exec -T api node -e 'fetch("http://127.0.0.1:3000/ready").then(r=>{ if(!r.ok)process.exit(1) })'
}
