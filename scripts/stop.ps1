# Stoppt alle Server sauber (mit Backup), dann Dashboard und playit-Agent.
Set-Location (Split-Path $PSScriptRoot)
Write-Host "Stoppe Server und mache Backups (kann bis zu einer Minute dauern) ..."
try { Invoke-RestMethod -Method Post http://localhost:8080/api/stop-all -TimeoutSec 300 | Out-Null } catch { Write-Host "Dashboard nicht erreichbar, stoppe direkt." }
docker stop mcserver-playit *> $null
docker compose stop
Write-Host "Alles gestoppt."
