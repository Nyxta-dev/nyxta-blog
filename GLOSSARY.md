# nyxta-blog

Minimalistisches Redaktions-Blog und Markdown-CMS für `nyxta.dev`. Veröffentlicht technische **Beiträge** als eigenständige HTML- und Markdown-Dokumente ohne Laufzeit-Abhängigkeit zu internen Redaktions-Werkzeugen wie **Draw**.

## Redaktion

**Beitrag**:
Ein technischer Artikel im Blog — entweder als unveröffentlichter Entwurf oder als veröffentlichte **Ausgabe**.
_Avoid_: Artikel, Post, Entry

**Ausgabe**:
Die fortlaufende Nummerierung eines veröffentlichten **Beitrags** (z. B. `#01`).
_Avoid_: Heft, Edition, Nummer

**Ordner**:
Ein hierarchischer Container im CMS, der **Beiträge** für die Redaktion und die Git-Ablage strukturiert.
_Avoid_: Kategorie, Verzeichnis, Tag

**Titelbild**:
Die prominente Kopfgrafik über einem **Beitrag** — entweder ein hochgeladenes Bild oder ein **Drawing-Snapshot**.
_Avoid_: Cover, Hero, Banner, Header-Bild

**Upload**:
Eine im Blog gespeicherte, unveränderliche Mediendatei, die in **Beiträgen** oder als **Titelbild** eingebunden wird.
_Avoid_: Anhang, Attachment, Asset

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
