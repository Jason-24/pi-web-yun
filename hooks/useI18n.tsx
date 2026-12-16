"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  getLoadedLocaleMessages,
  getLoadedLocaleSnapshot,
  isSupportedLocale,
  loadLocaleMessages,
  LOCALE_OPTIONS,
  resolveBrowserLocale,
  type LocaleOption,
} from "@/lib/i18n/client-loader";
import { translateMessage } from "@/lib/i18n/format";
import type { Locale, Translate, TranslationParams } from "@/lib/i18n/types";

const LOCALE_STORAGE_KEY = "pi-locale";
const defaultLocale: Locale = "en";

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translate;
  supportedLocales: readonly LocaleOption[];
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readInitialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && isSupportedLocale(stored)) return stored;
  } catch {
    // 隐私模式或存储不可用时继续使用浏览器语言。
  }
  return resolveBrowserLocale(window.navigator.languages.length ? window.navigator.languages : [window.navigator.language]);
}

/**
 * 提供 PI-YUN 的界面语言状态和翻译能力。
 * @param props React 子节点
 * @returns 包含语言上下文的 React 节点
 */
export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);
  const [hydrated, setHydrated] = useState(false);
  const [messages, setMessages] = useState<Record<string, Record<string, string>>>(() => getLoadedLocaleSnapshot());
  const requestIdRef = useRef(0);

  useEffect(() => {
    const next = readInitialLocale();
    const cached = getLoadedLocaleMessages(next);
    if (cached) {
      setMessages((prev) => (prev[next] === cached ? prev : { ...prev, [next]: cached }));
      setLocaleState(next);
      document.documentElement.lang = next;
      setHydrated(true);
      return;
    }

    let cancelled = false;
    const reqId = ++requestIdRef.current;
    void loadLocaleMessages(next).then((loaded) => {
      if (cancelled || reqId !== requestIdRef.current) return;
      setMessages((prev) => (prev[next] === loaded ? prev : { ...prev, [next]: loaded }));
      setLocaleState(next);
      document.documentElement.lang = next;
      setHydrated(true);
    }, () => {
      if (cancelled || reqId !== requestIdRef.current) return;
      document.documentElement.lang = defaultLocale;
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    if (!isSupportedLocale(next)) return;
    const reqId = ++requestIdRef.current;
    const apply = (loaded: Record<string, string>) => {
      if (reqId !== requestIdRef.current) return;
      setMessages((prev) => (prev[next] === loaded ? prev : { ...prev, [next]: loaded }));
      setLocaleState(next);
      document.documentElement.lang = next;
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // 存储失败不影响当前页面内的语言切换。
      }
    };

    const cached = getLoadedLocaleMessages(next);
    if (cached) {
      apply(cached);
      return;
    }

    void loadLocaleMessages(next).then(apply, () => {
      // 加载失败时保持当前语言，避免界面回退到未加载状态。
    });
  }, []);

  const t = useCallback((key: string, params?: TranslationParams) => translateMessage(locale, key, messages, params), [locale, messages]);
  const value = useMemo(() => ({ locale: hydrated ? locale : defaultLocale, setLocale, t, supportedLocales: LOCALE_OPTIONS }), [hydrated, locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * 获取当前组件树中的国际化能力。
 * @returns 当前 locale、翻译函数、语言切换函数和支持的语言列表
 * @throws 当组件不在 I18nProvider 内时抛出异常
 */
export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
