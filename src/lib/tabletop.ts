export interface Round {
	title: string;
	event: string;
	question: string;
	choices: { action: string; followUp: string }[];
}

export const rounds: Round[] = [
	{
		title: 'Ein Konto, zwei Orte',
		event: 'Das SIEM meldet zwei erfolgreiche Anmeldungen mit demselben Konto. Die Ortsangaben stammen von den IP-Adressen. Ein Firmen-VPN könnte den Unterschied erklären.',
		question: 'Was prüft ihr zuerst?',
		choices: [
			{
				action: 'Wir gleichen die Anmeldung mit den VPN-Protokollen ab.',
				followUp: 'Wer hat Zugriff auf die VPN-Protokolle und kann die Verbindung für genau diesen Zeitpunkt zuordnen?'
			},
			{
				action: 'Wir rufen die Kollegin über ihre bekannte Durchwahl an.',
				followUp: 'Wie erreicht ihr sie, wenn sie unterwegs ist und ihr dem betroffenen Konto nicht vertrauen könnt?'
			},
			{
				action: 'Wir vergleichen die Geräte beider Anmeldungen.',
				followUp: 'Woran erkennt ihr ein bekanntes Gerät, und was macht ihr, wenn die Gerätedaten fehlen?'
			}
		]
	},
	{
		title: 'Die Kollegin widerspricht',
		event: 'Um 09:23 Uhr bestätigt die Kollegin am Telefon nur die erste Anmeldung. Für die zweite ist ein neues Gerät vermerkt. Über dieses Konto läuft heute die Lohnabrechnung.',
		question: 'Wen bezieht ihr jetzt als Erstes ein?',
		choices: [
			{
				action: 'Das Team für Incident Response übernimmt die Untersuchung.',
				followUp: 'Welche bestätigten Fakten und welche offenen Fragen braucht das Team bei der Übergabe?'
			},
			{
				action: 'Die Kontoverwaltung prüft die aktiven Sitzungen.',
				followUp: 'Wer bleibt für den Vorfall verantwortlich, während die Kontoverwaltung prüft?'
			},
			{
				action: 'Die Personalabteilung klärt die Folgen einer Unterbrechung.',
				followUp: 'Welche Informationen braucht der Fachbereich für diese Entscheidung, und wer untersucht parallel den Alarm?'
			}
		]
	},
	{
		title: 'Die Freigabe fehlt',
		event: 'Es ist 09:30 Uhr. In zehn Minuten startet die Lohnabrechnung. Die Person, die eine Kontosperre freigeben darf, ist nicht erreichbar. Noch ist unklar, ob jemand Daten eingesehen hat.',
		question: 'Wie kommt ihr rechtzeitig zu einer Entscheidung?',
		choices: [
			{
				action: 'Wir kontaktieren die im Notfallplan benannte Vertretung.',
				followUp: 'Wo findet ihr die aktuelle Vertretung, und darf sie in diesem Fall tatsächlich entscheiden?'
			},
			{
				action: 'Wir eskalieren an die Rufbereitschaft.',
				followUp: 'Auf welchem Weg erreicht ihr sie, und wie lange wartet ihr auf eine Antwort?'
			},
			{
				action: 'Bei uns ist die Zuständigkeit ungeklärt.',
				followUp: 'Wer kann die offene Entscheidung jetzt übernehmen und den Freigabeweg für das nächste Mal festlegen?'
			}
		]
	}
];

export const roundMinutes = 4;
export const reviewMinutes = 3;
export const totalMinutes = rounds.length * roundMinutes + reviewMinutes;

export function exerciseNotes(answers: number[], agreement: string): string {
	const notes = rounds.map((round, i) => {
		const choice = round.choices[answers[i]];
		return [
			`${i + 1}. ${round.title}`,
			round.question,
			choice?.action ?? 'Noch offen',
			choice?.followUp ?? ''
		].join('\n');
	});
	return [
		'Tabletop-Übung fürs SOC · nyxta.dev\nFiktiver Fall mit zwei Anmeldungen',
		...notes,
		'Wer übernimmt was bis wann?\n' + (agreement.trim() || 'Noch offen')
	].join('\n\n') + '\n';
}

export function exerciseFile(notes: string): Blob {
	return new Blob([notes], { type: 'text/plain;charset=utf-8' });
}
