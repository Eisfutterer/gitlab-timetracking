import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './route';
import { fetchGroupDirectory, fetchAllTimelogs } from '@/lib/gitlab';

vi.mock('@/lib/gitlab', () => ({ fetchGroupDirectory: vi.fn(), fetchAllTimelogs: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); });

describe('lightweight group directory API', () => {
    it('returns all directory entries without calculating time totals', async () => {
        const groups = Array.from({ length: 125 }, (_, i) => ({ name: `Group ${i}`, fullPath: `course/g${i}` }));
        vi.mocked(fetchGroupDirectory).mockResolvedValue(groups);
        expect(await (await GET()).json()).toEqual(groups);
        expect(fetchAllTimelogs).not.toHaveBeenCalled();
    });
    it('reports directory fetch failures', async () => {
        vi.mocked(fetchGroupDirectory).mockRejectedValue(new Error('offline'));
        expect((await GET()).status).toBe(500);
    });
});
