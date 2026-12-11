"use client"

import React, { useState, useCallback, useEffect, useRef, Suspense } from 'react';
import { useTheme } from 'next-themes';
import {
    BarChart2, Moon, Sun, RefreshCw, Presentation,
    ChevronLeft, ChevronRight, Wrench, FileDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAutoRefresh } from '@/lib/hooks';
import LazySection from './LazySection';
import LanguageButton from './LanguageButton';
import { UiText, useLanguage } from './LanguageProvider';

import SystemStatus from './SystemStatus';
import PresentationControls from './PresentationControls';
import DateFilterBar from './DateFilterBar';

import DashboardSection, { StreamedDashboardProps, preloadEpicView } from './DashboardSection';
import StreamedReportButton from './StreamedReportButton';
import SectionErrorBoundary from './SectionErrorBoundary';

const SECTIONS = [
    { id: 'epics',         label: 'Epics & Issues' },
    { id: 'overview',      label: 'Übersicht' },
    { id: 'activity',      label: 'Aktivität' },
    { id: 'timeseries',    label: 'Zeitverlauf' },
    { id: 'team',          label: 'Team & Kategorien' },
    { id: 'productivity',  label: 'Produktivität' },
    { id: 'collaboration', label: 'Kollaboration' },
    { id: 'issues',        label: 'Issues' },
    { id: 'leaderboard',   label: 'Leaderboard' },
    { id: 'groups',        label: 'Gruppen-Vergleich' },
];

const DashboardShell: React.FC<StreamedDashboardProps> = ({ epicData, chartData, requestKey = '' }) => {
    const { t } = useLanguage();
    const { resolvedTheme, setTheme } = useTheme();
    const [activeSection, setActiveSection] = useState<string>('epics');
    const navItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const mainRef = useRef<HTMLElement>(null);
    const [collapsed, setCollapsed] = useState(false);
    const [presentationMode, setPresentationMode] = useState(false);
    const [presentationIndex, setPresentationIndex] = useState(0);
    const [statusOpen, setStatusOpen] = useState(false);
    const { manualRefresh, isRefreshing, refreshError } = useAutoRefresh(false);
    const [epicLayoutData, setEpicLayoutData] = useState<StreamedDashboardProps['epicData'] | null>(null);
    const markEpicRendered = useCallback(() => { setEpicLayoutData(epicData); }, [epicData]);
    useEffect(() => { void preloadEpicView().catch(() => {}); }, []);
    const [pendingTracks, setPendingTracks] = useState({ epics: true, statistics: true });
    useEffect(() => {
        let active = true;
        setPendingTracks({ epics: true, statistics: true });
        const finish = (track: 'epics' | 'statistics') => {
            if (active) setPendingTracks(current => ({ ...current, [track]: false }));
        };
        // Both rejection handlers prevent orphaned/unhandled stream errors. Local
        // boundaries show the failure rather than pretending a partial track succeeded.
        void epicData.then(() => finish('epics'), () => finish('epics'));
        void chartData.then(() => finish('statistics'), () => finish('statistics'));
        return () => { active = false; };
    }, [epicData, chartData]);

    // Scrollspy — update activeSection as sections enter the viewport
    useEffect(() => {
        const root = mainRef.current;
        if (!root) return;
        let frame = 0;
        const update = () => {
            let active = SECTIONS[0].id;
            for (const { id } of SECTIONS) {
                // SSR streaming can temporarily leave hidden duplicate IDs in the DOM.
                // Only inspect this mounted shell, not a hidden server/fallback tree.
                const el = root.querySelector<HTMLElement>(`#section-${id}`);
                const rect = el?.getBoundingClientRect();
                if (rect && rect.height > 0 && rect.top <= 120) active = id;
            }
            if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) active = SECTIONS[SECTIONS.length - 1].id;
            setActiveSection(active);
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
        observer?.observe(root);
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        schedule();
        return () => {
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
            observer?.disconnect();
            if (frame) cancelAnimationFrame(frame);
        };
    }, [presentationMode]);

    // Scroll active nav item into view when scrollspy changes it
    useEffect(() => {
        const item = navItemRefs.current[activeSection];
        const nav = item?.closest('nav');
        if (!item || !nav) return;
        const itemRect = item.getBoundingClientRect();
        const navRect = nav.getBoundingClientRect();
        // Scroll only the sidebar container; never interrupt the document's scroll.
        if (itemRect.top < navRect.top) nav.scrollTop -= navRect.top - itemRect.top;
        else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom;
    }, [activeSection]);

    const enterPresentation = useCallback(() => {
        setPresentationIndex(0);
        setPresentationMode(true);
        document.documentElement.requestFullscreen?.().catch(() => {});
    }, []);

    const exitPresentation = useCallback(() => {
        setPresentationMode(false);
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    }, []);

    useEffect(() => {
        const handler = () => { if (!document.fullscreenElement) setPresentationMode(false); };
        document.addEventListener('fullscreenchange', handler);
        return () => document.removeEventListener('fullscreenchange', handler);
    }, []);

    useEffect(() => {
        if (!presentationMode) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setPresentationIndex(i => Math.min(i + 1, SECTIONS.length - 1));
            if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')   setPresentationIndex(i => Math.max(i - 1, 0));
            if (e.key === 'Escape') exitPresentation();
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [presentationMode, exitPresentation]);

    const handleSectionChange = (id: string) => {
        setActiveSection(id);
        const el = mainRef.current?.querySelector(`#section-${id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    if (presentationMode) {
        const currentId = SECTIONS[presentationIndex]?.id;
        return (
            <div className="relative flex min-h-screen flex-col bg-background">
                <div className="flex-1 overflow-auto px-8 py-10">
                    <h1 className="mb-6 text-2xl font-bold text-foreground">{t(SECTIONS[presentationIndex]?.label ?? '')}</h1>
                    <SectionErrorBoundary key={currentId} resetKey={currentId === 'epics' ? epicData : chartData}>
                        <Suspense fallback={<div role="status" className="min-h-56"><UiText text={"Abschnitt wird geladen…"} /></div>}>
                            {currentId && <DashboardSection id={currentId} epicData={epicData} chartData={chartData} />}
                        </Suspense>
                    </SectionErrorBoundary>
                </div>
                <PresentationControls
                    sections={SECTIONS}
                    currentIndex={presentationIndex}
                    onPrev={() => setPresentationIndex(i => Math.max(i - 1, 0))}
                    onNext={() => setPresentationIndex(i => Math.min(i + 1, SECTIONS.length - 1))}
                    onExit={exitPresentation}
                />
            </div>
        );
    }

    return (
        <div className="flex min-h-screen bg-background">
            {/* Sidebar */}
            <aside className={cn(
                'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-card transition-all duration-200',
                collapsed ? 'w-14' : 'w-52'
            )}>
                {/* Logo row */}
                <div className="flex h-14 shrink-0 items-center justify-between px-3 border-b border-border">
                    {!collapsed && (
                        <div className="flex items-center gap-2 min-w-0">
                            <BarChart2 className="h-4 w-4 shrink-0 text-foreground" />
                            <span className="text-sm font-semibold tracking-tight text-foreground truncate">Time Tracking</span>
                        </div>
                    )}
                    {collapsed && <BarChart2 className="h-4 w-4 mx-auto text-foreground" />}
                    {!collapsed && (
                        <button
                            onClick={() => setCollapsed(true)}
                            className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                            aria-label={t("Sidebar einklappen")}
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                    )}
                </div>

                {/* Nav items */}
                <nav className="flex-1 overflow-y-auto py-2 scrollbar-none">
                    {SECTIONS.map(s => (
                        <button
                            key={s.id}
                            ref={el => { navItemRefs.current[s.id] = el; }}
                            onClick={() => handleSectionChange(s.id)}
                            title={collapsed ? t(s.label) : undefined}
                            className={cn(
                                'w-full flex items-center gap-2.5 px-3 py-2 text-sm transition-colors',
                                collapsed ? 'justify-center' : 'justify-start',
                                activeSection === s.id
                                    ? 'bg-accent text-accent-foreground font-medium'
                                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                            )}
                        >
                            <span className={cn(
                                'h-1.5 w-1.5 rounded-full shrink-0',
                                activeSection === s.id ? 'bg-foreground' : 'bg-muted-foreground/40'
                            )} />
                            {!collapsed && <span className="truncate">{t(s.label)}</span>}
                        </button>
                    ))}
                </nav>

                {/* Bottom controls */}
                <div className={cn(
                    'shrink-0 border-t border-border py-2 flex flex-col gap-1',
                    collapsed ? 'items-center px-0' : 'px-2'
                )}>
                    {/* Expand button (collapsed only) */}
                    {collapsed && (
                        <button
                            onClick={() => setCollapsed(false)}
                            className="rounded-md p-2 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                            aria-label={t("Sidebar ausklappen")}
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    )}

                    {/* Date filter — only when expanded */}
                    {!collapsed && (
                        <div className="px-1 py-1">
                            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5 px-1"><UiText text={"Zeitraum"} /></p>
                            <Suspense fallback={null}>
                                <DateFilterBar />
                            </Suspense>
                        </div>
                    )}

                    {/* Action row */}
                    <div className={cn('flex gap-0.5', collapsed ? 'flex-col items-center' : 'flex-row items-center px-1')}>
                        <button
                            onClick={manualRefresh}
                            disabled={isRefreshing}
                            title={t("Jetzt aktualisieren")}
                            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors disabled:opacity-50"
                        >
                            <RefreshCw className={cn('h-4 w-4', isRefreshing && 'animate-spin')} />
                        </button>

                        <SectionErrorBoundary key={requestKey} resetKey={chartData} fallback={<button disabled className="h-9 w-9" title={t('Reportdaten nicht verfügbar.')}><FileDown className="mx-auto h-4 w-4" /></button>}>
                            <Suspense fallback={<button disabled className="h-9 w-9" title={t('Daten werden geladen...')} aria-label={t('Report herunterladen')}><FileDown className="mx-auto h-4 w-4" /></button>}>
                                {pendingTracks.statistics || isRefreshing
                                    ? <button disabled className="h-9 w-9" title={t('Daten werden geladen...')} aria-label={t('Report herunterladen')}><FileDown className="mx-auto h-4 w-4" /></button>
                                    : <StreamedReportButton data={chartData} />}
                            </Suspense>
                        </SectionErrorBoundary>

                        <button
                            onClick={enterPresentation}
                            title={t("Präsentation")}
                            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                        >
                            <Presentation className="h-4 w-4" />
                        </button>

                        <button
                            onClick={() => setStatusOpen(true)}
                            title={t("System-Status")}
                            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                        >
                            <Wrench className="h-4 w-4" />
                        </button>

                        <button
                            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                            title={t("Dark mode umschalten")}
                            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                        >
                            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                        </button>
                        <LanguageButton />
                    </div>
                </div>
            </aside>

            {/* Main content */}
            <main ref={mainRef} aria-busy={pendingTracks.epics || pendingTracks.statistics} className={cn(
                'flex-1 min-w-0 transition-all duration-200',
                collapsed ? 'ml-14' : 'ml-52'
            )}>
                <div className="mx-auto max-w-screen-xl px-6 py-8 space-y-6">
                    {SECTIONS.map(s => (
                        <section key={s.id} id={`section-${s.id}`} className="scroll-mt-6">
                            <LazySection title={s.label} eager={s.id === 'epics' || s.id === 'overview'} forceRender={activeSection === s.id}
                                observe={epicLayoutData === epicData && !pendingTracks.statistics}>
                                <SectionErrorBoundary resetKey={s.id === 'epics' ? epicData : chartData} onError={s.id === 'epics' ? markEpicRendered : undefined}>
                                    <DashboardSection id={s.id} epicData={epicData} chartData={chartData} onEpicRendered={s.id === 'epics' ? markEpicRendered : undefined} />
                                </SectionErrorBoundary>
                            </LazySection>
                        </section>
                    ))}
                </div>
                <footer className={cn(
                    'border-t border-border px-6 py-4 text-center text-xs text-muted-foreground transition-all duration-200',
                    collapsed ? 'ml-0' : 'ml-0'
                )}>
                    © {new Date().getFullYear()} G4 MergeConflict · Software Engineering I · TINF25B6
                </footer>
            </main>

            {statusOpen && <SystemStatus onClose={() => setStatusOpen(false)} />}
            {(pendingTracks.epics || pendingTracks.statistics) && <div role="status" className="fixed top-4 right-4 z-30 rounded-md border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                {t('Daten werden geladen...')}
            </div>}
            {refreshError && <div role="alert" className="fixed bottom-4 right-4 z-50 rounded-md bg-destructive p-4 text-destructive-foreground">{t(refreshError)}</div>}
        </div>
    );
};

export default DashboardShell;
