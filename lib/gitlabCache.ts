import { createHash } from 'node:crypto';
import { GITLAB_CONFIG } from '@/config/dashboardConfig';

export const GITLAB_CACHE_TTL_MS = 30_000;
const MAX_ENTRIES = 512;
interface Entry { promise: Promise<unknown>; expiresAt: number }
// Shared across Next route bundles/HMR in a self-hosted Node process.
const registry = globalThis as typeof globalThis & { gitlabReadCache?: Map<string, Entry> };
const cache = registry.gitlabReadCache ??= new Map<string, Entry>();

function scope(): string {
    return createHash('sha256').update(JSON.stringify([GITLAB_CONFIG.API_URL, process.env.GITLAB_TOKEN])).digest('hex');
}

export function cachedGitlabRead<T>(query: string, load: () => Promise<T>): Promise<T> {
    const key = `${scope()}:${query}`;
    const existing = cache.get(key);
    if (existing && existing.expiresAt > Date.now()) return existing.promise as Promise<T>;
    // Evict cached responses, never records from a response. Every miss loads complete pages.
    cache.delete(key);
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    const entry: Entry = { promise: Promise.resolve().then(load), expiresAt: Infinity };
    cache.set(key, entry);
    entry.promise = entry.promise.then(value => {
        if (cache.get(key) === entry) entry.expiresAt = Date.now() + GITLAB_CACHE_TTL_MS;
        return value;
    }, error => {
        if (cache.get(key) === entry) cache.delete(key);
        throw error;
    });
    return entry.promise as Promise<T>;
}

export function invalidateGitlabCache(): void {
    const prefix = `${scope()}:`;
    for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}
