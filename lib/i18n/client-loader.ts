import { enLocale } from "./messages/en";
import { isSupportedLocale, LOCALE_OPTIONS, resolveBrowserLocale, type LocaleOption } from "./locale-meta";
import type { Locale } from "./types";

export { isSupportedLocale, LOCALE_OPTIONS, resolveBrowserLocale, type LocaleOption };

const loadedLocaleMessages = new Map<Locale, Record<string, string>>([
  ["en", enLocale.messages],
]);
const inflightLocaleLoads = new Map<Locale, Promise<Record<string, string>>>();

async function importLocaleMessages(locale: Locale): Promise<Record<string, string>> {
  switch (locale) {
    case "en":
      return enLocale.messages;
    case "zh-CN":
      return (await import("./messages/zh-CN")).zhCNLocale.messages;
    case "zh-TW":
      return (await import("./messages/zh-TW")).zhTWLocale.messages;
    case "ko":
      return (await import("./messages/ko")).koLocale.messages;
    case "ru":
      return (await import("./messages/ru")).ruLocale.messages;
  }
}

/** 读取已加载到内存中的语言消息；英语始终同步可用。 */
export function getLoadedLocaleMessages(locale: Locale): Record<string, string> | undefined {
  return loadedLocaleMessages.get(locale);
}

/** 获取当前已加载语言消息的浅拷贝快照，用于初始化 provider 状态。 */
export function getLoadedLocaleSnapshot(): Record<string, Record<string, string>> {
  return Object.fromEntries(loadedLocaleMessages.entries());
}

/**
 * 按需动态加载非英语语言包并缓存，避免将所有语言包同步打入首屏包。
 */
export function loadLocaleMessages(locale: Locale): Promise<Record<string, string>> {
  const cached = loadedLocaleMessages.get(locale);
  if (cached) return Promise.resolve(cached);

  const existing = inflightLocaleLoads.get(locale);
  if (existing) return existing;

  const pending = importLocaleMessages(locale).then((messages) => {
    loadedLocaleMessages.set(locale, messages);
    return messages;
  }).finally(() => {
    inflightLocaleLoads.delete(locale);
  });

  inflightLocaleLoads.set(locale, pending);
  return pending;
}
