import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';
import { createSessionToken, SESSION_COOKIE } from '@/lib/auth-edge';
import { invalidateGitlabCache } from '@/lib/gitlabCache';

vi.mock('@/lib/gitlabCache', () => ({ invalidateGitlabCache: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); });

describe('manual cache refresh', () => {
    it('requires an authenticated session', async () => {
        const response = await POST(new NextRequest('http://localhost/api/refresh', { method: 'POST' }));
        expect(response.status).toBe(401);
        expect(invalidateGitlabCache).not.toHaveBeenCalled();
    });
    it('rejects a tampered session', async () => {
        const response = await POST(new NextRequest('http://localhost/api/refresh', { method: 'POST', headers: { cookie: `${SESSION_COOKIE}=invalid` } }));
        expect(response.status).toBe(401);
    });
    it.each([undefined, 'invalid origin', 'https://attacker.example'])('rejects missing/invalid/cross-origin refresh (%s)', async origin => {
        const token = await createSessionToken('alice');
        const headers: Record<string, string> = { host: 'localhost', cookie: `${SESSION_COOKIE}=${token}` };
        if (origin) headers.origin = origin;
        const response = await POST(new NextRequest('http://localhost/api/refresh', { method: 'POST', headers }));
        expect(response.status).toBe(403);
        expect(invalidateGitlabCache).not.toHaveBeenCalled();
    });
    it('invalidates the server cache before acknowledging a valid request', async () => {
        const token = await createSessionToken('alice');
        const response = await POST(new NextRequest('http://localhost/api/refresh', { method: 'POST', headers: {
            host: 'localhost', origin: 'http://localhost', cookie: `${SESSION_COOKIE}=${token}`,
        } }));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
        expect(invalidateGitlabCache).toHaveBeenCalledOnce();
    });
});
