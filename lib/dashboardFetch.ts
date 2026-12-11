import { cachedGitlabRead } from '@/lib/gitlabCache';
import { fetchAllIssues, fetchAllTimelogs, fetchEpics, fetchGroupMembers } from '@/lib/gitlab';

/** Independent, complete collections: epic/Gantt data never waits for timelogs. */
export function fetchDashboardStages(groupPaths: string[], start: Date, end: Date) {
    const scope = JSON.stringify(groupPaths);
    const readIssues = () => cachedGitlabRead(`complete-issues:${scope}`, () => fetchAllIssues(groupPaths));
    const epicData = cachedGitlabRead(`epic-data:${scope}`, async () => {
        const issuesTask = readIssues();
        const [issues, epics] = await Promise.all([issuesTask, fetchEpics(groupPaths, issuesTask)]);
        return { issues, epics };
    });
    const statistics = cachedGitlabRead(`statistics:${JSON.stringify([groupPaths, start.toISOString(), end.toISOString()])}`, async () => {
        const issuesTask = readIssues();
        const groupsTask = Promise.all(groupPaths.map(async path => {
            // One slow member directory must not block another group's timelog pipeline.
            const members = await fetchGroupMembers(path);
            const timelogs = await fetchAllTimelogs(start, end, [path], { [path]: members });
            return { members, timelogs };
        }));
        const [issues, groups] = await Promise.all([issuesTask, groupsTask]);
        const seen = new Set<string>();
        const timelogs = groups.flatMap(group => group.timelogs).filter(log => {
            if (!log.id) return true;
            if (seen.has(log.id)) return false;
            seen.add(log.id);
            return true;
        });
        return { issues, timelogs, memberArrays: groups.map(group => group.members) };
    });
    return { epicData, statistics };
}

/** Complete-snapshot API retained for callers that need all tracks together. */
export function fetchDashboardData(groupPaths: string[], start: Date, end: Date) {
    return cachedGitlabRead(`dashboard:${JSON.stringify([groupPaths, start.toISOString(), end.toISOString()])}`, async () => {
        const stages = fetchDashboardStages(groupPaths, start, end);
        const [epicData, statistics] = await Promise.all([stages.epicData, stages.statistics]);
        return { ...statistics, epics: epicData.epics };
    });
}

export type EpicData = Awaited<ReturnType<typeof fetchDashboardStages>['epicData']>;
export type StatisticsData = Awaited<ReturnType<typeof fetchDashboardStages>['statistics']>;
