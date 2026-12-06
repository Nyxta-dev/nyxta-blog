# nyxta-blog

Minimales Blog- & Markdown-CMS für [nyxta.dev](https://nyxta.dev), gebaut in SvelteKit 5 nach dem Schweizer Redaktions-Raster ([DESIGN.md](./DESIGN.md)).

## Funktionen

- **Öffentlicher Blog:** Asymmetrische Titelseite mit fortlaufenden Ausgabennummern (`#01`, `#02`, …), Themenfilter, RSS-2.0-Feed (`/rss.xml`), Lesefortschrittsbalken und optionalem Dunkelmodus.
- **Minimales Redaktions-CMS (`/cms`):** Split-Markdown-Editor mit Live-Vorschau, Entwurf-/Veröffentlichen-Status, Drag-&-Drop-Bild-Upload (`/uploads/<id>`), Tastenkürzel `Strg+S` / `Cmd+S`.
- **Flexibler Speicher:** Läuft produktiv auf **PostgreSQL** (`DATABASE_URL`, inkl. Bild-Uploads in der DB für `readOnlyRootFilesystem: true`) und lokal ohne Einrichtung auf einer JSON-Datei (`./data/store.json`).
- **Sichere Anmeldung:** **Keycloak / OIDC** (Authorization Code + PKCE S256 + Gruppenprüfung) sowie optionaler lokaler Login für Entwicklung oder Standalone-Betrieb.
- **KI-Agenten & Markdown-First:** Jeder Beitrag ist direkt als Roh-Markdown mit YAML-Frontmatter unter `/posts/<slug>.md` sowie per `Accept: text/markdown` Content-Negotiation abrufbar; zusätzlich gibt es `/llms.txt` und `/llms-full.txt` sowie eine `AGENTS.md` für das Setup.
- **Selbst gehostete Schriften:** `Archivo`, `Source Serif 4` und `IBM Plex Mono` lokal eingebettet über `@fontsource` (keine externen Requests).
- **Impressum & Datenschutz (`/impressum`, `/datenschutz`):** Konfigurierbar über Umgebungsvariablen (`IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL`, optional `IMPRINT_PHONE`), damit keine Privatadressen im öffentlichen Repository landen.

## Schnellstart lokal

```bash
npm install
npm run dev
```

Öffne `http://localhost:5173` für den Blog und `http://localhost:5173/cms` für die Redaktion (lokaler Standard-Login: `cedric@nyxta.dev` / `changeme-dev`, konfigurierbar über `.env`, siehe `.env.example`).

## Betrieb mit Docker & PostgreSQL

```bash
docker build -t nyxta-blog .
docker run -p 3000:3000 \
  -e ORIGIN=https://nyxta.dev \
  -e PUBLIC_SITE_URL=https://nyxta.dev \
  -e DATABASE_URL=postgresql://blog:secret@postgres:5432/blog \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -e OIDC_ONLY=true \
  -e OIDC_ISSUER=https://keycloak.nyxta.dev/realms/cozy \
  -e OIDC_CLIENT_ID=blog \
  -e OIDC_CLIENT_SECRET=... \
  -e OIDC_ALLOWED_GROUPS=nyxta-blog,cozystack-cluster-admin \
  nyxta-blog
```

## Prüfungen

```bash
npm run check
npm test
npm run build
```
