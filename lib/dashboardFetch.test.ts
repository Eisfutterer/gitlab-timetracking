import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchDashboardData, fetchDashboardStages } from './dashboardFetch';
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
    it('starts a ready group before waiting for a slow group member directory', async () => {
        let resolveSlow!: (members: { name: string; username: string }[]) => void;
        vi.mocked(fetchGroupMembers).mockImplementation(path => path === 'g/slow'
            ? new Promise(done => { resolveSlow = done; }) : Promise.resolve([{ name: 'Alice', username: 'alice' }]));
        const stages = fetchDashboardStages(['g/fast', 'g/slow'], start, end);
        await stages.epicData;
        expect(fetchAllTimelogs).toHaveBeenCalledWith(start, end, ['g/fast'], { 'g/fast': [{ name: 'Alice', username: 'alice' }] });
        expect(fetchAllTimelogs).toHaveBeenCalledTimes(1);
        resolveSlow([{ name: 'Bob', username: 'bob' }]);
        const data = await stages.statistics;
        expect(fetchAllTimelogs).toHaveBeenCalledTimes(2);
        expect(data.memberArrays).toEqual([[{ name: 'Alice', username: 'alice' }], [{ name: 'Bob', username: 'bob' }]]);
    });
    it('does not hold ready statistics behind a slow epic track', async () => {
        let resolve!: (epics: ReturnType<typeof makeEpic>[]) => void;
        vi.mocked(fetchEpics).mockReturnValueOnce(new Promise(done => { resolve = done; }));
        const stages = fetchDashboardStages(['g/path'], start, end);
        expect((await stages.statistics).timelogs).toHaveLength(1);
        resolve([makeEpic()]);
        expect((await stages.epicData).epics).toHaveLength(1);
    });
    it('deduplicates overlapping group timelogs by id, never by their values', async () => {
        const shared = makeTimelog({ id: 'shared' });
        const anonymous = makeTimelog();
        vi.mocked(fetchAllTimelogs).mockResolvedValueOnce([shared, anonymous]).mockResolvedValueOnce([shared, anonymous]);
        const data = await fetchDashboardStages(['g/one', 'g/two'], start, end).statistics;
        expect(data.timelogs).toHaveLength(3);
        expect(data.timelogs.filter(log => log.id === 'shared')).toHaveLength(1);
    });
    it('reuses complete epic/issue data across different date filters', async () => {
        const first = fetchDashboardStages(['g/path'], start, end);
        await Promise.all([first.epicData, first.statistics]);
        const second = fetchDashboardStages(['g/path'], new Date('2026-10-01'), end);
        await Promise.all([second.epicData, second.statistics]);
        expect(fetchAllIssues).toHaveBeenCalledOnce();
        expect(fetchEpics).toHaveBeenCalledOnce();
        expect(fetchAllTimelogs).toHaveBeenCalledTimes(2);
    });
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
