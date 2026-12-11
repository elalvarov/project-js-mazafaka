#!/usr/bin/env bash
# Shared by backup and update. Call cold_snapshot only while the maintenance lock is held.
maintenance_lock(){ exec 9>/run/lock/tutor-crm-maintenance.lock; flock -x 9; }
cold_snapshot() (
  set -Eeuo pipefail; umask 077
  ! systemctl is-active --quiet tutor-crm || { echo "Сначала остановите службу." >&2; exit 1; }
  local state=${1:-/var/lib/tutor-crm} dir=${2:-/var/backups/tutor-crm}
  install -d -m 0700 "$dir"
  local file="$dir/data-$(date -u +%Y%m%dT%H%M%SZ)-$$.tar.gz"
  local temp; temp=$(mktemp "$dir/.snapshot.XXXXXXXX")
  trap 'rm -f "$temp"' EXIT
  [[ -s "$state/data/tutor-crm.mv.db" ]] || { echo "Файла базы нет." >&2; exit 1; }
  tar -C "$state" -czf "$temp" data
  tar -tzf "$temp" >/dev/null
  mv "$temp" "$file"; echo "$file"
)
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  set -Eeuo pipefail
  [[ $EUID -eq 0 ]] || { echo "Запустите через sudo." >&2; exit 1; }
  maintenance_lock
  if systemctl is-active --quiet tutor-crm; then trap 'systemctl start tutor-crm' EXIT; fi
  systemctl stop tutor-crm
  cold_snapshot
fi
