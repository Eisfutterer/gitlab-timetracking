import { createHmac } from 'crypto';

const SESSION_COOKIE = 'auth_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

// ── Token ────────────────────────────────────────────────────────────────────

function getSecret(): string {
  const s = process.env.AUTH_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SESSION_SECRET missing or too short');
  return s;
}

export function createSessionToken(username: string): string {
  const payload = `${username}:${Date.now()}:${Math.random()}`;
  const mac = createHmac('sha256', getSecret()).update(payload).digest('hex');
  return Buffer.from(`${payload}:${mac}`).toString('base64url');
}

export function verifySessionToken(token: string): boolean {
  try {
    const decoded = Buffer.from(token, 'base64url').toString();
    const lastColon = decoded.lastIndexOf(':');
    if (lastColon === -1) return false;
    const payload = decoded.slice(0, lastColon);
    const mac = decoded.slice(lastColon + 1);
    const expected = createHmac('sha256', getSecret()).update(payload).digest('hex');
    // Constant-time comparison without timingSafeEqual (Edge Runtime compatible)
    if (mac.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < mac.length; i++) {
      diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export { SESSION_COOKIE, SESSION_MAX_AGE };

export function isSessionCookieSecure(): boolean {
  const setting = process.env.AUTH_COOKIE_SECURE;
  if (setting === 'true') return true;
  if (setting === 'false') return false;
  if (setting !== undefined && setting !== '') throw new Error('AUTH_COOKIE_SECURE must be true or false');
  return process.env.NODE_ENV === 'production';
}

// ── User store ───────────────────────────────────────────────────────────────

export function getUserHashes(): Record<string, string> {
  const raw = process.env.AUTH_USERS ?? '';
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('AUTH_USERS is not valid JSON');
  }
}

/** Per-user landing page preference; this does not restrict group access. */
export function getLoginRedirect(username: string): string {
  const raw = process.env.AUTH_USER_GROUPS;
  if (!raw) return '/?group=all';
  let groups: unknown;
  try {
    groups = JSON.parse(raw);
  } catch {
    throw new Error('AUTH_USER_GROUPS is not valid JSON');
  }
  if (groups === null || typeof groups !== 'object' || Array.isArray(groups)) {
    throw new Error('AUTH_USER_GROUPS must be an object mapping usernames to group paths');
  }
  for (const value of Object.values(groups)) {
    if (typeof value !== 'string' || (value.trim() !== '' && !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/.test(value.trim()))) {
      throw new Error('AUTH_USER_GROUPS contains an invalid group path');
    }
  }
  const group = Object.hasOwn(groups, username) ? (groups as Record<string, string>)[username].trim() : '';
  return `/?group=${encodeURIComponent(group || 'all')}`;
}

// ── Rate limiter (in-memory, per IP) ─────────────────────────────────────────

interface Attempt { count: number; resetAt: number }
const attempts = new Map<string, Attempt>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function checkRateLimit(ip: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const entry = attempts.get(ip);

  if (!entry || now > entry.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }

  if (entry.count >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }

  entry.count++;
  return { allowed: true, retryAfter: 0 };
}

export function resetRateLimit(ip: string): void {
  attempts.delete(ip);
}
