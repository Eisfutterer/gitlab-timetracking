'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Language, translateUiText } from '@/lib/translations';

interface LanguageContextValue {
    language: Language;
    locale: 'de-DE' | 'en-GB';
    toggleLanguage: () => void;
    t: (text: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
    language: 'de', locale: 'de-DE',
    toggleLanguage: () => { throw new Error('LanguageProvider is required to switch languages'); },
    t: text => text,
});

export function useLanguage() { return useContext(LanguageContext); }
export function UiText({ text }: { text: string }) { return useLanguage().t(text); }

export default function LanguageProvider({ children }: { children: React.ReactNode }) {
    const [language, setLanguage] = useState<Language>('de');
    useEffect(() => {
        try {
            if (window.localStorage.getItem('dashboard-language') === 'en') setLanguage('en');
        } catch { /* Storage may be disabled; in-memory switching still works. */ }
    }, []);
    useEffect(() => { document.documentElement.lang = language; }, [language]);
    const toggleLanguage = useCallback(() => {
        setLanguage(current => {
            const next = current === 'de' ? 'en' : 'de';
            try { window.localStorage.setItem('dashboard-language', next); } catch { /* Optional persistence. */ }
            return next;
        });
    }, []);
    const value = useMemo<LanguageContextValue>(() => ({ language,
        locale: language === 'de' ? 'de-DE' : 'en-GB', toggleLanguage,
        t: text => translateUiText(text, language),
    }), [language, toggleLanguage]);
    return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
