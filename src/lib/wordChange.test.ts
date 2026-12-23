import { describe, expect, it } from 'vitest';
import { wordChange } from './wordChange';

describe('wordChange', () => {
	it('finds the changed words between a common start and end', () => {
		expect(wordChange('Der Sensor läuft auf dem Server', 'Der Sensor arbeitet auf dem Server')).toEqual({
			start: 'Der Sensor',
			removed: 'läuft',
			added: 'arbeitet',
			end: 'auf dem Server'
		});
	});

	it('handles additions, removals, repeated words and full replacements', () => {
		expect(wordChange('a b', 'a x b')).toEqual({ start: 'a', removed: '', added: 'x', end: 'b' });
		expect(wordChange('a x b', 'a b')).toEqual({ start: 'a', removed: 'x', added: '', end: 'b' });
		expect(wordChange('a a', 'a a a')).toEqual({ start: 'a a', removed: '', added: 'a', end: '' });
		expect(wordChange('alt', 'neu')).toEqual({ start: '', removed: 'alt', added: 'neu', end: '' });
	});
});
