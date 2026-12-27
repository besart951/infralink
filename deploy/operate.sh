#!/usr/bin/env bash
# Auf dem Schweizer Host. Kein Zugriff auf den lokalen Teststack.
set -euo pipefail
umask 077
cd -P "$(dirname "$0")/.."
source deploy/release-lib.sh
readonly base=/srv/infralink
readonly version=$(basename "$PWD")
[[ "$PWD" == "$base/releases/$version" && "$version" =~ ^[0-9a-f]{40}$ ]] || {
  echo "Betriebsbefehle nur aus einem bereitgestellten Release starten" >&2; exit 2
}
export INFRALINK_VERSION="$version"
dc() {
  docker compose --project-name infralink --env-file "$base/.env.production" \
    --env-file "$base/.env.backup" -f compose.prod.yaml -f deploy/compose.backup.yaml "$@"
}
exec 9>"$base/operations.lock"
flock -w 1800 9
dc config --quiet
case "${1:-}" in
  deploy)
    [[ "${2:-}" =~ ^[0-9]{4}$ ]] || { echo "Ausgangsstand fehlt" >&2; exit 2; }
    require_window
    dc build migrate web backup
    require_window
    update_stack "$2"
    ln -s "$PWD" "$base/new-$version"
    mv -Tf "$base/new-$version" "$base/current"
    echo "Release $version bereit"
    ;;
  init|save|verify|list|stream)
    dc run -T --rm --no-deps backup "$@"
    ;;
  *) echo "Betriebsbefehl fehlt" >&2; exit 2 ;;
esac
