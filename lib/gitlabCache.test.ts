import { describe, it, expect, vi } from 'vitest';
import { cachedGitlabRead, invalidateGitlabCache, GITLAB_CACHE_TTL_MS } from './gitlabCache';

describe('GitLab read cache', () => {
    it('shares concurrent requests and reuses the full response for 30 seconds', async () => {
        const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
        const values = Array.from({ length: 700 }, (_, i) => i);
        const load = vi.fn(async () => values);
        const [first, second] = await Promise.all([cachedGitlabRead('large-query', load), cachedGitlabRead('large-query', load)]);
        expect(first).toHaveLength(700);
        expect(second).toEqual(values);
        expect(load).toHaveBeenCalledOnce();
        clock.mockReturnValue(1000 + GITLAB_CACHE_TTL_MS - 1);
        expect(await cachedGitlabRead('large-query', load)).toEqual(values);
        expect(load).toHaveBeenCalledOnce();
        clock.mockReturnValue(1000 + GITLAB_CACHE_TTL_MS);
        await cachedGitlabRead('large-query', load);
        expect(load).toHaveBeenCalledTimes(2);
    });
    it('isolates queries (including dates/group scopes) and token configuration', async () => {
        const load = vi.fn(async () => 1);
        await cachedGitlabRead('group:a from:2026-01-01', load);
        await cachedGitlabRead('group:a from:2026-02-01', load);
        await cachedGitlabRead('group:b from:2026-01-01', load);
        vi.stubEnv('GITLAB_TOKEN', 'different-token');
        await cachedGitlabRead('group:a from:2026-01-01', load);
        invalidateGitlabCache();
        await cachedGitlabRead('group:a from:2026-01-01', load);
        expect(load).toHaveBeenCalledTimes(5);
    });
    it('does not cache errors', async () => {
        const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('complete');
        await expect(cachedGitlabRead('retry-query', load)).rejects.toThrow('offline');
        expect(await cachedGitlabRead('retry-query', load)).toBe('complete');
        expect(load).toHaveBeenCalledTimes(2);
    });
    it('does not let an old in-flight response overwrite a refreshed entry', async () => {
        let resolve!: (value: string) => void;
        const old = cachedGitlabRead('refresh-query', () => new Promise<string>(done => { resolve = done; }));
        await Promise.resolve();
        invalidateGitlabCache();
        const fresh = vi.fn(async () => 'fresh');
        expect(await cachedGitlabRead('refresh-query', fresh)).toBe('fresh');
        resolve('old');
        expect(await old).toBe('old');
        expect(await cachedGitlabRead('refresh-query', fresh)).toBe('fresh');
        expect(fresh).toHaveBeenCalledOnce();
    });
    it('does not remove a refreshed entry when an older in-flight request fails', async () => {
        let reject!: (error: Error) => void;
        const old = cachedGitlabRead('error-refresh', () => new Promise((_, fail) => { reject = fail; }));
        await Promise.resolve();
        invalidateGitlabCache();
        expect(await cachedGitlabRead('error-refresh', async () => 'fresh')).toBe('fresh');
        reject(new Error('old failure'));
        await expect(old).rejects.toThrow('old failure');
        expect(await cachedGitlabRead('error-refresh', async () => 'wrong')).toBe('fresh');
    });
    it('bounds cache entries by eviction, never by truncating returned records', async () => {
        const load = vi.fn(async () => Array.from({ length: 600 }, (_, i) => i));
        for (let i = 0; i < 513; i++) expect(await cachedGitlabRead(`eviction-${i}`, load)).toHaveLength(600);
        await cachedGitlabRead('eviction-0', load);
        expect(load).toHaveBeenCalledTimes(514);
    });
});
