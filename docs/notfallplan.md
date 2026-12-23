# Notfallplan & Wiederherstellung — nyxta.dev

Kurzleitfaden für Ausfallszenarien, Datensicherung und vollständige Wiederherstellung von `nyxta.dev` (Issue #13).

## Grundprinzip

- **Quelle der Wahrheit für Inhalte:** Git-Repository `Nyxta-dev/nyxta-blog-content` (`posts/`, `drafts/`, `topics.json`, `downloads/`, `rules/`).
- **Quelle der Wahrheit für Code & Deployments:** `Nyxta-dev/nyxta-blog` (`main` -> `deploy`-Branch -> Flux).
- **Zusätzliche persistente Daten:** Binäre CMS-Uploads und Drawing-Snapshots in der PostgreSQL-Tabelle `uploads` sowie das gemeinsame CMS-Wörterbuch in `spelling_words` (bzw. `./data/store.json` im lokalen Modus). Beide werden nicht per Git-Sync gesichert und gehen bei einem reinen Neuaufbau aus Git ohne Datenbank-Backup verloren.

## Zuständigkeiten & Zielwerte

- **Verantwortlich:** Redaktion / Betrieb (Cedric & Tom).
- **RPO (Inhalte):** 0 Minuten (jeder veröffentlichte Stand liegt versioniert im Git-Repository).
- **RPO (Uploads & Drawing-Snapshots):** 24 Stunden (tägliche Sicherung der PostgreSQL-Datenbank / Upload-Exporte).
- **RTO (Vollständige Wiederherstellung):** < 30 Minuten.

## Regelmäßige Sicherung (Uploads & Drawing-Snapshots)

1. **PostgreSQL-Backup (täglich automatisiert im Cluster):**
   Täglicher `pg_dump` der Datenbank inklusive Tabelle `uploads` (enthält alle hochgeladenen Bilder, Vorlagen-Uploads und eingefrorenen SVG-Drawing-Snapshots) auf verschlüsselten Off-Cluster-Speicher (`dd1-nas-01` / S3).
2. **Zusätzlicher JSON-Export der Uploads (manuell oder per Cron):**
   Authentifizierter Abruf über `GET /api/backup/uploads` speichert alle Uploads inkl. Drawing-Metadaten (`draw_drawing_id`, `draw_crop`, `source_kind`) in einer portablen JSON-Datei.

## Ausfallszenarien & Wiederherstellung

### Szenario 1: Datenbankverlust oder korrupter Store (`store.json` / PostgreSQL)

1. Leere PostgreSQL-Datenbank bereitstellen (oder lokale `data/store.json` entfernen und `DISABLE_SEED=true` setzen).
2. Anwendung starten — Schema (`topics`, `folders`, `posts`, `uploads`, `repo_assets`, `sessions`, `post_comments`) wird beim Boot automatisch angelegt.
3. **Vollständigen Neuaufbau aus Git anstoßen:**
   - Im CMS anmelden und über die API `POST /api/git-sync` mit Body `{"direction": "rebuild"}` auslösen (oder per `rebuildAllFromGit()`).
   - Dabei werden `topics.json`, alle Ordner, alle sechs Inhaltstypen (`posts/` & `drafts/`) sowie `downloads/` und `rules/` vollständig aus Git neu aufgebaut.
4. **Uploads & Drawing-Snapshots wiederherstellen:**
   - Entweder PostgreSQL-Backup der Tabelle `uploads` einspielen (`pg_restore -t uploads ...`), **oder**
   - JSON-Upload-Backup über `POST /api/backup/uploads` zurückspielen.
5. **Funktionsprüfung:**
   - `GET /healthz` liefert `200 OK`.
   - Stichprobe aller Bereiche (`/posts`, `/glossar`, `/use-cases`, `/regeln`, `/vorlagen`, `/leitfaden`, `/suche`, `/llms.txt`).
   - Stichprobe eines Drawing-Snapshots (`/uploads/<id>`) und eines Vorlagen-Downloads (`/downloads/<datei>`).

### Szenario 2: Verlust des GitHub-Tokens oder Webhook-Ausfall

1. Neues Fine-Grained Personal Access Token mit Lese-/Schreibrecht auf `Nyxta-dev/nyxta-blog-content` (`Contents: Read and write`) erzeugen und Secret `GIT_SYNC_TOKEN` aktualisieren.
2. Falls Webhooks verpasst wurden, im CMS einmalig **Pull** ausführen (`POST /api/git-sync` mit `{"direction": "pull"}`), um alle zwischenzeitlichen Commits nachzuziehen.

### Szenario 3: Ausfall der Draw-Instanz (`draw.nyxta.dev`)

- **Auswirkung auf Leser:** Keine. Alle Diagramme sind als statische Drawing-Snapshots in `uploads` eingefroren (ADR-0001).
- **Auswirkung auf Redaktion:** Bestehende Artikel bleiben bearbeitbar; lediglich das Neurendern von Drawings pausiert, bis `draw.nyxta.dev` wieder erreichbar ist.

### Szenario 4: Konnektor-Token abgeflossen oder Zugang entzogen

- Ein einzelnes Token widerruft die Person selbst im CMS unter „Konnektor-Tokens“.
- Alle Tokens einer Person sperren: `DELETE FROM api_tokens WHERE author_handle = '…'`. Das ist auch nötig, wenn jemand den CMS-Zugang verliert, sonst gelten die Tokens bis zu 90 Tage weiter.

## Durchgespielte Wiederherstellungsprobe

- **Datum:** 2026-12-07
- **Umfang:** Vollständige Wiederherstellung aus leerem Store (`clearContentForRebuild()` -> `rebuildAllFromGit()` -> `restoreUploadsBackup()`) inkl. `topics.json`, allen sechs Inhaltstypen, Rückverweisen, Leitfaden-Schritten, `downloads/`- & `rules/`-Dateien und Drawing-Snapshots sowie Live-Funktionsprüfung des Produktions-Builds (`build/index.js`) auf `/healthz`, allen sechs Bereichs-URLs, `/suche`, `/impressum`, `/datenschutz`, `/partnerhinweise`, `/llms.txt`, `/llms-full.txt`, `/rss.xml`, `/sitemap.xml` und `Accept: text/markdown`.
- **Dauerhafte Absicherung:** Derselbe Ablauf ist zusätzlich als automatisierter Integrationstest in `src/lib/server/library.test.ts` und `src/lib/server/contentPage.test.ts` verankert und läuft bei jedem CI-Durchlauf mit.
