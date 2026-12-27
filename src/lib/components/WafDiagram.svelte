<div class="diagram-frame">
	<div class="diagram-scroll" role="region" aria-label="Architektur-Diagramm">
		<svg
			class="waf-diagram"
			viewBox="0 0 828 392"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
			role="img"
			aria-label="Schematischer Verkehrspfad vom Hetzner-Proxy über WireGuard und Traefik mit CrowdSec AppSec bis in die Ziel-Dienste"
		>
			<rect width="828" height="392" fill="var(--bg-subtle)" />
			<rect x="24" y="24" width="780" height="344" stroke="var(--line-hairline)" stroke-width="1" />

			<!-- Step 1: Hetzner VPS Gateway -->
			<rect x="44" y="54" width="196" height="284" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.4" />
			<rect class="step1-head" x="44" y="54" width="196" height="34" rx="4" />
			<rect class="step1-head-cap" x="44" y="82" width="196" height="6" />
			<text class="step1-head-text" x="58" y="75" font-family="var(--font-display)" font-size="12" font-weight="500">01 / Hetzner-Proxy</text>

			<rect x="58" y="104" width="168" height="68" rx="3" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.2" />
			<text x="68" y="126" fill="var(--accent)" font-family="var(--font-display)" font-size="12" font-weight="500">nftables-Bouncer</text>
			<text x="68" y="145" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="12">Sperrt 22 / 80 / 443</text>
			<text x="68" y="162" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">UDP 51820 immer frei</text>

			<rect x="58" y="188" width="168" height="64" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
			<text x="68" y="209" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12" font-weight="500">HAProxy TCP</text>
			<text x="68" y="227" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="12">SNI-Passthrough</text>
			<text x="68" y="243" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">send-proxy-v2</text>

			<rect x="58" y="268" width="168" height="52" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
			<text x="68" y="289" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12">WireGuard wg0</text>
			<text x="68" y="307" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">10.99.0.1 → .2</text>

			<!-- WireGuard Tunnel Connectors (92px wide gap: 240..332) -->
			<line x1="240" y1="226" x2="332" y2="226" stroke="var(--accent)" stroke-width="2" />
			<polygon points="332,226 324,221 324,231" fill="var(--accent)" />
			<text x="286" y="214" text-anchor="middle" fill="var(--accent)" font-family="var(--font-display)" font-size="12">PROXY v2</text>

			<line x1="332" y1="144" x2="240" y2="144" stroke="var(--ink-muted)" stroke-width="1.2" stroke-dasharray="4 3" />
			<polygon points="240,144 248,140 248,148" fill="var(--ink-muted)" />
			<text x="286" y="132" text-anchor="middle" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">LAPI :8081</text>

			<!-- Step 2: Cluster Ingress + CrowdSec AppSec -->
			<rect x="332" y="54" width="216" height="284" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.4" />
			<rect x="332" y="54" width="216" height="34" rx="4" fill="var(--accent)" />
			<rect x="332" y="82" width="216" height="6" fill="var(--accent)" />
			<text x="348" y="75" fill="var(--on-accent)" font-family="var(--font-display)" font-size="12" font-weight="500">02 / Traefik &amp; WAF</text>

			<rect x="346" y="104" width="188" height="72" rx="3" fill="var(--bg-subtle)" stroke="var(--line-hairline)" stroke-width="1" />
			<text x="356" y="126" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12" font-weight="500">CrowdSec LAPI</text>
			<text x="356" y="145" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="12">Sperren &amp; Community</text>
			<text x="356" y="164" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">Liest Access-Logs</text>

			<rect x="346" y="192" width="188" height="128" rx="3" fill="var(--bg-page)" stroke="var(--accent)" stroke-width="1.2" />
			<text x="356" y="214" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12" font-weight="500">CrowdSec AppSec</text>
			<text x="356" y="232" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="12">TLS-Ende + OWASP CRS</text>
			<line x1="356" y1="244" x2="524" y2="244" stroke="var(--line-hairline)" stroke-width="1" />
			<text x="356" y="264" fill="var(--accent)" font-family="var(--font-display)" font-size="12">:7422 Standard (403)</text>
			<text x="356" y="284" fill="var(--ink-secondary)" font-family="var(--font-display)" font-size="12">:7424 API / CMS</text>
			<text x="356" y="304" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">:7423 Nur erkennen</text>

			<!-- Downstream fanout -->
			<line x1="548" y1="242" x2="600" y2="122" stroke="var(--ink-primary)" stroke-width="1.3" />
			<line x1="548" y1="242" x2="600" y2="206" stroke="var(--ink-primary)" stroke-width="1.3" />
			<line x1="548" y1="242" x2="600" y2="290" stroke="var(--accent)" stroke-width="1.5" />

			<!-- Step 3: Protected Workloads -->
			<rect x="600" y="86" width="184" height="72" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.2" />
			<circle cx="616" cy="112" r="4" fill="var(--status-live)" />
			<text x="628" y="116" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12" font-weight="500">nyxta.dev</text>
			<text x="616" y="140" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">Blog &amp; CMS (API)</text>

			<rect x="600" y="170" width="184" height="72" rx="4" fill="var(--bg-page)" stroke="var(--line-strong)" stroke-width="1.2" />
			<circle cx="616" cy="196" r="4" fill="var(--status-live)" />
			<text x="628" y="200" fill="var(--ink-primary)" font-family="var(--font-display)" font-size="12" font-weight="500">cloud.nyxta.dev</text>
			<text x="616" y="224" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">Console (Standard)</text>

			<rect x="600" y="254" width="184" height="72" rx="4" fill="var(--bg-page)" stroke="var(--accent)" stroke-width="1.4" />
			<circle cx="616" cy="280" r="4" fill="var(--accent)" />
			<text x="628" y="284" fill="var(--accent)" font-family="var(--font-display)" font-size="12" font-weight="500">draw / wiki</text>
			<text x="616" y="308" fill="var(--ink-muted)" font-family="var(--font-display)" font-size="12">Enge Pfad-Ausnahmen</text>
		</svg>
	</div>
	<p class="diagram-note mono">
		Fail-Closed bei AppSec-Ausfall · Letzte Sperrliste bleibt bei LAPI-Neustart&nbsp;aktiv
	</p>
</div>

<style>
	.diagram-frame {
		width: 100%;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		overflow: hidden;
	}

	.diagram-scroll {
		width: 100%;
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
	}

	.waf-diagram {
		display: block;
		width: 100%;
		min-width: 660px;
		height: auto;
	}

	.diagram-note {
		margin: 0;
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--line-hairline);
		font-size: var(--text-sm);
		line-height: 1.45;
		color: var(--ink-muted);
		text-wrap: pretty;
	}

	.step1-head,
	.step1-head-cap {
		fill: var(--ink-primary);
	}

	.step1-head-text {
		fill: var(--bg-page);
	}

	:global(:root[data-theme='dark']) .step1-head,
	:global(:root[data-theme='dark']) .step1-head-cap {
		fill: var(--bg-raised);
	}

	:global(:root[data-theme='dark']) .step1-head-text {
		fill: var(--ink-primary);
	}
</style>
