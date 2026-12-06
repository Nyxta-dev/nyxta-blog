function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

interface LangProfile {
	lineComment?: RegExp;
	keywords: Set<string>;
}

const PROFILES: Record<string, LangProfile> = {
	haproxy: {
		lineComment: /^#.*/,
		keywords: new Set([
			'global',
			'defaults',
			'frontend',
			'backend',
			'listen',
			'bind',
			'mode',
			'option',
			'default_backend',
			'use_backend',
			'server',
			'acl',
			'timeout',
			'tcp',
			'http',
			'check',
			'backup',
			'send-proxy-v2',
			'tcplog',
			'httplog',
			'http-request',
			'tcp-request'
		])
	},
	nginx: {
		lineComment: /^#.*/,
		keywords: new Set([
			'server',
			'location',
			'upstream',
			'listen',
			'server_name',
			'proxy_pass',
			'proxy_set_header',
			'return',
			'try_files',
			'root',
			'ssl_certificate',
			'ssl_certificate_key',
			'include',
			'add_header'
		])
	},
	nftables: {
		lineComment: /^#.*/,
		keywords: new Set([
			'table',
			'inet',
			'ip',
			'ip6',
			'set',
			'chain',
			'type',
			'filter',
			'hook',
			'input',
			'output',
			'forward',
			'priority',
			'policy',
			'accept',
			'drop',
			'reject',
			'flags',
			'timeout',
			'tcp',
			'udp',
			'dport',
			'sport',
			'saddr',
			'daddr',
			'ipv4_addr',
			'ipv6_addr',
			'ct',
			'state',
			'established',
			'related',
			'flush',
			'ruleset'
		])
	},
	bash: {
		lineComment: /^#.*/,
		keywords: new Set([
			'if',
			'then',
			'else',
			'elif',
			'fi',
			'for',
			'in',
			'do',
			'done',
			'case',
			'esac',
			'while',
			'export',
			'local',
			'sudo',
			'curl',
			'cscli',
			'systemctl',
			'docker',
			'kubectl',
			'wg',
			'nft',
			'apt',
			'git',
			'npm',
			'ssh'
		])
	},
	yaml: {
		lineComment: /^#.*/,
		keywords: new Set(['true', 'false', 'null', 'yes', 'no'])
	},
	sql: {
		lineComment: /^--.*/,
		keywords: new Set([
			'SELECT',
			'FROM',
			'WHERE',
			'INSERT',
			'INTO',
			'VALUES',
			'UPDATE',
			'SET',
			'DELETE',
			'CREATE',
			'TABLE',
			'ALTER',
			'DROP',
			'INDEX',
			'PRIMARY',
			'KEY',
			'SERIAL',
			'INT',
			'INTEGER',
			'TEXT',
			'BOOLEAN',
			'TIMESTAMPTZ',
			'UNIQUE',
			'NOT',
			'NULL',
			'DEFAULT',
			'REFERENCES',
			'ON',
			'JOIN',
			'LEFT',
			'INNER',
			'ORDER',
			'BY',
			'LIMIT',
			'AND',
			'OR',
			'AS'
		])
	},
	ts: {
		lineComment: /^\/\/.*/,
		keywords: new Set([
			'import',
			'export',
			'from',
			'const',
			'let',
			'var',
			'function',
			'async',
			'await',
			'return',
			'if',
			'else',
			'for',
			'of',
			'in',
			'while',
			'try',
			'catch',
			'finally',
			'throw',
			'new',
			'type',
			'interface',
			'class',
			'extends',
			'implements',
			'true',
			'false',
			'null',
			'undefined',
			'void'
		])
	},
	dockerfile: {
		lineComment: /^#.*/,
		keywords: new Set([
			'FROM',
			'AS',
			'WORKDIR',
			'COPY',
			'ADD',
			'RUN',
			'ENV',
			'ARG',
			'EXPOSE',
			'USER',
			'CMD',
			'ENTRYPOINT',
			'HEALTHCHECK',
			'LABEL'
		])
	},
	json: {
		keywords: new Set(['true', 'false', 'null'])
	},
	css: {
		keywords: new Set([
			'@media',
			'@layer',
			'@supports',
			'@import',
			'var',
			'calc',
			'clamp',
			'minmax',
			'none',
			'auto',
			'solid',
			'flex',
			'grid',
			'block',
			'inline-flex'
		])
	}
};

const ALIASES: Record<string, string> = {
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	yml: 'yaml',
	js: 'ts',
	javascript: 'ts',
	typescript: 'ts',
	svelte: 'ts',
	docker: 'dockerfile',
	haproxycfg: 'haproxy',
	nft: 'nftables'
};

function resolveProfile(lang: string): { key: string; profile: LangProfile } | null {
	const raw = lang.trim().toLowerCase();
	if (!raw) return null;
	const key = ALIASES[raw] || raw;
	const profile = PROFILES[key];
	return profile ? { key, profile } : null;
}

function span(cls: string, raw: string): string {
	return `<span class="hl-${cls}">${escapeHtml(raw)}</span>`;
}

function highlightLine(line: string, langKey: string, profile: LangProfile): string {
	// YAML key highlighting at start of line
	if (langKey === 'yaml') {
		const trimmed = line.trimStart();
		if (trimmed.startsWith('#')) {
			return span('comment', line);
		}
		const yamlKey = line.match(/^(\s*-?\s*)([A-Za-z0-9_.-]+)(:)(\s*)(.*)$/);
		if (yamlKey) {
			const [, indent, key, colon, space, rest] = yamlKey;
			return (
				escapeHtml(indent) +
				span('keyword', key) +
				escapeHtml(colon + space) +
				highlightTokens(rest, langKey, profile)
			);
		}
	}
	return highlightTokens(line, langKey, profile);
}

function highlightTokens(text: string, langKey: string, profile: LangProfile): string {
	let out = '';
	let i = 0;

	while (i < text.length) {
		const slice = text.slice(i);

		// Line comment (ensure # is at start or preceded by whitespace for shell/haproxy/yaml/nft)
		if (profile.lineComment) {
			const prev = i > 0 ? text[i - 1] : ' ';
			if (/\s/.test(prev)) {
				const cm = slice.match(profile.lineComment);
				if (cm) {
					out += span('comment', cm[0]);
					i += cm[0].length;
					continue;
				}
			}
		}

		// Quoted string ("..." or '...')
		if (slice[0] === '"' || slice[0] === "'") {
			const quote = slice[0];
			let end = 1;
			while (end < slice.length) {
				if (slice[end] === '\\' && end + 1 < slice.length) {
					end += 2;
					continue;
				}
				if (slice[end] === quote) {
					end += 1;
					break;
				}
				end += 1;
			}
			const rawStr = slice.slice(0, end);
			// In JSON, keys before ':' get keyword styling, values get string styling
			if (langKey === 'json' && /^\s*:/.test(slice.slice(end))) {
				out += span('keyword', rawStr);
			} else {
				out += span('string', rawStr);
			}
			i += end;
			continue;
		}

		// CLI flags in bash (-o, --host)
		if (langKey === 'bash' && (i === 0 || /\s/.test(text[i - 1]))) {
			const flag = slice.match(/^--?[A-Za-z0-9][A-Za-z0-9_-]*/);
			if (flag) {
				out += span('number', flag[0]);
				i += flag[0].length;
				continue;
			}
		}

		// Numbers, ports (:443), IPv4 literals
		if (i === 0 || /[\s=:(,[{]/.test(text[i - 1])) {
			const num = slice.match(/^\d+(?:\.\d+)*(?::\d+)?(?:\/\d+)?\b/);
			if (num) {
				out += span('number', num[0]);
				i += num[0].length;
				continue;
			}
		}

		// Identifiers / keywords (supports hyphenated directives like send-proxy-v2 and @media)
		const word = slice.match(/^@?[A-Za-z_][A-Za-z0-9_-]*/);
		if (word) {
			const token = word[0];
			const match =
				langKey === 'sql' || langKey === 'dockerfile'
					? profile.keywords.has(token.toUpperCase())
					: profile.keywords.has(token);
			out += match ? span('keyword', token) : escapeHtml(token);
			i += token.length;
			continue;
		}

		out += escapeHtml(slice[0]);
		i += 1;
	}

	return out;
}

/**
 * Restrained Swiss-print server-side syntax highlighter (4 semantic token classes).
 * Always returns HTML-escaped output safe for insertion inside <code>...</code>.
 */
export function highlightCode(code: string, lang = ''): string {
	const resolved = resolveProfile(lang);
	if (!resolved) {
		return escapeHtml(code);
	}
	const { key, profile } = resolved;
	return code
		.split('\n')
		.map((line) => highlightLine(line, key, profile))
		.join('\n');
}
