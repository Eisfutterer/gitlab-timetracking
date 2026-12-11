import {
    CATEGORY_MAP,
    CATEGORY_LIST,
    TIME_CONFIG,
    GERMAN_DAYS,
    resolveCategoryLabel,
    resolveCategoryLabels,
} from '@/config/dashboardConfig';
import {
    Issue,
    Timelog,
    ProjectMetrics,
    ProductivityPatterns,
    CollaborationData,
    AverageTeamMembersData,
    IssueComplexityData,
    HeatmapData,
} from '@/types/dashboard';
import { isoWeek } from '@/lib/dashboardFilters';
import { LabelTimelinePoint, UserCategoryRow, CFDDataPoint, PersonDetail } from '@/types/dashboard';

// ── UTC date helpers ───────────────────────────────────────────────────────────
// GitLab timestamps (spentAt/createdAt) are UTC, and the VLW/KW week boundaries in
// DateFilterBar are computed in UTC (getUTCDay). Bucketing must therefore also be in
// UTC — otherwise a Monday 23:30 UTC log lands on Tuesday in a UTC+x server timezone,
// leaking a day past the selected week. These helpers keep all day/week math in UTC.

/** UTC calendar day of a date as 'yyyy-mm-dd'. */
function utcDayKey(d: Date): string {
    return d.toISOString().slice(0, 10);
}

/** Start of the week containing `d`, in UTC, for the given first weekday (0=Sun,1=Mon,2=Tue). */
function utcStartOfWeek(d: Date, weekStartsOn: 0 | 1 | 2): Date {
    const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dow = r.getUTCDay();
    const diff = (dow - weekStartsOn + 7) % 7;
    r.setUTCDate(r.getUTCDate() - diff);
    return r;
}

/** Add `n` weeks to a UTC date. */
function utcAddWeeks(d: Date, n: number): Date {
    const r = new Date(d);
    r.setUTCDate(r.getUTCDate() + n * 7);
    return r;
}

function utcDateLabel(d: Date): string {
    return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
}

function weekLabel(d: Date, weekStartsOn: 0 | 1 | 2): string {
    return weekStartsOn === 2 ? `VLW (${utcDateLabel(d)})` : `KW ${String(isoWeek(d)).padStart(2, '0')} (${utcDateLabel(d)})`;
}

// Unknown labels do not dilute known categories; wholly uncategorized work stays Sonstige.
function categoriesForLog(log: Timelog): string[] {
    const categories = resolveCategoryLabels((log.issue?.labels?.nodes ?? []).map(label => label.title));
    return categories.length > 0 ? categories : ['Sonstige'];
}

function addCategoryHours(target: Record<string, number>, log: Timelog): void {
    const categories = categoriesForLog(log);
    categories.forEach(category => {
        target[category] = (target[category] ?? 0) + log.timeSpent / TIME_CONFIG.SECONDS_PER_HOUR / categories.length;
    });
}


export interface ChartData {
    issues: Issue[];
    pieData: { name: string; value: number }[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lineData: Record<string, any>[];
    barData: { name: string; value: number }[];
    heatmapData: HeatmapData[][];
    projectMetrics: ProjectMetrics;
    averageTeamMembersData: AverageTeamMembersData[];
    labelsTimeline: LabelTimelinePoint[];
    labelsTimelineKeys: string[];
    userCategoryMatrix: UserCategoryRow[];
    userCategoryKeys: string[];
    cfdData: CFDDataPoint[];
    issueComplexityData: IssueComplexityData[];
    collaborationData: CollaborationData[];
    productivityPatterns: ProductivityPatterns;
    leaderboard: LeaderboardEntry[];
    personDetails: PersonDetail[];
}

export interface LeaderboardEntry {
    name: string;
    hours: number;
    issueCount: number;
    rank: number;
    percentage: number;
}

export function processLeaderboard(timelogs: Timelog[], knownMembers?: readonly string[]): LeaderboardEntry[] {
    const userMap: Record<string, { seconds: number; issues: Set<string> }> = {};

    (knownMembers ?? []).forEach(name => { userMap[name] = { seconds: 0, issues: new Set() }; });
    timelogs.forEach(log => {
        const name = log.user.name;
        if (!userMap[name]) userMap[name] = { seconds: 0, issues: new Set() };
        userMap[name].seconds += log.timeSpent;
        if (log.issue?.webUrl) userMap[name].issues.add(log.issue.webUrl);
    });

    const entries = Object.entries(userMap)
        .map(([name, data]) => ({
            name,
            hours: data.seconds / 3600,
            issueCount: data.issues.size,
            rank: 0,
            percentage: 0,
        }))
        .sort((a, b) => b.hours - a.hours)
        .map((entry, i) => ({ ...entry, rank: i + 1 }));

    const totalHours = entries.reduce((sum, e) => sum + e.hours, 0);
    return entries.map(e => ({
        ...e,
        percentage: totalHours > 0 ? (e.hours / totalHours) * 100 : 0,
    }));
}

const SPEND_PATTERN = /\/spend\s+(\d+(?:\.\d+)?)(h|m|d|w)/gi;

export function parseDuration(value: number, unit: string): number {
    switch (unit.toLowerCase()) {
        case 'h': return value * 3600;
        case 'm': return value * 60;
        case 'd': return value * 8 * 3600;
        case 'w': return value * 5 * 8 * 3600;
        default:  return 0;
    }
}

export function parseSpendNotes(
    notes: Array<{ body: string; createdAt: string; author: { username: string; name: string } }>,
    issue: { title: string; iid: string; webUrl?: string; labels: { nodes: Array<{ title: string }> }; timeEstimate: number; totalTimeSpent: number } | null
): Timelog[] {
    const timelogs: Timelog[] = [];
    for (const note of notes) {
        SPEND_PATTERN.lastIndex = 0;
        let match;
        while ((match = SPEND_PATTERN.exec(note.body)) !== null) {
            const seconds = parseDuration(parseFloat(match[1]), match[2]);
            if (seconds > 0) {
                timelogs.push({
                    user: { name: note.author.name },
                    issue: issue ? { ...issue, webUrl: issue.webUrl ?? '' } : null,
                    spentAt: note.createdAt,
                    timeSpent: seconds,
                });
            }
        }
    }
    return timelogs;
}


// Single-category compatibility helper; aggregations use all distinct categories.
export function resolveCategory(labelTitles: string[]): string {
    return resolveCategoryLabels(labelTitles)[0] ?? 'Sonstige';
}

// Exported single-label variant for use in client components
export function resolveSingleLabel(labelTitle: string): string | null {
    return resolveCategoryLabel(labelTitle);
}

export function processCFD(issues: Issue[], weekStartsOn: 0 | 1 | 2 = 1, selectedFrom?: Date): CFDDataPoint[] {
    const weekMap: Record<string, { opened: number; closed: number }> = {};

    issues.forEach(issue => {
        const d = new Date(issue.createdAt);
        const weekStart = utcStartOfWeek(d, weekStartsOn);
        const key = utcDayKey(weekStart);
        if (!weekMap[key]) weekMap[key] = { opened: 0, closed: 0 };
        weekMap[key].opened++;
        if (issue.state === 'closed') weekMap[key].closed++;
    });

    // If single week selected, ensure prev/selected/next week slots exist
    if (selectedFrom) {
        const selWeekStart = utcStartOfWeek(selectedFrom, weekStartsOn);
        [-1, 0, 1].forEach(offset => {
            const key = utcDayKey(utcAddWeeks(selWeekStart, offset));
            if (!weekMap[key]) weekMap[key] = { opened: 0, closed: 0 };
        });
    }

    const sorted = Object.entries(weekMap).sort(([a], [b]) => a.localeCompare(b));
    let cumOpened = 0;
    let cumClosed = 0;

    return sorted.map(([isoWeekStart, counts]) => {
        cumOpened += counts.opened;
        cumClosed += counts.closed;
        const d = new Date(isoWeekStart);
        const label = weekLabel(d, weekStartsOn);
        return { date: label, opened: cumOpened, closed: cumClosed, total: cumOpened };
    });
}

export function processLabelsTimeline(timelogs: Timelog[], weekStartsOn: 0 | 1 | 2 = 1, selectedFrom?: Date): { points: LabelTimelinePoint[]; keys: string[] } {
    const weekMap: Record<string, Record<string, number | string>> = {};

    timelogs.forEach(log => {
        const d = new Date(log.spentAt);
        const weekStart = utcStartOfWeek(d, weekStartsOn);
        const week = utcDayKey(weekStart);
        const kwLabel = weekLabel(weekStart, weekStartsOn);

        if (!weekMap[week]) weekMap[week] = { __label: kwLabel };
        const categories = categoriesForLog(log);
        categories.forEach(category => {
            weekMap[week][category] = ((weekMap[week][category] as number) ?? 0) + log.timeSpent / 3600 / categories.length;
        });
    });

    // If single week selected, ensure prev/selected/next slots exist
    if (selectedFrom) {
        const selStart = utcStartOfWeek(selectedFrom, weekStartsOn);
        [-1, 0, 1].forEach(offset => {
            const wStart = utcAddWeeks(selStart, offset);
            const key = utcDayKey(wStart);
            const label = weekLabel(wStart, weekStartsOn);
            if (!weekMap[key]) weekMap[key] = { __label: label };
        });
    }

    // always show all 4 categories
    const keys = [...CATEGORY_LIST] as string[];
    const points: LabelTimelinePoint[] = Object.entries(weekMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, cats]) => {
            const point: LabelTimelinePoint = { week: (cats.__label as string) ?? '' };
            keys.forEach(k => { point[k] = +((cats[k] as number) ?? 0).toFixed(2); });
            return point;
        });

    return { points, keys };
}

export function processUserCategoryMatrix(timelogs: Timelog[], knownMembers?: readonly string[]): { rows: UserCategoryRow[]; keys: string[] } {
    const userMap: Record<string, Record<string, number>> = {};

    (knownMembers ?? []).forEach(name => { userMap[name] = {}; });
    timelogs.forEach(log => {
        const user = log.user.name;
        if (!userMap[user]) userMap[user] = {};
        addCategoryHours(userMap[user], log);
    });

    // always show all 4 categories, even if zero
    const keys = [...CATEGORY_LIST] as string[];
    const rows: UserCategoryRow[] = Object.entries(userMap).map(([name, cats]) => {
        const total = Object.values(cats).reduce((s, v) => s + v, 0);
        const row: UserCategoryRow = { name, total: +total.toFixed(2), percentage: 0 };
        keys.forEach(k => { row[k] = +(cats[k] ?? 0).toFixed(2); });
        return row;
    }).sort((a, b) => (b.total as number) - (a.total as number));

    const grandTotal = rows.reduce((s, r) => s + (r.total as number), 0);
    rows.forEach(r => { r.percentage = grandTotal > 0 ? +((r.total as number) / grandTotal * 100).toFixed(1) : 0; });

    return { rows, keys };
}

export function topCategory(hours: Record<string, number>): string {
    let best = 'Sonstige';
    let bestVal = 0;
    for (const [cat, h] of Object.entries(hours)) {
        if (h > bestVal) { bestVal = h; best = cat; }
    }
    return best;
}

export function processPersonDetails(
    timelogs: Timelog[],
    sprintData: ProjectMetrics['sprintData'],
    weekStartsOn: 0 | 1 | 2 = 1,
): PersonDetail[] {
    const userCatMap: Record<string, Record<string, number>> = {};

    timelogs.forEach(log => {
        const user = log.user.name;
        if (!userCatMap[user]) userCatMap[user] = {};
        addCategoryHours(userCatMap[user], log);
    });

    return Object.entries(userCatMap).map(([name, categoryHours]) => {
        const hoursBySprintNumber = sprintData.map(sp => sp.userHours[name] ?? 0);

        const lastIdx = sprintData.length - 1;
        const prevIdx = sprintData.length - 2;

        const thisCatHours: Record<string, number> = {};
        const lastCatHours: Record<string, number> = {};

        function parseSprintDate(s: string): Date {
            // sprintStart: "KW 47 (10.11.2026)" — extract date in parens
            // sprintEnd:   "17.11.2026"
            const m = s.match(/\((\d{2}\.\d{2}\.\d{4})\)/);
            const dateStr = m ? m[1] : s;
            const [d, mo, y] = dateStr.split('.');
            return new Date(`${y}-${mo}-${d}`);
        }

        if (lastIdx >= 0) {
            const sp = sprintData[lastIdx];
            const spMondayStr = parseSprintDate(sp.sprintStart);
            const spMondayFmt = utcDayKey(utcStartOfWeek(spMondayStr, weekStartsOn));
            timelogs.filter(log => {
                const logMonday = utcDayKey(utcStartOfWeek(new Date(log.spentAt), weekStartsOn));
                return log.user.name === name && logMonday === spMondayFmt;
            }).forEach(log => {
                addCategoryHours(thisCatHours, log);
            });
        }

        if (prevIdx >= 0) {
            const sp = sprintData[prevIdx];
            const spMondayStr = parseSprintDate(sp.sprintStart);
            const spMondayFmt = utcDayKey(utcStartOfWeek(spMondayStr, weekStartsOn));
            timelogs.filter(log => {
                const logMonday = utcDayKey(utcStartOfWeek(new Date(log.spentAt), weekStartsOn));
                return log.user.name === name && logMonday === spMondayFmt;
            }).forEach(log => {
                addCategoryHours(lastCatHours, log);
            });
        }

        return {
            name,
            categoryHours,
            hoursBySprintNumber,
            focusThisCycle: Object.keys(thisCatHours).length > 0 ? topCategory(thisCatHours) : topCategory(categoryHours),
            focusLastCycle: Object.keys(lastCatHours).length > 0 ? topCategory(lastCatHours) : topCategory(categoryHours),
        };
    });
}

export function processChartData(
    issues: Issue[],
    timelogs: Timelog[],
    contextTimelogs?: Timelog[],
    selectedFrom?: Date,
    weekStartsOn: 0 | 1 | 2 = 1,
    knownMembers?: readonly string[],
): ChartData {
    // contextTimelogs: ±1 week around selected KW, for time-series charts only.
    const seriesLogs = contextTimelogs ?? timelogs;

    // === 1. Piechart (Kategorie-Zeiten gesamt) ===
    const categoryMap: Record<string, number> = { ...CATEGORY_MAP };

    timelogs.forEach(log => {
        const categories = categoriesForLog(log);
        categories.forEach(cat => {
            if (cat in categoryMap) categoryMap[cat] += log.timeSpent / categories.length;
        });
    });

    const pieData = Object.entries(categoryMap).map(([name, value]) => ({
        name,
        value: value / TIME_CONFIG.SECONDS_PER_HOUR,
    }));

    // === 2. Linechart (Zeit/Woche/Person) — uses seriesLogs for ±1 KW context ===
    const weeklyMap: Record<string, Record<string, number | string>> = {};
    seriesLogs.forEach(log => {
        const d = new Date(log.spentAt);
        const weekStart = utcStartOfWeek(d, weekStartsOn);
        const week = utcDayKey(weekStart);
        const kwLabel = weekLabel(weekStart, weekStartsOn);
        const user = log.user.name;
        if (!weeklyMap[week]) weeklyMap[week] = { __label: kwLabel };
        weeklyMap[week][user] = ((weeklyMap[week][user] as number) ?? 0) + log.timeSpent;
    });

    // If a single KW is selected, ensure prev/selected/next slots exist (even if empty)
    if (selectedFrom && contextTimelogs) {
        const ensureSlot = (wStart: Date) => {
            const key = utcDayKey(wStart);
            const label = weekLabel(wStart, weekStartsOn);
            if (!weeklyMap[key]) weeklyMap[key] = { __label: label };
        };
        const selStart = utcStartOfWeek(selectedFrom, weekStartsOn);
        ensureSlot(utcAddWeeks(selStart, -1));
        ensureSlot(selStart);
        ensureSlot(utcAddWeeks(selStart, 1));
    }

    // All known users = configured members (if any) + anyone in logs
    const lineDataUsers = Array.from(new Set([
        ...(knownMembers ?? []),
        ...seriesLogs.map(log => log.user.name),
    ]));

    const lineData = Object.entries(weeklyMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, users]) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const row: Record<string, any> = { week: users.__label };
            // include all known users, defaulting to 0 for absent ones
            lineDataUsers.forEach(user => {
                row[user] = user in users ? (users[user] as number) / TIME_CONFIG.SECONDS_PER_HOUR : 0;
            });
            return row;
        });

    // === 3. Barchart (Gesamtzeit/Person) ===
    const userMap: Record<string, number> = {};
    (knownMembers ?? []).forEach(name => { userMap[name] = 0; });
    timelogs.forEach(log => {
        const user = log.user.name;
        if (!userMap[user]) userMap[user] = 0;
        userMap[user] += log.timeSpent;
    });

    const barData = Object.entries(userMap).map(([name, value]) => ({
        name,
        value: value / TIME_CONFIG.SECONDS_PER_HOUR,
    }));

    // === Heatmap Data ===
    const heatmapRaw: Record<string, number> = {};
    let firstDate: Date | null = null;
    let lastDate: Date | null = null;

    for (const log of timelogs) {
        const date = new Date(log.spentAt);
        const dateStr = utcDayKey(date);
        if (!firstDate || date < firstDate) firstDate = date;
        if (!lastDate || date > lastDate) lastDate = date;
        if (!heatmapRaw[dateStr]) heatmapRaw[dateStr] = 0;
        heatmapRaw[dateStr] += log.timeSpent;
    }

    if (firstDate && lastDate) {
        firstDate = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() - 1, 1));
        lastDate = new Date(Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth() + 2, 0));
    } else {
        lastDate = new Date();
        firstDate = new Date(Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth() - 6, 1));
    }

    const weeks: HeatmapData[][] = [];
    const monthFormatter = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' });
    // Monday–Sunday grid, matching the displayed weekday labels (always UTC).
    const currentDate = utcStartOfWeek(new Date(firstDate), 1);

    while (currentDate <= lastDate) {
        const week: HeatmapData[] = [];
        for (let i = 0; i < TIME_CONFIG.DAYS_PER_WEEK; i++) {
            const dateStr = utcDayKey(currentDate);
            week.push({
                date: dateStr,
                value: heatmapRaw[dateStr] || 0,
                day: GERMAN_DAYS[currentDate.getUTCDay()],
                month: monthFormatter.format(currentDate),
                week: isoWeek(currentDate),
                year: String(currentDate.getUTCFullYear()),
            });
            currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        }
        weeks.push(week);
    }

    // === Sprint / Project Metrics — uses seriesLogs for ±1 KW context ===
    const sprintData: ProjectMetrics['sprintData'] = [];

    // All users that appear anywhere in seriesLogs — used to pad weekly/sprint maps with 0
    const allUsers = Array.from(new Set([
        ...(knownMembers ?? []),
        ...seriesLogs.map(l => l.user.name),
    ]));

    // A selected week has exactly three context slots, even when every slot is empty.
    const seriesDates = seriesLogs.map(log => new Date(log.spentAt)).sort((a, b) => a.getTime() - b.getTime());
    const sprintRangeStart = selectedFrom
        ? utcAddWeeks(utcStartOfWeek(selectedFrom, weekStartsOn), -1) : seriesDates[0] ?? firstDate;
    const sprintRangeEnd = selectedFrom
        ? utcAddWeeks(utcStartOfWeek(selectedFrom, weekStartsOn), 1) : seriesDates[seriesDates.length - 1] ?? lastDate;

    let sprintStart = utcStartOfWeek(new Date(sprintRangeStart), weekStartsOn);

    const sprintEnd_ = new Date(sprintRangeEnd);

    while (sprintStart <= sprintEnd_) {
        const sprintEnd = utcAddWeeks(sprintStart, 1);
        const sprintLogs = seriesLogs.filter(log => {
            const logWeekStart = utcStartOfWeek(new Date(log.spentAt), weekStartsOn);
            return logWeekStart >= sprintStart && logWeekStart < sprintEnd;
        });

        const sprintLabel = weekLabel(sprintStart, weekStartsOn);
        const sprintEndLabel = utcDateLabel(utcAddWeeks(sprintStart, 1));

        if (sprintLogs.length > 0) {
            const totalHours = sprintLogs.reduce((s, l) => s + l.timeSpent, 0) / TIME_CONFIG.SECONDS_PER_HOUR;
            const sprintCategoryHours: Record<string, number> = { ...CATEGORY_MAP };

            sprintLogs.forEach(log => {
                addCategoryHours(sprintCategoryHours, log);
            });

            const userHours: Record<string, number> = {};
            sprintLogs.forEach(log => {
                userHours[log.user.name] = (userHours[log.user.name] || 0) + log.timeSpent / TIME_CONFIG.SECONDS_PER_HOUR;
            });

            sprintData.push({
                sprintStart: sprintLabel,
                sprintEnd: sprintEndLabel,
                totalHours,
                categoryHours: sprintCategoryHours,
                userHours,
                sprintNumber: sprintData.length + 1,
            });
        } else if (selectedFrom) {
            // Keep empty slot so ±1 week context always shows 3 data points
            sprintData.push({
                sprintStart: sprintLabel,
                sprintEnd: sprintEndLabel,
                totalHours: 0,
                categoryHours: { ...CATEGORY_MAP },
                userHours: {},
                sprintNumber: sprintData.length + 1,
            });
        }

        sprintStart = sprintEnd;
    }

    // Ensure every sprint entry contains every known user (fill absent users with 0)
    sprintData.forEach(sp => {
        allUsers.forEach(u => {
            if (!(u in sp.userHours)) sp.userHours[u] = 0;
        });
    });

    // Context is for charts only: KPI totals and category averages use the selected logs.
    const metricSprints = selectedFrom ? 1 : new Set(timelogs.map(log => utcDayKey(utcStartOfWeek(new Date(log.spentAt), weekStartsOn)))).size;
    const totalCategoryHours: Record<string, number> = { ...CATEGORY_MAP };
    timelogs.forEach(log => addCategoryHours(totalCategoryHours, log));
    const categoryDistribution = Object.entries(totalCategoryHours).map(([category, hours]) => ({
        category,
        hours: metricSprints > 0 ? hours / metricSprints : 0,
    }));

    // === Average Team Members per Issue ===
    const categoryTeamMembers: { [key: string]: Set<string> } = {};
    const categoryIssueCount: { [key: string]: Set<string> } = {};
    const issueTeamMembers: { [key: string]: Set<string> } = {};

    timelogs.forEach(log => {
        if (log.issue && log.issue.labels && log.issue.labels.nodes) {
            const issueId = log.issue.webUrl;
            categoriesForLog(log).forEach(cat => {
                if (cat !== 'Sonstige') {
                    if (!categoryTeamMembers[cat]) {
                        categoryTeamMembers[cat] = new Set<string>();
                        categoryIssueCount[cat] = new Set<string>();
                    }
                    if (!issueTeamMembers[issueId]) {
                        issueTeamMembers[issueId] = new Set<string>();
                    }
                    categoryTeamMembers[cat].add(log.user.name);
                    categoryIssueCount[cat].add(issueId);
                    issueTeamMembers[issueId].add(log.user.name);
                }
            });
        }
    });

    const averageTeamMembersData: AverageTeamMembersData[] = Object.entries(categoryTeamMembers)
        .map(([category, members]) => {
            const issueSet = categoryIssueCount[category];
            let total = 0;
            issueSet.forEach(id => { total += issueTeamMembers[id].size; });
            return {
                category,
                averageMembers: total / issueSet.size,
                totalIssues: issueSet.size,
                totalMembers: members.size,
            };
        })
        .sort((a, b) => b.averageMembers - a.averageMembers);

    // === Issue Complexity ===
    const categoryIssueTime: { [key: string]: { total: number; count: number } } = {};
    const issueTimeMap: { [key: string]: number } = {};

    timelogs.forEach(log => {
        if (log.issue && log.issue.labels && log.issue.labels.nodes) {
            const issueId = log.issue.webUrl;
            if (!issueTimeMap[issueId]) issueTimeMap[issueId] = 0;
            issueTimeMap[issueId] += log.timeSpent;
            categoriesForLog(log).forEach(cat => {
                if (cat !== 'Sonstige') {
                    if (!categoryIssueTime[cat]) {
                        categoryIssueTime[cat] = { total: 0, count: 0 };
                    }
                }
            });
        }
    });

    Object.entries(issueTimeMap).forEach(([issueId, time]) => {
        const issueLog = timelogs.find(log => log.issue?.webUrl === issueId)!;
        const issue = issueLog.issue;
        if (issue?.labels?.nodes) {
            const categories = categoriesForLog(issueLog);
            categories.forEach(cat => {
                if (categoryIssueTime[cat]) {
                    categoryIssueTime[cat].total += time / categories.length;
                    categoryIssueTime[cat].count += 1;
                }
            });
        }
    });

    const issueComplexityData: IssueComplexityData[] = Object.entries(categoryIssueTime)
        .map(([category, data]) => ({
            category,
            averageTime: data.total / data.count / TIME_CONFIG.SECONDS_PER_HOUR,
            totalIssues: data.count,
            totalTime: data.total / TIME_CONFIG.SECONDS_PER_HOUR,
        }))
        .sort((a, b) => b.averageTime - a.averageTime);

    // === Team Collaboration ===
    const collaborationMap: { [key: string]: { [key: string]: number } } = {};
    const issueCollaborations: { [key: string]: Set<string> } = {};

    timelogs.forEach(log => {
        if (log.issue?.webUrl) {
            if (!issueCollaborations[log.issue.webUrl]) {
                issueCollaborations[log.issue.webUrl] = new Set();
            }
            issueCollaborations[log.issue.webUrl].add(log.user.name);
        }
    });

    Object.values(issueCollaborations).forEach(team => {
        const arr = Array.from(team).sort();
        for (let i = 0; i < arr.length; i++) {
            for (let j = i + 1; j < arr.length; j++) {
                if (!collaborationMap[arr[i]]) collaborationMap[arr[i]] = {};
                collaborationMap[arr[i]][arr[j]] = (collaborationMap[arr[i]][arr[j]] || 0) + 1;
            }
        }
    });

    const collaborationData: CollaborationData[] = Object.entries(collaborationMap)
        .flatMap(([member1, collabs]) =>
            Object.entries(collabs).map(([member2, count]) => ({
                source: member1,
                target: member2,
                value: count,
            }))
        )
        .sort((a, b) => b.value - a.value);

    // === Productivity Patterns ===
    const hourlyPatterns: { [key: number]: number } = {};
    const weeklyPatterns: { [key: number]: number } = {};

    timelogs.forEach(log => {
        const date = new Date(log.spentAt);
        const hour = date.getUTCHours();
        const day = date.getUTCDay();
        hourlyPatterns[hour] = (hourlyPatterns[hour] || 0) + log.timeSpent;
        weeklyPatterns[day] = (weeklyPatterns[day] || 0) + log.timeSpent;
    });

    const hourlyData = Array.from({ length: TIME_CONFIG.HOURS_PER_DAY }, (_, h) => ({
        hour: `${h}:00`,
        value: (hourlyPatterns[h] || 0) / TIME_CONFIG.SECONDS_PER_HOUR,
    }));

    const weeklyData = GERMAN_DAYS.map((day, i) => ({
        day,
        value: (weeklyPatterns[i] || 0) / TIME_CONFIG.SECONDS_PER_HOUR,
    }));

    const peakHour = hourlyData.reduce((max, cur) => cur.value > max.value ? cur : max);
    const peakDay = weeklyData.reduce((max, cur) => cur.value > max.value ? cur : max);

    const { points: labelsTimeline, keys: labelsTimelineKeys } = processLabelsTimeline(seriesLogs, weekStartsOn, selectedFrom);
    const { rows: userCategoryMatrix, keys: userCategoryKeys } = processUserCategoryMatrix(timelogs, knownMembers);
    const cfdData = processCFD(issues, weekStartsOn, selectedFrom);

    const selectedSprintData = selectedFrom ? sprintData.slice(1, 2) : sprintData;

    return {
        pieData,
        lineData,
        barData,
        heatmapData: weeks,
        projectMetrics: {
            sprintData: selectedSprintData,
            contextSprintData: contextTimelogs ? sprintData : undefined,
            totalSprints: metricSprints,
            averageVelocity: metricSprints > 0
                ? timelogs.reduce((sum, log) => sum + log.timeSpent, 0) / TIME_CONFIG.SECONDS_PER_HOUR / metricSprints
                : 0,
            categoryDistribution,
        },
        averageTeamMembersData,
        issueComplexityData,
        collaborationData,
        productivityPatterns: { hourlyData, weeklyData, peakHour, peakDay },
        leaderboard: processLeaderboard(timelogs, knownMembers),
        labelsTimeline,
        labelsTimelineKeys,
        userCategoryMatrix,
        userCategoryKeys,
        cfdData,
        personDetails: processPersonDetails(timelogs, selectedSprintData, weekStartsOn),
        issues,
    };
}
