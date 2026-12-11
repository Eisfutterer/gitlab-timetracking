// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import DashboardSection from './DashboardSection';
import { processChartData } from '@/lib/processData';
import { makeIssue, makeEpic, makeTimelog } from '@/test/fixtures';

const seen = vi.hoisted(() => vi.fn());
function leaf(name: string, props: unknown) { seen(name, props); return <p>{name}</p>; }
vi.mock('next/dynamic', async () => {
    const react = await import('react');
    return { default: (loader: () => Promise<{ default: React.ComponentType }>) => react.lazy(loader) };
});
vi.mock('./EpicGraph', () => ({ default: (props: unknown) => leaf('epics', props) }));
vi.mock('./TimeSeriesCharts', () => ({ default: (props: unknown) => leaf('timeseries', props) }));
vi.mock('./ProductivityAnalysis', () => ({ default: (props: unknown) => leaf('productivity', props) }));
vi.mock('./TeamCollaboration', () => ({ default: (props: unknown) => leaf('collaboration', props) }));
vi.mock('./IssueAnalysis', () => ({ default: (props: unknown) => leaf('analysis', props) }));
vi.mock('./IssueTimeAnalysis', () => ({ default: (props: unknown) => leaf('issue-time', props) }));
vi.mock('./Leaderboard', () => ({ default: (props: unknown) => leaf('leaderboard', props) }));
vi.mock('./GroupComparison', () => ({ default: (props: unknown) => leaf('groups', props) }));
vi.mock('./RadarCategoryChart', () => ({ default: (props: unknown) => leaf('radar', props) }));
vi.mock('./CFDChart', () => ({ default: (props: unknown) => leaf('cfd', props) }));
vi.mock('./ProjectOverview', () => ({ default: (props: unknown) => leaf('overview', props) }));
vi.mock('./FocusCard', () => ({ default: (props: unknown) => leaf('focus', props) }));
vi.mock('./UserCategoryMatrix', () => ({ default: (props: unknown) => leaf('matrix', props) }));
vi.mock('./RiskyIssues', () => ({ default: (props: unknown) => leaf('risks', props) }));
vi.mock('./DetailedActivity', () => ({ default: (props: { formatTime: (seconds: number) => string }) => {
    seen('activity', props); return <p>activity {props.formatTime(3661)}</p>;
} }));
beforeEach(() => { seen.mockClear(); });

const issues = Array.from({ length: 550 }, (_, i) => makeIssue({ iid: String(i), webUrl: `https://gitlab.com/g/p/-/issues/${i}` }));
const epics = Array.from({ length: 90 }, (_, i) => makeEpic({ id: `epic-${i}` }));
const data = processChartData(issues, [makeTimelog()]);
const epicData = Promise.resolve({ issues, epics });
const chartData = Promise.resolve(data);

describe('independently streamed dashboard sections', () => {
    it.each([
        ['epics', 'epics'], ['overview', 'overview'], ['activity', 'activity 01:01h'],
        ['timeseries', 'timeseries'], ['team', 'radar'], ['productivity', 'productivity'],
        ['collaboration', 'collaboration'], ['issues', 'risks'], ['leaderboard', 'leaderboard'], ['groups', 'groups'],
    ])('renders %s from the appropriate complete track', async (id, expected) => {
        await act(async () => { render(<React.Suspense fallback={<p>Loading</p>}><DashboardSection id={id} epicData={epicData} chartData={chartData} /></React.Suspense>); });
        expect(await screen.findByText(expected)).toBeVisible();
    });
    it('passes all 550 issues and 90 epics to the Gantt/epic view without slicing', async () => {
        const onEpicRendered = vi.fn();
        await act(async () => { render(<React.Suspense><DashboardSection id="epics" epicData={epicData} chartData={chartData} onEpicRendered={onEpicRendered} /></React.Suspense>); });
        const props = seen.mock.calls.find(call => call[0] === 'epics')![1];
        expect(props.issues).toBe(issues);
        expect(props.epics).toBe(epics);
        expect(onEpicRendered).toHaveBeenCalledOnce();
    });
    it('renders the group comparison without waiting on either data promise', async () => {
        const never = new Promise<never>(() => {});
        await act(async () => { render(<React.Suspense><DashboardSection id="groups" epicData={never} chartData={never} /></React.Suspense>); });
        expect(await screen.findByText('groups')).toBeVisible();
    });
    it('does not rerender expensive sections for unchanged stream props', async () => {
        let view!: ReturnType<typeof render>;
        await act(async () => { view = render(<React.Suspense><DashboardSection id="timeseries" epicData={epicData} chartData={chartData} /></React.Suspense>); });
        const calls = seen.mock.calls.length;
        view.rerender(<React.Suspense><DashboardSection id="timeseries" epicData={epicData} chartData={chartData} /></React.Suspense>);
        expect(seen.mock.calls).toHaveLength(calls);
    });
    it('handles an unknown section without rendering unrelated data', async () => {
        let view!: ReturnType<typeof render>;
        await act(async () => { view = render(<React.Suspense><DashboardSection id="unknown" epicData={epicData} chartData={chartData} /></React.Suspense>); });
        expect(view.container).toBeEmptyDOMElement();
    });
});
