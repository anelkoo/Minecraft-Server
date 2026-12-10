# Test list: server software

[Deutsch](../server-software-test.md) · **English**

Use this to check that every server software really starts on your machine. It takes about 45 minutes, most of it waiting.

## 1. Get the new version (2 minutes)

If you cloned the project, in its folder:
```bash
git pull
docker compose up -d --build
```
If you only use the `docker-compose.yml` with the ready-made image:
```bash
docker compose pull
docker compose up -d
```
Then reload http://localhost:8080. When you create a server there is now a "Server software" field.

## 2. Start each software once

Create a separate server for the test, not your real one. For each row:
1. Stop the server (if it's running).
2. Settings → Server software → pick software and version → "Switch …".
3. Wait until the backup is done, then start.
4. Wait until it says "Running", and join with the client listed.
5. Write the result into the last column.

| # | Software | Version | Add before starting (Mods tab) | Join with | Result |
|---|---|---|---|---|---|
| 1 | Paper | 1.21.4 | plugin `LuckPerms` | plain Minecraft | |
| 2 | Purpur | 1.21.4 | – (LuckPerms has to stay) | plain Minecraft | |
| 3 | Vanilla | 1.21.4 | data pack `Terralith` | plain Minecraft | |
| 4 | Fabric | 1.21.4 | mod `Lithium` | Fabric | |
| 5 | NeoForge | 1.21.1 | mod `Just Enough Items` | modpack for friends | |
| 6 | Forge | 1.20.1 | mod `Just Enough Items` | modpack for friends | |
| 7 | Magma (Ketting) | 1.20.1 | mod `Just Enough Items` | modpack for friends | |
| 8 | Spigot | 1.21.4 | plugin `LuckPerms` | plain Minecraft | first start 5–10 min |
| 9 | Bukkit | 1.21.4 | – | plain Minecraft | probably won't start |
| 10 | Paper → Fabric | 1.21.4 | – | Fabric | see below |

For row 10, place a block in the Nether on Paper first and check that it's still there after switching to Fabric. Lithium from row 4 also has to come back on its own.

## 3. If something doesn't work

For each broken row, send:
- which row,
- the last ~50 lines from the Console tab (or `docker logs --tail 50 mc-<server-id>`),
- the output of `docker run --rm -v mcserver-data:/d alpine ls -a /d/servers/<server-id> /d/servers/<server-id>/mods /d/servers/<server-id>/plugins`.

The server ID is in the address bar after `#/server/`. How to fix problems yourself is in [server-software.md](server-software.md).
