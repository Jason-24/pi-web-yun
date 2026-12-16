import type { Locale, LocalePlugin } from "./types";

/** 语言选择菜单与客户端初始化所需的轻量元数据，不含消息正文。 */
export type LocaleOption = Pick<LocalePlugin, "id" | "label"> & { id: Locale };

/** 已注册内置语言的稳定顺序及标签。 */
export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { id: "en", label: "English" },
  { id: "zh-CN", label: "简体中文" },
  { id: "zh-TW", label: "繁體中文" },
  { id: "ko", label: "한국어" },
  { id: "ru", label: "Русский" },
];

const SUPPORTED_LOCALE_IDS = new Set<string>(LOCALE_OPTIONS.map((option) => option.id));

export function isSupportedLocale(id: string): id is Locale {
  return SUPPORTED_LOCALE_IDS.has(id);
}

/**
 * 将浏览器语言列表解析为 PI-YUN 内置语言。
 * @param languages 浏览器按优先级排列的语言列表
 * @returns 匹配的内置语言，无法匹配时返回英语
 */
export function resolveBrowserLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const normalized = language.toLowerCase();
    if (normalized === "en" || normalized.startsWith("en-")) return "en";
    if (normalized === "zh" || normalized === "zh-cn" || normalized.startsWith("zh-cn-")
      || normalized === "zh-sg" || normalized.startsWith("zh-sg-")
      || normalized === "zh-hans" || normalized.startsWith("zh-hans-")) return "zh-CN";
    if (normalized === "zh-tw" || normalized.startsWith("zh-tw-")
      || normalized === "zh-hk" || normalized.startsWith("zh-hk-")
      || normalized === "zh-mo" || normalized.startsWith("zh-mo-")
      || normalized === "zh-hant" || normalized.startsWith("zh-hant-")) return "zh-TW";
    if (normalized.startsWith("zh-")) return "zh-CN";
    if (normalized === "ko" || normalized.startsWith("ko-")) return "ko";
    if (normalized === "ru" || normalized.startsWith("ru-")) return "ru";
  }
  return "en";
}
