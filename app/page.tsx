import { Suspense } from 'react';
import Dashboard from '@/components/Dashboard';
import type { DashboardSearchParams } from '@/lib/dashboardFilters';
import Loading from './loading';

export const dynamic = 'force-dynamic';

export default function Home(props: { searchParams: Promise<DashboardSearchParams> }) {
    return <Suspense fallback={<Loading />}><Dashboard {...props} /></Suspense>;
}
