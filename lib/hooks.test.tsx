// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoRefresh } from './hooks';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
beforeEach(() => { vi.clearAllMocks(); });

describe('manual dashboard refresh', () => {
    it('waits for server invalidation, notifies mounted sections, and refreshes the page', async () => {
        let resolve!: (value: { ok: boolean }) => void;
        const fetchMock = vi.fn(() => new Promise<{ ok: boolean }>(done => { resolve = done; }));
        vi.stubGlobal('fetch', fetchMock);
        const listener = vi.fn();
        window.addEventListener('dashboard:refresh', listener);
        const { result } = renderHook(() => useAutoRefresh(false));
        let task!: Promise<void>;
        act(() => { task = result.current.manualRefresh(); });
        expect(result.current.isRefreshing).toBe(true);
        expect(refresh).not.toHaveBeenCalled();
        await act(async () => { resolve({ ok: true }); await task; });
        expect(fetchMock).toHaveBeenCalledWith('/api/refresh', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
        expect(refresh).toHaveBeenCalledOnce();
        expect(listener).toHaveBeenCalledOnce();
        expect(result.current.isRefreshing).toBe(false);
        expect(result.current.refreshError).toBeNull();
        window.removeEventListener('dashboard:refresh', listener);
    });
    it('reports failure without pretending stale data was refreshed', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
        const { result } = renderHook(() => useAutoRefresh(false));
        await act(async () => { await result.current.manualRefresh(); });
        expect(refresh).not.toHaveBeenCalled();
        expect(result.current.refreshError).toMatch(/fehlgeschlagen/);
        expect(result.current.isRefreshing).toBe(false);
    });
    it('reports a network error', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network unavailable'); }));
        const { result } = renderHook(() => useAutoRefresh(false));
        await act(async () => { await result.current.manualRefresh(); });
        expect(result.current.refreshError).toBe('Network unavailable');
        expect(refresh).not.toHaveBeenCalled();
    });
});
