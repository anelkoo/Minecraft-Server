# McServer

**Deutsch** · [English](README.md)

Ein Minecraft-Java-Server mit Fabric für dich und deine Freunde. Du steuerst ihn über ein Web-Dashboard: Server anlegen und starten, Mods von Modrinth holen, Backups zurückspielen. Freunde von außerhalb kommen über playit.gg rein, am Router musst du nichts einstellen.

Das Ganze läuft in Docker, auf Windows genauso wie auf Linux.

## Schnellstart

Kopier den Block für dein System und füg ihn komplett ein. Er installiert Git und Docker, wenn sie noch fehlen, klont das Projekt nach `Minecraft-Server` in deinem Benutzerordner und startet alles. Zustimmen musst du nur der [Minecraft-EULA](https://aka.ms/MinecraftEULA) und beim ersten Start von Docker Desktop dessen Nutzungsbedingungen.

Windows (PowerShell):
```powershell
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements }
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (Test-Path "$HOME\Minecraft-Server")) { git clone https://github.com/anelkoo/Minecraft-Server.git "$HOME\Minecraft-Server" }
Set-Location "$HOME\Minecraft-Server"
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```
Wenn Docker Desktop gerade frisch installiert wurde, will Windows wegen WSL eventuell neu starten. Danach führst du den Block einfach noch einmal aus.

Linux Mint / Ubuntu (Terminal):
```bash
sudo apt-get update && sudo apt-get install -y git docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
[ -d ~/Minecraft-Server ] || git clone https://github.com/anelkoo/Minecraft-Server.git ~/Minecraft-Server
cd ~/Minecraft-Server && sg docker -c "bash scripts/install.sh"
```
Mit `sg docker` klappt es sofort, ohne dass du dich ab- und wieder anmelden musst. Nach der nächsten Anmeldung funktioniert `docker` auch so.

Solange das Repo privat ist, fragt `git clone` einmal nach deinem GitHub-Login.

Zum Schluss öffnet sich das Dashboard unter http://localhost:8080.

### Nur mit Docker Compose

Ohne Klonen und ohne Skripte geht es auch mit dem fertigen Image von GitHub. Du brauchst nur Docker (unter Windows Docker Desktop). Leg einen leeren Ordner an, speicher darin diese Datei als `docker-compose.yml` und setz `EULA` auf `TRUE`, wenn du der [Minecraft-EULA](https://aka.ms/MinecraftEULA) zustimmst:

```yaml
name: mcserver

services:
  dashboard:
    image: ghcr.io/anelkoo/minecraft-server:latest
    restart: unless-stopped
    stop_grace_period: 5m        # Zeit, damit beim Stoppen alle Server sauber mit Backup herunterfahren
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      - EULA=FALSE
      - HOST_IP=        # optional: LAN-IP deines PCs, dann zeigt das Dashboard die Heimnetz-Adresse
      - ALLOWED_HOSTS=  # optional: IPs oder Namen, unter denen das Dashboard erreichbar sein soll (siehe unten)
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - mcdata:/data
      - ./backups:/backups
    networks:
      - mcserver-net

volumes:
  mcdata:
    name: mcserver-data

networks:
  mcserver-net:
    name: mcserver-net
    ipam:
      config:
        - subnet: 10.77.0.0/16
          ip_range: 10.77.0.0/24
```

Die Datei ist auf Windows und Linux dieselbe. Im Ordner startest du dann mit:
```bash
docker compose up -d
```
Das Dashboard läuft danach unter http://localhost:8080. Aktualisieren geht mit `docker compose pull` und noch einmal `docker compose up -d`. Stoppen mit `docker compose stop`. Das Dashboard fährt dabei alle Server mit Backup herunter, das kann bis zu ein paar Minuten dauern.

`latest` folgt `main`. Wer bei einem Release bleiben will, nimmt stattdessen ein Versions-Tag: `:1.2.3`, `:1.2` oder `:1`. Ein Release entsteht durch das Pushen eines Git-Tags wie `v1.2.3`.

Lief bei dir schon eine ältere Version mit dem Netz `172.28.0.0/16`: Server stoppen, `docker compose down`, `docker network rm mcserver-net`, dann wieder `docker compose up -d`. Tunnel, die playit.gg schon angelegt hat, zeigen noch auf die alte IP. Ändere ihr Ziel auf playit.gg auf `10.77.1.<Port minus 25555>`.

## Alltag

Die Startseite des Dashboards zeigt alle Server als Karten, mit Status, Adresse und Start-Knopf. Ein Klick auf eine Karte öffnet den Server mit Konsole, Logs, Spielern, Mods, Dateien, Backups und Einstellungen. Das Dashboard gibt es auf Deutsch und Englisch, umschalten kannst du unten in der Seitenleiste.

| Was | Windows | Linux |
|---|---|---|
| Starten | `scripts\start.ps1` | `./scripts/start.sh` |
| Admin-Passwort vergessen oder 2FA-Handy weg | `docker exec mcserver-dashboard-1 node src/reset-password.ts <name>` | genauso |
| Alles stoppen (mit Backup) | `scripts\stop.ps1` | `./scripts/stop.sh` |
| Aktualisieren | `scripts\update.ps1` | `./scripts/update.sh` |

Blockiert PowerShell die Skripte, nimm `powershell -ExecutionPolicy Bypass -File scripts\start.ps1`.

Nach einem Neustart des Rechners ist das Dashboard von selbst wieder da, die Server bleiben aus. Dafür muss Docker beim Anmelden mitstarten:
- Windows: Docker Desktop, Settings, General, „Start Docker Desktop when you sign in“
- Linux: `sudo systemctl enable docker`

Unter Windows bekommt Docker Desktop nur einen Teil deines Arbeitsspeichers. Laufen mehrere Server mit je 3 GB gleichzeitig, kann einer abstürzen. Trag dann Folgendes in `%UserProfile%\.wslconfig` ein und starte Docker Desktop neu:
```ini
[wsl2]
memory=10GB
```

## Freunde einladen

1. Klick im Dashboard auf „Für Freunde freigeben …“, melde dich mit einem kostenlosen playit.gg-Konto an und bestätige.
2. Jeder Server bekommt danach seine eigene Adresse, zum Beispiel `xyz.joinmc.link`. Sie steht oben beim Server unter „Internet“, mit Knopf zum Kopieren. Diese Adresse schickst du deinen Freunden.
3. Wenn du willst, schaltest du im Tab Spieler die Whitelist ein. Dann kommen nur eingetragene Spieler rein. Am Anfang ist sie aus.

Im eigenen Netz geht es auch direkt über `<IP-deines-PCs>:<Port>`. Beides zeigt das Dashboard unter „LAN“ an.

Jeder Server bekommt automatisch einen freien Port aus `PORT_RANGE` (Standard `25565-25800`, einstellbar in `.env`). Im Tab „Einstellungen“ kannst du den Port selbst festlegen.

Die playit-API ist nicht offiziell dokumentiert und kann sich ändern. Klappt das automatische Anlegen nicht, leg den Tunnel auf playit.gg selbst an: Typ „Minecraft Java“, Ziel ist die feste IP des Servers (steht in den Einstellungen bei „Adresse für Freunde“), Port `25565`. Die Adresse, die playit dir gibt, trägst du unter Einstellungen bei „Adresse für Freunde“ ein. Im kostenlosen Tarif ist die Zahl der Tunnel begrenzt.

## Mods

Im Tab Mods kannst du Modrinth durchsuchen. Angezeigt werden nur Mods (oder Plugins), die zur Server-Software und Version des Servers passen. Statt Fabric kannst du auch Forge, NeoForge, Vanilla, Paper, Purpur, Spigot, Bukkit oder Magma nehmen. Wie das Wechseln geht und was bei Problemen hilft, steht in [docs/server-software.md](docs/server-software.md), eine Testliste dafür in [docs/server-software-test.md](docs/server-software-test.md). Manche Mods wie Sodium oder Minimaps laufen nur im Client und nicht auf dem Server. Die landen in der Liste „Mods für Freunde“, die du weitergeben kannst. Installieren muss sie jeder selbst.

Minecraft lädt Mods nicht automatisch auf die Rechner deiner Freunde. Reine Server-Mods wie Lithium oder Chunky brauchen sie nicht, Mods mit neuen Blöcken oder Items schon. Dafür gibt es beim Server unter den Adressen die Knöpfe „Nur Mods exportieren“ und „Alles exportieren“. Die `.mrpack`-Datei öffnen deine Freunde in der Modrinth App oder im Prism Launcher und bekommen Fabric und alle nötigen Mods in der richtigen Version.

Über das Auswahlfeld neben der Suche findest du auch Shader, Ressourcenpakete und Datenpakete. Shader und Ressourcenpakete landen im Modpack für Freunde, bei Shadern kommt Iris automatisch mit. Datenpakete wie Terralith installiert der Server selbst.

Eigene `.jar`-Dateien lädst du im selben Tab hoch. Im Modpack für Freunde sind sie nicht dabei. Eine hochgeladene `.mrpack`-Datei packt das Dashboard aus: Mods, Shader und Ressourcenpakete landen einzeln in den Listen, eigene `.jar`-Dateien aus dem Pack bei den hochgeladenen Dateien. Ganz unten im Tab steht, welche Modpacks du hochgeladen hast. Konfigurationsdateien aus dem Pack werden nicht übernommen. Modpacks aus der Modrinth-Suche werden genauso ausgepackt, und du kannst mehrere kombinieren. Entfernst du ein Modpack, nimmt das Dashboard genau die Einträge wieder raus, die es hinzugefügt hat. Auch eigene Daten-, Ressourcen- und Shaderpakete (`.zip`) lädst du dort hoch: Datenpakete laufen auf dem Server, Ressourcen- und Shaderpakete kommen ins Modpack für Freunde.

Änderungen greifen beim nächsten Start des Servers.

Die Spielerköpfe im Tab „Spieler“ kommen von mc-heads.net, dein Browser schickt dafür die Spielernamen dorthin.

## Backups

Ein Backup entsteht automatisch, wenn du einen Server stoppst, und alle 6 Stunden, solange er läuft. Pro Server bleiben die letzten 10 erhalten (die Anzahl stellst du je Server in den Einstellungen ein, 0 behält alle), im Ordner `backups/` neben dieser README. Zurückspielen geht im Tab Backups, aber nur bei gestopptem Server. Den aktuellen Stand sichert das Dashboard vorher noch einmal. Beim Löschen eines Servers kannst du wählen, ob seine Backups mit gelöscht werden.

## Wie es aufgebaut ist

```
docker compose
├─ dashboard        Node.js, nur auf 127.0.0.1:8080, steuert Docker
├─ mcserver-playit  playit.gg-Agent, startet nach dem Verbinden
└─ mc-<server-id>     eine itzg/minecraft-server-Instanz pro laufendem Server
```

Die Serverdaten liegen im Docker-Volume `mcserver-data`, die Backups im Ordner `backups/`.

Das Dashboard verlangt eine Anmeldung. Beim ersten Start legst du das Admin-Konto an. Mach das gleich nach der Installation, denn wer die Seite zuerst öffnet, bekommt es. Passwörter liegen gehasht (scrypt) im Daten-Volume. Unter „Nutzer und Rollen“ legt der Admin weitere Konten an, und in den Einstellungen jedes Servers steht, wer dort welche Rolle hat. Das Dashboard hat vollen Zugriff auf Docker und spricht nur HTTP, gib Port 8080 also nie am Router ins Internet frei. Anfragen von fremden Webseiten und unter anderen Hostnamen werden abgelehnt.

**Im Heimnetz oder hinter eigenem Proxy** erreichbar wird das Dashboard erst, wenn du es freigibst: beim Klonen in `.env`, beim fertigen Image in der `docker-compose.yml` (`ports: "8080:8080"` und `ALLOWED_HOSTS`). `ALLOWED_HOSTS` nennt die IPs oder Namen aus der Adresszeile (ohne Port, mehrere mit Komma), `DASHBOARD_BIND` öffnet den Port. In `.env`:

```
DASHBOARD_BIND=0.0.0.0
ALLOWED_HOSTS=192.168.1.5
```

Danach `docker compose up -d`. Über HTTP kann jeder im selben Netz Passwörter mitlesen, und das Dashboard hat vollen Zugriff auf Docker. Mach das nur in einem Netz, dem du traust. Den ersten Admin legst du weiterhin nur am Rechner selbst an. Läuft das Dashboard auf einem Server ohne Browser, geht das mit `ssh -L 8080:localhost:8080 user@server` und dann http://localhost:8080.

**Zugriff von außen** ist standardmäßig aus. Unter „Nutzer und Rollen“ kann ein Admin einen Cloudflare-Tunnel einschalten, der HTTPS ohne Portfreigabe bringt. Ohne weitere Einrichtung bekommst du eine zufällige `trycloudflare.com`-Adresse, die sich bei jedem Neustart ändert und ohne Verfügbarkeitsgarantie kommt. Für eine feste Adresse brauchst du ein Cloudflare-Konto und eine eigene Domain: leg dort einen Tunnel an, lass ihn auf `http://localhost:8080` zeigen und trag `TUNNEL_TOKEN=…` und `PUBLIC_URL=https://…` in `.env` ein. Den ersten Admin kann man nur am Rechner selbst anlegen. Der Tunnel braucht den ausgehenden Port 7844, den manche Schul- und Firmennetze sperren.

**Einladungslinks:** Unter „Nutzer und Rollen“ erstellt ein Admin einen Link, wählt Server, Rolle, Anzahl und Ablauf. Wer ihn öffnet, legt sein Konto selbst an, mit Passwort oder mit einem der Dienste unten. Der Link zeigt auf die Tunnel-Adresse, wenn der Zugriff von außen an ist, sonst auf die Adresse in deinem Browser.

**Steam** braucht keine Registrierung: `STEAM_LOGIN=true` in `.env` und das Update-Skript ausführen. Steam geht auch über eine Heimnetz-IP und die zufällige Tunnel-Adresse.

**Passkeys** (Fingerabdruck, Windows Hello) legt jeder unter „Einstellungen“ selbst an. Sie gehen nur über `localhost` oder eine feste HTTPS-Adresse mit Namen und gelten nur für die Adresse, unter der sie angelegt wurden.

**Zwei-Faktor-Anmeldung** (ein Code aus einer Authenticator-App wie Google Authenticator oder Aegis) schaltet jeder ebenfalls unter „Einstellungen“ ein. Sie gilt für die Anmeldung mit Passwort. Beim Einschalten gibt es zehn Wiederherstellungscodes, die bei verlorenem Handy je einmal den Code ersetzen; ein Admin kann sie unter „Nutzer“ für jemanden ausschalten, und der Befehl zum Zurücksetzen oben schaltet sie auch aus.

**Anmeldung mit GitHub, Discord oder Google** ist freiwillig, kostenlos und aus, bis du sie einrichtest. Du brauchst nur die Dienste, die du anbieten willst. Jeder bekommt zwei Zeilen in `.env`, danach führst du das Update-Skript aus. Die Weiterleitungs-URI ist `<Adresse>/api/oauth/<dienst>/callback`, `<Adresse>` ist das, was in der Adresszeile steht.

| Dienst | Wo anlegen | Weiterleitungs-URI | In `.env` |
|---|---|---|---|
| GitHub | <https://github.com/settings/developers> → New OAuth App | `http://localhost:8080/api/oauth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Discord | <https://discord.com/developers/applications> → New Application → OAuth2 | `http://localhost:8080/api/oauth/discord/callback` | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` |
| Google | <https://console.cloud.google.com> → Google Auth Platform → Clients → Webanwendung | `http://localhost:8080/api/oauth/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

Bei Google richtest du vorher die Zustimmungsseite ein (Zielgruppe „Extern“) und veröffentlichst die App, sonst kommen nur eingetragene Testnutzer rein. Für die Anmeldung über eine andere Adresse trägst du deren URI ein: Alle drei erlauben mehrere URIs je App. Google nimmt außer `localhost` nur HTTPS-Adressen mit Domain. Eine zufällige `trycloudflare.com`-Adresse ändert sich ständig und lohnt sich bei keinem.

Jeder verknüpft sein Konto einmal selbst, unter „Einstellungen“. Ein nicht verknüpftes Konto kommt nicht rein. Beim fertigen Image ohne Klonen trägst du die beiden Zeilen stattdessen in der `docker-compose.yml` unter `environment:` ein.

Der Server-Code steht in `dashboard/src` (TypeScript, läuft ohne Build-Schritt). Die Oberfläche steht in `dashboard/web` (React, Vite, Tailwind, shadcn und Magic UI) und wird beim Docker-Build gebaut. Zum Entwickeln startest du den Server und dazu `cd dashboard/web && npm install && npm run dev`, dann leitet Vite `/api` an Port 8080 weiter. Texte der Oberfläche laufen über `t()` aus `dashboard/web/src/lib/i18n.ts`, die englische Fassung steht in `en.ts`. Das alte Dashboard aus `dashboard/public` (reines HTML und JS, nur Deutsch) liegt als Backup unter http://localhost:8080/alt/. Die Tests startest du mit `cd dashboard && npm test`.

Um alles zu löschen, auch alle Server, führst du erst `docker rm -f mcserver-playit $(docker ps -aq --filter label=mcserver.world)` aus und dann `docker compose down -v`. Die Backups in `backups/` bleiben dabei erhalten.

## Fehlersuche

| Was | Befehl |
|---|---|
| Server-Log | im Dashboard Tab Konsole, oder `docker logs -f mc-<server-id>` |
| playit-Tunnel (Freunde kommen nicht rein) | `docker logs -f mcserver-playit` |
| Dashboard | `docker compose logs -f dashboard` |

Die Container-Namen der laufenden Server (`mc-…`) zeigt `docker ps --filter label=mcserver.world`. Steht im playit-Log `timed out connecting to local TCP server`, erreicht der Tunnel den Server nicht. Starte den Server dann im Dashboard neu.
