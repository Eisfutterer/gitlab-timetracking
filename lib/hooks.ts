'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

const INTERVAL_MS = 120_000; // 2 minutes

export function useAutoRefresh(enabled: boolean) {
    const router = useRouter();
    const [secondsLeft, setSecondsLeft] = useState(INTERVAL_MS / 1000);
    const [isPending, startTransition] = useTransition();
    const [invalidating, setInvalidating] = useState(false);
    const [refreshError, setRefreshError] = useState<string | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const countRef = useRef<ReturnType<typeof setInterval> | null>(null);

    function reset() {
        setSecondsLeft(INTERVAL_MS / 1000);
    }

    useEffect(() => {
        if (!enabled) {
            if (timerRef.current) clearTimeout(timerRef.current);
            if (countRef.current) clearInterval(countRef.current);
            reset();
            return;
        }

        countRef.current = setInterval(() => {
            setSecondsLeft(s => {
                if (s <= 1) return INTERVAL_MS / 1000;
                return s - 1;
            });
        }, 1000);

        timerRef.current = setTimeout(function tick() {
            startTransition(() => router.refresh());
            reset();
            timerRef.current = setTimeout(tick, INTERVAL_MS);
        }, INTERVAL_MS);

        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
            if (countRef.current) clearInterval(countRef.current);
        };
    }, [enabled, router]);

    async function manualRefresh() {
        setInvalidating(true);
        setRefreshError(null);
        try {
            const res = await fetch('/api/refresh', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
            if (!res.ok) throw new Error('Aktualisierung fehlgeschlagen. Bitte erneut versuchen oder anmelden.');
            window.dispatchEvent(new Event('dashboard:refresh'));
            if (timerRef.current) clearTimeout(timerRef.current);
            if (countRef.current) clearInterval(countRef.current);
            startTransition(() => router.refresh());
            reset();

            if (enabled) {
                countRef.current = setInterval(() => {
                    setSecondsLeft(s => {
                        if (s <= 1) return INTERVAL_MS / 1000;
                        return s - 1;
                    });
                }, 1000);
                timerRef.current = setTimeout(function tick() {
                    startTransition(() => router.refresh());
                    reset();
                    timerRef.current = setTimeout(tick, INTERVAL_MS);
                }, INTERVAL_MS);
            }
        } catch (error) {
            setRefreshError(error instanceof Error ? error.message : 'Aktualisierung fehlgeschlagen.');
        } finally {
            setInvalidating(false);
        }
    }

    return { secondsLeft, manualRefresh, isRefreshing: isPending || invalidating, refreshError };
}
