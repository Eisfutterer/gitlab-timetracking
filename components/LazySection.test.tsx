// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import LazySection from './LazySection';

let onIntersection: IntersectionObserverCallback;
const observe = vi.fn();
const disconnect = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IntersectionObserver', vi.fn(function (callback: IntersectionObserverCallback) {
        onIntersection = callback;
        return { observe, disconnect };
    }));
});

describe('lazy dashboard sections', () => {
    it('waits for a stable streamed layout, but sidebar requests still render immediately', () => {
        const view = render(<LazySection title="Activity" observe={false}><p>Activity chart</p></LazySection>);
        expect(observe).not.toHaveBeenCalled();
        expect(screen.queryByText('Activity chart')).toBeNull();
        view.rerender(<LazySection title="Activity" observe><p>Activity chart</p></LazySection>);
        expect(observe).toHaveBeenCalledOnce();
        view.rerender(<LazySection title="Activity" observe={false} forceRender><p>Activity chart</p></LazySection>);
        expect(screen.getByText('Activity chart')).toBeVisible();
    });
    it('contains a pending chart module without hiding the dashboard or collapsing its section', async () => {
        let resolve!: (module: { default: React.ComponentType }) => void;
        const Chart = React.lazy(() => new Promise<{ default: React.ComponentType }>(done => { resolve = done; }));
        render(<React.Suspense fallback={<p>Whole dashboard loading</p>}>
            <aside>Sidebar remains visible</aside>
            <LazySection title="Zeitverlauf" forceRender><Chart /></LazySection>
        </React.Suspense>);
        expect(screen.getByText('Sidebar remains visible')).toBeVisible();
        expect(screen.queryByText('Whole dashboard loading')).toBeNull();
        const placeholder = screen.getByRole('status', { name: 'Zeitverlauf wird geladen' });
        expect(placeholder.parentElement).toHaveClass('min-h-56');
        await act(async () => { resolve({ default: () => <p>Loaded chart</p> }); });
        expect(screen.getByText('Loaded chart')).toBeVisible();
        expect(screen.getByText('Sidebar remains visible')).toBeVisible();
        expect(screen.queryByRole('status')).toBeNull();
    });
    it('mounts only near the viewport and retains content after scrolling away', () => {
        render(<LazySection title="Zeitverlauf"><p>Chart content</p></LazySection>);
        expect(screen.queryByText('Chart content')).toBeNull();
        expect(screen.getByRole('status')).toHaveAccessibleName('Zeitverlauf wird geladen');
        expect(observe).toHaveBeenCalledOnce();
        act(() => onIntersection([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver));
        expect(screen.queryByText('Chart content')).toBeNull();
        act(() => onIntersection([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
        expect(screen.getByText('Chart content')).toBeInTheDocument();
        expect(disconnect).toHaveBeenCalled();
        act(() => onIntersection([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver));
        expect(screen.getByText('Chart content')).toBeInTheDocument();
    });
    it('renders initial sections eagerly', () => {
        render(<LazySection title="Epics" eager><p>Epic content</p></LazySection>);
        expect(screen.getByText('Epic content')).toBeInTheDocument();
        expect(observe).not.toHaveBeenCalled();
    });
    it('renders a sidebar-selected section immediately and keeps it mounted', () => {
        const view = render(<LazySection title="Issues" forceRender><p>Issue content</p></LazySection>);
        expect(screen.getByText('Issue content')).toBeInTheDocument();
        view.rerender(<LazySection title="Issues" forceRender={false}><p>Issue content</p></LazySection>);
        expect(screen.getByText('Issue content')).toBeInTheDocument();
    });
    it('falls back to rendering all data if IntersectionObserver is unavailable', () => {
        vi.stubGlobal('IntersectionObserver', undefined);
        render(<LazySection title="Team"><p>Team content</p></LazySection>);
        expect(screen.getByText('Team content')).toBeInTheDocument();
    });
});
