'use client';
import { UiText, useLanguage } from './LanguageProvider';

import React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTransition, useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { GITLAB_CONFIG } from '@/config/dashboardConfig';
import { getDateFilterMode, isoWeek, isoWeekYear } from '@/lib/dashboardFilters';
export { isoWeek } from '@/lib/dashboardFilters';

export function toDateStr(d: Date) {
    return d.toISOString().slice(0, 10);
}

interface WeekOption {
    label: string;
    value: string;
    from: string;
    to: string;
}

export function buildWeekOptions(projectStart: Date, today: Date): WeekOption[] {
    const options: WeekOption[] = [];
    const cur = new Date(projectStart);
    const day = cur.getUTCDay() || 7;
    cur.setUTCDate(cur.getUTCDate() - (day - 1));

    while (cur <= today) {
        const year = isoWeekYear(cur);
        const week = isoWeek(cur);
        const sunday = new Date(cur);
        sunday.setUTCDate(sunday.getUTCDate() + 6);
        options.push({
            label: `KW ${String(week).padStart(2, '0')} / ${year}`,
            value: `${year}-${String(week).padStart(2, '0')}`,
            from: toDateStr(cur),
            to: toDateStr(sunday),
        });
        cur.setUTCDate(cur.getUTCDate() + 7);
    }
    return options.reverse();
}

export function buildVlwOptions(projectStart: Date, today: Date): WeekOption[] {
    const options: WeekOption[] = [];
    // find the first Tuesday on or after projectStart
    const cur = new Date(projectStart);
    const dow = cur.getUTCDay(); // 0=Sun,1=Mon,2=Tue,...
    const daysToTue = dow <= 2 ? 2 - dow : 9 - dow; // forward to next Tuesday
    cur.setUTCDate(cur.getUTCDate() + daysToTue);

    let counter = 1;
    while (cur <= today) {
        const monday = new Date(cur);
        monday.setUTCDate(monday.getUTCDate() + 6); // Di + 6 = Mo
        options.push({
            label: `VLW ${String(counter).padStart(2, '0')} · Di ${toDateStr(cur).slice(5).split('-').reverse().join('.')} – Mo ${toDateStr(monday).slice(5).split('-').reverse().join('.')}`,
            value: `vlw-${counter}`,
            from: toDateStr(cur),
            to: toDateStr(monday),
        });
        cur.setUTCDate(cur.getUTCDate() + 7);
        counter++;
    }
    return options.reverse();
}



export const PROJECT_START = new Date('2026-09-14');

interface GroupOption {
    name: string;
    fullPath: string;
}

export default function DateFilterBar() {
    const { t } = useLanguage();
    const router = useRouter();
    const params = useSearchParams();
    const [pending, startTransition] = useTransition();
    const [groups, setGroups] = useState<GroupOption[]>([]);
    const urlMode = getDateFilterMode(params.get('mode') ?? undefined, params.has('from') || params.has('to'));
    const [mode, setMode] = useState(urlMode);
    useEffect(() => { setMode(urlMode); }, [urlMode]);

    const currentFrom  = params.get('from')  ?? '';
    const currentTo    = params.get('to')    ?? '';
    const currentGroup = params.get('group') || 'all';

    const today = new Date();
    const yearEnd = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));
    const weekOptions = buildWeekOptions(PROJECT_START, yearEnd);
    const vlwOptions  = buildVlwOptions(PROJECT_START, yearEnd);

    const activeKw  = weekOptions.find(w => w.from === currentFrom && w.to === currentTo)?.value ?? '';
    const activeVlw = vlwOptions.find(w => w.from === currentFrom && w.to === currentTo)?.value ?? '';
    const currentKw = `${isoWeekYear(today)}-${String(isoWeek(today)).padStart(2, '0')}`;
    const todayStr  = toDateStr(today);
    const currentVlw = vlwOptions.find(w => w.from <= todayStr && w.to >= todayStr)?.value ?? '';
    useEffect(() => {
        const load = () => fetch('/api/group-list')
            .then(r => r.json())
            .then((data: GroupOption[]) => {
                if (Array.isArray(data)) setGroups(data);
            })
            .catch(() => {});
        load();
        window.addEventListener('dashboard:refresh', load);
        return () => window.removeEventListener('dashboard:refresh', load);
    }, []);

    function navigate(updates: Record<string, string | null>) {
        const sp = new URLSearchParams(params.toString());
        for (const [k, v] of Object.entries(updates)) {
            if (v === null) sp.delete(k);
            else sp.set(k, v);
        }
        startTransition(() => router.push(`/?${sp.toString()}`));
    }

    function handleKwChange(e: React.ChangeEvent<HTMLSelectElement>) {
        const val = e.target.value;
        if (!val) {
            navigate({ from: null, to: null });
            return;
        }
        const opt = weekOptions.find(w => w.value === val);
        if (opt) navigate({ mode: 'kw', from: opt.from, to: opt.to });
    }

    function handleGroupChange(e: React.ChangeEvent<HTMLSelectElement>) {
        navigate({ group: e.target.value === 'all' ? null : e.target.value });
    }

    function handleFrom(e: React.ChangeEvent<HTMLInputElement>) {
        navigate({ mode: 'custom', from: e.target.value || null });
    }

    function handleTo(e: React.ChangeEvent<HTMLInputElement>) {
        navigate({ mode: 'custom', to: e.target.value || null });
    }

    function switchMode(next: 'kw' | 'vlw' | 'custom') {
        setMode(next);
        navigate({ mode: next, from: null, to: null });
    }

    const selectCls = 'h-7 w-full rounded-md bg-input px-2 text-xs text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-ring appearance-none cursor-pointer';
    const labelCls  = 'text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1';

    return (
        <div className={cn('space-y-3', pending && 'opacity-60 pointer-events-none')}>

            {/* Mode toggle */}
            <div className="flex rounded-md overflow-hidden border border-border text-xs">
                <button
                    onClick={() => switchMode('kw')}
                    className={cn(
                        'flex-1 py-1 transition-colors',
                        mode === 'kw'
                            ? 'bg-accent text-accent-foreground font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent/40'
                    )}
                ><UiText text={"KW"} /></button>
                <button
                    onClick={() => switchMode('vlw')}
                    className={cn(
                        'flex-1 py-1 transition-colors border-l border-border',
                        mode === 'vlw'
                            ? 'bg-accent text-accent-foreground font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent/40'
                    )}
                ><UiText text={"VLW"} /></button>
                <button
                    onClick={() => switchMode('custom')}
                    className={cn(
                        'flex-1 py-1 transition-colors border-l border-border',
                        mode === 'custom'
                            ? 'bg-accent text-accent-foreground font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent/40'
                    )}
                ><UiText text={"Zeitraum"} /></button>
            </div>

            {/* KW dropdown */}
            {mode === 'kw' && (
                <div>
                    <p className={labelCls}><UiText text={"Kalenderwoche"} /></p>
                    <select value={activeKw} onChange={handleKwChange} className={selectCls}>
                        <option value=""><UiText text={"Alle KWs"} /></option>
                        {weekOptions.map(w => (
                            <option key={w.value} value={w.value}>
                                {t(w.label)}{w.value === currentKw ? t('  ← aktuell') : ''}
                            </option>
                        ))}
                    </select>
                </div>
            )}

            {/* VLW dropdown (Di–Mo) */}
            {mode === 'vlw' && (
                <div>
                    <p className={labelCls}><UiText text={"Vorlesungswoche (Di – Mo)"} /></p>
                    <select
                        value={activeVlw}
                        onChange={e => {
                            const opt = vlwOptions.find(w => w.value === e.target.value);
                            if (opt) navigate({ mode: 'vlw', from: opt.from, to: opt.to });
                            else navigate({ from: null, to: null });
                        }}
                        className={selectCls}
                    >
                        <option value=""><UiText text={"Alle VLWs"} /></option>
                        {vlwOptions.map(w => (
                            <option key={w.value} value={w.value}>
                                {t(w.label)}{w.value === currentVlw ? t('  ← aktuell') : ''}
                            </option>
                        ))}
                    </select>
                </div>
            )}

            {/* Custom date range */}
            {mode === 'custom' && (
                <div>
                    <p className={labelCls}><UiText text={"Zeitraum"} /></p>
                    <div className="flex flex-col gap-1">
                        <input
                            type="date"
                            aria-label={t("Startdatum")}
                            max={currentTo || undefined}
                            value={currentFrom}
                            onChange={handleFrom}
                            className={selectCls}
                        />
                        <input
                            type="date"
                            aria-label={t("Enddatum")}
                            min={currentFrom || undefined}
                            value={currentTo}
                            onChange={handleTo}
                            className={selectCls}
                        />
                    </div>
                </div>
            )}

            {/* Group selector */}
            {groups.length > 0 && (
                <div>
                    <p className={labelCls}><UiText text={"Gruppe"} /></p>
                    <select value={currentGroup} onChange={handleGroupChange} className={selectCls}>
                        <option value="all"><UiText text={"Alle Gruppen"} /></option>
                        {!groups.some(g => g.fullPath === GITLAB_CONFIG.GROUP_PATH) && (
                            <option value={GITLAB_CONFIG.GROUP_PATH}><UiText text={"Gruppe 4 – MergeConflict"} /></option>
                        )}
                        {groups.map(g => (
                            <option key={g.fullPath} value={g.fullPath}>{g.name}</option>
                        ))}
                    </select>
                </div>
            )}
        </div>
    );
}
