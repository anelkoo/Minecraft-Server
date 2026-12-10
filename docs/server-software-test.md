# Testliste: Server-Software

**Deutsch** · [English](en/server-software-test.md)

Damit prüfst du, ob jede Server-Software bei dir wirklich startet. Dauert etwa 45 Minuten, das meiste davon ist Warten.

## 1. Neue Version holen (2 Minuten)

Hast du das Projekt geklont, in seinem Ordner:
```bash
git pull
docker compose up -d --build
```
Nutzt du nur die `docker-compose.yml` mit dem fertigen Image:
```bash
docker compose pull
docker compose up -d
```
Danach http://localhost:8080 neu laden. Beim Anlegen eines Servers gibt es jetzt das Feld „Server-Software“.

## 2. Jede Software einmal starten

Leg für den Test einen eigenen Server an, nicht deinen richtigen. Für jede Zeile:
1. Server stoppen (falls er läuft).
2. Einstellungen → Server-Software → Software und Version wählen → „Wechseln …“.
3. Warten, bis das Backup durch ist, dann starten.
4. Warten, bis „Läuft“ dasteht, und mit dem genannten Client beitreten.
5. Ergebnis in die letzte Spalte schreiben.

| # | Software | Version | Vor dem Start hinzufügen (Mods-Tab) | Beitreten mit | Ergebnis |
|---|---|---|---|---|---|
| 1 | Paper | 1.21.4 | Plugin `LuckPerms` | normalem Minecraft | |
| 2 | Purpur | 1.21.4 | – (LuckPerms muss bleiben) | normalem Minecraft | |
| 3 | Vanilla | 1.21.4 | Datenpaket `Terralith` | normalem Minecraft | |
| 4 | Fabric | 1.21.4 | Mod `Lithium` | Fabric | |
| 5 | NeoForge | 1.21.1 | Mod `Just Enough Items` | Modpack für Freunde | |
| 6 | Forge | 1.20.1 | Mod `Just Enough Items` | Modpack für Freunde | |
| 7 | Magma (Ketting) | 1.20.1 | Mod `Just Enough Items` | Modpack für Freunde | |
| 8 | Spigot | 1.21.4 | Plugin `LuckPerms` | normalem Minecraft | erster Start 5–10 min |
| 9 | Bukkit | 1.21.4 | – | normalem Minecraft | startet vermutlich nicht |
| 10 | Paper → Fabric | 1.21.4 | – | Fabric | siehe unten |

Bei Zeile 10 vorher auf Paper im Nether einen Block setzen und schauen, ob er nach dem Wechsel auf Fabric noch da ist. Außerdem muss Lithium aus Zeile 4 automatisch zurückkommen.

## 3. Wenn etwas nicht klappt

Schick für jede kaputte Zeile:
- welche Zeile,
- die letzten ~50 Zeilen aus dem Tab Konsole (oder `docker logs --tail 50 mc-<server-id>`),
- die Ausgabe von `docker run --rm -v mcserver-data:/d alpine ls -a /d/servers/<server-id> /d/servers/<server-id>/mods /d/servers/<server-id>/plugins`.

Die Server-ID steht in der Adresszeile hinter `#/server/`. Wie man Probleme selbst behebt, steht in [server-software.md](server-software.md).
