#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/common.sh"
git pull
docker compose up -d --build
echo "Aktualisiert. Dashboard: http://localhost:8080"
