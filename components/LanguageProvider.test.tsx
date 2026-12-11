// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LanguageProvider, { UiText, useLanguage } from './LanguageProvider';
import LanguageButton from './LanguageButton';
import ProjectOverview from './ProjectOverview';
import DateFilterBar from './DateFilterBar';
import DetailedActivity from './DetailedActivity';
import { processChartData } from '@/lib/processData';
import { makeIssue, makeTimelog, labels } from '@/test/fixtures';
import { COLORS } from '@/config/dashboardConfig';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams('group=g/4&mode=custom&from=2026-11-03&to=2026-11-09') }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));

beforeEach(() => {
    // Vitest on Node 25 can expose Node's incomplete localStorage instead of jsdom's.
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
        clear: () => values.clear(),
        key: (index: number) => Array.from(values.keys())[index] ?? null,
        get length() { return values.size; },
    });
    window.localStorage.clear();
    document.documentElement.lang = 'de';
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => [] })));
    push.mockClear();
});
afterEach(() => { window.localStorage.clear(); vi.unstubAllGlobals(); });

function controls() {
    return <LanguageProvider><LanguageButton /><UiText text="Übersicht" /><p>Original Issue: Implementierung</p></LanguageProvider>;
}

describe('language button', () => {
    it('switches both ways by keyboard, updates document language, and saves the preference', async () => {
        const user = userEvent.setup();
        render(controls());
        const button = screen.getByRole('button', { name: 'Sprache wechseln: English' });
        button.focus();
        await user.keyboard('{Enter}');
        expect(screen.getByText('Overview')).toBeInTheDocument();
        expect(screen.getByText('Original Issue: Implementierung')).toBeInTheDocument();
        expect(document.documentElement.lang).toBe('en');
        expect(window.localStorage.getItem('dashboard-language')).toBe('en');
        expect(button).toHaveAttribute('aria-pressed', 'true');
        await user.click(screen.getByRole('button', { name: 'Switch language: Deutsch' }));
        expect(screen.getByText('Übersicht')).toBeInTheDocument();
        expect(document.documentElement.lang).toBe('de');
        expect(window.localStorage.getItem('dashboard-language')).toBe('de');
    });
    it('restores English on mount', () => {
        window.localStorage.setItem('dashboard-language', 'en');
        render(controls());
        expect(screen.getByText('Overview')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Switch language: Deutsch' })).toHaveAttribute('aria-pressed', 'true');
    });
    it('ignores unsupported stored languages', () => {
        window.localStorage.setItem('dashboard-language', 'fr');
        render(controls());
        expect(screen.getByText('Übersicht')).toBeInTheDocument();
    });
    it('still switches when browser storage is unavailable', async () => {
        vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('disabled'); });
        vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('disabled'); });
        render(controls());
        await userEvent.click(screen.getByRole('button', { name: 'Sprache wechseln: English' }));
        expect(screen.getByText('Overview')).toBeInTheDocument();
    });
    it('keeps standalone UI text in German without a provider', () => {
        render(<UiText text="Übersicht" />);
        expect(screen.getByText('Übersicht')).toBeInTheDocument();
    });
    it('reports a missing provider instead of silently ignoring a language switch', () => {
        const { result } = renderHook(() => useLanguage());
        expect(result.current.language).toBe('de');
        expect(result.current.t('Übersicht')).toBe('Übersicht');
        expect(() => result.current.toggleLanguage()).toThrow(/LanguageProvider is required/);
    });
    it('translates KPI labels without changing metric values or category keys', async () => {
        const issue = makeIssue({ labels: labels('Implementierung') });
        const data = processChartData([issue], [makeTimelog({ issue })]);
        render(<LanguageProvider><LanguageButton /><ProjectOverview projectMetrics={data.projectMetrics} issues={[issue]} /></LanguageProvider>);
        await userEvent.click(screen.getByRole('button', { name: 'Sprache wechseln: English' }));
        expect(screen.getByText('Project Overview')).toBeInTheDocument();
        expect(screen.getByText('Average Weekly Performance')).toBeInTheDocument();
        expect(screen.getByText('Implementation')).toBeInTheDocument();
        expect(data.projectMetrics.averageVelocity).toBe(1);
        expect(data.pieData.find(point => point.name === 'Implementierung')?.value).toBe(1);
    });
    it('translates date filters without navigating or resetting selected dates', async () => {
        render(<LanguageProvider><LanguageButton /><DateFilterBar /></LanguageProvider>);
        await userEvent.click(screen.getByRole('button', { name: 'Sprache wechseln: English' }));
        expect(screen.getByRole('button', { name: 'Date range' })).toBeInTheDocument();
        expect(screen.getByLabelText('Start date')).toHaveValue('2026-11-03');
        expect(screen.getByLabelText('End date')).toHaveValue('2026-11-09');
        expect(push).not.toHaveBeenCalled();
    });
    it('translates heatmap weekdays and dates without shifting UTC cells', async () => {
        const data = processChartData([], [makeTimelog({ spentAt: '2026-10-25T23:30:00Z' })]);
        const { container } = render(<LanguageProvider><LanguageButton /><DetailedActivity heatmapData={data.heatmapData} HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={String} /></LanguageProvider>);
        await userEvent.click(screen.getByRole('button', { name: 'Sprache wechseln: English' }));
        expect(screen.getByText('Detailed Activity')).toBeInTheDocument();
        expect(screen.getByText('Mon')).toBeInTheDocument();
        const sunday = container.querySelector('[data-date="2026-10-25"]')!;
        expect(sunday).toHaveAttribute('data-weekday', 'So');
        expect(sunday.getAttribute('title')).toMatch(/Sunday, 25 October 2026/);
    });
});
