import { describe, expect, it } from 'vitest';
import { highlightCode } from './highlight';

describe('server-side syntax highlighter', () => {
	it('highlights HAProxy directives, IPs, and comments without breaking HTML escaping', () => {
		const out = highlightCode(
			'# edge\nfrontend https_in\n  server tunnel 10.99.0.2:8443 send-proxy-v2 check',
			'haproxy'
		);
		expect(out).toContain('<span class="hl-comment"># edge</span>');
		expect(out).toContain('<span class="hl-keyword">frontend</span>');
		expect(out).toContain('<span class="hl-number">10.99.0.2:8443</span>');
		expect(out).toContain('<span class="hl-keyword">send-proxy-v2</span>');
	});

	it('highlights bash commands, flags, strings, and comments', () => {
		const out = highlightCode('# test\ncurl -s -o /dev/null -w "%{http_code}\\n" https://nyxta.dev/', 'bash');
		expect(out).toContain('<span class="hl-comment"># test</span>');
		expect(out).toContain('<span class="hl-keyword">curl</span>');
		expect(out).toContain('<span class="hl-number">-s</span>');
		expect(out).toContain('<span class="hl-string">&quot;%{http_code}\\n&quot;</span>');
	});

	it('escapes HTML safely for unknown languages and strings', () => {
		const out = highlightCode('<script>alert("x")</script>', 'unknown');
		expect(out).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
	});
});
