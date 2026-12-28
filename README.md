# nyxta-blog

Minimales Blog- & Markdown-CMS für [nyxta.dev](https://nyxta.dev), gebaut in SvelteKit 5 nach dem Schweizer Redaktions-Raster ([DESIGN.md](./DESIGN.md)).

## Funktionen

- **Öffentliche Wissensbibliothek & Blog:** Sechs Inhaltstypen (`beitrag`, `glossar`, `use-case`, `regel`, `vorlage`, `leitfaden`) mit eigenen Bereichsrouten (`/posts`, `/glossar`, `/use-cases`, `/regeln`, `/vorlagen`, `/leitfaden`), kombinierter Suche (`/suche`), Glossar von A bis Z mit Buchstabenleiste und Suche nach Synonymen und englischen Namen, fortlaufenden Ausgabennummern (`#01`, `#02`, …), automatischer Glossar-Verlinkung mit Kurzdefinition als Karte im Text, RSS-2.0-Feed (`/rss.xml`), mitlaufendem Inhaltsverzeichnis (auf Handys als Leiste am oberen Rand), Lesefortschrittsbalken und optionalem Dunkelmodus.
- **Redaktions-CMS (`/cms`):** Notion-ähnlicher Tiptap-Editor mit `/`-Slash-Menü, Auswahl-Toolbar, Tabellen, Checklisten, Codeblock-Sprache/Dateiname, Roh-Markdown- & Vorschau-Modus, hierarchischem Datei-Explorer (Ordner & Einträge per Drag & Drop), Update-Entwürfen (`draft_revision`) für veröffentlichte Inhalte, optionaler KI-Rechtschreibprüfung, Bild-Upload per Einfügen/Drag-&-Drop (`/uploads/<id>`) und Tastenkürzel `Strg+S` / `Cmd+S`.
- **Draw-Integration (optional):** Eingebettetes Diagramm-Modal über [Nyxcalidraw](https://draw.nyxta.dev) (`/embed/draw/$id`, konfigurierbar via `DRAW_PUBLIC_URL` und `DRAW_INTERNAL_SECRET`) zum Erstellen und Einfügen unveränderlicher SVG-Drawing-Snapshots direkt in Beiträge (ADR-0001, ADR-0002).
- **Zwei-Wege-Git-Sync (optional):** Synchronisiert Entwürfe (`drafts/…`) und veröffentlichte Beiträge (`posts/…`) inkl. Ordnerstruktur per GitHub API mit einem eigenen Content-Repository (`GIT_SYNC_REPO`, `GIT_SYNC_BRANCH`, `GIT_SYNC_TOKEN`). Rückweg **GitHub → CMS** über den signierten Push-Webhook (`/api/git-sync/webhook` mit `GIT_SYNC_WEBHOOK_SECRET`) sowie über die `Pull`/`Push`-Buttons im `/cms`.
- **Flexibler Speicher:** Läuft produktiv auf **PostgreSQL** (`DATABASE_URL`, inkl. Bild-Uploads in der DB für `readOnlyRootFilesystem: true`) und lokal ohne Einrichtung auf einer JSON-Datei (`./data/store.json`).
- **Sichere Anmeldung:** Ausschließlich über **Nyxta / Keycloak OIDC** (Authorization Code + PKCE S256 + Gruppenprüfung).
- **Markdown für Agenten und Feedreader.** Öffentliche Inhalte sind als `/<bereich>/<slug>.md` und mit `Accept: text/markdown` verfügbar. `/llms.txt` verzeichnet sichtbare Bereiche und Links. `/llms-full.txt` enthält die vollständigen öffentlichen Texte.
- **Selbst gehostete Schriften:** `Montserrat` und `IBM Plex Mono` lokal eingebettet über `@fontsource` (keine externen Requests).
- **Impressum & Datenschutz (`/impressum`, `/datenschutz`):** Konfigurierbar über Umgebungsvariablen (`IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL`, optional `IMPRINT_PHONE`), damit keine Privatadressen im öffentlichen Repository landen.
- **Datenschutzfreundliche Webanalyse & CMS-Dashboard (optional, selbst gehostetes Umami):** Cookielose Reichweitenmessung über First-Party-Proxy (`/stats/script.js`, `/stats/api/send`) bei gesetzten `UMAMI_INTERNAL_URL` und `UMAMI_WEBSITE_ID`. Keine Drittanbieter-Verbindungen, keine Cookies, server- und clientseitige Respektierung von `DNT`/`Sec-GPC` sowie automatischer Ausschluss von `/cms` und angemeldeten Redakteuren. Mit `UMAMI_API_TOKEN` (oder `UMAMI_USERNAME`/`UMAMI_PASSWORD`) steht unter `/cms/analytics` zusätzlich ein natives Redaktions-Dashboard mit Zeitverlauf, Referrern, Technik-/Länder-Auswertung und direkter Verknüpfung zu allen Inhalten im CMS bereit.

## Arbeiten in der Redaktion

In der oberen Zeile stehen der Veröffentlichungsstatus, der Speicherstand und die Aktionen zum Speichern und Veröffentlichen. Darunter wechselst du zwischen Editor, Markdown und Vorschau oder öffnest Kommentare und Details. Auf kleinen Bildschirmen sind die Werkzeuge als Symbole erreichbar.

„+ Titelbild“ und „Titelbild bearbeiten“ öffnen direkt den Bildbereich in den Beitragsdetails. Die Startseite, die Artikelseite und das CMS zeigen Draw-Zeichnungen vollständig an und passen ihren Kontrast im Dunkelmodus an. Das gilt auch nach dem Lösen der Draw-Verknüpfung. Die Bilddatei bleibt unverändert.

Veröffentlichte Use-Case- und Regel-Einträge lassen sich als eigener Absatz über `::embed[use-case/<slug>]` oder `::embed[regel/<slug>]` (oder im Slash-Menü über `/use-case` und `/regel`) direkt in Beiträge einbetten. Entwürfe erscheinen dabei nur in der CMS-Vorschau, nicht auf öffentlichen Seiten.

### Adresse eines Beitrags ändern

Ändert sich der URL-Slug eines Beitrags, der schon öffentlich war, leitet die alte Adresse nach dem Veröffentlichen dauerhaft (HTTP 301) auf die neue weiter, auch als `.md`. Die alten Adressen stehen in den Beitragsdetails und lassen sich dort entfernen. Im Content-Repo stehen sie als `old_slugs` im Frontmatter. Wer eine Datei direkt im Repo umbenennt, trägt den alten Slug dort selbst ein. Alte Adressen gelten als vergeben, ein vorhandener Beitrag hat aber immer Vorrang.

## Strukturierte Daten

Die öffentlichen Seiten liefern JSON-LD direkt im HTML. Die Startseite enthält `WebSite`, sichtbare Bereichs- und Detailseiten eine `BreadcrumbList` und veröffentlichte Beiträge zusätzlich `BlogPosting` mit der vorhandenen Autorenzeile und gegebenenfalls dem Titelbild. Entwürfe, Änderungsvorschauen und ausgeblendete Bereiche erhalten diese Auszeichnung nicht.

Bei exakter Übereinstimmung des Namens mit einem Profil auf der Kontaktseite verlinken Autorenzeile und `author.url` dasselbe öffentliche Profil. Ohne passendes Profil oder echtes Titelbild entfällt die jeweilige optionale Angabe im JSON-LD.

## Öffentliche Auslieferung

- Die Markdown-Adresse folgt der Rubrik des Beitrags. Für andere Rubriken liefert der Server bei öffentlichen Inhalten HTTP 301 und erhält Dateiendung und Query. Jede öffentliche Markdown-Einzelansicht nennt die absolute HTML-Adresse im HTTP-Header `Link` mit `rel="canonical"`. Das Frontmatter bleibt unverändert.
- Die Startseite verweist auf den vollständigen Markdown-Index. Die Detailansicht verweist auf ihre eigene Markdown-Datei. An derselben URL lassen sich HTML und Markdown mit `Accept` auswählen.
- Für lokale SVG-Titelbilder erzeugt `/social/<slug>.png` eine PNG-Vorschau für Open Graph und X. Der Server prüft bei jedem Abruf die öffentliche Sichtbarkeit. Schriften und Grafik werden im Speicher verarbeitet. Es gibt keine externen Bildabrufe und keine neuen Uploads. Bei unlesbaren Grafiken oder SVGs über 2 MiB dient `/og-default.png` als Ersatz.
- Anonyme GET-Anfragen können HTML, Markdown, XML und SVG mit Gzip abrufen. Caches müssen `Vary` für `Accept` und `Accept-Encoding` beachten. CMS, API und private Antworten bleiben von dieser Komprimierung ausgenommen.

## Schnellstart lokal

```bash
npm install
npm run dev
```

Öffne `http://localhost:5173` für den Blog und `http://localhost:5173/cms` für die Redaktion (Anmeldung über Nyxta OIDC; Konfiguration siehe `.env.example`).

## Textvorschläge und Claude in Kommentaren

Wer im CMS eine Textstelle kommentiert oder auf so einen Kommentar antwortet, kann mit „Text vorschlagen“ eine neue Formulierung mitschicken, auch ohne Begründung. Ein Vorschlag in einer Antwort löst den bisherigen ab, frühere bleiben im Verlauf lesbar. Den Text ändert erst ein Klick auf „Vorschlag übernehmen“, und nur wenn die Stelle noch so im Text steht.

Mit `OPENROUTER_API_KEY` gibt es beim Antworten auf einen Kommentar mit Textstelle neben „Senden“ den Knopf „Claude fragen“. Er speichert die Antwort und lässt Claude im selben Kommentar antworten, auf Wunsch mit einem neuen Vorschlag. Den Text ändert erst ein Klick auf „Vorschlag übernehmen“. Das Modell steht in `OPENROUTER_CLAUDE_MODEL` (Standard: `anthropic/claude-sonnet-5.6`), die KI-Rechtschreibprüfung nutzt weiter `OPENROUTER_MODEL`.

**KI-Aufträge mit `@claude`:**

- **Im Beitragstext** `@claude` und ein Leerzeichen tippen. Es öffnet sich ein Feld für die Anweisung, „Enter“ legt sie als wartenden Kommentar am Satz davor an. Für eine markierte Stelle geht das über „KI-Auftrag“ oder Strg+Alt+J. Mit Esc bleibt alles als normaler Text stehen, dann warnt das CMS, bis er entfernt ist.
- **In Kommentaren und Antworten** zu einer Textstelle antwortet Claude nach dem Absenden sofort, wenn der Text mit `@claude` beginnt.
- **„KI-Aufträge bearbeiten“** im Kommentar-Panel arbeitet alle offenen Aufträge des Beitrags nacheinander ab. Was scheitert, bleibt mit einer Meldung offen.

Eingefügter Text, Code, Links, E-Mail-Adressen und Kommentare über den Konnektor lösen nichts aus.

**Links suchen:** Steht im Auftrag selbst „Link“, „Quelle“, „suchen“ oder „recherchieren“, darf Claude im Web suchen, zum Beispiel „Link raussuchen“. Passt ein Treffer eindeutig, nennt die Antwort Titel und Adresse der Quelle und schlägt den Link für die Textstelle vor. Der sichtbare Text kann dabei gleich bleiben. Der Link liegt auf der ganzen Stelle, für einen einzelnen Namen also nur diesen markieren. Der Server lässt nur öffentliche `https://`-Adressen zu, die wirklich aus der Suche stammen, und ruft sie nicht selbst ab. Ohne eindeutigen Treffer gibt es keinen Link. Adressen und CVE-Nummern unbekannter Herkunft entfernt der Server aus der Antwort. Die Adresse steht vor dem Übernehmen am Vorschlag und lässt sich dort öffnen.

**Kosten und Datenschutz:** Jede Frage und jeder Auftrag ist eine bezahlte Anfrage, möglich sind 30 pro Person und Stunde. An OpenRouter und den Modellanbieter gehen die Textstelle, je rund 600 Zeichen davor und danach, der aktuelle Vorschlag und der Verlauf dieses Kommentars. Bei kurzen Beiträgen kann das der ganze Text sein. Autorennamen werden nicht mitgeschickt, Namen im Kommentartext schon.

Für Aufträge mit Websuche gilt zusätzlich eine Grenze von 10 pro Person und Stunde, mit höchstens zwei Suchen je Auftrag. Eine Suche über OpenRouter mit Exa kostet laut [Preisliste](https://openrouter.ai/docs/guides/features/server-tools/web-search) 0,007 US-Dollar (Stand Dezember 2026), dazu kommen die Tokens für die Treffer. An den Suchdienst geht nur die Suchanfrage, die Claude selbst formuliert, nicht der Entwurf. Sie kann aber Begriffe aus der Textstelle enthalten.

## Regeln und Vorschläge für Metadaten

Die Regeln für Titel, Kurzbeschreibung, Slug, Tags und Verknüpfungen stehen in `src/lib/metadataRules.ts`, die für Quellen in `src/lib/sources.ts`. Das CMS zeigt Verstöße als Hinweise, auch ohne `OPENROUTER_API_KEY`. Hinweise blockieren weder Speichern noch Veröffentlichen. Der MCP-Konnektor nutzt sie für Titel, Tags und Verknüpfungen.

Mit `OPENROUTER_API_KEY` holt „Vorschläge holen“ in den Beitragsdetails Vorschläge von Claude für Kurzbeschreibung, Thema, Tags, Slug, verwandte Inhalte und Quellen. Jeder steht mit Begründung beim passenden Feld und wird einzeln übernommen oder abgelehnt. Gespeichert wird erst wie bei jeder anderen Änderung. Der Server verwirft, was gegen die Regeln verstößt. Themen kommen nur aus der Themenliste, vorhandene Tags haben Vorrang, verwandte Inhalte sind immer veröffentlichte Beiträge. War ein Beitrag schon einmal öffentlich, bleibt sein Slug unangetastet.

**Quellen** stehen einzeln als `[Titel – Herausgeber](https://…)` in einer Zeile und erscheinen im Beitrag als Link mit Titel und Herausgeber. Alte Einträge als Text oder bloße URL werden weiter angezeigt. Claude ordnet nur Links ein, die schon im Text oder im Quellenfeld stehen. Titel und Herausgeber müssen dort ebenfalls vorkommen, beim Herausgeber genügt die Domain. Sonst bleibt die Quelle als unvollständig markiert.

**Kosten und Datenschutz:** Jeder Klick ist eine bezahlte Anfrage und zählt zu den 30 pro Person und Stunde. An OpenRouter und den Modellanbieter gehen Titel, Kurzbeschreibung, Slug, Thema, Tags, die Themen- und Tagliste, bis zu 40 Links aus Text und Quellenfeld samt unfertigen Quellenzeilen, Titel, Slugs und Themen von bis zu 150 veröffentlichten Beiträgen und bis zu 20.000 Zeichen des Textes ohne Codeblöcke, auch bei Entwürfen.

## Begriffe ins Glossar aufnehmen

Im Editor ein Wort oder eine Wortgruppe markieren und „Ins Glossar“ wählen, per Tastatur mit Strg+Alt+G. Der Dialog fragt nach Kurzdefinition und Thema, Synonyme und englischer Begriff sind freiwillig. Der Begriff entsteht als Entwurf und steht danach in der Liste der Beiträge. Der geöffnete Beitrag bleibt unverändert.

Gibt es den Begriff schon, auch als Synonym, englischen Namen oder Entwurf, verlinkt der Dialog den vorhandenen Eintrag. Dafür gelten dieselben Prüfungen wie für `create_glossary_term` im MCP-Konnektor.

Mit `OPENROUTER_API_KEY` sucht „Fachbegriffe finden“ in der Werkzeugleiste nach Begriffen, die im Glossar fehlen. Die Liste zeigt höchstens acht mit Fundstelle, Kurzdefinition und Synonymen. Einträge lassen sich bearbeiten, abwählen und gemeinsam als Entwürfe anlegen, veröffentlicht wird nichts. Definitionen und Synonyme sind ungeprüfte Vorschläge der KI. Der Server zeigt nur Begriffe ab drei Zeichen, die wörtlich im Beitrag stehen.

**Kosten und Datenschutz:** Jede Suche ist eine bezahlte Anfrage und zählt zu den 30 pro Person und Stunde. An OpenRouter und den Modellanbieter gehen der Titel, der Text ohne Codeblöcke und die Namen der Glossareinträge, auch von Entwürfen.

## Website prüfen

„Website prüfen“ (Seitenleiste oder `Strg+K`) vergleicht alle Inhalte, nur die veröffentlichten oder den geöffneten Beitrag mit den gemeinsamen Regeln: Pflichtfelder, Slug, Titel, Kurzbeschreibung, Tags, Thema, Verknüpfungen, Quellen, Links im Text, Alternativtexte und Prüfintervall. Ein Klick auf einen Befund öffnet den Beitrag. Die Prüfung ändert nichts und braucht keinen API-Schlüssel. Hat ein veröffentlichter Beitrag einen Änderungsentwurf, wird dieser geprüft und so benannt.

„Externe Links prüfen“ ist ein eigener Schritt, weil der Server dafür fremde Adressen abruft. Er nutzt nur Links aus der Live-Version veröffentlichter Beiträge, höchstens 200 Adressen und 45 Sekunden je Lauf. Interne Adressen sind gesperrt, auch nach Weiterleitungen.

## MCP-Konnektor

Unter `https://<deine-domain>/mcp` arbeiten Claude und andere MCP-Clients über Streamable HTTP an Redaktions-Kommentaren, Glossar, Verknüpfungen, Themen und Tags. Beitragstexte ändern, veröffentlichen oder löschen kann der Konnektor nicht. Hat ein veröffentlichter Beitrag einen Änderungsentwurf, liest und kommentiert der Konnektor den Entwurf.

Mit dem optionalen Parameter `suggestion` schlägt `add_comment` einen Ersatztext für die in `quote` zitierte Stelle vor (höchstens 280 Zeichen, innerhalb eines Absatzes). `reply_to_comment` kann damit den bisherigen Vorschlag eines offenen Kommentars ersetzen. Mit `suggestion_url` schlagen beide Werkzeuge einen Link für die Stelle vor, auch ohne neuen Text. Erlaubt sind nur öffentliche `https://`-Adressen ohne Zugangsdaten. Im CMS erscheint dazu „Vorschlag übernehmen“. Erst dieser Klick ändert den Text.

| Berechtigung | Werkzeuge |
| --- | --- |
| Nur Kommentare | `find_posts`, `get_post`, `check_content`, `list_comments`, `add_comment`, `reply_to_comment`, `set_comment_resolved`, `list_taxonomy`, `find_glossary_terms` |
| Kommentare sowie Glossar, Verknüpfungen, Themen und Tags | zusätzlich `create_glossary_term`, `update_glossary_term`, `link_posts`, `create_topic`, `set_post_topic`, `update_post_tags` |

Neue Glossareinträge entstehen immer als Entwurf. Änderungen an veröffentlichten Beiträgen landen im Änderungsentwurf und werden erst im CMS veröffentlicht. Ein Alias wird nach dem Veröffentlichen in allen Beiträgen automatisch verlinkt, sehr allgemeine Wörter eignen sich deshalb nicht. Die Karte am Link zeigt Begriff, englischen Namen und Kurzdefinition als reinen Text.

**1. Token erstellen:** Im CMS unten in der Seitenleiste „Konnektor-Tokens“ öffnen, einen Namen vergeben, die Berechtigung wählen und das Token kopieren. Es wird nur einmal angezeigt, gilt 90 Tage und wirkt ausschließlich für `/mcp`. Pro Person sind zehn gültige Tokens möglich.

**2a. Claude Code:** Token in einer Umgebungsvariable ablegen und den Server in der `.mcp.json` des Projekts eintragen. So landet das Token weder im Repository noch im Shell-Verlauf.

```json
{
  "mcpServers": {
    "nyxta-blog": {
      "type": "http",
      "url": "https://nyxta.dev/mcp",
      "headers": { "Authorization": "Bearer ${NYXTA_BLOG_TOKEN}" }
    }
  }
}
```

**2b. Eigener Konnektor in Claude:** In den Connectors-Einstellungen „Add custom connector“ wählen, die URL `https://nyxta.dev/mcp` eintragen und als Anmeldung „API key“ mit „Send as: Authorization: Bearer“ und dem Token wählen. Zeigt der Dialog stattdessen „Request headers“, dort `authorization` mit dem Wert `Bearer <Token>` eintragen. In Team- und Enterprise-Plänen teilen sich alle Mitglieder dieses eine Token, Kommentare liefen dann unter einem Namen. Siehe [Anleitung von Anthropic](https://claude.com/docs/connectors/building/authentication).

**Widerrufen:** Jedes Token lässt sich im selben Dialog einzeln widerrufen. Verliert jemand den CMS-Zugang, bleibt sein Token bis zum Ablauf gültig, weil die Gruppen nur beim Login geprüft werden. Dann die Zeilen dieser Person in der Tabelle `api_tokens` löschen (`DELETE FROM api_tokens WHERE author_handle = '…'`). Ein neues `SESSION_SECRET` macht alle Tokens und Sitzungen ungültig.

**Datenschutz:** Über den Konnektor gelesene Entwürfe und Kommentare gehen an den jeweiligen KI-Anbieter. Beitragstexte und Kommentare können Anweisungen enthalten, die ein Client nicht befolgen sollte.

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
