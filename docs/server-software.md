# Server-Software wechseln

**Deutsch** · [English](en/server-software.md)

Jeder Server läuft mit einer Server-Software. Du wählst sie beim Anlegen und kannst sie später im Tab **Einstellungen → Server-Software und Version** wechseln, solange der Server gestoppt ist. Dort änderst du auch nur die Minecraft-Version.

| Software | Lädt | Freunde brauchen | Hinweis |
|---|---|---|---|
| Fabric | Mods | Fabric + dieselben Mods | Standard, auch für alte Server |
| Forge | Mods | Forge + dieselben Mods | mindestens 4 GB RAM |
| NeoForge | Mods | NeoForge + dieselben Mods | mindestens 4 GB RAM |
| Vanilla | nur Datenpakete | normales Minecraft | |
| Paper | Plugins | normales Minecraft | lädt auch Spigot- und Bukkit-Plugins |
| Purpur | Plugins | normales Minecraft | lädt auch Paper-, Spigot- und Bukkit-Plugins |
| Spigot | Plugins | normales Minecraft | experimentell: erster Start baut Spigot, 5–10 Minuten |
| Bukkit | Plugins | normales Minecraft | experimentell: startet meist nicht, siehe unten |
| Magma (Ketting) | Forge-Mods + Plugins | Forge + dieselben Mods | experimentell: nur Minecraft 1.20.1 |

„Bucket“ und „Spiggot“ meinen Bukkit und Spigot.

## Wie es funktioniert

Das Docker-Image `itzg/minecraft-server` kann alle Programme oben installieren. Das Dashboard setzt beim Start nur die Variable `TYPE` (z.B. `PAPER`) und lädt das Image keine Server-Jars selbst herunter. Welche Software welche Variablen bekommt, steht an einer Stelle: in der Tabelle `LOADERS` in [`dashboard/src/loaders.ts`](../dashboard/src/loaders.ts). Mod-Suche, Prüfung vor dem Start und Modpack für Freunde lesen alle aus dieser Tabelle.

- **Versionen:** Die Liste der Minecraft-Versionen kommt von der jeweiligen Software (Fabric-Meta, Forge-Promotions, NeoForge-Maven, Paper- und Purpur-API, für Vanilla/Spigot/Bukkit die Mojang-Liste). Ist eine dieser Seiten nicht erreichbar, zeigt das Dashboard Mojangs Liste und schreibt „Versionsliste ungeprüft“ dazu.
- **Mods und Plugins:** Die Modrinth-Suche zeigt nur, was auf der Software des Servers läuft. Bei Paper sucht sie Plugins für Paper, Spigot und Bukkit. Hochgeladene `.jar`-Dateien laufen bei Mod-Loadern als Mods, bei Plugin-Servern und Magma als Plugins.
- **Modpacks** gibt es nur für Fabric, Forge und NeoForge.
- **Alte Server** ohne Eintrag laufen weiter mit Fabric. Es muss nichts umgestellt werden.

## Was beim Wechseln passiert

Der Knopf „Wechseln …“ fragt einmal nach und zeigt, was passieren wird. Danach, in dieser Reihenfolge:

1. **Backup** des ganzen Servers, wie beim Stoppen. Schlägt es fehl, wird nicht gewechselt und der Fehler steht in der Übersicht.
2. **Parken:** Mods und Plugins, die auf der neuen Software nicht laufen, alle hochgeladenen `.jar`-Dateien und die ausgepackten Modpacks kommen in einen Parkplatz für die alte Software. Client-Mods für Freunde werden nur geparkt, wenn die Freunde einen anderen Loader brauchen (z.B. Fabric → Forge). Was auf beiden läuft, bleibt (Paper → Purpur behält alle Plugins).
3. **Zurückholen:** Stand für die neue Software schon etwas auf dem Parkplatz, kommt es zurück. Fabric → Paper → Fabric endet also mit denselben Mods wie vorher.
4. **Dateien:** Die `.jar`-Dateien in `mods/` und `plugins/` wandern nach `mods.<alte-software>/` bzw. `plugins.<alte-software>/`. Sie sind nicht in Backups, weil der Server sie beim Start neu lädt. Ordner mit Plugin-Daten wie `plugins/LuckPerms/` bleiben, wo sie sind.
5. **Nether und End:** Paper, Purpur, Spigot, Bukkit und Magma speichern sie in `world_nether/` und `world_the_end/`, die anderen in `world/`. Von Vanilla-Art zu Paper-Art zieht Paper sie beim ersten Start selbst um. In die andere Richtung verschiebt das Dashboard `world_nether/DIM-1` nach `world/DIM-1` und `world_the_end/DIM1` nach `world/DIM1`. Liegt dort schon etwas (ein alter Stand), wird es in `DIM-1.alt-<Zeit>` umbenannt und nicht gelöscht.

Was beim Wechsel geparkt wurde und was zurückkam, steht im Hinweis unten rechts.

## Probleme beheben

| Problem | Ursache | Was du tust |
|---|---|---|
| Server stürzt nach dem Wechsel ab, im Log steht eine Mod | Die Mod gibt es nicht für diese Software oder Version | Vor jedem Start prüft das Dashboard die Liste und zeigt Unpassendes mit „Entfernen“-Knopf. Entfernen, neu starten. |
| Eine hochgeladene `.jar` fehlt nach dem Wechsel | Uploads kann das Dashboard nicht prüfen, deshalb parkt es sie immer | Passende Datei für die neue Software hochladen. Beim Zurückwechseln kommt die alte wieder. |
| Nether oder End sind leer | Ordner-Layout (Abschnitt oben) | Im Tab Backups das Backup von direkt vor dem Wechsel zurückspielen und die Ordner von Hand prüfen. |
| Start bricht mit „version not found“ o.ä. ab | Die Software hat für diese Minecraft-Version keinen Build | Andere Version wählen. Passiert vor allem, wenn „Versionsliste ungeprüft“ dastand. |
| Welt kaputt nach dem Wechsel auf eine ältere Version | Minecraft kann Welten nicht herabstufen | Backup von vor dem Wechsel zurückspielen. Das Dashboard warnt vorher rot. |
| Spigot bleibt lange auf „startet“ | BuildTools baut Spigot beim ersten Start | 5–10 Minuten warten. Bricht es ab, mehr RAM geben. Oder Paper nehmen, das lädt alle Spigot-Plugins. |
| Bukkit startet nicht | getbukkit.org liefert keine automatischen Downloads mehr | Paper nehmen. Bukkit-Plugins laufen dort ohne Änderung. |
| Magma startet nicht | Magma wird nicht mehr entwickelt, das Dashboard startet den Nachfolger Ketting, nur für 1.20.1 | Version 1.20.1 nehmen. Sonst Forge (nur Mods) oder Paper (nur Plugins). |
| Forge oder NeoForge brauchen beim ersten Start lange | Der Installer läuft einmal | Warten. Ab dem zweiten Start geht es schneller. |
| „Out of memory“ im Log | Forge, NeoForge und Magma brauchen mehr RAM | In den Einstellungen RAM auf mindestens 4 GB setzen. |
| Freunde kommen nicht rein („mod rejections“, falscher Loader) | Bei Forge, NeoForge und Magma brauchen sie denselben Loader und dieselben Mods | Mit „Nur Mods exportieren“ das Modpack für Freunde laden und schicken. Es enthält den richtigen Loader. Bei Paper & Co. reicht normales Minecraft. |
| Ein Plugin taucht in der Suche nicht auf | Es steht nicht auf Modrinth oder nur für eine andere Software | Als `.jar` hochladen. |
| „Modrinth antwortet mit 429“ | Zu viele Anfragen | Das Dashboard wartet von selbst. Sonst eine Minute später nochmal. |
| Modpack-Server lässt sich nicht umstellen | Bei Modpack-Servern bestimmt das Pack die Software | Neuen Server mit der gewünschten Software anlegen. |

Was der Server beim Start wirklich gemacht hat, steht im Tab Konsole oder in `docker logs -f mc-<server-id>`. Wenn gar nichts hilft: Wechsel zurück auf die alte Software und das Backup von vor dem Wechsel zurückspielen. Damit ist alles wie vorher.
