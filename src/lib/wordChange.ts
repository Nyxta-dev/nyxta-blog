/** The changed words between two versions of a passage, with the unchanged start and end around them. */
export function wordChange(before: string, after: string) {
	const a = before.split(' ');
	const b = after.split(' ');
	const shorter = Math.min(a.length, b.length);
	let start = 0;
	while (start < shorter && a[start] === b[start]) start += 1;
	let end = 0;
	while (end < shorter - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
	return {
		start: a.slice(0, start).join(' '),
		removed: a.slice(start, a.length - end).join(' '),
		added: b.slice(start, b.length - end).join(' '),
		end: a.slice(a.length - end).join(' ')
	};
}
