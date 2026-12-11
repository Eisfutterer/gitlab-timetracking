'use client';

import React, { use } from 'react';
import type { ChartData } from '@/lib/processData';
import ReportButton from './ReportButton';

/** Export is enabled only once the complete analytical dataset is available. */
export default function StreamedReportButton({ data }: { data: Promise<ChartData> }) {
    return <ReportButton data={use(data)} />;
}
