'use client';
import { UiText, useLanguage } from './LanguageProvider';

import React from 'react';
import { useTheme } from 'next-themes';
import { CHART_TITLES, GERMAN_DAY_SHORT } from '@/config/dashboardConfig';
import {HeatmapData} from "@/types/dashboard";
import CollapsibleCard from './CollapsibleCard';

interface DetailedActivityProps {
    heatmapData: HeatmapData[][];
    HEATMAP_COLORS: string[];
    formatTime: (seconds: number) => string;
}

const HEATMAP_COLORS_DARK = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'];
const DAY_LABELS = [...GERMAN_DAY_SHORT.slice(1), GERMAN_DAY_SHORT[0]];
const MS_PER_DAY = 86400000;

/** Group by actual UTC dates, independent of the input's weekday order. */
export function buildActivityWeeks(data: HeatmapData[][]): Array<Array<{ date: string; value: number }>> {
    const values = new Map(data.flat().map(day => [day.date, day.value]));
    const dates = Array.from(values.keys()).sort();
    if (dates.length === 0) return [];
    const current = new Date(dates[0]);
    current.setUTCDate(current.getUTCDate() - (current.getUTCDay() + 6) % 7);
    const last = new Date(dates[dates.length - 1]);
    const weeks = [];
    while (current <= last) {
        const week = [];
        for (let i = 0; i < 7; i++) {
            const date = current.toISOString().slice(0, 10);
            week.push({ date, value: values.get(date) ?? 0 });
            current.setUTCDate(current.getUTCDate() + 1);
        }
        weeks.push(week);
    }
    return weeks;
}

const DetailedActivity: React.FC<DetailedActivityProps> = ({
    heatmapData,
    HEATMAP_COLORS,
    formatTime
}) => {
    const { t, locale } = useLanguage();
    const { resolvedTheme } = useTheme();
    const colors = resolvedTheme === 'dark' ? HEATMAP_COLORS_DARK : HEATMAP_COLORS;
    const weeks = buildActivityWeeks(heatmapData);
    const dateFormatter = new Intl.DateTimeFormat(locale, {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    const monthFormatter = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });

    const getColorIndex = (value: number) => {
        if (value === 0) return 0;
        if (value < 3600) return 1;
        if (value < 7200) return 2;
        if (value < 14400) return 3;
        return 4;
    };

    return (
        <CollapsibleCard title={t("Detaillierte Aktivität")}>
            <div className="space-y-6">
                {/* GitHub-style Activity Heatmap */}
                <div>
                    <h4 className="text-sm font-medium text-muted-foreground mb-4"><UiText text={CHART_TITLES.DAILY_ACTIVITY} /></h4>
                    <div className="w-full">
                        <div className="w-full">
                            {/* GitHub-style grid layout */}
                            <div className="flex items-start space-x-2 mb-2">
                                {/* Month labels on top */}
                                <div className="w-8"></div> {/* Spacer for day labels */}
                                <div className="flex-1 flex space-x-1">
                                    {weeks.map((week, weekIndex) => {
                                         const firstDay = week[0];
                                         const monday = new Date(firstDay.date);
                                         const sunday = new Date(monday.getTime() + 6 * MS_PER_DAY);
                                         const monthDate = monday.getUTCMonth() === sunday.getUTCMonth() ? monday : sunday;
                                         const isFirstWeekOfMonth = weekIndex === 0 || monday.getUTCDate() === 1 || monday.getUTCMonth() !== sunday.getUTCMonth();
                                        
                                        return (
                                            <div 
                                                    key={firstDay.date}
                                                className={`text-xs text-muted-foreground flex-1 text-center ${isFirstWeekOfMonth ? 'visible' : 'invisible'}`}
                                            >
                                                {isFirstWeekOfMonth ? monthFormatter.format(monthDate) : ''}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            
                            {/* Main heatmap grid */}
                            <div className="flex items-start space-x-2">
                                {/* Day labels on the left */}
                                <div className="flex flex-col space-y-1 w-8">
                                    {DAY_LABELS.map(day => (
                                        <div key={day} className="h-6 text-xs text-muted-foreground leading-6">
                                            {t(day)}
                                        </div>
                                    ))}
                                </div>
                                
                                {/* Contribution squares */}
                                <div className="flex-1 flex space-x-1">
                                    {weeks.map(week => (
                                        <div key={week[0].date} className="flex-1 flex flex-col space-y-1">
                                            {week.map((day, dayIndex) => (
                                                <div
                                                    key={day.date}
                                                    data-date={day.date}
                                                    data-weekday={DAY_LABELS[dayIndex]}
                                                    className="w-full h-6 rounded-sm border border-border/40"
                                                    style={{
                                                        backgroundColor: colors[getColorIndex(day.value)]
                                                    }}
                                                    title={`${dateFormatter.format(new Date(day.date))}: ${formatTime(day.value)}`}
                                                />
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            
                            {/* GitHub-style legend */}
                            <div className="mt-4 flex items-center justify-end space-x-1">
                                <span className="text-xs text-muted-foreground mr-2"><UiText text={"Weniger"} /></span>
                                {colors.map((color, index) => (
                                    <div
                                        key={index}
                                        className="w-4 h-4 rounded-sm border border-border/40"
                                        style={{ backgroundColor: color }}
                                    />
                                ))}
                                <span className="text-xs text-muted-foreground ml-2"><UiText text={"Mehr"} /></span>
                            </div>

                            {/* Time legend */}
                            <div className="mt-2 flex items-center justify-end space-x-6 text-xs text-muted-foreground">
                                <span>0h</span>
                                <span>&lt;1h</span>
                                <span>&lt;2h</span>
                                <span>&lt;4h</span>
                                <span>≥4h</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </CollapsibleCard>
    );
};

export default DetailedActivity;
