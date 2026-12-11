// @vitest-environment jsdom
import React, { use } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import DashboardShell from './DashboardShell';
import type { ChartData } from '@/lib/processData';
import { processChartData } from '@/lib/processData';
import type { EpicData } from '@/lib/dashboardFetch';
import { makeIssue } from '@/test/fixtures';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams() }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }) }));
vi.mock('./DateFilterBar', () => ({ default: () => <p>Filter controls</p> }));
function ReadyEpic({ data, onReady }: { data: Promise<EpicData>; onReady?: () => void }) {
    const value = use(data);
    React.useEffect(() => { onReady?.(); }, [data, onReady]);
    return <p>Epics ready: {value.issues.length}</p>;
}
vi.mock('./DashboardSection', () => ({ preloadEpicView: async () => {}, default: function Section({ id, epicData, chartData, onEpicRendered }: { id: string; epicData: Promise<EpicData>; chartData: Promise<ChartData>; onEpicRendered?: () => void }) {
    if (id === 'groups') return <p>Group comparison independent</p>;
    if (id === 'epics') return <ReadyEpic data={epicData} onReady={onEpicRendered} />;
    return <p>{id} ready: {use(chartData).issues.length}</p>;
} }));
vi.mock('./PresentationControls', () => ({ default: ({ onNext, onExit }: { onNext: () => void; onExit: () => void }) => <><button onClick={onNext}>Next slide</button><button onClick={onExit}>Exit slides</button></> }));

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
}

beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});

describe('immediately usable streamed dashboard', () => {
    it('shows sidebar and filters while pending, then reveals each complete track independently', async () => {
        const epics = deferred<EpicData>();
        const charts = deferred<ChartData>();
        const issues = Array.from({ length: 550 }, (_, i) => makeIssue({ iid: String(i), webUrl: `https://gitlab.com/g/p/-/issues/${i}` }));
        await act(async () => { render(<DashboardShell epicData={epics.promise} chartData={charts.promise} requestKey="all" />); });
        expect(screen.getByRole('button', { name: 'Sidebar einklappen' })).toBeVisible();
        expect(screen.getByText('Filter controls')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeDisabled();
        expect(screen.queryByText(/overview ready/)).toBeNull();
        await act(async () => { epics.resolve({ epics: [], issues }); });
        expect(await screen.findByText('Epics ready: 550')).toBeVisible();
        expect(screen.queryByText(/overview ready/)).toBeNull();
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeDisabled();
        await act(async () => { charts.resolve(processChartData(issues, [])); });
        expect(await screen.findByText('overview ready: 550')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeEnabled();
        expect(document.querySelector('main')).toHaveAttribute('aria-busy', 'false');
    });
    it('keeps an epic result usable if statistics fail and permits retry on new data', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {}); // Expected caught stream failure.
        const charts = deferred<ChartData>();
        const epicData = Promise.resolve({ issues: [makeIssue()], epics: [] });
        let view!: ReturnType<typeof render>;
        await act(async () => { view = render(<DashboardShell epicData={epicData} chartData={charts.promise} requestKey="first" />); });
        await act(async () => { charts.reject(new Error('statistics fetch failed')); });
        expect(screen.getByText('Epics ready: 1')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Sidebar einklappen' })).toBeVisible();
        expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Daten konnten nicht geladen werden');
        expect(screen.getByTitle('Reportdaten nicht verfügbar.')).toBeDisabled();
        await act(async () => { view.rerender(<DashboardShell epicData={epicData} chartData={Promise.resolve(processChartData([makeIssue()], []))} requestKey="second" />); });
        expect(screen.getByText('overview ready: 1')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeEnabled();
    });
    it('disables the old report immediately when a new filtered dataset is still pending', async () => {
        const epicData = Promise.resolve({ epics: [], issues: [makeIssue()] });
        const readyCharts = Promise.resolve(processChartData([makeIssue()], []));
        let view!: ReturnType<typeof render>;
        await act(async () => { view = render(<DashboardShell epicData={epicData} chartData={readyCharts} requestKey="all" />); });
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeEnabled();
        const pending = deferred<ChartData>();
        await act(async () => { view.rerender(<DashboardShell epicData={epicData} chartData={pending.promise} requestKey="new-date" />); });
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeDisabled();
        await act(async () => { pending.resolve(processChartData([], [])); });
        expect(screen.getByText('overview ready: 0')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Report herunterladen' })).toBeEnabled();
    });
    it('allows presentation controls to work before the selected slide data arrives', async () => {
        const epics = deferred<EpicData>();
        const charts = deferred<ChartData>();
        await act(async () => { render(<DashboardShell epicData={epics.promise} chartData={charts.promise} />); });
        await act(async () => { fireEvent.click(screen.getByTitle('Präsentation')); });
        expect(screen.getByRole('heading', { level: 1, name: 'Epics & Issues' })).toBeVisible();
        expect(screen.getByRole('button', { name: 'Next slide' })).toBeEnabled();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next slide' })); });
        expect(screen.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
        await act(async () => { charts.resolve(processChartData([], [])); epics.resolve({ epics: [], issues: [] }); });
        expect(screen.getByText('overview ready: 0')).toBeVisible();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Exit slides' })); });
        expect(screen.getByRole('button', { name: 'Sidebar einklappen' })).toBeVisible();
    });
});
