<script lang="ts">
	import {
		mitreAttackUrl,
		type ContentMeta,
		type ContentType,
		type LicenseInfo
	} from '#lib/contentModel';

	let {
		type,
		meta = {},
		licenseInfo
	}: { type: ContentType; meta?: ContentMeta; licenseInfo: LicenseInfo } = $props();

	const rows = $derived.by(() => {
		const byType: Partial<Record<ContentType, Array<[label: string, text: string | undefined]>>> = {
			glossar: [
				['Englischer Begriff', meta.en_term],
				['Synonyme & Kürzel', meta.aliases?.join(', ')]
			],
			'use-case': [
				['Schweregrad', meta.severity],
				['Reifegrad', meta.maturity],
				['Datenquellen', meta.data_sources?.join(', ')],
				['Bekannte Fehlalarme', meta.false_positives?.join(' · ')]
			],
			regel: [
				['Regelformat', meta.format],
				['Getestet mit', meta.tested_with?.join(', ')]
			],
			vorlage: [['Zielgruppe', meta.audience]]
		};
		return (byType[type] ?? []).filter(([, text]) => text);
	});
	const techniques = $derived(
		type === 'use-case' || type === 'regel' ? (meta.mitre_attack ?? []) : []
	);
	const ruleFile = $derived(type === 'regel' ? meta.rule_file : undefined);
	/** Only the download folders and https addresses are links, other values are plain file names. */
	const ruleHref = $derived(
		ruleFile && /^(\/?(rules|downloads)\/|https:\/\/)/.test(ruleFile)
			? ruleFile.replace(/^(?=rules\/|downloads\/)/, '/')
			: undefined
	);
	const isEmpty = $derived(
		type !== 'vorlage' && rows.length === 0 && techniques.length === 0 && !ruleFile
	);
</script>

{#if !isEmpty}
	<section class="spec-sheet" aria-labelledby="spec-heading">
		<h2 id="spec-heading">Eigenschaften</h2>
		<dl>
			{#each rows as [label, text] (label)}
				<div>
					<dt>{label}</dt>
					<dd>{text}</dd>
				</div>
			{/each}

			{#if techniques.length > 0}
				<div>
					<dt>MITRE ATT&amp;CK</dt>
					<dd class="techniques">
						{#each techniques as tech (tech)}
							<span class="technique">
								<a href="/suche?mitre={encodeURIComponent(tech)}" class="label-chip label-chip--accent">
									{tech}
								</a>
								<a
									href={mitreAttackUrl(tech)}
									target="_blank"
									rel="noopener noreferrer"
									aria-label="{tech} auf attack.mitre.org öffnen (ATT&CK)">ATT&amp;CK</a
								>
							</span>
						{/each}
					</dd>
				</div>
			{/if}

			{#if ruleFile}
				<div>
					<dt>Regeldatei</dt>
					<dd>
						{#if ruleHref}
							<a href={ruleHref} download>{ruleFile}</a>
						{:else}
							{ruleFile}
						{/if}
					</dd>
				</div>
			{/if}

			{#if type === 'vorlage'}
				<div>
					<dt>Lizenz</dt>
					<dd>
						<a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">{licenseInfo.id}</a>
					</dd>
				</div>
				{#if meta.download}
					<div>
						<dt>Datei</dt>
						<dd>{meta.download.split('/').pop()}</dd>
					</div>
				{/if}
			{/if}
		</dl>

		{#if type === 'vorlage' && meta.download}
			<a href={meta.download} download class="btn btn--primary">Vorlage herunterladen</a>
		{/if}
	</section>
{/if}

<style>
	h2 {
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.5;
	}

	dl {
		margin: 0;
	}

	dl > div {
		display: grid;
		grid-template-columns: 120px minmax(0, 1fr);
		column-gap: var(--space-4);
		padding: var(--space-2) 0;
		border-top: 1px solid var(--line-hairline);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	dt {
		color: var(--ink-muted);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
		color: var(--ink-primary);
	}

	dd > a,
	.technique a:not(.label-chip) {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.techniques {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
	}

	.technique {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		line-height: 24px;
	}

	.btn {
		margin-top: var(--space-4);
	}
</style>
