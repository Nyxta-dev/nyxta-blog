---
status: accepted
---

# Interner Service-Trust für die Draw-API im Blog-CMS

`nyxta-blog` spricht für Listen, Ordner, Neuanlage und SVG-Export von **Drawings** über eine dedizierte interne HTTP-Schnittstelle mit `nyxcalidraw`, abgesichert durch ein gemeinsames Bearer-Secret (analog zu `NYXTA_SYNC_SECRET`) und Cluster-NetworkPolicy. Die Identität des handelnden Redakteurs wird anhand seiner angemeldeten E-Mail übergeben; `nyxcalidraw` erzwingt daraufhin serverseitig exakt dessen eigene **Space**-Berechtigungen (**Private** / **Team**). Das eingebettete Canvas-Modal im CMS nutzt dagegen im Browser direkt die normale SSO-Session von `draw.nyxta.dev` (same-site unter `nyxta.dev`).

## Considered Options

- **OAuth pro Redakteur („Mit Draw verbinden“)**: Erfordert ein separates Einmal-Koppeln und Token-Verwaltung pro Nutzer in `nyxta-blog`, obwohl beide Dienste im selben Cluster hinter demselben Keycloak-Realm laufen.
- **Manuelle Access Tokens**: Schlechte Redaktions-UX und unnötige manuelle Secret-Pflege.

## Consequences

- Null Einrichtungsaufwand für Redakteure im CMS, solange der Dienst per Env-Variablen konfiguriert ist.
- `nyxta-blog` darf niemals ohne gültige CMS-Session Anfragen weiterreichen und vertraut `nyxcalidraw` als alleinige Autorität dafür, ob ein Nutzer überhaupt Draw-Zugang hat oder den **Team**-Space sehen darf.
- Für das eingebettete Canvas-Iframe bleibt die Authentifizierung vollständig bei `draw.nyxta.dev` (kein Session-Minting durch `nyxta-blog`).
