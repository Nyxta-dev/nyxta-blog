# nyxta-blog

Minimalistisches Redaktions-Blog, Wissensbibliothek und Markdown-CMS für `nyxta.dev`. Veröffentlicht technische **Inhalte** (sechs Typen) als eigenständige HTML- und Markdown-Dokumente ohne Laufzeit-Abhängigkeit zu internen Redaktions-Werkzeugen wie **Draw**.

## Inhaltstypen

**Beitrag** (`beitrag`, `/posts`):
Ein technischer Artikel im Blog — entweder als Entwurf (`draft`), in Prüfung (`review`) oder als veröffentlichte **Ausgabe** (`published`). Pflichtfeld: `excerpt`.
_Avoid_: Artikel, Post, Entry

**Glossareintrag** (`glossar`, `/glossar`):
Eine knappe Begriffserklärung mit Pflichtfeld `short` sowie optionalen Synonymen (`aliases`) und englischem Fachbegriff (`en_term`). Veröffentlichte Begriffe werden im Fließtext automatisch verlinkt.

**Use Case** (`use-case`, `/use-cases`):
Ein dokumentiertes Erkennungsszenario mit Pflichtfeldern `data_sources`, `mitre_attack`, `severity`, `maturity` und optionalen `false_positives`.

**Regel** (`regel`, `/regeln`):
Eine konkrete Erkennungsregel (z. B. Sigma, EQL, KQL) mit Pflichtfeldern `format`, `rule_file`, `tested_with` und optionalem `mitre_attack`. Standardlizenz: `Apache-2.0`.

**Vorlage** (`vorlage`, `/vorlagen`):
Eine herunterladbare Arbeitsvorlage oder Checkliste mit Pflichtfeldern `download` und `audience`.

**Leitfaden** (`leitfaden`, `/leitfaden`):
Eine geführte Schritt-für-Schritt-Ansicht mit geordneter Slug-Liste `steps` und optionaler `estimated_time`.

## Redaktion

**Thema**:
Ein im CMS frei konfigurierbares Fachgebiet (in `topics.json` im Content-Repo versioniert). Vorgabe-Fachgebiete: `SOC`, `Detection Engineering`, `Netzwerk`, `Incident Response`, `Compliance und Governance`.

**Prüfdatum** (`reviewed_at` / `review_interval`):
Datum der letzten fachlichen Prüfung (`JJJJ-MM-TT`) und Prüfintervall (z. B. `6m`, `12m`, `24m`), aus dem eine überfällige Prüfung berechnet wird.

**Ausgabe**:
Die fortlaufende Nummerierung eines veröffentlichten **Beitrags** (z. B. `#01`).
_Avoid_: Heft, Edition, Nummer

**Änderungsentwurf** (`draft_revision`):
Eine unveröffentlichte Überarbeitung eines bereits veröffentlichten **Inhalts**, die im CMS bearbeitet, per `?preview=draft` in der Vorschau geprüft, verworfen oder gezielt live geschaltet werden kann, ohne die bestehende veröffentlichte Version vorzeitig zu verändern.

**Ordner**:
Ein hierarchischer Container im CMS, der **Beiträge** für die Redaktion und die Git-Ablage strukturiert.
_Avoid_: Kategorie, Verzeichnis, Tag

**Titelbild**:
Die prominente Kopfgrafik über einem **Beitrag** — entweder ein hochgeladenes Bild oder ein **Drawing-Snapshot**.
_Avoid_: Cover, Hero, Banner, Header-Bild

**Upload**:
Eine im Blog gespeicherte, unveränderliche Mediendatei, die in **Beiträgen** oder als **Titelbild** eingebunden wird.
_Avoid_: Anhang, Attachment, Asset

**Konnektor**:
Der MCP-Zugang unter `/mcp`, über den Claude und andere MCP-Clients im Namen eines Redakteurs arbeiten. Jeder Redakteur meldet ihn mit einem eigenen **Zugriffstoken** an.
_Avoid_: Plugin, Bot, Integration

**Zugriffstoken**:
Ein persönlicher, befristeter und widerrufbarer Schlüssel, der nur für den **Konnektor** gilt.
_Avoid_: API-Key, Passwort

## Draw-Integration

**Draw**:
Die selbst gehostete, für Blog-Leser private Nyxcalidraw-Instanz (`draw.nyxta.dev`), in der **Drawings** erstellt und bearbeitet werden.
_Avoid_: Whiteboard-Tool, Excalidraw-Server

**Drawing**:
Ein bearbeitbares Dokument in **Draw**, das dort in einem **Space** liegt und über seine ID eindeutig identifiziert wird.
_Avoid_: Diagramm, Skizze, Zeichnung

**Space**:
Der Sichtbarkeitsbereich eines **Drawings** in **Draw**: **Private** (nur für den Ersteller sichtbar) oder **Team** (für alle berechtigten Mitglieder sichtbar).
_Avoid_: Workspace, Bereich, Shared

**Drawing-Snapshot**:
Ein als statisches Bild eingefrorener Stand eines **Drawings**, der als unveränderlicher **Upload** in einem **Beitrag** oder als **Titelbild** gespeichert wird und optional auf sein Quell-**Drawing** zurückverweist, damit Redakteure ihn später nachbearbeiten und neu aufnehmen können.
_Avoid_: Live-Diagramm, Embed, verlinktes Bild
