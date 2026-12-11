export type DateFilterMode = 'kw' | 'vlw' | 'custom';

export interface DashboardSearchParams {
    from?: string;
    to?: string;
    group?: string;
    mode?: string;
}

const MS_PER_DAY = 86400000;

export function isoWeek(date: Date): number {
    const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
    return Math.ceil(((thursday.getTime() - yearStart) / MS_PER_DAY + 1) / 7);
}

export function isoWeekYear(date: Date): number {
    const thursday = new Date(date);
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    return thursday.getUTCFullYear();
}

export function getDateFilterMode(mode?: string, hasDates = false): DateFilterMode {
    if (mode === 'kw' || mode === 'vlw' || mode === 'custom') return mode;
    return hasDates ? 'custom' : 'kw';
}

function parseDate(value: string): Date {
    const date = new Date(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new Error('Ungültiges Datum. Bitte einen gültigen Zeitraum auswählen.');
    }
    return date;
}

export function resolveDateFilter(params: DashboardSearchParams) {
    if (params.mode !== undefined && !['kw', 'vlw', 'custom'].includes(params.mode)) {
        throw new Error('Ungültiger Datumsmodus. Bitte KW, VLW oder Zeitraum auswählen.');
    }
    const hasDateFilter = params.from !== undefined || params.to !== undefined;
    const mode = getDateFilterMode(params.mode, hasDateFilter);
    const startDate = parseDate(params.from ?? '2026-09-01');
    const lastDay = parseDate(params.to ?? '2027-09-01');
    if (startDate > lastDay) {
        throw new Error('Das Startdatum darf nicht nach dem Enddatum liegen.');
    }
    // Half-open UTC intervals internally; GitLab receives the last included millisecond.
    const endExclusive = new Date(lastDay.getTime() + MS_PER_DAY);
    const weekStartsOn: 1 | 2 = mode === 'vlw' ? 2 : 1;
    const isSingleWeek = !!params.from && !!params.to && mode !== 'custom'
        && startDate.getUTCDay() === weekStartsOn
        && endExclusive.getTime() - startDate.getTime() === 7 * MS_PER_DAY;
    return {
        mode, hasDateFilter, startDate, endExclusive, weekStartsOn, isSingleWeek,
        fetchStart: isSingleWeek ? new Date(startDate.getTime() - 7 * MS_PER_DAY) : startDate,
        fetchEnd: new Date(endExclusive.getTime() + (isSingleWeek ? 7 * MS_PER_DAY : 0) - 1),
    };
}
