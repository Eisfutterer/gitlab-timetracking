import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    fetchAllGroupPaths,
    fetchGroupMembers,
    fetchAllIssues,
    fetchAllTimelogs,
    fetchEpics,
    fetchMergeRequests,
    fetchIssueNotes,
    fetchGroupDirectory,
    fetchGroupTimeTotal,
} from '@/lib/gitlab';
import { GITLAB_CONFIG } from '@/config/dashboardConfig';
import { makeIssue, makeTimelog, makeEpic } from '@/test/fixtures';

/** Build an ok fetch Response whose json() resolves to { data }. */
function ok(data: unknown) {
    return { ok: true, json: async () => ({ data }) };
}
/** Build an ok fetch Response carrying GraphQL-level errors. */
function gqlErrors(messages: string[]) {
    return { ok: true, json: async () => ({ errors: messages.map(m => ({ message: m })) }) };
}

type FetchMock = ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
});

function fetchMock(): FetchMock {
    return global.fetch as unknown as FetchMock;
}

// ── fetchAllGroupPaths ────────────────────────────────────────────────────────
describe('fetchAllGroupPaths', () => {
    it('loads every directory page, including more than 100 groups', async () => {
        const groups = Array.from({ length: 125 }, (_, i) => ({ name: `Group ${i}`, fullPath: `course/g${i}` }));
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { descendantGroups: { nodes: groups.slice(0, 100), pageInfo: { hasNextPage: true, endCursor: 'next-groups' } } } }))
            .mockResolvedValueOnce(ok({ group: { descendantGroups: { nodes: groups.slice(100), pageInfo: { hasNextPage: false } } } }));
        expect(await fetchGroupDirectory()).toEqual(groups);
        expect(JSON.parse(fetchMock().mock.calls[1][1].body).query).toContain('next-groups');
    });
    it('returns descendant group paths when present', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({ group: { descendantGroups: { nodes: [{ fullPath: 'a/b' }, { fullPath: 'a/c' }], pageInfo: { hasNextPage: false } } } })
        );
        await expect(fetchAllGroupPaths()).resolves.toEqual(['a/b', 'a/c']);
    });

    it('falls back to GITLAB_CONFIG.GROUP_PATHS when descendantGroups is empty', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: { descendantGroups: { nodes: [], pageInfo: { hasNextPage: false } } } }));
        await expect(fetchAllGroupPaths()).resolves.toEqual([...GITLAB_CONFIG.GROUP_PATHS]);
    });

    it('falls back when group is null', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: null }));
        await expect(fetchAllGroupPaths()).resolves.toEqual([...GITLAB_CONFIG.GROUP_PATHS]);
    });
});

// ── fetchGroupMembers ─────────────────────────────────────────────────────────
describe('fetchGroupMembers', () => {
    it('loads all member pages without cutting the team at 100 members', async () => {
        const users = Array.from({ length: 120 }, (_, i) => ({ name: `Member ${i}`, username: `member-${i}` }));
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { groupMembers: { nodes: users.slice(0, 100).map(user => ({ user })), pageInfo: { hasNextPage: true, endCursor: 'next-members' } } } }))
            .mockResolvedValueOnce(ok({ group: { groupMembers: { nodes: users.slice(100).map(user => ({ user })), pageInfo: { hasNextPage: false } } } }));
        expect(await fetchGroupMembers('g/path')).toEqual(users);
    });
    it('handles a missing member connection', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: null }));
        expect(await fetchGroupMembers('g/path')).toEqual([]);
    });
    it('maps users and filters out usernames containing "_bot_"', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({
                group: {
                    groupMembers: {
                        nodes: [
                            { user: { name: 'Alice', username: 'alice' } },
                            { user: { name: 'Bot', username: 'project_12_bot_abc' } },
                            { user: { name: 'Bob', username: 'bob' } },
                        ],
                        pageInfo: { hasNextPage: false },
                    },
                },
            })
        );
        const members = await fetchGroupMembers('g/path');
        expect(members).toEqual([
            { name: 'Alice', username: 'alice' },
            { name: 'Bob', username: 'bob' },
        ]);
    });

    it('returns [] when the query returns no members', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: { groupMembers: { nodes: [], pageInfo: { hasNextPage: false } } } }));
        await expect(fetchGroupMembers('g/path')).resolves.toEqual([]);
    });

    it('fails instead of silently displaying zero members after an API error', async () => {
        fetchMock().mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'boom' });
        await expect(fetchGroupMembers('g/path')).rejects.toThrow(/vollständig/);
    });
});

// ── graphql error paths ─────────────────────────────────────────────────────
describe('graphql error handling', () => {
    it('throws when the HTTP response is not ok', async () => {
        fetchMock().mockResolvedValueOnce({ ok: false, status: 401, text: async () => 'unauthorized' });
        await expect(fetchAllIssues(['g/path'])).rejects.toThrow(/GitLab API 401/);
    });

    it('throws the first GraphQL error message when json.errors is present', async () => {
        fetchMock().mockResolvedValueOnce(gqlErrors(['Field "x" doesn\'t exist']));
        await expect(fetchAllIssues(['g/path'])).rejects.toThrow(/Field "x"/);
    });
});

// ── fetchAllIssues + pagination ───────────────────────────────────────────────
describe('fetchAllIssues', () => {
    it('fails if a connection disappears after page one, instead of returning an incomplete list', async () => {
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { issues: { nodes: [makeIssue()], pageInfo: { hasNextPage: true, endCursor: 'next' } } } }))
            .mockResolvedValueOnce(ok({ group: null }));
        await expect(fetchAllIssues(['g/path'])).rejects.toThrow(/disappeared/);
    });
    it('preserves all 550 issues over six pages, including closed issues and their fields', async () => {
        const issues = Array.from({ length: 550 }, (_, i) => makeIssue({ iid: String(i), webUrl: `https://gitlab.com/g/p/-/issues/${i}`, state: i % 2 ? 'closed' : 'opened' }));
        for (let i = 0; i < 6; i++) fetchMock().mockResolvedValueOnce(ok({ group: { issues: {
            nodes: issues.slice(i * 100, (i + 1) * 100), pageInfo: { hasNextPage: i < 5, endCursor: `issues-${i}` },
        } } }));
        expect(await fetchAllIssues(['g/path'])).toEqual(issues);
        expect(fetchMock()).toHaveBeenCalledTimes(6);
    });
    it.each([null, 'same-cursor'])('rejects non-advancing cursors instead of returning partial data (%s)', async cursor => {
        fetchMock().mockResolvedValueOnce(ok({ group: { issues: { nodes: [makeIssue()], pageInfo: { hasNextPage: true, endCursor: cursor } } } }));
        if (cursor) fetchMock().mockResolvedValueOnce(ok({ group: { issues: { nodes: [makeIssue()], pageInfo: { hasNextPage: true, endCursor: cursor } } } }));
        await expect(fetchAllIssues(['g/path'])).rejects.toThrow(/pagination/);
    });
    it('deduplicates overlapping groups by URL without merging different projects with the same iid', async () => {
        const first = makeIssue();
        const second = makeIssue({ webUrl: 'https://gitlab.com/other/project/-/issues/1' });
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { issues: { nodes: [first], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { issues: { nodes: [first, second], pageInfo: { hasNextPage: false } } } }));
        expect(await fetchAllIssues(['g/parent', 'g/child'])).toEqual([first, second]);
    });
    it('paginates across two pages (hasNextPage true → false) using endCursor', async () => {
        fetchMock()
            .mockResolvedValueOnce(
                ok({
                    group: {
                        issues: {
                            nodes: [makeIssue({ iid: '1' }), makeIssue({ iid: '2', webUrl: 'https://gitlab.com/group/project/-/issues/2' })],
                            pageInfo: { hasNextPage: true, endCursor: 'CUR1' },
                        },
                    },
                })
            )
            .mockResolvedValueOnce(
                ok({
                    group: {
                        issues: {
                            nodes: [makeIssue({ iid: '3', webUrl: 'https://gitlab.com/group/project/-/issues/3' })],
                            pageInfo: { hasNextPage: false, endCursor: null },
                        },
                    },
                })
            );
        const issues = await fetchAllIssues(['g/path']);
        expect(issues.map(i => i.iid)).toEqual(['1', '2', '3']);
        // Second call must carry the first page's endCursor.
        const secondBody = JSON.parse((fetchMock().mock.calls[1][1] as RequestInit).body as string);
        expect(secondBody.query).toContain('CUR1');
    });

    it('breaks out of the loop when group.issues is missing', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: {} }));
        await expect(fetchAllIssues(['g/path'])).resolves.toEqual([]);
    });

    it('flattens results across multiple groups and defaults to GROUP_PATHS', async () => {
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { issues: { nodes: [{ iid: 'a' }], pageInfo: { hasNextPage: false, endCursor: null } } } }));
        const issues = await fetchAllIssues();
        expect(issues.map(i => i.iid)).toEqual(['a']);
        expect(fetchMock()).toHaveBeenCalledTimes(GITLAB_CONFIG.GROUP_PATHS.length);
    });
});

describe('lightweight group totals', () => {
    it('sums every timelog page without fetching issue bodies', async () => {
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [{ timeSpent: 3600 }], pageInfo: { hasNextPage: true, endCursor: 'total-next' } } } }))
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [{ timeSpent: 7200 }], pageInfo: { hasNextPage: false } } } }));
        expect(await fetchGroupTimeTotal('g/path')).toBe(10800);
        expect(JSON.parse(fetchMock().mock.calls[0][1].body).query).not.toContain('issue {');
        expect(JSON.parse(fetchMock().mock.calls[1][1].body).query).toContain('total-next');
    });
    it('handles an absent group as zero', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: null }));
        expect(await fetchGroupTimeTotal('g/path')).toBe(0);
    });
});

// ── fetchAllTimelogs branch logic ─────────────────────────────────────────────
describe('fetchAllTimelogs', () => {
    const from = new Date('2026-11-01T00:00:00Z');
    const to = new Date('2026-11-30T00:00:00Z');
    it('preserves all timelog pages for group and member queries', async () => {
        const logs = Array.from({ length: 230 }, (_, i) => makeTimelog({ id: `gid://gitlab/Timelog/${i}` }));
        for (const byMember of [false, true]) {
            for (let i = 0; i < 3; i++) fetchMock().mockResolvedValueOnce(ok({ group: { timelogs: {
                nodes: logs.slice(i * 100, (i + 1) * 100), pageInfo: { hasNextPage: i < 2, endCursor: `logs-${i}` },
            } } }));
            // Different group paths keep these deliberately separate cache keys.
            const path = byMember ? 'g/member' : 'g/group';
            const members = byMember ? { [path]: [{ name: 'Alice', username: 'alice' }] } : undefined;
            expect(await fetchAllTimelogs(from, to, [path], members)).toEqual(logs);
        }
    });
    it('handles a missing connection in a per-user query', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: null }));
        expect(await fetchAllTimelogs(from, to, ['g/path'], { 'g/path': [{ name: 'Alice', username: 'alice' }] })).toEqual([]);
    });

    it('deduplicates overlapping groups by timelog id, retaining distinct identical bookings', async () => {
        const first = makeTimelog({ id: 'gid://gitlab/Timelog/1' });
        const second = makeTimelog({ id: 'gid://gitlab/Timelog/2' });
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [first], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [first, second], pageInfo: { hasNextPage: false } } } }));
        expect(await fetchAllTimelogs(from, to, ['g/parent', 'g/child'])).toEqual([first, second]);
    });

    it('fetches per-group when no membersByGroup provided', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({ group: { timelogs: { nodes: [{ timeSpent: 60 }], pageInfo: { hasNextPage: false, endCursor: null } } } })
        );
        const logs = await fetchAllTimelogs(from, to, ['g/path']);
        expect(logs).toHaveLength(1);
        // No username argument in the per-group query.
        const body = JSON.parse((fetchMock().mock.calls[0][1] as RequestInit).body as string);
        expect(body.query).not.toContain('username:');
    });

    it('fetches per-user when membersByGroup has members, flattening across users', async () => {
        const members = { 'g/path': [{ name: 'A', username: 'a' }, { name: 'B', username: 'b' }] };
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [{ timeSpent: 10 }], pageInfo: { hasNextPage: false, endCursor: null } } } }))
            .mockResolvedValueOnce(ok({ group: { timelogs: { nodes: [{ timeSpent: 20 }], pageInfo: { hasNextPage: false, endCursor: null } } } }));
        const logs = await fetchAllTimelogs(from, to, ['g/path'], members);
        expect(logs.map(l => l.timeSpent).sort()).toEqual([10, 20]);
        expect(fetchMock()).toHaveBeenCalledTimes(2);
        const body = JSON.parse((fetchMock().mock.calls[0][1] as RequestInit).body as string);
        expect(body.query).toContain('username:');
    });

    it('does not fetch outsiders when the group has an empty member list', async () => {
        const members = { 'g/path': [] as { name: string; username: string }[] };
        const logs = await fetchAllTimelogs(from, to, ['g/path'], members);
        expect(logs).toEqual([]);
        expect(fetchMock()).not.toHaveBeenCalled();
    });

    it('breaks when group.timelogs is missing', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: {} }));
        await expect(fetchAllTimelogs(from, to, ['g/path'])).resolves.toEqual([]);
    });
});

// ── fetchEpics reparenting ────────────────────────────────────────────────────
describe('fetchEpics', () => {
    it('reuses flat issue data without dropping any of 90 epics', async () => {
        const issues = Array.from({ length: 90 }, (_, i) => makeIssue({ webUrl: `https://gitlab.com/g/p/-/issues/${i}` }));
        const epics = issues.map((issue, i) => ({ ...makeEpic({ id: `epic-${i}` }), issues: { nodes: [{ webUrl: issue.webUrl }], pageInfo: { hasNextPage: false } } }));
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: epics.slice(0, 50), pageInfo: { hasNextPage: true, endCursor: 'epics-next' } } } }))
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: epics.slice(50), pageInfo: { hasNextPage: false } } } }));
        const result = await fetchEpics(['g/path'], issues);
        expect(result).toHaveLength(90);
        expect(result.map(epic => epic.issues.nodes[0])).toEqual(issues);
        expect(fetchMock()).toHaveBeenCalledTimes(2);
        expect(JSON.parse(fetchMock().mock.calls[0][1].body).query).not.toContain('timeEstimate');
    });
    it('fully paginates an epic with more than 100 issues, including external-group issues', async () => {
        const issues = Array.from({ length: 125 }, (_, i) => makeIssue({ webUrl: `https://gitlab.com/external/project/-/issues/${i}` }));
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: [{ ...makeEpic(), issues: { nodes: [{ webUrl: issues[0].webUrl }], pageInfo: { hasNextPage: true } } }], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { epic: { issues: { nodes: issues.slice(0, 100), pageInfo: { hasNextPage: true, endCursor: 'epic-issues-next' } } } } }))
            .mockResolvedValueOnce(ok({ group: { epic: { issues: { nodes: issues.slice(100), pageInfo: { hasNextPage: false } } } } }));
        const result = await fetchEpics(['g/path'], []);
        expect(result[0].issues.nodes).toEqual(issues);
        expect(fetchMock()).toHaveBeenCalledTimes(3);
    });
    it('fetches missing cross-group issue details even for small epics', async () => {
        const issue = makeIssue();
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: [{ ...makeEpic(), issues: { nodes: [{ webUrl: issue.webUrl }], pageInfo: { hasNextPage: false } } }], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { epic: { issues: { nodes: [issue], pageInfo: { hasNextPage: false } } } } }));
        expect((await fetchEpics(['g/path'], []))[0].issues.nodes).toEqual([issue]);
    });
    it('fails on an unavailable fallback instead of dropping an epic issue', async () => {
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: [{ ...makeEpic(), issues: { nodes: [{ webUrl: 'missing' }] } }], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { epic: null } }));
        await expect(fetchEpics(['g/path'], [])).rejects.toThrow(/completely/);
    });
    it('loads flat issues when a caller does not supply the shared issue task', async () => {
        fetchMock()
            .mockResolvedValueOnce(ok({ group: { issues: { nodes: [], pageInfo: { hasNextPage: false } } } }))
            .mockResolvedValueOnce(ok({ group: { epics: { nodes: [], pageInfo: { hasNextPage: false } } } }));
        expect(await fetchEpics()).toEqual([]);
    });
    it('reparents children under their parent and returns only roots', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({
                group: {
                    epics: {
                        nodes: [
                            { id: 'gid://Epic/1', iid: '1', title: 'Root', issues: { nodes: [] } },
                            { id: 'gid://Epic/2', iid: '2', title: 'Child', parent: { id: 'gid://Epic/1' }, issues: { nodes: [] } },
                        ],
                        pageInfo: { hasNextPage: false, endCursor: null },
                    },
                },
            })
        );
        const epics = await fetchEpics(['g/path'], []);
        expect(epics).toHaveLength(1);
        expect(epics[0].id).toBe('gid://Epic/1');
        expect(epics[0].children.nodes).toHaveLength(1);
        expect(epics[0].children.nodes[0].id).toBe('gid://Epic/2');
    });

    it('treats an epic whose parent is not in the set as a root', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({
                group: {
                    epics: {
                        nodes: [
                            { id: 'gid://Epic/9', iid: '9', title: 'Orphan', parent: { id: 'gid://Epic/999' }, issues: { nodes: [] } },
                        ],
                        pageInfo: { hasNextPage: false, endCursor: null },
                    },
                },
            })
        );
        const epics = await fetchEpics(['g/path'], []);
        expect(epics.map(e => e.id)).toEqual(['gid://Epic/9']);
    });

    it('paginates epics over two pages', async () => {
        fetchMock()
            .mockResolvedValueOnce(
                ok({ group: { epics: { nodes: [{ id: 'e1', iid: '1', issues: { nodes: [] } }], pageInfo: { hasNextPage: true, endCursor: 'EC1' } } } })
            )
            .mockResolvedValueOnce(
                ok({ group: { epics: { nodes: [{ id: 'e2', iid: '2', issues: { nodes: [] } }], pageInfo: { hasNextPage: false, endCursor: null } } } })
            );
        const epics = await fetchEpics(['g/path'], []);
        expect(epics.map(e => e.id).sort()).toEqual(['e1', 'e2']);
    });

    it('breaks when group.epics is missing (returns empty roots)', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: {} }));
        await expect(fetchEpics(['g/path'], [])).resolves.toEqual([]);
    });
});

// ── fetchMergeRequests ────────────────────────────────────────────────────────
describe('fetchMergeRequests', () => {
    it('returns merge requests and paginates', async () => {
        fetchMock()
            .mockResolvedValueOnce(
                ok({ group: { mergeRequests: { nodes: [{ iid: '1' }], pageInfo: { hasNextPage: true, endCursor: 'M1' } } } })
            )
            .mockResolvedValueOnce(
                ok({ group: { mergeRequests: { nodes: [{ iid: '2' }], pageInfo: { hasNextPage: false, endCursor: null } } } })
            );
        const mrs = await fetchMergeRequests(['g/path']);
        expect(mrs.map(m => m.iid)).toEqual(['1', '2']);
    });

    it('breaks when group.mergeRequests is missing', async () => {
        fetchMock().mockResolvedValueOnce(ok({ group: {} }));
        await expect(fetchMergeRequests(['g/path'])).resolves.toEqual([]);
    });
});

// ── fetchIssueNotes ───────────────────────────────────────────────────────────
describe('fetchIssueNotes', () => {
    it('returns note nodes for an issue', async () => {
        fetchMock().mockResolvedValueOnce(
            ok({
                project: {
                    issue: {
                        notes: { nodes: [{ body: '/spend 1h', createdAt: '2026-11-03', author: { username: 'a', name: 'A' } }] },
                    },
                },
            })
        );
        const notes = await fetchIssueNotes('g/project', '1');
        expect(notes).toHaveLength(1);
        expect(notes[0].body).toBe('/spend 1h');
    });

    it('returns [] when the issue / notes are absent', async () => {
        fetchMock().mockResolvedValueOnce(ok({ project: { issue: null } }));
        await expect(fetchIssueNotes('g/project', '1')).resolves.toEqual([]);
    });
});
