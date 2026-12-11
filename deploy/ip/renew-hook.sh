#!/bin/sh
set -eu
# Global Certbot hooks can receive certificates for other applications.
[ "${RENEWED_LINEAGE:-}" = /etc/letsencrypt/live/tutor-crm-ip ] || exit 0
[ -f /etc/systemd/system/tutor-crm.service.d/ip-https.conf ] || exit 0
systemctl try-restart tutor-crm.service
