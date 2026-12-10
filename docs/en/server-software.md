# Switching server software

[Deutsch](../server-software.md) · **English**

Every server runs on a server software. You pick it when you create the server and can switch it later under **Settings → Server software and version**, as long as the server is stopped. You change just the Minecraft version there too.

| Software | Loads | Friends need | Note |
|---|---|---|---|
| Fabric | Mods | Fabric + the same mods | Default, also for old servers |
| Forge | Mods | Forge + the same mods | at least 4 GB RAM |
| NeoForge | Mods | NeoForge + the same mods | at least 4 GB RAM |
| Vanilla | data packs only | plain Minecraft | |
| Paper | Plugins | plain Minecraft | also loads Spigot and Bukkit plugins |
| Purpur | Plugins | plain Minecraft | also loads Paper, Spigot and Bukkit plugins |
| Spigot | Plugins | plain Minecraft | experimental: the first start builds Spigot, 5–10 minutes |
| Bukkit | Plugins | plain Minecraft | experimental: usually doesn't start, see below |
| Magma (Ketting) | Forge mods + plugins | Forge + the same mods | experimental: Minecraft 1.20.1 only |

"Bucket" and "Spiggot" mean Bukkit and Spigot.

## How it works

The Docker image `itzg/minecraft-server` can install every program above. On start the dashboard only sets the variable `TYPE` (e.g. `PAPER`) and does not download any server jars itself. Which software gets which variables is defined in one place: the `LOADERS` table in [`dashboard/src/loaders.ts`](../../dashboard/src/loaders.ts). Mod search, the check before a start and the modpack for friends all read from that table.

- **Versions:** The list of Minecraft versions comes from each software (Fabric meta, Forge promotions, NeoForge Maven, Paper and Purpur API, Mojang's list for Vanilla/Spigot/Bukkit). If one of those sites is down, the dashboard shows Mojang's list and adds "Version list unchecked".
- **Mods and plugins:** The Modrinth search only shows what runs on the server's software. On Paper it searches plugins for Paper, Spigot and Bukkit. Uploaded `.jar` files run as mods on mod loaders and as plugins on plugin servers and Magma.
- **Modpacks** only exist for Fabric, Forge and NeoForge.
- **Old servers** without an entry keep running on Fabric. Nothing needs to change.

## What happens when you switch

The "Switch …" button asks once and shows what will happen. Then, in this order:

1. **Backup** of the whole server, like when stopping. If it fails, nothing is switched and the error shows up in the overview.
2. **Parking:** Mods and plugins that don't run on the new software, every uploaded `.jar` file and the unpacked modpacks go into a parking spot for the old software. Client mods for friends are only parked if friends need a different loader (e.g. Fabric → Forge). What runs on both stays (Paper → Purpur keeps every plugin).
3. **Bringing back:** If something was already parked for the new software, it comes back. Fabric → Paper → Fabric therefore ends with the same mods as before.
4. **Files:** The `.jar` files in `mods/` and `plugins/` move to `mods.<old-software>/` and `plugins.<old-software>/`. They are not in backups, because the server downloads them again on start. Folders with plugin data like `plugins/LuckPerms/` stay where they are.
5. **Nether and End:** Paper, Purpur, Spigot, Bukkit and Magma keep them in `world_nether/` and `world_the_end/`, the others in `world/`. Going from the vanilla layout to the Paper layout, Paper moves them itself on its first start. In the other direction the dashboard moves `world_nether/DIM-1` to `world/DIM-1` and `world_the_end/DIM1` to `world/DIM1`. If something is already there (an old state), it is renamed to `DIM-1.alt-<time>`, not deleted.

What was parked and what came back during the switch is shown in the notice at the bottom right.

## Fixing problems

| Problem | Cause | What to do |
|---|---|---|
| Server crashes after the switch, the log names a mod | The mod doesn't exist for this software or version | Before every start the dashboard checks the list and shows what doesn't fit with a "Remove" button. Remove it, start again. |
| An uploaded `.jar` is gone after the switch | The dashboard can't check uploads, so it always parks them | Upload a matching file for the new software. Switching back brings the old one back. |
| Nether or End are empty | Folder layout (section above) | In the Backups tab, restore the backup from right before the switch and check the folders by hand. |
| Start fails with "version not found" or similar | The software has no build for this Minecraft version | Pick another version. Happens mostly when "Version list unchecked" was shown. |
| World broken after switching to an older version | Minecraft can't downgrade worlds | Restore the backup from before the switch. The dashboard warns in red beforehand. |
| Spigot stays on "Starting" for a long time | BuildTools builds Spigot on the first start | Wait 5–10 minutes. If it fails, give it more RAM. Or use Paper, which loads every Spigot plugin. |
| Bukkit doesn't start | getbukkit.org no longer offers automatic downloads | Use Paper. Bukkit plugins run there unchanged. |
| Magma doesn't start | Magma is no longer developed; the dashboard starts its successor Ketting, 1.20.1 only | Use version 1.20.1. Otherwise Forge (mods only) or Paper (plugins only). |
| Forge or NeoForge take long on the first start | The installer runs once | Wait. From the second start on it's faster. |
| "Out of memory" in the log | Forge, NeoForge and Magma need more RAM | Set RAM to at least 4 GB in the settings. |
| Friends can't join ("mod rejections", wrong loader) | On Forge, NeoForge and Magma they need the same loader and mods | Download the modpack for friends with "Export mods only" and send it. It contains the right loader. On Paper & co. plain Minecraft is enough. |
| A plugin doesn't show up in the search | It isn't on Modrinth, or only for another software | Upload it as a `.jar`. |
| "Modrinth answered with 429" | Too many requests | The dashboard waits on its own. Otherwise try again a minute later. |
| A modpack server can't be switched | On modpack servers the pack decides the software | Create a new server with the software you want. |

What the server really did on start is in the Console tab or in `docker logs -f mc-<server-id>`. If nothing helps: switch back to the old software and restore the backup from before the switch. Then everything is as it was.
