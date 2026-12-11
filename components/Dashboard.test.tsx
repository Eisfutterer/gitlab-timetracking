import { describe, it, expect, vi, beforeEach } from 'vitest';
import Dashboard from './Dashboard';
import { fetchAllIssues, fetchAllTimelogs, fetchEpics, fetchAllGroupPaths, fetchGroupMembers } from '@/lib/gitlab';
import { makeIssue, makeTimelog } from '@/test/fixtures';
import type { DashboardSearchParams } from '@/lib/dashboardFilters';

vi.mock('@/lib/gitlab', () => ({
    fetchAllIssues: vi.fn(), fetchAllTimelogs: vi.fn(), fetchEpics: vi.fn(),
    fetchAllGroupPaths: vi.fn(), fetchGroupMembers: vi.fn(),
}));
vi.mock('./DashboardShell', () => ({ default: () => null }));

const alice = { name: 'Alice', username: 'alice' };

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchGroupMembers).mockResolvedValue([alice]);
    vi.mocked(fetchAllIssues).mockResolvedValue([makeIssue()]);
    vi.mocked(fetchAllTimelogs).mockResolvedValue([makeTimelog({ id: 'log-1', user: alice })]);
    vi.mocked(fetchEpics).mockResolvedValue([]);
    vi.mocked(fetchAllGroupPaths).mockResolvedValue(['g/one', 'g/two']);
});

async function dashboard(params: DashboardSearchParams = {}) {
    const result = await Dashboard({ searchParams: Promise.resolve(params) });
    if (!result.props.chartData) return result;
    const [chartData, epicData] = await Promise.all([result.props.chartData, result.props.epicData]);
    return { ...result, props: { ...chartData, epics: epicData.epics, ganttIssues: epicData.issues } };
}

describe('dashboard data orchestration', () => {
    it('returns the shell without waiting for group discovery or any GitLab data', async () => {
        let resolve!: (paths: string[]) => void;
        vi.mocked(fetchAllGroupPaths).mockReturnValueOnce(new Promise(done => { resolve = done; }));
        const result = await Dashboard({ searchParams: Promise.resolve({}) });
        expect(result.props.epicData).toBeInstanceOf(Promise);
        expect(result.props.chartData).toBeInstanceOf(Promise);
        expect(fetchAllIssues).not.toHaveBeenCalled();
        resolve(['g/one']);
        await Promise.all([result.props.epicData, result.props.chartData]);
    });
    it('streams epic data before a delayed member/timelog track finishes', async () => {
        let resolve!: (members: typeof alice[]) => void;
        vi.mocked(fetchGroupMembers).mockReturnValueOnce(new Promise(done => { resolve = done; }));
        const result = await Dashboard({ searchParams: Promise.resolve({ group: 'g/one' }) });
        let chartsReady = false;
        result.props.chartData.then(() => { chartsReady = true; });
        expect((await result.props.epicData).issues).toHaveLength(1);
        expect(chartsReady).toBe(false);
        resolve([alice]);
        await result.props.chartData;
        expect(chartsReady).toBe(true);
    });
    it('defaults to all course groups when no group is selected', async () => {
        const result = await dashboard();
        expect(fetchAllGroupPaths).toHaveBeenCalledOnce();
        expect(fetchAllIssues).toHaveBeenCalledWith(['g/one', 'g/two']);
        expect(result.props.ganttIssues).toHaveLength(1);
        expect(result.props.leaderboard[0].hours).toBe(1);
    });
    it('supports explicit group selection and the all-groups option', async () => {
        await dashboard({ group: 'g/one' });
        expect(fetchAllIssues).toHaveBeenCalledWith(['g/one']);
        await dashboard({ group: 'all' });
        expect(fetchAllGroupPaths).toHaveBeenCalledOnce();
        expect(fetchAllIssues).toHaveBeenLastCalledWith(['g/one', 'g/two']);
    });
    it('keeps all Gantt issues and filters analytical issues by URL, not iid', async () => {
        const active = makeIssue();
        const otherProject = makeIssue({ webUrl: 'https://gitlab.com/other/project/-/issues/1' });
        vi.mocked(fetchAllIssues).mockResolvedValue([active, otherProject]);
        const result = await dashboard({ from: '2026-11-03', to: '2026-11-03', mode: 'custom' });
        expect(result.props.issues).toEqual([{ ...active, totalTimeSpent: 3600 }]);
        expect(result.props.ganttIssues).toEqual([active, otherProject]);
    });
    it('counts the final day but excludes the following midnight and outsiders with identical names', async () => {
        vi.mocked(fetchAllTimelogs).mockResolvedValue([
            makeTimelog({ user: alice, spentAt: '2026-11-09T23:59:59.999Z' }),
            makeTimelog({ user: alice, spentAt: '2026-11-10T00:00:00Z' }),
            makeTimelog({ user: { name: 'Alice', username: 'outsider' } }),
            makeTimelog({ user: { name: 'Alice' } }),
            makeTimelog({ user: alice, spentAt: '2026-11-02T23:59:59Z' }),
        ].map((log, i) => ({ ...log, id: `log-${i}` })));
        const result = await dashboard({ from: '2026-11-03', to: '2026-11-09', mode: 'custom' });
        expect(result.props.leaderboard[0].hours).toBe(1);
        expect(result.props.lineData).toHaveLength(1);
        expect(String(result.props.lineData[0].week)).toMatch(/^KW /);
    });
    it('loads context once and keeps its hours out of selected-period totals', async () => {
        vi.mocked(fetchAllTimelogs).mockResolvedValue([
            makeTimelog({ user: alice, spentAt: '2026-10-27T12:00:00Z', timeSpent: 7200 }),
            makeTimelog({ user: alice, spentAt: '2026-11-09T23:30:00Z' }),
            makeTimelog({ user: alice, spentAt: '2026-11-10T00:00:00Z', timeSpent: 10800 }),
        ].map((log, i) => ({ ...log, id: `log-${i}` })));
        const result = await dashboard({ from: '2026-11-03', to: '2026-11-09', mode: 'vlw' });
        expect(fetchAllTimelogs).toHaveBeenCalledTimes(2); // Once per group, never twice for context.
        expect(result.props.lineData.map((row: { Alice: number }) => row.Alice)).toEqual([2, 1, 3]);
        expect(result.props.leaderboard[0].hours).toBe(1);
        expect(result.props.projectMetrics.averageVelocity).toBe(1);
        expect(result.props.projectMetrics.totalSprints).toBe(1);
    });
    it('distinguishes members sharing a display name and uses the current member name', async () => {
        vi.mocked(fetchGroupMembers).mockResolvedValue([alice, { name: 'Alice', username: 'alice2' }]);
        vi.mocked(fetchAllTimelogs).mockResolvedValue([
            makeTimelog({ user: { name: 'Old name', username: 'alice' } }),
            makeTimelog({ user: { name: 'Alice', username: 'alice2' } }),
        ].map((log, i) => ({ ...log, id: `log-${i}` })));
        const result = await dashboard();
        expect(result.props.leaderboard.map((entry: { name: string }) => entry.name)).toEqual(['Alice (alice)', 'Alice (alice2)']);
    });
    it('does not include any outsiders when there are no direct members', async () => {
        vi.mocked(fetchGroupMembers).mockResolvedValue([]);
        const result = await dashboard();
        expect(result.props.leaderboard).toEqual([]);
    });
    it('returns an actionable German validation error before making API calls', async () => {
        const result = await dashboard({ from: 'invalid' });
        expect(result.props.children[0].props.role).toBe('alert');
        expect(result.props.children[0].props.children.props.text).toMatch(/Ungültiges Datum/);
        expect(fetchAllIssues).not.toHaveBeenCalled();
    });
});
