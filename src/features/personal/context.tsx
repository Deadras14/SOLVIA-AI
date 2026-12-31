import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import {
  isUiLanguage,
  translate,
  type UiLanguage,
} from "@/lib/personal/i18n";

const STORAGE_KEY = "solvia_personal_ui_language_v1";

interface PersonalI18nValue {
  language: UiLanguage;
  setLanguage: (language: UiLanguage) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const PersonalI18nContext = createContext<PersonalI18nValue | null>(null);

function readStoredLanguage(): UiLanguage {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (isUiLanguage(raw)) return raw;
  } catch {
    // localStorage unavailable — fall back to English
  }
  return "en";
}

export function PersonalI18nProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<UiLanguage>(() => readStoredLanguage());

  const setLanguage = useCallback((next: UiLanguage) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  const value = useMemo<PersonalI18nValue>(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t]
  );

  return (
    <PersonalI18nContext.Provider value={value}>{children}</PersonalI18nContext.Provider>
  );
}

export function usePersonalI18n(): PersonalI18nValue {
  const ctx = useContext(PersonalI18nContext);
  if (!ctx) {
    throw new Error("usePersonalI18n must be used inside PersonalI18nProvider.");
  }
  return ctx;
}
