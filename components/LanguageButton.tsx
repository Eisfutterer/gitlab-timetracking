'use client';

import React from 'react';
import { Languages } from 'lucide-react';
import { useLanguage } from './LanguageProvider';

export default function LanguageButton() {
    const { language, t, toggleLanguage } = useLanguage();
    const label = `${t('Sprache wechseln')}: ${language === 'de' ? 'English' : 'Deutsch'}`;
    return <button type="button" onClick={toggleLanguage} title={label} aria-label={label}
        aria-pressed={language === 'en'}
        className="rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors">
        <Languages className="h-4 w-4" aria-hidden="true" />
    </button>;
}
