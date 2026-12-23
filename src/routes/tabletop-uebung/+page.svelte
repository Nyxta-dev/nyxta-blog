<script lang="ts">
	import { onMount, tick } from 'svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { exerciseFile, exerciseNotes, reviewMinutes, roundMinutes, rounds, totalMinutes } from '#lib/tabletop';

	let { data } = $props();
	let ready = $state(false);
	let step = $state(0);
	let answers = $state<number[]>([]);
	let agreement = $state('');
	let confirming = $state(false);
	let downloadUrl = $state('');
	const review = $derived(step === rounds.length);
	const notes = $derived(review ? exerciseNotes(answers, agreement) : '');
	const plan = [...rounds.map((r) => r.title), 'Auswertung'];

	// The server renders a complete, readable facilitator sheet without JavaScript.
	onMount(() => { ready = true; });

	async function showStep(next: number) {
		step = next;
		confirming = false;
		await tick();
		const title = document.getElementById('stage-' + step);
		title?.focus({ preventScroll: true });
		title?.scrollIntoView({ block: 'nearest' });
	}

	function startOver() {
		answers = [];
		agreement = '';
		void showStep(0);
	}

	$effect(() => {
		if (!notes) return;
		const url = URL.createObjectURL(exerciseFile(notes));
		downloadUrl = url;
		return () => URL.revokeObjectURL(url);
	});
</script>

<SeoMeta
	title="Tabletop-Übung fürs SOC in 15 Minuten — nyxta.dev"
	description="Spielt einen verdächtigen Login als Team durch. Drei Runden zu Alarmprüfung, Übergabe und Freigabe mit Fragen für die Auswertung und einem Protokoll zum Mitnehmen."
	path="/tabletop-uebung"
	siteUrl={data.site.url}
/>

<div class="wrap workshop">
	<header class="opening">
		<div>
			<p class="kicker">IT-Notfallübung · {totalMinutes} Minuten</p>
			<h1>Tabletop-Übung fürs SOC</h1>
			<p class="deck">
				Ein verdächtiger Login kurz vor der Lohnabrechnung. Wer darf das Konto sperren,
				wenn die zuständige Person fehlt?
			</p>
		</div>
		<div class="brief">
			<h2>So funktioniert die Übung</h2>
			<p>
				Bei einer Tabletop-Übung besprecht ihr einen fiktiven Vorfall. Eine Person liest vor,
				die anderen übernehmen SOC und Fachbereich. Entscheidet gemeinsam. An echten
				Systemen ändert ihr nichts.
			</p>
		</div>
	</header>

	<div class="workspace" class:enhanced={ready}>
		<aside aria-label="Zeitplan">
			<h2>Ablauf</h2>
			<ol>
				{#each plan as name, i}
					<li aria-current={i === step ? 'step' : undefined}>
						<span class="ordinal tabular" aria-hidden="true">{i + 1 < 10 ? '0' : ''}{i + 1}</span>
						<span>{name}</span>
						<span class="duration tabular">{i === rounds.length ? reviewMinutes : roundMinutes} Min.</span>
					</li>
				{/each}
			</ol>
			<p class="tip">
				Es gibt keine Punktzahl. Entscheidend ist, ob ihr wisst, wer im Ernstfall
				was tun darf.
			</p>
		</aside>

		<div class="stages">
			{#each rounds as round, i}
				<section class="stage" class:inactive={step !== i} aria-labelledby={'stage-' + i}>
					<p class="stage-meta">Runde {i + 1} von {rounds.length} · {roundMinutes} Min.</p>
					<h2 id={'stage-' + i} tabindex="-1">{round.title}</h2>
					{#if i === 0}
						<figure aria-label="Die beiden Anmeldungen im SIEM">
							<div><time datetime="09:12">09:12 Uhr</time><strong>Hamburg</strong></div>
							<div class="interval"><span>7 Min.</span></div>
							<div><time datetime="09:19">09:19 Uhr</time><strong>Wien</strong></div>
						</figure>
					{/if}
					<p class="event">{round.event}</p>
					<fieldset>
						<legend>{round.question}</legend>
						{#each round.choices as choice, j}
							<label class="choice">
								<input type="radio" name={'runde-' + i} value={j} bind:group={answers[i]} />
								<span>{choice.action}</span>
							</label>
							{#if !ready}
								<p class="paper-question">{choice.followUp}</p>
							{/if}
						{/each}
					</fieldset>
					<div aria-live="polite">
						{#if round.choices[answers[i]]}
							<div class="follow-up">
								<h3>Besprecht im Team</h3>
								<p>{round.choices[answers[i]].followUp}</p>
							</div>
						{/if}
					</div>
				</section>
			{/each}

			<section class="stage" class:inactive={!review} aria-labelledby={'stage-' + rounds.length}>
				<p class="stage-meta">Auswertung · {reviewMinutes} Min.</p>
				<h2 id={'stage-' + rounds.length} tabindex="-1">Was nehmt ihr mit?</h2>
				<p class="event">
					An welcher Stelle musstet ihr raten? Legt gemeinsam eine Verbesserung fest,
					die ihr bis zur nächsten Übung umsetzt.
				</p>
				{#if ready && review}
					<ol class="decisions">
						{#each rounds as round, i}
							<li>
								<h3>{round.title}</h3>
								<p>{round.choices[answers[i]].action}</p>
								<p class="prompt">{round.choices[answers[i]].followUp}</p>
							</li>
						{/each}
					</ol>
					<label class="agreement" for="agreement">Wer übernimmt was bis wann? <span>(optional)</span></label>
					<textarea
						id="agreement" rows="3" maxlength="800" bind:value={agreement}
						placeholder="Zum Beispiel ergänzt die Teamleitung bis Freitag die Vertretung im Notfallplan."
						aria-describedby="privacy" autocomplete="off" spellcheck="false"
					></textarea>
					<p class="tip" id="privacy">
						Nutzt nur fiktive Angaben. Eure Antworten bleiben in diesem Tab. Ladet das
						Protokoll vor dem Verlassen als Textdatei herunter, wenn ihr es behalten möchtet.
					</p>
				{/if}
			</section>

			{#if ready}
				<div class="actions">
					{#if step > 0}
						<button type="button" class="btn btn--secondary" onclick={() => showStep(step - 1)}>Zurück</button>
					{/if}
					{#if review}
						<a class="btn btn--primary" href={downloadUrl} download="nyxta-tabletop-protokoll.txt">Protokoll herunterladen</a>
					{:else}
						<button type="button" class="btn btn--primary" disabled={answers[step] === undefined} onclick={() => showStep(step + 1)}>
							{step === rounds.length - 1 ? 'Zur Auswertung' : 'Weiter zu Runde ' + (step + 2)}
							<span aria-hidden="true">→</span>
						</button>
					{/if}
				</div>
				{#if review}
					<details class="transcript">
						<summary>Protokoll als Text anzeigen</summary>
						<pre>{notes}</pre>
					</details>
					<div class="restart">
						{#if confirming}
							<p>Alle Antworten und die Vereinbarung löschen?</p>
							<button type="button" class="btn btn--secondary" onclick={() => confirming = false}>Abbrechen</button>
							<button type="button" class="btn btn--secondary" onclick={startOver}>Löschen und neu starten</button>
						{:else}
							<button type="button" class="reset" onclick={() => confirming = true}>Übung neu starten</button>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	</div>
	<footer class="resource">
		<a href="/kontakt">Feedback zur Übung geben</a>
		<a href="https://lsi.bayern.de/kommunen/tabletop-uebungen/index.html" rel="noreferrer">Mehr zur Methode beim LSI Bayern</a>
	</footer>
</div>

<style>
	.workshop {
		max-width: 1232px;
		padding-block: var(--space-10) var(--space-16);
		overflow-wrap: anywhere;
	}

	.opening, .workspace {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr);
		gap: clamp(32px, 6vw, 88px);
		align-items: start;
	}

	.opening {
		padding-bottom: var(--space-8);
		border-bottom: 1px solid var(--line-strong);
	}

	.kicker, .stage-meta {
		font-size: 13px;
		font-weight: 600;
		color: var(--accent);
		margin-bottom: var(--space-2);
	}

	h1, .stage h2 {
		font-weight: 600;
		letter-spacing: -0.025em;
		line-height: 1.14;
	}

	h1 { font-size: clamp(30px, 3.2vw, 42px); }
	.stage h2 { font-size: clamp(24px, 2.3vw, 30px); scroll-margin-top: 100px; }
	.stage h2:focus { outline: none; }
	.deck, .event {
		font-size: 16.5px;
		color: var(--ink-secondary);
		line-height: 1.65;
		margin-top: var(--space-3);
		text-wrap: pretty;
	}

	.brief, aside {
		font-size: 14px;
		line-height: 1.65;
		color: var(--ink-secondary);
	}

	.brief h2, aside h2, h3 {
		font-size: 15px;
		font-weight: 600;
		color: var(--ink-primary);
		margin-bottom: var(--space-2);
	}

	.workspace { padding-block: var(--space-8) var(--space-12); }
	.stages { grid-column: 1; grid-row: 1; min-width: 0; }
	aside { grid-column: 2; grid-row: 1; }
	ol { list-style: none; padding: 0; }
	aside li {
		display: grid;
		grid-template-columns: 2ch 1fr auto;
		align-items: baseline;
		gap: var(--space-3);
		padding-block: var(--space-3);
		border-bottom: 1px solid var(--line-hairline);
	}

	aside li[aria-current] { color: var(--accent); font-weight: 600; }
	.ordinal, .duration { font-size: 12px; }
	.duration { color: var(--ink-muted); white-space: nowrap; }
	.tip { font-size: 13px; color: var(--ink-muted); line-height: 1.55; margin-top: var(--space-3); }
	.stage + .stage { margin-top: var(--space-10); }
	.enhanced .stage { margin-top: 0; }
	.enhanced .inactive { display: none; }
	@media (scripting: enabled) {
		.stage.inactive, .paper-question { display: none; }
	}

	figure {
		display: flex;
		gap: var(--space-4);
		align-items: center;
		margin-block: var(--space-5);
		background: var(--bg-subtle);
		padding: var(--space-5) var(--space-6);
		border-radius: var(--radius-sm);
	}

	time, .interval { font-size: 13px; font-variant-numeric: tabular-nums; color: var(--ink-secondary); }
	figure strong { display: block; font-size: 19px; font-weight: 600; }
	figure div:last-child { text-align: right; }
	.interval { display: flex; flex: 1; align-items: center; position: relative; justify-content: center; }
	.interval::before {
		content: '';
		width: 100%;
		border-top: 1px dashed var(--accent);
		position: absolute;
	}
	.interval::after {
		content: '';
		position: absolute;
		inset-inline: 0;
		height: 8px;
		border-inline: 8px solid var(--accent);
	}
	.interval span {
		z-index: 1;
		background: var(--bg-subtle);
		padding-inline: var(--space-3);
	}

	fieldset { margin: var(--space-6) 0 0; padding: 0; border: 0; min-width: 0; }
	legend, .agreement {
		padding: 0;
		font-size: 17px;
		font-weight: 600;
		margin-bottom: var(--space-3);
	}

	.choice {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: 13px var(--space-4);
		line-height: 1.5;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}

	.choice + .choice, .paper-question + .choice { margin-top: var(--space-2); }
	.choice:hover { border-color: var(--accent); }
	.choice:has(:checked) {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent);
	}
	input { margin: 0; width: 18px; height: 18px; flex: none; accent-color: var(--accent); }
	.follow-up {
		margin-top: var(--space-5);
		border-left: 2px solid var(--accent);
		padding-left: var(--space-4);
	}
	.follow-up h3 { margin-bottom: var(--space-1); }
	.follow-up p, .prompt, .paper-question { color: var(--ink-secondary); }
	.actions, .restart, .resource {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-6);
	}
	.btn { min-height: 44px; height: auto; line-height: 1.35; padding: 10px 16px; white-space: normal; }
	.btn--primary { margin-left: auto; }
	.btn:disabled { background: var(--bg-raised); color: var(--ink-muted); opacity: 1; cursor: default; }
	.decisions { margin-block: var(--space-6); }
	.decisions li { border-top: 1px solid var(--line-hairline); padding-block: var(--space-4); }
	.decisions li:last-child { border-bottom: 1px solid var(--line-hairline); }
	.prompt { font-size: 14px; margin-top: var(--space-1); }
	.agreement { display: block; }
	.agreement span { font-size: 14px; color: var(--ink-muted); font-weight: 400; }
	textarea {
		display: block;
		font: inherit;
		font-size: 16px;
		background: var(--bg-page);
		color: var(--ink-primary);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		resize: vertical;
		padding: var(--space-3);
		width: 100%;
	}
	textarea::placeholder { color: var(--ink-muted); }
	.transcript { margin-top: var(--space-5); font-size: 14px; }
	.transcript summary { color: var(--accent); cursor: pointer; }
	.transcript pre {
		margin: var(--space-3) 0 0;
		padding: var(--space-4);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font: inherit;
		line-height: 1.6;
		color: var(--ink-primary);
		background: var(--bg-subtle);
		user-select: all;
	}
	.reset { border: 0; background: transparent; padding: 4px 0; font: inherit; cursor: pointer; }
	.resource { justify-content: space-between; margin: 0; padding-top: var(--space-5); border-top: 1px solid var(--line-hairline); }
	.resource a, .reset { color: var(--accent); font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }

	@media (max-width: 900px) {
		.workshop { max-width: 780px; padding-block: var(--space-6) var(--space-10); }
		.opening, .workspace { grid-template-columns: 1fr; gap: var(--space-5); }
		.opening { padding-bottom: var(--space-5); }
		.workspace { padding-block: var(--space-6); }
		aside { grid-column: 1; grid-row: 2; }
		.deck, .event { font-size: 15px; }
	}

	@media (max-width: 500px) {
		figure { gap: var(--space-2); padding: var(--space-3); margin-block: var(--space-4); }
		figure strong { font-size: 15px; }
		time, .interval { font-size: 12px; }
		.interval span { padding-inline: var(--space-1); white-space: nowrap; }
		.interval::after { height: 5px; border-width: 5px; }
		.choice { padding: var(--space-3); font-size: 14px; }
		.btn--primary { flex: 1; }
	}
</style>
