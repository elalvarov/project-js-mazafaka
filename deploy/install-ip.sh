#!/usr/bin/env bash
# Ubuntu Server 24.04: one public IPv4, no DNS and no permanently running HTTP proxy.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
die(){ echo "$*" >&2; exit 1; }
usage(){ echo "sudo bash deploy/install-ip.sh <публичный-IPv4> [--port 8443] [--webroot /var/www/html]"; }
[[ ${1:-} != --help ]] || { usage; exit; }
[[ $# -ge 1 ]] || { usage; exit 2; }
ip=$1; shift; port=443; webroot=''
while (( $# )); do
  case "$1" in
    --port) [[ $# -ge 2 ]] || die "После --port нужен номер."; port=$2; shift 2 ;;
    --webroot) [[ $# -ge 2 ]] || die "После --webroot нужна папка."; webroot=$2; shift 2 ;;
    *) usage; exit 2 ;;
  esac
done
command -v python3 >/dev/null || die "Нужен python3 (sudo apt install python3)."
python3 - "$ip" "$port" <<'PY' || exit 2
import ipaddress,re,sys
try:
    a=ipaddress.IPv4Address(sys.argv[1])
    if not a.is_global or a.is_multicast or a.is_reserved: raise ValueError()
except ValueError: sys.exit("Укажите выделенный публичный IPv4 VPS из панели хостера, без https:// и порта.")
if not re.fullmatch(r'[1-9][0-9]{0,4}',sys.argv[2]) or not 1<=int(sys.argv[2])<=65535 or int(sys.argv[2]) in (22,80):
    sys.exit("Нужен свободный HTTPS-порт (по умолчанию 443; также подходит 8443).")
PY
[[ $EUID -eq 0 ]] || die "Запустите через sudo."
[[ -s app/tutor-crm.jar ]] || die "Сначала распакуйте архив целиком."
origin="https://$ip"; [[ $port == 443 ]] || origin+=":$port"
cfg=/etc/tutor-crm; app=/opt/tutor-crm; unit=/etc/systemd/system/tutor-crm.service
marker=$cfg/ip-trial-origin
if [[ -f $marker ]]; then
  [[ $(cat "$marker") == "$origin" ]] || die "Пробный режим уже настроен для другого адреса. Не меняю существующую установку."
elif [[ -e $unit || -e $cfg/server.env || -e $app/app/tutor-crm.jar || -e /etc/letsencrypt/live/tutor-crm-ip ]]; then
  die "Найдена другая установка CRM или одноимённый сертификат. Скрипт оставил её без изменений. Для отдельной пробы см. IP-START.html."
fi
if [[ -n $webroot ]]; then [[ $webroot = /* && -d $webroot ]] || die "--webroot: укажите существующую абсолютную папку сайта."; fi
ready(){
  curl -fsS --noproxy '*' --connect-to "$ip:$port:127.0.0.1:$port" --max-time 2 "$origin/login" 2>/dev/null | grep -q 'Вход в кабинет'
}
if [[ -f $marker && -f $unit ]] && systemctl is-active --quiet tutor-crm; then
  if ready; then echo "CRM уже запущена: $origin/"; exit 0; fi
  die "Служба активна, но форма по HTTPS не отвечает. Проверьте sudo journalctl -u tutor-crm -n 60."
fi
# Check occupied ports before requesting credentials or modifying a site.
command -v ss >/dev/null || die "Установите iproute2: sudo apt install iproute2."
[[ -z $(ss -H -ltn "sport = :$port") ]] || die "Порт $port занят. Оставьте его работающему сервису и укажите, например, --port 8443."
if [[ -z $webroot && -n $(ss -H -ltn 'sport = :80') ]]; then
  die "Порт 80 уже занят. Не останавливайте сайт. См. --webroot или вариант с SSH в IP-START.html."
fi
apt-get update
apt-get install -y openjdk-17-jre-headless curl ca-certificates snapd util-linux
systemctl enable --now snapd.socket >/dev/null
snap wait system seed.loaded
if [[ ! -x /snap/bin/certbot ]]; then snap install certbot --classic; fi
certbot=/snap/bin/certbot
"$certbot" --version
minimum=5.4.0
installed=$("$certbot" --version | awk '{print $2}')
dpkg --compare-versions "$installed" ge "$minimum" || die "Нужен Certbot 5.4+: sudo snap refresh certbot."
# Persist the intended origin so an interrupted first installation is safely repeatable.
getent group tutor-crm >/dev/null || groupadd --system tutor-crm
id tutor-crm >/dev/null 2>&1 || useradd --system --gid tutor-crm --home-dir /var/lib/tutor-crm --no-create-home --shell /usr/sbin/nologin tutor-crm
install -d -o root -g tutor-crm -m 0750 "$cfg"
printf '%s\n' "$origin" > "$marker"
if [[ ! -s $cfg/account.json ]]; then python3 deploy/account.py "$cfg/account.json"; fi
chown root:tutor-crm "$cfg/account.json"; chmod 0640 "$cfg/account.json"
auth=(--standalone --preferred-challenges http)
if [[ -n $webroot ]]; then auth=(--webroot --webroot-path "$webroot"); fi
# Certbot asks the operator for email and for agreement to the CA terms when needed.
"$certbot" certonly "${auth[@]}" --preferred-profile shortlived --ip-address "$ip" \
  --cert-name tutor-crm-ip --key-type rsa --rsa-key-size 2048 --keep-until-expiring
systemctl enable --now snap.certbot.renew.timer >/dev/null
systemctl is-active --quiet snap.certbot.renew.timer || die "Таймер Certbot не запущен. Проверьте sudo snap services certbot."
install -d -o tutor-crm -g tutor-crm -m 0700 /var/lib/tutor-crm /var/lib/tutor-crm/data
install -d -m 0755 "$app/app" "$app/deploy" "$unit.d" /etc/letsencrypt/renewal-hooks/deploy
install -m 0644 app/tutor-crm.jar "$app/app/tutor-crm.jar"
install -m 0755 deploy/{account.py,backup.sh,update.sh} "$app/deploy/"
install -m 0644 deploy/tutor-crm.service "$unit"
install -m 0644 deploy/ip/https.conf "$unit.d/ip-https.conf"
install -m 0644 deploy/ip/server.properties "$cfg/ip-https.properties"
install -m 0755 deploy/ip/renew-hook.sh /etc/letsencrypt/renewal-hooks/deploy/50-tutor-crm-ip
cat > "$cfg/server.env" <<VARS
CRM_ORIGIN=$origin
CRM_AUTH_FILE=$cfg/account.json
CRM_ZONE=Asia/Novosibirsk
CRM_DEMO=false
SERVER_ADDRESS=0.0.0.0
PORT=$port
SPRING_CONFIG_ADDITIONAL_LOCATION=file:$cfg/ip-https.properties
DB_URL=jdbc:h2:file:/var/lib/tutor-crm/data/tutor-crm;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE
VARS
chown root:tutor-crm "$cfg/server.env"; chmod 0640 "$cfg/server.env"
systemctl daemon-reload
systemctl enable --now tutor-crm
for _ in {1..50}; do
  if ready; then
    echo "Готово. На компьютере или телефоне откройте: $origin/"; exit 0
  fi
  sleep 1
done
die "Проверка HTTPS не прошла. См. sudo journalctl -u tutor-crm -n 60 --no-pager."
