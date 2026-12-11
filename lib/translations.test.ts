import { describe, it, expect } from 'vitest';
import { translateUiText } from './translations';

describe('local UI translations', () => {
    it('keeps German as the default and preserves whitespace', () => {
        expect(translateUiText('  Übersicht ', 'de')).toBe('  Übersicht ');
        expect(translateUiText('  Übersicht ', 'en')).toBe('  Overview ');
    });
    it('translates UI categories without changing the data-key vocabulary', () => {
        expect(translateUiText('Implementierung', 'en')).toBe('Implementation');
        expect(translateUiText('Projektmanagement', 'en')).toBe('Project Management');
        expect(translateUiText('Architektur & Design', 'en')).toBe('Architecture & Design');
    });
    it('localizes generated KW/VLW date labels', () => {
        expect(translateUiText('KW 45 / 2026', 'en')).toBe('CW 45 / 2026');
        expect(translateUiText('VLW 08 · Di 03.11 – Mo 09.11 ← aktuell', 'en')).toBe('LW 08 · Tue 03.11 – Mon 09.11 ← current');
    });
    it('leaves unknown text and object-prototype keys untouched', () => {
        expect(translateUiText('Original GitLab title Di', 'en')).toBe('Original GitLab title Di');
        expect(translateUiText('constructor', 'en')).toBe('constructor');
        expect(translateUiText('', 'en')).toBe('');
    });
});
