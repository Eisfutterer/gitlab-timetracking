import { UiText } from './LanguageProvider';
import React from 'react';
import { fetchAllGroupPaths } from '@/lib/gitlab';
import { fetchDashboardStages, StatisticsData } from '@/lib/dashboardFetch';
import { processChartData } from '@/lib/processData';
import { resolveDateFilter, DashboardSearchParams } from '@/lib/dashboardFilters';
import DashboardShell from '@/components/DashboardShell';
import Link from 'next/link';

interface PageProps {
    searchParams: Promise<DashboardSearchParams>;
}

export default async function Dashboard({ searchParams }: PageProps) {
    const sp = await searchParams;
    let filter: ReturnType<typeof resolveDateFilter>;
    try {
        filter = resolveDateFilter(sp);
    } catch (error) {
        return <main className="p-8"><p role="alert"><UiText text={(error as Error).message} /></p><Link href="/" className="underline"><UiText text={"Filter zurücksetzen"} /></Link></main>;
    }
    const groupPaths = !sp.group || sp.group === 'all' ? fetchAllGroupPaths() : Promise.resolve([sp.group]);
    const stages = groupPaths.then(paths => fetchDashboardStages(paths, filter.fetchStart, filter.fetchEnd));
    // React/Next stream these promises into local boundaries; the shell does not wait.
    const epicData = stages.then(data => data.epicData);
    const chartData = stages.then(data => data.statistics).then(data => buildDashboardCharts(data, filter));
    const requestKey = JSON.stringify([sp.group || 'all', filter.mode, filter.hasDateFilter,
        filter.startDate.toISOString(), filter.endExclusive.toISOString()]);
    return <DashboardShell epicData={epicData} chartData={chartData} requestKey={requestKey} />;
}

export function buildDashboardCharts(
    { issues, memberArrays, timelogs }: StatisticsData,
    filter: ReturnType<typeof resolveDateFilter>,
) {
    const members = Array.from(new Map(memberArrays.flat().map(m => [m.username, m])).values());
    // Preserve readable names, but distinguish different accounts sharing a display name.
    const memberNames = new Map(members.map(m => [m.username,
        members.filter(other => other.name === m.name).length > 1 ? `${m.name} (${m.username})` : m.name,
    ]));
    const knownMembers = Array.from(memberNames.values());

    const memberTimelogs = timelogs
        .filter(t => t.user.username !== undefined && memberNames.has(t.user.username))
        .map(t => ({ ...t, user: { ...t.user, name: memberNames.get(t.user.username!)! } }));
    const filteredTimelogs = memberTimelogs.filter(t => {
        const spentAt = new Date(t.spentAt);
        return spentAt >= filter.startDate && spentAt < filter.endExclusive;
    });
    const contextTimelogs = filter.isSingleWeek ? memberTimelogs : undefined;

    // Filter issues to those with timelog activity in the selected range.
    // Falls back to all issues when no date filter is active.
    const issueSeconds = new Map<string, number>();
    filteredTimelogs.forEach(log => {
        if (log.issue) issueSeconds.set(log.issue.webUrl, (issueSeconds.get(log.issue.webUrl) ?? 0) + log.timeSpent);
    });
    const filteredIssues = filter.hasDateFilter
        ? issues.filter(issue => issueSeconds.has(issue.webUrl)).map(issue => ({ ...issue, totalTimeSpent: issueSeconds.get(issue.webUrl)! }))
        : issues;

    return processChartData(filteredIssues, filteredTimelogs, contextTimelogs, filter.isSingleWeek ? filter.startDate : undefined, filter.weekStartsOn, knownMembers);
}
