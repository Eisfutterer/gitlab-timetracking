import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchDashboardData } from './dashboardFetch';
import { fetchAllIssues, fetchAllTimelogs, fetchEpics, fetchGroupMembers } from '@/lib/gitlab';
import { invalidateGitlabCache } from '@/lib/gitlabCache';
import { makeIssue, makeEpic, makeTimelog } from '@/test/fixtures';

vi.mock('@/lib/gitlab', () => ({ fetchAllIssues: vi.fn(), fetchAllTimelogs: vi.fn(), fetchEpics: vi.fn(), fetchGroupMembers: vi.fn() }));
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAllIssues).mockResolvedValue([makeIssue()]);
    vi.mocked(fetchEpics).mockResolvedValue([makeEpic()]);
    vi.mocked(fetchAllTimelogs).mockResolvedValue([makeTimelog()]);
    vi.mocked(fetchGroupMembers).mockResolvedValue([{ name: 'Alice', username: 'alice' }]);
});

const start = new Date('2026-09-01');
const end = new Date('2027-09-01');
describe('complete dashboard snapshot cache', () => {
    it('retains the entire completed snapshot and reloads it after manual invalidation', async () => {
        const first = await fetchDashboardData(['g/path'], start, end);
        expect(await fetchDashboardData(['g/path'], start, end)).toEqual(first);
        expect(fetchAllIssues).toHaveBeenCalledOnce();
        expect(fetchEpics).toHaveBeenCalledOnce();
        expect(fetchAllTimelogs).toHaveBeenCalledOnce();
        invalidateGitlabCache();
        expect(await fetchDashboardData(['g/path'], start, end)).toEqual(first);
        expect(fetchAllIssues).toHaveBeenCalledTimes(2);
    });
    it('starts its TTL at completion, even if fetching takes more than 30 seconds', async () => {
        const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
        vi.mocked(fetchAllTimelogs).mockImplementationOnce(async () => {
            clock.mockReturnValue(41000);
            return [makeTimelog()];
        });
        await fetchDashboardData(['g/path'], start, end);
        clock.mockReturnValue(70000);
        await fetchDashboardData(['g/path'], start, end);
        expect(fetchAllTimelogs).toHaveBeenCalledOnce();
        clock.mockReturnValue(71000);
        await fetchDashboardData(['g/path'], start, end);
        expect(fetchAllTimelogs).toHaveBeenCalledTimes(2);
    });
    it('does not cache a partial dataset after one fetch fails', async () => {
        vi.mocked(fetchEpics).mockRejectedValueOnce(new Error('epic failure'));
        await expect(fetchDashboardData(['g/path'], start, end)).rejects.toThrow('epic failure');
        expect((await fetchDashboardData(['g/path'], start, end)).epics).toHaveLength(1);
        expect(fetchEpics).toHaveBeenCalledTimes(2);
    });
});
