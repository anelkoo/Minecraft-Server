$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
. "$PSScriptRoot\common.ps1"
Assert-Docker
Set-HostIp
docker compose up -d
if ($LASTEXITCODE -ne 0) { throw "docker compose ist fehlgeschlagen" }
Write-Host "Dashboard: http://localhost:8080"
Start-Process "http://localhost:8080"
