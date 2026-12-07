# ADR-0003: Gemeinsames Inhaltsmodell und Git als einzige Quelle der Wahrheit

- **Status:** Angenommen
- **Datum:** 2026-12-07
- **Bezug:** Issues #3, #4, #8, #10, #13

## Kontext

`nyxta.dev` wächst von einem reinen Blog zu einer technischen Bibliothek mit sechs Inhaltstypen (`beitrag`, `glossar`, `use-case`, `regel`, `vorlage`, `leitfaden`). Gleichzeitig dürfen keine Inhalte, Themenkonfigurationen oder Verknüpfungen ausschließlich in der Datenbank existieren — bei einem vollständigen Verlust der Datenbank oder des Clusters muss die gesamte Website deterministisch aus dem Content-Repository (`Nyxta-dev/nyxta-blog-content`) wiederhergestellt werden können.

## Entscheidung

1. **Ein gemeinsames Datenmodell (`posts` + JSONB `meta`):**
   Alle sechs Inhaltstypen teilen eine gemeinsame Tabelle/Struktur mit `type`, `status` (`draft | review | published`), `topic`, `folder_id`, `tags`, `reviewed_at`, `review_interval`, `license`, `related`, `sources`, `ai_assist` sowie dem typisierten `meta`-Objekt:
   - `beitrag`: Pflichtfeld `excerpt` (Standardlizenz `CC-BY-SA-4.0`)
   - `glossar`: Pflichtfeld `short`; optional `aliases`, `en_term` (`CC-BY-SA-4.0`)
   - `use-case`: Pflichtfelder `data_sources`, `mitre_attack`, `severity`, `maturity`; optional `false_positives` (`CC-BY-SA-4.0`)
   - `regel`: Pflichtfelder `format`, `rule_file`, `tested_with`; optional `mitre_attack` (`Apache-2.0`)
   - `vorlage`: Pflichtfelder `download`, `audience` (`CC-BY-SA-4.0`)
   - `leitfaden`: Pflichtfeld `steps` (geordnete Slugs); optional `estimated_time` (`CC-BY-SA-4.0`)
   Bestandsinhalte ohne `type` gelten automatisch als `beitrag`.

2. **Validierung beim Git-Pull:**
   Bei `status: draft` sind leere Pflichtfelder erlaubt; bei `status: published` prüft der Validator (`validateContentRecord`) alle gemeinsamen und typspezifischen Pflichtfelder sowie die konfigurierte Themenliste (`topics.json`). Ungültige Dateien melden klare Fehler (`Datei (Feld): Grund`) und blockieren nicht den Sync gültiger Dateien.

3. **Git als einzige Quelle der Wahrheit:**
   - Veröffentlichte Inhalte liegen unter `posts/<ordner>/<slug>.md`, Entwürfe und `review`-Inhalte unter `drafts/<ordner>/<slug>.md`.
   - Konfigurierte Themen und ihre Reihenfolge liegen in `topics.json` im Repo-Wurzelverzeichnis (Standard-Fachgebiete: `SOC`, `Detection Engineering`, `Netzwerk`, `Incident Response`, `Compliance und Governance`).
   - Vorlagen- und Regeldateien liegen unter `downloads/` bzw. `rules/` und werden beim Sync in `repo_assets` gespiegelt.
   - Über `rebuildAllFromGit()` bzw. `POST /api/git-sync` mit `{ "direction": "rebuild" }` lässt sich die komplette Datenbank aus einem leeren Zustand neu aufbauen.

## Konsequenzen

- Neue Inhaltstypen und Filter (Thema, Ordner, Tag, Typ, MITRE ATT&CK) funktionieren identisch auf PostgreSQL und dem lokalen JSON-Fallback.
- Binäre CMS-Uploads und Drawing-Snapshots bleiben als eigenständige Backup-Schicht (`/api/backup/uploads` + PostgreSQL-Dump) gesichert, siehe `docs/notfallplan.md`.
