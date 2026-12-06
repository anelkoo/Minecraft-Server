function Assert-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Write-Host "Docker fehlt. Installiere Docker Desktop: winget install Docker.DockerDesktop"
        exit 1
    }
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { return }
    $exe = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe", "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe" |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $exe) { Write-Host "Docker läuft nicht. Bitte Docker Desktop starten."; exit 1 }
    Write-Host "Starte Docker Desktop ..."
    Start-Process $exe
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep 3
        docker info *> $null
        if ($LASTEXITCODE -eq 0) { return }
    }
    Write-Host "Docker ist nach 3 Minuten nicht bereit. Docker Desktop prüfen und erneut versuchen."
    exit 1
}
