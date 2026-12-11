import { NextResponse } from 'next/server';
import { fetchGroupDirectory, fetchGroupTimeTotal } from '@/lib/gitlab';

export interface GroupSummary {
    name: string;
    fullPath: string;
    totalHours: number;
    memberCount: number;
    issueCount: number;
}

export async function GET() {
    try {
        const groups = await fetchGroupDirectory();
        const results = await Promise.all(groups.map(async group => {
            const seconds = await fetchGroupTimeTotal(group.fullPath);
            return { ...group, totalHours: seconds / 3600,
                memberCount: 0, issueCount: 0 } satisfies GroupSummary;
        }));
        // Do not silently drop failed groups: show an error instead of partial comparisons.
        return NextResponse.json(results.sort((a, b) => b.totalHours - a.totalHours));
    } catch (error) {
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
