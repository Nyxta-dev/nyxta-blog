import { afterEach, describe, expect, it, vi } from 'vitest';
import { getUpload } from './db';
import { socialImage } from './socialImage';

vi.mock('./db', () => ({ getUpload: vi.fn(async () => null) }));

afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe('social preview rendering', () => {
	it('coalesces requests, caps concurrent work and permits retry after a transient failure', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const first = socialImage('a.svg');
		const duplicate = socialImage('a.svg');
		const second = socialImage('b.svg');
		const excess = socialImage('c.svg');
		await Promise.all([first, duplicate, second, excess]);
		expect(getUpload).toHaveBeenCalledTimes(2);
		expect(getUpload).not.toHaveBeenCalledWith('c.svg');
		await socialImage('a.svg');
		expect(getUpload).toHaveBeenCalledTimes(2);
		await socialImage('c.svg');
		expect(getUpload).toHaveBeenCalledTimes(3);
		vi.advanceTimersByTime(60_001);
		await socialImage('a.svg');
		expect(getUpload).toHaveBeenCalledTimes(4);
	});

	it('evicts the least recently used entry, including failed renders', async () => {
		for (let i = 0; i < 32; i++) await socialImage('item-' + i);
		await socialImage('item-0');
		await socialImage('item-32');
		await socialImage('item-0');
		expect(getUpload).toHaveBeenCalledTimes(33);
		await socialImage('item-1');
		expect(getUpload).toHaveBeenCalledTimes(34);
	});

	it.each([
		['oversize.svg', 'image/svg+xml', Buffer.alloc(2 * 1024 * 1024 + 1)],
		['tall.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="500"/>')],
		['other.svg', 'image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"/>')]
	] as const)('rejects unusable covers such as %s', async (id, mime_type, data) => {
		vi.mocked(getUpload).mockResolvedValueOnce({
			id, filename: id, mime_type, data, source_kind: 'upload',
			created_by: 'test', created_at: new Date().toISOString(),
			draw_drawing_id: null, draw_drawing_name: null, draw_space: null, draw_exported_at: null, draw_crop: null
		});
		expect(await socialImage(id)).toBeNull();
	});
});
