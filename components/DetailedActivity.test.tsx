// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import DetailedActivity, { buildActivityWeeks } from './DetailedActivity';
import { makeTimelog } from '@/test/fixtures';
import { processChartData } from '@/lib/processData';
import { COLORS } from '@/config/dashboardConfig';
import type { HeatmapData } from '@/types/dashboard';

const theme = vi.hoisted(() => ({ resolvedTheme: 'dark' }));
vi.mock('next-themes', () => ({ useTheme: () => theme }));
beforeEach(() => { theme.resolvedTheme = 'dark'; });

function day(date: string, value = 0): HeatmapData {
    // Deliberately stale metadata: the renderer must use the actual date instead.
    return { date, value, day: 'Falscher Tag', month: 'Falscher Monat', week: 0, year: '2000' };
}

describe('activity weekday layout', () => {
    it('preserves every intensity level in the light theme', () => {
        theme.resolvedTheme = 'light';
        const values = [0, 1800, 3600, 7200, 14400];
        const { container } = render(<DetailedActivity
            heatmapData={[values.map((value, i) => day(`2026-10-${19 + i}`, value))]}
            HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={String}
        />);
        values.forEach((_, i) => {
            expect(container.querySelector(`[data-date="2026-10-${19 + i}"]`))
                .toHaveStyle({ backgroundColor: COLORS.HEATMAP[i] });
        });
    });
    it('handles empty data', () => {
        expect(buildActivityWeeks([])).toEqual([]);
        render(<DetailedActivity heatmapData={[]} HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={String} />);
        expect(screen.getByText('Mo')).toBeInTheDocument();
        expect(document.querySelector('[data-date]')).toBeNull();
    });
    it('regroups Sunday-first and unordered input into chronological Monday–Sunday weeks', () => {
        const weeks = buildActivityWeeks([
            [day('2026-10-25', 12600), day('2026-10-19', 3600), day('2026-10-20')],
            [day('2026-10-18', 7200), day('2026-10-26', 1800)],
        ]);
        expect(weeks).toHaveLength(3);
        expect(weeks[1].map(cell => cell.date)).toEqual([
            '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25',
        ]);
        expect(weeks[0][6].value).toBe(7200);
        expect(weeks[1][0].value).toBe(3600);
        expect(weeks[1][6].value).toBe(12600);
        expect(weeks[2][0].value).toBe(1800);
    });
    it('places Sunday on the So row and includes the exact UTC date in its tooltip', () => {
        const { container } = render(<DetailedActivity
            heatmapData={[[day('2026-10-25', 12600), day('2026-10-19', 3600)]]}
            HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={seconds => `${seconds / 3600}h`}
        />);
        const sunday = container.querySelector('[data-date="2026-10-25"]')!;
        expect(sunday).toHaveAttribute('data-weekday', 'So');
        expect(sunday).toHaveAttribute('title', 'Sonntag, 25. Oktober 2026: 3.5h');
        expect(Array.from(sunday.parentElement!.children).indexOf(sunday)).toBe(6);
        const monday = container.querySelector('[data-date="2026-10-19"]')!;
        expect(monday).toHaveAttribute('data-weekday', 'Mo');
        expect(monday).toHaveAttribute('title', 'Montag, 19. Oktober 2026: 1h');
        expect(Array.from(monday.parentElement!.children).indexOf(monday)).toBe(0);
    });
    it('matches every generated cell to its label, including late UTC hours and year boundaries', () => {
        const data = processChartData([], [
            makeTimelog({ spentAt: '2026-12-27T23:30:00Z' }),
            makeTimelog({ spentAt: '2027-01-04T00:00:00Z' }),
        ]);
        data.heatmapData.forEach(week => {
            expect(new Date(week[0].date).getUTCDay()).toBe(1);
            expect(new Date(week[6].date).getUTCDay()).toBe(0);
        });
        const { container } = render(<DetailedActivity heatmapData={data.heatmapData} HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={String} />);
        const weekdays = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
        container.querySelectorAll<HTMLElement>('[data-date]').forEach(cell => {
            expect(cell.dataset.weekday).toBe(weekdays[new Date(cell.dataset.date!).getUTCDay()]);
        });
        expect(container.querySelector('[data-date="2026-12-27"]')).toHaveAttribute('data-weekday', 'So');
    });
});
