# Stoppt alle Server sauber (mit Backup), dann Dashboard und playit-Agent.
Set-Location (Split-Path $PSScriptRoot)
# "compose stop" tells the dashboard to stop every server with a backup before it exits.
Write-Host "Stoppe Server und mache Backups (kann bis zu einer Minute dauern) ..."
docker stop mcserver-playit *> $null
docker compose stop
Write-Host "Alles gestoppt."
