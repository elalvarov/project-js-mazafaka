#!/usr/bin/env bash
# First install on a dedicated VPS. No existing proxy config is overwritten silently.
set -Eeuo pipefail
export LC_ALL=C.UTF-8
cd "$(dirname "$0")/.."
die(){ echo "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "Запустите через sudo."
[[ -s app/tutor-crm.jar ]] || die "Распакуйте архив целиком."
domain=${1:-}
[[ ${#domain} -le 253 && $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$ ]] || die "Пример: sudo bash deploy/install.sh crm.example.com (домен в нижнем регистре, без https://)."
for c in java python3 systemctl caddy curl ss flock; do command -v "$c" >/dev/null || die "Не найдена команда $c — установите пакеты из инструкции."; done
[[ -f /etc/caddy/Caddyfile ]] || die "Не найден /etc/caddy/Caddyfile."
[[ ! -e /opt/tutor-crm/app/tutor-crm.jar && ! -e /etc/tutor-crm/server.env && ! -e /etc/caddy/tutor-crm.caddy ]] || die "Найдена прежняя установка. См. раздел «Обновление» или «Если установка прервалась»."
[[ -z $(ss -H -ltn 'sport = :8080') ]] || die "Порт 8080 уже занят; перед установкой освободите его."
getent group tutor-crm >/dev/null || groupadd --system tutor-crm
id tutor-crm &>/dev/null || useradd --system --gid tutor-crm --home-dir /var/lib/tutor-crm --no-create-home --shell /usr/sbin/nologin tutor-crm
install -d -o root -g tutor-crm -m 0750 /etc/tutor-crm
if [[ ! -f /etc/tutor-crm/account.json ]]; then python3 deploy/account.py /etc/tutor-crm/account.json; fi
chown root:tutor-crm /etc/tutor-crm/account.json; chmod 0640 /etc/tutor-crm/account.json
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
sed "s/DOMAIN_NAME/$domain/g" deploy/site.caddy.template > "$stage/site"
# Validate against the existing Caddyfile; relative imports must resolve from its own directory.
candidate=$(mktemp /etc/caddy/.tutor-crm-candidate.XXXXXXXX)
trap 'rm -rf "$stage"; rm -f "$candidate"' EXIT
cp /etc/caddy/Caddyfile "$candidate"
printf '\nimport /etc/caddy/tutor-crm.caddy\n' >> "$candidate"
install -m 0644 "$stage/site" /etc/caddy/tutor-crm.caddy
if ! caddy validate --config "$candidate" --adapter caddyfile; then rm -f /etc/caddy/tutor-crm.caddy; die "Конфигурация Caddy не принята; основной Caddyfile не менялся."; fi
install -d -o tutor-crm -g tutor-crm -m 0700 /var/lib/tutor-crm /var/lib/tutor-crm/data
install -d -m 0755 /opt/tutor-crm/app /opt/tutor-crm/deploy
install -m 0644 app/tutor-crm.jar /opt/tutor-crm/app/tutor-crm.jar
install -m 0755 deploy/account.py deploy/backup.sh deploy/update.sh /opt/tutor-crm/deploy/
install -m 0644 deploy/tutor-crm.service /etc/systemd/system/tutor-crm.service
cat > /etc/tutor-crm/server.env <<VARS
CRM_ORIGIN=https://$domain
CRM_AUTH_FILE=/etc/tutor-crm/account.json
CRM_ZONE=Asia/Novosibirsk
CRM_DEMO=false
SERVER_ADDRESS=127.0.0.1
PORT=8080
DB_URL=jdbc:h2:file:/var/lib/tutor-crm/data/tutor-crm;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE
VARS
chmod 0640 /etc/tutor-crm/server.env
chown root:tutor-crm /etc/tutor-crm/server.env
systemctl daemon-reload
systemctl enable --now tutor-crm
ready=no
for i in {1..60}; do if curl -fsS --max-time 2 http://127.0.0.1:8080/login | grep -q 'Вход в кабинет'; then ready=yes; break; fi; sleep 1; done
[[ $ready == yes ]] || die "CRM не запустилась. См. journalctl -u tutor-crm -n 80 и раздел о прерванной установке."
cp -p /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-tutor-crm.$(date +%s)"
install -m 0644 "$candidate" /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy
echo "CRM запущена. Откройте https://$domain/ после выпуска сертификата."
