'use client';

import React, { use, useEffect } from 'react';
import dynamic from 'next/dynamic';
import type { EpicData } from '@/lib/dashboardFetch';
import type { ChartData } from '@/lib/processData';
import { COLORS, TIME_CONFIG } from '@/config/dashboardConfig';
import ProjectOverview from './ProjectOverview';
import DetailedActivity from './DetailedActivity';
import FocusCard from './FocusCard';
import UserCategoryMatrix from './UserCategoryMatrix';
import RiskyIssues from './RiskyIssues';

export function preloadEpicView() { return import('./EpicGraph'); }
const EpicGraph = dynamic(preloadEpicView);
const TimeSeriesCharts = dynamic(() => import('./TimeSeriesCharts'));
const ProductivityAnalysis = dynamic(() => import('./ProductivityAnalysis'));
const TeamCollaboration = dynamic(() => import('./TeamCollaboration'));
const IssueAnalysis = dynamic(() => import('./IssueAnalysis'));
const IssueTimeAnalysis = dynamic(() => import('./IssueTimeAnalysis'));
const Leaderboard = dynamic(() => import('./Leaderboard'));
const GroupComparison = dynamic(() => import('./GroupComparison'));
const RadarCategoryChart = dynamic(() => import('./RadarCategoryChart'));
const CFDChart = dynamic(() => import('./CFDChart'));

function formatTime(seconds: number): string {
    const hours = Math.floor(seconds / TIME_CONFIG.SECONDS_PER_HOUR);
    const minutes = Math.floor((seconds % TIME_CONFIG.SECONDS_PER_HOUR) / TIME_CONFIG.SECONDS_PER_MINUTE);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}h`;
}

export interface StreamedDashboardProps { epicData: Promise<EpicData>; chartData: Promise<ChartData>; requestKey?: string }

function EpicCommitted({ children, data, onReady }: { children: React.ReactNode; data: Promise<EpicData>; onReady?: () => void }) {
    useEffect(() => { onReady?.(); }, [data, onReady]);
    return children;
}

function DashboardSection({ id, epicData, chartData, onEpicRendered }: StreamedDashboardProps & { id: string; onEpicRendered?: () => void }) {
    if (id === 'epics') {
        const data = use(epicData);
        return <EpicCommitted data={epicData} onReady={onEpicRendered}><EpicGraph epics={data.epics} issues={data.issues} /></EpicCommitted>;
    }
    if (id === 'groups') return <GroupComparison />;
    const data = use(chartData);
    const { issues, projectMetrics } = data;
    switch (id) {
        case 'overview': return <ProjectOverview projectMetrics={projectMetrics} issues={issues} />;
        case 'activity': return <DetailedActivity heatmapData={data.heatmapData} HEATMAP_COLORS={[...COLORS.HEATMAP]} formatTime={formatTime} />;
        case 'timeseries': return <TimeSeriesCharts projectMetrics={projectMetrics} lineData={data.lineData} barData={data.barData} TEAM_COLORS={[...COLORS.TEAM]} COLORS={[...COLORS.PRIMARY]} />;
        case 'team': return <div className="space-y-6">
            <FocusCard personDetails={data.personDetails} projectMetrics={projectMetrics} />
            <RadarCategoryChart userCategoryMatrix={data.userCategoryMatrix} keys={data.userCategoryKeys} pieData={data.pieData} />
            <UserCategoryMatrix rows={data.userCategoryMatrix} keys={data.userCategoryKeys} />
        </div>;
        case 'productivity': return <ProductivityAnalysis productivityPatterns={data.productivityPatterns} />;
        case 'collaboration': return <TeamCollaboration collaborationData={data.collaborationData} averageTeamMembersData={data.averageTeamMembersData} COLORS={[...COLORS.PRIMARY]} />;
        case 'issues': return <div className="space-y-6">
            <IssueAnalysis issueComplexityData={data.issueComplexityData} COLORS={[...COLORS.PRIMARY]} />
            <IssueTimeAnalysis issues={issues} />
            <CFDChart data={data.cfdData} />
            <RiskyIssues issues={issues} leaderboard={data.leaderboard} userCategoryMatrix={data.userCategoryMatrix} />
        </div>;
        case 'leaderboard': return <Leaderboard leaderboard={data.leaderboard} personDetails={data.personDetails} projectMetrics={projectMetrics} />;
        default: return null;
    }
}

export default React.memo(DashboardSection);
