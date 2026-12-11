import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, DELETE } from './route';
import { SESSION_COOKIE } from '@/lib/auth';

vi.mock('bcryptjs', () => ({ default: { compare: vi.fn(async () => true) } }));

describe('session cookie attributes', () => {
    it.each(['true', 'false'])('applies AUTH_COOKIE_SECURE=%s to login and logout', async setting => {
        vi.stubEnv('AUTH_COOKIE_SECURE', setting);
        vi.stubEnv('AUTH_USERS', '{"alice":"test-hash"}');
        const req = new NextRequest('http://localhost/api/auth', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-real-ip': `cookie-test-${setting}` },
            body: JSON.stringify({ username: 'alice', password: 'test-password' }),
        });
        const login = await POST(req);
        expect(login.status).toBe(200);
        expect(await login.json()).toEqual({ ok: true, redirectTo: '/?group=all' });
        const cookie = login.cookies.get(SESSION_COOKIE)!;
        expect(cookie.httpOnly).toBe(true);
        expect(cookie.sameSite).toBe('lax');
        expect(cookie.secure).toBe(setting === 'true');
        const logout = await DELETE();
        expect(logout.cookies.get(SESSION_COOKIE)?.secure).toBe(setting === 'true');
        expect(logout.cookies.get(SESSION_COOKIE)?.maxAge).toBe(0);
    });
});

describe('per-user landing page', () => {
    it('returns the configured group after successful authentication', async () => {
        vi.stubEnv('AUTH_USERS', '{"alice":"test-hash"}');
        vi.stubEnv('AUTH_USER_GROUPS', '{"alice":"g/group-4"}');
        const req = new NextRequest('http://localhost/api/auth', {
            method: 'POST', headers: { 'x-real-ip': 'group-redirect-test' },
            body: JSON.stringify({ username: 'alice', password: 'test-password' }),
        });
        const response = await POST(req);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, redirectTo: '/?group=g%2Fgroup-4' });
    });
});
