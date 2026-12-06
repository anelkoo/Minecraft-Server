#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/common.sh"
assert_docker
docker compose up -d
echo "Dashboard: http://localhost:8080"
open_browser
