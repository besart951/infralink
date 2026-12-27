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

# Compose start berücksichtigt abhängige Dienste und würde die Erstinstallation erneut starten.
restart_stopped() {
  dc up -d --no-deps --no-recreate --no-build --wait --wait-timeout 180 "$@"
}

update_stack() {
  # Ausschliesslich bestehenden Datenbestand aktualisieren. Keine Ersteinrichtung im Fehlerfall.
  [[ "${1:-}" =~ ^[0-9]{4}$ ]] || return 1
  local target=db:5432/infralink proof snapshot
  local -a migration=(node dist/migrate-cli.mjs --target "$target" --from "$1")
  dc run -T --rm --no-deps migrate "${migration[@]}" --check || return 1
  require_window || return 1
  dc stop web api maintenance || return 1
  # Vor der ersten Schemaänderung kann der alte Stand gefahrlos wieder gestartet werden.
  if ! snapshot=$(dc run -T --rm --no-deps backup save-id) ||
     ! proof=$(dc run -T --rm --no-deps backup verify "$target") ||
     [[ -z "$proof" ]] ||
     ! require_window; then
    restart_stopped api maintenance web || return 1
    echo "Sicherung oder Wartungsfenster nicht bestätigt. Keine Migration." >&2
    return 1
  fi
  # Ab hier kein automatischer Rücksprung auf ein potenziell inkompatibles Datenbankschema.
  printf '%s\n' "$proof" | dc run -T --rm --no-deps migrate "${migration[@]}" --proof - --snapshot "$snapshot" || return 1
  dc up -d --no-deps --no-build --wait --wait-timeout 180 api maintenance || return 1
  dc up -d --no-deps --no-build --wait --wait-timeout 90 web || return 1
  dc exec -T api node -e 'fetch("http://127.0.0.1:3000/ready").then(r=>{ if(!r.ok)process.exit(1) })'
}
