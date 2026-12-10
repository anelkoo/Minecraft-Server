# Einmalig ausführen: prüft Docker, fragt nach der Minecraft-EULA, baut und startet das Dashboard.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
. "$PSScriptRoot\common.ps1"

Assert-Docker

if (-not (Test-Path .env) -or -not (Select-String -Path .env -Pattern '^EULA=TRUE' -Quiet)) {
    Write-Host "Minecraft-Server brauchen deine Zustimmung zur Minecraft-EULA:"
    Write-Host "  https://aka.ms/MinecraftEULA"
    $answer = Read-Host "Akzeptierst du die EULA? (ja/nein)"
    if ($answer -notmatch '^(j|ja|y|yes)$') { Write-Host "Abgebrochen. Ohne EULA starten keine Server."; exit 1 }
    Set-Content -Path .env -Value "EULA=TRUE" -Encoding ascii
}

New-Item -ItemType Directory -Force backups | Out-Null
Set-HostIp
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "docker compose ist fehlgeschlagen" }
Write-Host "`nFertig. Dashboard: http://localhost:8080"
Write-Host "Tipp: In Docker Desktop 'Start Docker Desktop when you sign in' aktivieren, dann ist das Dashboard nach jedem Neustart da."
Start-Process "http://localhost:8080"
