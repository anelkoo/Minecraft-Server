# McServer

Minecraft-Java-Server (Fabric) für dich und deine Freunde, gesteuert über ein Web-Dashboard. Mehrere Welten, Mods von Modrinth, automatische Backups und Zugang von außen über playit.gg, ohne Router-Einstellungen.

Läuft auf Windows und Linux, alles in Docker.

## Schnellstart

Einen Block komplett kopieren und einfügen. Er installiert Git und Docker, falls sie fehlen, lädt das Projekt nach `Minecraft-Server` in deinem Benutzerordner und startet alles. Fragen kommen nur zu Lizenzen: die [Minecraft-EULA](https://aka.ms/MinecraftEULA) und beim ersten Start von Docker Desktop dessen Nutzungsbedingungen.

**Windows** (PowerShell):
```powershell
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements }
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (Test-Path "$HOME\Minecraft-Server")) { git clone https://github.com/anelkoo/Minecraft-Server.git "$HOME\Minecraft-Server" }
Set-Location "$HOME\Minecraft-Server"
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```
Wurde Docker Desktop gerade neu installiert, verlangt Windows eventuell einen Neustart (für WSL). Danach den Block einfach noch einmal ausführen.

**Linux Mint / Ubuntu** (Terminal):
```bash
sudo apt-get update && sudo apt-get install -y git docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
[ -d ~/Minecraft-Server ] || git clone https://github.com/anelkoo/Minecraft-Server.git ~/Minecraft-Server
cd ~/Minecraft-Server && sg docker -c "bash scripts/install.sh"
```
`sg docker` sorgt dafür, dass es ohne Ab- und Anmelden klappt. Ab der nächsten Anmeldung geht `docker` auch ohne.

Ist das Repo privat, fragt `git clone` einmal nach deinem GitHub-Login.

Am Ende öffnet sich das Dashboard auf http://localhost:8080.

## Alltag

| Was | Windows | Linux |
|---|---|---|
| Starten | `scripts\start.ps1` | `./scripts/start.sh` |
| Alles stoppen (mit Backup) | `scripts\stop.ps1` | `./scripts/stop.sh` |
| Aktualisieren | `scripts\update.ps1` | `./scripts/update.sh` |

Falls PowerShell die Skripte blockiert: `powershell -ExecutionPolicy Bypass -File scripts\start.ps1`.

Nach einem Neustart des Rechners läuft das Dashboard von selbst wieder, die Welten bleiben aus. Dafür muss Docker beim Anmelden starten:
- Windows: Docker Desktop → Settings → General → „Start Docker Desktop when you sign in“
- Linux: `sudo systemctl enable docker`

**RAM unter Windows:** Docker Desktop gibt Containern nur einen Teil deines Arbeitsspeichers. Laufen mehrere Welten gleichzeitig (je 3 GB), kann eine abstürzen. Dann in `%UserProfile%\.wslconfig` eintragen und Docker Desktop neu starten:
```ini
[wsl2]
memory=10GB
```

## Freunde einladen

1. Im Dashboard links unten auf **playit.gg verbinden** klicken, mit einem kostenlosen playit.gg-Konto anmelden und bestätigen.
2. Jede neue Welt bekommt automatisch eine eigene Adresse (z.B. `xyz.joinmc.link`). Die steht oben in der Welt mit einem Kopieren-Knopf.
3. Optional: Im Tab **Spieler** die Whitelist einschalten, dann kommen nur eingetragene Spieler rein. Standardmäßig ist sie aus.

Im eigenen Netz geht es auch direkt über `<IP-deines-PCs>:<Port>`. Den Port zeigt das Dashboard.

Hat das automatische Anlegen nicht geklappt (die playit-API ist nicht offiziell dokumentiert und kann sich ändern), leg auf playit.gg selbst einen Tunnel vom Typ „Minecraft Java“ an: Ziel `mc-<welt-id>`, Port `25565`. Die Adresse trägst du dann unter **Einstellungen → Adresse für Freunde** ein. Der kostenlose playit-Tarif erlaubt nur eine begrenzte Zahl Tunnel.

## Mods

- **Modrinth-Suche** im Tab **Mods**. Gezeigt werden nur Fabric-Mods für die Version der Welt.
- **Nur Client**: Mods wie Sodium oder Minimaps laufen nicht auf dem Server. Das Dashboard legt sie in die Liste „Mods für Freunde“. Diese Liste kannst du weitergeben, jeder installiert die Mods selbst.
- **Eigene .jar-Dateien** hochladen.
- **Modpacks**: von Modrinth wählen oder eine `.mrpack`-Datei hochladen. Das Modpack bestimmt dann die Minecraft-Version.

Änderungen wirken beim nächsten Start der Welt.

## Backups

- automatisch beim Stoppen einer Welt und alle 6 Stunden, solange sie läuft
- die letzten 10 pro Welt bleiben erhalten, im Ordner `backups/` neben diesem README
- Wiederherstellen im Tab **Backups**, nur bei gestoppter Welt; der aktuelle Stand wird vorher noch gesichert

## Wie es aufgebaut ist

```
docker compose
├─ dashboard        Node.js, nur auf 127.0.0.1:8080, steuert Docker
├─ mcserver-playit  playit.gg-Agent, startet nach dem Verbinden
└─ mc-<welt-id>     eine itzg/minecraft-server-Instanz pro laufender Welt
```

- Weltdaten liegen im Docker-Volume `mcserver-data`, Backups im Ordner `backups/`.
- Das Dashboard hat keinen Login und ist deshalb nur vom eigenen Rechner aus erreichbar. Es hat Zugriff auf Docker; gib Port 8080 nicht nach außen frei.
- Code: `dashboard/src` (Server, TypeScript ohne Build-Schritt), `dashboard/public` (Oberfläche, reines HTML/JS). Tests: `cd dashboard && npm test`.

Alles löschen, auch alle Welten: erst `docker rm -f mcserver-playit $(docker ps -aq --filter label=mcserver.world)`, dann `docker compose down -v`. Die Backups in `backups/` bleiben.

## Fehlersuche

| Was | Befehl |
|---|---|
| Server-Log einer Welt | im Dashboard Tab **Konsole**, oder `docker logs -f mc-<welt-id>` |
| playit-Tunnel (Freunde kommen nicht rein) | `docker logs -f mcserver-playit` |
| Dashboard | `docker compose logs -f dashboard` |

Die Welt-ID steht unter **Einstellungen** bei „Adresse für Freunde“ (`mc-…`). Steht im playit-Log `timed out connecting to local TCP server`, erreicht der Tunnel die Welt nicht: Welt im Dashboard neu starten.
