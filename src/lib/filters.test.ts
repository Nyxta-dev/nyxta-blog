import { describe, expect, it } from 'vitest';
import {
	activeFilters,
	libraryFilters,
	splitFilters,
	withoutFilter,
	type FilterField
} from './filters';

const field = (name: string, value = ''): FilterField => ({
	name,
	label: name,
	value,
	all: 'Alle',
	options: []
});

describe('libraryFilters', () => {
	it('offers topic, folder, tag and technique under their URL parameters (#4, #9)', () => {
		const fields = libraryFilters({
			activeTopic: 'SOC',
			activeFolder: '',
			activeTag: '',
			activeMitre: 'T1059',
			topics: [{ topic: 'SOC', count: 2 }],
			folderOptions: [{ value: 'soc/betrieb', label: 'SOC / Betrieb', count: 1 }],
			tags: [{ tag: 'VPN', count: 1 }],
			mitreTechniques: [{ technique: 'T1059', count: 1 }]
		});
		expect(fields.map((f) => [f.name, f.value, f.options.length])).toEqual([
			['topic', 'SOC', 1],
			['folder', '', 1],
			['tag', '', 1],
			['mitre', 'T1059', 1]
		]);
	});
});

describe('splitFilters', () => {
	it('keeps every filter and hides none that is set (#4, #9)', () => {
		const closed = splitFilters([field('topic', 'SOC'), field('folder'), field('tag')], ['topic']);
		expect(closed.main.map((f) => f.name)).toEqual(['topic']);
		expect(closed.more.map((f) => f.name)).toEqual(['folder', 'tag']);
		expect(closed.open).toBe(false);

		const active = splitFilters([field('topic'), field('folder'), field('tag', 'VPN')], ['topic']);
		expect(active.open).toBe(true);
	});
});

describe('activeFilters', () => {
	it('names every filter that is set, with the label of the chosen option', () => {
		const folder = {
			...field('folder', 'soc/betrieb'),
			label: 'Ordner',
			options: [{ value: 'soc/betrieb', label: 'SOC / Betrieb', count: 2 }]
		};
		const mitre = { ...field('mitre', 'T1059'), label: 'MITRE ATT&CK' };
		expect(activeFilters('vpn', [field('topic'), folder, mitre])).toEqual([
			{ name: 'q', text: 'Suche: „vpn“' },
			{ name: 'folder', text: 'Ordner: SOC / Betrieb' },
			{ name: 'mitre', text: 'MITRE ATT&CK: T1059' }
		]);
		expect(activeFilters('', [field('topic')])).toEqual([]);
	});
});

describe('withoutFilter', () => {
	it('removes one filter and keeps the others in the address', () => {
		const url = new URL('https://nyxta.dev/suche?q=a%20b&topic=SOC&tag=VPN');
		expect(withoutFilter(url, 'topic')).toBe('/suche?q=a+b&tag=VPN');
		expect(withoutFilter(new URL('https://nyxta.dev/suche?tag=VPN'), 'tag')).toBe('/suche');
	});
});
