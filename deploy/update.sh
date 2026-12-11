#!/usr/bin/env bash
set -Eeuo pipefail
[[ $EUID -eq 0 && $# -eq 1 && -s $1 ]] || { echo "sudo bash deploy/update.sh /путь/к/новому/app/tutor-crm.jar" >&2; exit 1; }
app=/opt/tutor-crm/app
[[ -s "$app/tutor-crm.jar" && -r /etc/tutor-crm/server.env ]] || { echo "Нет VPS-установки." >&2; exit 1; }
source /opt/tutor-crm/deploy/backup.sh
maintenance_lock
stage=$(mktemp "$app/.update.XXXXXXXX")
trap 'rm -f "$stage"' EXIT
install -m 0644 "$1" "$stage"
systemctl stop tutor-crm
# Before switching binaries, any early failure can safely restart the old application.
trap 'rm -f "$stage"; systemctl start tutor-crm' EXIT
cold_snapshot
cp -p "$app/tutor-crm.jar" "$app/tutor-crm.jar.previous"
mv -f "$stage" "$app/tutor-crm.jar"
trap 'rm -f "$stage"' EXIT
systemctl start tutor-crm
health_url=http://127.0.0.1:8080/login
curl_args=()
if [[ -f /etc/tutor-crm/ip-trial-origin ]]; then
  origin=$(cat /etc/tutor-crm/ip-trial-origin)
  authority=${origin#https://}; ip=${authority%%:*}; port=443
  [[ $authority != *:* ]] || port=${authority##*:}
  health_url=$origin/login
  curl_args=(--noproxy '*' --connect-to "$ip:$port:127.0.0.1:$port")
fi
for i in {1..60}; do
 if curl -fsS --max-time 2 "${curl_args[@]}" "$health_url" 2>/dev/null | grep -q 'Вход в кабинет'; then echo "Обновление запущено."; exit 0; fi
 sleep 1
done
echo "Нет ответа от CRM. См. journalctl -u tutor-crm -n 80 и раздел об откате в VPS-GUIDE.md." >&2; exit 1
