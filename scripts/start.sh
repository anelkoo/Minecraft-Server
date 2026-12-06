#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/common.sh"
assert_docker
docker compose up -d
docker start mcserver-playit >/dev/null 2>&1 || true   # playit-Agent, falls schon verbunden
echo "Dashboard: http://localhost:8080"
open_browser
