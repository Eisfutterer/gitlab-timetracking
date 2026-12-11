// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SectionErrorBoundary from './SectionErrorBoundary';

function Broken({ fail }: { fail: boolean }) {
    if (fail) throw new Error('one data track failed');
    return <p>Complete section</p>;
}

describe('streamed section errors', () => {
    it('keeps the shell visible, shows an honest local error, and resets on new data', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {}); // Expected React error-boundary diagnostic.
        const onError = vi.fn();
        const view = render(<><aside>Sidebar</aside><SectionErrorBoundary resetKey="first" onError={onError}><Broken fail /></SectionErrorBoundary></>);
        expect(screen.getByText('Sidebar')).toBeVisible();
        expect(screen.getByRole('alert')).toHaveTextContent('Daten konnten nicht geladen werden');
        expect(onError).toHaveBeenCalledOnce();
        view.rerender(<><aside>Sidebar</aside><SectionErrorBoundary resetKey="first"><Broken fail={false} /></SectionErrorBoundary></>);
        expect(screen.getByRole('alert')).toBeInTheDocument();
        view.rerender(<><aside>Sidebar</aside><SectionErrorBoundary resetKey="second"><Broken fail={false} /></SectionErrorBoundary></>);
        expect(screen.getByText('Complete section')).toBeVisible();
        expect(screen.queryByRole('alert')).toBeNull();
    });
    it('supports a compact disabled report fallback', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        render(<SectionErrorBoundary resetKey="report" fallback={<button disabled>Report unavailable</button>}><Broken fail /></SectionErrorBoundary>);
        expect(screen.getByRole('button', { name: 'Report unavailable' })).toBeDisabled();
    });
});
