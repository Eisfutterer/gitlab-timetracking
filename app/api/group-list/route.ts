import { NextResponse } from 'next/server';
import { fetchGroupDirectory } from '@/lib/gitlab';

export async function GET() {
    try {
        return NextResponse.json(await fetchGroupDirectory());
    } catch (error) {
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
