#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
exec java -jar app/tutor-crm.jar "$@"
