$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
. "$PSScriptRoot\common.ps1"
git pull
Set-HostIp
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "docker compose ist fehlgeschlagen" }
Write-Host "Aktualisiert. Dashboard: http://localhost:8080"
