# ADR-0004: Datensparsame Reichweitenmessung, Werbekennzeichnung und KI-Transparenz

- **Status:** Angenommen
- **Datum:** 2026-12-07
- **Bezug:** Issue #12

## Kontext

Mit dem Ausbau zur öffentlichen Bibliothek müssen Datenschutz, Reichweitenmessung/Tracking, etwaige Partner-/Affiliate-Links sowie optionale Transparenzhinweise zur KI-Nutzung transparent und konsistent zur tatsächlichen Datenverarbeitung dokumentiert werden.

## Entscheidung

1. **Datensparsame, cookiefreie Messung ohne Einwilligungsbedarf (oder vollständig deaktiviert):**
   Auf `nyxta.dev` werden keine Werbe-Tracker, keine Drittanbieter-Analyse-Skripte und keine Analyse-Cookies eingesetzt. Schriften (`Montserrat`, `IBM Plex Mono`) werden lokal über `@fontsource` ausgeliefert. Optional kann eine selbst gehostete, cookiefreie Umami-Instanz über den First-Party-Proxy `/stats/` aktiviert werden (`src/lib/server/analytics.ts`), die `DNT`/`Sec-GPC` sowie angemeldete Redakteure strikt respektiert. Ist sie nicht konfiguriert, findet gar kein Tracking statt. In beiden Fällen sind für reguläre Besucher keine Cookies und kein Consent-Banner nötig. Filter- und Suchparameter liegen rein in der URL ohne Personenbezug.
2. **Transparente Werbekennzeichnung & `/partnerhinweise`:**
   Werden in Markdown Partner- oder Affiliate-Links mit dem Titel-Präfix `Werbung` / `Affiliate` / `sponsored` markiert, erzeugt der Markdown-Renderer automatisch `rel="noopener noreferrer sponsored"` sowie die sichtbare Kennzeichnung `Werbung` unmittelbar am Link. Die Seite `/partnerhinweise` erläutert die Grundsätze und redaktionelle Unabhängigkeit.
3. **Optionales Feld `ai_assist`:**
   Jeder Inhalt kann optional `ai_assist` (`keine | review | rohfassung`) im Frontmatter tragen und zeigt im Seitenfuß einen knappen Transparenzhinweis an.
4. **Betreiberdaten ausschließlich per Umgebungsvariable:**
   Persönliche Impressums- und Kontaktdaten werden ausschließlich über `IMPRINT_*`- und `CONTACT_EMAIL`-Umgebungsvariablen injiziert und niemals im öffentlichen Git-Repository gespeichert.

## Konsequenzen

- Minimaler Datenschutz-Footprint, keine Einwilligungs-Hürden, klare Trennung von Redaktion und eventuellen Partnerverweisen.
- `/datenschutz` passt seinen Text dynamisch an (`analyticsConfigured`), sodass die Datenschutzerklärung jederzeit der tatsächlichen Konfiguration entspricht.
- Die rechtlichen Texte (`/impressum`, `/datenschutz`, `/partnerhinweise`) sind keine Rechtsberatung und sollten bei wesentlichen Funktionsänderungen fachlich gegengeprüft werden.
