import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySessionToken } from '@/lib/auth-edge';
import { invalidateGitlabCache } from '@/lib/gitlabCache';

export async function POST(request: NextRequest) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (!token || !await verifySessionToken(token)) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
    const origin = request.headers.get('origin');
    try {
        if (!origin || new URL(origin).host !== request.headers.get('host')) {
            return NextResponse.json({ error: 'Ungültiger Ursprung' }, { status: 403 });
        }
    } catch {
        return NextResponse.json({ error: 'Ungültiger Ursprung' }, { status: 403 });
    }
    invalidateGitlabCache();
    return NextResponse.json({ ok: true });
}
