import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './route';
import { fetchGroupDirectory, fetchGroupTimeTotal } from '@/lib/gitlab';

vi.mock('@/lib/gitlab', () => ({ fetchGroupDirectory: vi.fn(), fetchGroupTimeTotal: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); });

describe('group comparison API', () => {
    it('returns every group with complete timelog totals', async () => {
        const groups = [{ name: 'One', fullPath: 'g/one' }, { name: 'Two', fullPath: 'g/two' }];
        vi.mocked(fetchGroupDirectory).mockResolvedValue(groups);
        vi.mocked(fetchGroupTimeTotal).mockResolvedValueOnce(3600).mockResolvedValueOnce(7200);
        const response = await GET();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual([
            { ...groups[1], totalHours: 2, memberCount: 0, issueCount: 0 },
            { ...groups[0], totalHours: 1, memberCount: 0, issueCount: 0 },
        ]);
        expect(fetchGroupTimeTotal).toHaveBeenCalledWith('g/one');
    });
    it('returns an empty list for no groups', async () => {
        vi.mocked(fetchGroupDirectory).mockResolvedValue([]);
        expect(await (await GET()).json()).toEqual([]);
    });
    it('fails instead of omitting a group whose timelogs failed', async () => {
        vi.mocked(fetchGroupDirectory).mockResolvedValue([{ name: 'One', fullPath: 'g/one' }]);
        vi.mocked(fetchGroupTimeTotal).mockRejectedValue(new Error('offline'));
        const response = await GET();
        expect(response.status).toBe(500);
        expect((await response.json()).error).toContain('offline');
    });
});
