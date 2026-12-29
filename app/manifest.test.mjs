import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { GET, dynamic } = await jiti.import("./manifest.webmanifest/route.ts");

test("installed apps keep their identity and get new icon URLs when the artwork changes", async () => {
  const { id, start_url, icons } = await GET().json();
  assert.equal(id, "/");
  assert.equal(start_url, "/");
  assert.deepEqual(icons.map(icon => icon.sizes), ["192x192", "512x512"]);
  const { APPLE_TOUCH_ICON } = await jiti.import("../lib/app-icons.ts");
  const { FAVICON_BASE_ICON_URL } = await jiti.import("../lib/favicon-badge.ts");
  assert.equal(FAVICON_BASE_ICON_URL, icons[0].src);
  for (const src of [...icons.map(icon => icon.src), APPLE_TOUCH_ICON]) {
    const url = new URL(src, "https://pi.test");
    const png = readFileSync(new URL(`../public${url.pathname}`, import.meta.url));
    const version = createHash("sha256").update(png).digest("hex").slice(0, 12);
    assert.equal(url.searchParams.get("v"), version, "run node scripts/export-icons.mjs after updating icons");
  }
});

test("manifest route reads the app name at runtime without changing other metadata", async () => {
  const original = process.env.PI_WEB_APP_NAME;
  const getManifest = async () => {
    const response = GET();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/manifest+json");
    return response.json();
  };

  try {
    assert.equal(dynamic, "force-dynamic");
    delete process.env.PI_WEB_APP_NAME;
    const defaults = await getManifest();
    assert.equal(defaults.name, "PI-YUN");
    assert.equal(defaults.short_name, "PI-YUN");

    // Reuse the same imported function: the environment must not be captured
    // at module load time (or baked into a statically generated manifest).
    for (const [value, expected] of [
      ["", "PI-YUN"],
      [" \t\n ", "PI-YUN"],
      ["Work Pi", "Work Pi"],
      ["  工作 Pi 🚀 \n", "工作 Pi 🚀"],
      ["Another Pi", "Another Pi"],
    ]) {
      process.env.PI_WEB_APP_NAME = value;
      const expectedManifest = {
        ...defaults,
        name: expected,
        short_name: expected,
      };
      assert.deepEqual(await getManifest(), expectedManifest);
    }
  } finally {
    if (original === undefined) delete process.env.PI_WEB_APP_NAME;
    else process.env.PI_WEB_APP_NAME = original;
  }
});
