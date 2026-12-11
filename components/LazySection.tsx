'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useLanguage } from './LanguageProvider';

interface Props { children: React.ReactNode; title: string; eager?: boolean; forceRender?: boolean; observe?: boolean }

/** Defer mounting expensive charts, but keep every section reachable and loaded once seen. */
export default function LazySection({ children, title, eager = false, forceRender = false, observe = true }: Props) {
    const { t } = useLanguage();
    const ref = useRef<HTMLDivElement>(null);
    const [loaded, setLoaded] = useState(eager);
    useEffect(() => {
        if (loaded) return;
        if (forceRender) {
            setLoaded(true);
            return;
        }
        // Streaming placeholders do not yet reflect the final epic-tree height.
        // Do not eagerly mount lower charts merely because that temporary layout is short.
        if (!observe) return;
        if (typeof IntersectionObserver === 'undefined') {
            setLoaded(true);
            return;
        }
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                setLoaded(true);
                observer.disconnect();
            }
        }, { rootMargin: '300px' });
        observer.observe(ref.current!);
        return () => observer.disconnect();
    }, [loaded, forceRender, observe]);
    const placeholder = (
        <div role="status" aria-label={`${t(title)} ${t('wird geladen')}`} className="min-h-56 rounded-xl bg-card ring-1 ring-foreground/10 p-6">
            <h2 className="text-xl font-semibold">{t(title)}</h2>
            <div className="mt-6 h-24 animate-pulse rounded-md bg-muted" />
        </div>
    );
    // next/dynamic can suspend while its module downloads. Catch it here, otherwise
    // the page-wide fallback hides every section and collapses the scroll position.
    return <div ref={ref} className="min-h-56">{loaded || forceRender
        ? <Suspense fallback={placeholder}>{children}</Suspense> : placeholder}</div>;
}
