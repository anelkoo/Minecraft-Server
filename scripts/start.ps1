$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
. "$PSScriptRoot\common.ps1"
Assert-Docker
docker compose up -d
if ($LASTEXITCODE -ne 0) { throw "docker compose ist fehlgeschlagen" }
docker start mcserver-playit *> $null   # playit-Agent, falls schon verbunden
Write-Host "Dashboard: http://localhost:8080"
Start-Process "http://localhost:8080"
