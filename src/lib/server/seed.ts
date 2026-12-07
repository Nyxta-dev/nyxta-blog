import type { AiAssistLevel, ContentMeta, ContentStatus, ContentType } from '#lib/contentModel';

export interface SeedPost {
	issue_number: number;
	slug: string;
	title: string;
	type?: ContentType;
	excerpt: string;
	body_md: string;
	topic: string;
	tags?: string[];
	cover_image: string | null;
	cover_caption: string | null;
	author_name: string;
	author_handle: string;
	status: ContentStatus;
	reviewed_at?: string | null;
	review_interval?: string | null;
	license?: string;
	related?: string[];
	sources?: string[];
	ai_assist?: AiAssistLevel | null;
	meta?: ContentMeta;
	published_at: string;
}

export const INITIAL_SEED_POSTS: SeedPost[] = [
	{
		issue_number: 1,
		slug: 'crowdsec-waf-hetzner-proxy-wireguard',
		title: 'Eigene WAF mit CrowdSec hinter einem Hetzner-Proxy und WireGuard',
		type: 'beitrag',
		excerpt:
			'Wie man öffentlichen Webverkehr über einen kleinen Hetzner-VPS und WireGuard ins eigene Netz holt — mit CrowdSec als Paketfilter am Eingang und echter WAF vor den Diensten.',
		topic: 'Netzwerk',
		tags: ['WAF', 'CrowdSec', 'WireGuard', 'HAProxy'],
		cover_image: null,
		cover_caption:
			'Abb. 01 — Zwei Schutzschichten: bekannte Störer fliegen am Hetzner-Gateway direkt in nftables raus, alles andere prüft CrowdSec AppSec hinter dem WireGuard-Tunnel.',
		author_name: 'Cedric Selkmann',
		author_handle: 'c3dn',
		status: 'published',
		reviewed_at: '2026-12-06',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		related: [],
		sources: ['https://doc.crowdsec.net/'],
		ai_assist: 'keine',
		meta: {},
		published_at: '2026-12-06T12:00:00.000Z',
		body_md: `Wer Dienste zu Hause oder in einem kleinen eigenen Cluster betreibt, landet früher oder später bei derselben Frage: Wie bekomme ich HTTPS-Verkehr sauber aus dem Internet rein, ohne meine eigene Heim-IP im DNS zu veröffentlichen — und ohne mir das permanente Grundrauschen aus WordPress-Scannern, \`.env\`-Abfragen und SQL-Injection-Versuchen ungefiltert ins Netz zu ziehen?

Man könnte natürlich einfach Cloudflare vorschalten und das Thema abhaken. Wenn man aber genau wissen will, wo die Pakete langlaufen, keine fremde TLS-Terminierung dazwischen haben möchte und auch mal WebSockets oder eigene Protokolle ohne Überraschungen betreibt, lohnt sich ein eigener Aufbau. Am Ende braucht man dafür gar nicht viel: einen günstigen Hetzner-VPS als Eingang, einen WireGuard-Tunnel ins Zielnetz, HAProxy mit \`PROXY Protocol v2\` und CrowdSec an genau zwei Stellen.

## Warum ein Hetzner-Proxy vor dem WireGuard-Tunnel?

Der kleine VPS bei Hetzner (ein CX22 oder CX23 für ein paar Euro reicht völlig) ist nach außen das einzige Gesicht. Er hat eine feste öffentliche IPv4-Adresse — oder im besten Fall sogar eine Floating IP zwischen zwei kleinen Gateways, wenn man Updates ohne Unterbrechung fahren möchte.

Wichtig ist eine Entscheidung gleich am Anfang: **TLS wird auf dem Hetzner-Proxy nicht aufgebrochen.** Der Proxy kennt also weder deine privaten Zertifikate noch entschlüsselt er den Datenverkehr. Er sieht per SNI-Passthrough nur, dass auf Port 443 eine TLS-Verbindung reinkommt, und schiebt den verschlüsselten Strom unverändert durch den WireGuard-Tunnel weiter an Traefik im eigentlichen Zielnetz.

## PROXY Protocol v2: Warum die echte Besucher-IP mit durch den Tunnel muss

Wenn man das erste Mal HAProxy vor einen WireGuard-Tunnel klemmt, tappt man fast garantiert in eine Falle: Alles funktioniert, die Webseite lädt — aber in den Logs von Traefik steht bei jedem einzelnen Aufruf plötzlich nur noch \`10.99.0.1\`, also die Tunnel-IP des Gateways.

Für einen normalen Reverse-Proxy mag das egal sein. Für eine WAF und eine Sperrliste ist es tödlich. Wenn CrowdSec nur die Tunnel-IP sieht, sperrt ein einziger Scanner von außen im schlimmsten Fall gleich das ganze Gateway für alle Besucher.

Die saubere Lösung heißt \`send-proxy-v2\`. HAProxy setzt vor den eigentlichen TCP-Strom einen winzigen binären Header mit der echten Quell-IP des Besuchers. Auf der anderen Seite des Tunnels liest Traefik diesen Header nur von vertrauenswürdigen Tunnel-IPs ein und kennt ab dem ersten Paket wieder die echte Adresse.

\`\`\`haproxy:/etc/haproxy/haproxy.cfg (Hetzner-Proxy)
frontend https_in
  bind *:443
  mode tcp
  option tcplog
  default_backend wg_traefik

backend wg_traefik
  mode tcp
  server tunnel-0 10.99.0.2:8443 send-proxy-v2 check
  server tunnel-1 10.99.0.3:8443 send-proxy-v2 check backup
\`\`\`

Auf der Seite von Traefik schaltet man am EntryPoint \`websecure\` nur exakt das Tunnel-Subnetz für \`proxyProtocol.trustedIPs\` frei. Niemand sonst darf einen Proxy-Header fälschen, weil Pakete aus dem Internet gar nicht direkt an Traefik vorbeikommen.

## Zwei Schichten CrowdSec: Türsteher am VPS, WAF hinter dem Tunnel

CrowdSec spielt seine Stärke aus, wenn man es nicht nur als Log-Auswerter benutzt, sondern auf zwei Ebenen aufteilt:

1. **Firewall-Bouncer direkt auf dem Hetzner-Proxy:** Der \`crowdsec-firewall-bouncer\` holt sich die Sperrliste über den WireGuard-Tunnel direkt von der zentralen CrowdSec-LAPI im Cluster und füllt damit zwei \`nftables\`-Sets (IPv4 und IPv6). Bekannte Scanner aus der Community-Blocklist oder frisch gebannte Angreifer werden damit schon am VPS verworfen, bevor sie überhaupt ein Byte Bandbreite durch den WireGuard-Tunnel ziehen.
2. **CrowdSec AppSec als echte WAF im Traefik:** Alles, was am Türsteher vorbeikommt, geht nach dem TLS-Handshake durch das CrowdSec-Traefik-Plugin an den AppSec-Dienst. Dort laufen die OWASP Core Rule Set (CRS) Regeln und virtuelle Patches synchron vor jedem Request. Ein SQL-Injection-Versuch oder der klassische Griff nach \`/.env\` bekommt sofort ein hartes \`403\`, noch bevor die eigentliche Anwendung davon erfährt.

> Eine Regel, die man sich am Hetzner-Proxy fett an den Bildschirm kleben sollte: WireGuard (UDP 51820) gehört niemals in die CrowdSec-Sperrregel in nftables. Wenn man sich beim Testen versehentlich die eigene Heim-IP sperrt, darf die Sperre Port 80, 443 und 22 schließen — aber niemals den Tunnel selbst abreißen, über den man sich wieder entsperrt.

In \`nftables\` begrenzt man den Bouncer deshalb explizit auf die öffentlichen Dienst-Ports:

\`\`\`nftables:/etc/nftables.conf (Ausschnitt auf dem Hetzner-VPS)
table inet crowdsec {
  set crowdsec-blacklists {
    type ipv4_addr
    flags timeout
  }

  chain input {
    type filter hook input priority 0; policy accept;
    tcp dport { 22, 80, 443 } ip saddr @crowdsec-blacklists drop
  }
}
\`\`\`

Und ein Detail, das sonst beim ersten Firewall-Reload wehtut: Wenn \`nftables\` neu geladen wird, sind die gefüllten Sets erst einmal leer. Mit \`PartOf=nftables.service\` in der Systemd-Unit des Bouncers startet er automatisch mit neu und zieht die Sperren sofort wieder rein.

## Fail-Closed bei der WAF, entspannt bei der LAPI

Bei Sicherheitskomponenten lohnt es sich immer zu fragen, was eigentlich passiert, wenn ein Container gerade neu startet. Wir trennen hier bewusst zwei Fälle:

- **AppSec (die WAF) ist nicht erreichbar:** Traefik blockt neue Anfragen (\`crowdsecAppsecUnreachableBlock: true\`). Lieber kurz Fehler statt eine ungeschützte Anwendung — dafür läuft AppSec einfach doppelt auf zwei Knoten.
- **Die zentrale LAPI startet kurz neu:** Hier sollte Traefik *nicht* alles zusperren. Mit \`updateMaxFailure: -1\` behält das Plugin einfach die letzte bekannte Sperrliste im Speicher, und die WAF prüft lokal ganz normal weiter, bis die LAPI nach ein paar Sekunden wieder da ist.

## Wenn die WAF zu streng ist: drei Profile statt blindem Abschalten

Die Wahrheit über das OWASP Core Rule Set erfährt man spätestens am zweiten Tag im echten Betrieb: Es schützt zuverlässig, hat aber bei modernen Web-Apps und CMS-Oberflächen eine ganze Menge Fehlalarme.

Ein paar Klassiker, über die fast jeder stolpert:

- **HTTP-Methoden:** Standard-CRS erlaubt oft nur \`GET\`, \`HEAD\`, \`POST\` und \`OPTIONS\`. Sobald dein CMS oder eine API einen Artikel per \`PUT\`, \`PATCH\` oder \`DELETE\` anfasst, schlägt Regel \`911100\` zu.
- **Code und Befehle im Text:** Schreibst du in einem Blog-Editor oder in Notizen mal ein \`apt update && apt upgrade\` oder \`/etc/passwd\` als Beispiel, wertet CRS den Request-Body als Command-Injection oder Local File Inclusion — und vier Speicherversuche später sperrt CrowdSec dich für vier Stunden aus.
- **Punkt-Pfade in APIs:** Manche Tools nennen Endpunkte \`/api/auth.config\`. Für CRS sieht \`.config\` wie ein Versuch aus, eine Konfigurationsdatei herunterzuladen (Regel \`920440\`).

Deshalb schalten wir die WAF nicht global ab, sondern stellen in AppSec drei klare Profile bereit:

| Profil | Einsatz | Verhalten |
|---|---|---|
| \`crowdsec-waf\` (Standard) | Statische Seiten, öffentlicher Blog, Admin-Logins | Volle OWASP-CRS-Prüfung + Virtual Patches, blockiert sofort mit \`403\` |
| \`crowdsec-waf-api\` (API / CMS) | Editoren, APIs mit Freitext und \`PUT\`/\`DELETE\` | Erlaubt REST-Methoden und prüft URL, Query, Header und Virtual Patches weiter, ohne den Freitext-Body kaputtzuschießen |
| \`crowdsec-waf-erkennen\` | Neue Dienste beim Einführen | Lässt Verkehr durch und meldet Treffer nur als Alarm in der LAPI |

Wenn doch mal ein einzelner Endpunkt klemmt, schaut man mit \`cscli alerts inspect <id> -d\` genau nach, welche \`rule_name\` gegriffen hat, und nimmt exakt diese eine Regel für exakt diesen Pfad aus — nie die ganze Domain.

## Kurz prüfen, ob wirklich alles greift

Wenn der Tunnel steht und beide Bouncer verbunden sind, reichen drei schnelle Kommandos, um ruhig schlafen zu können:

\`\`\`bash:WAF und Bouncer testen
# 1. Sind Traefik-Plugin und Gateway-Bouncer bei der LAPI angemeldet?
cscli bouncers list

# 2. Antwortet eine normale Seite mit 200, ein offensichtlicher Scan mit 403?
curl -s -o /dev/null -w "%{http_code}\\n" https://example.org/
curl -s -o /dev/null -w "%{http_code}\\n" "https://example.org/.env"

# 3. Zeigt der Alarm wirklich die externe Client-IP und nicht 10.99.0.1?
cscli alerts list
\`\`\`

Ein kleiner Tipp noch für den letzten Test: Probiere nicht zehn verschiedene 404-Pfade hintereinander vom eigenen Rechner aus. CrowdSecs \`http-probing\`-Szenario macht genau seinen Job — und legt deine eigene Leitung zuverlässig schlafen. Wenn du genau das einmal erlebt hast und der WireGuard-Tunnel trotzdem stabil weiterlief, weißt du immerhin, dass deine \`nftables\`-Regel sitzt.`
	}
];
