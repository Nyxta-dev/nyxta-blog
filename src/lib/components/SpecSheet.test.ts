import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { ContentMeta, ContentType } from '#lib/contentModel';
import SpecSheet from './SpecSheet.svelte';

const licenseInfo = { id: 'CC-BY-SA-4.0', name: 'Creative Commons', url: 'https://example.org/license' };

function html(type: ContentType, meta: ContentMeta = {}) {
	const { body } = render(SpecSheet, { props: { type, meta, licenseInfo } });
	return body.replace(/<!--.*?-->/g, '');
}

describe('SpecSheet', () => {
	it('shows no empty box when an entry has no properties', () => {
		expect(html('glossar')).not.toContain('Eigenschaften');
		expect(html('glossar', { en_term: 'Playbook' })).toContain('Englischer Begriff');
	});

	it('shows audience and license on templates (#10)', () => {
		const out = html('vorlage', { audience: 'SOC-Teams' });
		expect(out).toContain('SOC-Teams');
		expect(out).toContain('href="https://example.org/license"');
	});

	it('links a rule file only in the download folders or over https', () => {
		expect(html('regel', { rule_file: 'rules/login.yml' })).toContain('href="/rules/login.yml"');
		expect(html('regel', { rule_file: 'https://example.org/a.yml' })).toContain(
			'href="https://example.org/a.yml"'
		);
		const unsafe = html('regel', { rule_file: 'javascript:alert(1)' });
		expect(unsafe).toContain('javascript:alert(1)');
		expect(unsafe).not.toContain('href="javascript:');
	});
});
