import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { UI_FONT_PRESETS } from "../lib/font-preferences.ts";

// Inspect the shipped WOFF2s with Next's font reader. A family with only its
// Latin face loaded can look successful in Settings while every Han glyph falls back.
const readFont = createRequire(import.meta.url)("next/dist/compiled/@next/font/dist/fontkit").default;
const css = readFileSync(new URL("./reading-fonts.css", import.meta.url), "utf8");

for (const { web } of UI_FONT_PRESETS.filter(preset => preset.web)) {
  test(`${web} serves all GB 2312 Han characters through its declared font ranges`, () => {
    const covered = new Set();
    for (const [rule] of css.matchAll(/@font-face\s*\{[^}]+\}/g)) {
      const family = rule.match(/font-family: "([^"]+)"/)?.[1];
      if (![web, `${web} Text`, `${web} Rare`].includes(family)) continue;
      const path = rule.match(/url\((\/fonts\/reading\/[^)]+)\)/)[1];
      const font = readFont(readFileSync(new URL(`../public${path}`, import.meta.url)));
      const ranges = [...rule.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/gi)]
        .map(([, first, last = first]) => [parseInt(first, 16), parseInt(last, 16)]);
      for (const point of font.characterSet) {
        if (point === 0xffff) continue; // cmap format 4 sentinel
        assert.ok(ranges.some(([lo, hi]) => lo <= point && point <= hi), `${path} excludes U+${point.toString(16)}`);
        covered.add(point);
      }
    }
    // GB 2312 levels 1 and 2 occupy rows B0–F7, with five empty cells at the end of D7.
    const decoder = new TextDecoder("gb18030");
    for (let row = 0xb0; row <= 0xf7; row++) {
      for (let column = 0xa1; column <= (row === 0xd7 ? 0xf9 : 0xfe); column++) {
        const han = decoder.decode(Uint8Array.of(row, column));
        assert.ok(covered.has(han.codePointAt(0)), `${web} is missing ${han}`);
      }
    }
  });
}
