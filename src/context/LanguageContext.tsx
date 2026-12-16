"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type Language = "es" | "en";

type LanguageContextType = {
  language: Language;
  setLanguage: (language: Language) => void;
};

const STORAGE_KEY = "teff-language";

const LanguageContext = createContext<LanguageContextType | undefined>(
  undefined,
);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setCurrentLanguage] = useState<Language>("es");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);

      if (stored === "es" || stored === "en") {
        setCurrentLanguage(stored);
      }
    } catch {
      // Continue with the default language.
    }
  }, []);

  const setLanguage = useCallback((nextLanguage: Language) => {
    setCurrentLanguage(nextLanguage);

    try {
      localStorage.setItem(STORAGE_KEY, nextLanguage);
    } catch {
      // Language selection still works in memory.
    }
  }, []);

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function PublicLanguageProvider({
  children,
  language,
}: {
  children: React.ReactNode;
  language: Language;
}) {
  const { setLanguage } = useLanguage();

  useEffect(() => {
    setLanguage(language);
    document.documentElement.lang = language;

    return () => {
      document.documentElement.lang = "es";
    };
  }, [language, setLanguage]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);

  if (!context) {
    throw new Error("useLanguage must be inside a LanguageProvider");
  }

  return context;
}
