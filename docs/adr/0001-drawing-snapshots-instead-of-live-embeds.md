---
status: accepted
---

# Eingefrorene Drawing-Snapshots statt Live-Embeds

Ein **Drawing** aus **Draw** wird beim Einfügen in einen **Beitrag** oder als **Titelbild** nicht live aus `draw.nyxta.dev` geladen oder per `<iframe>` eingebettet, sondern serverseitig als SVG-**Drawing-Snapshot** exportiert und als unveränderlicher **Upload** in `nyxta-blog` gespeichert. Im Markdown steht gewöhnliches Standard-Markdown (`![Alt](/uploads/<id>.svg)`); die Rückverknüpfung zur Quell-`drawingId` liegt an den Upload-Metadaten, und jede Aktualisierung im CMS erzeugt einen neuen unveränderlichen **Upload** nur für den aktuellen **Beitrag**.

## Considered Options

- **Live-Referenz / Server-Proxy**: Veröffentlichte **Beiträge** würden sich bei späteren Änderungen in **Draw** stillschweigend mitverändern oder bei Löschung/Downtime brechen.
- **Öffentliches interaktives `<iframe>`-Embed**: Würde `draw.nyxta.dev` für Blog-Leser öffnen, fremdes JavaScript in den Blog ziehen und reines Markdown (`/posts/<slug>.md`, `/llms.txt`, RSS, Git-Sync) durchbrechen.
- **Eigene Markdown-Syntax** (z. B. `:::drawing{...}`): Würde die Portabilität der Markdown-Ausgabe und des Git-Syncs zerstören.

## Consequences

- `draw.nyxta.dev` bleibt für öffentliche Blog-Leser vollständig privat; der öffentliche Blog hat null Laufzeit-Abhängigkeit zu **Draw**.
- `/uploads/[id]` behält `Cache-Control: immutable`, andere **Beiträge** mit demselben **Drawing** werden bei einer Aktualisierung nicht versehentlich verändert.
- Im Dark Mode von `nyxta-blog` werden **Drawing-Snapshots** per Excalidraw-CSS-Filter (`invert(93%) hue-rotate(180deg)`) angepasst; eingebettete Rasterfotos innerhalb eines **Drawings** würden dabei mitinvertiert (bewusst in Kauf genommen zugunsten einer einzelnen Datei pro Snapshot).
