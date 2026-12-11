#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
(cd frontend && npm ci && npm run build)
(cd backend && mvn -Pbundle clean package)
mkdir -p app
cp backend/target/tutor-crm-0.1.0.jar app/tutor-crm.jar
