// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const push = vi.fn();
const searchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push }),
    useSearchParams: () => searchParams,
}));

import DateFilterBar from './DateFilterBar';
import { GITLAB_CONFIG } from '@/config/dashboardConfig';

beforeEach(() => {
    push.mockClear();
    Array.from(searchParams.keys()).forEach(key => searchParams.delete(key));
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ json: () => Promise.resolve([]) })) as unknown as typeof fetch);
});

describe('DateFilterBar render', () => {
    it('defaults to KW mode showing the calendar-week dropdown', async () => {
        await act(async () => { render(<DateFilterBar />); });
        expect(screen.getByText('Kalenderwoche')).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Alle KWs' })).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/api/group-list');
    });

    it('restores the explicit mode on mount and after URL changes', async () => {
        searchParams.set('mode', 'vlw');
        searchParams.set('from', '2026-11-03');
        searchParams.set('to', '2026-11-09');
        let view: ReturnType<typeof render>;
        await act(async () => { view = render(<DateFilterBar />); });
        expect(screen.getByText('Vorlesungswoche (Di – Mo)')).toBeInTheDocument();
        searchParams.set('mode', 'custom');
        view!.rerender(<DateFilterBar />);
        expect(screen.getByLabelText('Startdatum')).toHaveValue('2026-11-03');
        expect(screen.getByLabelText('Enddatum')).toHaveValue('2026-11-09');
        fireEvent.change(screen.getByLabelText('Startdatum'), { target: { value: '' } });
        expect(push.mock.lastCall?.[0]).not.toContain('from=');
        fireEvent.change(screen.getByLabelText('Enddatum'), { target: { value: '' } });
        expect(push.mock.lastCall?.[0]).not.toContain('to=');
    });

    it('defaults to all groups and preserves explicit group selections in the URL', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => [{ name: 'Gruppe 4', fullPath: GITLAB_CONFIG.GROUP_PATH }] })));
        const user = userEvent.setup();
        render(<DateFilterBar />);
        const option = await screen.findByRole('option', { name: 'Gruppe 4' });
        const select = option.closest('select')!;
        expect(select).toHaveValue('all');
        await user.selectOptions(select, GITLAB_CONFIG.GROUP_PATH);
        expect(push).toHaveBeenLastCalledWith(`/?group=${encodeURIComponent(GITLAB_CONFIG.GROUP_PATH)}`);
        await user.selectOptions(select, 'all');
        expect(push).toHaveBeenLastCalledWith('/?');
    });

    it('shows the user landing group passed in the login redirect URL', async () => {
        searchParams.set('group', GITLAB_CONFIG.GROUP_PATH);
        vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => [{ name: 'Gruppe 4', fullPath: GITLAB_CONFIG.GROUP_PATH }] })));
        render(<DateFilterBar />);
        const option = await screen.findByRole('option', { name: 'Gruppe 4' });
        expect(option.closest('select')).toHaveValue(GITLAB_CONFIG.GROUP_PATH);
    });

    it('switches to VLW mode when the VLW button is clicked', async () => {
        const user = userEvent.setup();
        render(<DateFilterBar />);
        await user.click(screen.getByRole('button', { name: 'VLW' }));
        expect(screen.getByText('Vorlesungswoche (Di – Mo)')).toBeInTheDocument();
        expect(push).toHaveBeenCalled();
    });

    it('switches to custom range mode when Zeitraum is clicked', async () => {
        const user = userEvent.setup();
        render(<DateFilterBar />);
        await user.click(screen.getByRole('button', { name: 'Zeitraum' }));
        // the custom mode shows two date inputs
        const dateInputs = document.querySelectorAll('input[type="date"]');
        expect(dateInputs).toHaveLength(2);
    });

    it('navigates on KW, VLW, custom-date and group changes', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
            json: () => Promise.resolve([{ name: 'Group 1', fullPath: 'g/1' }]),
        })) as unknown as typeof fetch);
        const user = userEvent.setup();
        render(<DateFilterBar />);

        // KW select change (handleKwChange)
        const kwSelect = screen.getAllByRole('combobox')[0];
        const kwOption = kwSelect.querySelectorAll('option')[1] as HTMLOptionElement;
        await user.selectOptions(kwSelect, kwOption.value);
        // reset to "Alle KWs"
        await user.selectOptions(kwSelect, '');
        expect(push).toHaveBeenCalled();

        // explicitly click the KW mode button (L156)
        await user.click(screen.getByRole('button', { name: 'KW' }));

        // VLW mode + select change (L211)
        await user.click(screen.getByRole('button', { name: 'VLW' }));
        const vlwSelect = screen.getAllByRole('combobox')[0];
        const vlwOption = vlwSelect.querySelectorAll('option')[1] as HTMLOptionElement;
        await user.selectOptions(vlwSelect, vlwOption.value);
        await user.selectOptions(vlwSelect, '');

        // custom date inputs (handleFrom / handleTo)
        await user.click(screen.getByRole('button', { name: 'Zeitraum' }));
        const dateInputs = document.querySelectorAll('input[type="date"]') as NodeListOf<HTMLInputElement>;
        const { fireEvent } = await import('@testing-library/react');
        fireEvent.change(dateInputs[0], { target: { value: '2026-11-01' } });
        fireEvent.change(dateInputs[1], { target: { value: '2026-11-07' } });

        // group selector change (handleGroupChange) — appears after fetch resolves
        const groupOption = await screen.findByRole('option', { name: 'Group 1' });
        const groupCombo = groupOption.closest('select') as HTMLSelectElement;
        await user.selectOptions(groupCombo, 'g/1');

        expect(push).toHaveBeenCalled();
    });
});
