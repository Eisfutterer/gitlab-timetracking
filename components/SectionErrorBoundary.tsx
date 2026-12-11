'use client';

import React from 'react';
import { UiText } from './LanguageProvider';

interface Props { children: React.ReactNode; resetKey: unknown; fallback?: React.ReactNode; onError?: () => void }

/** A failed data track stays local; never replace the usable dashboard shell. */
export default class SectionErrorBoundary extends React.Component<Props, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch() { this.props.onError?.(); }
    componentDidUpdate(previous: Props) {
        if (previous.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
    }
    render() {
        if (this.state.failed) return this.props.fallback ?? <div role="alert" className="min-h-56 rounded-xl border border-destructive/30 bg-card p-6">
            <UiText text="Daten konnten nicht geladen werden. Bitte aktualisieren." />
        </div>;
        return this.props.children;
    }
}
