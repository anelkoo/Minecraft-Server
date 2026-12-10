#!/usr/bin/env bash
# Stoppt alle Server sauber (mit Backup), dann Dashboard und playit-Agent.
set -uo pipefail
. "$(dirname "$0")/common.sh"
echo "Stoppe Server und mache Backups (kann bis zu einer Minute dauern) ..."
curl -fsS -X POST --max-time 300 http://localhost:8080/api/stop-all >/dev/null || echo "Dashboard nicht erreichbar, stoppe direkt."
docker stop mcserver-playit >/dev/null 2>&1 || true
docker compose stop
echo "Alles gestoppt."
