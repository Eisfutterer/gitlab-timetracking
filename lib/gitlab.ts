import { GITLAB_CONFIG } from '@/config/dashboardConfig';
import { Issue, Timelog, Epic, EpicIssue, MergeRequest } from '@/types/dashboard';
import { cachedGitlabRead } from '@/lib/gitlabCache';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function graphql(query: string): Promise<any> {
    return cachedGitlabRead(query, async () => {
        const res = await fetch(GITLAB_CONFIG.API_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${process.env.GITLAB_TOKEN}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query }),
            cache: 'no-store',
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`GitLab API ${res.status}: ${text.slice(0, 200)}`);
        }
        const json = await res.json();
        if (json.errors) throw new Error(json.errors[0]?.message ?? 'GraphQL error');
        return json.data;
    });
}

interface PageInfo { hasNextPage: boolean; endCursor?: string | null }
function nextCursor(pageInfo: PageInfo, previous: string | null): string | null {
    if (!pageInfo.hasNextPage) return null;
    if (!pageInfo.endCursor || pageInfo.endCursor === previous) throw new Error('GitLab pagination did not advance');
    return pageInfo.endCursor;
}

function requireCompleteConnection<T>(connection: T | null | undefined, cursor: string | null): connection is T {
    if (!connection && cursor) throw new Error('GitLab connection disappeared during pagination');
    return !!connection;
}

export interface GroupDirectoryEntry { name: string; fullPath: string }

export async function fetchGroupDirectory(): Promise<GroupDirectoryEntry[]> {
    const groups: GroupDirectoryEntry[] = [];
    let cursor: string | null = null;
    do {
        const data = await graphql(`
        {
            group(fullPath: "${GITLAB_CONFIG.PARENT_GROUP_PATH}") {
                descendantGroups(first: 100, after: ${JSON.stringify(cursor)}) {
                    nodes { name fullPath }
                    pageInfo { hasNextPage endCursor }
                }
            }
        }
    `);
        const connection = data?.group?.descendantGroups;
        if (!requireCompleteConnection(connection, cursor)) break;
        groups.push(...connection.nodes);
        cursor = nextCursor(connection.pageInfo, cursor);
    } while (cursor);
    return groups.length > 0 ? groups : GITLAB_CONFIG.GROUP_PATHS.map(fullPath => ({ fullPath, name: fullPath.split('/').pop()! }));
}

export async function fetchAllGroupPaths(): Promise<string[]> {
    return (await fetchGroupDirectory()).map(group => group.fullPath);
}

export async function fetchGroupMembers(groupPath: string): Promise<{ name: string; username: string }[]> {
    try {
        const members: { name: string; username: string }[] = [];
        let cursor: string | null = null;
        do {
            const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    groupMembers(first: 100, relations: [DIRECT], after: ${JSON.stringify(cursor)}) {
                        nodes { user { name username } }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);
            const connection = data?.group?.groupMembers;
            if (!requireCompleteConnection(connection, cursor)) break;
            const nodes: Array<{ user: { name: string; username: string } }> = connection.nodes;
            members.push(...nodes.map(n => n.user).filter(u => !u.username.includes('_bot_')));
            cursor = nextCursor(connection.pageInfo, cursor);
        } while (cursor);
        return members;
    } catch {
        // Fail rather than displaying incomplete/zero team totals after an API failure.
        throw new Error('GitLab-Gruppenmitglieder konnten nicht vollständig geladen werden.');
    }
}


async function fetchIssuesForGroup(groupPath: string): Promise<Issue[]> {
    let allIssues: Issue[] = [];
    let hasNextPage = true;
    let endCursor: string | null = null;

    while (hasNextPage) {
        const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    issues(first: 100, includeSubgroups: true, after: ${endCursor ? `"${endCursor}"` : 'null'}) {
                        nodes {
                            title iid state createdAt closedAt webUrl
                            description startDate dueDate
                            assignees { nodes { name username } }
                            labels { nodes { title } }
                            timeEstimate
                            totalTimeSpent
                            milestone { title startDate dueDate webPath }
                            epic { id iid title }
                        }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);

        const issuesData = data?.group?.issues;
        if (!requireCompleteConnection(issuesData, endCursor)) break;
        allIssues = [...allIssues, ...issuesData.nodes];
        endCursor = nextCursor(issuesData.pageInfo, endCursor);
        hasNextPage = endCursor !== null;
    }

    return allIssues;
}

export async function fetchAllIssues(groupPaths?: string[]): Promise<Issue[]> {
    const paths = groupPaths ?? GITLAB_CONFIG.GROUP_PATHS;
    const results = await Promise.all(
        paths.map(path => fetchIssuesForGroup(path))
    );
    return Array.from(new Map(results.flat().map(issue => [issue.webUrl, issue])).values());
}

async function fetchTimelogsForGroup(groupPath: string, startDate: Date, endDate: Date): Promise<Timelog[]> {
    let allTimelogs: Timelog[] = [];
    let hasNextPage = true;
    let endCursor: string | null = null;

    while (hasNextPage) {
        const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    timelogs(
                        first: 100,
                        after: ${endCursor ? `"${endCursor}"` : 'null'},
                        startDate: "${startDate.toISOString()}",
                        endDate: "${endDate.toISOString()}"
                    ) {
                        nodes {
                            id
                            user { name username }
                            issue {
                                title iid webUrl
                                labels { nodes { title } }
                                timeEstimate
                                totalTimeSpent
                            }
                            spentAt
                            timeSpent
                        }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);

        const timelogsData = data?.group?.timelogs;
        if (!requireCompleteConnection(timelogsData, endCursor)) break;
        allTimelogs = [...allTimelogs, ...timelogsData.nodes];
        endCursor = nextCursor(timelogsData.pageInfo, endCursor);
        hasNextPage = endCursor !== null;
    }

    return allTimelogs;
}

async function fetchTimelogsForUser(groupPath: string, username: string, startDate: Date, endDate: Date): Promise<Timelog[]> {
    let allTimelogs: Timelog[] = [];
    let hasNextPage = true;
    let endCursor: string | null = null;

    while (hasNextPage) {
        const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    timelogs(
                        first: 100,
                        after: ${endCursor ? `"${endCursor}"` : 'null'},
                        startDate: "${startDate.toISOString()}",
                        endDate: "${endDate.toISOString()}",
                        username: "${username}"
                    ) {
                        nodes {
                            id
                            user { name username }
                            issue {
                                title iid webUrl
                                labels { nodes { title } }
                                timeEstimate
                                totalTimeSpent
                            }
                            spentAt
                            timeSpent
                        }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);

        const timelogsData = data?.group?.timelogs;
        if (!requireCompleteConnection(timelogsData, endCursor)) break;
        allTimelogs = [...allTimelogs, ...timelogsData.nodes];
        endCursor = nextCursor(timelogsData.pageInfo, endCursor);
        hasNextPage = endCursor !== null;
    }

    return allTimelogs;
}

export async function fetchAllTimelogs(startDate: Date, endDate: Date, groupPaths?: string[], membersByGroup?: Record<string, { name: string; username: string }[]>): Promise<Timelog[]> {
    const paths = groupPaths ?? GITLAB_CONFIG.GROUP_PATHS;

    const results = await Promise.all(
        paths.map(path => {
            const members = membersByGroup?.[path];
            if (members) {
                return Promise.all(
                    members.map(m => fetchTimelogsForUser(path, m.username, startDate, endDate))
                ).then(r => r.flat());
            }
            return fetchTimelogsForGroup(path, startDate, endDate);
        })
    );
    const seen = new Set<string>();
    return results.flat().filter(log => {
        if (!log.id) return true;
        if (seen.has(log.id)) return false;
        seen.add(log.id);
        return true;
    });
}

const EPIC_ISSUE_FIELDS = `title iid state webUrl createdAt closedAt startDate dueDate
    milestone { title startDate dueDate webPath }
    labels { nodes { title } } assignees { nodes { name username } } timeEstimate totalTimeSpent`;

async function fetchEpicIssues(groupPath: string, iid: string): Promise<EpicIssue[]> {
    const issues: EpicIssue[] = [];
    let cursor: string | null = null;
    do {
        const data = await graphql(`{
            group(fullPath: ${JSON.stringify(groupPath)}) {
                epic(iid: ${JSON.stringify(iid)}) {
                    issues(first: 100, after: ${JSON.stringify(cursor)}) {
                        nodes { ${EPIC_ISSUE_FIELDS} }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        }`);
        const connection = data?.group?.epic?.issues;
        if (!connection) throw new Error('GitLab epic issues could not be loaded completely');
        issues.push(...connection.nodes);
        cursor = nextCursor(connection.pageInfo, cursor);
    } while (cursor);
    return issues;
}

type FetchedEpic = Omit<Epic, 'issues' | 'children'> & {
    parent?: { id: string };
    issues: { nodes: Array<{ webUrl: string }>; pageInfo?: PageInfo };
};

async function fetchEpicsForGroup(groupPath: string, knownIssues: Promise<Map<string, Issue>>): Promise<Epic[]> {
    let allEpics: FetchedEpic[] = [];
    let hasNextPage = true;
    let endCursor: string | null = null;

    while (hasNextPage) {
        const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    epics(first: 50, after: ${endCursor ? `"${endCursor}"` : 'null'}) {
                        nodes {
                            id iid title state createdAt closedAt webUrl
                            parent { id }
                            issues(first: 100) {
                                nodes { webUrl }
                                pageInfo { hasNextPage endCursor }
                            }
                        }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);

        const epicsData = data?.group?.epics;
        if (!requireCompleteConnection(epicsData, endCursor)) break;
        allEpics = [...allEpics, ...epicsData.nodes];
        endCursor = nextCursor(epicsData.pageInfo, endCursor);
        hasNextPage = endCursor !== null;
    }

    const issueMap = await knownIssues;
    const hydrated = await Promise.all(allEpics.map(async epic => {
        // Most epics reuse flat issues. Large or cross-group epics get a fully paginated
        // fallback, so removing duplicate payloads never removes attached issues.
        const needsFallback = epic.issues.pageInfo?.hasNextPage
            || epic.issues.nodes.some(issue => !issueMap.has(issue.webUrl));
        const issues = needsFallback ? await fetchEpicIssues(groupPath, epic.iid)
            : epic.issues.nodes.map(issue => issueMap.get(issue.webUrl)!);
        return { ...epic, issues: { nodes: issues }, children: { nodes: [] as Epic[] } };
    }));
    const epicMap = new Map<string, Epic & { parent?: { id: string } }>(hydrated.map(epic => [epic.id, epic]));

    const roots: Epic[] = [];
    epicMap.forEach(epic => {
        const parent = (epic as Epic & { parent?: { id: string } }).parent;
        if (parent?.id && epicMap.has(parent.id)) {
            epicMap.get(parent.id)!.children.nodes.push(epic);
        } else {
            roots.push(epic);
        }
    });

    return roots;
}

export async function fetchEpics(groupPaths?: string[], issues?: Issue[] | Promise<Issue[]>): Promise<Epic[]> {
    const paths = groupPaths ?? [...GITLAB_CONFIG.GROUP_PATHS];
    const knownIssues = Promise.resolve(issues ?? fetchAllIssues(paths))
        .then(items => new Map(items.map(issue => [issue.webUrl, issue])));
    const results = await Promise.all(paths.map(path => fetchEpicsForGroup(path, knownIssues)));
    return results.flat();
}

async function fetchMergeRequestsForGroup(groupPath: string): Promise<MergeRequest[]> {
    let allMRs: MergeRequest[] = [];
    let hasNextPage = true;
    let endCursor: string | null = null;

    while (hasNextPage) {
        const data = await graphql(`
            {
                group(fullPath: "${groupPath}") {
                    mergeRequests(first: 100, after: ${endCursor ? `"${endCursor}"` : 'null'}) {
                        nodes {
                            iid title state createdAt mergedAt webUrl
                            author { name username }
                            reviewers { nodes { name username } }
                            labels { nodes { title } }
                        }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        `);

        const mrData = data?.group?.mergeRequests;
        if (!requireCompleteConnection(mrData, endCursor)) break;
        allMRs = [...allMRs, ...mrData.nodes];
        endCursor = nextCursor(mrData.pageInfo, endCursor);
        hasNextPage = endCursor !== null;
    }

    return allMRs;
}

export async function fetchMergeRequests(groupPaths?: string[]): Promise<MergeRequest[]> {
    const paths = groupPaths ?? GITLAB_CONFIG.GROUP_PATHS;
    const results = await Promise.all(paths.map(path => fetchMergeRequestsForGroup(path)));
    return results.flat();
}

/** Lightweight comparison totals; still follows every timelog page. */
export async function fetchGroupTimeTotal(groupPath: string): Promise<number> {
    let total = 0;
    let cursor: string | null = null;
    do {
        const data = await graphql(`{
            group(fullPath: ${JSON.stringify(groupPath)}) {
                timelogs(first: 100, after: ${JSON.stringify(cursor)},
                    startDate: "2026-09-01T00:00:00.000Z", endDate: "2027-09-01T23:59:59.999Z") {
                    nodes { timeSpent }
                    pageInfo { hasNextPage endCursor }
                }
            }
        }`);
        const connection = data?.group?.timelogs;
        if (!requireCompleteConnection(connection, cursor)) break;
        connection.nodes.forEach((log: { timeSpent: number }) => { total += log.timeSpent; });
        cursor = nextCursor(connection.pageInfo, cursor);
    } while (cursor);
    return total;
}

export async function fetchIssueNotes(groupPath: string, issueIid: string): Promise<Array<{ body: string; createdAt: string; author: { username: string; name: string } }>> {
    const data = await graphql(`
        {
            project(fullPath: "${groupPath}") {
                issue(iid: "${issueIid}") {
                    notes(first: 100) {
                        nodes { body createdAt author { username name } }
                    }
                }
            }
        }
    `);
    return data?.project?.issue?.notes?.nodes ?? [];
}
