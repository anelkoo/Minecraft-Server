#!/usr/bin/env bash
# Einmalig ausführen: prüft Docker, fragt nach der Minecraft-EULA, baut und startet das Dashboard.
set -euo pipefail
. "$(dirname "$0")/common.sh"
assert_docker

if ! grep -qs '^EULA=TRUE' .env; then
  echo "Minecraft-Server brauchen deine Zustimmung zur Minecraft-EULA:"
  echo "  https://aka.ms/MinecraftEULA"
  read -rp "Akzeptierst du die EULA? (ja/nein) " answer
  case "$answer" in j|ja|y|yes) ;; *) echo "Abgebrochen. Ohne EULA starten keine Welten."; exit 1 ;; esac
  echo "EULA=TRUE" > .env
fi

mkdir -p backups
docker compose up -d --build
echo
echo "Fertig. Dashboard: http://localhost:8080"
echo "Damit es nach einem Neustart wieder da ist: sudo systemctl enable docker"
open_browser
