# nyxta-blog

Minimales Blog- & Markdown-CMS für [nyxta.dev](https://nyxta.dev), gebaut in SvelteKit 5 nach dem Schweizer Redaktions-Raster ([DESIGN.md](./DESIGN.md)).

## Funktionen

- **Öffentlicher Blog:** Asymmetrische Titelseite mit fortlaufenden Ausgabennummern (`#01`, `#02`, …), Themenfilter, RSS-2.0-Feed (`/rss.xml`), Lesefortschrittsbalken und optionalem Dunkelmodus.
- **Redaktions-CMS (`/cms`):** Notion-ähnlicher Tiptap-Editor mit `/`-Slash-Menü, Auswahl-Toolbar, Tabellen, Checklisten, Codeblock-Sprache/Dateiname, optionalem Roh-Markdown- & Vorschau-Modus, hierarchischem Ordnerbaum (inkl. Drag & Drop), Bild-Upload per Einfügen/Drag-&-Drop (`/uploads/<id>`) und Tastenkürzel `Strg+S` / `Cmd+S`.
- **Zwei-Wege-Git-Sync (optional):** Synchronisiert Entwürfe (`drafts/…`) und veröffentlichte Beiträge (`posts/…`) inkl. Ordnerstruktur per GitHub API mit einem eigenen Content-Repository (`GIT_SYNC_REPO`, `GIT_SYNC_BRANCH`, `GIT_SYNC_TOKEN`). Rückweg **GitHub → CMS** über den signierten Push-Webhook (`/api/git-sync/webhook` mit `GIT_SYNC_WEBHOOK_SECRET`) sowie über die `Pull`/`Push`-Buttons im `/cms`.
- **Flexibler Speicher:** Läuft produktiv auf **PostgreSQL** (`DATABASE_URL`, inkl. Bild-Uploads in der DB für `readOnlyRootFilesystem: true`) und lokal ohne Einrichtung auf einer JSON-Datei (`./data/store.json`).
- **Sichere Anmeldung:** Ausschließlich über **Nyxta / Keycloak OIDC** (Authorization Code + PKCE S256 + Gruppenprüfung).
- **KI-Agenten & Markdown-First:** Jeder Beitrag ist direkt als Roh-Markdown mit YAML-Frontmatter unter `/posts/<slug>.md` sowie per `Accept: text/markdown` Content-Negotiation abrufbar; zusätzlich gibt es `/llms.txt` und `/llms-full.txt` sowie eine `AGENTS.md` für das Setup.
- **Selbst gehostete Schriften:** `Archivo`, `Source Serif 4` und `IBM Plex Mono` lokal eingebettet über `@fontsource` (keine externen Requests).
- **Impressum & Datenschutz (`/impressum`, `/datenschutz`):** Konfigurierbar über Umgebungsvariablen (`IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL`, optional `IMPRINT_PHONE`), damit keine Privatadressen im öffentlichen Repository landen.
- **Datenschutzfreundliche Webanalyse & CMS-Dashboard (optional, selbst gehostetes Umami):** Cookielose Reichweitenmessung über First-Party-Proxy (`/stats/script.js`, `/stats/api/send`) bei gesetzten `UMAMI_INTERNAL_URL` und `UMAMI_WEBSITE_ID`. Keine Drittanbieter-Verbindungen, keine Cookies, server- und clientseitige Respektierung von `DNT`/`Sec-GPC` sowie automatischer Ausschluss von `/cms` und angemeldeten Redakteuren. Mit `UMAMI_API_TOKEN` (oder `UMAMI_USERNAME`/`UMAMI_PASSWORD`) steht unter `/cms/analytics` zusätzlich ein natives Redaktions-Dashboard mit Zeitverlauf, Referrern, Technik-/Länder-Auswertung und direkter Verknüpfung zu allen Inhalten im CMS bereit.

## Schnellstart lokal

```bash
npm install
npm run dev
```

Öffne `http://localhost:5173` für den Blog und `http://localhost:5173/cms` für die Redaktion (Anmeldung über Nyxta OIDC; Konfiguration siehe `.env.example`).

## Betrieb mit Docker & PostgreSQL

```bash
docker build -t nyxta-blog .
docker run -p 3000:3000 \
  -e ORIGIN=https://nyxta.dev \
  -e PUBLIC_SITE_URL=https://nyxta.dev \
  -e DATABASE_URL=postgresql://blog:secret@postgres:5432/blog \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -e OIDC_ISSUER=https://keycloak.nyxta.dev/realms/cozy \
  -e OIDC_CLIENT_ID=blog \
  -e OIDC_CLIENT_SECRET=... \
  -e OIDC_ALLOWED_GROUPS=nyxta-blog,cozystack-cluster-admin \
  nyxta-blog
```

## Rechtschreibprüfung beim Tippen (optional)

Mit `LANGUAGETOOL_URL` prüft das CMS geänderte Absätze etwa eine Sekunde nach der letzten Eingabe über ein selbst gehostetes [LanguageTool](https://dev.languagetool.org/http-server). Rechtsklick, Kontextmenü-Taste oder `Umschalt+F10` auf einem markierten Wort öffnet Vorschläge, „Ignorieren“ (bis zum erneuten Öffnen des Beitrags) und das gemeinsame Wörterbuch. `Strg` + Rechtsklick öffnet immer das Browser-Menü. Ohne die Variable oder bei einem Ausfall bleibt die Prüfung des Browsers aktiv.

Dafür nötig:

- Ein LanguageTool-Container, zum Beispiel [`erikvl87/languagetool`](https://github.com/Erikvl87/docker-languagetool) (Port 8010), den nur das CMS erreicht. Der Dienst hat keine eigene Anmeldung.
- `LANGUAGETOOL_URL=http://languagetool:8010` für das CMS. Die öffentliche LanguageTool-API lehnt das CMS ab, damit keine Entwürfe den eigenen Server verlassen.
- Genug Arbeitsspeicher. Das Image startet mit höchstens 512 MB Heap (`Java_Xmx`). Ob das für Deutsch reicht, ist noch nicht getestet.

## Prüfungen

```bash
npm run check
npm test
npm run build
```
