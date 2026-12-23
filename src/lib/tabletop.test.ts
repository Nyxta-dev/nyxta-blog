import { describe, expect, it } from 'vitest';
import { exerciseFile, exerciseNotes, reviewMinutes, roundMinutes, rounds, totalMinutes } from './tabletop';

describe('Tabletop-Übung', () => {
	it('reserves time to review three rounds in a quarter of an hour', () => {
		expect(rounds).toHaveLength(3);
		expect(totalMinutes).toBe(15);
		expect(totalMinutes - roundMinutes * rounds.length).toBe(reviewMinutes);
		expect(reviewMinutes).toBeGreaterThan(0);
	});

	it('includes only the selected discussion points and the local agreement', () => {
		for (let i = 0; i < rounds.length; i++) {
			for (const [j, selected] of rounds[i].choices.entries()) {
				const picks = rounds.map((_, n) => n === i ? j : 0);
				const note = exerciseNotes(picks, '  Vertretung bis Freitag klären.  ');
				expect(note).toContain(selected.action);
				expect(note).toContain(selected.followUp);
				expect(note).toContain('Vertretung bis Freitag klären.\n');
				for (const other of rounds[i].choices.filter(c => c !== selected)) {
					expect(note).not.toContain(other.action);
					expect(note).not.toContain(other.followUp);
				}
			}
		}
	});

	it('exports a UTF-8 text file matching the review for every combination', async () => {
		const paths = rounds.reduce<number[][]>((previous, round) =>
			previous.flatMap(path => round.choices.map((_, i) => [...path, i])), [[]]);
		expect(paths).toHaveLength(27);
		for (const path of paths) {
			const note = exerciseNotes(path, 'Übergabe prüfen.\nFrist klären.');
			const file = exerciseFile(note);
			expect(file.type).toBe('text/plain;charset=utf-8');
			expect(await file.text()).toBe(note);
			for (const [i, choice] of path.entries()) {
				expect(note).toContain(rounds[i].choices[choice].action);
				expect(note).toContain(rounds[i].choices[choice].followUp);
			}
			expect(note).toContain('Übergabe prüfen.\nFrist klären.');
		}
	});

	it('allows a blank agreement without mutating the choices', () => {
		const answers = [2, 1, 0];
		expect(exerciseNotes(answers, ' ')).toContain('Noch offen');
		expect(answers).toEqual([2, 1, 0]);
	});
});
