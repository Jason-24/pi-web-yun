import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  getLoadedLocaleMessages,
  getLoadedLocaleSnapshot,
  isSupportedLocale,
  loadLocaleMessages,
  LOCALE_OPTIONS,
} = await jiti.import("./client-loader.ts");
const {
  getLocalePlugin,
  getSupportedLocales,
} = await jiti.import("./registry.ts");

test("client locale options stay in sync with the full registry", () => {
  assert.deepEqual(LOCALE_OPTIONS.map((option) => option.id), getSupportedLocales());
  for (const option of LOCALE_OPTIONS) {
    assert.equal(option.label, getLocalePlugin(option.id)?.label);
    assert.equal(isSupportedLocale(option.id), true);
  }
  assert.equal(isSupportedLocale("missing"), false);
});

test("English is loaded synchronously while other locales load on demand and cache", async () => {
  assert.equal(getLoadedLocaleMessages("en"), getLocalePlugin("en").messages);
  assert.deepEqual(Object.keys(getLoadedLocaleSnapshot()), ["en"]);
  assert.equal(getLoadedLocaleMessages("zh-CN"), undefined);

  const [first, second] = await Promise.all([
    loadLocaleMessages("zh-CN"),
    loadLocaleMessages("zh-CN"),
  ]);
  assert.equal(first, second);
  assert.equal(first, getLocalePlugin("zh-CN").messages);
  assert.equal(getLoadedLocaleMessages("zh-CN"), getLocalePlugin("zh-CN").messages);

  for (const locale of ["zh-TW", "ko", "ru"]) {
    const loaded = await loadLocaleMessages(locale);
    assert.equal(loaded, getLocalePlugin(locale).messages);
  }
});

test("client i18n hook does not statically bundle all locale dictionaries", async () => {
  const hookSource = await readFile(new URL("../../hooks/useI18n.tsx", import.meta.url), "utf8");
  const loaderSource = await readFile(new URL("./client-loader.ts", import.meta.url), "utf8");
  assert.doesNotMatch(hookSource, /lib\/i18n\/registry/);
  assert.doesNotMatch(loaderSource, /^\s*import\s+.*messages\/(zh-CN|zh-TW|ko|ru)/m);
});
