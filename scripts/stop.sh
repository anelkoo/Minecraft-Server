#!/usr/bin/env bash
# Stoppt alle Server sauber (mit Backup), dann Dashboard und playit-Agent.
set -uo pipefail
. "$(dirname "$0")/common.sh"
# "compose stop" tells the dashboard to stop every server with a backup before it exits.
echo "Stoppe Server und mache Backups (kann bis zu einer Minute dauern) ..."
docker stop mcserver-playit >/dev/null 2>&1 || true
docker compose stop
echo "Alles gestoppt."
