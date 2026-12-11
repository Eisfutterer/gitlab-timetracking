import { describe, it, expect } from 'vitest';
import { getDateFilterMode, isoWeek, isoWeekYear, resolveDateFilter } from './dashboardFilters';

describe('date filter mode', () => {
    it('uses explicit modes and treats legacy date URLs as custom ranges', () => {
        expect(getDateFilterMode()).toBe('kw');
        expect(getDateFilterMode(undefined, true)).toBe('custom');
        for (const mode of ['kw', 'vlw', 'custom'] as const) expect(getDateFilterMode(mode, true)).toBe(mode);
    });
});

describe('UTC ISO weeks', () => {
    it('uses the ISO week-year at calendar-year boundaries', () => {
        expect(isoWeek(new Date('2027-01-01T23:30:00Z'))).toBe(53);
        expect(isoWeekYear(new Date('2027-01-01T23:30:00Z'))).toBe(2026);
        expect(isoWeekYear(new Date('2026-11-01'))).toBe(2026);
        expect(isoWeek(new Date('2026-11-01'))).toBe(44);
    });
});

describe('resolveDateFilter', () => {
    it('provides the default range without week context', () => {
        const filter = resolveDateFilter({});
        expect(filter.mode).toBe('kw');
        expect(filter.hasDateFilter).toBe(false);
        expect(filter.isSingleWeek).toBe(false);
        expect(filter.fetchStart.toISOString()).toBe('2026-09-01T00:00:00.000Z');
        expect(filter.fetchEnd.toISOString()).toBe('2027-09-01T23:59:59.999Z');
    });
    it.each([
        ['kw', '2026-11-02', '2026-11-08', '2026-10-26T00:00:00.000Z', '2026-11-15T23:59:59.999Z', 1],
        ['vlw', '2026-11-03', '2026-11-09', '2026-10-27T00:00:00.000Z', '2026-11-16T23:59:59.999Z', 2],
    ])('loads exactly three context weeks for a single %s', (mode, from, to, start, end, weekStartsOn) => {
        const filter = resolveDateFilter({ mode, from, to });
        expect(filter.isSingleWeek).toBe(true);
        expect(filter.weekStartsOn).toBe(weekStartsOn);
        expect(filter.fetchStart.toISOString()).toBe(start);
        expect(filter.fetchEnd.toISOString()).toBe(end);
    });
    it.each([
        { mode: 'custom', from: '2026-11-03', to: '2026-11-09' },
        { from: '2026-11-03', to: '2026-11-09' },
        { mode: 'kw', from: '2026-11-03', to: '2026-11-09' },
        { mode: 'vlw', from: '2026-11-02', to: '2026-11-08' },
        { mode: 'vlw', from: '2026-11-03', to: '2026-11-16' },
        { mode: 'kw', from: '2026-11-02', to: '2026-11-02' },
        { mode: 'kw', from: '2026-11-02' },
        { mode: 'kw', to: '2026-11-08' },
    ])('does not infer week context for $mode $from – $to', params => {
        expect(resolveDateFilter(params).isSingleWeek).toBe(false);
    });
    it('includes the complete final UTC day, including a leap day', () => {
        const filter = resolveDateFilter({ from: '2028-02-29', to: '2028-02-29', mode: 'custom' });
        expect(filter.endExclusive.toISOString()).toBe('2028-03-01T00:00:00.000Z');
        expect(filter.fetchEnd.toISOString()).toBe('2028-02-29T23:59:59.999Z');
    });
    it.each(['invalid', '', '2026-02-29', '2026-04-31', '2026-13-01', '2026-11-03T12:00:00Z'])('rejects invalid date %s', from => {
        expect(() => resolveDateFilter({ from })).toThrow(/Ungültiges Datum/);
    });
    it('rejects reversed intervals and unknown modes', () => {
        expect(() => resolveDateFilter({ from: '2026-11-10', to: '2026-11-09' })).toThrow(/Startdatum/);
        expect(() => resolveDateFilter({ mode: 'unknown' })).toThrow(/Datumsmodus/);
    });
});
