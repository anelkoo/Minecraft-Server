# McServer

[Deutsch](README.de.md) · **English**

A Minecraft Java server with Fabric for you and your friends. You run it from a web dashboard: create and start servers, add mods from Modrinth, restore backups. Friends outside your home network join through playit.gg, so there is nothing to set up on your router.

Everything runs in Docker, on Windows the same as on Linux.

## Quick start

Copy the block for your system and paste it in one go. It installs Git and Docker if they are missing, clones the project into `Minecraft-Server` in your home folder and starts everything. The only things you have to agree to are the [Minecraft EULA](https://aka.ms/MinecraftEULA) and, on its first start, Docker Desktop's terms.

Windows (PowerShell):
```powershell
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements }
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (Test-Path "$HOME\Minecraft-Server")) { git clone https://github.com/anelkoo/Minecraft-Server.git "$HOME\Minecraft-Server" }
Set-Location "$HOME\Minecraft-Server"
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```
If Docker Desktop was just installed, Windows may want to restart because of WSL. After that, run the block again.

Linux Mint / Ubuntu (terminal):
```bash
sudo apt-get update && sudo apt-get install -y git docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
[ -d ~/Minecraft-Server ] || git clone https://github.com/anelkoo/Minecraft-Server.git ~/Minecraft-Server
cd ~/Minecraft-Server && sg docker -c "bash scripts/install.sh"
```
`sg docker` makes it work right away, without signing out and back in. After your next sign-in, `docker` works on its own too.

As long as the repo is private, `git clone` asks for your GitHub login once.

At the end the dashboard opens at http://localhost:8080.

### Docker Compose only

You can also skip cloning and the scripts and use the ready-made image from GitHub. All you need is Docker (Docker Desktop on Windows). Create an empty folder, save this file in it as `docker-compose.yml` and set `EULA` to `TRUE` if you agree to the [Minecraft EULA](https://aka.ms/MinecraftEULA):

```yaml
name: mcserver

services:
  dashboard:
    image: ghcr.io/anelkoo/minecraft-server:latest
    restart: unless-stopped
    stop_grace_period: 5m        # time for every server to shut down cleanly with a backup
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      - EULA=FALSE
      - HOST_IP=        # optional: your PC's LAN IP, so the dashboard shows the home network address
      - ALLOWED_HOSTS=  # optional: IPs or names the dashboard should be reachable under (see below)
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

The file is the same on Windows and Linux. Then start it from that folder with:
```bash
docker compose up -d
```
The dashboard then runs at http://localhost:8080. To update, run `docker compose pull` and `docker compose up -d` again. To stop, run `docker compose stop`. The dashboard shuts every server down with a backup first, which can take a few minutes.

`latest` follows `main`. To stay on a release, use a version tag instead: `:1.2.3`, `:1.2` or `:1`. A release is made by pushing a git tag like `v1.2.3`.

If you ran an older version with the network `172.28.0.0/16`: stop the servers, run `docker compose down`, `docker network rm mcserver-net`, then `docker compose up -d` again. Tunnels that playit.gg already created still point to the old IP. Change their target on playit.gg to `10.77.1.<port minus 25555>`.

## Everyday use

The dashboard's start page shows every server as a card with its status, address and a start button. Clicking a card opens the server with console, logs, players, mods, files, backups and settings. The dashboard comes in English and German; the switch is at the bottom of the sidebar.

| What | Windows | Linux |
|---|---|---|
| Start | `scripts\start.ps1` | `./scripts/start.sh` |
| Forgot the admin password or lost the 2FA phone | `docker exec mcserver-dashboard-1 node src/reset-password.ts <name>` | the same |
| Stop everything (with backup) | `scripts\stop.ps1` | `./scripts/stop.sh` |
| Update | `scripts\update.ps1` | `./scripts/update.sh` |

If PowerShell blocks the scripts, use `powershell -ExecutionPolicy Bypass -File scripts\start.ps1`.

After a reboot the dashboard comes back by itself, the servers stay off. For that, Docker has to start when you sign in:
- Windows: Docker Desktop, Settings, General, "Start Docker Desktop when you sign in"
- Linux: `sudo systemctl enable docker`

On Windows, Docker Desktop only gets part of your memory. If several servers with 3 GB each run at once, one can crash. Then put this into `%UserProfile%\.wslconfig` and restart Docker Desktop:
```ini
[wsl2]
memory=10GB
```

## Inviting friends

1. In the dashboard, click "Open to friends …", sign in with a free playit.gg account and confirm.
2. Each server then gets its own address, for example `xyz.joinmc.link`. It is shown at the top of the server under "Internet", with a copy button. Send that address to your friends.
3. If you like, turn on the whitelist in the Players tab. Then only listed players can join. It starts out off.

On your own network you can also connect directly via `<your-PC-IP>:<port>`. The dashboard shows that under "LAN".

Each server gets a free port from `PORT_RANGE` automatically (default `25565-25800`, set it in `.env`). You can pick the port yourself in the Settings tab.

The playit API is not officially documented and can change. If creating the tunnel automatically fails, create it yourself on playit.gg: type "Minecraft Java", target is the server's fixed IP (shown under Settings next to "Address for friends"), port `25565`. Enter the address playit gives you under Settings, "Address for friends". The free plan limits the number of tunnels.

## Mods

In the Mods tab you can search Modrinth. It only shows mods (or plugins) that fit the server's software and version. Instead of Fabric you can also use Forge, NeoForge, Vanilla, Paper, Purpur, Spigot, Bukkit or Magma. How switching works and what helps when something breaks is in [docs/en/server-software.md](docs/en/server-software.md), with a test list in [docs/en/server-software-test.md](docs/en/server-software-test.md). Some mods, like Sodium or minimaps, only run on the client and not on the server. They go into the "Mods for friends" list, which you can pass on. Everyone has to install those themselves.

Minecraft does not download mods to your friends' computers. Pure server mods like Lithium or Chunky don't need to be on their side, mods with new blocks or items do. For that, the server page has the buttons "Export mods only" and "Export everything" below the addresses. Your friends open the `.mrpack` file in the Modrinth App or Prism Launcher and get Fabric and every mod they need in the right version.

The picker next to the search also finds shaders, resource packs and data packs. Shaders and resource packs go into the modpack for friends, and shaders bring Iris along automatically. Data packs like Terralith are installed by the server itself.

You upload your own `.jar` files in the same tab. They are not part of the modpack for friends. Your own data, resource and shader packs (`.zip`) go there too: data packs run on the server, resource and shader packs are put into the modpack for friends. An uploaded `.mrpack` file is unpacked by the dashboard: mods, shaders and resource packs land in the lists one by one, and `.jar` files from the pack go to the uploaded files. The bottom of the tab lists the modpacks you added. Config files from the pack are not taken over. Modpacks from the Modrinth search are unpacked the same way, and you can combine several. When you remove a modpack, the dashboard takes out exactly the entries it added.

Changes take effect on the next server start.

Player heads on the Players tab come from mc-heads.net, so your browser sends the player names there.

## Backups

A backup is made automatically when you stop a server, and every 6 hours while it runs. The last 10 per server are kept (you can change the number per server in its settings, 0 keeps all), in the `backups/` folder next to this README. You restore them in the Backups tab, but only while the server is stopped. When deleting a server you can choose to delete its backups too. The dashboard saves the current state once more before restoring.

## How it is built

```
docker compose
├─ dashboard        Node.js, only on 127.0.0.1:8080, controls Docker
├─ mcserver-playit  playit.gg agent, starts once connected
└─ mc-<server-id>   one itzg/minecraft-server instance per running server
```

The server data lives in the Docker volume `mcserver-data`, the backups in the `backups/` folder.

The dashboard asks for a login. On the first start you create the admin account; do that right after the installation, because whoever opens the page first gets it. Passwords are stored hashed (scrypt) in the data volume. Under “Users and roles” the admin adds more accounts, and each server’s settings say who has which role there. It has full access to Docker and speaks plain HTTP, so never forward port 8080 from your router to the internet. Requests from other websites or under other host names are rejected.

**In your home network or behind your own proxy** the dashboard is only reachable once you allow it: in `.env` if you cloned the repo, in `docker-compose.yml` if you use the prebuilt image (`ports: "8080:8080"` and `ALLOWED_HOSTS`). `ALLOWED_HOSTS` lists the IPs or names from the address bar (without port, comma separated), `DASHBOARD_BIND` opens the port. In `.env`:

```
DASHBOARD_BIND=0.0.0.0
ALLOWED_HOSTS=192.168.1.5
```

Then run `docker compose up -d`. Over HTTP anyone in the same network can read passwords, and the dashboard has full access to Docker. Only do this in a network you trust. You still create the first admin on the computer itself. On a server without a browser use `ssh -L 8080:localhost:8080 user@server` and then http://localhost:8080.

**Access from outside** is off by default. Under “Users and roles” an admin can switch on a Cloudflare tunnel, which gives HTTPS without a port forward. Without further setup you get a random `trycloudflare.com` address that changes on every restart and comes with no uptime guarantee. For a fixed address you need a Cloudflare account and your own domain: create a tunnel there, point it at `http://localhost:8080`, and put `TUNNEL_TOKEN=…` and `PUBLIC_URL=https://…` into `.env`. The first admin can only be created on the computer itself. The tunnel needs outgoing port 7844, which some school and company networks block.

**Invite links:** under “Users and roles” an admin creates a link and picks server, role, number of uses and expiry. Whoever opens it creates their own account, with a password or one of the services below. The link points to the tunnel address while access from outside is on, otherwise to the address in your browser.

**Steam** needs no registration: put `STEAM_LOGIN=true` into `.env` and run the update script. Steam also works over a home network IP and the random tunnel address.

**Passkeys** (fingerprint, Windows Hello) are added by each user under “Settings”. They only work on `localhost` or a fixed HTTPS address with a name, and only for the address they were created on.

**Two-factor sign-in** (a code from an authenticator app such as Google Authenticator or Aegis) is also turned on under “Settings”. It applies to signing in with a password. Turning it on shows ten recovery codes, each of which replaces the code once if the phone is lost; an admin can turn it off for a user under “Users”, and the reset command above turns it off too.

**Sign in with GitHub, Discord or Google** is optional, free and off until you set it up. You only need the services you want to offer. Each one gets two lines in `.env`, then run the update script. The redirect URI is `<address>/api/oauth/<service>/callback`, where `<address>` is what the address bar shows.

| Service | Where to create it | Redirect URI | In `.env` |
|---|---|---|---|
| GitHub | <https://github.com/settings/developers> → New OAuth App | `http://localhost:8080/api/oauth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Discord | <https://discord.com/developers/applications> → New Application → OAuth2 | `http://localhost:8080/api/oauth/discord/callback` | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` |
| Google | <https://console.cloud.google.com> → Google Auth Platform → Clients → Web application | `http://localhost:8080/api/oauth/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

For Google, set up the consent screen first (audience “External”) and publish the app, otherwise only listed test users get in. To sign in under another address, register its URI: All three allow several URIs per app. Apart from `localhost`, Google only accepts HTTPS addresses with a domain. A random `trycloudflare.com` address keeps changing and is not worth registering anywhere.

Everyone links their own account once, under “Settings”. An account that is not linked does not get in. With the prebuilt image and no clone, put the two lines under `environment:` in `docker-compose.yml` instead.

The server code is in `dashboard/src` (TypeScript, runs without a build step). The UI is in `dashboard/web` (React, Vite, Tailwind, shadcn and Magic UI) and is built during the Docker build. For development, start the server and run `cd dashboard/web && npm install && npm run dev`; Vite forwards `/api` to port 8080. UI texts go through `t()` from `dashboard/web/src/lib/i18n.ts`, and their English versions live in `en.ts`. The old dashboard from `dashboard/public` (plain HTML and JS, German only) is kept as a backup at http://localhost:8080/alt/. Run the tests with `cd dashboard && npm test`.

To delete everything, including all servers, first run `docker rm -f mcserver-playit $(docker ps -aq --filter label=mcserver.world)` and then `docker compose down -v`. The backups in `backups/` are kept.

## Troubleshooting

| What | Command |
|---|---|
| Server log | Console tab in the dashboard, or `docker logs -f mc-<server-id>` |
| playit tunnel (friends can't join) | `docker logs -f mcserver-playit` |
| Dashboard | `docker compose logs -f dashboard` |

`docker ps --filter label=mcserver.world` lists the container names of running servers (`mc-…`). If the playit log says `timed out connecting to local TCP server`, the tunnel can't reach the server. Restart the server in the dashboard.
