<svg
	class="waf-diagram"
	viewBox="0 0 720 420"
	fill="none"
	xmlns="http://www.w3.org/2000/svg"
	role="img"
	aria-label="Schematischer Verkehrspfad vom Hetzner-Proxy über WireGuard und Traefik mit CrowdSec AppSec bis in die Ziel-Dienste"
>
	<rect width="720" height="420" fill="var(--bg-subtle)" />
	<rect x="32" y="28" width="656" height="364" stroke="var(--line-hairline)" stroke-width="1" />

	<!-- Step 1: Hetzner VPS Gateway -->
	<rect x="56" y="76" width="168" height="264" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.4" />
	<rect x="56" y="76" width="168" height="32" rx="4" fill="var(--ink-primary)" />
	<rect x="56" y="102" width="168" height="6" fill="var(--ink-primary)" />
	<text x="72" y="96" fill="var(--bg-page)" font-family="var(--font-mono)" font-size="11" font-weight="500">01 / HETZNER-PROXY</text>

	<rect x="72" y="126" width="136" height="64" rx="3" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.2" />
	<text x="82" y="147" fill="var(--accent)" font-family="var(--font-mono)" font-size="11" font-weight="500">nftables-Bouncer</text>
	<text x="82" y="165" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="11">Sperrt 22 / 80 / 443</text>
	<text x="82" y="180" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">UDP 51820 immer frei</text>

	<rect x="72" y="206" width="136" height="58" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
	<text x="82" y="227" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="11" font-weight="500">HAProxy TCP</text>
	<text x="82" y="244" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="11">SNI-Passthrough</text>
	<text x="82" y="257" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">send-proxy-v2</text>

	<rect x="72" y="278" width="136" height="44" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
	<text x="82" y="297" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="10">WireGuard wg0</text>
	<text x="82" y="312" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">10.99.0.1 → .2</text>

	<!-- WireGuard Tunnel Connectors -->
	<line x1="224" y1="235" x2="286" y2="235" stroke="var(--accent)" stroke-width="2" />
	<polygon points="286,235 278,230 278,240" fill="var(--accent)" />
	<text x="230" y="224" fill="var(--accent)" font-family="var(--font-mono)" font-size="9.5">PROXY v2</text>

	<line x1="286" y1="158" x2="224" y2="158" stroke="var(--ink-muted)" stroke-width="1.2" stroke-dasharray="4 3" />
	<polygon points="224,158 232,154 232,162" fill="var(--ink-muted)" />
	<text x="232" y="148" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="9.5">LAPI :8081</text>

	<!-- Step 2: Cluster Ingress + CrowdSec AppSec -->
	<rect x="286" y="76" width="176" height="264" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.4" />
	<rect x="286" y="76" width="176" height="32" rx="4" fill="var(--accent)" />
	<rect x="286" y="102" width="176" height="6" fill="var(--accent)" />
	<text x="302" y="96" fill="var(--on-accent)" font-family="var(--font-mono)" font-size="11" font-weight="500">02 / TRAEFIK &amp; WAF</text>

	<rect x="302" y="126" width="144" height="68" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
	<text x="312" y="147" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="11" font-weight="500">CrowdSec LAPI</text>
	<text x="312" y="164" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="11">Sperren &amp; Community</text>
	<text x="312" y="180" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">Agent liest Access-Logs</text>

	<rect x="302" y="208" width="144" height="114" rx="3" fill="var(--bg-page)" stroke="var(--accent)" stroke-width="1.2" />
	<text x="312" y="229" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="11" font-weight="500">CrowdSec AppSec</text>
	<text x="312" y="246" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="11">TLS-Ende + OWASP CRS</text>
	<line x1="312" y1="258" x2="436" y2="258" stroke="var(--line-hairline)" stroke-width="1" />
	<text x="312" y="275" fill="var(--accent)" font-family="var(--font-mono)" font-size="10">:7422 Standard (403)</text>
	<text x="312" y="292" fill="var(--ink-secondary)" font-family="var(--font-mono)" font-size="10">:7424 API / CMS</text>
	<text x="312" y="309" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">:7423 Nur erkennen</text>

	<!-- Downstream fanout -->
	<line x1="462" y1="248" x2="514" y2="140" stroke="var(--ink-primary)" stroke-width="1.3" />
	<line x1="462" y1="248" x2="514" y2="218" stroke="var(--ink-primary)" stroke-width="1.3" />
	<line x1="462" y1="248" x2="514" y2="296" stroke="var(--accent)" stroke-width="1.5" />

	<!-- Step 3: Protected Workloads -->
	<rect x="514" y="106" width="150" height="66" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.2" />
	<circle cx="532" cy="130" r="4" fill="var(--status-live)" />
	<text x="544" y="134" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="11" font-weight="500">nyxta.dev</text>
	<text x="532" y="155" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="11">Blog &amp; CMS (API-Profil)</text>

	<rect x="514" y="186" width="150" height="66" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.2" />
	<circle cx="532" cy="210" r="4" fill="var(--status-live)" />
	<text x="544" y="214" fill="var(--ink-primary)" font-family="var(--font-mono)" font-size="11" font-weight="500">cloud.nyxta.dev</text>
	<text x="532" y="235" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="11">Console (Standard-WAF)</text>

	<rect x="514" y="266" width="150" height="66" rx="4" fill="var(--bg-page)" stroke="var(--accent)" stroke-width="1.4" />
	<circle cx="532" cy="290" r="4" fill="var(--accent)" />
	<text x="544" y="294" fill="var(--accent)" font-family="var(--font-mono)" font-size="11" font-weight="500">draw / wiki</text>
	<text x="532" y="315" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="11">Enge Pfad-Ausnahmen</text>

	<!-- Bottom caption strip inside frame -->
	<text x="56" y="372" fill="var(--ink-muted)" font-family="var(--font-mono)" font-size="10">
		FAIL-CLOSED BEI APPSEC-AUSFALL | LETZTE SPERRLISTE BLEIBT BEI LAPI-NEUSTART AKTIV
	</text>
</svg>

<style>
	.waf-diagram {
		display: block;
		width: 100%;
		height: auto;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}
</style>
