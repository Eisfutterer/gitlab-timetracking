import { cachedGitlabRead } from '@/lib/gitlabCache';
import { fetchAllIssues, fetchAllTimelogs, fetchEpics, fetchGroupMembers } from '@/lib/gitlab';

/** Cache a complete snapshot, not just early pages that may expire during a slow load. */
export function fetchDashboardData(groupPaths: string[], start: Date, end: Date) {
    const key = `dashboard:${JSON.stringify([groupPaths, start.toISOString(), end.toISOString()])}`;
    return cachedGitlabRead(key, async () => {
        const issuesTask = fetchAllIssues(groupPaths);
        const membersTask = Promise.all(groupPaths.map(path => fetchGroupMembers(path)));
        const timelogsTask = membersTask.then(memberArrays => fetchAllTimelogs(start, end, groupPaths,
            Object.fromEntries(groupPaths.map((path, i) => [path, memberArrays[i]]))));
        const [issues, epics, memberArrays, timelogs] = await Promise.all([
            issuesTask, fetchEpics(groupPaths, issuesTask), membersTask, timelogsTask,
        ]);
        return { issues, epics, memberArrays, timelogs };
    });
}
